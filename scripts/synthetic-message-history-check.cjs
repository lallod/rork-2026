const assert = require('node:assert/strict');
const { fixture } = require('./message-history-account-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/lib/';
const history = loadSource(root + 'messages/messageHistory.ts', { imports: { '@/lib/api/userIds': loadSource(root + 'api/userIds.ts') } });
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const peer = uid(9002), conversationId = `ai-chat:${peer}`, time = '2026-09-25T10:00:00.123456+00:00';
const row = n => ({ id: uid(n), conversationId, senderId: 'owner', recipientId: peer, createdAt: time, text: `Message ${n}`, type: 'text', read: true });
const rows = n => Array.from({ length: n }, (_, i) => row(i + 1));
const cursor = n => ({ id: uid(n), conversationId, createdAt: time });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const rpcFixture = (rpcResponse, options = {}) => fixture({ synthetic: true, recipient: peer, rpcResponse, ...options });
const missing = { data: null, error: { code: 'PGRST202', message: 'Function not found in schema cache' } };
function legacy(n, options = {}) {
  return rpcFixture((name, args) => {
    if (name === 'beta_synthetic_profile_message_page') return missing;
    assert.equal(name, 'beta_synthetic_profile_messages'); assert.equal(args.result_limit, 500);
    return { data: rows(n).map(message => ({ message })), error: null };
  }, options);
}

(async () => {
  await test('451 equal-timestamp messages paginate completely without duplicates, with captured credentials', async () => {
    const f = rpcFixture((name, args) => {
      assert.equal(name, 'beta_synthetic_profile_message_page'); assert.equal(args.profile_id_value, peer);
      const selected = rows(451).filter(message => !args.before_message_id_value || message.id < args.before_message_id_value);
      return { data: { messages: selected.slice(-200), hasMore: selected.length > 200 }, error: null };
    });
    const api = messagePagesFixture(f.fetchLiveMessages, f.fetchLiveSyntheticMessagePage);
    const pages = []; let before;
    do {
      const page = await api.fetchMessageHistoryPage('owner', peer, true, true, before);
      pages.push(page); before = page.nextCursor;
    } while (before);
    assert.deepEqual(pages.map(page => page.messages.length), [200, 200, 51]);
    assert.deepEqual(Array.from(api.flattenMessagePages({ pages }), message => message.id), rows(451).map(message => message.id));
    assert.ok(f.state.calls.filter(call => call.name === 'rpc').every(call => call.details.token === 'token-owner'));
  });
  for (const n of [0, 1, 199, 200, 201, 451, 499]) await test(`Legacy complete history of ${n} messages returns the newest page with honest continuation`, async () => {
    const page = await legacy(n).fetchLiveSyntheticMessagePage(peer, 'owner');
    assert.deepEqual(Array.from(page.messages, message => message.id), rows(n).slice(-200).map(message => message.id));
    assert.equal(page.hasMore, n > 200);
  });
  await test('Legacy older-page fallback preserves timestamp ties', async () => {
    const page = await legacy(451).fetchLiveSyntheticMessagePage(peer, 'owner', { before: cursor(252) });
    assert.equal(page.messages[0].id, uid(52)); assert.equal(page.messages.at(-1).id, uid(251)); assert.equal(page.hasMore, true);
  });
  for (const options of [{}, { before: cursor(252) }, { messageId: uid(1) }]) await test(`Truncated legacy history is an explicit update error: ${JSON.stringify(options)}`, async () => {
    await assert.rejects(legacy(500).fetchLiveSyntheticMessagePage(peer, 'owner', options), /needs a server update/);
  });
  for (const code of ['42501', 'PGRST301', '42883', 'NETWORK_ERROR']) await test(`A ${code} failure must not fall back`, async () => {
    const f = rpcFixture(() => ({ data: null, error: { code, message: 'Denied or failed' } }));
    await assert.rejects(f.run(), error => error.code === code);
    assert.equal(f.state.calls.filter(call => call.name === 'rpc').length, 1);
  });
  await test('Exact old-message lookup passes the target to the server, not the latest window', async () => {
    const f = rpcFixture((name, args) => {
      assert.equal(args.message_id_value, uid(1)); assert.equal(args.before_message_id_value, null);
      return { data: { messages: [row(1)], hasMore: false }, error: null };
    });
    assert.equal((await f.fetchLiveConversationMessages(conversationId, 'owner', uid(1)))[0].id, uid(1));
  });
  await test('Exact legacy lookup finds a message outside the latest 200', async () => {
    assert.equal((await legacy(451).fetchLiveConversationMessages(conversationId, 'owner', uid(1)))[0].id, uid(1));
    assert.equal((await legacy(451).fetchLiveConversationMessages(conversationId, 'owner', uid(800))).length, 0);
  });
  for (const options of [{ before: { ...cursor(5), conversationId: 'ai-chat:wrong' } },
    { before: { ...cursor(5), id: 'bad' } }, { before: { ...cursor(5), createdAt: time + ',injected' } },
    { messageId: '' }, { messageId: 'bad' }, { before: cursor(5), messageId: uid(1) }]) {
    await test(`Invalid cursor/target fails before account or network access: ${JSON.stringify(options)}`, async () => {
      const f = legacy(5); await assert.rejects(f.fetchLiveSyntheticMessagePage(peer, 'owner', options), /Could not load messages/);
      assert.equal(f.state.calls.length, 0);
    });
  }
  const malformed = [null, [], {}, { messages: [], hasMore: 'false' }, { messages: [], hasMore: true },
    { messages: [row(1)], hasMore: true }, { messages: [row(1), row(1)], hasMore: false },
    { messages: [{ ...row(1), senderId: 'other' }], hasMore: false },
    { messages: [{ ...row(1), recipientId: uid(9003) }], hasMore: false },
    { messages: [{ ...row(1), deleted_at: time }], hasMore: false }, { messages: rows(201), hasMore: true }];
  for (let i = 0; i < malformed.length; i++) await test(`Malformed page ${i} is rejected without legacy fallback`, async () => {
    const f = rpcFixture(() => ({ data: malformed[i], error: null }));
    await assert.rejects(f.run(), /Could not load messages/);
    assert.equal(f.state.calls.filter(call => call.name === 'rpc').length, 1);
  });
  for (const [messages, options] of [[[row(252)], { before: cursor(252) }], [[row(253)], { before: cursor(252) }],
    [[row(2)], { messageId: uid(1) }]]) await test('Out-of-window or wrong-target rows are rejected', async () => {
    const f = rpcFixture(() => ({ data: { messages, hasMore: false }, error: null }));
    await assert.rejects(f.fetchLiveSyntheticMessagePage(peer, 'owner', options), /Could not load messages/);
  });
  await test('Microsecond ordering remains intact within the same millisecond', () => {
    const a = { ...row(2), createdAt: '2026-09-25T10:00:00.123455+00:00' };
    const page = history.requireSyntheticHistoryPage({ messages: [row(1), a], hasMore: false }, 'owner', peer, 200);
    assert.deepEqual(Array.from(page.rows, message => message.id), [uid(2), uid(1)]);
  });
  await test('Synthetic shared metadata accepts the SQL text contract, but not arrays', () => {
    const message = { ...row(1), sharedEntityType: 'event', sharedEntityId: uid(8), sharedEntityMeta: 'Oslo, Norway' };
    assert.equal(history.requireSyntheticHistoryRows([message], 'owner', peer, 200)[0].sharedEntityMeta, 'Oslo, Norway');
    assert.throws(() => history.requireSyntheticHistoryRows([{ ...message, sharedEntityMeta: [] }], 'owner', peer, 200));
  });
  await test('An exactly full but complete page has no fabricated older cursor', async () => {
    const f = rpcFixture(() => ({ data: { messages: rows(200), hasMore: false }, error: null }));
    const api = messagePagesFixture(f.fetchLiveMessages, f.fetchLiveSyntheticMessagePage);
    assert.equal((await api.fetchMessageHistoryPage('owner', peer, true, true)).nextCursor, undefined);
  });
  await test('Account changes before legacy fallback prevent a second read', async () => {
    const f = legacy(50, { step(name, state, change) { if (name === 'rpc') change('other'); } });
    await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.calls.filter(call => call.name === 'rpc').length, 1);
  });
  await test('Leaving the screen during legacy fallback rejects the response', async () => {
    let current = true, calls = 0;
    const f = legacy(50, { step(name) { if (name === 'rpc' && ++calls === 2) current = false; }, isCurrent: () => current });
    await assert.rejects(f.run()); assert.equal(calls, 2); assert.equal(f.state.listeners.size, 0);
  });
  console.log(JSON.stringify({ checks: results.length, passed: results.filter(r => r.status === 'PASS').length, failures: results.filter(r => r.status === 'FAIL') }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
