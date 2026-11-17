const assert = require('node:assert/strict');
const { loadLocalPreferences } = require('./lib/local-preferences-fixture.cjs');

const key = 'kurdlove_local_user_preferences';
const clone = value => JSON.parse(JSON.stringify(value));
const results = [];
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(initial = null, hooks = {}) {
  let stored = initial;
  let reads = 0;
  const writes = [];
  const api = loadLocalPreferences({
      async getItem(name) {
        assert.equal(name, key);
        const value = stored;
        await hooks.read?.(++reads);
        return value;
      },
      async setItem(name, value) {
        assert.equal(name, key);
        writes.push(value);
        await hooks.beforeWrite?.(writes.length);
        stored = value;
        await hooks.afterWrite?.(writes.length);
      },
  });
  return { api, writes, raw: () => stored, rows: () => JSON.parse(stored), replace(value) { stored = value; } };
}

async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}

async function main() {
  const invalidStores = [
    '', ' ', '{broken-json', 'null', 'false', '1', '"unknown"', '{}', '[null]', '[[]]',
    '{"version":2,"preferences":[]}', '[{"userId":""}]', '[{"userId":" member-a "}]',
    '[{"userId":"member-a"},{"userId":"member-a"}]',
    '[{"userId":"member-a","blockedProfileIds":[1]}]',
    '[{"userId":"member-a","hiddenProfileIds":null}]',
    '[{"userId":"member-a","notifications":[]}]',
    '[{"userId":"member-a","notifications":{"Email":"false"}}]',
    '[{"userId":"member-a","privacyPreferences":[]}]',
    '[{"userId":"member-a","languageExtras":{"autoTranslate":"false"}}]',
    '[{"userId":"member-a","profileVisibility":"private"}]',
    '[{"userId":"member-a","messagePermission":"all"}]',
    '[{"userId":"member-a","showReadReceipts":null}]',
    '[{"userId":"member-a","city":42}]',
    '[{"userId":"member-a"},{"userId":"member-b","blockedProfileIds":false}]',
  ];
  for (const [index, raw] of invalidStores.entries()) {
    await check(`Invalid store ${index + 1} is never replaced by a patch or full save`, async () => {
      const f = fixture(raw);
      const valid = await fixture().api.fetchLocalUserPreferences('member-a');
      await assert.rejects(f.api.updateLocalUserPreferences({ language: 'ckb' }, 'member-a'));
      await assert.rejects(f.api.saveLocalUserPreferences(valid));
      await assert.rejects(f.api.fetchLocalUserPreferences('member-a'));
      assert.equal(f.writes.length, 0);
      assert.equal(f.raw(), raw);
    });
  }

  for (const initial of [null, '[]']) {
    await check(`An actually empty store (${initial}) still supports defaults and first save`, async () => {
      const f = fixture(initial);
      const defaults = await f.api.fetchLocalUserPreferences('member-a', 'ckb');
      assert.equal(defaults.language, 'ckb');
      assert.equal(f.writes.length, 0);
      await f.api.updateLocalUserPreferences({ profileVisibility: 'none', notifications: { Sounds: false } }, 'member-a');
      assert.equal(f.rows()[0].profileVisibility, 'none');
      assert.equal(f.rows()[0].notifications.Sounds, false);
    });
  }

  await check('Valid legacy single rows retain unknown fields, language and private settings', async () => {
    const original = { userId: 'member-a', language: 'future-language', profileVisibility: 'none',
      futureField: { version: 2 }, blockedProfileIds: ['member-z'],
      privacyPreferences: { nested: { consent: false } }, languageExtras: { futureExtra: 'keep' } };
    const f = fixture(JSON.stringify(original));
    const result = await f.api.updateLocalUserPreferences({ city: 'Berlin, Germany' }, 'member-a');
    assert.equal(result.city, 'Berlin, Germany');
    for (const name of Object.keys(original)) assert.deepEqual(f.rows()[0][name], original[name]);
    assert.equal(f.rows().length, 1);
  });

  await check('Language reads and explicit writes use the registry without rewriting other owners', async () => {
    const f = fixture(JSON.stringify([{ userId: 'member-a', language: 'future-language' }, { userId: 'member-b', language: 'future-language' }]));
    assert.equal((await f.api.fetchLocalUserPreferences('member-a')).language, 'en');
    assert.equal(f.writes.length, 0);
    assert.equal(f.rows()[0].language, 'future-language');
    await f.api.updateLocalUserPreferences({ language: 'future-language' }, 'member-a');
    assert.equal(f.rows()[0].language, 'en');
    const full = await f.api.fetchLocalUserPreferences('member-a');
    full.language = 'ckb';
    await f.api.saveLocalUserPreferences(full);
    assert.equal(f.rows()[0].language, 'ckb');
    assert.equal(f.rows()[1].language, 'future-language');
  });

  await check('Other accounts are preserved exactly, including unknown fields and row order', async () => {
    const others = [{ userId: 'member-b', future: [1, 2], language: 'future-language' }, { userId: 'member-c' }];
    const f = fixture(JSON.stringify([others[0], { userId: 'member-a' }, others[1]]));
    await f.api.updateLocalUserPreferences({ language: 'ckb' }, 'member-a');
    assert.deepEqual(f.rows().filter(row => row.userId !== 'member-a'), others);
  });

  await check('Nested map patches preserve unrelated map entries and false values', async () => {
    const f = fixture(JSON.stringify([{ userId: 'member-a', notifications: { Email: true, Custom: false },
      privacyPreferences: { nested: { consent: false }, languageExtras: { future: 2 } },
      languageExtras: { kurdishVariant: 'Sorani', contentLanguage: 'Kurdish', autoTranslate: true, future: 3 } }]));
    await f.api.updateLocalUserPreferences({ notifications: { Sounds: false }, privacyPreferences: { extra: true }, languageExtras: { autoTranslate: false } }, 'member-a');
    const row = f.rows()[0];
    assert.deepEqual(row.notifications, { Email: true, Custom: false, Sounds: false });
    assert.deepEqual(row.privacyPreferences.nested, { consent: false });
    assert.equal(row.privacyPreferences.extra, true);
    assert.equal(row.privacyPreferences.languageExtras.future, 2);
    assert.equal(row.privacyPreferences.languageExtras.autoTranslate, false);
    assert.equal(row.languageExtras.future, 3);
    assert.equal(row.languageExtras.contentLanguage, 'Kurdish');
  });

  await check('Language mirrors use current known values while keeping unknown metadata', async () => {
    const f = fixture(JSON.stringify([{ userId: 'member-a',
      languageExtras: { contentLanguage: 'Kurdish', autoTranslate: false },
      privacyPreferences: { languageExtras: { contentLanguage: 'Old language', autoTranslate: true, future: 4 } } }]));
    await f.api.updateLocalUserPreferences({ languageExtras: { kurdishVariant: 'Sorani' } }, 'member-a');
    const extras = f.rows()[0].privacyPreferences.languageExtras;
    assert.equal(extras.contentLanguage, 'Kurdish');
    assert.equal(extras.autoTranslate, false);
    assert.equal(extras.future, 4);
  });

  for (const secondKind of ['same-owner-patch', 'other-owner-patch', 'full-save']) {
    await check(`Writes share one queue: ${secondKind}`, async () => {
      const started = deferred(); const resume = deferred();
      const f = fixture(null, { async read(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
      const first = f.api.updateLocalUserPreferences({ notifications: { Email: true } }, 'member-a');
      await started.promise;
      const snapshot = await fixture().api.fetchLocalUserPreferences('member-b');
      const second = secondKind === 'full-save' ? f.api.saveLocalUserPreferences(snapshot)
        : f.api.updateLocalUserPreferences({ notifications: { Sounds: false } }, secondKind === 'same-owner-patch' ? 'member-a' : 'member-b');
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(f.writes.length, 0);
      resume.resolve();
      await Promise.all([first, second]);
      const a = f.rows().find(row => row.userId === 'member-a');
      assert.equal(a.notifications.Email, true);
      if (secondKind === 'same-owner-patch') assert.equal(a.notifications.Sounds, false);
      else assert.ok(f.rows().some(row => row.userId === 'member-b'));
    });
  }

  await check('Queued callers cannot mutate submitted arrays or nested maps afterwards', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture(null, { async read(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const first = f.api.updateLocalUserPreferences({ city: 'A' }, 'member-a');
    await started.promise;
    const updates = { blockedProfileIds: ['member-z'], notifications: { Email: true }, privacyPreferences: { consent: { enabled: false } } };
    const second = f.api.updateLocalUserPreferences(updates, 'member-a');
    updates.blockedProfileIds.length = 0;
    updates.notifications.Email = false;
    updates.privacyPreferences.consent.enabled = true;
    resume.resolve();
    await Promise.all([first, second]);
    assert.deepEqual(f.rows()[0].blockedProfileIds, ['member-z']);
    assert.equal(f.rows()[0].notifications.Email, true);
    assert.equal(f.rows()[0].privacyPreferences.consent.enabled, false);
  });

  await check('A queued full save also freezes its submitted snapshot and preserves unknown properties', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture('[{"userId":"member-a","future":2}]', { async read(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const first = f.api.updateLocalUserPreferences({ city: 'A' }, 'member-b');
    await started.promise;
    const snapshot = await fixture().api.fetchLocalUserPreferences('member-a');
    const second = f.api.saveLocalUserPreferences(snapshot);
    snapshot.city = 'Changed later';
    resume.resolve(); await Promise.all([first, second]);
    const row = f.rows().find(item => item.userId === 'member-a');
    assert.equal(row.city, ''); assert.equal(row.future, 2);
  });

  for (const hook of ['read', 'beforeWrite', 'afterWrite']) {
    await check(`Failure in ${hook} never reports success or poisons later writes`, async () => {
      const f = fixture(null, { [hook](count) { if (count === 1) throw new Error('simulated failure'); } });
      await assert.rejects(f.api.updateLocalUserPreferences({ notifications: { Email: true } }, 'member-a'));
      await f.api.updateLocalUserPreferences({ notifications: { Sounds: false } }, 'member-a');
      assert.equal(f.rows()[0].notifications.Sounds, false);
      if (hook === 'afterWrite') assert.equal(f.rows()[0].notifications.Email, true);
    });
  }

  await check('A repeated explicit patch after lost acknowledgement is idempotent', async () => {
    const f = fixture(null, { afterWrite(count) { if (count === 1) throw new Error('lost acknowledgement'); } });
    const patch = { blockedProfileIds: ['member-z'] };
    await assert.rejects(f.api.updateLocalUserPreferences(patch, 'member-a'));
    await f.api.updateLocalUserPreferences(patch, 'member-a');
    assert.deepEqual(f.rows()[0].blockedProfileIds, ['member-z']);
    assert.equal(f.rows().length, 1);
  });

  await check('A repaired store can be retried explicitly without resetting the queue', async () => {
    const f = fixture('{bad');
    await assert.rejects(f.api.updateLocalUserPreferences({ language: 'ckb' }, 'member-a'));
    f.replace('[{"userId":"member-a","blockedProfileIds":["member-z"]}]');
    await f.api.updateLocalUserPreferences({ language: 'ckb' }, 'member-a');
    assert.deepEqual(f.rows()[0].blockedProfileIds, ['member-z']);
  });

  for (const owner of ['', ' ', ' member-a ', null, undefined, 4]) {
    await check(`Invalid owner ${JSON.stringify(owner)} is rejected without writes`, async () => {
      const f = fixture();
      await assert.rejects(f.api.fetchLocalUserPreferences(owner));
      await assert.rejects(f.api.updateLocalUserPreferences({ language: 'ckb' }, owner));
      assert.equal(f.writes.length, 0);
    });
  }

  for (const patch of [{ userId: 'member-b' }, { blockedProfileIds: null }, { notifications: [] },
    { profileVisibility: 'invalid' }, { languageExtras: false }, { privacyPreferences: { value: Infinity } }]) {
    await check(`Invalid patch ${JSON.stringify(patch)} is rejected before writing`, async () => {
      const f = fixture();
      await assert.rejects(f.api.updateLocalUserPreferences(patch, 'member-a'));
      assert.equal(f.writes.length, 0);
    });
  }

  await check('Returned defaults and patch results never share mutable stored state', async () => {
    const f = fixture();
    const a = await f.api.fetchLocalUserPreferences('member-a');
    a.notifications.Email = true; a.blockedProfileIds.push('member-z');
    const b = await f.api.fetchLocalUserPreferences('member-b');
    assert.equal(b.notifications.Email, false); assert.equal(b.blockedProfileIds.length, 0);
    const result = await f.api.updateLocalUserPreferences({ city: 'Berlin' }, 'member-a');
    const before = clone(f.rows());
    result.notifications.Email = true;
    assert.deepEqual(f.rows(), before);
  });

  const failed = results.filter(item => item.status !== 'PASS');
  console.log(JSON.stringify({ status: failed.length ? 'FINDINGS' : 'PASS', total: results.length,
    passed: results.length - failed.length, scope: 'Actual local preferences source with isolated in-memory AsyncStorage; no real data, backend or device writes', checks: results }, null, 2));
  if (failed.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
