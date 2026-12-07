const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const owner = (userId = A, isCurrent = () => true, mode = 'live') => ({ userId, mode, isCurrent });
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({ os = 'android', project = 'https://test.supabase.co', storage = new Map(), deletionStorage = new Map() } = {}) {
  const state = { writes: 0, deletes: 0, available: true, now: 1000000000, hook: async () => {} };
  const env = { EXPO_PUBLIC_SUPABASE_URL: project };
  const key = id => 'kurdlove.camera-interruption.v1.' + crypto.createHash('sha256').update(JSON.stringify([project, id])).digest('hex');
  const api = () => loadSource(root + 'lib/media/cameraInterruption.ts', { globals: { URL, Date: { now: () => state.now }, process: { env } }, imports: {
    'react-native': { Platform: { OS: os } },
    '@react-native-async-storage/async-storage': { default: {
      getItem: async key => deletionStorage.get(key) ?? null,
      setItem: async (key,value) => { await state.hook('deletion-write',key,value); deletionStorage.set(key,value); },
      getAllKeys: async () => [...deletionStorage.keys()],
    } },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => crypto.createHash('sha256').update(value).digest('hex'), randomUUID: crypto.randomUUID },
    'expo-secure-store': {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only', isAvailableAsync: async () => state.available,
      getItemAsync: async address => { await state.hook('get', address); return storage.get(address) ?? null; },
      setItemAsync: async (address, value, options) => { assert.equal(options.keychainAccessible, 'device-only'); await state.hook('set', address, value); storage.set(address, value); state.writes++; await state.hook('written', address, value); },
      deleteItemAsync: async address => { await state.hook('delete', address); storage.delete(address); state.deletes++; },
    },
  } });
  const seed = (id = A, overrides = {}) => {
    const value = { version: 1, project, ownerId: id, attemptId: crypto.randomUUID(), runId: crypto.randomUUID(), createdAt: state.now, ...overrides };
    const raw = JSON.stringify(value); storage.set(key(id), raw); return { key: key(id), raw };
  };
  return { api, state, storage, deletionStorage, seed, key, env };
}

