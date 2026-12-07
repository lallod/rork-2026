const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const base = 'rork-2026-main/expo/';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const uuid = (number) => `33333333-3333-4333-8333-${String(number).padStart(12, '0')}`;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

function fixture(options = {}) {
  const f = {
    user: A, listeners: new Set(), memory: new Map(), objects: new Map(), calls: [], hooks: new Map(), nextId: 0, reads: 0,
    tables: {
      profiles: [{ user_id: A, verification_status: 'unverified', verified_at: null }, { user_id: B, verification_status: 'unverified', verified_at: null }],
      profile_verifications: [], media_assets: [],
    },
  };
  f.switchUser = (user) => {
    f.user = user;
    for (const listener of f.listeners) listener(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null);
  };
  f.once = (stage, callback) => f.hooks.set(stage, callback);
  async function run(stage, user, action) {
    f.calls.push({ stage, user });
    const hook = f.hooks.get(stage);
    f.hooks.delete(stage);
    return hook ? hook(action) : action();
  }
  const auth = {
    onAuthStateChange(callback) {
      f.listeners.add(callback);
      return { data: { subscription: { unsubscribe: () => f.listeners.delete(callback) } } };
    },
    async getSession() { return { data: { session: f.user ? { user: { id: f.user }, access_token: `token:${f.user}` } : null } }; },
  };
  function clientFor(token) {
    const user = token.replace('token:', '');
    return {
      from(table) {
        let operation = 'read', payload, limit, promise;
        const filters = [];
        const query = {
          select() { return query; }, eq(k, v) { filters.push(row => row[k] === v); return query; },
          is(k, v) { filters.push(row => (row[k] ?? null) === v); return query; },
          order() { return query; }, limit(value) { limit = value; return query; },
          insert(value) { operation = 'insert'; payload = value; return query; },
          update(value) { operation = 'update'; payload = value; return query; },
          single() { return query; }, maybeSingle() { return query; },
          then(resolve, reject) {
            promise ??= run(`${table}:${operation}`, user, () => {
              const owned = (row) => (row.user_id ?? row.owner_id) === user;
              if (operation === 'insert') {
                assert.ok(owned(payload), 'Write crossed the captured account boundary');
                if (f.tables[table].some(row => row.id === payload.id)) return { error: new Error('duplicate primary key') };
                const row = { submitted_at: '2026-09-12T12:00:00Z', deleted_at: null, ...payload };
                f.tables[table].push(row);
                return { data: row, error: null };
              }
              let rows = f.tables[table].filter(row => owned(row) && filters.every(filter => filter(row)));
              if (operation === 'update') {
                rows.forEach(row => Object.assign(row, payload));
                return { data: rows[0] ? { ...rows[0] } : null, error: null };
              }
              if (limit) rows = rows.slice(-limit);
              return { data: rows[0] ? { ...rows[0] } : null, error: null };
            });
            return promise.then(resolve, reject);
          },
        };
        return query;
      },
      storage: { from(bucket) { return {
        async list(folder, { search }) {
          return run('storage:list', user, () => ({ data: [...f.objects.entries()]
            .filter(([path]) => path.startsWith(`${folder}/`) && path.split('/').pop().includes(search))
            .map(([path, blob]) => ({ name: path.split('/').pop(), id: 'object-id', metadata: { size: blob.size, mimetype: blob.type } })), error: null }));
        },
        async upload(path, blob, options) {
          assert.equal(bucket, 'verification-media');
          assert.ok(path.startsWith(`${user}/`));
          assert.equal(options.upsert, false);
          return run('storage:upload', user, () => {
            if (f.objects.has(path)) return { error: new Error('already uploaded') };
            f.objects.set(path, blob);
            return { data: { path }, error: null };
          });
        },
        remove() { throw new Error('Verification retry must never delete storage'); },
      }; } },
    };
  }
  const source = (file, imports = {}, project = 'https://fixture.invalid') => loadSource(base + file, {
    imports, globals: { Error, URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } },
  });
  const localStorage = {
    getAllKeys: async () => [...f.memory.keys()],
    getItem: async key => f.memory.get(key) ?? null,
    setItem: async (key, value) => {
      if (f.failJournal) throw new Error('disk unavailable');
      f.memory.set(key, value);
    },
    removeItem: async key => { if (f.failClear) throw new Error('disk unavailable'); f.memory.delete(key); },
  };
  f.protection = draftEncryptionFixture(localStorage, options.platform ?? 'web');
  f.newRuntime = (project = 'https://fixture.invalid') => {
    const accountScope = source('lib/supabase/accountScope.ts', { '@/lib/supabase/client': { supabase: { auth } } });
    const journal = source('lib/supabase/verificationAttempt.ts', {
      '@react-native-async-storage/async-storage': { default: localStorage },
      '@/lib/onboarding/draftEncryption': f.protection.reload(),
      'expo-crypto': { randomUUID: () => uuid(++f.nextId) },
    }, project);
    f.journal = journal;
    const resumable = source('lib/media/resumableMediaAsset.ts', { './storageUploadBody': source('lib/media/storageUploadBody.ts') });
    const forbidden = () => { throw new Error('Resumable uploads must use their own durable journal'); };
    const storage = source('lib/media/storage.ts', {
      './storageUploadBody': source('lib/media/storageUploadBody.ts'),
      '@/lib/supabase/client': { supabase: { storage: { from: forbidden } } },
      '@/lib/media/resumableMediaAsset': resumable,
      '@/lib/media/mediaUploadTransaction': source('lib/media/mediaUploadTransaction.ts'),
      '@/lib/media/mediaUploadRecovery': { trackPendingMediaUpload: forbidden, clearPendingMediaUpload: forbidden },
      '@/lib/media/mediaUploadRecoveryQueue': { markMediaUploadActive: forbidden, clearMediaUploadActive: forbidden },
    });
    return source('lib/supabase/profileVerification.ts', {
      '@/lib/supabase/client': { createAccountSupabaseClient: clientFor },
      '@/lib/supabase/accountScope': accountScope,
      '@/lib/supabase/verificationAttempt': journal,
      '@/lib/media/resumableMediaAsset': resumable,
      '@/lib/media/storage': storage,
      '@/lib/media/uploadMedia': { imageReferenceToBlob: async uri => {
        f.reads += 1;
        assert.equal(uri, 'private-selfie-uri');
        return { type: 'image/jpeg', size: 1024 };
      } },
    });
  };
  f.api = f.newRuntime();
  f.assertComplete = () => {
    assert.equal(f.objects.size, 1);
    assert.equal(f.tables.media_assets.length, 1);
    assert.equal(f.tables.profile_verifications.length, 1);
    assert.equal(f.tables.profile_verifications[0].selfie_media_asset_id, f.tables.media_assets[0].id);
    assert.equal(f.tables.profiles[0].verification_status, 'pending');
    assert.equal(f.memory.size, 0);
    assert.equal(f.listeners.size, 0);
  };
  return f;
}

