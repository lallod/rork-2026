const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const stamp = '2026-09-25T00:00:00Z';
const conversationId = '550e8400-e29b-41d4-a716-446655440000';
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

function fixture(options = {}) {
  const operation = options.operation ?? 'accept';
  const creating = operation === 'create' || operation === 'start';
  const baseRow = { id: 'request', sender_id: creating ? 'owner' : 'peer', receiver_id: creating ? 'peer' : 'owner', status: 'pending', created_at: stamp };
  const database = options.database ?? { row: creating && !options.existing ? null : { ...baseRow, ...options.existing }, conversations: [] };
  const state = { user: options.user === undefined ? 'owner' : options.user, revision: 0, listeners: new Set(), screen: true,
    sessions: 0, reads: 0, writes: 0, rpcCalls: 0, calls: [],
    get row() { return database.row; }, set row(value) { database.row = value; } };
  const change = (user, notify = true) => {
    state.user = user; state.revision++;
    if (notify) for (const fn of state.listeners) fn(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null);
  };
  const step = async (name, details) => {
    state.calls.push({ name, details });
    await options.step?.(name, state, change);
    if (options.fail === name) throw Error('Transport failed');
  };
  const scopedClient = token => ({
    from(table) {
      const filters = []; let write;
      const query = { then(resolve, reject) {
        return (async () => {
          if (table === 'message_requests') {
            if (!write) {
              if (!filters.some(f => ['single', 'maybeSingle'].includes(f[0]))) {
                const status = filters.find(f => f[0] === 'eq' && f[1] === 'status')?.[2];
                const name = status === 'accepted' ? 'accepted-requests' : 'pending-requests';
                await step(name, { token, filters });
                const rows = database.requests ?? (state.row ? [state.row] : []);
                return { data: options.listResult ? options.listResult(name, rows, filters) : list(rows, filters), error: null };
              }
              const name = `read-${++state.reads}`; await step(name, { token, filters });
              return { data: options.readRow ? options.readRow(state.reads, state.row) : state.row,
                error: options.readError === state.reads ? Error('Read failed') : null };
            }
            state.writes++;
            if (options.commit !== false) state.row = { ...baseRow, ...(state.row ?? {}), ...write.payload, ...options.committedRow };
            await step('write', { token, filters, write });
            const data = options.ack === undefined ? state.row : options.ack;
            return { data, error: options.writeError ? Error('Write failed') : null };
          }
          await step(table, { token, filters });
          if (table === 'conversations') return { data: options.listResult ? options.listResult(table, database.conversations, filters) : list(database.conversations, filters), error: null };
          const data = table === 'profiles' ? options.hiddenProfile ? [] : [{ user_id: creating ? 'owner' : 'peer', display_name: 'Member', online: false }]
            : table === 'profile_photos' ? [{ user_id: creating ? 'owner' : 'peer', storage_path: 'member/photo.jpg' }] : [];
          return { data, error: options.responseError === table ? Error('Read failed') : null };
        })().then(resolve, reject);
      } };
      for (const method of ['select', 'eq', 'in', 'not', 'gte', 'gt', 'is', 'order', 'limit', 'single', 'maybeSingle']) query[method] = (...args) => { filters.push([method, ...args]); return query; };
      for (const method of ['insert', 'update']) query[method] = payload => { write = { method, payload }; return query; };
      return query;
    },
    async rpc(name, args) {
      state.rpcCalls++; await step('rpc', { token, name, args });
      const error = operation === 'start' && options.needsRequest ? { code: options.fallbackCode ?? '42501', message: 'Dating conversation requires a match or accepted message request' }
        : state.rpcCalls <= (options.rpcFailures ?? 0) ? Error('Conversation failed') : null;
      if ((!error || options.rpcCommits) && !database.conversations.some(row => row.id === conversationId)) {
        database.conversations.push({ id: conversationId, deleted_at: null, conversation_members: [{ user_id: 'owner' }, { user_id: 'peer' }] });
      }
      return { data: options.rpcData === undefined ? conversationId : options.rpcData, error };
    },
    storage: { from(bucket) { return { async createSignedUrl(path) {
      await step('sign', { token, bucket, path }); return { data: { signedUrl: 'https://media.test/signed' }, error: null };
    } }; } },
  });
  const client = {
    isSupabaseAuthEnabled: () => !options.api,
    createAccountSupabaseClient: scopedClient,
    supabase: {
      from() { throw Error('Shared client write/read forbidden'); }, rpc() { throw Error('Shared RPC forbidden'); },
      storage: { from() { throw Error('Shared signing forbidden'); } },
      auth: {
        onAuthStateChange(fn) { state.listeners.add(fn); return { data: { subscription: { unsubscribe() { state.listeners.delete(fn); } } } }; },
        async getSession() {
          await step(`session-${++state.sessions}`);
          return { data: { session: state.user ? { user: { id: state.user }, access_token: `token-${state.user}` } : null }, error: null };
        },
      },
    },
  };
  const api = {
    async captureApiAuthScope() {
      const revision = state.revision, token = state.user ? `token-${state.user}` : null;
      await step('capture'); return { token, isCurrent: () => revision === state.revision };
    },
    async requestJson(url, config) {
      await step(url === '/api/auth/me' ? 'api-auth' : 'api-write', { url, config });
      if (url === '/api/auth/me') return { user: { id: state.user } };
      state.writes++;
      return { data: options.apiAck === undefined ? { id: 'request', userId: 'peer', recipientId: 'owner', status: operation === 'accept' ? 'accepted' : 'declined', name: 'Member', avatar: '', message: 'Hello', createdAt: stamp } : options.apiAck };
    },
  };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const accounts = loadSource(root + 'lib/messages/messageAccount.ts', { imports: { '@/lib/api/client': api, '@/lib/api/publicationAccount': publication, '@/lib/supabase/client': client } });
  const media = loadSource(root + 'lib/supabase/mediaUrls.ts', { imports: { '@/lib/supabase/client': client } });
  const file = root + 'lib/api/social.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['createLiveMessageRequest', 'startLiveConversationOrCreateMessageRequest', 'updateLiveMessageRequest', 'fetchLiveMessageRequests',
    'validateMessageRequestRow', 'readSupabaseMessageRequest', 'createSupabaseMessageRequest', 'fetchSupabaseProfileSummaries', 'mapSupabaseMessageRequest', 'fetchAcceptedMessageRequestRecovery'];
  const nodes = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(nodes.length, names.length);
  const functions = evaluate(nodes.map(node => node.getText(source)).join('\n') + '\nmodule.exports = { createLiveMessageRequest, startLiveConversationOrCreateMessageRequest, updateLiveMessageRequest, fetchLiveMessageRequests };', file, { globals: {
    ...accounts, ...client, ...media, ...api, toLiveUserId: id => id, isSameLiveUserId: (a, b) => a === b,
    MESSAGE_REQUEST_LIMIT: 50,
    isUuid: id => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
  } });
  return { state, change, database, ...functions, run() {
    const current = () => state.screen;
    if (operation === 'create') return functions.createLiveMessageRequest(options.target ?? 'peer', 'owner', current);
    if (operation === 'start') return functions.startLiveConversationOrCreateMessageRequest(options.target ?? 'peer', 'owner', current);
    return functions.updateLiveMessageRequest(options.id ?? 'request', operation, 'owner', options.target ?? 'peer', current);
  } };
}