const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('normal photo/cancel returns unchanged and clears exact marker', async () => {
    for (const result of ['file:///private/photo.jpg', null]) {
      const f = fixture(), a = f.api();
      assert.equal(await a.withCameraInterruption(owner(), async () => { assert.equal(f.storage.size, 1); assert.equal(await a.readInterruptedCameraSession(owner()), null); return result; }), result);
      assert.equal(f.storage.size, 0);
    }
  });
  await test('picker failure clears marker and preserves failure', async () => {
    const f = fixture(), a = f.api(); await assert.rejects(a.withCameraInterruption(owner(), async () => { throw Error('picker failed'); }), /picker failed/); assert.equal(f.storage.size, 0);
  });
  await test('new runtime sees marker, active runtime never claims interruption', async () => {
    const f = fixture(), a = f.api(); let release;
    const result = a.withCameraInterruption(owner(), () => new Promise(resolve => { release = resolve; }));
    await tick(); assert.equal(await a.readInterruptedCameraSession(owner()), null);
    const recovered = await f.api().readInterruptedCameraSession(owner()); assert.equal(recovered.key, f.key(A));
    release(null); await result;
  });
  await test('notice read does not consume marker; acknowledgement removes once', async () => {
    const f = fixture(), a = f.api(), saved = f.seed();
    assert.deepEqual(JSON.parse(JSON.stringify(await a.readInterruptedCameraSession(owner()))), saved);
    assert.equal(f.storage.get(saved.key), saved.raw); await a.acknowledgeCameraInterruption(owner(), saved);
    await a.acknowledgeCameraInterruption(owner(), saved); assert.equal(f.state.deletes, 1);
  });
  await test('another owner cannot see, acknowledge or delete marker', async () => {
    const f = fixture(), a = f.api(), saved = f.seed();
    assert.equal(await a.readInterruptedCameraSession(owner(B)), null);
    await assert.rejects(a.acknowledgeCameraInterruption(owner(B), saved)); assert.equal(f.storage.get(saved.key), saved.raw);
  });
  await test('project separation prevents cross-environment notice', async () => {
    const f = fixture(); f.seed(); const other = fixture({ storage: f.storage, project: 'https://other.supabase.co' });
    assert.equal(await other.api().readInterruptedCameraSession(owner()), null); assert.equal(f.storage.size, 1);
  });
  await test('unacknowledged camera is not overwritten', async () => {
    const f = fixture(), a = f.api(), saved = f.seed(); let called = false;
    await assert.rejects(a.withCameraInterruption(owner(), async () => { called = true; }));
    assert.equal(called, false); assert.equal(f.storage.get(saved.key), saved.raw);
  });
  await test('stale dismiss cannot delete newer attempt', async () => {
    const f = fixture(), a = f.api(), old = f.seed(), current = f.seed(); await a.acknowledgeCameraInterruption(owner(), old); assert.equal(f.storage.get(current.key), current.raw);
  });
  for (const os of ['ios', 'web']) await test(os + ' unchanged without persistent marker', async () => {
    const f = fixture({ os }), a = f.api(); assert.equal(await a.withCameraInterruption(owner(), async () => 'ok'), 'ok'); assert.equal(await a.readInterruptedCameraSession(owner()), null); assert.equal(f.storage.size, 0);
  });
  await test('local mode has no live marker', async () => {
    const f = fixture(), a = f.api(); assert.equal(await a.withCameraInterruption(owner('', () => true, 'local'), async () => 'ok'), 'ok'); assert.equal(f.storage.size, 0);
  });
  await test('invalid owner or unavailable secure storage never launches camera', async () => {
    for (const id of ['', 'guest', A]) { const f = fixture(), a = f.api(); if (id === A) f.state.available = false; let called = false; await assert.rejects(a.withCameraInterruption(owner(id), async () => { called = true; })); assert.equal(called, false); }
  });
  for (const phase of ['get', 'set', 'written']) await test('account change during ' + phase + ' prevents camera launch', async () => {
    const f = fixture(), a = f.api(); let current = true, called = false;
    f.state.hook = async event => { if (event === phase) current = false; };
    await assert.rejects(a.withCameraInterruption(owner(A, () => current), async () => { called = true; })); assert.equal(called, false);
  });
  await test('account changes while reading never reveal old notice', async () => {
    const f = fixture(), a = f.api(); f.seed(); let current = true;
    f.state.hook = async event => { if (event === 'get') current = false; };
    await assert.rejects(a.readInterruptedCameraSession(owner(A, () => current)));
  });
  await test('logout during camera still cleans exact own attempt', async () => {
    const f = fixture(), a = f.api(); let current = true;
    await a.withCameraInterruption(owner(A, () => current), async () => { current = false; }); assert.equal(f.storage.size, 0);
  });
  await test('uncertain storage acknowledgement does not start camera', async () => {
    const f = fixture(), a = f.api(); let called = false;
    f.state.hook = async event => { if (event === 'written') throw Error('lost acknowledgement'); };
    await assert.rejects(a.withCameraInterruption(owner(), async () => { called = true; })); assert.equal(called, false);
    f.state.hook = async () => {}; assert(await a.readInterruptedCameraSession(owner()));
  });
  await test('cleanup failure retains notice and can be retried in same runtime', async () => {
    const f = fixture(), a = f.api(); f.state.hook = async event => { if (event === 'delete') throw Error('disk busy'); };
    await assert.rejects(a.withCameraInterruption(owner(), async () => null)); f.state.hook = async () => {};
    const record = await a.readInterruptedCameraSession(owner()); assert(record); await a.acknowledgeCameraInterruption(owner(), record); assert.equal(f.storage.size, 0);
  });
  await test('failed delete acknowledgement remains unresolved', async () => {
    const f = fixture(), a = f.api(); f.seed(); const saved = await a.readInterruptedCameraSession(owner());
    f.state.hook = async event => { if (event === 'get' && !f.storage.has(saved.key)) f.storage.set(saved.key, saved.raw); };
    await assert.rejects(a.acknowledgeCameraInterruption(owner(), saved)); assert.equal(f.storage.get(saved.key), saved.raw);
  });
  for (const bad of ['{', '[]', '{}', 'x'.repeat(2049), { ownerId: B }, { project: 'https://other.supabase.co' }, { extra: true }, { createdAt: 'yesterday' }]) await test('invalid stored record fails closed: ' + JSON.stringify(bad).slice(0,60), async () => {
    const f = fixture(), a = f.api(); const saved = typeof bad === 'string' ? { key: f.key(A), raw: bad } : f.seed(A, bad); f.storage.set(saved.key, saved.raw);
    await assert.rejects(a.readInterruptedCameraSession(owner())); assert.equal(f.storage.get(saved.key), saved.raw);
  });
  for (const offset of [-86400001, 60001]) await test('expired/future marker is retired without importing data: ' + offset, async () => {
    const f = fixture(), a = f.api(); f.seed(A, { createdAt: f.state.now + offset }); assert.equal(await a.readInterruptedCameraSession(owner()), null); assert.equal(f.storage.size, 0);
  });
  await test('accepted deletion clears only matching owner and forbids old writes', async () => {
    const f = fixture(), a = f.api(); f.seed(); const foreign = f.seed(B); const remove = a.captureCameraInterruptionDeletion(A);
    assert.equal(f.storage.size, 2); await remove(); assert.equal(f.storage.size, 1); assert.equal(f.storage.get(foreign.key), foreign.raw);
    await assert.rejects(a.withCameraInterruption(owner(), async () => null));
  });
  await test('failed account cleanup participates in retry', async () => {
    const f = fixture(), a = f.api(); f.seed(); f.state.hook = async event => { if (event === 'delete') throw Error('busy'); };
    await assert.rejects(a.captureCameraInterruptionDeletion(A)()); assert.equal(await a.retryCameraInterruptionDeletions(), false);
    f.state.hook = async () => {}; assert.equal(await a.retryCameraInterruptionDeletions(), true); assert.equal(f.storage.size, 0);
  });
  await test('deletion resumes after process restart and keeps old account retired', async () => {
    const f=fixture(),a=f.api();f.seed();f.state.hook=async event=>{if(event==='delete')throw Error('disk');};
    await assert.rejects(a.captureCameraInterruptionDeletion(A)());
    const restarted=f.api();assert.equal(await restarted.retryCameraInterruptionDeletions(),false);
    f.state.hook=async()=>{};assert.equal(await restarted.retryCameraInterruptionDeletions(),true);
    assert.equal(f.storage.size,0);await assert.rejects(f.api().withCameraInterruption(owner(),async()=>null));
    assert.deepEqual([...f.deletionStorage.values()],['complete']);
  });
  await test('invalid deletion marker is not reported as complete', async () => {
    const f=fixture();f.deletionStorage.set('kurdlove.camera-interruption.v1.deleted.'+'0'.repeat(64),'invalid');
    assert.equal(await f.api().retryCameraInterruptionDeletions(),false);
  });
  await test('observer failure cannot alter successful camera result or cleanup', async () => {
    const f=fixture(),a=f.api();a.subscribeCameraInterruption(()=>{throw Error('view');});
    assert.equal(await a.withCameraInterruption(owner(),async()=>'photo'),'photo');assert.equal(f.storage.size,0);
  });
  await test('stored fields contain no image, draft, token or content', async () => {
    const f = fixture(), a = f.api(); await a.withCameraInterruption(owner(), async () => {
      const value = JSON.parse([...f.storage.values()][0]); assert.deepEqual(Object.keys(value).sort(), ['attemptId','createdAt','ownerId','project','runId','version']);
    });
  });
  await test('both camera entrypoints and root notice are connected', () => {
    for (const file of ['app/create-post.tsx', 'lib/stories/useDirectStory.ts']) assert.match(fs.readFileSync(path.resolve(root,file),'utf8'), /withCameraInterruption\([\s\S]*?takeImageUri/);
    const screen = fs.readFileSync(root+'components/CameraInterruptionNotice.tsx','utf8');
    assert.match(screen, /state\?\.account !== account/); assert.match(screen, /hasLiveAuthSession/); assert.match(screen, /width: 48, minHeight: 48/);
    assert.match(fs.readFileSync(root+'app/_layout.tsx','utf8'), /<CameraInterruptionNotice \/>/);
    assert.match(fs.readFileSync(root+'lib/api/auth.ts','utf8'), /removeCameraInterruption\(\)/);
    assert.match(fs.readFileSync(root+'lib/privacy/deviceRecoveryCleanup.ts','utf8'), /retryCameraInterruptionDeletions\(\)/);
    assert(!/getPendingResultAsync|upload|router\.|launchCameraAsync/.test(screen));
  });
  console.log(JSON.stringify({ suite: 'camera-interruption', total: results.length, passed: results.filter(r=>r.status==='PASS').length, nativeAcceptance: false, results }, null, 2));
  if (results.some(r=>r.status!=='PASS')) process.exitCode = 1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
