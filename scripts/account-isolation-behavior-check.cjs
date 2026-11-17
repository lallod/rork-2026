const assert = require('node:assert/strict');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox } = require('./lib/draft-encryption-fixture.cjs');
const { QueryClient } = require(path.resolve(__dirname, '../rork-2026-main/expo/node_modules/@tanstack/react-query'));

const { queryKeys } = loadSource('rork-2026-main/expo/lib/api/queryKeys.ts');
const userA = { id: 'fixture-user-a', name: 'Fixture A', role: 'member', requiresLegalConsent: false };
const userB = { id: 'fixture-user-b', name: 'Fixture B', role: 'member', requiresLegalConsent: false };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function flush() {
  for (let index = 0; index < 30; index += 1) await Promise.resolve();
}

// Execute one context factory to capture its real callbacks. This is not a React renderer.
function contextProbe() {
  let factory;
  const states = [];
  const effects = [];
  return {
    states, effects,
    react: {
      useCallback: (callback) => callback,
      useMemo: (callback) => callback(),
      useRef: (current) => ({ current }),
      useEffect: (effect) => { effects.push(effect); },
      useState(initial) {
        const index = states.length;
        states.push(typeof initial === 'function' ? initial() : initial);
        return [states[index], (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
      },
    },
    createContextHook(callback) { factory = callback; return [() => null, () => null]; },
    capture() { assert.equal(typeof factory, 'function'); return factory(); },
  };
}

function queryClient() {
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
}

async function accessFixture() {
  const probe = contextProbe();
  const cache = queryClient();
  const state = { profile: userA, session: { user: { id: userA.id }, access_token: 'fixture-a' }, token: null, listener: null };
  const timers = new Map();
  let timerId = 0;
  loadSource('rork-2026-main/expo/contexts/AppAccessContext.tsx', {
    imports: {
      react: probe.react,
      '@nkzw/create-context-hook': { default: probe.createContextHook },
      '@tanstack/react-query': { useQueryClient: () => cache },
      '@/constants/access-control': {},
      '@/lib/api/authSessionEvents': { subscribeToAuthSessionExpired: () => () => {} },
      '@/lib/api/client': {
        setApiAuthToken: async (token) => { state.token = token; },
        getApiAuthToken: async () => { throw new Error('Unexpected legacy auth'); },
        fetchStoredApiAuthUser: async () => { throw new Error('Unexpected legacy auth'); },
      },
      '@/lib/supabase/auth': { fetchSupabaseAuthUser: async () => state.profile },
      '@/lib/auth/authMutations': loadSource('rork-2026-main/expo/lib/auth/authMutations.ts'),
      '@/lib/supabase/accountScope': { async captureSupabaseAccount(id) {
        assert.equal(id, state.session?.user.id);
        return { userId: id, accessToken: state.session.access_token, isCurrent: () => state.session?.user.id === id,
          assertCurrent() { assert.equal(id, state.session?.user.id); }, dispose() {} };
      } },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: { auth: {
        getSession: async () => ({ data: { session: state.session } }),
        signOut: async () => { state.session = null; return { error: null }; },
        onAuthStateChange: (listener) => { state.listener = listener; return { data: { subscription: { unsubscribe() {} } } }; },
      } } },
      '@/lib/auth/sessionRecovery': loadSource('rork-2026-main/expo/lib/auth/sessionRecovery.ts'),
    },
    globals: {
      process: { env: { EXPO_PUBLIC_ENABLE_E2E_AUTH: 'false' } },
      setTimeout(callback) { timers.set(++timerId, callback); return timerId; },
      clearTimeout(id) { timers.delete(id); },
    },
  });
  probe.capture();
  const cleanups = probe.effects.map((effect) => effect());
  async function settle() {
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await flush();
      if (!timers.size) return;
      const pending = [...timers.values()];
      timers.clear();
      for (const callback of pending) callback();
    }
    throw new Error('Auth fixture did not settle');
  }
  await settle();
  cache.setQueryData(queryKeys.profiles.currentUser, userA);
  return {
    cache, state, settle,
    emit(event, user) {
      state.profile = user;
      state.session = user ? { user: { id: user.id }, access_token: `fixture-${user.id}` } : null;
      state.listener(event, state.session);
    },
    dispose() { for (const cleanup of cleanups) if (typeof cleanup === 'function') cleanup(); cache.clear(); },
  };
}

