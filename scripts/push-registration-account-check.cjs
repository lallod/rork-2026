const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const OWNER = '22222222-2222-4222-8222-000000000001';
const OTHER = '22222222-2222-4222-8222-000000000002';
function storageKey(userId, kind, options = {}) {
  const provider = options.provider ?? 'supabase';
  const apiUrl = options.apiUrl ?? 'https://api.push-fixture.test';
  const issuer = provider === 'supabase' ? options.backend ?? 'https://push-fixture.supabase.co' : apiUrl;
  const auth = JSON.stringify([2, provider, issuer, apiUrl]);
  const environment = JSON.stringify([auth, options.projectId ?? '44444444-4444-4444-8444-000000000001']);
  const identity = JSON.stringify([3, environment, options.surface ?? 'native', options.registerDevice === false ? 'local' : 'live', userId]);
  return `kurdlove.push.v3.${createHash('sha256').update(identity).digest('hex')}.${kind}`;
}
const key = (userId, options) => storageKey(userId, 'registration', options);
const removalKey = (userId, options) => storageKey(userId, 'removal', options);
const installation = (n) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;
const registered = { status: 'registered', token: 'ExponentPushToken[fixture]', message: 'Fixture', updatedAt: '2026-09-12T00:00:00Z' };
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
async function flush() { for (let index = 0; index < 150; index += 1) await Promise.resolve(); }