function list(rows, filters) {
  let data = [...rows];
  for (const [method, field, value] of filters) {
    if (method === 'eq' && field === 'own.user_id') data = data.filter(row => row.conversation_members?.some(member => member?.user_id === value));
    else if (method === 'eq' || method === 'is') data = data.filter(row => row[field] === value);
    if (method === 'gt') data = data.filter(row => row[field] > value);
    if (method === 'order') data.sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (value.ascending ? 1 : -1));
  }
  const limit = filters.find(f => f[0] === 'limit')?.[1];
  if (limit) data = data.slice(0, limit);
  return data;
}

function hookFixture() {
  const slots = []; let index = 0, focused = true, effects = [], updates = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useRef(value) { const i = index++; return slots[i] ??= { current: value }; },
    useState(value) { const i = index++; slots[i] ??= { value }; return [slots[i].value, v => { updates++; slots[i].value = v; }]; },
    useMemo(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) { slots[i]?.cleanup?.(); slots[i] = { deps }; effects.push(() => { slots[i].cleanup = fn(); }); } },
  };
  const account = loadSource(root + 'lib/settings/useSettingsAccount.ts', { imports: { react } });
  const hook = loadSource(root + 'lib/messages/useMessageAction.ts', { imports: { react, 'expo-router': { useIsFocused: () => focused }, '@/lib/settings/useSettingsAccount': account,
    '@/lib/messages/useMessageForeground': { useMessageForeground: () => ({ active: true, revision: 1, isCurrent: () => true }) } } });
  return { render(user = 'owner', context = 'live', focus = true) { focused = focus; index = 0; const value = hook.useMessageAction(user, context); for (const fn of effects.splice(0)) fn(); return value; },
    unmount() { for (const slot of slots) slot?.cleanup?.(); }, get updates() { return updates; } };
}

