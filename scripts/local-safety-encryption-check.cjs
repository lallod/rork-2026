const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadSafetyStore } = require('./lib/local-safety-storage-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const MAX = 2000000, PROJECT = 'https://fixture.invalid', LEGACY = 'kurdlove_local_moderation_queue';
const NOTIFICATIONS = 'kurdlove_local_notifications';
const modKey = (owner = 'owner-a', project = PROJECT) => 'kurdlove:local-moderation:v2:' + JSON.stringify([project, owner]);
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const secretName = key => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(key).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const notification = (id = 'notice-a', extra = {}) => ({ id, type: 'comment', userId: 'private-actor', userName: 'Member', userAvatar: '',
  message: 'Private message', timeAgo: 'Just now', read: false, ...extra });
const request = (id = 'request-a', extra = {}) => ({ id, category: 'profile', title: 'Private request', reason: 'Private reason',
  reportedBy: 'Member', reportedAt: 'Just now', severity: 'medium', status: 'open', target: 'private-target', ...extra });
const moderation = (items = [request()], extra = {}) => ({ version: 1, project: PROJECT, ownerId: 'owner-a', items, ...extra });
const definitions = [
  { kind: 'moderation', key: modKey(), original: () => moderation(),
    read: f => f.api.fetchLocalModerationItems('owner-a'),
    write: f => f.api.appendLocalModerationItem('owner-a', request('request-b', { reason: 'Another private reason' }), f.current),
    remove: async f => (await f.api.reviewLocalModerationCleanup('owner-a', f.current)).clear(),
  },
  { kind: 'notifications', key: NOTIFICATIONS, original: () => [notification('notice-a', { recipientId: 'owner-a' })],
    read: f => f.api.fetchLocalNotifications('owner-a'),
    write: f => f.api.saveLocalNotifications('owner-a', [notification('notice-b')]),
    remove: f => f.api.markLocalNotificationsRead('owner-a', [notification()]),
  },
];
function fixture(d, platform = 'ios', options = {}) {
  const memory = options.memory ?? new Map(), calls = [], state = { hook: async () => {}, current: true };
  const storage = options.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async getAllKeys() { calls.push(['keys']); await state.hook('keys'); return [...memory.keys()]; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); await state.hook('remove', key); memory.delete(key); await state.hook('removed', key); },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage, platform);
  const runtime = () => loadSafetyStore(d.kind, storage, { platform, protection, coverStorage: options.coverStorage,
    artifacts: { isLocalQaArtifactText: (...values) => values.some(value => typeof value === 'string' && value.includes('[hidden-qa]')) },
    globals: { navigator: { locks: { request: async (_name, _options, cb) => cb({}) } } } });
  return { memory, calls, state, storage, protection, runtime, api: runtime(), current: () => state.current,
    seed: value => memory.set(d.key, value), raw: () => memory.get(d.key),
    decoded: () => protection.api.readDraftRecord(d.key, memory.get(d.key), MAX),
    value: () => protection.readRecord(d.key, MAX), writes: () => calls.filter(x => x[0] === 'set').length };
}
const results = [];
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 10000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
async function main() {
  const baseline = process.argv.includes('--baseline'), n = definitions[1];
  await test('notification corrupt collection cannot be replaced by a write', async () => {
    const f = fixture(n, 'web'), raw = '[{"broken":true}]'; f.seed(raw); await assert.rejects(n.write(f)); assert.equal(f.raw(), raw);
  });
  await test('notification separator characters cannot hide a different recipient', async () => {
    const f = fixture(n, 'web'); f.seed(JSON.stringify([
      notification('b|c', { recipientId: 'a', userAvatar: 'fixture.jpg' }), notification('c', { recipientId: 'a|b', userAvatar: 'fixture.jpg' }),
    ]));
    assert.equal((await f.api.fetchLocalNotifications('a|b')).length, 1);
  });
  await test('notification queued input is detached from caller mutation', async () => {
    const f = fixture(n, 'web'), gate = deferred(), entered = deferred(); let once = true;
    f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
    const first = f.api.saveLocalNotifications('owner-b', [notification('b', { userAvatar: 'fixture.jpg' })]); await entered.promise;
    const row = notification('original', { userAvatar: 'fixture.jpg' }), list = [row]; const second = f.api.saveLocalNotifications('owner-a', list);
    row.id = 'changed'; list.push(notification('new', { userAvatar: 'fixture.jpg' })); gate.resolve(); await Promise.all([first, second]);
    assert.deepEqual((await f.api.fetchLocalNotifications('owner-a')).map(x => x.id).join(','), 'original');
  });
  if (!baseline) for (const d of definitions) for (const platform of ['ios', 'android', 'web']) {
    const check = (name, run) => test(`${platform}/${d.kind}: ${name}`, run);
    await check('absent store stays absent without key access', async () => {
      const f = fixture(d, platform); f.protection.state.available = false;
      assert.equal((await d.read(f)).length, 0); assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new write persists at the same address and survives restart', async () => {
      const f = fixture(d, platform); await d.write(f); assert.deepEqual([...f.memory.keys()], [d.key]);
      if (platform !== 'web') { assert.equal(JSON.parse(f.raw()).format, 'kurdlove.private-draft'); assert.ok(!f.raw().includes('Private')); }
      f.api = f.runtime(); assert.equal((await d.read(f)).length, 1);
    });
    await check('legacy migration preserves exact bytes, Unicode and unknown fields', async () => {
      const f = fixture(d, platform), value = d.original();
      (Array.isArray(value) ? value[0] : value).future = { text: '\u0626\u06ce\u0645\u06d5', revision: 6 };
      const raw = JSON.stringify(value, null, 2); f.seed(raw); assert.equal((await d.read(f)).length, 1);
      assert.equal(await f.decoded(), raw); const writes = f.writes(); f.api = f.runtime(); await d.read(f); assert.equal(f.writes(), writes);
    });
    for (const raw of ['', ' ', 'null', '{}', '{broken', '[null]', 'false', '1']) await check(`invalid original stays intact: ${raw}`, async () => {
      const f = fixture(d, platform); f.seed(raw); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.remove(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes() + f.protection.secrets.size, 0);
    });
    for (const committed of [false, true]) await check(`${committed ? 'lost acknowledgement' : 'failed write'} remains retryable`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async phase => { if (phase === (committed ? 'ack' : 'set')) throw Error('private disk error'); };
      await assert.rejects(d.write(f)); if (!committed) assert.equal(f.raw(), raw);
      f.state.hook = async () => {}; f.api = f.runtime(); await d.write(f);
      assert.equal((await d.read(f)).length, d.kind === 'moderation' ? 2 : 1);
    });
    await check('read failures never allow blind overwrite and queue recovers', async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async phase => { if (phase === 'get') throw Error('private disk error'); };
      await assert.rejects(d.write(f)); assert.equal(f.raw(), raw); f.state.hook = async () => {}; await d.write(f);
    });
    if (platform === 'web') {
      await check('web never accesses native keys', async () => { const f = fixture(d, platform); await d.write(f); await d.read(f); await d.remove(f); assert.equal(f.protection.state.calls.length, 0); });
      continue;
    }
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) await check(`migration ${phase} failure preserves original`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.protection.state.hook = async p => { if (phase === p) throw Error('private key error'); };
      await assert.rejects(d.read(f), e => !e.message.includes('private key error')); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
      f.protection.state.hook = async () => {}; await d.read(f); assert.equal(await f.decoded(), raw);
    });
    for (const issue of ['missing-key', 'wrong-key', 'bad-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) await check(`${issue} never authorizes replacement or deletion`, async () => {
      const f = fixture(d, platform); await d.write(f);
      if (issue === 'missing-key') f.protection.secrets.clear();
      if (issue === 'wrong-key') f.protection.secrets.set(secretName(d.key), 'ab'.repeat(32));
      if (issue === 'bad-key') f.protection.secrets.set(secretName(d.key), 'bad');
      if (issue === 'unavailable') f.protection.state.available = false;
      if (issue === 'tampered') { const value = JSON.parse(f.raw()), bytes = Buffer.from(value.combined, 'base64'); bytes[17] ^= 1; value.combined = bytes.toString('base64'); f.seed(JSON.stringify(value)); }
      if (issue === 'truncated') f.seed(f.raw().slice(0, -9));
      if (issue === 'future-envelope') f.seed(JSON.stringify({ ...JSON.parse(f.raw()), version: 99 }));
      const raw = f.raw(), writes = f.writes(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.remove(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), writes); assert.ok(!f.calls.some(x => x[0] === 'remove'));
    });
    for (const phase of ['encrypt', 'decrypt']) await check(`replacement during ${phase} is preserved`, async () => {
      const f = fixture(d, platform); await d.write(f); const replacement = JSON.stringify(d.original());
      if (phase === 'encrypt') f.seed(replacement);
      const changed = replacement + ' ';
      f.protection.state.hook = async p => { if (p === phase) f.seed(changed); };
      await assert.rejects(phase === 'encrypt' ? d.write(f) : d.read(f)); assert.equal(f.raw(), changed);
    });
    await check('authenticated invalid schema cannot be reset', async () => {
      const f = fixture(d, platform); await f.protection.api.writeDraftRecord(d.key, null, '{"broken":true}', MAX, () => {});
      const raw = f.raw(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
    });
    await check('ciphertext cannot move between storage addresses with copied key', async () => {
      const f = fixture(d, platform), foreign = d.key + '-foreign';
      await f.protection.api.writeDraftRecord(foreign, null, JSON.stringify(d.original()), MAX, () => {});
      f.seed(f.memory.get(foreign)); f.protection.secrets.set(secretName(d.key), f.protection.secrets.get(secretName(foreign)));
      const raw = f.raw(); await assert.rejects(d.read(f)); assert.equal(f.raw(), raw);
    });
    for (const over of [false, true]) await check(`Unicode payload ${over ? 'above' : 'at'} size boundary`, async () => {
      const f = fixture(d, platform), value = d.original(), target = Array.isArray(value) ? value[0] : value; target.future = '';
      target.future = '\u0626'.repeat(MAX - JSON.stringify(value).length + (over ? 1 : 0)); const raw = JSON.stringify(value); f.seed(raw);
      if (over) { await assert.rejects(d.read(f)); assert.equal(f.raw(), raw); } else { await d.read(f); assert.equal(await f.decoded(), raw); }
    });
  }
  if (!baseline) for (const platform of ['ios', 'android', 'web']) {
    const m = definitions[0];
    await test(`${platform}: moderation review is read-only and ciphertext cleanup is exact`, async () => {
      const f = fixture(m, platform); await m.write(f); const raw = f.raw(), writes = f.writes();
      f.memory.set(modKey('owner-b'), 'unrelated'); const review = await f.api.reviewLocalModerationCleanup('owner-a', f.current);
      assert.ok(Object.isFrozen(review)); assert.deepEqual(Object.keys(review).sort(), ['clear', 'count']); assert.equal(review.count, 1);
      assert.equal(f.raw(), raw); assert.equal(f.writes(), writes); await review.clear();
      assert.equal(f.raw(), undefined); assert.equal(f.memory.get(modKey('owner-b')), 'unrelated'); await assert.rejects(review.clear());
    });
    await test(`${platform}: plaintext moderation review does not migrate or authorize subsequently migrated bytes`, async () => {
      const f = fixture(m, platform), raw = JSON.stringify(m.original()); f.seed(raw);
      const review = await f.api.reviewLocalModerationCleanup('owner-a', f.current); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
      await m.read(f);
      if (platform === 'web') await review.clear();
      else { const changed = f.raw(); await assert.rejects(review.clear()); assert.equal(f.raw(), changed); await (await f.api.reviewLocalModerationCleanup('owner-a', f.current)).clear(); }
    });
    await test(`${platform}: unknown legacy moderation origin blocks read, append and cleanup unopened`, async () => {
      const f = fixture(m, platform); f.seed(JSON.stringify(m.original())); f.memory.set(LEGACY, 'private unbound old requests'); const before = [...f.memory];
      await assert.rejects(m.read(f)); await assert.rejects(m.write(f)); await assert.rejects(m.remove(f));
      assert.deepEqual([...f.memory], before); assert.ok(!f.calls.some(x => x[0] === 'get')); assert.equal(f.protection.state.calls.length, 0);
    });
    await test(`${platform}: moderation append preserves unknown envelope fields and hidden records`, async () => {
      const f = fixture(m, platform), hidden = request('[hidden-qa]', { future: { keep: true } }), original = moderation([hidden], { future: { revision: 2 } });
      f.seed(JSON.stringify(original)); await m.write(f); const value = await f.value();
      assert.deepEqual(value.future, original.future); assert.deepEqual(value.items[1], hidden); assert.equal((await m.read(f)).length, 1);
    });
    for (const field of ['ownerId', 'project', 'version']) await test(`${platform}: moderation rejects mismatched ${field}`, async () => {
      const f = fixture(m, platform), raw = JSON.stringify(moderation([request()], { [field]: 'other' })); f.seed(raw);
      await assert.rejects(m.read(f)); await assert.rejects(m.write(f)); await assert.rejects(m.remove(f)); assert.equal(f.raw(), raw);
    });
    await test(`${platform}: notification old unowned and hidden rows remain intact`, async () => {
      const f = fixture(n, platform), legacy = notification('legacy', { future: { keep: true } }), hidden = notification('[hidden-qa]', { recipientId: 'owner-b' });
      f.seed(JSON.stringify([legacy, hidden])); await n.write(f); await n.remove(f);
      assert.deepEqual((await f.value()).slice(0, 2), [legacy, hidden]); assert.equal((await f.api.fetchLocalNotifications('owner-b')).length, 0);
      assert.equal((await n.read(f))[0].recipientId, undefined);
    });
    for (const patch of [{ type: ['comment'] }, { read: 'false' }, { id: ' ' }, { userId: ' padded ' },
      { recipientId: '' }, { userName: 1 }, { createdAt: 'invalid' }, { entityType: 'unknown' }, { entityId: '' }]) {
      await test(`${platform}: malformed notification ${Object.keys(patch)[0]} cannot be discarded`, async () => {
        const f = fixture(n, platform), raw = JSON.stringify([notification('bad', { recipientId: 'owner-a', ...patch })]); f.seed(raw);
        await assert.rejects(n.read(f)); await assert.rejects(n.write(f)); await assert.rejects(n.remove(f)); assert.equal(f.raw(), raw);
      });
    }
    await test(`${platform}: duplicate notification identities never discard later metadata`, async () => {
      const f = fixture(n, platform), raw = JSON.stringify([notification('same', { recipientId: 'owner-a' }), notification('same', { recipientId: 'owner-a', message: 'Different' })]); f.seed(raw);
      await assert.rejects(n.read(f)); await assert.rejects(n.write(f)); assert.equal(f.raw(), raw);
    });
    await test(`${platform}: notification read queue snapshots IDs and preserves later arrivals`, async () => {
      const f = fixture(n, platform); await f.api.saveLocalNotifications('owner-a', [notification('a'), notification('b')]);
      const gate = deferred(), reached = deferred(); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; reached.resolve(); await gate.promise; } };
      const first = f.api.saveLocalNotifications('owner-b', [notification('foreign')]); await reached.promise;
      const list = [notification('a')], second = f.api.markLocalNotificationsRead('owner-a', list); list[0].id = 'b';
      gate.resolve(); await Promise.all([first, second]); const rows = await n.read(f);
      assert.equal(rows.find(x => x.id === 'a').read, true); assert.equal(rows.find(x => x.id === 'b').read, false);
      assert.equal((await f.api.fetchLocalNotifications('owner-b'))[0].read, false);
    });
    await test(`${platform}: invalid notification input rejects before storage`, async () => {
      const f = fixture(n, platform);
      for (const owner of ['', ' padded ', null, 1]) {
        await assert.rejects(f.api.fetchLocalNotifications(owner)); await assert.rejects(f.api.saveLocalNotifications(owner, [notification()]));
        await assert.rejects(f.api.markLocalNotificationsRead(owner, []));
      }
      await assert.rejects(f.api.saveLocalNotifications('owner-a', [notification('foreign', { recipientId: 'owner-b' })]));
      await assert.rejects(f.api.markLocalNotificationsRead('owner-a', [notification()], ''));
      await assert.rejects(f.api.saveLocalNotifications('owner-a', [notification(), notification()])); assert.equal(f.calls.length, 0);
    });
  }
  if (!baseline) for (const platform of ['ios', 'android']) {
    const m = definitions[0];
    await test(`${platform}: moderation key loss after review cannot authorize removal`, async () => {
      const f = fixture(m, platform); await m.write(f); const review = await f.api.reviewLocalModerationCleanup('owner-a', f.current), raw = f.raw();
      f.protection.secrets.clear(); await assert.rejects(review.clear()); assert.equal(f.raw(), raw); assert.ok(!f.calls.some(x => x[0] === 'remove'));
    });
    for (const operation of ['append', 'migration']) for (const reason of ['departure', 'legacy-arrival']) await test(`${platform}: moderation ${operation} stops on ${reason} during encryption`, async () => {
      const f = fixture(m, platform), raw = JSON.stringify(m.original()); f.seed(raw);
      f.protection.state.hook = async phase => { if (phase === 'encrypt') {
        if (reason === 'departure') f.state.current = false; else f.memory.set(LEGACY, 'unlinked');
      } };
      const run = operation === 'append' ? m.write(f) : f.api.appendLocalModerationItem('owner-a', request(), f.current);
      await assert.rejects(run); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
    });
    for (const change of ['departure', 'replacement', 'legacy-arrival']) await test(`${platform}: moderation guarded remove rechecks ${change} inside native lock`, async () => {
      const covers = await coverFixture(platform), dispatched = deferred(), entered = deferred(), release = deferred(); let lock;
      const coverStorage = { createLocalEventCoverStorage(storage) {
        const native = covers.files.storage.createLocalEventCoverStorage(storage), remove = native.removeItemWithGuard;
        native.removeItemWithGuard = async (...args) => {
          lock = covers.files.ownership.withLocalEventCoverAccess(async () => { entered.resolve(); await release.promise; });
          await entered.promise; const pending = remove(...args); dispatched.resolve(); return pending;
        };
        return native;
      } };
      const protection = draftEncryptionFixture(covers.storage, platform, new Map(), { coverStorage });
      const f = fixture(m, platform, { ...covers, protection, coverStorage }); await m.write(f);
      const review = await f.api.reviewLocalModerationCleanup('owner-a', f.current), raw = f.raw(), rejected = assert.rejects(review.clear());
      await dispatched.promise;
      if (change === 'departure') f.state.current = false;
      if (change === 'replacement') f.seed(JSON.stringify(m.original()));
      if (change === 'legacy-arrival') f.memory.set(LEGACY, 'unlinked');
      const expected = f.raw(); release.resolve(); await lock; await rejected;
      assert.equal(f.raw(), expected); assert.ok(f.raw()); if (change !== 'replacement') assert.equal(f.raw(), raw);
    });
    await test(`${platform}: moderation cleanup releases the actual encrypted image claim`, async () => {
      const covers = await coverFixture(platform), f = fixture(m, platform, { ...covers, coverStorage: covers.files.storage });
      f.seed(JSON.stringify(moderation([request()], { attachment: covers.uri }))); await m.read(f); await covers.lease.release();
      assert.equal((await covers.collect()).removed, 0); await m.remove(f); assert.equal((await covers.collect()).removed, 1);
    });
    await test(`${platform}: notifications retain actual image claims while records survive`, async () => {
      const covers = await coverFixture(platform), f = fixture(n, platform, covers);
      await f.api.saveLocalNotifications('owner-a', [notification('photo', { userAvatar: covers.uri })]); await covers.lease.release();
      assert.equal((await covers.collect()).removed, 0); await f.api.markLocalNotificationsRead('owner-a', [notification('photo')]);
      assert.equal((await covers.collect()).removed, 0); await f.api.saveLocalNotifications('owner-a', []); assert.equal((await covers.collect()).removed, 1);
    });
  }
  const files = ['rork-2026-main/expo/lib/moderation/localModeration.ts', 'rork-2026-main/expo/lib/notifications/localNotifications.ts',
    'rork-2026-main/expo/lib/events/localEventCoverStorage.ts', 'rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'rork-2026-main/expo/lib/social/localSocialStorage.ts',
    'scripts/lib/local-safety-storage-fixture.cjs', 'scripts/local-safety-encryption-check.cjs'];
  const output = { checkedAt: new Date().toISOString(), baseline, sources: files.map(file => ({ file, sha256: hash(file) })),
    limitations: ['Actual source/AES-GCM; OS storage and restart simulated', 'No physical acceptance, push delivery or live moderation'],
    ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, results };
  if (process.argv.includes('--save-evidence')) {
    const dir = path.resolve('docs/verification/b05-local-safety-2026-10-04'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, baseline ? 'baseline.json' : 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({ ...output, sources: undefined, results: results.filter(x => x.status !== 'PASS') }, null, 2)); if (!output.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
