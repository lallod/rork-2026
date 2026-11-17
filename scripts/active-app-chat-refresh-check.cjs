const assert = require('node:assert/strict');
const path = require('node:path');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');

// QueryObserver must use its browser timer behavior, not the Node/server default.
global.window = {};
const { QueryClient, QueryObserver, InfiniteQueryObserver } = require(require.resolve('@tanstack/query-core', {
  paths: [path.resolve(__dirname, '../rork-2026-main/expo')],
}));
const layout = 'rork-2026-main/expo/app/_layout.tsx';
const screens = [
  ['thread', 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx', 'liveMessagePagesQuery'],
  ['conversations', 'rork-2026-main/expo/app/(tabs)/messages/index.tsx', 'liveConversationsQuery'],
];

function createClient() {
  const { node, source } = variableInitializer(layout, 'queryClient');
  assert.ok(ts.isNewExpression(node) && node.expression.getText(source) === 'QueryClient');
  return evaluate(`module.exports = ${node.getText(source)};`, layout, { globals: { QueryClient } });
}

function queryOptions(file, variable, backend) {
  const { node, source } = variableInitializer(file, variable);
  assert.ok(ts.isCallExpression(node) && ['useQuery', 'useInfiniteQuery'].includes(node.expression.getText(source)));
  assert.equal(node.arguments.length, 1);
  const fetchData = async () => [{ id: 'fixture-message', revision: backend.revision }];
  return evaluate(`module.exports = ${node.arguments[0].getText(source)};`, file, {
    globals: {
      queryKeys: { messages: { thread: (owner, peer) => ['thread', owner, peer], conversations: (owner) => ['conversations', owner] } },
      liveCurrentUserId: 'fixture-owner', liveRecipientId: 'fixture-peer',
      isLiveMode: true, isCurrentUserLoading: false, hasResolvedRecipient: true,
      isFocused: true, messageForeground: { active: true }, endedChatBlocked: false,
      isSyntheticConversation: false, fetchLiveMessages: fetchData, fetchLiveConversations: fetchData,
      messagePagesKey: (owner, peer) => ['thread', owner, peer, 'pages'], isSupabaseAuthEnabled: () => true,
      isMessageCurrent: () => true, fetchMessageHistoryPage: async () => ({ messages: await fetchData() }),
      messageHeadKey: (owner, peer) => ['thread', owner, peer, 'latest-refresh'], queryClient: { getQueryState: () => undefined },
      messageHistoryRefreshInterval: messagePagesFixture().messageHistoryRefreshInterval, fullHistoryRefreshStartedAt: { current: 0 },
    },
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, timeout) {
  const start = Date.now();
  while (!predicate() && Date.now() - start < timeout) await delay(10);
  return predicate();
}

async function observe(file, variable, control = false) {
  const backend = { revision: 0 };
  const client = createClient();
  const options = queryOptions(file, variable, backend);
  if (control) options.refetchInterval = 20;
  const paged = variable === 'liveMessagePagesQuery';
  const observer = new (paged ? InfiniteQueryObserver : QueryObserver)(client, options);
  const currentRows = () => paged ? observer.getCurrentResult().data?.pages[0]?.messages : observer.getCurrentResult().data;
  client.mount();
  const unsubscribe = observer.subscribe(() => {});
  try {
    assert.equal(await waitFor(() => currentRows()?.[0]?.revision === 0, 1000), true, 'Initial load');
    backend.revision = 1;
    const intervalOption = observer.options.refetchInterval;
    const interval = typeof intervalOption === 'function' ? intervalOption(observer.getCurrentQuery()) : intervalOption;
    const scheduled = typeof interval === 'number' && interval > 0 && interval <= 15_000;
    const received = await waitFor(() => currentRows()?.[0]?.revision === 1, scheduled ? interval + 1000 : 100);
    await observer.refetch();
    assert.equal(currentRows()[0].revision, 1, 'Manual refresh must see the simulated incoming message');
    return { receivedAutomatically: received, intervalMs: typeof interval === 'number' ? interval : null, manualRefreshWorks: true };
  } finally {
    unsubscribe();
    observer.destroy();
    client.unmount();
    client.clear();
  }
}

async function main() {
  const results = [];
  for (const [name, file, variable] of screens) {
    const control = await observe(file, variable, true);
    assert.equal(control.receivedAutomatically, true, `Timer positive control for ${name}`);
    const actual = await observe(file, variable);
    results.push({ name, file, ...actual, status: actual.receivedAutomatically ? 'PASS' : 'FINDING' });
  }
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, scope: 'Actual screen query options and QueryObserver with an in-memory backend; not a rendered screen or live two-device test', results }, null, 2));
  if (!ok) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