function fixture(options = {}) {
  const state = { user: OWNER, calls: [], storage: options.storage ?? new Map(), secure: options.secure ?? new Map(), ids: 0, schedules: [], prompts: 0,
    afterUser: null, beforeRpc: null, afterRpc: null, permission: null, token: null, failWrite: false,
    failSecure: false, failRpc: false, failRead: false, granted: true, available: true, secureOps: [],
    beforeSecure: async () => {}, afterSecure: async () => {}, beforeStorage: async () => {}, afterStorage: async () => {},
    apiCalls: [], apiRevision: 0, beforeApi: null, afterApi: null, afterCapture: null, beforeDigest: null, storageOps: [] };
  const env = {
    EXPO_PUBLIC_AUTH_PROVIDER: options.provider ?? 'supabase',
    EXPO_PUBLIC_SUPABASE_URL: options.backend ?? 'https://push-fixture.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-fixture-key',
    EXPO_PUBLIC_API_URL: options.apiUrl ?? 'https://api.push-fixture.test',
  };
  const constants = { expoConfig: { extra: { eas: { projectId: Object.hasOwn(options, 'projectId') ? options.projectId : '44444444-4444-4444-8444-000000000001' } } } };
  const apiClient = {
    getApiBaseUrl: () => env.EXPO_PUBLIC_API_URL,
    async captureApiAuthScope() {
      const user = state.user; const revision = state.apiRevision;
      const token = user ? `fixture-${user}` : null;
      const scope = { token, isCurrent: () => state.user === user && state.apiRevision === revision };
      await state.afterCapture?.(); return scope;
    },
    async requestJson(endpoint, options = {}) {
      await state.beforeApi?.(endpoint);
      const authorization = options.headers?.Authorization ?? `Bearer fixture-${state.user}`;
      state.apiCalls.push({ endpoint, options, authorization });
      const response = endpoint === '/api/auth/me'
        ? { user: { id: authorization.replace('Bearer fixture-', '') } }
        : { data: endpoint.endsWith('/remove') ? { removed: true } : { updatedAt: registered.updatedAt, tokenPreview: 'fixture' } };
      await state.afterApi?.(endpoint);
      if (state.failRpc) throw Error('Fixture API failure');
      return response;
    },
  };
  apiClient.apiClient = { post: (endpoint, payload) => apiClient.requestJson(endpoint, { method: 'POST', body: JSON.stringify(payload) }) };
  const supabase = {
    auth: {
      onAuthStateChange(callback) { authListeners.add(callback); return { data: { subscription: { unsubscribe() { authListeners.delete(callback); } } } }; },
      async getUser() {
        const user = state.user ? { id: state.user } : null;
        await state.afterUser?.();
        return { data: { user }, error: null };
      },
      async getSession() {
        return { data: { session: state.user ? { user: { id: state.user }, access_token: `fixture-${state.user}` } : null }, error: null };
      },
    },
    rpc(name, payload) {
      const headers = {};
      return {
        setHeader(name, value) { headers[name] = value; return this; },
        then(resolve, reject) {
          return (async () => {
            await state.beforeRpc?.();
            state.calls.push({ name, payload, authorization: headers.Authorization ?? `fixture-${state.user}` });
            await state.afterRpc?.();
            return { data: name === 'disable_push_device' ? true : { updated_at: registered.updatedAt, token_preview: 'fixture' }, error: state.failRpc ? new Error('Fixture RPC failure') : null };
          })().then(resolve, reject);
        },
      };
    },
  };
  const authListeners = new Set();
  let currentUser = state.user;
  Object.defineProperty(state, 'user', { get: () => currentUser, set(value) {
    currentUser = value;
    for (const callback of authListeners) callback(value ? 'SIGNED_IN' : 'SIGNED_OUT', value ? { user: { id: value } } : null);
  } });
  const client = { isSupabaseAuthEnabled: () => env.EXPO_PUBLIC_AUTH_PROVIDER === 'supabase', supabase };
  const accountPath = 'rork-2026-main/expo/lib/notifications/pushAccount.ts';
  const account = fs.existsSync(path.resolve(__dirname, '..', accountPath))
    ? loadSource(accountPath, { imports: { '@/lib/supabase/client': client } }) : {};
  const api = loadSource('rork-2026-main/expo/lib/api/push.ts', { imports: {
    '@/lib/supabase/client': client, '@/lib/notifications/pushAccount': account,
    '@/lib/api/client': apiClient,
  } });
  const recipient = loadSource('rork-2026-main/expo/lib/notifications/pushRecipient.ts', { imports: {
    '@/lib/api/push': api, '@/lib/supabase/client': client,
    '@/lib/supabase/accountScope': loadSource('rork-2026-main/expo/lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } }),
  } });
  const presentation = loadSource('rork-2026-main/expo/lib/notifications/pushPresentation.ts', {
    imports: { '@/lib/notifications/pushRecipient': recipient }, globals: { setTimeout, clearTimeout },
  });
  const notifications = {
    IosAuthorizationStatus: { PROVISIONAL: 3 }, AndroidImportance: { MAX: 5 },
    setNotificationHandler(handler) { state.handler = handler; }, setNotificationChannelAsync: async () => undefined,
    async getPermissionsAsync() { await state.permission?.(); return { granted: state.granted }; },
    async requestPermissionsAsync() { state.prompts += 1; return { granted: state.granted }; },
    async getExpoPushTokenAsync() { await state.token?.(); return { data: registered.token }; },
    async scheduleNotificationAsync(value) { state.schedules.push(value); return 'fixture-notification'; },
  };
  const crypto = { randomUUID: () => installation(++state.ids), CryptoDigestAlgorithm: { SHA256: 'SHA256' },
    async digestStringAsync(_algorithm, value) { await state.beforeDigest?.(); return createHash('sha256').update(value).digest('hex'); } };
  const scopePath = 'rork-2026-main/expo/lib/notifications/pushStorageScope.ts';
  const scope = fs.existsSync(path.resolve(__dirname, '..', scopePath)) ? loadSource(scopePath, { globals: { process: { env }, URL }, imports: {
    'expo-constants': { default: constants }, 'expo-crypto': crypto,
    '@/lib/api/client': apiClient,
    '@/lib/api/authStorageScope': loadSource('rork-2026-main/expo/lib/api/authStorageScope.ts', { globals: { URL } }),
  } }) : {};
  const imports = {
    '@/lib/api/push': api, '@/lib/supabase/client': client, '@/lib/notifications/pushAccount': account,
    '@/lib/notifications/pushStorageScope': scope,
    '@/lib/notifications/pushPresentation': presentation,
    'react-native': { Platform: { OS: options.platform ?? 'ios' } },
    'expo-constants': { default: constants },
    'expo-crypto': crypto,
    'expo-secure-store': {
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
      async isAvailableAsync() { await state.beforeSecure('available'); return state.available; },
      async getItemAsync(key, options) {
        state.secureOps.push({ type: 'read', key, options }); await state.beforeSecure('read', key);
        const value = state.secure.get(key) ?? null; await state.afterSecure('read', key, value); return value;
      },
      async setItemAsync(key, value, options) {
        state.secureOps.push({ type: 'write', key, options }); await state.beforeSecure('write', key, value);
        if (state.failSecure) throw new Error('Fixture secure storage failure');
        state.secure.set(key, value); await state.afterSecure('write', key, value);
      },
      async deleteItemAsync(key, options) {
        state.secureOps.push({ type: 'remove', key, options }); await state.beforeSecure('remove', key);
        state.secure.delete(key); await state.afterSecure('remove', key);
      },
    },
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { state.storageOps.push({ type: 'read', key }); await state.beforeStorage('read', key); if (state.failRead) throw new Error('Fixture storage read failure'); const value = state.storage.get(key) ?? null; await state.afterStorage('read', key, value); return value; },
      async setItem(key, value) { state.storageOps.push({ type: 'write', key }); await state.beforeStorage('write', key, value); if (state.failWrite) throw new Error('Fixture storage failure'); state.storage.set(key, value); await state.afterStorage('write', key, value); },
      async removeItem(key) { state.storageOps.push({ type: 'remove', key }); await state.beforeStorage('remove', key); state.storage.delete(key); await state.afterStorage('remove', key); },
    } },
    'expo-notifications': notifications,
  };
  imports['@/lib/notifications/pushRegistrationStorage'] = loadSource('rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts', { imports });
  const native = loadSource('rork-2026-main/expo/lib/notifications/pushNotifications.ts', { imports });
  const web = loadSource('rork-2026-main/expo/lib/notifications/pushNotifications.web.ts', { imports });
  presentation.configurePushPresentation(notifications);
  return { state, api, native, web, env, constants, scope };
}

