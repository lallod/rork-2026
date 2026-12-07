const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { QueryClient } = require(path.resolve(__dirname, '../rork-2026-main/expo/node_modules/@tanstack/react-query'));
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { screen, callback, declaration } = require('./chat-image-account-safety-check.cjs');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const root = 'rork-2026-main/expo/';
const { messageStorageFixture, threadKey: storageKey } = require('./lib/local-message-storage-fixture.cjs');
const results = [];
const row = (id, text = id) => ({ id, text, senderId: 'me', timestamp: '12:00', read: false, type: 'text' });
const thread = (owner, peer, messages) => ({ userId: owner, recipientId: peer, messages, updatedAt: '2026-09-22T12:00:00Z' });
function fixture(raw) {
  const memory = new Map(raw === undefined ? [] : [[storageKey, raw]]);
  const state = { failure: null, hook: null, writes: 0, afterWrite: false };
  const storage = {
      getAllKeys: async () => [...memory.keys()],
      getItem: async key => { await state.hook?.('read'); if (state.failure === 'read') throw Error('storage'); return memory.get(key) ?? null; },
      setItem: async (key, value) => { await state.hook?.('write'); if (state.failure === 'write') throw Error('storage'); memory.set(key, value); state.writes++; if (state.afterWrite) throw Error('acknowledgement'); },
  };
  const api = loadSource(root + 'lib/messages/localThreads.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/messages/localMessageStorage': messageStorageFixture(storage),
    '@/lib/dev/localQaArtifacts': loadSource(root + 'lib/dev/localQaArtifacts.ts'),
    '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
  } });
  return { api, memory, state };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function receiptScreen(options = {}) {
  const file = root + 'app/(tabs)/messages/chat.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes('markLocalChatMessagesRead(')) effect = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(effect);
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  const state = { current: true, foreground: options.foreground !== false, calls: [], invalidations: [],
    rows: [{ ...row('m|1'), senderId: 'peer' }, { ...row('later'), senderId: 'peer' }] };
  const run = evaluate('module.exports = ' + effect.getText(source), file, { globals: {
    isLiveMode: Boolean(options.live), isFocused: options.focused !== false, liveCurrentUserId: 'owner', localThreadRecipientId: 'peer',
    unreadLocalMessageIdsKey: options.empty ? '' : '["m|1"]',
    safetyAccount: { isCurrent: () => state.current }, messageForeground: { isCurrent: () => state.foreground },
    markLocalChatMessagesRead: (...args) => { state.calls.push(args); return promise; },
    queryKeys: { messages: { localThread: (...args) => ['thread', ...args] } },
    queryClient: { setQueryData(key, updater) { assert.deepEqual(Array.from(key), ['thread', 'owner', 'peer']); state.rows = updater(state.rows); },
      invalidateQueries({ queryKey }) { state.invalidations.push(Array.from(queryKey)); return Promise.resolve(); } },
  } });
  const cleanup = run();
  return { state, cleanup, async settle(ids, error) { if (error) reject(error); else resolve(ids); await promise.catch(() => {}); await Promise.resolve(); } };
}
async function main() {
  const incoming = id => ({ ...row(id), senderId: 'peer' });
  const seeded = () => [
    { ...thread('owner', 'peer', [incoming('first'), incoming('later'), row('sent'), { ...row('owner-alias'), senderId: 'uowner' }]), extra: 'keep' },
    thread('other', 'peer', [incoming('first')]), thread('owner', 'elsewhere', [incoming('first')]),
  ];
  await test('Local receipts change only requested incoming messages in the exact thread', async () => {
    const original = seeded(), f = fixture(JSON.stringify(original));
    const confirmed = await f.api.markLocalChatMessagesRead('owner', 'peer', ['first', 'first', 'sent', 'owner-alias', 'unknown'], () => true);
    assert.deepEqual(Array.from(confirmed), ['first']);
    const expected = seeded(); expected[0].messages[0].read = true;
    assert.deepEqual(JSON.parse(f.memory.get(storageKey)), expected);
  });
  await test('Already persisted local receipts acknowledge without another write', async () => {
    const original = seeded(); original[0].messages[0].read = true;
    const f = fixture(JSON.stringify(original));
    assert.deepEqual(Array.from(await f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true)), ['first']);
    assert.equal(f.state.writes, 0);
  });
  await test('Missing local thread is not invented by reading', async () => {
    const f = fixture(); assert.equal((await f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true)).length, 0);
    assert.equal(f.state.writes, 0); assert.equal(f.memory.has(storageKey), false);
  });
  await test('Local receipt request IDs are copied before queueing', async () => {
    const f = fixture(JSON.stringify(seeded())), ids = ['first'];
    const pending = f.api.markLocalChatMessagesRead('owner', 'peer', ids, () => true); ids.push('later');
    assert.deepEqual(Array.from(await pending), ['first']);
    assert.equal(JSON.parse(f.memory.get(storageKey))[0].messages[1].read, false);
  });
  for (const order of ['send-first', 'read-first']) await test(`Local read/send queue preserves both operations: ${order}`, async () => {
    const f = fixture(JSON.stringify(seeded()));
    const send = () => f.api.appendLocalChatMessage('owner', 'peer', incoming('new'));
    const read = () => f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true);
    await Promise.all(order === 'send-first' ? [send(), read()] : [read(), send()]);
    const saved = await f.api.fetchLocalChatMessages('owner', 'peer');
    assert.equal(saved.find(item => item.id === 'first').read, true);
    assert.equal(saved.find(item => item.id === 'new').read, false);
    assert.equal(saved.length, 5);
  });
  for (const phase of ['before', 'read', 'write']) await test(`Local receipt rejects stale account/foreground at ${phase}`, async () => {
    const raw = JSON.stringify(seeded()), f = fixture(raw); let current = phase !== 'before';
    f.state.hook = point => { if (phase === point) current = false; };
    await assert.rejects(f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => current), /account is unavailable/);
    assert.equal(f.state.writes, phase === 'write' ? 1 : 0);
    if (phase !== 'write') assert.equal(f.memory.get(storageKey), raw);
  });
  for (const phase of ['read', 'write', 'acknowledgement']) await test(`Local receipt ${phase} failure never fabricates confirmation`, async () => {
    const raw = JSON.stringify(seeded()), f = fixture(raw);
    if (phase === 'acknowledgement') f.state.afterWrite = true; else f.state.failure = phase;
    await assert.rejects(f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true));
    if (phase !== 'acknowledgement') assert.equal(f.memory.get(storageKey), raw);
    f.state.afterWrite = false; f.state.failure = null;
    assert.deepEqual(Array.from(await f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true)), ['first']);
    assert.equal(f.state.writes, 1);
  });
  for (const raw of ['{bad', '{}', '[{}]']) await test(`Local receipt preserves unreadable history ${raw}`, async () => {
    const f = fixture(raw); await assert.rejects(f.api.markLocalChatMessagesRead('owner', 'peer', ['first'], () => true), /Nothing was deleted/);
    assert.equal(f.state.writes, 0); assert.equal(f.memory.get(storageKey), raw);
  });
  for (const ids of [[null], [''], [' first'], {}]) await test(`Local receipt rejects invalid request IDs ${JSON.stringify(ids)}`, async () => {
    const f = fixture(JSON.stringify(seeded())); await assert.rejects(f.api.markLocalChatMessagesRead('owner', 'peer', ids, () => true)); assert.equal(f.state.writes, 0);
  });
  await test('Local receipt screen updates only confirmed IDs, including IDs containing separators', async () => {
    const f = receiptScreen(); assert.deepEqual(Array.from(f.state.calls[0][2]), ['m|1']);
    await f.settle(['m|1', 'later']); assert.deepEqual(f.state.rows.map(item => item.read), [true, false]);
    assert.deepEqual(f.state.invalidations, [['message-conversations', 'local', 'owner']]);
  });
  for (const departure of ['cleanup', 'account', 'foreground', 'failure', 'empty']) await test(`Local receipt screen ignores ${departure}`, async () => {
    const f = receiptScreen(); if (departure === 'cleanup') f.cleanup(); if (departure === 'account') f.state.current = false; if (departure === 'foreground') f.state.foreground = false;
    await f.settle(departure === 'empty' ? [] : ['m|1'], departure === 'failure' ? Error('Failed') : null);
    assert.deepEqual(f.state.rows.map(item => item.read), [false, false]); assert.equal(f.state.invalidations.length, 0);
  });
  for (const options of [{ live: true }, { focused: false }, { foreground: false }, { empty: true }]) await test(`Local receipt screen guard ${JSON.stringify(options)}`, async () => {
    const f = receiptScreen(options); assert.equal(f.state.calls.length, 0); await f.settle([]);
  });
  for (const mode of ['same thread', 'different recipients', 'different owners']) await test(`Concurrent writes preserve ${mode}`, async () => {
    const f = fixture();
    await Promise.all(Array.from({ length: 30 }, (_, i) => f.api.appendLocalChatMessage(
      mode === 'different owners' ? `owner-${i}` : 'owner', mode === 'different recipients' ? `peer-${i}` : 'peer', row(`m-${i}`))));
    const saved = JSON.parse(f.memory.get(storageKey));
    assert.equal(saved.reduce((count, item) => count + item.messages.length, 0), 30);
    assert.equal(saved.length, mode === 'same thread' ? 1 : 30);
  });
  await test('Queued read observes a preceding write', async () => {
    const f = fixture();
    const write = f.api.appendLocalChatMessage('owner', 'peer', row('first'));
    const read = f.api.fetchLocalChatMessages('owner', 'peer');
    await write; assert.equal((await read)[0].id, 'first');
  });
  await test('Conversation list observes pending writes and isolates owners', async () => {
    const f = fixture();
    const first = f.api.appendLocalChatMessage('owner', 'peer', row('first'));
    const second = f.api.appendLocalChatMessage('other', 'peer', row('second'));
    const read = f.api.fetchLocalChatThreads('owner');
    await first; await second;
    assert.equal((await read).length, 1); assert.equal((await read)[0].messages[0].id, 'first');
  });
  for (const failure of ['read', 'write']) await test(`Storage ${failure} failure does not poison later operations`, async () => {
    const f = fixture(); f.state.failure = failure;
    await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('failed')));
    f.state.failure = null;
    await f.api.appendLocalChatMessage('owner', 'peer', row('saved'));
    assert.equal((await f.api.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  for (const raw of ['', '{bad', 'null', '{}', '[{}]', JSON.stringify([thread('owner', 'peer', [row('good')]), {}]),
    JSON.stringify([thread('owner', 'peer', [row('one')]), thread('owner', 'peer', [row('two')])])]) {
    await test(`Preserve malformed/ambiguous record ${raw}`, async () => {
      const f = fixture(raw);
      await assert.rejects(f.api.fetchLocalChatMessages('owner', 'peer'), /Nothing was deleted/);
      await assert.rejects(f.api.fetchLocalChatThreads('owner'), /Nothing was deleted/);
      await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('new')), /Nothing was deleted/);
      assert.equal(f.memory.get(storageKey), raw); assert.equal(f.state.writes, 0);
    });
  }
  await test('Caller mutation cannot alter queued message or fallback', async () => {
    const f = fixture(), pending = row('pending'), fallback = row('fallback');
    const write = f.api.appendLocalChatMessage('owner', 'peer', pending, [fallback]);
    pending.text = 'changed'; fallback.text = 'changed';
    await write;
    const saved = await f.api.fetchLocalChatMessages('owner', 'peer');
    assert.equal(saved[0].text, 'fallback'); assert.equal(saved[1].text, 'pending');
  });
  await test('Lost acknowledgement can retry same ID without duplicate', async () => {
    const f = fixture(); f.state.afterWrite = true;
    await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('fixed')));
    f.state.afterWrite = false;
    await f.api.appendLocalChatMessage('owner', 'peer', row('fixed'));
    assert.equal((await f.api.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  await test('Invalid incoming message cannot corrupt readable data', async () => {
    const raw = JSON.stringify([thread('owner', 'peer', [row('saved')])]), f = fixture(raw);
    await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', { ...row('bad'), text: null }));
    assert.equal(f.memory.get(storageKey), raw);
  });
  await test('Confirmed retry does not reorder messages or reset read state', async () => {
    const first = { ...row('first'), read: true }, last = row('last');
    const raw = JSON.stringify([thread('owner', 'peer', [first, last])]), f = fixture(raw);
    const messages = await f.api.appendLocalChatMessage('owner', 'peer', row('first'));
    assert.equal(messages[0].id, 'first'); assert.equal(messages[0].read, true);
    assert.equal(f.state.writes, 0); assert.equal(f.memory.get(storageKey), raw);
  });
  await test('Reused message ID with different content never overwrites history', async () => {
    const raw = JSON.stringify([thread('owner', 'peer', [row('first')])]), f = fixture(raw);
    await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('first', 'changed')), /Nothing was deleted/);
    assert.equal(f.memory.get(storageKey), raw); assert.equal(f.state.writes, 0);
  });
  await test('Separator-containing identifiers do not alias another thread', async () => {
    const f = fixture();
    await f.api.appendLocalChatMessage('a::b', 'c', row('first'));
    await f.api.appendLocalChatMessage('a', 'b::c', row('second'));
    assert.equal((await f.api.fetchLocalChatMessages('a::b', 'c'))[0].id, 'first');
    assert.equal((await f.api.fetchLocalChatMessages('a', 'b::c'))[0].id, 'second');
  });
  for (const kind of ['text', 'image', 'voice']) for (const replace of [false, true]) await test(`${kind} rollback preserves newer cache rows, replacement=${replace}`, async () => {
    const f = screen({ live: false }), cache = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ['owner', 'peer'], original = row('old'), newest = row('newest');
    cache.setQueryData(key, [original]);
    Object.assign(f.globals, {
      queryClient: cache, inputText: 'Draft', isSendingMessage: false, sendPending: { current: false },
      setIsSendingMessage() {}, setInputText() { throw Error('Failed send cleared draft'); }, clearSentComposerContext() {}, sendScale: {}, USE_NATIVE_DRIVER: false,
      Animated: { sequence: () => ({ start() {} }), timing() {} },
      createLocalMessage: () => row('attempt'),
      appendLocalChatMessage: async () => {
        cache.setQueryData(key, current => [...current.map(item => replace && item.id === 'attempt' ? { ...item, text: 'confirmed elsewhere' } : item), newest]);
        throw Error('Storage failed');
      },
    });
    if (kind === 'text') await callback('handleSend', f.globals)();
    else assert.equal(await callback('appendDraftAttachment', f.globals)(kind, kind, 'file:///media'), false);
    const saved = cache.getQueryData(key);
    assert.ok(saved.some(item => item.id === 'old')); assert.ok(saved.some(item => item.id === 'newest'));
    assert.equal(saved.some(item => item.id === 'attempt'), replace);
    assert.equal(f.state.notices.length, 1); cache.clear();
  });
  await test('Local chat IDs do not depend on clock resolution', () => {
    let next = 0;
    const create = declaration(root + 'app/(tabs)/messages/chat.tsx', 'createLocalMessage', {
      Crypto: { randomUUID: () => `uuid-${++next}` }, formatMessageTime: () => '12:00',
    });
    const ids = Array.from({ length: 100 }, () => create('Text').id);
    assert.equal(new Set(ids).size, 100); assert.ok(ids.every(id => id.startsWith('local-uuid-')));
  });
  await test('Story reply merges stored snapshot without removing a newer optimistic message', async () => {
    const cache = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }), key = ['owner', 'peer'];
    const storage = storyReplyFixture(), saved = await storage.draft('local', 'Reply');
    storage.state.step = () => cache.setQueryData(key, [newer]);
    const newer = row('newer'); let captured;
    const { node, source } = variableInitializer(root + 'app/story-viewer.tsx', 'handleReply');
    const run = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'reply.ts', { globals: {
      replyAccount: { isCurrent: () => true }, replyPending: { current: null }, isReplyFocused: true,
      isReplyCurrent: () => true, isReplyReady: true, isLiveMode: false, replyDraft: saved.model, replyScope: saved.address.scope, setReplyRecoveryRevision() {},
      currentStory: { id: 'story' }, isSyntheticStory: false,
      isSendingReply: false, replyText: 'Reply', hasReplyRecipient: true, liveCurrentUserId: 'owner', liveStoryUserId: 'peer', dataSourceMode: 'local',
      setIsSendingReply() {}, setIsReplyInputFocused() {}, setReplyText() {}, showSentReply() {}, replyInputRef: { current: null },
      sendStoryReply: async target => { const result = await storage.api.sendStoryReply(target); captured = result.local[0]; return result; },
      queryClient: cache, queryKeys: { messages: { localThread: () => key } },
    } });
    await run(); assert.match(captured.id, /^local-story-reply-[0-9a-f-]{36}$/); assert.equal(saved.model.getSnapshot().text, '');
    assert.equal(cache.getQueryData(key).length, 2); assert.equal(cache.getQueryData(key)[1].id, 'newer'); cache.clear();
  });
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual local storage/callback code and QueryClient; injected storage, one runtime; not native or backend acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture, row, thread, storageKey };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
