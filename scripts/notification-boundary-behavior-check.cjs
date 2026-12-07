const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const id = (n) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
const OWNER = id(1);
const OTHER = id(2);
const ACTOR = id(3);
const NOTIFICATION = id(4);
const POST = id(5);
const CONVERSATION = id(6);
const { pushNavigationAccount } = loadSource('rork-2026-main/expo/lib/notifications/pushNavigationReady.ts');
const readyNavigation = { userId: OWNER, verifiedAuthUserId: OWNER, dataSourceMode: 'live', hasLoadedStoredAccess: true, hasLiveAuthSession: true,
  hasSessionRestoreError: false, requiresLegalConsent: false, pathname: '/', navigationKey: 'fixture-root' };

const userIds = loadSource('rork-2026-main/expo/lib/api/userIds.ts');
const safety = loadSource('rork-2026-main/expo/lib/safety/profileVisibility.ts', { imports: {
  '@/lib/api/userIds': userIds,
  '@/lib/profiles/publicProfileVisibility': { isPublicProfile() { throw new Error('Unexpected local-profile branch'); } },
} });
const visibility = loadSource('rork-2026-main/expo/lib/notifications/visibility.ts', { imports: {
  '@/lib/api/userIds': userIds,
  '@/lib/safety/profileVisibility': safety,
  '@/lib/events/publicEventVisibility': { isPublicEventStatus() { throw new Error('Unexpected local-event branch'); } },
} });

function notificationRow(overrides = {}) {
  return { id: NOTIFICATION, user_id: OWNER, type: 'comment', title: 'Fixture comment', body: 'Fixture actor commented on a post',
    data: { actorId: ACTOR, entityType: 'post', entityId: POST }, read_at: null, deleted_at: null,
    created_at: '2026-08-30T12:00:00Z', ...overrides };
}

