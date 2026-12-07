const assert = require('node:assert/strict');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const { textCallback, story } = require('./message-send-foreground-check.cjs');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { QueryClient, QueryObserver } = require('../rork-2026-main/expo/node_modules/@tanstack/react-query');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const localKey = ['message-conversations', 'local', 'owner'];
async function main() {
  for (const kind of ['text', 'image', 'voice']) for (const outcome of ['ok', 'write-failed', 'departed', 'cache-sync-failed', 'cache-async-failed', 'confirm-failed']) {
    await test(`${kind} inbox handoff ${outcome}`, async () => {
      let stored = false;
      const refreshes = [], f = screen({ live: false });
      f.globals.appendLocalChatMessage = async () => {
        if (outcome === 'write-failed') throw Error('Write failed');
        stored = true;
        if (outcome === 'departed') f.state.current = false;
      };
      f.globals.queryClient.invalidateQueries = ({ queryKey }) => {
        assert.ok(stored, 'Inbox must only refresh after storage'); refreshes.push(Array.from(queryKey));
        if (outcome === 'cache-sync-failed') throw Error('Cache failed');
        return outcome === 'cache-async-failed' ? Promise.reject(Error('Cache failed')) : Promise.resolve();
      };
      if (outcome === 'confirm-failed') f.globals.localSendAttempts.current.confirm = async () => { throw Error('Receipt failed'); };
      if (kind === 'text') await textCallback(f)();
      else await callback('appendDraftAttachment', f.globals)(kind, 'Message', 'file:///media');
      await Promise.resolve();
      assert.deepEqual(refreshes, ['write-failed', 'departed'].includes(outcome) ? [] : [localKey]);
      if (outcome.startsWith('cache-') || outcome === 'ok') { assert.equal(f.state.notices.length, 0); assert.equal(f.state.scrolls, 1); }
    });
  }
  for (const live of [false, true]) for (const outcome of ['ok', 'cache-sync-failed', 'cache-async-failed', 'departed']) {
    await test(`Story inbox handoff ${live ? 'live' : 'local'} ${outcome}`, async () => {
      const refreshes = [], f = await story(live, { step(state) { if (outcome === 'departed') state.current = false; } });
      f.globals.queryClient.invalidateQueries = ({ queryKey }) => {
        assert.ok(f.state.sends.length, 'Reply must be stored before refresh'); refreshes.push(Array.from(queryKey));
        if (outcome === 'cache-sync-failed') throw Error('Cache failed');
        return outcome === 'cache-async-failed' ? Promise.reject(Error('Cache failed')) : Promise.resolve();
      };
      await f.render()(); await Promise.resolve();
      assert.deepEqual(refreshes, outcome === 'departed' ? [] : [['message-conversations', live ? 'live' : 'local', 'owner']]);
      if (outcome !== 'departed') assert.ok(f.state.notices.includes(live ? 'Reply sent' : 'Reply sent to chat'));
    });
  }
  for (const departed of [false, true]) await test(`Saved local retry refreshes only original local inbox: departed=${departed}`, async () => {
    const f = screen({ live: false }), keys = [];
    Object.assign(f.globals, {
      localRecoveryQuery: { data: [{ id: 'saved', text: 'Saved text' }], isError: false },
      setRecoveringLocalMessage() {},
      appendLocalChatMessage: async () => { if (departed) f.state.current = false; },
    });
    f.globals.localSendAttempts.current.retryUnbound = async (_owner, _peer, row, write) => { await write(row); return true; };
    f.globals.queryClient.invalidateQueries = async ({ queryKey }) => { keys.push(Array.from(queryKey)); };
    await callback('retrySavedLocalMessage', f.globals)();
    assert.equal(keys.some(key => JSON.stringify(key) === JSON.stringify(localKey)), !departed);
    assert.ok(!keys.some(key => key[0] === 'conversations' || key[1] === 'live'));
    if (departed) assert.equal(keys.length, 0);
  });
  await test('Returning to mounted local inbox reloads persisted conversation once', async () => {
    const file = 'rork-2026-main/expo/app/(tabs)/messages/index.tsx';
    const { node, source } = variableInitializer(file, 'localConversationsQuery');
    let reads = 0, rows = [];
    const options = focused => evaluate(`module.exports = (${node.arguments[0].getText(source)});`, file, { globals: {
      liveCurrentUserId: 'owner', dataSourceMode: 'local', isFocused: focused,
      fetchLocalChatThreads: async owner => { assert.equal(owner, 'owner'); reads++; return rows; },
    } });
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const observer = new QueryObserver(client, options(true));
    const unsubscribe = observer.subscribe(() => {});
    try {
      await observer.refetch(); assert.deepEqual(observer.getCurrentResult().data, []);
      observer.setOptions(options(false)); rows = [{ recipientId: 'peer', messages: [{ id: 'new' }] }];
      const before = reads;
      await client.invalidateQueries({ queryKey: localKey }); assert.equal(reads, before);
      observer.setOptions(options(true));
      for (let attempt = 0; attempt < 10 && observer.getCurrentResult().isFetching; attempt++) await new Promise(resolve => setImmediate(resolve));
      assert.equal(reads, before + 1);
      assert.equal(observer.getCurrentResult().data[0].messages[0].id, 'new');
      assert.equal(client.getQueryData(['message-conversations', 'local', 'other']), undefined);
    } finally { unsubscribe(); client.clear(); }
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
