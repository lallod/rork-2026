const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const id = n => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
const OWNER = id(1), OTHER = id(2), NOTICE = id(3), POST = id(4), FORGED = id(5);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function flush() { for (let i = 0; i < 400; i++) await Promise.resolve(); }
function fixture(options = {}) {
  const row = { id: NOTICE, userId: OWNER, type: 'comment', entityType: 'post', entityId: POST,
    title: 'Activity', body: 'A new comment', read: false, createdAt: '2026-09-27T10:00:00Z' };
  const state = { user: OWNER, revision: 0, rows: [row], requests: [], routes: [], writes: 0, cleared: 0,
    retries: 0, registrations: [], before: null, after: null, removalError: false, stored: { status: 'registered' }, timers: new Map() };
  const client = {
    withApiQuery: (url, params) => `${url}?${new URLSearchParams(params)}`,
    async captureApiAuthScope() {
      const user = state.user, revision = state.revision;
      return { token: user ? `fixture-${user}` : null, isCurrent: () => state.user === user && state.revision === revision };
    },
    async requestJson(url, init = {}) {
      await state.before?.(url);
      const owner = (init.headers?.Authorization ?? `Bearer fixture-${state.user}`).replace('Bearer fixture-', '');
      state.requests.push({ url, init, owner });
      let payload;
      if (url === '/api/auth/me') payload = { user: { id: owner } };
      else if (url === '/api/notifications/read') { state.writes++; payload = { data: state.rows }; }
      else if (url.startsWith('/api/notifications?')) payload = { data: state.rows };
      else throw Error(`Unexpected endpoint ${url}`);
      await state.after?.(url);
      return payload;
    },
  };
  client.apiClient = { get: client.requestJson, post: (url, body) => client.requestJson(url, { method: 'POST', body: JSON.stringify(body) }) };
  const provider = { isSupabaseAuthEnabled: () => false, supabase: {} };
  const pushApi = loadSource('rork-2026-main/expo/lib/api/push.ts', { imports: {
    '@/lib/api/client': client, '@/lib/supabase/client': provider, '@/lib/notifications/pushAccount': {},
  } });
  const recipientPath = 'rork-2026-main/expo/lib/notifications/pushRecipient.ts';
  const recipient = fs.existsSync(path.resolve(__dirname, '..', recipientPath)) ? loadSource(recipientPath, { imports: {
    '@/lib/api/push': pushApi, '@/lib/supabase/client': provider, '@/lib/supabase/accountScope': {},
  } }) : {};
  const api = loadSource('rork-2026-main/expo/lib/api/notifications.ts', { imports: {
    '@/lib/api/client': client, '@/lib/api/push': pushApi, '@/lib/supabase/client': provider,
  } });
  const navigation = loadSource('rork-2026-main/expo/lib/notifications/navigation.ts', { imports: {
    'expo-router': { router: { push: route => state.routes.push(route), navigate: route => state.routes.push(route) } },
    '@/lib/routing/chat': { openChat: route => state.routes.push({ chat: route }) },
  } });
  let timerId = 0;
  const presentation = loadSource('rork-2026-main/expo/lib/notifications/pushPresentation.ts', { imports: {
    '@/lib/supabase/client': provider, '@/lib/notifications/pushRecipient': recipient,
  }, globals: { setTimeout(fn) { state.timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { state.timers.delete(id); } } });
  const response = { actionIdentifier: 'default', notification: { request: { identifier: NOTICE, content: {
    data: { notificationId: NOTICE, recipientId: OWNER, type: 'comment', entityType: 'post', entityId: FORGED },
  } } } };
  state.last = options.noInitial ? null : response;
  const notifications = {
    setNotificationHandler: handler => { state.handler = handler; },
    addNotificationResponseReceivedListener: fn => { state.listener = fn; return { remove() { state.removed = true; } }; },
    getLastNotificationResponseAsync: async () => state.last,
    clearLastNotificationResponseAsync: async () => { state.cleared++; state.last = null; },
  };
  presentation.configurePushPresentation(notifications);
  const runtime = loadSource('rork-2026-main/expo/lib/notifications/pushRuntime.ts', { imports: {
    '@/lib/api/notifications': api, '@/lib/notifications/navigation': navigation, '@/lib/supabase/client': provider,
    '@/lib/notifications/pushPresentation': presentation, '@/lib/notifications/pushRecipient': recipient,
    '@/lib/notifications/pushNotifications': {
      retryPendingPushRemoval: async () => { state.retries++; if (state.removalError) throw Error('Offline'); },
      fetchStoredPushRegistration: async () => { await state.beforeStored?.(); return state.stored; },
      registerForPushNotifications: async (...args) => state.registrations.push(args),
    },
    'expo-notifications': notifications,
    'react-native': { AppState: { addEventListener: (_event, fn) => { state.resume = fn; return { remove() { state.appRemoved = true; } }; } } },
  } });
  return { state, api, response, async start() { const stop = await runtime.startPushNotificationRuntime(OWNER); await flush(); return stop; },
    present: data => state.handler.handleNotification({ request: { content: { data } } }) };
}

async function main() {
  const results = [];
  const test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); } };
  for (const user of [null, OTHER]) await test(`API foreground hides a notification for another session (${user ?? 'signed out'})`, async () => {
    const f = fixture(); f.state.user = user; const result = await f.present({ recipientId: OWNER });
    assert.equal(Object.values(result).some(Boolean), false);
  });
  for (const recipientId of [undefined, null, '', {}, 42, ' bad ', 'bad\nowner']) await test(`Malformed recipient is hidden: ${JSON.stringify(recipientId)}`, async () => {
    const f = fixture(); assert.equal((await f.present({ recipientId })).shouldShowBanner, false);
  });
  await test('Verified API recipient can see a foreground notification', async () => {
    const f = fixture(); assert.equal((await f.present({ recipientId: OWNER })).shouldShowBanner, true);
    assert.equal(f.state.requests[0].url, '/api/auth/me'); assert.equal(f.state.timers.size, 0);
  });
  await test('Foreground account switch during verification suppresses all presentation', async () => {
    const f = fixture(); f.state.after = () => { f.state.user = OTHER; f.state.revision++; };
    assert.equal((await f.present({ recipientId: OWNER })).shouldShowBanner, false);
  });
  await test('A slow foreground verification returns hidden and cannot revive after timeout', async () => {
    const f = fixture(), hold = deferred(); f.state.before = () => hold.promise;
    const task = f.present({ recipientId: OWNER }); await flush();
    assert.equal(f.state.timers.size, 1); for (const fn of f.state.timers.values()) fn();
    assert.equal((await task).shouldShowBanner, false); hold.resolve(); await flush(); assert.equal(f.state.timers.size, 0);
  });
  await test('Owned API push uses server destination, marks read and clears the response', async () => {
    const f = fixture(); const stop = await f.start(); stop();
    assert.equal(f.state.routes[0]?.params?.postId, POST); assert.equal(f.state.writes, 1); assert.equal(f.state.cleared, 1);
  });
  for (const change of ['signed-out', 'other-session', 'other-recipient', 'no-recipient', 'no-id', 'missing-row', 'other-row']) {
    await test(`API runtime refuses ${change}`, async () => {
      const f = fixture();
      if (change === 'signed-out') f.state.user = null;
      if (change === 'other-session') f.state.user = OTHER;
      if (change === 'other-recipient') f.response.notification.request.content.data.recipientId = OTHER;
      if (change === 'no-recipient') delete f.response.notification.request.content.data.recipientId;
      if (change === 'no-id') delete f.response.notification.request.content.data.notificationId;
      if (change === 'missing-row') f.state.rows = [];
      if (change === 'other-row') f.state.rows[0].userId = OTHER;
      const stop = await f.start(); stop();
      assert.equal(f.state.routes.length, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.cleared, 0);
    });
  }
  await test('API notification list rejects a stale caller before fetching notifications', async () => {
    const f = fixture(); await assert.rejects(() => f.api.fetchLiveNotifications(OTHER));
    assert.equal(f.state.requests.some(r => r.url.startsWith('/api/notifications')), false);
  });
  await test('API read-all rejects a stale caller without mutating the current account', async () => {
    const f = fixture(); await assert.rejects(() => f.api.markLiveNotificationsRead(undefined, OTHER)); assert.equal(f.state.writes, 0);
  });
  await test('API responses after a token revision are discarded even for the same user', async () => {
    const f = fixture(); f.state.after = url => { if (url.startsWith('/api/notifications')) f.state.revision++; };
    await assert.rejects(() => f.api.fetchLiveNotifications(OWNER));
  });
  await test('API reads and writes pin the initiating credential', async () => {
    const f = fixture(); await f.api.fetchLiveNotifications(OWNER); await f.api.markLiveNotificationRead(NOTICE, OWNER);
    for (const request of f.state.requests) assert.equal(request.init.headers?.Authorization, `Bearer fixture-${OWNER}`);
    assert.equal(f.state.writes, 1);
  });
  await test('Missing API ownership proof is never treated as permission to open', async () => {
    const f = fixture(); assert.equal(await f.api.canOpenLiveNotification(NOTICE), false);
  });
  await test('Account change during read update cancels push navigation', async () => {
    const f = fixture(); f.state.after = url => { if (url.endsWith('/read')) { f.state.user = OTHER; f.state.revision++; } };
    const stop = await f.start(); stop(); assert.equal(f.state.routes.length, 0); assert.equal(f.state.cleared, 0);
  });
  await test('API resume retries removal before registering without a permission prompt', async () => {
    const f = fixture({ noInitial: true }); f.state.removalError = true; const stop = await f.start();
    try { assert.equal(f.state.retries, 1); assert.equal(f.state.registrations.length, 0);
      f.state.removalError = false; f.state.resume('active'); await flush();
      assert.equal(f.state.registrations.length, 1); assert.equal(f.state.registrations[0][0], OWNER);
      assert.equal(f.state.registrations[0][1].requestPermission, false);
    } finally { stop(); }
  });
  for (const status of ['denied', 'unavailable', 'error', null]) await test(`Resume does not enable a ${status} registration`, async () => {
    const f = fixture({ noInitial: true }); f.state.stored = status ? { status } : null; const stop = await f.start(); stop();
    assert.equal(f.state.retries, 1); assert.equal(f.state.registrations.length, 0);
  });
  await test('API account switch while reading stored state prevents registration', async () => {
    const f = fixture({ noInitial: true }); f.state.beforeStored = () => { f.state.user = OTHER; f.state.revision++; };
    const stop = await f.start(); stop(); assert.equal(f.state.registrations.length, 0);
  });
  await test('Stopped API runtime cannot complete a pending response or retain listeners', async () => {
    const f = fixture({ noInitial: true }); const stop = await f.start(), hold = deferred();
    f.state.before = url => url.startsWith('/api/notifications?') ? hold.promise : undefined;
    f.state.listener(f.response); await flush(); stop(); hold.resolve(); await flush();
    assert.equal(f.state.routes.length, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.removed, true); assert.equal(f.state.appRemoved, true);
  });
  await test('Duplicate API push delivery is handled once', async () => {
    const f = fixture({ noInitial: true }); const stop = await f.start();
    f.state.last = f.response; f.state.listener(f.response); f.state.listener(f.response); await flush(); stop();
    assert.equal(f.state.routes.length, 1); assert.equal(f.state.writes, 1);
  });
  await test('API CUID notification identifiers are checked against their stored row', async () => {
    const f = fixture(); const cuid = `c${'a'.repeat(24)}`;
    f.state.rows[0].id = cuid; f.response.notification.request.content.data.notificationId = cuid;
    const stop = await f.start(); stop(); assert.equal(f.state.routes[0]?.params?.postId, POST);
    assert.equal(JSON.parse(f.state.requests.find(r => r.url.endsWith('/read')).init.body).notificationId, cuid);
  });
  for (const value of [null, {}, [null], [{ id: NOTICE, userId: OTHER }], [{ id: NOTICE, userId: OWNER }]]) {
    await test(`Damaged API notification list is rejected (${JSON.stringify(value)})`, async () => {
      const f = fixture(); f.state.rows = value; await assert.rejects(() => f.api.fetchLiveNotifications(OWNER));
    });
  }
  await test('Empty API single-item read IDs cannot become mark-all updates', async () => {
    const f = fixture(); for (const value of ['', ' ', null, 42]) await assert.rejects(() => f.api.markLiveNotificationsRead(value, OWNER));
    assert.equal(f.state.writes, 0);
  });
  await test('An offline notification lookup retains the response for foreground retry', async () => {
    const f = fixture(); f.state.before = url => { if (url.startsWith('/api/notifications?')) throw Error('Offline'); };
    const stop = await f.start();
    try { assert.equal(f.state.routes.length, 0); assert.equal(f.state.cleared, 0);
      f.state.before = null; f.state.resume('active'); await flush(); assert.equal(f.state.routes.length, 1); assert.equal(f.state.cleared, 1);
    } finally { stop(); }
  });
  await test('Failed read update retains the response and does not route optimistically', async () => {
    const f = fixture(); f.state.before = url => { if (url.endsWith('/read')) throw Error('Offline'); };
    const stop = await f.start(); stop(); assert.equal(f.state.routes.length, 0); assert.equal(f.state.cleared, 0);
  });
  await test('API account switch away and back invalidates a retained operation', async () => {
    const f = fixture(); f.state.after = url => { if (url.startsWith('/api/notifications?')) { f.state.user = OTHER; f.state.revision++; f.state.user = OWNER; } };
    const stop = await f.start(); stop(); assert.equal(f.state.routes.length, 0); assert.equal(f.state.writes, 0);
  });
  await test('API list transport never adopts credentials from a new session', async () => {
    const f = fixture(); f.state.before = url => { if (url.startsWith('/api/notifications?')) { f.state.user = OTHER; f.state.revision++; } };
    await assert.rejects(() => f.api.fetchLiveNotifications(OWNER));
    assert.equal(f.state.requests.find(r => r.url.startsWith('/api/notifications?')).owner, OWNER);
  });
  await test('Push ownership lookup respects the existing API list bound', async () => {
    const f = fixture(); f.state.rows = []; assert.equal(await f.api.canOpenLiveNotification(NOTICE, OWNER), false);
    assert.equal(f.state.requests.find(r => r.url.startsWith('/api/notifications?')).url, '/api/notifications?limit=100');
  });
  await test('Repeated resume during pending work does not duplicate registration', async () => {
    const f = fixture({ noInitial: true }), hold = deferred(); f.state.beforeStored = () => hold.promise;
    const stop = await f.start(); f.state.resume('active'); f.state.resume('active'); await flush();
    hold.resolve(); await flush(); stop(); assert.equal(f.state.retries, 1); assert.equal(f.state.registrations.length, 1);
  });
  await test('Stopping while reading registration prevents delayed automatic re-enable', async () => {
    const f = fixture({ noInitial: true }), hold = deferred(); f.state.beforeStored = () => hold.promise;
    const stop = await f.start(); stop(); hold.resolve(); await flush(); assert.equal(f.state.registrations.length, 0);
  });
  await test('A newer cached response is not cleared by an older response completion', async () => {
    const f = fixture({ noInitial: true }); const stop = await f.start(), hold = deferred();
    f.state.before = url => url.endsWith('/read') ? hold.promise : undefined;
    f.state.last = f.response; f.state.listener(f.response); await flush();
    const newer = { ...f.response, actionIdentifier: 'new-response' }; f.state.last = newer;
    hold.resolve(); await flush(); stop(); assert.equal(f.state.routes.length, 1); assert.equal(f.state.last, newer);
  });
  console.log(JSON.stringify({ results, passed: results.filter(r => r.status === 'PASS').length, total: results.length }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
