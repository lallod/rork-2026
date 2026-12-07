const assert = require('node:assert/strict');
const path = require('node:path');
const { fixture: serverFixture } = require('./api-message-read-safety-check.cjs');
const { fixture: clientFixture } = require('./message-history-account-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { QueryClient } = require(require.resolve('@tanstack/query-core', { paths: [path.resolve('rork-2026-main/expo')] }));
const results = [];
const time = '2026-09-25T10:00:00.123Z';
const id = n => `message-${String(n).padStart(4, '0')}`;
const row = n => ({ id: id(n), createdAt: time, senderId: n % 2 ? 'peer' : 'owner', recipientId: n % 2 ? 'owner' : 'peer', text: `Message ${n}`, type: 'text', read: false });
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function server(options = {}) {
  const f = serverFixture(options);
  f.state.messages = Array.from({ length: options.count ?? 451 }, (_, i) => row(i + 1));
  f.state.messages.push({ ...row(9998), recipientId: 'other' }, { ...row(9999), senderId: 'other' });
  return f;
}
function connected(options = {}) {
  const f = server(options);
  const client = clientFixture({ api: true, ...options, async apiResponse(url) {
    const parsed = new URL(url, 'https://isolated.invalid');
    const response = await f.call('history', {}, 'peer', Object.fromEntries(parsed.searchParams));
    if (response.statusCode !== 200) throw Error(`HTTP ${response.statusCode}`);
    return options.response ? options.response(response.body) : response.body;
  } });
  const pages = messagePagesFixture(undefined, undefined, client.fetchLiveApiMessagePage);
  return { ...f, client, pages };
}
async function main() {
  for (const database of [false, true]) {
    const label = database ? 'Prisma query' : 'demo';
    await test(`${label}: actual client and route traverse 451 equal-time rows without duplicates or read writes`, async () => {
      const f = connected({ database }); const loaded = []; let before;
      do { const page = await f.pages.fetchMessageHistoryPage('owner', 'peer', false, false, before); loaded.push(page); before = page.nextCursor; } while (before);
      assert.deepEqual(loaded.map(page => page.messages.length), [200, 200, 51]);
      assert.deepEqual(Array.from(f.pages.flattenMessagePages({ pages: loaded }), row => row.id), Array.from({ length: 451 }, (_, i) => id(i + 1)));
      assert.equal(f.state.updates, 0); assert.equal(f.state.demoWrites, 0);
      assert.equal(f.state.messages.some(row => row.read), false);
      for (const call of f.state.calls.filter(call => call.table === 'read')) {
        assert.equal(call.query.take, 201);
        assert.deepEqual(JSON.parse(JSON.stringify(call.query.orderBy)), [{ createdAt: 'desc' }, { id: 'desc' }]);
      }
    });
    for (const count of [0, 1, 199, 200, 201, 400]) await test(`${label}: exact hasMore with ${count} rows`, async () => {
      const f = connected({ database, count });
      const page = await f.pages.fetchMessageHistoryPage('owner', 'peer', false, false);
      assert.equal(Boolean(page.nextCursor), count > 200); assert.equal(page.messages.length, Math.min(count, 200));
    });
    await test(`${label}: deleted cursor row and newer insertion cannot skip old rows`, async () => {
      const f = connected({ database }); const page = await f.pages.fetchMessageHistoryPage('owner', 'peer', false, false);
      f.state.messages = f.state.messages.filter(row => row.id !== page.nextCursor.id);
      f.state.messages.push(row(452));
      const older = await f.pages.fetchMessageHistoryPage('owner', 'peer', false, false, page.nextCursor);
      assert.deepEqual(Array.from(older.messages, row => row.id), Array.from({ length: 200 }, (_, i) => id(i + 52)));
    });
    await test(`${label}: report lookup finds only the exact old owned-thread message`, async () => {
      const f = connected({ database });
      assert.deepEqual(Array.from(await f.client.fetchLiveConversationMessages('peer', 'owner', id(1)), row => row.id), [id(1)]);
      for (const missing of [id(9998), id(9999), 'deleted']) assert.equal((await f.client.fetchLiveConversationMessages('peer', 'owner', missing)).length, 0);
    });
    for (const options of [{ block: 'owner' }, { block: 'peer' }, { hidden: true }, { missingUser: 'owner' }, { missingUser: 'peer' }, { unauthenticated: true }]) {
      await test(`${label}: ${JSON.stringify(options)} stops history and exact lookup before message access`, async () => {
        const f = server({ database, ...options });
        for (const query of [{}, { messageId: id(1) }]) assert.equal((await f.call('history', {}, 'peer', query)).statusCode, options.unauthenticated ? 401 : 404);
        assert.ok(!f.state.calls.some(call => call.table === 'read')); assert.equal(f.state.demoWrites, 0);
      });
    }
    for (const query of [{ limit: '0' }, { limit: '201' }, { limit: '1.2' }, { limit: ['2'] }, { beforeId: id(3) },
      { beforeCreatedAt: time }, { beforeId: '', beforeCreatedAt: time }, { beforeId: id(3), beforeCreatedAt: 'now()' },
      { beforeId: id(3), beforeCreatedAt: '2026-02-30T00:00:00.000Z' }, { beforeId: id(3), beforeCreatedAt: time + ',id.gt.0' },
      { messageId: ['x'] }, { messageId: {} }, { messageId: 'a'.repeat(161) }, { messageId: 'x\n' },
      { messageId: id(1), beforeId: id(3), beforeCreatedAt: time }]) {
      await test(`${label}: malformed query denied ${JSON.stringify(query).slice(0, 90)}`, async () => {
        const f = server({ database }); assert.equal((await f.call('history', {}, 'peer', query)).statusCode, 400);
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.demoWrites, 0);
      });
    }
    await test(`${label}: cursor is always intersected with authenticated participants`, async () => {
      const f = server({ database });
      const result = await f.call('history', { userId: 'other' }, 'peer', { userId: 'other', beforeId: id(9999), beforeCreatedAt: time });
      assert.equal(result.body.userId, 'owner'); assert.equal(result.body.data.length, 200);
      assert.ok(result.body.data.every(row => row.senderId !== 'other' && row.recipientId !== 'other'));
    });
  }
  for (const fail of ['user', 'read', 'previews']) await test(`Prisma ${fail} error is not replaced by demo data`, async () => {
    const f = server({ database: true, fail }); assert.equal((await f.call('history')).statusCode, 500); assert.equal(f.state.fallback, 0);
  });
  const before = { id: id(252), createdAt: time, conversationId: 'peer' };
  for (const patch of [{ conversationId: 'other' }, { createdAt: 'now()' }, { createdAt: time.replace('.123', '') }, { id: '' }, { id: 'x'.repeat(161) }]) {
    await test(`Client rejects invalid or foreign cursor before credentials: ${JSON.stringify(patch).slice(0, 90)}`, async () => {
      const f = connected(); await assert.rejects(f.client.fetchLiveApiMessagePage('peer', 'owner', { before: { ...before, ...patch } }));
      assert.equal(f.client.state.calls.length, 0);
    });
  }
  for (const response of [page => ({ data: page.data }), page => ({ ...page, hasMore: 'false' }), page => ({ ...page, userId: 'other' }),
    page => ({ ...page, recipientId: 'other' }), page => ({ ...page, data: [page.data[0]], hasMore: true }),
    page => ({ ...page, data: [{ ...page.data[0], senderId: 'other' }] }),
    page => ({ ...page, data: [{ ...page.data[0], createdAt: '2026-09-25T10:00:00Z' }] }),
    page => ({ ...page, data: [page.data[0], page.data[0]] })]) {
    await test(`Client rejects malformed page ${response.toString()}`, async () => {
      await assert.rejects(connected({ response }).client.fetchLiveApiMessagePage('peer', 'owner'), /Could not load messages/);
    });
  }
  await test('Crossed older boundary and wrong exact target are errors, never successful empty pages', async () => {
    const f = connected({ response: page => ({ ...page, data: [row(452)], hasMore: false }) });
    await assert.rejects(f.client.fetchLiveApiMessagePage('peer', 'owner', { before }), /Could not load messages/);
    await assert.rejects(f.client.fetchLiveConversationMessages('peer', 'owner', id(1)), /Could not load messages/);
  });
  for (const mode of ['latest', 'older', 'exact']) for (const phase of ['capture', 'api-auth', 'api-messages']) for (const departed of ['account', 'foreground']) {
    await test(`${mode} discards ${departed} departure during ${phase}`, async () => {
      let active = true;
      const f = connected({ step(name, state, change) { if (name === phase) { if (departed === 'account') change('other'); else active = false; } } });
      await assert.rejects(f.client.fetchLiveApiMessagePage('peer', 'owner', {
        ...(mode === 'older' ? { before } : mode === 'exact' ? { messageId: id(1) } : {}), isCurrent: () => active,
      }), /Not signed in/);
    });
  }
  await test('API latest-page refresh preserves all 451 old messages and adds the new one', async () => {
    const f = connected(), cache = new QueryClient(); const pages = []; let before;
    try {
      do { const page = await f.pages.fetchMessageHistoryPage('owner', 'peer', false, false, before); pages.push(page); before = page.nextCursor; } while (before);
      const key = f.pages.messagePagesKey('owner', 'peer', false); cache.setQueryData(key, { pages, pageParams: [undefined, pages[0].nextCursor, pages[1].nextCursor] });
      f.state.messages.push(row(452));
      assert.equal(await f.pages.refreshMessageHistoryHead(cache, 'owner', 'peer', () => true, false, false), true);
      assert.equal(f.pages.flattenMessagePages(cache.getQueryData(key)).length, 452);
      assert.equal(f.client.state.calls.filter(call => call.name === 'api-messages').length, 4);
    } finally { cache.clear(); }
  });
  await test('Actual screen enables API head refresh and forwards the API provider', async () => {
    const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
    const { node, source } = variableInitializer(file, 'liveMessageHeadQuery'); let called = false;
    const options = evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals: {
      messageHeadKey: () => [], queryClient: {}, liveCurrentUserId: 'owner', liveRecipientId: 'peer', isSyntheticConversation: false,
      isLiveMode: true, isCurrentUserLoading: false, hasResolvedRecipient: true, isSupabaseAuthEnabled: () => false,
      isFocused: true, messageForeground: { active: true }, liveMessagePagesQuery: { isSuccess: true, isFetching: false, data: { pages: [{}, {}] } },
      isMessageCurrent: () => true, refreshMessageHistoryHead: (...args) => { called = true; assert.equal(args[5], false); },
    } });
    assert.equal(options.enabled, true); await options.queryFn({ signal: { aborted: false } }); assert.equal(called, true);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ total: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