function clientFixture(rows, currentUser = OWNER) {
  const state = { currentUser, reads: 0, writes: 0, filters: [], afterQuery: null, afterGetUser: null };
  const authListeners = new Set();
  Object.defineProperty(state, 'currentUser', { get: () => currentUser, set(value) {
    currentUser = value;
    for (const callback of authListeners) callback(value ? 'SIGNED_IN' : 'SIGNED_OUT', value ? { user: { id: value } } : null);
  } });
  const supabase = {
    auth: {
      onAuthStateChange(callback) { authListeners.add(callback); return { data: { subscription: { unsubscribe() { authListeners.delete(callback); } } } }; },
      getUser: async () => {
        const user = state.currentUser ? { id: state.currentUser } : null;
        await state.afterGetUser?.();
        return { data: { user }, error: null };
      },
      getSession: async () => ({ data: { session: state.currentUser ? { user: { id: state.currentUser }, access_token: 'fixture-token' } : null }, error: null }),
    },
    from(table) {
      assert.equal(table, 'notifications');
      const filters = [];
      let update = null;
      let limit = Infinity;
      const query = {
        select() { state.reads += 1; return this; },
        update(values) { update = values; return this; },
        eq(key, value) { filters.push([key, value]); state.filters.push([key, value]); return this; },
        is(key, value) { filters.push([key, value]); return this; },
        order() { return this; },
        limit(value) { limit = value; return this; },
        then(resolve, reject) {
          const selected = rows.filter((row) => filters.every(([key, value]) => row[key] === value)).slice(0, limit);
          if (update) for (const row of selected) { Object.assign(row, update); state.writes += 1; }
          return Promise.resolve(state.afterQuery?.()).then(() => ({ data: update ? null : selected, error: null })).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const api = loadSource('rork-2026-main/expo/lib/api/notifications.ts', { imports: {
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase },
    '@/lib/api/client': { apiClient: {}, withApiQuery() { throw new Error('Unexpected legacy API'); } },
    '@/lib/api/push': {},
  } });
  const recipient = loadSource('rork-2026-main/expo/lib/notifications/pushRecipient.ts', { imports: {
    '@/lib/api/push': {}, '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    '@/lib/supabase/accountScope': loadSource('rork-2026-main/expo/lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': { supabase } } }),
  } });
  return { api, state, supabase, recipient, authListeners };
}

function visible(notification, blockedProfileIds = [], hiddenProfileIds = []) {
  return visibility.isNotificationVisible({ notification, currentUserId: OWNER, liveCurrentUserId: OWNER,
    profiles: [], posts: [], questions: [], events: [], isLiveMode: true, blockedProfileIds, hiddenProfileIds });
}

function loadPushContent() {
  const filename = path.resolve(__dirname, '../supabase/functions/send-push-notification/index.ts');
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['safeText', 'publicNotificationContent'];
  const nodes = names.map((name) => {
    const matches = source.statements.filter((node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.equal(matches.length, 1, `Expected actual ${name} declaration`);
    return matches[0].getText(source);
  });
  return evaluate(`${nodes.join('\n')}\nexports.publicNotificationContent = publicNotificationContent;`, filename).publicNotificationContent;
}

function navigationFixture() {
  const actions = [];
  const methods = [];
  const navigation = loadSource('rork-2026-main/expo/lib/notifications/navigation.ts', { imports: {
    'expo-router': { router: {
      push: (route) => { methods.push('push'); actions.push(route); },
      navigate: (route) => { methods.push('navigate'); actions.push(route); },
    } },
    '@/lib/routing/chat': { openChat: (params) => actions.push({ chat: params }) },
  } });
  return { actions, navigation, methods };
}

async function flush() {
  for (let index = 0; index < 150; index += 1) await Promise.resolve();
}

async function runtimeFixture(row, currentUser, options = {}) {
  const client = clientFixture([row], currentUser);
  const route = navigationFixture();
  const content = loadPushContent()(row);
  const response = { actionIdentifier: 'default', notification: { request: { identifier: NOTIFICATION, content } } };
  if (options.noNotificationId) delete content.data.notificationId;
  const state = { removed: 0, cleared: 0, listener: null, appListener: null, appRemoved: 0,
    initialError: options.initialError, lastResponse: options.noInitial ? null : response, retries: 0, registrations: [], restoreError: options.restoreError };
  const runtime = loadSource('rork-2026-main/expo/lib/notifications/pushRuntime.ts', { imports: {
    '@/lib/api/notifications': client.api,
    '@/lib/notifications/navigation': route.navigation,
    '@/lib/notifications/pushRecipient': client.recipient,
    '@/lib/supabase/client': { supabase: client.supabase, isSupabaseAuthEnabled: () => true },
    '@/lib/notifications/pushPresentation': loadSource('rork-2026-main/expo/lib/notifications/pushPresentation.ts', { imports: {
      '@/lib/notifications/pushRecipient': client.recipient,
    }, globals: { setTimeout, clearTimeout } }),
    '@/lib/notifications/pushNotifications': {
      fetchStoredPushRegistration: async () => options.storedRegistration ?? null,
      retryPendingPushRemoval: async () => { state.retries += 1; if (state.restoreError) throw new Error('Fixture offline removal'); },
      registerForPushNotifications: async (...args) => { state.registrations.push(args); },
    },
    'react-native': { AppState: { addEventListener(event, callback) {
      assert.equal(event, 'change'); state.appListener = callback; return { remove() { state.appRemoved += 1; } };
    } } },
    'expo-notifications': {
      setNotificationHandler() {},
      addNotificationResponseReceivedListener(callback) { state.listener = callback; return { remove() { state.removed += 1; } }; },
      getLastNotificationResponseAsync: async () => {
        if (state.initialError) throw new Error('Fixture native read failure');
        if (options.duplicate) state.listener(response);
        return state.lastResponse;
      },
      clearLastNotificationResponseAsync: async () => {
        if (options.clearError) throw new Error('Fixture native clear failure');
        state.cleared += 1;
        state.lastResponse = null;
      },
    },
  } });
  const start = () => runtime.startPushNotificationRuntime(options.expectedUserId ?? OWNER);
  const stop = await start();
  await flush();
  return { ...route, client, state, stop, response, start };
}

function runtimeBridgeFixture() {
  const filename = path.resolve(__dirname, '../rork-2026-main/expo/app/_layout.tsx');
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PushNotificationRuntime');
  assert.ok(node, 'Actual layout runtime bridge is required');
  const state = { access: { ...readyNavigation, authUserId: OWNER }, pathname: '/auth', navigationKey: 'fixture-root', starts: [], stops: [], delayed: null };
  let previousDeps; let cleanup;
  const module = evaluate(`${node.getText(source)}\nexports.render = PushNotificationRuntime;`, filename, { globals: {
    useAppAccess: () => state.access, usePathname: () => state.pathname,
    useRootNavigationState: () => ({ key: state.navigationKey }), pushNavigationAccount,
    useEffect(effect, deps) {
      if (!previousDeps || deps.some((value, index) => value !== previousDeps[index])) {
        cleanup?.(); previousDeps = deps; cleanup = effect();
      }
    },
    startPushNotificationRuntime: async (userId) => { state.starts.push(userId); await state.delayed?.(); return () => { state.stops.push(userId); }; },
  } });
  return { state, render: module.render, stop: () => cleanup?.() };
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) {
      results.push({ name, status: 'FINDING', message: error.message });
    }
  }
  await test('Stale caller identity is rejected before querying another account', async () => {
    const item = clientFixture([notificationRow(), notificationRow({ id: id(7), user_id: OTHER })]);
    await assert.rejects(() => item.api.fetchLiveNotifications(OTHER), /signed in/);
    assert.equal(item.state.reads, 0);
  });
  await test('Stale mark-all action cannot modify the newly signed-in account', async () => {
    const item = clientFixture([notificationRow({ user_id: OTHER })], OTHER);
    await assert.rejects(() => item.api.markLiveNotificationsRead(undefined, OWNER), /signed in/);
    assert.equal(item.state.writes, 0);
  });
  await test('Account changing during verified-user lookup fails before query', async () => {
    const item = clientFixture([notificationRow()]);
    item.state.afterGetUser = () => { item.state.currentUser = OTHER; };
    await assert.rejects(() => item.api.fetchLiveNotifications(OWNER), /signed in/);
    assert.equal(item.state.reads, 0);
  });
  await test('Account changing during notification query discards the response', async () => {
    const item = clientFixture([notificationRow()]);
    item.state.afterQuery = () => { item.state.currentUser = OTHER; };
    await assert.rejects(() => item.api.fetchLiveNotifications(OWNER), /signed in/);
  });
  await test('Account changing during ownership check cannot authorize navigation', async () => {
    const item = clientFixture([notificationRow()]);
    item.state.afterQuery = () => { item.state.currentUser = OTHER; };
    const canOpen = await item.api.canOpenLiveNotification(NOTIFICATION, OWNER).catch(() => false);
    assert.equal(canOpen, false);
  });
  await test('Mark read preserves existing timestamps and ignores deleted rows', async () => {
    const readRow = notificationRow({ read_at: '2026-08-31T00:00:00Z' });
    const deletedRow = notificationRow({ id: id(8), deleted_at: '2026-08-31T00:00:00Z' });
    const item = clientFixture([readRow, deletedRow]);
    await item.api.markLiveNotificationsRead(undefined, OWNER);
    assert.equal(item.state.writes, 0);
    assert.equal(readRow.read_at, '2026-08-31T00:00:00Z');
    assert.equal(deletedRow.read_at, null);
  });
  await test('Signed-out notification reads fail before querying data', async () => {
    const item = clientFixture([notificationRow()], null);
    await assert.rejects(() => item.api.fetchLiveNotifications(OWNER), /signed in/);
    assert.equal(item.state.reads, 0);
  });
  await test('Notification read updates cannot change another account row in the fixture', async () => {
    const row = notificationRow({ user_id: OTHER });
    const item = clientFixture([row]);
    await item.api.markLiveNotificationRead(NOTIFICATION, OWNER);
    assert.equal(item.state.writes, 0);
    assert.equal(row.read_at, null);
  });
  await test('Post notification preserves actor identity instead of recipient identity', async () => {
    const [notification] = await clientFixture([notificationRow()]).api.fetchLiveNotifications(OWNER);
    assert.equal(notification.userId, ACTOR, 'Actor ID was discarded during notification mapping');
  });
  await test('Event, review and contact notifications preserve the actor display name', async () => {
    for (const action of ['reviewed your service.', 'wants to message you.', 'accepted your message request.', 'contacted you about Narin Studio.', 'RSVP\u2019d to your event.']) {
      const [notification] = await clientFixture([notificationRow({ title: 'New activity', body: `Lana Barwari ${action}` })]).api.fetchLiveNotifications(OWNER);
      assert.equal(notification.userName, 'Lana Barwari', action);
    }
  });
  await test('Blocked post-comment actor is hidden after actual notification mapping', async () => {
    const [notification] = await clientFixture([notificationRow()]).api.fetchLiveNotifications(OWNER);
    assert.equal(visible(notification, [ACTOR]), false, 'Mapped notification is treated as self activity and bypasses blocked actor filter');
  });
  await test('Hidden post-comment actor is hidden after actual notification mapping', async () => {
    const [notification] = await clientFixture([notificationRow()]).api.fetchLiveNotifications(OWNER);
    assert.equal(visible(notification, [], [ACTOR]), false, 'Mapped notification bypasses hidden actor filter');
  });
  await test('Profile-type blocked notification is hidden by existing filter', async () => {
    const [notification] = await clientFixture([notificationRow({ type: 'follow', data: { actorId: ACTOR, entityType: 'profile', entityId: ACTOR } })]).api.fetchLiveNotifications(OWNER);
    assert.equal(visible(notification, [ACTOR]), false);
  });
  await test('Unblocked post notification remains visible', async () => {
    const [notification] = await clientFixture([notificationRow()]).api.fetchLiveNotifications(OWNER);
    assert.equal(visible(notification), true);
  });
  await test('Worker strips private message title/body and arbitrary payload fields', async () => {
    const content = loadPushContent()(notificationRow({ type: 'message', title: 'Private fixture title', body: 'Private fixture body', data: { actorId: ACTOR, conversationId: CONVERSATION, secretFixture: 'not-for-push' } }));
    assert.equal(content.title, 'New message');
    assert.equal(content.body, 'You have a new message in KurdLove.');
    assert.equal(content.data.secretFixture, undefined);
    assert.equal(JSON.stringify(content).includes('Private fixture'), false);
  });
  await test('Invalid navigation IDs cannot become external routes', async () => {
    const item = navigationFixture();
    item.navigation.openNotificationDestination({ type: 'comment', entityType: 'post', entityId: 'https://outside.invalid', actorId: '../../admin' });
    assert.deepEqual(item.actions, ['/notifications']);
    assert.deepEqual(item.methods, ['navigate'], 'Fallback must reuse the notification screen, not push another copy');
  });
  await test('Valid notification routes to its post', async () => {
    const item = navigationFixture();
    item.navigation.openNotificationDestination({ type: 'comment', entityType: 'post', entityId: POST });
    assert.equal(item.actions[0].pathname, '/post-detail');
    assert.equal(item.actions[0].params.postId, POST);
  });
  await test('Current-owner cold-start push marks read, navigates and cleans up listener', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER);
    try {
      assert.equal(item.client.state.writes, 1);
      assert.equal(item.actions.length, 1);
      assert.equal(item.state.cleared, 1);
    } finally { item.stop(); }
    assert.equal(item.state.removed, 1);
    assert.equal(item.client.authListeners.size, 0);
  });
  await test('Supabase push routes from its stored row instead of forged payload fields', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    item.response.notification.request.content.data.entityId = id(99);
    item.response.notification.request.content.data.type = 'message';
    item.state.listener(item.response); await flush(); item.stop();
    assert.equal(item.actions[0].params.postId, POST);
    assert.equal(item.client.authListeners.size, 0);
  });
  await test('A Supabase account switching away and back cannot revive an in-flight push', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    item.client.state.afterQuery = () => { item.client.state.currentUser = OTHER; item.client.state.currentUser = OWNER; };
    item.state.listener(item.response); await flush(); item.stop();
    assert.equal(item.actions.length, 0); assert.equal(item.client.state.writes, 0); assert.equal(item.client.authListeners.size, 0);
  });
  await test('Deleted Supabase notification does not open or change its read timestamp', async () => {
    const item = await runtimeFixture(notificationRow({ deleted_at: '2026-09-27T10:00:00Z' }), OWNER);
    item.stop(); assert.equal(item.actions.length, 0); assert.equal(item.client.state.writes, 0); assert.equal(item.state.cleared, 0);
  });
  await test('Legacy Supabase push without a recipient cannot open a destination', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    delete item.response.notification.request.content.data.recipientId;
    item.state.listener(item.response); await flush(); item.stop(); assert.equal(item.actions.length, 0); assert.equal(item.client.state.writes, 0);
  });
  await test('Malformed native responses cannot throw from the notification listener', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    for (const response of [null, {}, { notification: {} }, { actionIdentifier: 42, notification: { request: { identifier: NOTIFICATION } } }]) {
      assert.doesNotThrow(() => item.state.listener(response));
    }
    await flush(); item.stop(); assert.equal(item.actions.length, 0);
  });
  await test('Empty Supabase single-item read IDs cannot become mark-all updates', async () => {
    const item = clientFixture([notificationRow()]);
    for (const value of ['', ' ', null, 42]) await assert.rejects(() => item.api.markLiveNotificationsRead(value, OWNER));
    assert.equal(item.state.writes, 0);
  });
  await test('Previous-account cold-start push must not navigate for the new account', async () => {
    const item = await runtimeFixture(notificationRow(), OTHER);
    try {
      assert.equal(item.client.state.writes, 0);
      assert.equal(item.actions.length, 0, 'Old notification was opened even though it did not belong to the signed-in account');
    } finally { item.stop(); }
  });
  await test('Initial and listener delivery of the same response navigate only once', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { duplicate: true });
    try { assert.equal(item.actions.length, 1); } finally { item.stop(); }
  });
  await test('Stopping the runtime cancels in-flight notification navigation', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    let release;
    item.client.state.afterQuery = () => new Promise((resolve) => { release = resolve; });
    item.state.listener(item.response);
    await flush();
    assert.equal(typeof release, 'function');
    item.stop();
    item.client.state.afterQuery = null;
    release();
    await flush();
    assert.equal(item.actions.length, 0);
    assert.equal(item.client.state.writes, 0);
  });
  await test('Native initial-response failure still returns removable listener', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { initialError: true });
    item.stop();
    assert.equal(item.state.removed, 1);
  });
  await test('Native clear failure does not prevent listener cleanup', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { clearError: true });
    item.stop();
    assert.equal(item.state.removed, 1);
    assert.equal(item.actions.length, 1);
  });
  await test('Unverified live push cannot open an entity destination', async () => {
    const item = await runtimeFixture(notificationRow(), OWNER, { noNotificationId: true });
    try { assert.equal(item.actions.some((action) => action?.pathname === '/post-detail'), false); }
    finally { item.stop(); }
  });
  await test('Push navigation waits for verified access, consent and mounted navigation', async () => {
    for (const change of [{ userId: null }, { verifiedAuthUserId: null }, { verifiedAuthUserId: OTHER }, { dataSourceMode: 'local' }, { hasLoadedStoredAccess: false },
      { hasLiveAuthSession: false }, { hasSessionRestoreError: true }, { requiresLegalConsent: true }, { navigationKey: undefined }]) {
      assert.equal(pushNavigationAccount({ ...readyNavigation, ...change }), null, JSON.stringify(change));
    }
    assert.equal(pushNavigationAccount(readyNavigation), OWNER);
  });
  await test('Auth, recovery, consent, onboarding and admin routes do not consume pending pushes', async () => {
    for (const pathname of ['/auth', '/auth/', '/welcome', '/legal-consent', '/onboarding-profile', '/admin', '/admin/users']) {
      assert.equal(pushNavigationAccount({ ...readyNavigation, pathname }), null, pathname);
    }
    assert.equal(pushNavigationAccount({ ...readyNavigation, pathname: '/post-detail' }), OWNER);
  });
  await test('Actual layout bridge starts only after the post-login route transition', async () => {
    const f = runtimeBridgeFixture(); f.render(); await flush(); assert.equal(f.state.starts.length, 0);
    f.state.pathname = '/legal-consent'; f.render(); f.state.pathname = '/onboarding-profile'; f.render();
    assert.equal(f.state.starts.length, 0);
    f.state.pathname = '/'; f.render(); await flush(); assert.deepEqual(f.state.starts, [OWNER]);
    f.state.pathname = '/settings-detail'; f.render(); assert.equal(f.state.starts.length, 1);
    f.state.access.authUserId = OTHER; f.render(); await flush();
    assert.deepEqual(f.state.starts, [OWNER], 'New account must wait for its own verified access');
    f.state.access.verifiedAuthUserId = OTHER; f.render(); await flush();
    assert.deepEqual(f.state.stops, [OWNER]); assert.deepEqual(f.state.starts, [OWNER, OTHER]);
    f.state.access.hasLiveAuthSession = false; f.render(); await flush(); assert.deepEqual(f.state.stops, [OWNER, OTHER]);
    f.stop();
  });
  await test('A delayed native import is immediately stopped after bridge unmount', async () => {
    const f = runtimeBridgeFixture(); let release; f.state.pathname = '/';
    f.state.delayed = () => new Promise((resolve) => { release = resolve; });
    f.render(); f.stop(); release(); await flush(); assert.deepEqual(f.state.stops, [OWNER]);
  });
  await test('Signed-out retained response opens after the correct account signs in', async () => {
    const f = await runtimeFixture(notificationRow(), null);
    assert.equal(f.actions.length, 0); assert.equal(f.state.cleared, 0); f.stop();
    f.client.state.currentUser = OWNER; const stop = await f.start(); await flush();
    try { assert.equal(f.actions.length, 1); assert.equal(f.state.cleared, 1); assert.equal(f.client.state.writes, 1); }
    finally { stop(); }
  });
  await test('Signing into a different account retains the response without disclosing its destination', async () => {
    const f = await runtimeFixture(notificationRow(), OTHER, { expectedUserId: OTHER });
    try { assert.equal(f.actions.length, 0); assert.equal(f.state.cleared, 0); }
    finally { f.stop(); }
  });
  await test('A stale runtime cannot adopt a newly signed-in recipient', async () => {
    const f = await runtimeFixture(notificationRow({ user_id: OTHER }), OTHER, { expectedUserId: OWNER });
    try { assert.equal(f.actions.length, 0); assert.equal(f.client.state.writes, 0); assert.equal(f.state.retries, 0); }
    finally { f.stop(); }
  });
  await test('Foreground resume retries a failed initial response read', async () => {
    const f = await runtimeFixture(notificationRow(), OWNER, { initialError: true });
    try {
      assert.equal(f.actions.length, 0); f.state.initialError = false; f.state.appListener('active'); await flush();
      assert.equal(f.actions.length, 1); f.state.appListener('active'); await flush(); assert.equal(f.actions.length, 1);
    } finally { f.stop(); }
  });
  await test('Resume retries pending disable before automatic token registration', async () => {
    const f = await runtimeFixture(notificationRow(), OWNER, { noInitial: true, restoreError: true, storedRegistration: { status: 'registered' } });
    try {
      assert.equal(f.state.retries, 1); assert.equal(f.state.registrations.length, 0);
      f.state.restoreError = false; f.state.appListener('active'); await flush();
      assert.equal(f.state.retries, 2); assert.equal(f.state.registrations.length, 1);
      assert.equal(f.state.registrations[0][0], OWNER); assert.equal(f.state.registrations[0][1].requestPermission, false);
    } finally { f.stop(); }
  });
  await test('Background events do not trigger work and stopped runtimes ignore resume', async () => {
    const f = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    const retries = f.state.retries; f.state.appListener('background'); await flush(); assert.equal(f.state.retries, retries);
    f.stop(); f.state.appListener('active'); await flush();
    assert.equal(f.state.retries, retries); assert.equal(f.state.appRemoved, 1); assert.equal(f.state.removed, 1);
  });
  await test('A handled warm response is cleared and is not reopened after runtime remount', async () => {
    const f = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    f.state.lastResponse = f.response; f.state.listener(f.response); await flush();
    assert.equal(f.actions.length, 1); assert.equal(f.state.lastResponse, null); f.stop();
    const stop = await f.start(); await flush(); try { assert.equal(f.actions.length, 1); } finally { stop(); }
  });
  await test('Completing an older response does not clear a newer native response', async () => {
    const f = await runtimeFixture(notificationRow(), OWNER, { noInitial: true });
    let release; f.client.state.afterQuery = () => new Promise((resolve) => { release = resolve; });
    f.state.lastResponse = f.response; f.state.appListener('active'); await flush();
    const newer = { ...f.response, actionIdentifier: 'newer-action' };
    f.state.lastResponse = newer; f.client.state.afterQuery = null; release(); await flush();
    try { assert.equal(f.actions.length, 1); assert.equal(f.state.lastResponse, newer); }
    finally { f.stop(); }
  });
  await test('Adopting a different auth account invalidates the prior verified access identity', async () => {
    const relative = 'rork-2026-main/expo/contexts/AppAccessContext.tsx';
    const found = variableInitializer(relative, 'adoptAuthenticatedUser');
    const state = { verified: OWNER, cleared: 0, auth: OWNER };
    const ref = { current: OWNER };
    const { adopt } = evaluate(`exports.adopt = ${found.node.getText(found.source)};`, path.resolve(__dirname, '..', relative), { globals: {
      useCallback: (fn) => fn, activeAuthUserIdRef: ref,
      setVerifiedAuthUserId: (value) => { state.verified = value; },
      setAuthUserId: (value) => { state.auth = value; },
      queryClient: { clear: () => { state.cleared += 1; } },
    } });
    adopt(OWNER); assert.equal(state.verified, OWNER); assert.equal(state.cleared, 0);
    adopt(OTHER); assert.equal(state.verified, null); assert.equal(state.auth, OTHER); assert.equal(state.cleared, 1);
  });
  for (const [stale, recovery] of [[false, false], [true, false], [false, true]]) {
    await test(`Actual access restoration ${recovery ? 'does not adopt a password-recovery session' : stale ? 'discards a superseded verification' : 'verifies identity only after loading the account consent'}`, async () => {
      const relative = 'rork-2026-main/expo/contexts/AppAccessContext.tsx';
      const found = variableInitializer(relative, 'restoreStoredAccess');
      const state = { verified: null, consent: null, loaded: false, adopted: null, events: [] };
      const attempt = { current: 0 }; let release, userReads = 0;
      const pending = new Promise((resolve) => { release = resolve; });
      const { restore } = evaluate(`exports.restore = ${found.node.getText(found.source)};`, path.resolve(__dirname, '..', relative), { globals: {
        useCallback: (fn) => fn, restoreAttemptRef: attempt, mountedRef: { current: true },
        ...loadSource('rork-2026-main/expo/lib/auth/authMutations.ts'),
        captureSupabaseAccount: async id => ({ userId: id, accessToken: 'fixture', assertCurrent() {}, dispose() {} }),
        isSupabasePasswordRecoveryPage: recovery,
        isSupabaseAuthEnabled: () => true, fetchSupabaseAuthUser: () => { userReads += 1; return pending; },
        adoptAuthenticatedUser: (id) => { state.adopted = id; }, resetAccess: () => { state.verified = null; },
        setHasLoadedStoredAccess: (value) => { state.loaded = value; }, setHasSessionRestoreError() {},
        setRoleState() {}, setDataSourceModeState() {}, setHasLiveAuthSession() {},
        appRoleFromApiRole: () => 'member', setApiAuthToken: async () => undefined,
        setRequiresLegalConsent: (value) => { state.consent = value; },
        setVerifiedAuthUserId: (value) => { state.verified = value; state.events.push({ user: value, consent: state.consent }); },
        supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'fixture', user: { id: OTHER } } } }) } },
        classifyAuthRecoveryError: () => 'retry',
      } });
      const task = restore(); await flush(); assert.equal(state.verified, null);
      if (stale) attempt.current += 1;
      release({ id: OTHER, role: 'member', requiresLegalConsent: true }); await task;
      if (recovery) {
        assert.equal(userReads, 0); assert.equal(attempt.current, 0); assert.equal(state.loaded, true);
        assert.equal(state.adopted, null); assert.equal(state.verified, null); assert.equal(state.events.length, 0);
      } else if (stale) {
        assert.equal(state.adopted, null); assert.equal(state.verified, null); assert.equal(state.events.length, 0);
      } else {
        assert.equal(state.verified, OTHER); assert.equal(state.consent, true); assert.equal(state.loaded, true);
        assert.deepEqual(state.events, [{ user: OTHER, consent: true }]);
      }
    });
  }
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, scope: 'Actual notification client, visibility, navigation, native runtime and worker content function with in-memory database/auth and Expo fixtures. No RLS execution, push delivery, device rendering, real notification, or deployed worker invocation.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}
main().catch((error) => { console.error(`Notification harness error: ${error.message}`); process.exitCode = 2; });
