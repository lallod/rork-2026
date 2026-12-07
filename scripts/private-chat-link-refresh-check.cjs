const assert = require('node:assert/strict');
const path = require('node:path');
const { evaluate, variableInitializer, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { fixture } = require('./message-history-account-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');

// Keep the installed query client's browser scheduling and the actual screen intervals.
global.window = {};
const { QueryClient, InfiniteQueryObserver, QueryObserver } = require(require.resolve('@tanstack/query-core', {
  paths: [path.resolve(__dirname, '../rork-2026-main/expo')],
}));
const chat = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const queryKeys = loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys;
const results = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, timeout = 2000) {
  const start = Date.now();
  while (!predicate() && Date.now() - start < timeout) await delay(20);
  assert(predicate(), `Expected state was not reached within ${timeout}ms`);
}
async function test(name, run) {
  const start = Date.now();
  try { await run(); results.push({ name, status: 'PASS', durationMs: Date.now() - start }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack, durationMs: Date.now() - start }); }
}
function expression(name, globals) {
  const { node, source } = variableInitializer(chat, name);
  return evaluate(`module.exports = ${node.getText(source)};`, chat, { globals });
}
function createClient() {
  const { node, source } = variableInitializer('rork-2026-main/expo/app/_layout.tsx', 'queryClient');
  assert(ts.isNewExpression(node));
  return evaluate(`module.exports = ${node.getText(source)};`, source.fileName, { globals: { QueryClient } });
}
function setup({ count = 1, step } = {}) {
  const state = { signings: 0, denied: false, active: true, focused: true, ended: false, reads: 0 };
  const conversation = '00000000-0000-4000-8000-000000000001';
  const backend = fixture({
    isCurrent: () => state.active && state.focused && !state.ended,
    step,
    transform(name, rows, { filters }) {
      if (name.startsWith('members-')) return rows.map(row => ({ ...row, conversation_id: conversation }));
      if (name === 'message_read_receipts') return [];
      if (name === 'media_assets') return [{ id: 'asset', bucket: 'message-media', storage_path: 'owner/image.jpg' }];
      if (name !== 'messages') return rows;
      state.reads++;
      const older = filters.some(row => row[0] === 'or');
      const start = older ? 1 : Math.max(1, count - 199);
      const end = older ? count - 200 : count;
      return Array.from({ length: end - start + 1 }, (_, index) => {
        const number = start + index;
        return { ...rows[0], conversation_id: conversation,
          id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
          created_at: new Date(Date.UTC(2026, 9, 16, 0, 0, number)).toISOString() };
      }).reverse();
    },
    signReply({ token, bucket, ttl }) {
      assert.equal(token, 'token-owner');
      assert.equal(bucket, 'message-media');
      assert.equal(ttl, 3600);
      state.signings++;
      return state.denied ? { data: null, error: Error('Fixture storage access denied') }
        : { data: { signedUrl: `https://media.test/image?revision=${state.signings}` }, error: null };
    },
  });
  const pages = messagePagesFixture(backend.fetchLiveMessages);
  const client = createClient();
  const fullHistoryRefreshStartedAt = { current: 0 };
  let observer, headObserver;
  const current = () => state.active && state.focused && !state.ended;
  const globals = () => ({ ...pages, queryClient: client, queryKeys,
    liveCurrentUserId: 'owner', liveRecipientId: 'peer', isSyntheticConversation: false,
    isSupabaseAuthEnabled: () => true, isMessageCurrent: current, isLiveMode: true,
    isCurrentUserLoading: false, hasResolvedRecipient: true, isFocused: state.focused,
    messageForeground: { active: state.active }, endedChatBlocked: state.ended, fullHistoryRefreshStartedAt,
  });
  const options = () => expression('liveMessagePagesQuery', { ...globals(), useInfiniteQuery: value => value });
  observer = new InfiniteQueryObserver(client, options());
  client.mount();
  const unsubscribe = observer.subscribe(() => {});
  const rows = () => pages.flattenMessagePages(observer.getCurrentResult().data);
  const visibleRows = () => expression('messages', {
    useMemo: fn => fn(), hasResolvedRecipient: true,
    historyQuery: { isError: observer.getCurrentResult().isError || Boolean(headObserver?.getCurrentResult().isError) },
    dataSourceMode: 'live', liveMessagesQuery: { data: rows() }, liveCurrentUserId: 'owner',
    mapLiveMessageToChat: row => row, localFallbackMessages: [], localMessagesQuery: { data: [] },
  });
  const startHead = () => {
    const options = expression('liveMessageHeadQuery', { ...globals(), useQuery: value => value,
      liveMessagePagesQuery: observer.getCurrentResult() });
    headObserver = new QueryObserver(client, options);
    headObserver.subscribe(() => {});
  };
  return { state, backend, client, observer, pages, rows, visibleRows, startHead,
    update: () => observer.setOptions(options()),
    close() { unsubscribe(); headObserver?.destroy(); observer.destroy(); client.unmount(); client.clear(); },
  };
}
async function withSetup(options, run) {
  const f = setup(options);
  try {
    await until(() => f.observer.getCurrentResult().isSuccess || f.observer.getCurrentResult().isError);
    if (f.observer.getCurrentResult().isError) throw f.observer.getCurrentResult().error;
    await run(f);
  }
  finally { f.close(); }
}

