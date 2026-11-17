const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadLocalSocial } = require('./lib/local-social-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const MAX = 2000000, DATE = '2026-10-04T10:00:00.000Z';
const copy = value => JSON.parse(JSON.stringify(value));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const secretName = key => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(key).digest('hex');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const stores = [
  { name: 'localDatingActions', key: 'kurdlove_local_dating_actions',
    row: (owner = 'owner-a', target = 'private-target') => ({ userId: owner, profileId: target, action: 'like', createdAt: DATE, isSynthetic: true }),
    read: (api, owner = 'owner-a') => api.fetchLocalDatingActions(owner),
    set: (api, owner = 'owner-a', target = 'private-target') => api.saveLocalDatingAction(owner, target, 'superlike'),
    remove: api => api.removeLocalDatingAction('owner-a', 'private-target'),
    invalid: [{ action: 'other' }, { createdAt: 'bad' }, { isSynthetic: 'true' }, { profileId: '' }, { userId: ' owner-a' }],
  },
  { name: 'localFollows', key: 'kurdlove_local_profile_follows',
    row: (owner = 'owner-a', target = 'private-target') => ({ userId: owner, profileId: target, following: true, updatedAt: DATE }),
    read: (api, owner = 'owner-a') => api.fetchLocalFollowIds(owner),
    set: (api, owner = 'owner-a', target = 'private-target') => api.saveLocalFollowState(owner, target, true),
    remove: api => api.saveLocalFollowState('owner-a', 'private-target', false),
    invalid: [{ following: 'true' }, { updatedAt: 'bad' }, { profileId: '' }, { userId: ' owner-a' }],
  },
  { name: 'localSaved', key: 'kurdlove_local_saved_items',
    row: (owner = 'owner-a', target = 'private-target') => ({ userId: owner, entityId: target, entityType: 'post', id: `${owner}-${target}`, createdAt: DATE, entityTitle: 'Private title' }),
    read: (api, owner = 'owner-a', signal) => api.fetchLocalSavedItems(owner, signal),
    set: (api, owner = 'owner-a', target = 'private-target') => api.setLocalSavedItem({ userId: owner, entityId: target, entityType: 'post', entityTitle: 'Private title' }, true),
    remove: api => api.setLocalSavedItem({ userId: 'owner-a', entityId: 'private-target', entityType: 'post' }, false),
    invalid: [{ createdAt: 'bad' }, { entityType: 'other' }, { entityId: '' }, { userId: ' owner-a' }],
  },
];
function fixture(store, platform = 'ios') {
  const memory = new Map(), calls = [], state = { hook: async () => {} };
  const storage = {
    async getItem(key) { calls.push(['get', key]); const value = memory.get(key) ?? null; await state.hook('get', key); return value; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); memory.delete(key); },
  };
  const protection = draftEncryptionFixture(storage, platform);
  const runtime = () => loadLocalSocial(store.name, storage, protection);
  return { memory, calls, state, protection, storage, runtime, api: runtime(),
    raw: () => memory.get(store.key), seed: value => memory.set(store.key, value),
    decoded: () => protection.api.readDraftRecord(store.key, memory.get(store.key), MAX),
    rows: () => protection.readRecord(store.key, MAX),
    writes: () => calls.filter(x => x[0] === 'set').length,
  };
}
function encrypted(raw) {
  assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  for (const value of ['owner-a', 'private-target', 'Private title']) assert.ok(!raw.includes(value));
}
async function main() {
  const results = [], baseline = process.argv.includes('--baseline');
  const test = async (name, run) => {
    let timer;
    try {
      await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 10000); })]);
      results.push({ name, status: 'PASS' });
    } catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); }
    finally { clearTimeout(timer); }
  };
  for (const s of stores.slice(0, 2)) {
    await test(`${s.name}: damaged collection blocks writes instead of discarding records`, async () => {
      const f = fixture(s, 'web'), original = JSON.stringify([s.row(), { broken: true }]); f.seed(original);
      await assert.rejects(s.set(f.api)); assert.equal(f.raw(), original); assert.equal(f.writes(), 0);
    });
    await test(`${s.name}: concurrent owners retain both intents`, async () => {
      const f = fixture(s, 'web'), reached = deferred(), gate = deferred(); let first = true;
      f.state.hook = async phase => { if (phase === 'get' && first) { first = false; reached.resolve(); await gate.promise; } };
      const a = s.set(f.api); await reached.promise; const b = s.set(f.api, 'owner-b');
      await new Promise(r => setImmediate(r)); gate.resolve(); await Promise.all([a, b]);
      assert.deepEqual((await f.rows()).map(x => x.userId).sort(), ['owner-a', 'owner-b']);
    });
  }
  if (!baseline) for (const s of stores) for (const platform of ['ios', 'android', 'web']) {
    const testStore = (name, run) => test(`${platform}/${s.name}: ${name}`, run);
    await testStore('absent store returns empty without creating keys or records', async () => {
      const f = fixture(s, platform); f.protection.state.available = false;
      assert.equal((await s.read(f.api)).length, 0); assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await testStore('new write uses same address and survives runtime restart', async () => {
      const f = fixture(s, platform); await s.set(f.api);
      if (platform !== 'web') encrypted(f.raw()); else assert.ok(Array.isArray(JSON.parse(f.raw())));
      assert.deepEqual([...f.memory.keys()], [s.key]); assert.equal((await s.read(f.runtime())).length, 1);
      assert.equal((await s.read(f.runtime(), 'owner-b')).length, 0);
    });
    await testStore('migration preserves exact whitespace, Unicode and unknown fields', async () => {
      const f = fixture(s, platform), value = [{ ...s.row(), future: { text: '\u0626\u06ce\u0645\u06d5', version: 9 } }, s.row('owner-b')];
      const original = JSON.stringify(value, null, 2); f.seed(original); await s.read(f.api);
      assert.equal(await f.decoded(), original); if (platform !== 'web') encrypted(f.raw());
      const writes = f.writes(); await s.read(f.runtime()); assert.equal(f.writes(), writes);
    });
    await testStore('explicit changes preserve foreign and unknown own metadata', async () => {
      const f = fixture(s, platform), a = { ...s.row(), extra: { retain: true } }, b = { ...s.row('owner-b'), extra: [1, 2] };
      f.seed(JSON.stringify([a, b])); await s.set(f.api); const rows = await f.rows();
      assert.deepEqual(rows.find(x => x.userId === 'owner-b'), b);
      assert.deepEqual(rows.find(x => x.userId === 'owner-a').extra, a.extra);
      await s.remove(f.api); assert.deepEqual((await f.rows()).find(x => x.userId === 'owner-b'), b);
    });
    for (const original of ['', '{bad', 'null', '{}', '[null]', JSON.stringify([s.row(), s.row()]),
      ...s.invalid.map(patch => JSON.stringify([s.row(), { ...s.row('owner-b'), ...patch }]))]) {
      await testStore(`invalid legacy retained: ${original.slice(0, 32)}`, async () => {
        const f = fixture(s, platform); f.seed(original);
        await assert.rejects(s.read(f.api)); await assert.rejects(s.set(f.api)); await assert.rejects(s.remove(f.api));
        assert.equal(f.raw(), original); assert.equal(f.writes() + f.protection.secrets.size, 0);
      });
    }
    for (const committed of [false, true]) await testStore(`${committed ? 'lost acknowledgement' : 'write rejection'} preserves retry intent`, async () => {
      const f = fixture(s, platform), original = JSON.stringify([s.row('owner-b')]); f.seed(original);
      f.state.hook = async phase => { if (phase === (committed ? 'ack' : 'set')) throw Error('isolated-write'); };
      await assert.rejects(s.set(f.api)); if (!committed) assert.equal(f.raw(), original);
      f.state.hook = async () => {}; await s.set(f.runtime());
      assert.equal((await f.rows()).length, 2); assert.equal((await s.read(f.runtime())).length, 1);
    });
    await testStore('read/write queue does not lose owners and recovers after error', async () => {
      const f = fixture(s, platform);
      await Promise.all([s.set(f.api), s.set(f.api, 'owner-b'), s.set(f.api, 'owner-a', 'another-target')]);
      assert.equal((await f.rows()).length, 3); assert.equal((await s.read(f.api)).length, 2);
      f.state.hook = async phase => { if (phase === 'get') throw Error('isolated-read'); };
      await assert.rejects(s.read(f.api)); f.state.hook = async () => {}; assert.equal((await s.read(f.api)).length, 2);
    });
    await testStore('invalid owner cannot read, write or delete', async () => {
      const f = fixture(s, platform);
      for (const owner of ['', ' padded ', null, 1]) {
        await assert.rejects(s.read(f.api, owner)); await assert.rejects(s.set(f.api, owner));
      }
      assert.equal(f.calls.length, 0);
    });
    if (platform === 'web') {
      await testStore('web never calls native key provider', async () => {
        const f = fixture(s, platform); await s.set(f.api); await s.read(f.api); await s.remove(f.api);
        assert.equal(f.protection.state.calls.length, 0);
      });
      continue;
    }
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
      await testStore(`migration ${phase} failure leaves plaintext recoverable`, async () => {
        const f = fixture(s, platform), original = JSON.stringify([s.row()]); f.seed(original);
        f.protection.state.hook = async name => { if (name === phase) throw Error('private-key-detail'); };
        await assert.rejects(s.read(f.api), error => !error.message.includes('private-key-detail'));
        assert.equal(f.raw(), original); assert.equal(f.writes(), 0);
        f.protection.state.hook = async () => {}; await s.read(f.runtime()); encrypted(f.raw());
      });
    }
    for (const issue of ['missing-key', 'wrong-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) {
      await testStore(`${issue} blocks reads, changes and removal without resetting data`, async () => {
        const f = fixture(s, platform); await s.set(f.api);
        if (issue === 'missing-key') f.protection.secrets.clear();
        if (issue === 'wrong-key') f.protection.secrets.set(secretName(s.key), 'ab'.repeat(32));
        if (issue === 'unavailable') f.protection.state.available = false;
        if (issue === 'tampered') { const data = JSON.parse(f.raw()), bytes = Buffer.from(data.combined, 'base64'); bytes[17] ^= 1; data.combined = bytes.toString('base64'); f.seed(JSON.stringify(data)); }
        if (issue === 'truncated') f.seed(f.raw().slice(0, -9));
        if (issue === 'future-envelope') f.seed(JSON.stringify({ ...JSON.parse(f.raw()), version: 9 }));
        const original = f.raw(), writes = f.writes();
        await assert.rejects(s.read(f.api)); await assert.rejects(s.set(f.api)); await assert.rejects(s.remove(f.api));
        if (s.name === 'localDatingActions') await assert.rejects(f.api.clearLocalDatingActions('owner-a'));
        assert.equal(f.raw(), original); assert.equal(f.writes(), writes); assert.ok(!f.calls.some(x => x[0] === 'remove'));
      });
    }
    for (const operation of ['read', 'set']) await testStore(`${operation} refuses changed snapshot during encryption`, async () => {
      const f = fixture(s, platform), changed = JSON.stringify([s.row('owner-b')]); f.seed(JSON.stringify([s.row()]));
      f.protection.state.hook = async phase => { if (phase === 'encrypt') f.seed(changed); };
      await assert.rejects(operation === 'read' ? s.read(f.api) : s.set(f.api)); assert.equal(f.raw(), changed);
    });
    await testStore('decryption does not return replaced data as current', async () => {
      const f = fixture(s, platform); await s.set(f.api); const changed = JSON.stringify([s.row('owner-b')]);
      f.protection.state.hook = async phase => { if (phase === 'decrypt') f.seed(changed); };
      await assert.rejects(s.read(f.api)); assert.equal(f.raw(), changed);
    });
    await testStore('another address cannot donate ciphertext even with copied key', async () => {
      const f = fixture(s, platform), other = 'different-social-address';
      await f.protection.api.writeDraftRecord(other, null, JSON.stringify([s.row()]), MAX, () => {});
      f.seed(f.memory.get(other)); f.protection.secrets.set(secretName(s.key), f.protection.secrets.get(secretName(other)));
      const original = f.raw(); await assert.rejects(s.read(f.api)); assert.equal(f.raw(), original);
    });
    await testStore('authenticated invalid data stays intact', async () => {
      const f = fixture(s, platform); await f.protection.api.writeDraftRecord(s.key, null, '[{"broken":true}]', MAX, () => {});
      const original = f.raw(); await assert.rejects(s.read(f.api)); await assert.rejects(s.set(f.api)); assert.equal(f.raw(), original);
    });
    for (const over of [false, true]) await testStore(`Unicode data ${over ? 'above' : 'at'} size limit`, async () => {
      const f = fixture(s, platform), row = { ...s.row(), future: '' }, size = JSON.stringify([row]).length;
      row.future = '\u0626'.repeat(MAX - size + (over ? 1 : 0)); const original = JSON.stringify([row]); f.seed(original);
      if (over) { await assert.rejects(s.read(f.api)); assert.equal(f.raw(), original); }
      else { await s.read(f.api); assert.equal(await f.decoded(), original); }
    });
  }
  if (!baseline) for (const platform of ['ios', 'android', 'web']) {
    for (const s of stores) await test(`${platform}/${s.name}: repeated desired state retains identity and timestamp`, async () => {
      const f = fixture(s, platform); await s.set(f.api); const original = f.raw(), writes = f.writes();
      await s.set(f.api); assert.equal(f.raw(), original); assert.equal(f.writes(), writes);
    });
    await test(`${platform}: saved unowned rows stay unowned and aliases stay idempotent`, async () => {
      const s = stores[2], f = fixture(s, platform), legacy = { ...s.row(), userId: undefined, future: true };
      f.seed(JSON.stringify([legacy])); assert.equal((await s.read(f.api)).length, 0);
      const payload = { userId: 'owner-a', entityId: '1', entityType: 'profile' };
      await f.api.setLocalSavedItem(payload, true); await f.api.setLocalSavedItem({ ...payload, entityId: 'api-person-u2' }, true);
      assert.equal((await f.rows()).length, 2); await f.api.setLocalSavedItem(payload, false);
      assert.deepEqual(await f.rows(), [copy(legacy)]);
    });
    await test(`${platform}: canceled saved read does not migrate`, async () => {
      const s = stores[2], f = fixture(s, platform), original = JSON.stringify([s.row()]), signal = { aborted: false }; f.seed(original);
      f.state.hook = async phase => { if (phase === 'get') signal.aborted = true; };
      await assert.rejects(s.read(f.api, 'owner-a', signal)); assert.equal(f.raw(), original); assert.equal(f.writes(), 0);
      f.state.hook = async () => {}; await s.read(f.api);
    });
    await test(`${platform}: dating removal and clear preserve other owners`, async () => {
      const s = stores[0], f = fixture(s, platform); f.seed(JSON.stringify([s.row(), s.row('owner-a', 'another'), s.row('owner-b')]));
      assert.equal((await s.remove(f.api)).length, 1); assert.equal((await f.api.clearLocalDatingActions('owner-a')).length, 0);
      assert.deepEqual(await f.rows(), [s.row('owner-b')]);
    });
  }
  if (!baseline) for (const platform of ['ios', 'android']) {
    for (const s of stores) await test(`${platform}/${s.name}: native lock rechecks snapshot before mutation`, async () => {
      const f = await coverFixture(platform), dispatched = deferred(), entered = deferred(), release = deferred(); let lock;
      const protection = draftEncryptionFixture(f.storage, platform, new Map(), { coverStorage: {
        createLocalEventCoverStorage(storage) {
          const native = f.files.storage.createLocalEventCoverStorage(storage), write = native.setItemWithCoverSource;
          native.setItemWithCoverSource = async (...args) => {
            lock = f.files.ownership.withLocalEventCoverAccess(async () => { entered.resolve(); await release.promise; });
            await entered.promise; const operation = write(...args); dispatched.resolve(); return operation;
          };
          return native;
        },
      } });
      const api = loadLocalSocial(s.name, f.storage, protection), original = JSON.stringify([s.row()]), replacement = JSON.stringify([s.row('owner-b')]);
      f.memory.set(s.key, original);
      const rejected = assert.rejects(s.set(api)); await dispatched.promise;
      f.memory.set(s.key, replacement); release.resolve(); await lock; await rejected;
      assert.equal(f.memory.get(s.key), replacement);
    });
    await test(`${platform}: saved cancellation inside native lock leaves plaintext intact`, async () => {
      const s = stores[2], f = await coverFixture(platform), dispatched = deferred(), entered = deferred(), release = deferred();
      const signal = { aborted: false }; let lock;
      const protection = draftEncryptionFixture(f.storage, platform, new Map(), { coverStorage: {
        createLocalEventCoverStorage(storage) {
          const native = f.files.storage.createLocalEventCoverStorage(storage), write = native.setItemWithCoverSource;
          native.setItemWithCoverSource = async (...args) => {
            lock = f.files.ownership.withLocalEventCoverAccess(async () => { entered.resolve(); await release.promise; });
            await entered.promise; const operation = write(...args); dispatched.resolve(); return operation;
          };
          return native;
        },
      } });
      const api = loadLocalSocial(s.name, f.storage, protection), original = JSON.stringify([s.row()]); f.memory.set(s.key, original);
      const rejected = assert.rejects(s.read(api, 'owner-a', signal)); await dispatched.promise;
      signal.aborted = true; release.resolve(); await lock; await rejected; assert.equal(f.memory.get(s.key), original);
    });
    for (const s of stores) await test(`${platform}/${s.name}: encrypted unknown metadata retains managed image until reference is removed`, async () => {
      const f = await coverFixture(platform), api = loadLocalSocial(s.name, f.storage, f.protection);
      f.memory.set(s.key, JSON.stringify([{ ...s.row(), future: { image: f.uri } }]));
      await s.read(api); await f.lease.release(); assert.equal((await f.collect()).removed, 0);
      await f.files.storage.createLocalEventCoverStorage(f.storage).removeItem(s.key);
      assert.equal((await f.collect()).removed, 1);
    });
  }
  const files = ['rork-2026-main/expo/lib/social/localDatingActions.ts', 'rork-2026-main/expo/lib/social/localFollows.ts',
    'rork-2026-main/expo/lib/social/localSaved.ts', 'rork-2026-main/expo/lib/social/localSocialStorage.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts',
    'rork-2026-main/expo/lib/events/localEventCoverStorage.ts', 'scripts/lib/local-social-fixture.cjs', 'scripts/local-social-encryption-check.cjs'];
  const output = { checkedAt: new Date().toISOString(), baseline, platformEvidence: 'Real source and AES-GCM; OS storage simulated, not physical-device acceptance',
    sources: files.filter(fs.existsSync).map(file => ({ file, sha256: hash(file) })),
    ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, results };
  if (process.argv.includes('--save-evidence')) {
    const dir = path.resolve('docs/verification/b05-local-social-2026-10-04'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, baseline ? 'baseline.json' : 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({ ...output, sources: undefined, results: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (!output.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
