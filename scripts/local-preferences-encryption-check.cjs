const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadLocalPreferences } = require('./lib/local-preferences-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const KEY = 'kurdlove_local_user_preferences', MAX = 2000000;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const secretName = key => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(key).digest('hex');
const row = (userId = 'local-a', extra = {}) => ({ userId, city: 'Private city', language: 'ckb',
  blockedProfileIds: ['private-blocked-id'], hiddenProfileIds: ['private-hidden-id'],
  profileVisibility: 'none', showReadReceipts: false, notifications: { Email: false },
  privacyPreferences: { consent: { enabled: false }, future: '\u0626\u06ce\u0645\u06d5' }, ...extra });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function fixture(platform = 'ios') {
  const memory = new Map(), calls = [], state = { hook: async () => {} };
  const storage = {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); memory.delete(key); },
  };
  const protection = draftEncryptionFixture(storage, platform);
  const runtime = () => loadLocalPreferences(storage, protection);
  return { memory, calls, state, storage, protection, runtime, api: runtime(),
    rows: () => protection.readRecord(KEY, MAX),
    decoded: () => protection.api.readDraftRecord(KEY, memory.get(KEY), MAX) };
}
function encrypted(raw) {
  assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  for (const text of ['Private city', 'local-a', 'private-blocked-id', 'private-hidden-id']) assert.ok(!raw.includes(text));
}
const rejects = action => assert.rejects(action, error => !error.message.includes('private provider secret'));
function settingsSave(globals) {
  const file = 'rork-2026-main/expo/app/settings-detail.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let target;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'savePreference') target = node;
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(target);
  return evaluate(`module.exports = ${target.getText(source)}`, 'settings-save.ts', { globals });
}
async function main() {
  const results = [];
  const test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); } };
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    await check('absent collection returns detached defaults without key access', async () => {
      const f = fixture(platform); f.protection.state.available = false;
      const a = await f.api.fetchLocalUserPreferences('local-a', 'ckb'); a.blockedProfileIds.push('changed');
      const b = await f.api.fetchLocalUserPreferences('local-b');
      assert.equal(a.language, 'ckb'); assert.deepEqual(Array.from(b.blockedProfileIds), []);
      assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new explicit patch encrypts the existing address and survives restart', async () => {
      const f = fixture(platform); await f.api.updateLocalUserPreferences(row(), 'local-a');
      encrypted(f.memory.get(KEY)); assert.deepEqual([...f.memory.keys()], [KEY]);
      const loaded = await f.runtime().fetchLocalUserPreferences('local-a');
      assert.equal(loaded.profileVisibility, 'none'); assert.equal(loaded.showReadReceipts, false);
      assert.deepEqual(Array.from(loaded.blockedProfileIds), row().blockedProfileIds); assert.equal(loaded.project, undefined);
    });
    for (const shape of ['single', 'array', 'empty']) {
      await check(`${shape} legacy migration preserves exact bytes and unknown fields`, async () => {
        const f = fixture(platform), value = shape === 'empty' ? [] : shape === 'single' ? row() : [row(), row('local-b', { future: { version: 4 } })];
        const raw = JSON.stringify(value, null, 2); f.memory.set(KEY, raw);
        await f.api.fetchLocalUserPreferences('local-a'); encrypted(f.memory.get(KEY)); assert.equal(await f.decoded(), raw);
        const count = f.calls.filter(x => x[0] === 'set').length;
        await f.runtime().fetchLocalUserPreferences('local-b'); assert.equal(f.calls.filter(x => x[0] === 'set').length, count);
      });
    }
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
      for (const action of ['read', 'patch']) {
        await check(`${action}: ${phase} failure preserves plaintext and retry`, async () => {
          const f = fixture(platform), raw = JSON.stringify([row()]); f.memory.set(KEY, raw);
          f.protection.state.hook = async name => { if (name === phase) throw Error('private provider secret'); };
          const run = () => action === 'read' ? f.api.fetchLocalUserPreferences('local-a') : f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a');
          await rejects(run); assert.equal(f.memory.get(KEY), raw); assert.equal(f.calls.filter(x => x[0] === 'set').length, 0);
          f.protection.state.hook = async () => {}; f.api = f.runtime(); await run(); encrypted(f.memory.get(KEY));
        });
      }
    }
    for (const issue of ['missing-key', 'wrong-key', 'bad-key', 'unavailable', 'cipher', 'truncated', 'envelope']) {
      await check(`${issue} blocks reads, patches and full saves without reset`, async () => {
        const f = fixture(platform); await f.api.updateLocalUserPreferences(row(), 'local-a');
        const full = await f.api.fetchLocalUserPreferences('local-a');
        if (issue === 'missing-key') f.protection.secrets.clear();
        if (issue === 'wrong-key') f.protection.secrets.set(secretName(KEY), 'ab'.repeat(32));
        if (issue === 'bad-key') f.protection.secrets.set(secretName(KEY), 'bad');
        if (issue === 'unavailable') f.protection.state.available = false;
        if (issue === 'cipher') { const data = JSON.parse(f.memory.get(KEY)), bytes = Buffer.from(data.combined, 'base64'); bytes[17] ^= 1; data.combined = bytes.toString('base64'); f.memory.set(KEY, JSON.stringify(data)); }
        if (issue === 'truncated') f.memory.set(KEY, f.memory.get(KEY).slice(0, -9));
        if (issue === 'envelope') f.memory.set(KEY, JSON.stringify({ ...JSON.parse(f.memory.get(KEY)), version: 4 }));
        const raw = f.memory.get(KEY), writes = f.calls.filter(x => x[0] === 'set').length;
        await rejects(() => f.api.fetchLocalUserPreferences('local-a'));
        await rejects(() => f.api.fetchLocalUserPreferences('local-b'));
        await rejects(() => f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a'));
        await rejects(() => f.api.saveLocalUserPreferences(full));
        assert.equal(f.memory.get(KEY), raw); assert.equal(f.calls.filter(x => x[0] === 'set').length, writes);
        assert.equal(f.calls.filter(x => x[0] === 'remove').length, 0);
      });
    }
    for (const raw of ['', ' ', '{bad', 'null', 'false', '1', '{}', '[null]', JSON.stringify([row(), row()]),
      JSON.stringify([row(), { userId: 'local-b', notifications: [] }]), JSON.stringify(row('local-a', { blockedProfileIds: [1] })),
      JSON.stringify(row('local-a', { profileVisibility: ['none'] })), JSON.stringify(row('local-a', { messagePermission: ['nobody'] })),
      JSON.stringify(row('local-a', { languageExtras: { autoTranslate: 'false' } }))]) {
      await check(`invalid legacy collection is preserved: ${raw.slice(0, 30)}`, async () => {
        const f = fixture(platform); f.memory.set(KEY, raw);
        await rejects(() => f.api.fetchLocalUserPreferences('local-a'));
        await rejects(() => f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a'));
        assert.equal(f.memory.get(KEY), raw); assert.equal(f.protection.secrets.size, 0);
      });
    }
    await check('authenticated invalid payload cannot silently become defaults', async () => {
      const f = fixture(platform); await f.protection.api.writeDraftRecord(KEY, null, '{"userId":"local-a","blockedProfileIds":null}', MAX, () => {});
      const raw = f.memory.get(KEY); await rejects(() => f.api.fetchLocalUserPreferences('local-a'));
      await rejects(() => f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a')); assert.equal(f.memory.get(KEY), raw);
    });
    await check('array-valued privacy choices are rejected before patch persistence', async () => {
      const f = fixture(platform);
      for (const patch of [{ profileVisibility: ['none'] }, { messagePermission: ['nobody'] }]) {
        await rejects(() => f.api.updateLocalUserPreferences(patch, 'local-a'));
        await rejects(() => f.api.saveLocalUserPreferences(row('local-a', patch)));
      }
      assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    for (const committed of [false, true]) {
      for (const action of ['read', 'patch', 'save']) {
        await check(`${action}: ${committed ? 'lost acknowledgement' : 'write failure'} stays uncertain and retryable`, async () => {
          const f = fixture(platform), raw = JSON.stringify([row()]); f.memory.set(KEY, raw);
          const full = { ...row(), city: 'New city' };
          f.state.hook = async name => { if (name === (committed ? 'ack' : 'set')) throw Error('private provider secret'); };
          const run = () => action === 'read' ? f.api.fetchLocalUserPreferences('local-a') : action === 'patch'
            ? f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a') : f.api.saveLocalUserPreferences(full);
          await rejects(run); if (committed) encrypted(f.memory.get(KEY)); else assert.equal(f.memory.get(KEY), raw);
          f.state.hook = async () => {}; f.api = f.runtime(); await run();
          const items = await f.rows(); assert.equal(items.length, 1); assert.deepEqual(items[0].blockedProfileIds, row().blockedProfileIds);
        });
      }
    }
    for (const action of ['read', 'patch']) {
      await check(`${action}: external replacement during encryption remains untouched`, async () => {
        const f = fixture(platform), changed = JSON.stringify([row('local-b')]); f.memory.set(KEY, JSON.stringify([row()]));
        f.protection.state.hook = async phase => { if (phase === 'encrypt') f.memory.set(KEY, changed); };
        await rejects(() => action === 'read' ? f.api.fetchLocalUserPreferences('local-a') : f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a'));
        assert.equal(f.memory.get(KEY), changed);
      });
    }
    await check('external replacement during decryption is not returned as the current collection', async () => {
      const f = fixture(platform); await f.api.updateLocalUserPreferences(row(), 'local-a');
      const changed = JSON.stringify([row('local-b')]); f.protection.state.hook = async phase => { if (phase === 'decrypt') f.memory.set(KEY, changed); };
      await rejects(() => f.api.fetchLocalUserPreferences('local-a')); assert.equal(f.memory.get(KEY), changed);
    });
    await check('key loss after commit does not authorize a replacement identity or preferences', async () => {
      const f = fixture(platform); f.state.hook = async phase => { if (phase === 'ack') f.protection.secrets.clear(); };
      await rejects(() => f.api.updateLocalUserPreferences(row(), 'local-a')); const raw = f.memory.get(KEY); encrypted(raw);
      await rejects(() => f.api.updateLocalUserPreferences({ city: 'Replacement' }, 'local-a')); assert.equal(f.memory.get(KEY), raw);
    });
    await check('same queue orders migration, patches and readers across owners', async () => {
      const f = fixture(platform), reached = deferred(), gate = deferred(); f.memory.set(KEY, JSON.stringify([row()]));
      let once = true; f.protection.state.hook = async phase => { if (phase === 'encrypt' && once) { once = false; reached.resolve(); await gate.promise; } };
      const reading = f.api.fetchLocalUserPreferences('local-a'); await reached.promise;
      const first = f.api.updateLocalUserPreferences({ notifications: { Sounds: false } }, 'local-a');
      const second = f.api.updateLocalUserPreferences(row('local-b'), 'local-b');
      const latest = f.api.fetchLocalUserPreferences('local-a'); gate.resolve();
      await Promise.all([reading, first, second]); const value = await latest;
      assert.equal(value.notifications.Sounds, false); const items = await f.rows();
      assert.deepEqual(items.map(x => x.userId), ['local-a', 'local-b']); assert.deepEqual(items[1].blockedProfileIds, row().blockedProfileIds);
    });
    await check('queued patch pins the original owner and snapshots nested inputs', async () => {
      const f = fixture(platform), reached = deferred(), gate = deferred(); let once = true;
      f.protection.state.hook = async phase => { if (phase === 'encrypt' && once) { once = false; reached.resolve(); await gate.promise; } };
      const first = f.api.updateLocalUserPreferences(row('local-b'), 'local-b'); await reached.promise;
      let owner = 'local-a'; const patch = row(owner); const second = f.api.updateLocalUserPreferences(patch, owner);
      owner = 'local-b'; patch.userId = owner; patch.blockedProfileIds.length = 0; patch.privacyPreferences.consent.enabled = true;
      gate.resolve(); await Promise.all([first, second]);
      const saved = (await f.rows()).find(x => x.userId === 'local-a'); assert.deepEqual(saved.blockedProfileIds, row().blockedProfileIds);
      assert.equal(saved.privacyPreferences.consent.enabled, false);
    });
    await check('full saves and nested patches preserve other owners and unknown fields', async () => {
      const f = fixture(platform), other = row('local-b', { future: { version: 2 } });
      f.memory.set(KEY, JSON.stringify([other, row('local-a', { future: 8, languageExtras: { contentLanguage: 'Kurdish', autoTranslate: false, future: 9 } })]));
      const full = await f.api.fetchLocalUserPreferences('local-a'); full.city = 'New city'; await f.api.saveLocalUserPreferences(full);
      await f.api.updateLocalUserPreferences({ notifications: { Sounds: false }, languageExtras: { kurdishVariant: 'Sorani' } }, 'local-a');
      const [b, a] = await f.rows(); assert.deepEqual(b, other); assert.equal(a.future, 8); assert.equal(a.languageExtras.future, 9);
      assert.equal(a.notifications.Email, false); assert.equal(a.notifications.Sounds, false); assert.equal(a.privacyPreferences.languageExtras.autoTranslate, false);
    });
    for (const over of [false, true]) {
      await check(`Unicode collection ${over ? 'above' : 'at'} size bound`, async () => {
        const f = fixture(platform), value = row('local-a', { future: '' }), size = JSON.stringify([value]).length;
        value.future = '\u0626'.repeat(MAX - size + (over ? 1 : 0)); const raw = JSON.stringify([value]); f.memory.set(KEY, raw);
        if (over) { await rejects(() => f.api.fetchLocalUserPreferences('local-a')); assert.equal(f.memory.get(KEY), raw); }
        else { await f.api.fetchLocalUserPreferences('local-a'); assert.equal(await f.decoded(), raw); }
      });
    }
    await check('oversized explicit update cannot replace a valid encrypted collection', async () => {
      const f = fixture(platform); await f.api.updateLocalUserPreferences(row(), 'local-a'); const raw = f.memory.get(KEY);
      await rejects(() => f.api.updateLocalUserPreferences({ privacyPreferences: { big: 'a'.repeat(MAX) } }, 'local-a'));
      assert.equal(f.memory.get(KEY), raw);
    });
    await check('copied ciphertext and key from another address fail authentication', async () => {
      const f = fixture(platform), foreign = 'kurdlove_other_preferences';
      await f.protection.api.writeDraftRecord(foreign, null, JSON.stringify([row()]), MAX, () => {});
      f.memory.set(KEY, f.memory.get(foreign)); f.protection.secrets.set(secretName(KEY), f.protection.secrets.get(secretName(foreign)));
      const raw = f.memory.get(KEY); await rejects(() => f.api.fetchLocalUserPreferences('local-a')); assert.equal(f.memory.get(KEY), raw);
    });
    await check('future language normalization affects views only during migration', async () => {
      const f = fixture(platform), raw = JSON.stringify(row('local-a', { language: 'future-language' })); f.memory.set(KEY, raw);
      assert.equal((await f.api.fetchLocalUserPreferences('local-a')).language, 'en'); assert.equal(await f.decoded(), raw);
    });
    for (const outcome of ['success', 'key-failure', 'departure']) {
      await check(`actual settings save handles ${outcome} without false UI success`, async () => {
        const f = fixture(platform), calls = []; let current = true, pending;
        const save = settingsSave({ settingsAccount: { isCurrent: () => current }, pendingPreferenceKeys: new Set(),
          isLiveMode: false, liveCurrentUserId: 'local-a', canSelectPremiumVisibility: false,
          setPreferencePending: (...args) => calls.push(['pending', ...args]),
          queryClient: { setQueryData: (...args) => calls.push(['cache', ...args]) }, preferencesQueryKey: ['local', 'local-a'],
          updateCurrentUserVisibility: value => calls.push(['visibility', value]), setSaveNotice: value => calls.push(['notice', value]),
          updateLocalUserPreferences: (...args) => (pending = f.api.updateLocalUserPreferences(...args)),
        });
        if (outcome === 'key-failure') f.protection.state.available = false;
        if (outcome === 'departure') f.protection.state.hook = async phase => { if (phase === 'encrypt') current = false; };
        save({ profileVisibility: 'none' }, () => calls.push(['rollback']));
        await pending.catch(() => {}); await new Promise(resolve => setImmediate(resolve));
        if (outcome === 'success') {
          assert.equal(calls.filter(x => x[0] === 'cache').length, 1);
          assert.ok(calls.some(x => x[0] === 'notice' && x[1] === 'Settings saved'));
        } else {
          assert.equal(calls.filter(x => x[0] === 'cache' || x[0] === 'visibility').length, 0);
          assert.ok(!calls.some(x => x[1] === 'Settings saved'));
          assert.equal(calls.filter(x => x[0] === 'rollback').length, outcome === 'key-failure' ? 1 : 0);
        }
        if (outcome === 'departure') assert.equal((await f.rows())[0].userId, 'local-a');
      });
    }
  }
  await test('web keeps plaintext, merge semantics and no native key calls', async () => {
    const f = fixture('web'), raw = JSON.stringify(row()); f.memory.set(KEY, raw);
    await f.api.fetchLocalUserPreferences('local-a'); assert.equal(f.memory.get(KEY), raw);
    await f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a'); assert.equal(JSON.parse(f.memory.get(KEY))[0].city, 'New city');
    assert.equal(f.protection.state.calls.length, 0);
  });
  await test('web also preserves external changes detected while reading', async () => {
    const f = fixture('web'), raw = JSON.stringify([row()]), changed = JSON.stringify([row('local-b')]); f.memory.set(KEY, raw);
    let count = 0; f.state.hook = async phase => { if (phase === 'get' && ++count === 2) f.memory.set(KEY, changed); };
    await rejects(() => f.api.fetchLocalUserPreferences('local-a')); assert.equal(f.memory.get(KEY), changed);
  });
  await test('web rejects malformed privacy enums instead of opening their defaults', async () => {
    for (const patch of [{ profileVisibility: ['none'] }, { messagePermission: ['nobody'] }]) {
      const f = fixture('web'), raw = JSON.stringify(row('local-a', patch)); f.memory.set(KEY, raw);
      await rejects(() => f.api.fetchLocalUserPreferences('local-a')); await rejects(() => f.api.updateLocalUserPreferences({ city: 'New city' }, 'local-a'));
      assert.equal(f.memory.get(KEY), raw); assert.equal(f.protection.state.calls.length, 0);
    }
  });
  const failed = results.filter(x => x.status !== 'PASS');
  const sources = ['rork-2026-main/expo/lib/settings/localPreferences.ts', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
    'rork-2026-main/expo/app/settings-detail.tsx',
    'scripts/lib/local-preferences-fixture.cjs', 'scripts/local-preferences-storage-check.cjs', 'scripts/local-preferences-encryption-check.cjs'];
  const result = { checkedAt: new Date().toISOString(), status: failed.length ? 'FAIL' : 'PASS', total: results.length, passed: results.length - failed.length,
    scope: 'Actual local preferences and encryption source with Node AES-GCM; OS storage and restarts simulated. Device-local collection, not live authorization, physical device or backup proof.',
    sources: sources.map(file => ({ file, sha256: hash(file) })), checks: results };
  if (process.argv.includes('--save-evidence')) { const dir = path.resolve('docs/verification/b05-local-preferences-2026-10-04'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(result, null, 2) + '\n'); }
  console.log(JSON.stringify(result, null, 2)); if (failed.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, row, KEY, MAX };
