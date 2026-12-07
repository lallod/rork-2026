const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadProfileStores } = require('./lib/local-profile-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { editor, screenCallback } = require('./edit-profile-safety-check.cjs');
const CURRENT = 'kurdlove_local_current_user', PROFILES = 'kurdlove_local_profiles';
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const keyName = key => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(key).digest('hex');
const profile = (extra = {}) => ({ id: 'local-a', name: 'Private local name', age: 30, gender: 'female', location: 'Private local city',
  avatar: 'file:///private-profile.jpg', photos: ['file:///private-profile.jpg'], interests: ['art'],
  bio: 'Private local bio \u0626\u06ce\u0645\u06d5', kurdishCulture: {}, dating: {}, ...extra });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function fixture(platform = 'ios', existing) {
  const memory = existing?.memory ?? new Map(), calls = [];
  const state = { current: true, hook: async () => {} };
  const storage = existing?.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); memory.delete(key); },
  };
  const protection = existing?.protection ?? draftEncryptionFixture(storage, platform);
  const runtime = () => loadProfileStores(storage, protection);
  const api = runtime();
  return { memory, calls, state, storage, protection, runtime, api, current: () => state.current };
}
const encrypted = raw => {
  assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  for (const text of ['Private local', 'local-a', 'file:///private-profile']) assert.ok(!raw.includes(text));
};
const rejects = run => assert.rejects(run, error => error.message === 'Could not load profile');
async function main() {
  const results = [];
  const test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); } };
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    await check('new local profile encrypts without adopting a live owner or project', async () => {
      const f = fixture(platform); await f.api.saveLocalCurrentUser(profile(), f.current);
      encrypted(f.memory.get(CURRENT)); assert.deepEqual([...f.memory.keys()], [CURRENT]);
      assert.equal((await f.runtime().fetchLocalCurrentUser(f.current)).id, 'local-a');
      assert.equal((await f.protection.readRecord(CURRENT)).bio, profile().bio);
      const saved = await f.protection.readRecord(CURRENT); assert.equal(saved.project, undefined); assert.equal(saved.userId, undefined);
    });
    await check('genuinely absent records return defaults without key access or persistence', async () => {
      const f = fixture(platform); f.protection.state.available = false;
      assert.equal((await f.api.fetchLocalCurrentUser()).id, 'me'); assert.equal((await f.api.fetchLocalProfiles()).length, 0);
      assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    for (const collection of [false, true]) {
      const key = collection ? PROFILES : CURRENT, max = collection ? 2000000 : 512000;
      const value = () => collection ? [profile({ future: { text: '\u0626\u06ce private field' } })] : profile({ future: { text: '\u0626\u06ce private field' } });
      const read = f => collection ? f.api.fetchLocalProfiles(f.current) : f.api.fetchLocalCurrentUser(f.current);
      const label = collection ? 'collection' : 'current user';
      await check(`${label}: exact plaintext bytes and unknown fields survive migration and restart`, async () => {
        const f = fixture(platform), raw = JSON.stringify(value(), null, 2); f.memory.set(key, raw);
        await read(f); encrypted(f.memory.get(key));
        assert.equal(await f.protection.api.readDraftRecord(key, f.memory.get(key), max), raw);
        f.api = f.runtime(); const loaded = await read(f); assert.equal((collection ? loaded[0] : loaded).id, 'local-a');
      });
      for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
        await check(`${label}: ${phase} interruption keeps exact plaintext for retry`, async () => {
          const f = fixture(platform), raw = JSON.stringify(value()); f.memory.set(key, raw);
          f.protection.state.hook = async name => { if (name === phase) throw Error('private failure'); };
          await rejects(() => read(f)); assert.equal(f.memory.get(key), raw); assert.equal(f.calls.filter(x => x[0] === 'set').length, 0);
          f.protection.state.hook = async () => {}; f.api = f.runtime(); await read(f); encrypted(f.memory.get(key));
        });
      }
      for (const issue of ['missing-key', 'wrong-key', 'unavailable', 'cipher', 'truncated', 'envelope']) {
        await check(`${label}: ${issue} never becomes empty data or permission to replace`, async () => {
          const f = fixture(platform); f.memory.set(key, JSON.stringify(value())); await read(f);
          if (issue === 'missing-key') f.protection.secrets.clear();
          if (issue === 'wrong-key') f.protection.secrets.set(keyName(key), 'ab'.repeat(32));
          if (issue === 'unavailable') f.protection.state.available = false;
          if (issue === 'cipher') { const data = JSON.parse(f.memory.get(key)), bytes = Buffer.from(data.combined, 'base64'); bytes[17] ^= 1; data.combined = bytes.toString('base64'); f.memory.set(key, JSON.stringify(data)); }
          if (issue === 'truncated') f.memory.set(key, f.memory.get(key).slice(0, -5));
          if (issue === 'envelope') f.memory.set(key, JSON.stringify({ ...JSON.parse(f.memory.get(key)), version: 3 }));
          const raw = f.memory.get(key); await rejects(() => read(f));
          if (!collection) await rejects(() => f.api.saveLocalCurrentUser(profile({ bio: 'Replacement' }), f.current));
          assert.equal(f.memory.get(key), raw); assert.equal(f.calls.filter(x => x[0] === 'remove').length, 0);
        });
      }
      for (const raw of ['', '{broken', 'null', collection ? JSON.stringify([profile(), { id: 'broken' }]) : JSON.stringify({ id: 'local-a' }),
        JSON.stringify(collection ? [profile({ photos: [12] })] : profile({ dating: 'bad' }))]) {
        await check(`${label}: malformed plaintext is retained rather than silently defaulted or filtered: ${raw.slice(0, 24)}`, async () => {
          const f = fixture(platform); f.memory.set(key, raw); await rejects(() => read(f));
          if (!collection) await rejects(() => f.api.saveLocalCurrentUser(profile(), f.current));
          assert.equal(f.memory.get(key), raw); assert.equal(f.protection.secrets.size, 0);
        });
      }
      for (const committed of [false, true]) {
        await check(`${label}: ${committed ? 'lost acknowledgement' : 'write rejection'} preserves a retryable authority`, async () => {
          const f = fixture(platform), raw = JSON.stringify(value()); f.memory.set(key, raw);
          f.state.hook = async phase => { if (phase === (committed ? 'ack' : 'set')) throw Error('disk'); };
          await rejects(() => read(f)); if (committed) encrypted(f.memory.get(key)); else assert.equal(f.memory.get(key), raw);
          f.state.hook = async () => {}; f.api = f.runtime(); await read(f); encrypted(f.memory.get(key));
        });
      }
      await check(`${label}: stale caller after crypto cannot migrate or publish the result`, async () => {
        const f = fixture(platform), raw = JSON.stringify(value()); f.memory.set(key, raw);
        f.protection.state.hook = async phase => { if (phase === 'encrypt') f.state.current = false; };
        await rejects(() => read(f)); assert.equal(f.memory.get(key), raw);
      });
      await check(`${label}: concurrent replacement during crypto is not overwritten`, async () => {
        const f = fixture(platform), raw = JSON.stringify(value()), replacement = JSON.stringify(collection ? [profile({ id: 'other' })] : profile({ id: 'other' }));
        f.memory.set(key, raw); f.protection.state.hook = async phase => { if (phase === 'encrypt') f.memory.set(key, replacement); };
        await rejects(() => read(f)); assert.equal(f.memory.get(key), replacement);
      });
      for (const oversized of [false, true]) {
        await check(`${label}: decoded size ${oversized ? 'over bound fails without mutation' : 'at bound preserves Unicode'}`, async () => {
          const f = fixture(platform), p = profile({ future: '' }), base = JSON.stringify(collection ? [p] : p);
          p.future = '\u0626'.repeat(max - base.length + (oversized ? 1 : 0)); const raw = JSON.stringify(collection ? [p] : p); f.memory.set(key, raw);
          if (oversized) { await rejects(() => read(f)); assert.equal(f.memory.get(key), raw); }
          else { await read(f); encrypted(f.memory.get(key)); assert.equal(await f.protection.api.readDraftRecord(key, f.memory.get(key), max), raw); }
        });
      }
    }
    await check('ciphertext plus copied key cannot move from current profile to collection', async () => {
      const f = fixture(platform); await f.api.saveLocalCurrentUser(profile());
      f.memory.set(PROFILES, f.memory.get(CURRENT)); f.protection.secrets.set(keyName(PROFILES), f.protection.secrets.get(keyName(CURRENT)));
      await rejects(() => f.api.fetchLocalProfiles()); assert.equal(f.memory.get(CURRENT), f.memory.get(PROFILES));
    });
    await check('different local identity cannot overwrite the saved current profile', async () => {
      const f = fixture(platform); await f.api.saveLocalCurrentUser(profile()); const raw = f.memory.get(CURRENT);
      await rejects(() => f.api.saveLocalCurrentUser(profile({ id: 'other' }))); assert.equal(f.memory.get(CURRENT), raw);
    });
    await check('input is snapshotted before asynchronous writes', async () => {
      const f = fixture(platform), p = profile(); const writing = f.api.saveLocalCurrentUser(p);
      p.id = 'other'; p.photos.push('changed'); await writing;
      const saved = await f.protection.readRecord(CURRENT); assert.equal(saved.id, 'local-a'); assert.equal(saved.photos.length, 1);
    });
    await check('queued writes stay ordered; a superseded guard does not overwrite the latest edit', async () => {
      const f = fixture(platform), gate = deferred(), reached = deferred(); let revision = 1;
      f.protection.state.hook = async phase => { if (phase === 'encrypt') { reached.resolve(); await gate.promise; } };
      const first = f.api.saveLocalCurrentUser(profile({ bio: 'First' }), () => revision === 1), rejected = rejects(() => first);
      await reached.promise; revision = 2;
      const second = f.api.saveLocalCurrentUser(profile({ bio: 'Second' }), () => revision === 2); gate.resolve(); await rejected; await second;
      assert.equal((await f.runtime().fetchLocalCurrentUser()).bio, 'Second');
    });
    await check('key loss after committed update preserves ciphertext and stops a blind retry', async () => {
      const f = fixture(platform); let keys;
      f.state.hook = async phase => { if (phase === 'ack') { keys = new Map(f.protection.secrets); f.protection.secrets.clear(); } };
      await rejects(() => f.api.saveLocalCurrentUser(profile())); const raw = f.memory.get(CURRENT); encrypted(raw);
      await rejects(() => f.api.saveLocalCurrentUser(profile({ bio: 'Replace' }))); assert.equal(f.memory.get(CURRENT), raw);
      f.state.hook = async () => {}; for (const [key, value] of keys) f.protection.secrets.set(key, value);
      assert.equal((await f.runtime().fetchLocalCurrentUser()).bio, profile().bio);
    });
    await check('QA text normalization changes the view, not the exact persisted migration bytes', async () => {
      const f = fixture(platform), raw = JSON.stringify(profile({ bio: 'QA Auto private example' })); f.memory.set(CURRENT, raw);
      assert.equal((await f.api.fetchLocalCurrentUser()).bio, '');
      assert.equal(await f.protection.api.readDraftRecord(CURRENT, f.memory.get(CURRENT), 512000), raw);
    });
    await check('editor departure during encryption leaves the original and does not navigate', async () => {
      const f = fixture(platform), ui = editor(); ui.globals.dataSourceMode = 'local';
      ui.globals.currentUser = { ...ui.globals.currentUser, name: 'Local member' }; ui.globals.saveLocalCurrentUser = f.api.saveLocalCurrentUser;
      f.protection.state.hook = async phase => { if (phase === 'encrypt') ui.stale(); };
      await screenCallback('handleSave', ui.globals)(); assert.equal(f.memory.size, 0);
      assert.ok(!ui.writes.some(([name]) => ['cache', 'navigate', 'allowExit'].includes(name)));
    });
    for (const failed of [false, true]) {
      await check(`editor ${failed ? 'failed encrypted save retains edits' : 'confirmed encrypted save updates local cache and navigation'}`, async () => {
        const f = fixture(platform), ui = editor(); ui.globals.dataSourceMode = 'local';
        ui.globals.currentUser = { ...ui.globals.currentUser, name: 'Local member' }; ui.globals.saveLocalCurrentUser = f.api.saveLocalCurrentUser;
        if (failed) f.protection.state.available = false;
        await screenCallback('handleSave', ui.globals)();
        assert.equal(ui.writes.some(([name]) => name === 'navigate'), !failed);
        assert.equal(ui.writes.some(([name]) => name === 'alert'), failed);
        if (!failed) encrypted(f.memory.get(CURRENT)); else assert.equal(f.memory.size, 0);
      });
    }
    await check('encrypted profiles retain managed image references across runtime cleanup', async () => {
      const covers = await require('./draft-cover-encryption-check.cjs').fixture(platform), f = fixture(platform, covers);
      await f.api.saveLocalCurrentUser(profile({ avatar: covers.uri, photos: [covers.uri] })); await covers.lease.release();
      assert.equal((await covers.collect()).removed, 0);
      await f.runtime().saveLocalCurrentUser(profile({ avatar: '', photos: [] })); assert.equal((await covers.collect()).removed, 1);
    });
  }
  for (const name of ['localProfilesQuery', 'localCurrentUserQuery']) {
    await test(`AppData ${name} has a local-only query guard that expires on mode departure`, async () => {
      const { node, source } = variableInitializer('rork-2026-main/expo/contexts/AppDataContext.tsx', name);
      const f = fixture('web'); let mode = 'local', active = true;
      const globals = { useQuery: x => x, usingLiveData: false, localProfilesQueryKey: ['profiles'], localCurrentUserQueryKey: ['current'],
        account: { get mode() { return mode; }, isCurrent: () => active }, fetchLocalProfiles: f.api.fetchLocalProfiles, fetchLocalCurrentUser: f.api.fetchLocalCurrentUser };
      const options = evaluate(`module.exports = ${node.getText(source)}`, 'query.ts', { globals });
      assert.equal(options.enabled, true); await options.queryFn(); active = false;
      await rejects(() => options.queryFn()); active = true; mode = 'live'; await rejects(() => options.queryFn());
    });
  }
  await test('web keeps JSON and validated exact data without native key APIs', async () => {
    const f = fixture('web'); await f.api.saveLocalCurrentUser(profile()); assert.equal(JSON.parse(f.memory.get(CURRENT)).id, 'local-a');
    f.memory.set(PROFILES, JSON.stringify([profile()])); assert.equal((await f.api.fetchLocalProfiles()).length, 1);
    assert.equal(f.protection.state.calls.length, 0);
  });
  const files = ['rork-2026-main/expo/lib/profiles/localProfileStorage.ts', 'rork-2026-main/expo/lib/profiles/localCurrentUser.ts',
    'rork-2026-main/expo/lib/profiles/localProfiles.ts', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
    'rork-2026-main/expo/contexts/AppDataContext.tsx', 'rork-2026-main/expo/app/edit-profile.tsx', 'scripts/lib/local-profile-fixture.cjs',
    'scripts/profile-form-image-ownership-check.cjs', 'scripts/local-profile-encryption-check.cjs'];
  const report = { checkedAt: new Date().toISOString(), total: results.length, passed: results.filter(x => x.status === 'PASS').length,
    scope: 'Actual local/demo profile stores, encryption, editor/provider callbacks and managed-cover ownership with simulated OS storage and Node AES-GCM. Not live profile/backend or physical-device acceptance.',
    results, sources: files.map(file => ({ file, sha256: hash(file) })) };
  if (process.argv.includes('--save-evidence')) {
    const dir = 'docs/verification/b05-local-profiles-2026-10-04'; fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2)); if (report.total !== report.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, profile, CURRENT, PROFILES };