function profileMutationFixture() {
  const probe = contextProbe();
  const cache = queryClient();
  const pending = deferred();
  const writes = [];
  cache.setQueryData(queryKeys.profiles.currentUser, userA);
  cache.setQueryData(queryKeys.profiles.live, []);
  loadSource('rork-2026-main/expo/contexts/AppDataContext.tsx', {
    imports: {
      react: probe.react,
      'expo-router': { usePathname: () => '/swipe' },
      '@nkzw/create-context-hook': { default: probe.createContextHook },
      '@tanstack/react-query': {
        useQueryClient: () => cache,
        useQuery: (options) => ({ data: cache.getQueryData(options.queryKey), isLoading: false, isError: false, error: null }),
      },
      '@/contexts/AppAccessContext': { useAppAccess: () => ({ dataSourceMode: 'live', authUserId: userA.id, hasLiveAuthSession: true, hasLoadedStoredAccess: true, requiresLegalConsent: false, role: 'member', setRole() {} }) },
      '@/lib/settings/useSettingsAccount': { useSettingsAccount: () => ({ isCurrent: () => true }) },
      '@/lib/api/profiles': {
        fetchLiveProfiles: async () => [],
        fetchLiveCurrentUser: async () => userA,
        updateLiveCurrentUserProfile: (updates) => { writes.push(updates); return pending.promise; },
      },
      '@/lib/api/queryKeys': { queryKeys },
      '@/lib/api/userIds': { isSameLiveUserId: (left, right) => left === right },
      '@/lib/profiles/localCurrentUser': { fetchLocalCurrentUser: async () => null, saveLocalCurrentUser: async () => {} },
      '@/lib/profiles/localProfiles': { fetchLocalProfiles: async () => [] },
      '@/lib/profiles/currentProfileLoad': loadSource('rork-2026-main/expo/lib/profiles/currentProfileLoad.ts', { globals: { Error, AbortController, setTimeout, clearTimeout } }),
    },
  });
  const callbacks = probe.capture();
  return { cache, pending, writes, callbacks };
}