function screenFixture(kind) {
  const paths = { requests: 'message-requests.tsx', profile: 'user-profile.tsx', meet: 'user-profile.tsx', social: 'social-list.tsx', event: 'event-detail.tsx' };
  const names = { requests: 'removeRequest', profile: 'handleMessageProfile', meet: 'handlePlanFirstMeet', social: 'handleMessagePress', event: 'handleMessageOrganizer' };
  const { node, source } = variableInitializer(root + 'app/' + paths[kind], names[kind]);
  let current = true, pending = false, resolve, reject;
  const calls = [];
  const response = new Promise((res, rej) => { resolve = res; reject = rej; });
  const profile = { id: 'peer', name: 'Member', isSynthetic: false };
  const begin = () => {
    if (pending || !current) return null; pending = true;
    return { isCurrent: () => current, finish() { pending = false; calls.push(['finish']); } };
  };
  const transport = (...args) => { calls.push(['transport', ...args]); return response; };
  const set = label => value => calls.push([label, value]);
  const globals = {
    useCallback: fn => fn, beginMessageAction: begin, isMessageActionPending: false, liveCurrentUserId: 'owner',
    isBlocked: false, isLiveMode: true, dataSourceMode: 'live', profile, isCurrentUserLoading: false, isCurrentUserError: false,
    event: { id: 'event', organizer: 'Member' }, canMessageOrganizer: true, isEventActionBusy: false, isSyntheticEvent: false,
    eventUsesLiveApi: true, organizerUserId: 'peer',
    startLiveConversationOrCreateMessageRequest: transport, updateLiveMessageRequest: transport,
    openChat: set('navigate'), setActionNotice: set('notice'), setSavedNotice: set('notice'), setRsvpNotice: set('notice'), setPendingRequestId: set('pending'),
    queryClient: { setQueryData: (...args) => calls.push(['cache', ...args]), invalidateQueries: (...args) => calls.push(['invalidate', ...args]) },
    queryKeys: { messages: { requests: id => ['requests', id], conversations: id => ['conversations', id], thread: (...ids) => ['thread', ...ids] } },
    t: value => value,
  };
  const fn = evaluate('module.exports = ' + node.getText(source), source.fileName, { globals });
  return { calls, leave() { current = false; }, resolve, reject,
    run() { return fn(kind === 'requests' ? { id: 'request', requesterId: 'peer', name: 'Member' } : profile, 'accept'); } };
}