async function main() {
  await test('Open thread automatically replaces the signed image URI without manual refresh', () => withSetup({}, async f => {
    const initial = f.visibleRows()[0].mediaUri;
    const options = f.observer.options;
    assert.equal(options.refetchInterval(f.observer.getCurrentQuery()), 5000);
    await until(() => f.visibleRows()[0]?.mediaUri !== initial, 6500);
    assert.match(f.visibleRows()[0].mediaUri, /revision=2$/);
    assert.equal(f.visibleRows().length, 1);
    assert.equal(f.backend.state.listeners.size, 0);
  }));
  await test('Older loaded messages receive new links from automatic full-history refresh', () => withSetup({ count: 201 }, async f => {
    await f.observer.fetchNextPage();
    assert.equal(f.rows().length, 201);
    assert.equal(f.observer.getCurrentResult().data.pages.length, 2);
    const oldest = f.rows()[0].mediaUri;
    const newest = f.rows().at(-1).mediaUri;
    f.startHead();
    await until(() => f.rows().at(-1).mediaUri !== newest);
    assert.equal(f.rows()[0].mediaUri, oldest, 'Head-only refresh must not pretend to refresh old images');
    const interval = f.observer.options.refetchInterval(f.observer.getCurrentQuery());
    assert(interval > 0 && interval <= 60000);
    await until(() => f.rows()[0]?.mediaUri !== oldest, 62500);
    assert.equal(f.rows().length, 201);
    assert.equal(new Set(f.rows().map(row => row.id)).size, 201);
    assert.equal(f.visibleRows().length, 201);
  }));
  await test('Denied renewal hides cached image rows, stops polling, and explicit retry recovers without duplication', () => withSetup({}, async f => {
    const initial = f.visibleRows()[0].mediaUri;
    f.state.denied = true;
    await until(() => f.observer.getCurrentResult().isError, 7000);
    assert.equal(f.rows()[0].mediaUri, initial, 'Query cache may preserve data, but it must not be visible');
    assert.equal(f.visibleRows().length, 0);
    assert.equal(f.observer.options.refetchInterval(f.observer.getCurrentQuery()), false);
    assert.equal(f.observer.options.retry, false);
    const attempts = f.state.signings;
    await delay(5500);
    assert.equal(f.state.signings, attempts, 'Do not keep retrying denied private access');
    f.state.denied = false;
    await f.observer.refetch();
    assert.equal(f.visibleRows().length, 1);
    assert.notEqual(f.visibleRows()[0].mediaUri, initial);
  }));
  for (const key of ['active', 'focused']) {
    await test(`${key}: pause stops private media requests and resume renews automatically`, () => withSetup({}, async f => {
      const initial = f.visibleRows()[0].mediaUri;
      f.state[key] = false; f.update();
      const calls = f.state.signings;
      await delay(5500);
      assert.equal(f.state.signings, calls);
      f.state[key] = true; f.update();
      await until(() => f.visibleRows()[0]?.mediaUri !== initial);
    }));
  }
  await test('Ended chat disables the automatic history query', () => withSetup({}, async f => {
    f.state.ended = true; f.update();
    assert.equal(f.observer.options.enabled, false);
    const calls = f.state.signings;
    await delay(5500);
    assert.equal(f.state.signings, calls);
  }));
  await test('Account change during signing rejects renewal and the screen hides the old result', async () => {
    let switchNow = false;
    await withSetup({ step(name, state, change) { if (name === 'sign' && switchNow) change('other'); } }, async f => {
      switchNow = true;
      await f.observer.refetch();
      assert.equal(f.observer.getCurrentResult().isError, true);
      assert.equal(f.visibleRows().length, 0);
      assert.equal(f.backend.state.listeners.size, 0);
      assert.equal(f.client.getQueryData(f.pages.messagePagesKey('other', 'peer', false)), undefined);
    });
  });
  const passed = results.every(row => row.status === 'PASS');
  console.log(JSON.stringify({ status: passed ? 'PASS' : 'FAIL', total: results.length,
    scope: 'Actual screen query options, installed query observers, account-scoped message/media readers and visible-message selector. In-memory transport, real unshortened timers; not a rendered screen, staging signing, native acceptance or a cached-image erasure test.', results }, null, 2));
  if (!passed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
