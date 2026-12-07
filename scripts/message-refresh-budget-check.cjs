const assert = require('node:assert/strict');
const path = require('node:path');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const { QueryClient, InfiniteQueryObserver } = require(require.resolve('@tanstack/query-core', {
  paths: [path.resolve(__dirname, '../rork-2026-main/expo')],
}));
const api = messagePagesFixture();
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const time = '2026-09-25T10:00:00.123456+00:00';
const row = n => ({ id: uid(n), createdAt: time, conversationId: uid(9999), senderId: 'peer', text: `Message ${n}`, type: 'text', read: false });
const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => row(from + i));
const cursor = message => ({ id: message.id, createdAt: message.createdAt, conversationId: message.conversationId });
function data(messages, hasMore = false) {
  const pages = [], pageParams = [];
  for (let end = messages.length; end > 0; end -= 200) {
    const block = messages.slice(Math.max(0, end - 200), end);
    pageParams.push(pages.at(-1)?.nextCursor);
    pages.push({ messages: block, nextCursor: end > 200 || hasMore ? cursor(block[0]) : undefined });
  }
  return { pages, pageParams };
}
const head = messages => ({ messages, nextCursor: messages.length === 200 ? cursor(messages[0]) : undefined });
const ids = value => Array.from(api.flattenMessagePages(value), message => message.id);
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function screenOptions(variable, overrides = {}) {
  const { node, source } = variableInitializer(file, variable);
  return evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals: {
    ...api, queryClient: new QueryClient(), fullHistoryRefreshStartedAt: { current: Date.now() },
    liveCurrentUserId: 'owner', liveRecipientId: 'peer', isSyntheticConversation: false,
    isLiveMode: true, isCurrentUserLoading: false, hasResolvedRecipient: true, isFocused: true, endedChatBlocked: false,
    messageForeground: { active: true }, isSupabaseAuthEnabled: () => true, isMessageCurrent: () => true,
    liveMessagePagesQuery: { isSuccess: true, isFetching: false, data: data(rows(1, 451)) },
    ...overrides,
  } });
}
async function withClient(run) { const client = new QueryClient(); try { await run(client); } finally { client.clear(); } }