async function main() {
  for (const operation of ['create', 'start', 'accept', 'decline']) {
    await test(`Captured credentials and confirmed result: ${operation}`, async () => {
      const f = fixture({ operation }); const result = await f.run();
      assert.equal(operation === 'start' ? result.mode : result.status, operation === 'start' ? 'conversation' : operation === 'create' ? 'pending' : operation === 'accept' ? 'accepted' : 'declined');
      assert.equal(f.state.listeners.size, 0);
      for (const call of f.state.calls) if (call.details?.token) assert.equal(call.details.token, 'token-owner');
      if (['accept', 'decline'].includes(operation)) {
        const filters = f.state.calls.find(c => c.name === 'write').details.filters;
        for (const item of [['eq', 'status', 'pending'], ['eq', 'sender_id', 'peer'], ['eq', 'receiver_id', 'owner'], ['eq', 'id', 'request']]) {
          assert.ok(filters.some(f => JSON.stringify(f) === JSON.stringify(item)));
        }
      }
    });
    for (const user of [null, 'other']) await test(`Wrong initiating account: ${operation} ${user}`, async () => {
      const f = fixture({ operation, user }); await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.writes, 0); assert.equal(f.state.listeners.size, 0);
    });
    const phases = operation === 'start' ? ['session-2', 'rpc', 'session-3'] : ['session-2', 'read-1', 'profiles', 'profile_photos', 'user_settings', 'sign', 'write', ...(operation === 'accept' ? ['rpc'] : []), 'session-3'];
    for (const phase of phases) for (const departure of ['account', 'screen']) await test(`Reject departure at ${phase}: ${operation} ${departure}`, async () => {
      const f = fixture({ operation, step(name, state, change) { if (name === phase) { if (departure === 'account') change('other'); else state.screen = false; } } });
      await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
      if (['session-2', 'read-1', 'profiles', 'profile_photos', 'user_settings', 'sign'].includes(phase)) assert.equal(f.state.writes, 0);
      if (phase === 'write') assert.equal(f.state.rpcCalls, 0);
    });
  }
  for (const operation of ['create', 'accept', 'decline']) {
    for (const error of ['writeError', 'lost-response', 'missing-ack']) await test(`Committed ${operation} is confirmed after ${error}, not replayed`, async () => {
      const f = fixture({ operation, writeError: error === 'writeError', fail: error === 'lost-response' ? 'write' : undefined, ack: error === 'missing-ack' ? null : undefined });
      await f.run(); assert.equal(f.state.writes, 1); assert.equal(f.state.reads, 2);
      await f.run(); assert.equal(f.state.writes, 1);
    });
    await test(`Unconfirmed ${operation} stays failed`, async () => {
      const f = fixture({ operation, commit: false, writeError: true }); await assert.rejects(f.run(), /Write failed/);
      assert.equal(f.state.writes, 1); assert.equal(f.state.rpcCalls, 0);
    });
    await test(`Failed reconciliation does not write twice: ${operation}`, async () => {
      const f = fixture({ operation, writeError: true, readError: 2 }); await assert.rejects(f.run(), /Read failed/); assert.equal(f.state.writes, 1);
    });
    await test(`Hidden sender fails before ${operation}`, async () => {
      const f = fixture({ operation, hiddenProfile: true }); await assert.rejects(f.run(), /sender is not available/); assert.equal(f.state.writes, 0);
    });
    for (const mutation of [{ id: '' }, { sender_id: 'stranger' }, { receiver_id: 'stranger' }, { status: 'unknown' }, { created_at: 'invalid' }]) {
      await test(`Reject malformed existing row ${operation} ${JSON.stringify(mutation)}`, async () => {
        const f = fixture({ operation, existing: mutation }); await assert.rejects(f.run(), /Invalid message request/); assert.equal(f.state.writes, 0);
      });
    }
  }
  for (const operation of ['accept', 'decline']) {
    await test(`Do not reverse an already resolved ${operation} request`, async () => {
      const f = fixture({ operation, existing: { status: operation === 'accept' ? 'declined' : 'accepted' } });
      await assert.rejects(f.run(), /Invalid message request/); assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
    });
    await test(`Do not claim ${operation} when a concurrent response resolved it oppositely`, async () => {
      const f = fixture({ operation, committedRow: { status: operation === 'accept' ? 'declined' : 'accepted' } });
      await assert.rejects(f.run(), /Invalid message request/); assert.equal(f.state.writes, 1); assert.equal(f.state.rpcCalls, 0);
    });
  }
  await test('Accept resumes conversation creation after a saved acceptance without another update', async () => {
    const f = fixture({ rpcFailures: 1 }); await assert.rejects(f.run(), /Conversation failed/);
    assert.equal(f.state.row.status, 'accepted'); await f.run(); assert.equal(f.state.writes, 1); assert.equal(f.state.rpcCalls, 2);
  });
  for (const rpcData of [null, true, {}, 'not-an-id']) for (const operation of ['start', 'accept']) await test(`Invalid conversation acknowledgement: ${operation} ${JSON.stringify(rpcData)}`, async () => {
    const f = fixture({ operation, rpcData }); await assert.rejects(f.run(), /Conversation is not available/);
  });
  await test('Expected match boundary creates a request with the same captured account', async () => {
    const f = fixture({ operation: 'start', needsRequest: true }); assert.equal((await f.run()).mode, 'request');
    assert.equal(f.state.sessions, 3); assert.equal(f.state.writes, 1);
  });
  await test('Unrelated permission errors cannot silently fall back to a request', async () => {
    const f = fixture({ operation: 'start', needsRequest: true, fallbackCode: 'XX000' }); await assert.rejects(f.run()); assert.equal(f.state.writes, 0);
  });
  for (const operation of ['create', 'start', 'accept']) for (const target of ['', 'owner']) await test(`Invalid/self recipient: ${operation} ${target}`, async () => {
    const f = fixture({ operation, target }); await assert.rejects(f.run()); assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
  });
  for (const operation of ['accept', 'decline']) {
    await test(`API ${operation} confirms owner, sender, action and fixed Authorization`, async () => {
      const f = fixture({ operation, api: true }); await f.run();
      const call = f.state.calls.find(c => c.name === 'api-write'); assert.equal(call.details.config.headers.Authorization, 'Bearer token-owner');
      assert.equal(call.details.url, `/api/message-requests/request/${operation}`); assert.equal(call.details.config.method, 'POST');
    });
    for (const phase of ['capture', 'api-auth', 'api-write']) for (const departure of ['account', 'screen']) await test(`API ${operation} departure at ${phase}: ${departure}`, async () => {
      const f = fixture({ operation, api: true, step(name, state, change) { if (name === phase) { if (departure === 'account') change(null); else state.screen = false; } } });
      await assert.rejects(f.run(), /Not signed in/);
    });
    for (const field of ['id', 'userId', 'recipientId', 'status', 'createdAt']) await test(`API ${operation} rejects wrong ${field}`, async () => {
      const apiAck = { id: 'request', userId: 'peer', recipientId: 'owner', status: operation === 'accept' ? 'accepted' : 'declined', name: 'Member', avatar: '', message: 'Hello', createdAt: stamp, [field]: 'wrong' };
      await assert.rejects(fixture({ operation, api: true, apiAck }).run(), /Invalid message request/);
    });
    await test(`API ${operation} does not replay an uncertain write`, async () => {
      const f = fixture({ operation, api: true, fail: 'api-write' }); await assert.rejects(f.run(), /Transport failed/);
      assert.equal(f.state.calls.filter(c => c.name === 'api-write').length, 1);
    });
  }
  await test('API conversation entry still validates the initiating identity', async () => {
    await assert.rejects(fixture({ operation: 'start', api: true, user: 'other' }).run(), /Not signed in/);
    assert.equal((await fixture({ operation: 'start', api: true }).run()).mode, 'conversation');
  });
  await test('Hook blocks same-tick double actions and releases after completion', () => {
    const f = hookFixture(); const first = f.render(); const attempt = first.begin(); assert.ok(attempt);
    assert.equal(first.begin(), null); assert.equal(f.render().busy, true); attempt.finish(); assert.equal(f.render().busy, false); assert.ok(f.render().begin());
  });
  for (const next of [['other', 'live', true], ['owner', 'different-target', true], ['owner', 'live', false]]) await test(`Hook invalidates old screen/account: ${JSON.stringify(next)}`, () => {
    const f = hookFixture(); const old = f.render().begin(); const view = f.render(...next); assert.equal(old.isCurrent(), false); assert.equal(view.busy, false);
    f.render('owner', 'live', true); assert.equal(old.isCurrent(), false);
    const current = f.render().begin(); assert.ok(current); old.finish(); assert.equal(current.isCurrent(), true);
  });
  await test('Hook avoids state updates after unmount and rejects missing account', () => {
    const f = hookFixture(); const attempt = f.render().begin(); f.unmount(); const count = f.updates;
    assert.equal(attempt.isCurrent(), false); attempt.finish(); assert.equal(f.updates, count); assert.equal(hookFixture().render('').begin(), null);
  });
  for (const kind of ['requests', 'profile', 'meet', 'social', 'event']) {
    for (const failed of [false, true]) await test(`Actual ${kind} callback ignores late ${failed ? 'error' : 'success'}`, async () => {
      const f = screenFixture(kind); const run = f.run(); f.leave(); const start = f.calls.length;
      if (failed) f.reject(Error('Late failure')); else f.resolve({ mode: 'conversation', id: 'request', userId: 'peer', name: 'Member' });
      await run; await new Promise(resolve => setImmediate(resolve));
      assert.ok(f.calls.slice(start).every(call => call[0] === 'finish'));
    });
    await test(`Actual ${kind} callback blocks a second same-tick request and navigates after confirmation`, async () => {
      const f = screenFixture(kind); const first = f.run(), second = f.run(); assert.equal(f.calls.filter(c => c[0] === 'transport').length, 1);
      const transport = f.calls.find(c => c[0] === 'transport'); assert.equal(typeof transport.at(-1), 'function');
      f.resolve({ mode: 'conversation', id: 'request', userId: 'peer', name: 'Member' }); await first; await second; await new Promise(resolve => setImmediate(resolve));
      assert.equal(f.calls.filter(c => c[0] === 'navigate').length, 1);
    });
  }
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { fixture, screenFixture, list };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