function outboxFixture() {
  const memory = new Map();
  let nextId = 0;
  const api = loadOutbox({
    globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid' } } },
    imports: {
      '@/lib/api/client': { getApiBaseUrl: () => null },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
      '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
      '@react-native-async-storage/async-storage': { default: {
        getItem: async (key) => memory.get(key) ?? null,
        setItem: async (key, value) => { memory.set(key, value); },
        removeItem: async (key) => { memory.delete(key); },
      } },
      'expo-crypto': { randomUUID: () => `fixture-message-${++nextId}` },
      '@/lib/messages/messageOutboxQueue': loadSource('rork-2026-main/expo/lib/messages/messageOutboxQueue.ts'),
    },
  });
  return { api, memory };
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error;
      results.push({ name, status: 'FINDING', message: error.message });
    }
  }
  await test('Completed sign-out clears cached current user', async () => {
    const item = await accessFixture();
    try {
      item.emit('SIGNED_OUT', null);
      await item.settle();
      assert.equal(item.cache.getQueryData(queryKeys.profiles.currentUser), undefined);
      assert.equal(item.state.token, null);
    } finally { item.dispose(); }
  });
  await test('Same-user token refresh preserves current-user cache', async () => {
    const item = await accessFixture();
    try {
      item.emit('TOKEN_REFRESHED', userA);
      await item.settle();
      assert.equal(item.cache.getQueryData(queryKeys.profiles.currentUser).id, userA.id);
    } finally { item.dispose(); }
  });
  await test('Different-user SIGNED_IN must discard previous-user cache', async () => {
    const item = await accessFixture();
    try {
      item.emit('SIGNED_IN', userB);
      await item.settle();
      assert.notEqual(item.cache.getQueryData(queryKeys.profiles.currentUser)?.id, userA.id, 'Previous user remains cached after identity changes');
    } finally { item.dispose(); }
  });
  await test('Rapid sign-out/sign-in must discard previous-user cache', async () => {
    const item = await accessFixture();
    try {
      item.emit('SIGNED_OUT', null);
      item.emit('SIGNED_IN', userB);
      await item.settle();
      assert.notEqual(item.cache.getQueryData(queryKeys.profiles.currentUser)?.id, userA.id, 'New session prevented old cache from being cleared');
    } finally { item.dispose(); }
  });
  await test('Same-session completed profile save updates its own cache', async () => {
    const item = profileMutationFixture();
    try {
      item.callbacks.updateCurrentUser({ bio: 'fixture update' });
      assert.equal(item.writes.length, 1);
      item.pending.resolve({ ...userA, bio: 'saved fixture' });
      await flush();
      assert.equal(item.cache.getQueryData(queryKeys.profiles.currentUser).bio, 'saved fixture');
    } finally { item.cache.clear(); }
  });
  for (const outcome of ['resolve', 'reject']) {
    await test(`Old profile save ${outcome} must not overwrite a new account cache`, async () => {
      const item = profileMutationFixture();
      try {
        item.callbacks.updateCurrentUser({ bio: 'fixture update' });
        item.cache.clear();
        item.cache.setQueryData(queryKeys.profiles.currentUser, userB);
        if (outcome === 'resolve') item.pending.resolve({ ...userA, bio: 'old saved fixture' });
        else item.pending.reject(new Error('Old request failed'));
        await flush();
        assert.equal(item.cache.getQueryData(queryKeys.profiles.currentUser).id, userB.id, 'Old profile response replaced new-user cache after clearing');
      } finally { item.cache.clear(); }
    });
  }
  await test('Pending message queues are isolated by sender and recipient', async () => {
    const { api } = outboxFixture();
    await api.preparePendingLiveMessage(userA.id, { recipientId: 'recipient-one', text: 'Fixture A' });
    await api.preparePendingLiveMessage(userB.id, { recipientId: 'recipient-one', text: 'Fixture B' });
    assert.equal((await api.loadPendingLiveMessages(userA.id, 'recipient-one'))[0].payload.text, 'Fixture A');
    assert.equal((await api.loadPendingLiveMessages(userB.id, 'recipient-one'))[0].payload.text, 'Fixture B');
    assert.equal((await api.loadPendingLiveMessages(userA.id, 'recipient-two')).length, 0);
  });
  await test('Concurrent message preparation preserves all distinct items', async () => {
    const { api } = outboxFixture();
    await Promise.all(Array.from({ length: 20 }, (_, index) => api.preparePendingLiveMessage(userA.id, { recipientId: 'recipient-one', text: `Fixture ${index}` })));
    const pending = await api.loadPendingLiveMessages(userA.id, 'recipient-one');
    assert.equal(pending.length, 20);
    assert.equal(new Set(pending.map((item) => item.clientMessageId)).size, 20);
  });
  await test('Clearing one sender message preserves the other sender queue', async () => {
    const { api } = outboxFixture();
    const first = await api.preparePendingLiveMessage(userA.id, { recipientId: 'recipient-one', text: 'Fixture A' });
    await api.preparePendingLiveMessage(userB.id, { recipientId: 'recipient-one', text: 'Fixture B' });
    await api.clearPendingLiveMessage(userA.id, 'recipient-one', first.clientMessageId);
    assert.equal((await api.loadPendingLiveMessages(userA.id, 'recipient-one')).length, 0);
    assert.equal((await api.loadPendingLiveMessages(userB.id, 'recipient-one')).length, 1);
  });
  await test('Malformed and wrong-owner local queue rows are not returned', async () => {
    const { api, memory } = outboxFixture();
    const pending = await api.preparePendingLiveMessage(userA.id, { recipientId: 'recipient-one', text: 'Fixture A' });
    memory.set('kurdlove:message-outbox:v3:' + JSON.stringify(['https://fixture.invalid', userB.id, 'recipient-one']), JSON.stringify({ version: 3, project: 'https://fixture.invalid', items: [pending] }));
    await assert.rejects(api.loadPendingLiveMessages(userB.id, 'recipient-one'), /Nothing was deleted/);
    memory.set(`kurdlove:message-outbox:v2:${userA.id}:recipient-one`, '{invalid fixture');
    await assert.rejects(api.loadPendingLiveMessages(userA.id, 'recipient-one'), /Nothing was deleted/);
    assert.equal(memory.get(`kurdlove:message-outbox:v2:${userA.id}:recipient-one`), '{invalid fixture');
  });
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, scope: 'Actual context callbacks, QueryClient and outbox source with a one-pass hook capture and in-memory auth/storage. Not React rendering, a signed user session, physical-device behavior or a server authorization test.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}
main().catch((error) => { console.error(`Account-isolation harness error: ${error.message}`); process.exitCode = 2; });