async function main() {
  const results = [];
  async function test(name, callback) {
    try { await callback(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); }
  }
  await test('One clean submission creates one private object, asset and request', async () => {
    const f = fixture();
    const result = await f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri');
    assert.equal(result.status, 'pending');
    f.assertComplete();
    assert.equal(f.reads, 1);
  });
  await test('Rapid double submit shares the same in-flight operation', async () => {
    const f = fixture();
    const first = f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri');
    const second = f.api.submitSupabaseProfileVerification(A, 'another-selfie');
    assert.equal(first, second);
    await first;
    f.assertComplete();
  });
  for (const stage of ['storage:upload', 'media_assets:insert', 'profile_verifications:insert', 'profiles:update']) {
    for (const committed of [false, true]) {
      await test(`${stage}: ${committed ? 'lost committed response' : 'rejected write'} resumes after process restart`, async () => {
        const f = fixture();
        f.once(stage, action => {
          if (committed) action();
          if (stage === 'storage:upload') f.once('storage:list', () => ({ error: new Error('offline reconcile') }));
          if (stage === 'media_assets:insert') f.once('media_assets:read', () => ({ error: new Error('offline reconcile') }));
          if (stage === 'profile_verifications:insert') f.once('profile_verifications:read', () => ({ error: new Error('offline reconcile') }));
          throw new Error('private provider detail must not reach UI');
        });
        await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), error => !error.message.includes('private provider'));
        assert.equal(f.memory.size, 1);
        const journal = JSON.parse([...f.memory.values()][0]);
        assert.deepEqual(Object.keys(journal).sort(), ['mediaAssetId', 'project', 'requestId', 'userId', 'version']);
        assert.equal(f.listeners.size, 0);
        const resumed = f.newRuntime();
        const { canResume } = await resumed.fetchVerificationResumeState(A);
        assert.equal(canResume, committed || stage !== 'storage:upload');
        const result = await resumed.submitSupabaseProfileVerification(A, canResume ? undefined : 'private-selfie-uri');
        assert.equal(result.id, journal.requestId);
        f.assertComplete();
      });
    }
  }
  for (const stage of ['storage:upload', 'media_assets:insert', 'profile_verifications:insert']) {
    await test(`${stage}: reconciliation accepts committed writes without a new identity`, async () => {
      const f = fixture();
      f.once(stage, action => { action(); return { error: new Error('response lost') }; });
      await f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri');
      f.assertComplete();
    });
  }
  for (const stage of ['storage:upload', 'media_assets:insert', 'profile_verifications:insert', 'profiles:read', 'profiles:update']) {
    for (const nextUser of [B, null, 'round-trip']) {
      await test(`${stage}: ${nextUser ?? 'logout'} cannot continue A's operation`, async () => {
        const f = fixture();
        f.once(stage, action => {
          f.switchUser(nextUser === 'round-trip' ? B : nextUser);
          if (nextUser === 'round-trip') f.switchUser(A);
          return action();
        });
        await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Not signed in/);
        assert.equal(f.calls.at(-1).stage, stage);
        assert.ok(f.calls.every(call => call.user === A));
        assert.equal(f.listeners.size, 0);
        assert.equal(f.tables.profiles[1].verification_status, 'unverified');
      });
    }
  }
  await test('A pending request is reused even after the journal was already cleared', async () => {
    const f = fixture();
    const first = await f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri');
    const second = await f.newRuntime().submitSupabaseProfileVerification(A, 'another-selfie');
    assert.equal(first.id, second.id);
    f.assertComplete();
    assert.equal(f.reads, 1);
  });
  await test('Local journal write failure prevents all uploads and inserts', async () => {
    const f = fixture(); f.failJournal = true;
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
    assert.equal(f.objects.size + f.tables.media_assets.length + f.tables.profile_verifications.length, 0);
  });
  await test('Clear failure does not turn committed success into another submission', async () => {
    const f = fixture(); f.failClear = true;
    const first = await f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri');
    assert.equal(f.memory.size, 1);
    f.failClear = false;
    const second = await f.newRuntime().submitSupabaseProfileVerification(A);
    assert.equal(first.id, second.id);
    f.assertComplete();
  });
  await test('Corrupt journal fails closed without replacing IDs or uploading', async () => {
    const f = fixture(); f.memory.set(`kurdlove:verification-attempt:v1:${A}`, '{broken');
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /restore/);
    assert.equal(f.objects.size + f.nextId, 0);
    assert.equal(f.memory.size, 1);
  });
  await test('Session mismatch rejects before reading a private selfie or writing', async () => {
    const f = fixture(); f.switchUser(B);
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Not signed in/);
    assert.equal(f.calls.length + f.reads + f.memory.size, 0);
    assert.equal(f.listeners.size, 0);
  });
  await test('Concurrent admin approval is not downgraded by the profile update', async () => {
    const f = fixture();
    f.once('profiles:update', action => {
      Object.assign(f.tables.profiles[0], { verification_status: 'verified', verified_at: 'now' });
      return action();
    });
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Retry/);
    assert.equal(f.tables.profiles[0].verification_status, 'verified');
    assert.equal(f.tables.profiles[0].verified_at, 'now');
    await f.newRuntime().submitSupabaseProfileVerification(A);
    assert.equal(f.memory.size, 0);
  });
  await test('Pre-journal pending requests can repair profile status without uploading', async () => {
    const f = fixture();
    f.tables.profile_verifications.push({ id: uuid(99), user_id: A, status: 'pending', submitted_at: '2026-09-10' });
    assert.equal((await f.api.fetchVerificationResumeState(A)).canResume, true);
    await f.api.submitSupabaseProfileVerification(A);
    assert.equal(f.tables.profiles[0].verification_status, 'pending');
    assert.equal(f.tables.profile_verifications.length, 1);
    assert.equal(f.objects.size + f.reads + f.memory.size, 0);
  });
  await test('An update affecting no profile row is not presented as completed', async () => {
    const f = fixture();
    f.once('profiles:update', () => ({ data: null, error: null }));
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Retry/);
    assert.equal(f.memory.size, 1);
    await f.newRuntime().submitSupabaseProfileVerification(A);
    f.assertComplete();
  });
  await test('Moderated request after interruption is not resubmitted or reset to pending', async () => {
    const f = fixture();
    f.once('profiles:update', () => ({ error: new Error('offline') }));
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
    f.tables.profile_verifications[0].status = 'rejected';
    f.tables.profiles[0].verification_status = 'rejected';
    const response = await f.newRuntime().submitSupabaseProfileVerification(A);
    assert.equal(response.status, 'rejected');
    assert.equal(f.tables.profiles[0].verification_status, 'rejected');
    assert.equal(f.tables.profile_verifications.length, 1);
    assert.equal(f.memory.size, 0);
  });
  await test('Recovery information is isolated per account', async () => {
    const f = fixture();
    f.once('profile_verifications:insert', () => ({ error: new Error('offline') }));
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
    f.switchUser(B);
    assert.equal((await f.api.fetchVerificationResumeState(B)).canResume, false);
    assert.equal(f.memory.size, 1);
  });
  await test('A delayed read cannot deliver A verification state after account switch', async () => {
    const f = fixture(), gate = deferred(), reached = deferred();
    f.once('profile_verifications:read', async action => { reached.resolve(); await gate.promise; return action(); });
    const pending = f.api.fetchSupabaseProfileVerification(A);
    await reached.promise;
    f.switchUser(B); gate.resolve();
    await assert.rejects(() => pending, /Not signed in/);
    assert.equal(f.listeners.size, 0);
  });
  await test('Pinned client disables persisted auth and does not read the global session', async () => {
    const configurations = [];
    const module = loadSource(base + 'lib/supabase/client.ts', { globals: { process: { env: {
      EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture-public-key',
    } } }, imports: {
      '@supabase/supabase-js': { createClient: (...args) => { configurations.push(args[2]); return {}; } },
      'react-native': { Platform: { OS: 'web' } }, './authStorage': { authStorage: {} },
    } });
    module.createAccountSupabaseClient('account-a-token');
    const config = configurations.at(-1);
    assert.equal(await config.accessToken(), 'account-a-token');
    assert.equal(config.auth.persistSession, false);
    assert.equal(config.auth.autoRefreshToken, false);
    assert.equal(config.auth.detectSessionInUrl, false);
  });
  await test('Verification mutation refreshes both request and recovery state on failure', async () => {
    const { node, source } = variableInitializer(base + 'app/settings-detail.tsx', 'verificationMutation');
    const writes = [];
    const config = evaluate(`module.exports = ${node.getText(source)}`, 'verification-ui.ts', { globals: {
      useMutation: value => value, setActionPending: () => {},
      queryClient: { invalidateQueries: value => writes.push(value.queryKey) },
    } });
    let released = 0;
    config.onSettled(undefined, new Error('offline'), { account: { userId: A, isCurrent: () => true }, imageReader: { release: () => { released++; } } });
    assert.equal(released, 1);
    assert.deepEqual(writes.map(row => [...row]), [['profile-verification-resume', A], ['profile-verification', A]]);
  });
  const { source: settingsSource } = variableInitializer(base + 'app/settings-detail.tsx', 'verificationMutation');
  let renderSource;
  function findRender(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'renderVerificationControls') renderSource = node.getText(settingsSource);
    ts.forEachChild(node, findRender);
  }
  findRender(settingsSource);
  assert.ok(renderSource);
  for (const state of [
    { name: 'empty', pick: false, submit: true },
    { name: 'selected', selfie: 'photo', pick: false, submit: false },
    { name: 'picking replacement', selfie: 'photo', picking: true, pick: true, submit: true },
    { name: 'uploading', selfie: 'photo', busy: true, pick: true, submit: true },
    { name: 'resumable after restart', resume: true, pick: true, submit: false },
    { name: 'pending review', status: 'pending', pick: true, submit: true },
    { name: 'pending with unfinished status', status: 'pending', resume: true, pick: true, submit: false },
    { name: 'verified', status: 'approved', pick: true, submit: true },
    { name: 'status lookup failed', failed: true, pick: true, submit: true },
    { name: 'status lookup retrying', failed: true, fetching: true, pick: true, submit: true },
    { name: 'unproven legacy needs help', help: true, pick: true, submit: true },
    { name: 'unproven legacy with selected photo', help: true, selfie: 'photo', pick: true, submit: true },
    { name: 'unproven legacy retrying', help: true, fetching: true, pick: true, submit: true },
  ]) {
    await test(`Rendered verification controls: ${state.name}`, () => {
      const calls = [];
      let current = true;
      const account = { userId: A, isCurrent: () => current };
      const globals = {
        React: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) },
        styles: {}, colors: {}, currentUser: { verified: false }, settingsAccount: account, isLiveMode: true,
        verificationQuery: { data: { status: state.status }, isError: Boolean(state.failed), isFetching: Boolean(state.fetching), refetch: () => calls.push('status') },
        verificationResumeQuery: { data: { canResume: state.resume, needsHelp: state.help }, isError: false, isFetching: Boolean(state.fetching), refetch: () => calls.push('resume') },
        router: { push: route => calls.push(route) },
        verificationMutation: { isPending: Boolean(state.busy), variables: { account } }, pendingActionLabels: new Set(),
        verificationSelfieUri: state.selfie, isPickingVerificationSelfie: Boolean(state.picking), pickVerificationSelfie: () => {}, submitVerificationSelfie: () => {},
      };
      for (const name of ['View', 'Text', 'TouchableOpacity', 'Image', 'Camera', 'Upload', 'Shield', 'ShieldCheck', 'RefreshCw', 'HelpCircle']) globals[name] = name;
      const compiledRender = ts.transpileModule(`module.exports = ${renderSource}`, {
        fileName: 'verification-controls.tsx',
        compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const render = evaluate(compiledRender, 'verification-controls.js', { globals });
      const nodes = [];
      function walk(node) { if (!node || typeof node !== 'object') return; nodes.push(node); (node.children ?? []).flat(Infinity).forEach(walk); }
      walk(render());
      const byId = id => nodes.find(node => node.props?.testID === id);
      const completedStatus = ['approved', 'pending'].includes(state.status) && !state.resume && !state.help && !state.failed;
      if (completedStatus) {
        assert.equal(byId('settings-detail-pick-verification-selfie'), undefined);
        assert.equal(byId('settings-detail-submit-verification-selfie'), undefined);
        assert.equal(byId('settings-detail-verification-checklist'), undefined);
      } else {
        assert.equal(byId('settings-detail-pick-verification-selfie').props.disabled, state.pick);
        assert.equal(byId('settings-detail-pick-verification-selfie').props.accessibilityState.busy, Boolean(state.picking));
        assert.equal(byId('settings-detail-submit-verification-selfie').props.disabled, state.submit);
      }
      if (state.resume) assert.equal(byId('settings-detail-submit-verification-selfie').props.accessibilityLabel, 'Continue verification submission');
      if (state.failed || state.help) {
        const retry = byId('settings-detail-retry-verification-status');
        assert.equal(Boolean(retry.props.disabled), Boolean(state.fetching));
        retry.props.onPress();
        assert.deepEqual(calls, ['status', 'resume']);
        current = false;
        retry.props.onPress();
        assert.equal(calls.length, 2);
        current = true;
      }
      const help = byId('settings-detail-verification-help');
      assert.equal(Boolean(help), Boolean(state.help));
      if (help) {
        help.props.onPress();
        assert.equal(calls.at(-1).pathname, '/settings-detail');
        assert.equal(calls.at(-1).params.section, 'help');
        const count = calls.length;
        current = false;
        help.props.onPress();
        assert.equal(calls.length, count);
      }
    });
  }
  console.log(JSON.stringify({ ok: results.every(result => result.status === 'PASS'),
    scope: 'Actual client, journal, storage helper and account guards with in-memory transport faults. Not a live RLS, cross-device uniqueness, or abandoned-media retention test.', results }, null, 2));
  if (results.some(result => result.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, A, B, uuid };
