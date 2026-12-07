const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(options = {}) {
  const state = { user: options.user === undefined ? 'owner' : options.user, current: true, listeners: new Set(), calls: [], writes: [], sessions: 0 };
  const change = user => { state.user = user; for (const fn of state.listeners) fn(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null); };
  const row = { id: 'm1', conversation_id: 'thread', sender_id: 'peer', deleted_at: null };
  const clientFor = token => ({ from(table) {
    const filters = []; let values;
    const query = { then(resolve, reject) {
      return (async () => {
        state.calls.push({ table, token, filters });
        if (values) state.writes.push(values);
        await options.step?.(table, state, change);
        if (options.fail === table) throw Error('Lost response');
        let data = table === 'conversation_members' ? { conversation_id: 'thread', user_id: 'owner' }
          : table === 'messages' ? [row] : values;
        if (Object.hasOwn(options, table)) data = options[table];
        if (table === 'message_read_receipts' && options.receipts) data = options.receipts(values);
        return { data, error: options.error === table ? Error('Server rejected') : null };
      })().then(resolve, reject);
    } };
    for (const method of ['select', 'eq', 'neq', 'in', 'is', 'limit', 'maybeSingle']) query[method] = (...args) => { filters.push([method, ...args]); return query; };
    query.upsert = (rows, config) => { values = rows; filters.push(['upsert', config]); return query; };
    return query;
  } });
  const client = {
    isSupabaseAuthEnabled: () => !options.api, createAccountSupabaseClient: clientFor,
    supabase: { from() { throw Error('Global client must not write receipts'); }, auth: {
      onAuthStateChange(fn) { state.listeners.add(fn); return { data: { subscription: { unsubscribe() { state.listeners.delete(fn); } } } }; },
      async getSession() { state.sessions++; await options.step?.(`session-${state.sessions}`, state, change);
        return { data: { session: state.user ? { user: { id: state.user }, access_token: `token-${state.user}` } : null }, error: null }; },
    } },
  };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const api = {
    async captureApiAuthScope() {
      const owner = state.user;
      await options.step?.('api-capture', state, change);
      return { token: owner ? `token-${owner}` : null, isCurrent: () => state.user === owner };
    },
    async requestJson(url, config) {
      state.calls.push({ url, config });
      const phase = url === '/api/auth/me' ? 'api-auth' : 'api-receipt';
      await options.step?.(phase, state, change);
      if (options.fail === phase) throw Error('Lost response');
      if (phase === 'api-auth') return { user: { id: options.authUser ?? state.user } };
      if (Object.hasOwn(options, 'apiResponse')) return options.apiResponse;
      return { data: { userId: 'owner', recipientId: 'thread', messageIds: ['m1'] } };
    },
  };
  const account = loadSource(root + 'lib/messages/messageAccount.ts', { imports: { '@/lib/api/client': api, '@/lib/api/publicationAccount': publication, '@/lib/supabase/client': client } });
  const file = root + 'lib/api/social.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'markLiveConversationMessagesRead');
  const mark = evaluate(node.getText(source) + '\nmodule.exports = markLiveConversationMessagesRead;', file, { globals: { ...client, ...account, ...api, ...loadSource(root + 'lib/api/userIds.ts'), MESSAGE_HISTORY_LIMIT: 200 } });
  return { state, row, run: () => mark(options.synthetic ? 'ai-chat:peer' : 'thread', 'owner', options.ids ?? ['m1', 'm2'], () => state.current) };
}
function screen(options = {}) {
  const file = root + 'app/(tabs)/messages/chat.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes('markLiveConversationMessagesRead(')) effect = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(effect);
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  const state = { current: true, requests: [], patches: 0, invalidations: 0, rows: [
    { id: 'm1', conversationId: 'thread', read: false }, { id: 'm2', conversationId: 'thread', read: false },
    { id: 'newer', conversationId: 'thread', read: false }, { id: 'm1', conversationId: 'other', read: false },
  ] };
  const fn = evaluate('module.exports = ' + effect.getText(source), file, { globals: {
    ...require('./lib/message-pages-fixture.cjs').messagePagesFixture(),
    isLiveMode: options.live !== false, isFocused: options.focused !== false, liveCurrentUserId: 'owner',
    liveRecipientId: 'peer', activeConversationId: 'thread', unreadLiveMessageIdsKey: options.empty ? '' : JSON.stringify(['m1', 'm2']),
    isSupabaseAuthEnabled: () => !options.api,
    safetyAccount: { isCurrent: () => state.current },
    messageForeground: options.foreground ?? { isCurrent: () => true },
    markLiveConversationMessagesRead: (...args) => { state.requests.push(args); return promise; },
    queryKeys: { messages: { thread: (...args) => args, conversations: owner => ['conversations', owner] } },
    queryClient: { setQueriesData: () => [], setQueryData(key, updater) { assert.deepEqual(Array.from(key), ['owner', 'peer']); state.patches++; state.rows = updater(state.rows); },
      invalidateQueries() { state.invalidations++; return Promise.resolve(); } },
  } });
  const cleanup = fn();
  return { state, cleanup, async settle(ids, error) { if (error) reject(error); else resolve(ids); await promise.catch(() => {}); await Promise.resolve(); } };
}
async function main() {
  await test('Only eligible requested incoming IDs are written and confirmed', async () => {
    const f = fixture(); assert.deepEqual(Array.from(await f.run()), ['m1']);
    assert.equal(f.state.writes.length, 1); assert.equal(f.state.writes[0].length, 1);
    assert.equal(f.state.writes[0][0].user_id, 'owner');
    for (const call of f.state.calls) assert.equal(call.token, 'token-owner');
    const filters = f.state.calls.find(c => c.table === 'messages').filters;
    assert.deepEqual(Array.from(filters.find(f => f[0] === 'in')[2]), ['m1', 'm2']);
    assert.ok(filters.some(f => f[0] === 'neq' && f[2] === 'owner'));
    assert.equal(f.state.listeners.size, 0);
  });
  for (const user of ['other', null]) await test(`Wrong initiating user ${user} never reads or writes`, async () => {
    const f = fixture({ user }); await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.calls.length, 0); assert.equal(f.state.listeners.size, 0);
  });
  for (const phase of ['session-2', 'conversation_members', 'messages', 'message_read_receipts', 'session-3']) {
    for (const departure of ['account', 'screen']) await test(`${departure} departure during ${phase} rejects late completion`, async () => {
      const f = fixture({ step(name, state, change) { if (name === phase) { if (departure === 'account') change('other'); else state.current = false; } } });
      await assert.rejects(f.run(), /Not signed in/);
      assert.equal(f.state.writes.length, ['message_read_receipts', 'session-3'].includes(phase) ? 1 : 0);
      assert.equal(f.state.listeners.size, 0);
    });
  }
  for (const options of [{ synthetic: true }, { ids: [] }]) await test(`Unsupported or empty operation is not reported as read ${JSON.stringify(options)}`, async () => {
    const f = fixture(options); assert.equal((await f.run()).length, 0); assert.equal(f.state.sessions, 0); assert.equal(f.state.calls.length, 0);
  });
  for (const ids of [[''], [' m1'], [null], Array(1), Array(201).fill('m1')]) await test(`Invalid request IDs fail before auth ${JSON.stringify(ids).slice(0, 35)}`, async () => {
    const f = fixture({ ids }); await assert.rejects(f.run(), /Conversation is not available/); assert.equal(f.state.sessions, 0);
  });
  await test('Duplicate requested IDs are normalized', async () => { const f = fixture({ ids: ['m1', 'm1'] }); assert.equal((await f.run()).length, 1); assert.equal(f.state.writes[0].length, 1); });
  for (const member of [null, {}, { conversation_id: 'other', user_id: 'owner' }, { conversation_id: 'thread', user_id: 'other' }]) await test(`Invalid membership prevents writes ${JSON.stringify(member)}`, async () => {
    const f = fixture({ conversation_members: member }); await assert.rejects(f.run()); assert.equal(f.state.writes.length, 0);
  });
  for (const change of [{ id: 'unexpected' }, { conversation_id: 'other' }, { sender_id: 'owner' }, { sender_id: null }, { deleted_at: '2026-09-22' }]) await test(`Invalid incoming message prevents writes ${JSON.stringify(change)}`, async () => {
    const f = fixture({ messages: [{ id: 'm1', conversation_id: 'thread', sender_id: 'peer', deleted_at: null, ...change }] });
    await assert.rejects(f.run()); assert.equal(f.state.writes.length, 0);
  });
  for (const messages of [null, {}, [null], [{ id: 'm1' }, { id: 'm1' }]]) await test(`Malformed message list prevents writes ${JSON.stringify(messages)}`, async () => {
    const f = fixture({ messages }); await assert.rejects(f.run()); assert.equal(f.state.writes.length, 0);
  });
  await test('No eligible messages is a confirmed empty result', async () => { const f = fixture({ messages: [] }); assert.equal((await f.run()).length, 0); assert.equal(f.state.writes.length, 0); });
  for (const [label, receipts] of [
    ['missing', () => null], ['empty', () => []], ['duplicate', rows => [rows[0], rows[0]]],
    ['wrong-owner', rows => [{ ...rows[0], user_id: 'other' }]], ['wrong-message', rows => [{ ...rows[0], message_id: 'm2' }]],
    ['missing-time', rows => [{ ...rows[0], read_at: null }]], ['old-time', rows => [{ ...rows[0], read_at: '2020-01-01' }]],
  ]) await test(`Unconfirmed write ${label} cannot return read IDs`, async () => {
    const f = fixture({ receipts }); await assert.rejects(f.run()); assert.equal(f.state.writes.length, 1);
  });
  for (const table of ['conversation_members', 'messages', 'message_read_receipts']) for (const kind of ['error', 'fail']) await test(`${kind} at ${table} is preserved without replay`, async () => {
    const f = fixture({ [kind]: table }); await assert.rejects(f.run()); assert.equal(f.state.writes.length, table === 'message_read_receipts' ? 1 : 0);
  });
  await test('Screen patches only confirmed IDs in the active conversation', async () => {
    const f = screen(); assert.deepEqual(Array.from(f.state.requests[0][2]), ['m1', 'm2']); assert.equal(f.state.requests[0][3](), true);
    await f.settle(['m1', 'unexpected']); assert.deepEqual(f.state.rows.map(r => r.read), [true, false, false, false]); assert.equal(f.state.invalidations, 1);
  });
  for (const mode of ['cleanup', 'account', 'failure', 'empty', 'unrequested']) await test(`Screen ignores ${mode} completion`, async () => {
    const f = screen(); if (mode === 'cleanup') f.cleanup(); if (mode === 'account') f.state.current = false;
    await f.settle(mode === 'empty' ? [] : mode === 'unrequested' ? ['unexpected'] : ['m1'], mode === 'failure' ? Error('Failed') : null);
    assert.equal(f.state.patches, 0); assert.equal(f.state.invalidations, 0);
  });
  for (const options of [{ focused: false }, { live: false }, { empty: true }]) await test(`Screen guard ${JSON.stringify(options)}`, async () => {
    const f = screen(options); assert.equal(f.state.requests.length, 0); await f.settle([]);
  });
  await test('Alternative API uses an explicit account-pinned read acknowledgement', async () => {
    const f = fixture({ api: true }); assert.deepEqual(Array.from(await f.run()), ['m1']);
    const call = f.state.calls.find(item => item.url.endsWith('/read'));
    assert.equal(call.url, '/api/messages/thread/read'); assert.equal(call.config.method, 'POST');
    assert.equal(call.config.headers.Authorization, 'Bearer token-owner');
    assert.deepEqual(JSON.parse(call.config.body), { messageIds: ['m1', 'm2'] });
    assert.equal(f.state.writes.length, 0);
  });
  for (const response of [null, {}, { data: {} },
    { data: { userId: 'other', recipientId: 'thread', messageIds: ['m1'] } },
    { data: { userId: 'owner', recipientId: 'other', messageIds: ['m1'] } },
    { data: { userId: 'owner', recipientId: 'thread', messageIds: ['unexpected'] } },
    { data: { userId: 'owner', recipientId: 'thread', messageIds: ['m1', 'm1'] } },
    { data: { userId: 'owner', recipientId: 'thread', messageIds: null } },
  ]) await test(`Malformed API receipt is rejected ${JSON.stringify(response)}`, async () => {
    await assert.rejects(fixture({ api: true, apiResponse: response }).run(), /Conversation is not available/);
  });
  for (const phase of ['api-capture', 'api-auth', 'api-receipt']) for (const departure of ['account', 'screen']) {
    await test(`API ${departure} departure at ${phase} rejects acknowledgement`, async () => {
      const f = fixture({ api: true, step(name, state, change) { if (name === phase) { if (departure === 'account') change('other'); else state.current = false; } } });
      await assert.rejects(f.run(), /Not signed in/);
      assert.equal(f.state.calls.filter(call => call.url.endsWith('/read')).length, phase === 'api-receipt' ? 1 : 0);
    });
  }
  await test('API auth owner mismatch prevents acknowledgement write', async () => {
    const f = fixture({ api: true, authUser: 'other' }); await assert.rejects(f.run(), /Not signed in/);
    assert.equal(f.state.calls.length, 1);
  });
  await test('API failed acknowledgement is not retried or reported read', async () => {
    const f = fixture({ api: true, fail: 'api-receipt' }); await assert.rejects(f.run(), /Lost response/);
    assert.equal(f.state.calls.filter(call => call.url.endsWith('/read')).length, 1);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, failures: results.filter(r => r.status !== 'PASS') }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
module.exports = { fixture, screen };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