function screenFixture(detail, options = {}) {
  const relative = detail ? 'rork-2026-main/expo/app/settings-detail.tsx' : 'rork-2026-main/expo/app/(tabs)/profile/settings.tsx';
  const filename = path.resolve(__dirname, '..', relative);
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const state = { current: true, events: [], writes: [], registration: null, pending: new Set(), prefs: { Push: Boolean(options.enabled) }, toggles: { 'Push Notifications': Boolean(options.enabled) } };
  const account = { userId: OWNER, mode: 'live', isCurrent: () => state.current };
  const setter = (name) => (update) => { state[name] = typeof update === 'function' ? update(state[name]) : update; state.events.push(name); };
  const globals = {
    settingsAccount: account, liveCurrentUserId: OWNER, isLiveMode: true,
    pendingToggleLabels: new Set(), pendingPreferenceKeys: new Set(), notificationPrefs: state.prefs,
    NOTIFICATION_PREF_KEYS: { 'Push Notifications': 'Push' }, pushRegistration: registered,
    toSafeTestId: (value) => value.toLowerCase(), getEffectiveToggleValue: () => Boolean(options.enabled),
    getPushTokenPreview: () => 'fixture',
    setPushRegistration: setter('registration'), setNotificationPrefs: setter('prefs'), setToggles: setter('toggles'),
    setPendingToggleLabels: setter('pending'), setPreferencePending: (...args) => state.events.push(args),
    setSettingsNotice: setter('notice'), setSaveNotice: setter('notice'),
    registerForPushNotifications: async () => { if (options.switchAccount) { state.current = false; state.events = []; } return registered; },
    unregisterForPushNotifications: async () => { if (options.failDisable) throw new Error('Fixture disable failure'); },
    clearStoredPushRegistration: async () => { state.events.push('clear'); },
    preferencesMutation: { mutate: (...args) => state.writes.push(args) }, savePreference: (...args) => state.writes.push(args),
    useMutation: (value) => value,
    updateLiveUserPreferences: async (...args) => { state.writes.push(args); return { profileVisibility: 'everyone' }; },
    queryClient: { setQueryData: (...args) => state.events.push(args) },
    preferencesQueryKey: ['preferences', OWNER], queryKeys: { profiles: { currentUser: ['current-user'] } },
    updateCurrentUserVisibility: (...args) => state.events.push(args),
  };
  let handlerSource;
  if (detail) {
    const declarations = [];
    function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleNotificationToggle') declarations.push(node); ts.forEachChild(node, visit); }
    visit(source); assert.equal(declarations.length, 1);
    handlerSource = `${declarations[0].getText(source)}\nexports.handler=handleNotificationToggle;`;
  } else {
    const found = variableInitializer(relative, 'handleToggle');
    handlerSource = `exports.handler=${found.node.getText(found.source)};`;
  }
  const mutation = variableInitializer(relative, 'preferencesMutation');
  const result = evaluate(`${handlerSource}\nexports.mutation=${mutation.node.getText(mutation.source)};`, filename, { globals });
  return { ...result, state, account };
}

