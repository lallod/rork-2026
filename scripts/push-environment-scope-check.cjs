const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, OWNER, OTHER, key, removalKey, registered, installation, deferred, flush } = require('./push-registration-account-check.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Another backend cannot restore the same user ID registration', async () => {
    const first = fixture(); await first.native.registerForPushNotifications(OWNER);
    const other = fixture({ storage: first.state.storage, secure: first.state.secure, backend: 'https://other-fixture.supabase.co' });
    assert.equal(await other.native.fetchStoredPushRegistration(OWNER), null);
  });
  await test('Local-only registration is not live registration', async () => {
    const f = fixture(); await f.native.registerForPushNotifications(OWNER, { registerDevice: false });
    assert.equal(await f.native.fetchStoredPushRegistration(OWNER), null);
    assert.equal((await f.native.fetchStoredPushRegistration(OWNER, { registerDevice: false })).status, 'registered');
  });
  await test('A different EAS project cannot resume a pending device removal', async () => {
    const first = fixture(); first.state.failRpc = true;
    await assert.rejects(first.native.unregisterForPushNotifications(OWNER));
    const other = fixture({ storage: first.state.storage, secure: first.state.secure, projectId: '44444444-4444-4444-8444-000000000002' });
    assert.equal(await other.native.retryPendingPushRemoval(OWNER), false);
    assert.equal(other.state.calls.length, 0);
  });
  await test('Legacy registration has no proven environment and stays untouched', async () => {
    const f = fixture(); const key = `kurdlove_push_registration:${OWNER}`;
    const raw = JSON.stringify(registered); f.state.storage.set(key, raw);
    assert.equal((await f.native.fetchStoredPushRegistration(OWNER)).status, 'unresolved');
    await assert.rejects(f.native.clearStoredPushRegistration(OWNER)); assert.equal(f.state.storage.get(key), raw);
  });
  await test('Alternative API checks the expected user before registration', async () => {
    const f = fixture({ provider: 'api' }); f.state.user = OTHER;
    await assert.rejects(f.api.registerLivePushDevice({ token: registered.token }, OWNER));
    assert.equal(f.state.apiCalls.filter(call => call.options.method === 'POST').length, 0);
  });
  await test('Alternative API checks the expected user before removal', async () => {
    const f = fixture({ provider: 'api' }); f.state.user = OTHER;
    await assert.rejects(f.api.removeLivePushDevice(registered.token, undefined, OWNER));
    assert.equal(f.state.apiCalls.filter(call => call.options.method === 'POST').length, 0);
  });
  for (const surface of ['native', 'web']) {
    for (const [label, config] of Object.entries({ backend: { backend: 'https://other-fixture.supabase.co' },
      api: { apiUrl: 'https://other-api.test' }, provider: { provider: 'api' },
      project: { projectId: '44444444-4444-4444-8444-000000000002' } })) {
      await test(`${surface}: ${label} separation survives writes, clear and switch back`, async () => {
        const first = fixture(); await first[surface].registerForPushNotifications(OWNER);
        const saved = [...first.state.storage.entries()];
        const other = fixture({ ...config, storage: first.state.storage, secure: first.state.secure });
        assert.equal(await other[surface].fetchStoredPushRegistration(OWNER), null);
        await other[surface].registerForPushNotifications(OWNER);
        await other[surface].clearStoredPushRegistration(OWNER);
        assert.deepEqual([...first.state.storage.entries()], saved);
        const again = fixture({ storage: first.state.storage, secure: first.state.secure });
        assert.ok(await again[surface].fetchStoredPushRegistration(OWNER));
      });
    }
    await test(`${surface}: clearing local mode keeps live state and the opposite account`, async () => {
      const f = fixture(); await f[surface].savePushRegistration(OWNER, registered);
      await f[surface].savePushRegistration(OTHER, registered);
      await f[surface].savePushRegistration(OWNER, { ...registered, message: 'Local' }, undefined, { registerDevice: false });
      await f[surface].clearStoredPushRegistration(OWNER, { registerDevice: false });
      assert.equal((await f[surface].fetchStoredPushRegistration(OWNER)).message, registered.message);
      assert.equal((await f[surface].fetchStoredPushRegistration(OTHER)).message, registered.message);
      assert.equal(await f[surface].fetchStoredPushRegistration(OWNER, { registerDevice: false }), null);
    });
    await test(`${surface}: legacy presence is reported without adopting, replaying or changing bytes`, async () => {
      const f = fixture(); const oldKeys = [`kurdlove_push_registration:${OWNER}`, `kurdlove_push_removal:${OWNER}`];
      oldKeys.forEach(k => f.state.storage.set(k, 'UNPROVEN LEGACY'));
      assert.equal((await f[surface].fetchStoredPushRegistration(OWNER)).status, 'unresolved');
      assert.equal((await f[surface].registerForPushNotifications(OWNER)).status, 'unresolved');
      await assert.rejects(f[surface].clearStoredPushRegistration(OWNER));
      await f[surface].retryPendingPushRemoval(OWNER);
      oldKeys.forEach(k => { assert.equal(f.state.storage.get(k), 'UNPROVEN LEGACY'); assert.equal(f.state.storageOps.some(op => op.key === k && op.type !== 'read'), false); });
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.prompts, 0);
    });
    await test(`${surface}: configuration change during key hashing blocks storage`, async () => {
      const f = fixture(); f.state.beforeDigest = () => { f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://changed.supabase.co'; };
      await assert.rejects(f[surface].savePushRegistration(OWNER, registered));
      assert.equal(f.state.storage.size, 0); assert.equal(f.state.storageOps.length, 0);
      f.state.beforeDigest = null; f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://push-fixture.supabase.co';
      await assert.rejects(f[surface].fetchStoredPushRegistration(OWNER));
    });
    await test(`${surface}: changed environment cannot complete a delayed stored read`, async () => {
      const f = fixture(); await f[surface].savePushRegistration(OWNER, registered);
      const original = [...f.state.storage.entries()];
      f.state.afterStorage = type => { if (type === 'read') f.env.EXPO_PUBLIC_API_URL = 'https://changed.test'; };
      await assert.rejects(f[surface].fetchStoredPushRegistration(OWNER));
      assert.deepEqual([...f.state.storage.entries()], original);
    });
    await test(`${surface}: a failed scope digest retries without inventing another namespace`, async () => {
      const f = fixture(); f.state.beforeDigest = () => { throw Error('digest unavailable'); };
      await assert.rejects(f[surface].savePushRegistration(OWNER, registered));
      assert.equal(f.state.storage.size, 0); f.state.beforeDigest = null;
      await f[surface].savePushRegistration(OWNER, registered);
      assert.equal(f.state.storage.has(key(OWNER, { surface })), true);
    });
    for (const [label, config] of Object.entries({ unknownProvider: { provider: 'unknown' },
      malformedBackend: { backend: 'not a URL' }, embeddedCredential: { backend: 'https://user:password@push-fixture.supabase.co' },
      malformedProject: { projectId: 'not-a-project' }, emptyProject: { projectId: '' },
      unsafeApi: { apiUrl: 'https://api.test?secret=value' } })) {
      await test(`${surface}: ${label} fails before writing or deleting metadata`, async () => {
        const f = fixture(config); await assert.rejects(f[surface].savePushRegistration(OWNER, registered));
        await assert.rejects(f[surface].clearStoredPushRegistration(OWNER));
        assert.equal(f.state.storageOps.length, 0); assert.equal(f.state.calls.length, 0);
      });
    }
    await test(`${surface}: conflicting EAS configuration is not resolved by guessing`, async () => {
      const f = fixture(); f.constants.easConfig = { projectId: '44444444-4444-4444-8444-000000000002' };
      await assert.rejects(f[surface].savePushRegistration(OWNER, registered)); assert.equal(f.state.storage.size, 0);
    });
    await test(`${surface}: public key rotation retains the same project metadata`, async () => {
      const f = fixture(); await f[surface].savePushRegistration(OWNER, registered);
      f.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'rotated-public-fixture-key';
      assert.equal((await f[surface].fetchStoredPushRegistration(OWNER)).status, 'registered');
    });
    for (const user of ['', ' ', ` ${OWNER}`, 'id\nother', 'x'.repeat(129)]) {
      await test(`${surface}: invalid owner ${JSON.stringify(user.slice(0, 12))} cannot access metadata`, async () => {
        const f = fixture(); await assert.rejects(f[surface].fetchStoredPushRegistration(user));
        await assert.rejects(f[surface].clearStoredPushRegistration(user)); assert.equal(f.state.storageOps.length, 0);
      });
    }
  }
  for (const platform of ['ios', 'android']) {
    await test(`${platform}: new pending removal is only replayed in its original environment`, async () => {
      const first = fixture({ platform }); first.state.failRpc = true;
      await assert.rejects(first.native.unregisterForPushNotifications(OWNER));
      assert.equal(first.state.storage.get(removalKey(OWNER)), installation(1));
      const other = fixture({ platform, backend: 'https://other.supabase.co', storage: first.state.storage, secure: first.state.secure });
      assert.equal(await other.native.retryPendingPushRemoval(OWNER), false);
      assert.equal(other.state.calls.length, 0);
      const restored = fixture({ platform, storage: first.state.storage, secure: first.state.secure });
      assert.equal(await restored.native.retryPendingPushRemoval(OWNER), true);
      assert.equal(restored.state.storage.has(removalKey(OWNER)), false);
    });
    await test(`${platform}: local disable cannot remove live metadata or its journal`, async () => {
      const f = fixture({ platform }); await f.native.registerForPushNotifications(OWNER);
      f.state.storage.set(removalKey(OWNER), installation(90)); const live = f.state.storage.get(key(OWNER));
      await f.native.unregisterForPushNotifications(OWNER, { registerDevice: false });
      assert.equal(f.state.storage.get(key(OWNER)), live); assert.equal(f.state.storage.get(removalKey(OWNER)), installation(90));
      assert.equal((await f.native.fetchStoredPushRegistration(OWNER, { registerDevice: false })).status, 'denied');
      assert.equal(f.state.calls.length, 1);
    });
    await test(`${platform}: EAS change during permission request cannot reach server or persist status`, async () => {
      const f = fixture({ platform }); f.state.permission = () => { f.constants.expoConfig.extra.eas.projectId = '44444444-4444-4444-8444-000000000002'; };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.storage.size, 0);
    });
    await test(`${platform}: clearing local state cannot cancel an ongoing live permission request`, async () => {
      const f = fixture({ platform }); const wait = deferred(); f.state.permission = () => wait.promise;
      const pending = f.native.registerForPushNotifications(OWNER); await flush();
      await f.native.clearStoredPushRegistration(OWNER, { registerDevice: false }); wait.resolve();
      assert.equal((await pending).status, 'registered'); assert.equal(f.state.calls.length, 1);
    });
  }
  await test('Native and web records do not share a storage address', async () => {
    const f = fixture(); await f.native.registerForPushNotifications(OWNER);
    assert.equal(await f.web.fetchStoredPushRegistration(OWNER), null);
    await f.web.registerForPushNotifications(OWNER); await f.web.clearStoredPushRegistration(OWNER);
    assert.equal((await f.native.fetchStoredPushRegistration(OWNER)).status, 'registered');
  });
  for (const registerDevice of [true, false]) {
    await test(`An in-flight ${registerDevice ? 'live' : 'local'} operation keeps its captured mode`, async () => {
      const f = fixture(); const options = { registerDevice };
      f.state.permission = () => { options.registerDevice = !registerDevice; };
      assert.equal((await f.native.registerForPushNotifications(OWNER, options)).status, 'registered');
      assert.equal(f.state.calls.length, registerDevice ? 1 : 0);
      assert.equal(f.state.storage.has(key(OWNER, { registerDevice })), true);
      assert.equal(f.state.storage.has(key(OWNER, { registerDevice: !registerDevice })), false);
    });
  }
  await test('Missing EAS project cannot send a live registration or removal', async () => {
    const f = fixture({ projectId: null }); assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'unavailable');
    await assert.rejects(f.native.unregisterForPushNotifications(OWNER)); assert.equal(f.state.calls.length, 0);
  });
  await test('Automatic permission refresh cannot become an interactive prompt while awaiting the OS', async () => {
    const f = fixture(); f.state.granted = false; const options = { requestPermission: false };
    f.state.permission = () => { options.requestPermission = true; };
    assert.equal((await f.native.registerForPushNotifications(OWNER, options)).status, 'denied');
    assert.equal(f.state.prompts, 0);
  });
  await test('Web clear cancels an older pending write without reviving its state', async () => {
    const f = fixture(); const wait = deferred(); f.state.beforeDigest = () => wait.promise;
    const saving = f.web.savePushRegistration(OWNER, registered); const rejected = assert.rejects(saving);
    await flush(); const clearing = f.web.clearStoredPushRegistration(OWNER); wait.resolve();
    await rejected; await clearing; assert.equal(f.state.storage.size, 0);
  });
  for (const type of ['write', 'remove']) {
    await test(`Web detects silently failed ${type} persistence`, async () => {
      const f = fixture(); await f.web.savePushRegistration(OWNER, registered);
      const k = key(OWNER, { surface: 'web' }); const raw = f.state.storage.get(k);
      f.state.afterStorage = (action, address) => {
        if (action === type && address === k) {
          if (type === 'write') f.state.storage.delete(k); else f.state.storage.set(k, raw);
        }
      };
      await assert.rejects(type === 'write' ? f.web.savePushRegistration(OWNER, registered) : f.web.clearStoredPushRegistration(OWNER));
    });
  }
  for (const operation of ['register', 'remove']) {
    const invoke = f => operation === 'register' ? f.api.registerLivePushDevice({ token: registered.token }, OWNER)
      : f.api.removeLivePushDevice(registered.token, installation(1), OWNER);
    await test(`API ${operation}: signed-out sessions cannot make requests`, async () => {
      const f = fixture({ provider: 'api' }); f.state.user = null;
      await assert.rejects(invoke(f)); assert.equal(f.state.apiCalls.length, 0);
    });
    await test(`API ${operation}: server verifies ownership and both requests pin the same credential`, async () => {
      const f = fixture({ provider: 'api' }); await invoke(f);
      assert.equal(f.state.apiCalls.length, 2); assert.equal(f.state.apiCalls[0].endpoint, '/api/auth/me');
      assert.equal(f.state.apiCalls[1].options.method, 'POST');
      f.state.apiCalls.forEach(call => assert.equal(call.authorization, `Bearer fixture-${OWNER}`));
    });
    for (const stage of ['capture', 'identity', 'transport', 'response']) {
      await test(`API ${operation}: account switch during ${stage} rejects stale completion`, async () => {
        const f = fixture({ provider: 'api' });
        if (stage === 'capture') f.state.afterCapture = () => { f.state.user = OTHER; };
        if (stage === 'identity') f.state.afterApi = endpoint => { if (endpoint.endsWith('/me')) f.state.user = OTHER; };
        if (stage === 'transport') f.state.beforeApi = endpoint => { if (!endpoint.endsWith('/me')) f.state.user = OTHER; };
        if (stage === 'response') f.state.afterApi = endpoint => { if (!endpoint.endsWith('/me')) f.state.user = OTHER; };
        await assert.rejects(invoke(f));
        const writes = f.state.apiCalls.filter(call => call.options.method === 'POST');
        assert.equal(writes.length, ['transport', 'response'].includes(stage) ? 1 : 0);
        writes.forEach(call => assert.equal(call.authorization, `Bearer fixture-${OWNER}`));
      });
    }
    await test(`API ${operation}: a replaced credential for the same user also expires the operation`, async () => {
      const f = fixture({ provider: 'api' }); f.state.afterApi = () => { f.state.apiRevision += 1; };
      await assert.rejects(invoke(f)); assert.equal(f.state.apiCalls.some(call => call.options.method === 'POST'), false);
    });
  }
  for (const stage of ['permission', 'token']) {
    await test(`Native API: account change during ${stage} cannot persist or mutate a device`, async () => {
      const f = fixture({ provider: 'api' }); f.state[stage] = () => { f.state.user = OTHER; };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.apiCalls.some(call => call.options.method === 'POST'), false); assert.equal(f.state.storage.size, 0);
    });
  }
  await test('Native API: stale removal response keeps its original journal and never writes the new account', async () => {
    const f = fixture({ provider: 'api' }); f.state.afterApi = endpoint => { if (endpoint.endsWith('/remove')) f.state.user = OTHER; };
    await assert.rejects(f.native.unregisterForPushNotifications(OWNER));
    assert.equal(f.state.storage.get(removalKey(OWNER, { provider: 'api' })), installation(1));
    assert.equal(f.state.storage.has(key(OTHER, { provider: 'api' })), false);
  });
  for (const relative of ['rork-2026-main/expo/app/(tabs)/profile/settings.tsx', 'rork-2026-main/expo/app/settings-detail.tsx']) {
    await test(`${path.basename(relative)}: settings restoration and cleanup pass the current mode`, async () => {
      const source = fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
      assert.match(source, /fetchStoredPushRegistration\(liveCurrentUserId, \{ registerDevice: isLiveMode \}\)/);
      assert.match(source, /clearStoredPushRegistration\(liveCurrentUserId, \{ registerDevice: isLiveMode \}\)/);
      assert.match(source, /\}, \[liveCurrentUserId, isLiveMode\]\)/);
    });
  }
  console.log(JSON.stringify({ total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
