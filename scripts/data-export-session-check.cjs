const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isNativeError } = require('node:util').types;
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { exportCacheFixture } = require('./lib/personal-data-export-fixture.cjs');

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function flush() { for (let count = 0; count < 30; count += 1) await Promise.resolve(); }
function fixture(os = 'ios') {
  const response = deferred();
  const availability = deferred();
  const cache = exportCacheFixture(os);
  const state = {
    userId: 'fixture-a', generation: 0, rpcCalls: 0, sessionCalls: 0, sessionReplies: [],
    availabilityCalls: 0, shareFailure: null, shareGate: null, shareAttempts: [], shared: [], files: cache.state.files, listeners: new Set(),
  };
  const api = loadSource('rork-2026-main/expo/lib/api/dataExport.ts', {
    globals: { Error },
    imports: {
      '@/lib/privacy/personalDataExportCache': cache.api,
      'react-native': { Platform: { OS: os } },
      'expo-sharing': {
        isAvailableAsync: () => { state.availabilityCalls += 1; return availability.promise; },
        shareAsync: async (uri) => {
          state.shareAttempts.push(uri);
          if (state.shareFailure) throw state.shareFailure;
          if (state.shareGate) await state.shareGate;
          state.shared.push(uri);
        },
      },
      '@/lib/supabase/client': { supabase: {
        rpc: async (name) => { assert.equal(name, 'export_my_data'); state.rpcCalls += 1; return response.promise; },
        auth: {
          getSession: async () => {
            state.sessionCalls += 1;
            if (state.sessionReplies.length) {
              const reply = state.sessionReplies.shift();
              if (isNativeError(reply)) throw reply;
              return reply;
            }
            return session(state.userId);
          },
          onAuthStateChange(listener) { state.listeners.add(listener); return { data: { subscription: { unsubscribe() { state.listeners.delete(listener); } } } }; },
        },
      } },
    },
  });
  return { api, state, response, availability, cache, switchUser(id) {
    state.userId = id;
    state.generation += 1;
    for (const listener of state.listeners) listener(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null);
  } };
}
function session(userId = 'fixture-a', error = null) {
  return { data: { session: userId ? { user: { id: userId } } : null }, error };
}
const payload = { generatedAt: '2026-09-11T12:00:00Z', profile: 'fixture-private-a' };
const genericFailure = 'Could not create your data export.';
const cooldown = 'Please wait 15 minutes before creating another export.';
function ready(item) {
  item.response.resolve({ data: payload, error: null });
  item.availability.resolve(true);
}
function assertNoFile(item) {
  assert.equal(item.state.files.length, 0);
  assert.equal(item.state.shareAttempts.length, 0);
  assert.equal(item.state.listeners.size, 0);
}