function accountHookFixture() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const changed = (previous, deps) => !previous || deps.some((value, index) => !Object.is(value, previous.deps[index]));
  const hooks = {
    useMemo(factory, deps) {
      const index = cursor++;
      if (changed(slots[index], deps)) slots[index] = { deps, value: factory() };
      return slots[index].value;
    },
    useRef(value) { const index = cursor++; slots[index] ??= { current: value }; return slots[index]; },
    useEffect(effect, deps) {
      const index = cursor++;
      if (changed(slots[index], deps)) {
        const previous = slots[index];
        effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
      }
    },
  };
  const module = loadSource('rork-2026-main/expo/lib/settings/useSettingsAccount.ts', { imports: { react: hooks } });
  return {
    render(userId, mode = 'live') { cursor = 0; effects = []; const account = module.useSettingsAccount(userId, mode); effects.forEach((effect) => effect()); return account; },
    unmount() { slots.forEach((slot) => slot.cleanup?.()); },
  };
}

function networkPolicyFixture(file, content) {
  return require('./network-integrity-check.cjs').inspectSource(file, content).length ? 1 : 0;
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  await test('Registration rejects the wrong initiating account before RPC', async () => {
    const f = fixture(); f.state.user = OTHER;
    await assert.rejects(() => f.api.registerLivePushDevice({ token: registered.token }, OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Device removal rejects the wrong initiating account before RPC', async () => {
    const f = fixture(); f.state.user = OTHER;
    await assert.rejects(() => f.api.removeLivePushDevice(registered.token, 'installation', OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Signed-out registration cannot call RPC', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api.registerLivePushDevice({ token: registered.token }, OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Account change during verification rejects device registration', async () => {
    const f = fixture(); f.state.afterUser = () => { f.state.user = OTHER; };
    await assert.rejects(() => f.api.registerLivePushDevice({ token: registered.token }, OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Registration pins the initiating credential if transport starts after a switch', async () => {
    const f = fixture(); f.state.beforeRpc = () => { f.state.user = OTHER; };
    await f.api.registerLivePushDevice({ token: registered.token }, OWNER).catch(() => undefined);
    assert.equal(f.state.calls.length, 1);
    assert.equal(f.state.calls[0].authorization, `Bearer fixture-${OWNER}`);
  });
  await test('Removal pins the initiating credential if transport starts after a switch', async () => {
    const f = fixture(); f.state.beforeRpc = () => { f.state.user = OTHER; };
    await f.api.removeLivePushDevice(registered.token, 'installation', OWNER).catch(() => undefined);
    assert.equal(f.state.calls.length, 1);
    assert.equal(f.state.calls[0].authorization, `Bearer fixture-${OWNER}`);
  });
  await test('Registration discards completion after an account switch', async () => {
    const f = fixture(); f.state.afterRpc = () => { f.state.user = OTHER; };
    await assert.rejects(() => f.api.registerLivePushDevice({ token: registered.token }, OWNER));
  });
  await test('Permission delay cannot register the previous account on the new session', async () => {
    const f = fixture(); f.state.permission = () => { f.state.user = OTHER; };
    const result = await f.native.registerForPushNotifications(OWNER);
    assert.notEqual(result.status, 'registered');
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.storage.size, 0);
  });
  await test('Token delay cannot register the previous account on the new session', async () => {
    const f = fixture(); f.state.token = () => { f.state.user = OTHER; };
    const result = await f.native.registerForPushNotifications(OWNER);
    assert.notEqual(result.status, 'registered');
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.storage.size, 0);
  });
  await test('Permission denial from a stale account cannot disable the new account device', async () => {
    const f = fixture(); f.state.granted = false; f.state.permission = () => { f.state.user = OTHER; };
    await f.native.registerForPushNotifications(OWNER);
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.storage.size, 0);
  });
  await test('Concurrent registration creates exactly one durable installation ID', async () => {
    const f = fixture();
    const results = await Promise.all([f.native.registerForPushNotifications(OWNER), f.native.registerForPushNotifications(OWNER)]);
    assert.ok(results.every((result) => result.status === 'registered'));
    assert.equal(f.state.ids, 1);
    assert.equal(new Set(f.state.calls.map((call) => call.payload.push_installation_id)).size, 1);
  });
  await test('Clearing registration cancels a permission request without waiting for the dialog', async () => {
    const f = fixture(); const gate = deferred(); f.state.permission = () => gate.promise;
    const pending = f.native.registerForPushNotifications(OWNER); await flush();
    await f.native.clearStoredPushRegistration(OWNER);
    gate.resolve(); await pending;
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.storage.has(key(OWNER)), false);
  });
  await test('Clear during RPC prevents stale registered state from returning to storage', async () => {
    const f = fixture(); const gate = deferred(); const started = deferred();
    f.state.afterRpc = () => { started.resolve(); return gate.promise; };
    const pending = f.native.registerForPushNotifications(OWNER); await started.promise;
    assert.equal(f.state.calls.length, 1);
    await f.native.clearStoredPushRegistration(OWNER);
    gate.resolve(); await pending;
    assert.equal(f.state.storage.has(key(OWNER)), false);
  });
  await test('Installation persistence failure is retryable', async () => {
    const f = fixture(); f.state.failSecure = true;
    assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
    f.state.failSecure = false;
    assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'registered');
  });
  await test('Local registration mode does not call the live backend', async () => {
    const f = fixture();
    assert.equal((await f.native.registerForPushNotifications(OWNER, { registerDevice: false })).status, 'registered');
    assert.equal(f.state.calls.length, 0);
  });
  await test('Local push test rejects stale-account registration before scheduling', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify(registered)); f.state.user = OTHER;
    await f.native.sendLocalPushTest(OWNER).catch(() => undefined);
    assert.equal(f.state.schedules.length, 0);
  });
  await test('Local push tests include recipient identity for foreground filtering', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify(registered));
    await f.native.sendLocalPushTest(OWNER);
    assert.equal(f.state.schedules.length, 1);
    assert.equal(f.state.schedules[0].content.data.recipientId, OWNER);
  });
  await test('A corrupted registered state without a token is not treated as enabled', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify({ ...registered, token: '' }));
    assert.equal((await f.native.fetchStoredPushRegistration(OWNER)).status, 'unresolved');
    await f.native.sendLocalPushTest(OWNER);
    assert.equal(f.state.schedules.length, 0);
  });
  await test('Unregister uses installation identity even when the saved token is missing', async () => {
    const f = fixture();
    await f.native.unregisterForPushNotifications(OWNER);
    assert.equal(f.state.calls[0].name, 'disable_push_device');
    assert.equal(f.state.calls[0].payload.push_installation_id, installation(1));
  });
  await test('Unregister waits behind an in-flight registration and disables it last', async () => {
    const f = fixture(); const gate = deferred(); const started = deferred();
    f.state.afterRpc = () => { started.resolve(); return gate.promise; };
    const pending = f.native.registerForPushNotifications(OWNER); await started.promise;
    const disabling = f.native.unregisterForPushNotifications(OWNER); await flush();
    assert.equal(f.state.calls.length, 1);
    gate.resolve(); await pending; await disabling;
    assert.deepEqual(f.state.calls.map((call) => call.name), ['register_push_device', 'disable_push_device']);
    assert.equal(JSON.parse(f.state.storage.get(key(OWNER))).status, 'denied');
  });
  await test('Failed unregister preserves stored registration for retry', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify(registered)); f.state.failRpc = true;
    await assert.rejects(() => f.native.unregisterForPushNotifications(OWNER));
    assert.equal(JSON.parse(f.state.storage.get(key(OWNER))).status, 'registered');
    f.state.failRpc = false;
    await f.native.unregisterForPushNotifications(OWNER);
    assert.equal(JSON.parse(f.state.storage.get(key(OWNER))).status, 'denied');
  });
  await test('Unregister for an old account cannot affect the new session', async () => {
    const f = fixture(); f.state.user = OTHER;
    await assert.rejects(() => f.native.unregisterForPushNotifications(OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  for (const [name, user, recipient, expected] of [
    ['own recipient', OWNER, OWNER, true], ['other recipient', OWNER, OTHER, false],
    ['signed out', null, OWNER, false], ['missing recipient', OWNER, undefined, false],
  ]) {
    await test(`Foreground presentation respects ${name}`, async () => {
      const f = fixture(); f.state.user = user;
      const result = await f.state.handler.handleNotification({ request: { content: { data: { recipientId: recipient } } } });
      assert.ok(Object.values(result).every((value) => value === expected));
    });
  }
  for (const detail of [false, true]) {
    const name = detail ? 'Detail settings' : 'Profile settings';
    const invoke = (f, enabled = false) => detail ? f.handler('Push', enabled) : f.handler('Push Notifications');
    await test(`${name}: a late permission completion does not touch the new screen account`, async () => {
      const f = screenFixture(detail, { switchAccount: true }); await invoke(f);
      assert.equal(f.state.events.length, 0); assert.equal(f.state.writes.length, 0);
    });
    await test(`${name}: successful registration saves the initiating account preference`, async () => {
      const f = screenFixture(detail); await invoke(f);
      assert.equal(f.state.writes.length, 1);
      assert.equal(f.state.registration.status, 'registered');
    });
    await test(`${name}: failed disable restores the toggle and does not claim success`, async () => {
      const f = screenFixture(detail, { enabled: true, failDisable: true }); await invoke(f, true);
      assert.equal(f.state.writes.length, 0);
      assert.equal(detail ? f.state.prefs.Push : f.state.toggles['Push Notifications'], true);
      assert.equal(f.state.events.includes('clear'), false);
    });
    await test(`${name}: late preference callbacks cannot update another account cache or notice`, async () => {
      const f = screenFixture(detail); f.state.current = false;
      const request = { account: f.account, updates: {}, label: 'Push Notifications', preferenceKey: 'notification-push', onRollback: () => { throw new Error('Stale rollback'); } };
      f.mutation.onSuccess({ profileVisibility: 'everyone' }, request);
      f.mutation.onError(new Error('Fixture'), request);
      f.mutation.onSettled(null, null, request);
      await assert.rejects(() => Promise.resolve().then(() => f.mutation.mutationFn(request)));
      assert.equal(f.state.events.length, 0); assert.equal(f.state.writes.length, 0);
    });
    await test(`${name}: every completed preference request releases its pending key`, async () => {
      const f = screenFixture(detail); f.state.pending = new Set(['Push Notifications', 'Email Notifications']);
      f.mutation.onSettled(null, null, { account: f.account, updates: { notifications: { Push: true } }, label: 'Push Notifications', preferenceKey: 'notification-push' });
      f.mutation.onSettled(null, null, { account: f.account, updates: { notifications: { Email: true } }, label: 'Email Notifications', preferenceKey: 'notification-email' });
      assert.equal(detail ? f.state.events.length : f.state.pending.size, detail ? 2 : 0);
    });
  }
  await test('Settings account scope stays stable during same-account re-renders', async () => {
    const f = accountHookFixture(); const account = f.render(OWNER);
    assert.equal(f.render(OWNER), account); assert.equal(account.isCurrent(), true);
  });
  await test('Settings account scope rejects old callbacks even after switching back', async () => {
    const f = accountHookFixture(); const first = f.render(OWNER); const second = f.render(OTHER); const third = f.render(OWNER);
    assert.equal(first.isCurrent(), false); assert.equal(second.isCurrent(), false); assert.equal(third.isCurrent(), true);
  });
  await test('Settings account scope invalidates on unmount and data-source changes', async () => {
    const f = accountHookFixture(); const first = f.render(OWNER); const second = f.render(OWNER, 'local');
    assert.equal(first.isCurrent(), false); f.unmount(); assert.equal(second.isCurrent(), false);
  });
  await test('Network policy permits account-pinned headers only in the push API client', async () => {
    assert.equal(networkPolicyFixture('rork-2026-main/expo/lib/api/push.ts', 'query.setHeader("Authorization", `Bearer ${accessToken}`);'), 0);
  });
  await test('Network policy still blocks direct fetch inside the push API client', async () => {
    assert.equal(networkPolicyFixture('rork-2026-main/expo/lib/api/push.ts', 'fetch(url);'), 1);
  });
  await test('Network policy still blocks credentials in ordinary screens', async () => {
    assert.equal(networkPolicyFixture('rork-2026-main/expo/app/example.tsx', 'const header = { Authorization: token };'), 1);
  });
  await test('Network policy still permits the existing central API transport', async () => {
    assert.equal(networkPolicyFixture('rork-2026-main/expo/lib/api/client.ts', 'fetch(url, { headers: { Authorization: token } });'), 0);
  });
  await test('Failed device disable survives logout storage clearing without credentials', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify(registered)); f.state.failRpc = true;
    await assert.rejects(() => f.native.unregisterForPushNotifications(OWNER));
    await f.native.clearStoredPushRegistration(OWNER);
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
    assert.equal(f.state.storage.has(key(OWNER)), false);
    assert.equal(JSON.stringify([...f.state.storage]).includes('fixture-'), false);
    assert.equal(JSON.stringify([...f.state.storage]).includes(registered.token), false);
  });
  await test('Pending removal is retried after restarting the client with the same account', async () => {
    const first = fixture(); first.state.failRpc = true;
    await assert.rejects(() => first.native.unregisterForPushNotifications(OWNER));
    const second = fixture({ storage: first.state.storage, secure: first.state.secure });
    assert.equal(await second.native.retryPendingPushRemoval(OWNER), true);
    assert.equal(second.state.calls.length, 1);
    assert.equal(second.state.calls[0].payload.push_installation_id, installation(1));
    assert.equal(second.state.calls[0].authorization, `Bearer fixture-${OWNER}`);
    assert.equal(second.state.storage.has(removalKey(OWNER)), false);
    assert.equal((await second.native.fetchStoredPushRegistration(OWNER)).status, 'denied');
  });
  await test('A different account cannot replay another account removal', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), installation(1)); f.state.user = OTHER;
    await assert.rejects(() => f.native.retryPendingPushRemoval(OWNER));
    assert.equal(await f.native.retryPendingPushRemoval(OTHER), false);
    assert.equal(f.state.calls.length, 0);
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
  });
  await test('Repeated network failure retains the durable pending removal', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), installation(1)); f.state.failRpc = true;
    await assert.rejects(() => f.native.retryPendingPushRemoval(OWNER));
    await assert.rejects(() => f.native.retryPendingPushRemoval(OWNER));
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
    f.state.failRpc = false;
    assert.equal(await f.native.retryPendingPushRemoval(OWNER), true);
  });
  await test('Explicit successful re-enable supersedes an old pending disable', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), installation(1));
    assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'registered');
    assert.equal(f.state.storage.has(removalKey(OWNER)), false);
    assert.equal(await f.native.retryPendingPushRemoval(OWNER), false);
    assert.equal(f.state.calls.length, 1);
  });
  await test('Failed re-enable does not discard pending disable', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), installation(1)); f.state.failRpc = true;
    assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
  });
  await test('Stale removal completion keeps retry evidence without updating the new account', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), installation(1)); f.state.afterRpc = () => { f.state.user = OTHER; };
    await assert.rejects(() => f.native.retryPendingPushRemoval(OWNER));
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
    assert.equal(f.state.storage.has(key(OTHER)), false);
  });
  await test('Malformed pending installation is rejected without a remote request', async () => {
    const f = fixture(); f.state.storage.set(removalKey(OWNER), '{"token":"not-an-installation"}');
    await assert.rejects(() => f.native.retryPendingPushRemoval(OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Automatic permission refresh does not prompt and journals failed revocation', async () => {
    const f = fixture(); f.state.granted = false; f.state.failRpc = true;
    assert.equal((await f.native.registerForPushNotifications(OWNER, { requestPermission: false })).status, 'error');
    assert.equal(f.state.prompts, 0);
    assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
  });
  await test('Interactive registration can still request notification permission', async () => {
    const f = fixture(); f.state.granted = false;
    assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'denied');
    assert.equal(f.state.prompts, 1);
  });
  await test('A journal storage failure rejects disable before its remote operation', async () => {
    const f = fixture(); f.state.storage.set(key(OWNER), JSON.stringify(registered)); f.state.failWrite = true;
    await assert.rejects(() => f.native.unregisterForPushNotifications(OWNER));
    assert.equal(f.state.calls.length, 0);
    assert.equal((await f.native.fetchStoredPushRegistration(OWNER)).status, 'registered');
  });
  await test('No pending removal is a no-op', async () => {
    const f = fixture(); assert.equal(await f.native.retryPendingPushRemoval(OWNER), false); assert.equal(f.state.calls.length, 0);
  });
  console.log(JSON.stringify({ status: results.every((result) => result.status === 'PASS') ? 'PASS' : 'FINDING', results }, null, 2));
  if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
}
module.exports = { fixture, OWNER, OTHER, key, removalKey, installation, registered, deferred, flush };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