async function main() {
  await test('Recent changes reconcile 451 loaded messages, preserving old rows and removing deleted recent rows', () => {
    const previous = data(rows(1, 451));
    const fresh = rows(252, 452).filter(message => message.id !== uid(400));
    fresh.find(message => message.id === uid(401)).read = true;
    const next = api.mergeMessageHistoryHead(previous, head(fresh));
    assert.deepEqual(ids(next), rows(1, 452).filter(message => message.id !== uid(400)).map(message => message.id));
    assert.equal(api.flattenMessagePages(next).find(message => message.id === uid(401)).read, true);
    assert.deepEqual(Array.from(next.pages, page => page.messages.length), [200, 200, 51]);
    assert.equal(next.pages.at(-1).nextCursor, undefined);
    assert.equal(previous.pages[0].messages.find(message => message.id === uid(401)).read, false);
  });
  await test('Rebuilt page parameters remain aligned; unfinished history retains an older cursor', () => {
    const next = api.mergeMessageHistoryHead(data(rows(52, 451), true), head(rows(253, 452)));
    assert.equal(next.pageParams[0], undefined);
    next.pages.slice(1).forEach((page, index) => assert.deepEqual(next.pageParams[index + 1], next.pages[index].nextCursor));
    assert.equal(next.pages.at(-1).nextCursor.id, uid(52));
  });
  for (const size of [0, 1, 199]) await test(`Complete latest window of ${size} rows removes stale historical rows`, () => {
    const next = api.mergeMessageHistoryHead(data(rows(1, 451)), head(rows(1, size)));
    assert.deepEqual(ids(next), rows(1, size).map(message => message.id));
    assert.equal(next.pages.length, 1); assert.equal(next.pages[0].nextCursor, undefined);
  });
  await test('200 non-overlapping new rows fail rather than hiding a missing middle range', () => {
    const previous = data(rows(1, 451));
    assert.throws(() => api.mergeMessageHistoryHead(previous, head(rows(452, 651))), /Could not load messages/);
    assert.equal(ids(previous).length, 451);
  });
  for (const change of ['time', 'conversation']) await test(`Changed ${change} for a cached identity fails closed`, () => {
    const fresh = rows(252, 451);
    if (change === 'time') fresh[0].createdAt = '2026-09-25T10:00:00.123455+00:00';
    else fresh[0].conversationId = uid(9998);
    assert.throws(() => api.mergeMessageHistoryHead(data(rows(1, 451)), head(fresh)), /Could not load messages/);
  });
  await test('Microsecond boundary keeps the preceding microsecond exactly once', () => {
    const previous = data(rows(1, 451));
    previous.pages[1].messages.at(-1).createdAt = '2026-09-25T10:00:00.123455+00:00';
    const next = api.mergeMessageHistoryHead(previous, head(rows(252, 451)));
    assert.equal(ids(next).length, 451); assert.equal(new Set(ids(next)).size, 451);
  });
  for (const count of [451, 20000]) await test(`${count} cached messages require one 200-row head request, not one per loaded page`, () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, count)));
    let calls = 0;
    const transport = messagePagesFixture(async (peer, owner, synthetic, options) => {
      calls++; assert.equal(owner, 'owner'); assert.equal(peer, 'peer'); assert.equal(synthetic, false);
      assert.equal(options.before, undefined); assert.equal(options.isCurrent(), true); return rows(count - 198, count + 1);
    });
    assert.equal(await transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => true), true);
    assert.equal(calls, 1); assert.equal(ids(client.getQueryData(key)).length, count + 1);
  }));
  for (const mutation of ['send', 'receipt', 'older-page', 'replacement', 'removed']) await test(`In-flight ${mutation} cannot be overwritten by a head response`, () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(52, 451), true));
    let release;
    const transport = messagePagesFixture(() => new Promise(resolve => { release = resolve; }));
    const pending = transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => true);
    if (mutation === 'send') api.cachePagedMessage(client, 'owner', 'peer', row(500));
    if (mutation === 'receipt') api.cachePagedReadReceipts(client, 'owner', 'peer', new Set([uid(400)]));
    if (mutation === 'older-page') client.setQueryData(key, data(rows(1, 451)));
    if (mutation === 'replacement') client.setQueryData(key, data(rows(1, 450)));
    if (mutation === 'removed') client.removeQueries({ queryKey: key, exact: true });
    const changed = client.getQueryData(key); release(rows(253, 452));
    assert.equal(await pending, false); assert.equal(client.getQueryData(key), changed);
  }));
  await test('Departure during a head read rejects without writing to either account', () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, 451)));
    const previous = client.getQueryData(key); let current = true;
    const transport = messagePagesFixture(async () => { current = false; return rows(253, 452); });
    await assert.rejects(transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => current), /Could not load messages/);
    assert.equal(client.getQueryData(key), previous); assert.equal(client.getQueryData(api.messagePagesKey('other', 'peer', false)), undefined);
  }));
  for (const cause of ['inactive', 'no-cache', 'fetching']) await test(`Head read does not dispatch when ${cause}`, () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false);
    if (cause !== 'no-cache') client.setQueryData(key, data(rows(1, 451)));
    if (cause === 'fetching') client.isFetching = () => 1;
    const transport = messagePagesFixture(async () => { throw Error('Unexpected dispatch'); });
    assert.equal(await transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => cause !== 'inactive'), false);
  }));
  await test('A full refresh started during a head read wins even before it changes data', () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, 451)));
    const previous = client.getQueryData(key);
    const transport = messagePagesFixture(async () => { client.isFetching = () => 1; return rows(253, 452); });
    assert.equal(await transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => true), false);
    assert.equal(client.getQueryData(key), previous);
  }));
  await test('Transport errors preserve the cache and remain errors', () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, 451)));
    const previous = client.getQueryData(key);
    const transport = messagePagesFixture(async () => { throw Error('Offline'); });
    await assert.rejects(transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => true), /Offline/);
    assert.equal(client.getQueryData(key), previous);
  }));
  for (const during of [false, true]) await test(`An older-page error cannot be silently cleared by a head poll; in-flight=${during}`, () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, 451)));
    const previous = client.getQueryData(key);
    const failHistory = () => client.fetchQuery({ queryKey: key, queryFn: () => { throw Error('Older page failed'); }, retry: false }).catch(() => {});
    let calls = 0;
    const transport = messagePagesFixture(async () => { calls++; if (during) await failHistory(); return rows(253, 452); });
    if (!during) await failHistory();
    assert.equal(await transport.refreshMessageHistoryHead(client, 'owner', 'peer', () => true), false);
    assert.equal(calls, during ? 1 : 0); assert.equal(client.getQueryData(key), previous);
    assert.equal(client.getQueryState(key).status, 'error');
  }));
  await test('Older full-history revalidation cannot be postponed by frequent head cache updates', () => {
    assert.equal(api.messageHistoryRefreshInterval(1, 1000, 59000), 5000);
    assert.equal(api.messageHistoryRefreshInterval(3, 1000, 1000), 60000);
    assert.equal(api.messageHistoryRefreshInterval(3, 1000, 56000), 5000);
    assert.equal(api.messageHistoryRefreshInterval(3, 1000, 61000), 1000);
    assert.equal(api.messageHistoryRefreshInterval(3, 1000, 80000), 1000);
    assert.equal(api.messageHistoryRefreshInterval(3, 1000, 0), 60000);
  });
  for (const overrides of [{ isFocused: false }, { messageForeground: { active: false } }, { isLiveMode: false },
    { isCurrentUserLoading: true }, { hasResolvedRecipient: false }, { liveCurrentUserId: '' }, { endedChatBlocked: true },
    { liveMessagePagesQuery: { isSuccess: false } }, { liveMessagePagesQuery: { isSuccess: true, isFetching: true } },
    { liveMessagePagesQuery: { isSuccess: true, data: data(rows(1, 200)) } }]) {
    await test(`Actual head-query guard: ${Object.keys(overrides)[0]} (${overrides.liveMessagePagesQuery?.data ? 'one page' : 'unavailable'})`, () => {
      assert.equal(Boolean(screenOptions('liveMessageHeadQuery', overrides).enabled), false);
    });
  }
  await test('Ended conversations cannot restart full-history loading', () => {
    assert.equal(screenOptions('liveMessagePagesQuery', { endedChatBlocked: true }).enabled, false);
  });
  await test('Actual head polling is five seconds, but stops on errors and never retries blindly', () => {
    const options = screenOptions('liveMessageHeadQuery'); assert.equal(options.enabled, true);
    assert.equal(options.refetchInterval({ state: { status: 'success' } }), 5000);
    assert.equal(options.refetchInterval({ state: { status: 'error' } }), false); assert.equal(options.retry, false);
  });
  await test('Synthetic history uses its own head cache and can refresh while older pages are loaded', () => {
    const options = screenOptions('liveMessageHeadQuery', { isSyntheticConversation: true });
    assert.equal(options.enabled, true);
    assert.deepEqual(options.queryKey, api.messageHeadKey('owner', 'peer', true));
    assert.notDeepEqual(options.queryKey, api.messageHeadKey('owner', 'peer', false));
  });
  await test('Actual full-history polling also stops when the latest-message query fails', () => withClient(async client => {
    const key = api.messageHeadKey('owner', 'peer');
    await client.fetchQuery({ queryKey: key, queryFn: () => { throw Error('Denied'); }, retry: false }).catch(() => {});
    const options = screenOptions('liveMessagePagesQuery', { queryClient: client });
    assert.equal(options.refetchInterval({ state: { status: 'success', data: data(rows(1, 451)) } }), false);
  }));
  await test('Real infinite-query full refresh still removes a deleted old message', () => withClient(async client => {
    const key = api.messagePagesKey('owner', 'peer', false); client.setQueryData(key, data(rows(1, 451)));
    const remote = rows(1, 452).filter(message => message.id !== uid(20));
    const transport = messagePagesFixture(async (peer, owner, synthetic, options) => remote.filter(message => !options.before || message.id < options.before.id).slice(-200));
    const options = screenOptions('liveMessagePagesQuery', { queryClient: client, ...transport });
    const observer = new InfiniteQueryObserver(client, { ...options, enabled: false });
    try {
      const result = await observer.refetch(); assert.equal(result.isError, false);
      assert.deepEqual(ids(result.data), remote.map(message => message.id));
    } finally { observer.destroy(); }
  }));
  console.log(JSON.stringify({ total: results.length, status: results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL', results }, null, 2));
  if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