// Exercise the shipped settings action, not a duplicate of its error/pending logic.
const settingsFile = 'rork-2026-main/expo/app/settings-detail.tsx';
const settingsSource = ts.createSourceFile(settingsFile, fs.readFileSync(path.join(__dirname, '..', settingsFile), 'utf8'), ts.ScriptTarget.Latest, true);
const handlers = [];
function findHandler(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleAction') handlers.push(node);
  ts.forEachChild(node, findHandler);
}
findHandler(settingsSource);
assert.equal(handlers.length, 1);
function actionFixture(item, live = true) {
  const generation = item.state.generation;
  const state = { current: true, pending: new Set(), actions: [], notices: [], calls: 0, outcome: null };
  const api = evaluate(`export ${handlers[0].getText(settingsSource)}`, settingsFile, { globals: {
    Error, isLiveMode: live, settingsAccount: { isCurrent: () => state.current && generation === item.state.generation },
    pendingActionLabels: state.pending,
    setActionPending(label, value) { state.actions.push(value); if (value) state.pending.add(label); else state.pending.delete(label); },
    setSaveNotice(value) { state.notices.push(value); },
    exportAndSaveLivePersonalData() {
      state.calls += 1;
      const pending = item.api.exportAndSaveLivePersonalData();
      state.outcome = pending.then(value => ({ value }), error => ({ error }));
      return pending;
    },
  } });
  return { state, invoke: () => api.handleAction('Download My Data') };
}
function configureFailure(item, failure) {
  if (failure === 'unavailable-share') item.availability.resolve(false);
  else if (failure === 'file-write') item.cache.state.writeFailure = true;
  else if (failure === 'file-create') item.cache.state.createFailure = true;
  else if (failure === 'share-reject') item.state.shareFailure = new Error('fixture private file://cache/export.json sharing failed');
  else if (failure === 'expired-session') item.state.sessionReplies.push(session(null, { message: 'fixture private session expired' }));
  else if (failure === 'transport-error') item.response.reject(new Error('fixture private transport detail'));
  else if (failure === 'invalid-response') item.response.resolve({ data: [], error: null });
  else throw new Error('Unknown fixture failure');
  ready(item);
}
async function main() {
  const results = [];
  const partialWriteOnly = process.argv.includes('--partial-write-only');
  async function test(name, run) {
    if (partialWriteOnly && !name.includes('partial-write')) return;
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const stage of ['fetch', 'share-availability']) {
    await test(`Account switch during ${stage} cannot open the old export`, async () => {
      const item = fixture();
      const pending = item.api.exportAndSaveLivePersonalData().catch((error) => error);
      await flush();
      if (stage === 'fetch') item.switchUser('fixture-b');
      item.response.resolve({ data: { generatedAt: '2026-09-11T12:00:00Z', profile: 'fixture-private-a' }, error: null });
      await flush();
      if (stage === 'share-availability') item.switchUser('fixture-b');
      item.availability.resolve(true);
      await pending;
      assert.equal(item.state.shared.length, 0);
      assert.equal(item.state.files.length, 0);
      assert.equal(item.state.listeners.size, 0);
    });
  }
  await test('Signed-out export does not reach the account service', async () => {
    const item = fixture();
    item.switchUser(null);
    item.response.resolve({ data: {}, error: null });
    item.availability.resolve(true);
    await item.api.exportAndSaveLivePersonalData().catch(() => undefined);
    assert.equal(item.state.rpcCalls, 0);
    assert.equal(item.state.shared.length, 0);
  });
  await test('Unchanged account can export and releases its listener', async () => {
    const item = fixture();
    item.response.resolve({ data: { profile: 'fixture-private-a' }, error: null });
    item.availability.resolve(true);
    await item.api.exportAndSaveLivePersonalData();
    assert.equal(item.state.shared.length, 1);
    assert.equal(item.state.listeners.size, 0);
  });
  await test('Two exports cannot overwrite each others temporary files', async () => {
    const item = fixture();
    item.availability.resolve(true);
    await item.api.savePersonalDataExport({ generatedAt: '2026-09-11T12:00:00Z', profile: 'fixture-a' });
    await item.api.savePersonalDataExport({ generatedAt: '2026-09-11T12:00:00Z', profile: 'fixture-b' });
    assert.notEqual(item.state.shared[0], item.state.shared[1]);
  });
  await test('Plain PostgREST cooldown is a safe renderable Error, without opening a file', async () => {
    const item = fixture();
    item.response.resolve({ data: null, error: { code: 'P0001', message: 'Please wait 15 minutes before creating another export' } });
    await assert.rejects(item.api.exportAndSaveLivePersonalData(), (error) => isNativeError(error) && error.message === 'Please wait 15 minutes before creating another export.');
    assert.equal(item.state.shared.length, 0);
    assert.equal(item.state.files.length, 0);
    assert.equal(item.state.listeners.size, 0);
  });
  await test('Unknown backend errors never expose internal database details', async () => {
    const item = fixture();
    item.response.resolve({ data: null, error: { code: 'P0001', message: 'Internal database detail: private table and row' } });
    await assert.rejects(item.api.requestLivePersonalDataExport(), (error) => isNativeError(error) && error.message === 'Could not create your data export.');
    assert.equal(item.state.shared.length, 0);
  });
  for (const os of ['android', 'ios']) {
    for (const phase of ['initial-error', 'initial-reject', 'recheck-error', 'recheck-reject', 'recheck-empty', 'recheck-other']) {
      await test(`${os}: ${phase} releases export resources without creating a file`, async () => {
        const item = fixture(os), initial = phase.startsWith('initial-');
        if (!initial) item.state.sessionReplies.push(session());
        const reply = phase.endsWith('-reject') ? new Error('fixture session storage unavailable')
          : phase.endsWith('-empty') ? session(null)
            : phase.endsWith('-other') ? session('fixture-b')
              : session('fixture-a', { message: 'fixture expired session detail' });
        item.state.sessionReplies.push(reply);
        ready(item);
        await assert.rejects(item.api.exportAndSaveLivePersonalData(), isNativeError);
        assert.equal(item.state.rpcCalls, initial ? 0 : 1);
        assert.equal(item.state.availabilityCalls, 0);
        assertNoFile(item);
      });
    }
    for (const stage of ['fetch', 'share-availability']) for (const change of ['logout', 'away-and-back']) {
      await test(`${os}: ${change} during ${stage} cannot share an earlier account response`, async () => {
        const item = fixture(os), pending = item.api.exportAndSaveLivePersonalData();
        const rejected = assert.rejects(pending, error => isNativeError(error) && error.message === genericFailure);
        await flush();
        if (stage === 'share-availability') { item.response.resolve({ data: payload, error: null }); await flush(); }
        item.switchUser(change === 'logout' ? null : 'fixture-b');
        if (change === 'away-and-back') item.switchUser('fixture-a');
        item.response.resolve({ data: payload, error: null });
        item.availability.resolve(true);
        await rejected;
        assertNoFile(item);
      });
    }
    for (const unavailable of [false, 'reject']) {
      await test(`${os}: share availability ${unavailable === false ? 'false' : 'rejection'} leaves no private file`, async () => {
        const item = fixture(os), pending = item.api.exportAndSaveLivePersonalData();
        const rejected = assert.rejects(pending, isNativeError);
        item.response.resolve({ data: payload, error: null }); await flush();
        if (unavailable === false) item.availability.resolve(false);
        else item.availability.reject(new Error('fixture sharing service unavailable'));
        await rejected;
        assert.equal(item.state.availabilityCalls, 1);
        assertNoFile(item);
      });
    }
    for (const failure of ['create', 'write']) {
      await test(`${os}: ${failure} failure prevents sharing and releases the account listener`, async () => {
        const item = fixture(os); item.cache.state[failure + 'Failure'] = true; ready(item);
        await assert.rejects(item.api.exportAndSaveLivePersonalData(), isNativeError);
        assert.equal(item.state.shareAttempts.length, 0);
        assert.equal(item.state.files.length, failure === 'create' ? 0 : 1);
        assert(item.state.files.every(file => !file.exists));
        assert.equal(item.state.listeners.size, 0);
      });
    }
    for (const code of ['ENOSPC', 'EIO']) {
      await test(`${os}: partial-write ${code} removes the unshared prefix and releases the settings action`, async () => {
        const item = fixture(os), action = actionFixture(item);
        item.cache.state.partialWriteFailure = { code, bytes: 17 };
        ready(item); action.invoke();
        const result = await action.state.outcome; await flush();
        assert(isNativeError(result.error));
        assert.equal(result.error.code, code);
        const [file] = item.state.files;
        assert.equal(item.state.files.length, 1);
        assert.equal(file.partialWriteBytes, 17);
        assert(file.partialWriteBytes < Buffer.byteLength(JSON.stringify(payload, null, 2) + '\n'));
        assert.equal(file.exists, false);
        assert.equal(item.state.shareAttempts.length, 0);
        assert.equal(item.state.listeners.size, 0);
        assert.equal(item.state.rpcCalls, 1);
        assert.deepEqual(action.state.notices, [genericFailure]);
        assert.deepEqual(action.state.actions, [true, false]);
        assert.equal(action.state.pending.size, 0);
        assert.equal(action.state.calls, 1);
        await flush(); assert.equal(item.state.rpcCalls, 1);
      });
    }
    await test(`${os}: partial-write with temporarily locked cleanup stays unshared and is removed by the existing retention sweep`, async () => {
      const item = fixture(os), action = actionFixture(item);
      item.cache.state.partialWriteFailure = { code: 'ENOSPC', bytes: 17, lockCleanup: true };
      ready(item); action.invoke();
      const result = await action.state.outcome; await flush();
      assert(isNativeError(result.error)); assert.equal(result.error.code, 'ENOSPC');
      assert.deepEqual(action.state.notices, [genericFailure]);
      assert.deepEqual(action.state.actions, [true, false]);
      assert.equal(action.state.pending.size, 0);
      const [file] = item.state.files;
      assert.equal(item.state.files.length, 1);
      assert.equal(file.partialWriteBytes, 17);
      assert.equal(file.exists, true);
      assert.equal(item.state.shareAttempts.length, 0);
      assert.equal(item.state.listeners.size, 0);
      item.cache.state.deleteFailures.delete(file.uri);
      item.cache.state.now += item.cache.api.PERSONAL_DATA_EXPORT_RETENTION_MS - 1;
      item.cache.api.cleanupPersonalDataExportCache(); assert.equal(file.exists, true);
      item.cache.state.now += 1;
      item.cache.api.cleanupPersonalDataExportCache(); assert.equal(file.exists, false);
      assert.equal(item.state.shareAttempts.length, 0);
      assert.equal(item.state.rpcCalls, 1);
    });
    await test(`${os}: rejected system share releases listeners and retains only bounded file access`, async () => {
      const item = fixture(os); item.state.shareFailure = new Error('fixture system sharing rejected'); ready(item);
      await assert.rejects(item.api.exportAndSaveLivePersonalData(), isNativeError);
      assert.equal(item.state.shareAttempts.length, 1); assert.equal(item.state.shared.length, 0); assert.equal(item.state.listeners.size, 0);
      const file = item.state.files[0]; assert.equal(file.value, JSON.stringify(payload, null, 2) + '\n');
      item.cache.state.now += item.cache.api.PERSONAL_DATA_EXPORT_RETENTION_MS - 1;
      item.cache.api.cleanupPersonalDataExportCache(); assert.equal(file.exists, true);
      item.cache.state.now += 1;
      item.cache.api.cleanupPersonalDataExportCache(); assert.equal(file.exists, false);
    });
    for (const failure of ['transport-rejection', 'expired-server-token']) {
      await test(`${os}: ${failure} cannot create or share a file`, async () => {
        const item = fixture(os), pending = item.api.exportAndSaveLivePersonalData();
        const rejected = assert.rejects(pending, isNativeError); await flush();
        if (failure === 'transport-rejection') item.response.reject(new Error('fixture disconnected transport'));
        else item.response.resolve({ data: payload, error: { code: 'PGRST301', message: 'fixture private token expired' } });
        await rejected;
        assert.equal(item.state.availabilityCalls, 0); assertNoFile(item);
      });
    }
    for (const [name, data] of [['null', null], ['array', []], ['string', 'fixture-private-a'], ['number', 42], ['boolean', true]]) {
      await test(`${os}: invalid ${name} response stops before filesystem access`, async () => {
        const item = fixture(os); item.response.resolve({ data, error: null });
        await assert.rejects(item.api.exportAndSaveLivePersonalData(), error => isNativeError(error) && error.message === 'The account service returned an invalid data export.');
        assert.equal(item.state.availabilityCalls, 0); assertNoFile(item);
      });
    }
    for (const failure of ['unavailable-share', 'file-write', 'file-create', 'share-reject', 'expired-session', 'transport-error', 'invalid-response']) {
      await test(`${os}: settings action recovers after ${failure} without exposing private details or automatic retry`, async () => {
        const item = fixture(os), action = actionFixture(item);
        action.invoke(); configureFailure(item, failure);
        const result = await action.state.outcome; await flush();
        assert(isNativeError(result.error));
        assert.deepEqual(action.state.notices, [genericFailure]);
        assert.deepEqual(action.state.actions, [true, false]);
        assert.equal(action.state.pending.size, 0); assert.equal(action.state.calls, 1);
        const calls = item.state.rpcCalls; await flush(); assert.equal(item.state.rpcCalls, calls);
        assert.equal(item.state.listeners.size, 0);
      });
    }
    await test(`${os}: settings action preserves only the known cooldown notice and clears pending`, async () => {
      const item = fixture(os), action = actionFixture(item);
      item.response.resolve({ data: null, error: { code: 'P0001', message: cooldown.slice(0, -1) } });
      action.invoke(); await action.state.outcome; await flush();
      assert.deepEqual(action.state.notices, [cooldown]); assert.deepEqual(action.state.actions, [true, false]);
      assertNoFile(item);
    });
    await test(`${os}: successful settings export shows ready only after the actual share promise completes`, async () => {
      const item = fixture(os), action = actionFixture(item), share = deferred(); item.state.shareGate = share.promise;
      item.response.resolve({ data: payload, error: null }); action.invoke(); await flush();
      assert.deepEqual(action.state.notices, []); assert.deepEqual(action.state.actions, [true]);
      item.availability.resolve(true); await flush();
      assert.equal(item.state.shareAttempts.length, 1); assert.equal(item.state.shared.length, 0);
      assert.deepEqual(action.state.notices, []); assert.deepEqual(action.state.actions, [true]);
      share.resolve(); await action.state.outcome; await flush();
      assert.deepEqual(action.state.notices, ['Your private data export is ready.']);
      assert.deepEqual(action.state.actions, [true, false]); assert.equal(item.state.shared.length, 1);
      assert.equal(item.state.listeners.size, 0);
    });
    for (const result of ['success', 'failure']) {
      await test(`${os}: late ${result} cannot mutate an obsolete settings screen`, async () => {
        const item = fixture(os), action = actionFixture(item);
        action.invoke(); await flush();
        if (result === 'failure') {
          item.switchUser('fixture-b');
          item.response.resolve({ data: null, error: { message: 'fixture backend failure' } });
        } else { action.state.current = false; ready(item); }
        await action.state.outcome; await flush();
        assert.deepEqual(action.state.notices, []); assert.deepEqual(action.state.actions, [true]);
        assert.equal(item.state.listeners.size, 0);
      });
    }
  }
  await test('Settings action does not start another export while its rendered action is pending', async () => {
    const item = fixture(), action = actionFixture(item);
    action.invoke(); await flush(); action.invoke(); ready(item);
    await action.state.outcome; await flush(); assert.equal(action.state.calls, 1); assert.equal(item.state.rpcCalls, 1);
  });
  await test('Disconnected-mode settings cannot access a live export', async () => {
    const item = fixture(), action = actionFixture(item, false);
    action.invoke(); await flush(); assert.equal(action.state.calls, 0); assert.equal(item.state.rpcCalls, 0);
    assert.deepEqual(action.state.notices, ['Data export is available when connected to your live account.']); assert.equal(action.state.pending.size, 0);
  });
  await test('An obsolete account settings action cannot start an export', async () => {
    const item = fixture(), action = actionFixture(item); item.switchUser('fixture-b');
    action.invoke(); await flush(); assert.equal(action.state.calls, 0); assert.equal(item.state.rpcCalls, 0);
    assert.deepEqual(action.state.actions, []); assert.deepEqual(action.state.notices, []);
  });
  console.log(JSON.stringify({ scope: 'Actual export API, cache and settings action with isolated Android/iOS adapters, fake accounts and in-memory files; no network or device acceptance', results }, null, 2));
  if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
