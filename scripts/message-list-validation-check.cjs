const assert = require('node:assert/strict');
const { fixture, row, thread, storageKey } = require('./local-chat-storage-safety-check.cjs');
const { evaluate, variableInitializer, loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const inbox = root + 'app/(tabs)/messages/index.tsx';
const chat = root + 'app/(tabs)/messages/chat.tsx';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function initializer(file, name, globals) {
  const { node, source } = variableInitializer(file, name);
  return evaluate(`module.exports = ${node.getText(source)}`, file, { globals: { useMemo: run => run(), useCallback: run => run, ...globals } });
}
async function preserve(raw) {
  const f = fixture(raw);
  await assert.rejects(f.api.fetchLocalChatMessages('owner', 'peer'), /Nothing was deleted/);
  await assert.rejects(f.api.fetchLocalChatThreads('owner'), /Nothing was deleted/);
  await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('new')), /Nothing was deleted/);
  assert.equal(f.state.writes, 0);
  assert.equal(f.memory.get(storageKey), raw);
}
async function main() {
  const badFields = {
    id: ['', ' ', ' padded'], senderId: ['', '\n', 'peer '], timestamp: ['', ' \t', null],
    text: [null, 42], read: [null, 'true'], type: ['video', null],
    conversationId: ['', ' padded', 7], replyTo: ['', null],
    sharedEventId: ['', null], sharedServiceId: ['', null], sharedProfileId: ['', null], sharedPostId: ['', null],
    mediaUri: [4], sharedEventName: [4], sharedProfileImage: [false],
  };
  for (const [field, values] of Object.entries(badFields)) for (const value of values) {
    await test(`Malformed ${field}=${JSON.stringify(value)} preserves full storage`, () => preserve(JSON.stringify([
      thread('other-owner', 'peer', [row('untouched')]), thread('owner', 'peer', [{ ...row('saved'), [field]: value }]),
    ])));
  }
  for (const field of ['userId', 'recipientId']) for (const value of ['', ' ', ' padded', null]) {
    await test(`Malformed thread ${field}=${JSON.stringify(value)} is preserved`, () => preserve(JSON.stringify([
      { ...thread('owner', 'peer', [row('saved')]), [field]: value },
    ])));
  }
  for (const updatedAt of ['', 'invalid', '123', '2026-99-25T12:00:00Z', null]) {
    await test(`Unsortable updatedAt=${JSON.stringify(updatedAt)} is preserved`, () => preserve(JSON.stringify([
      { ...thread('owner', 'peer', [row('saved')]), updatedAt },
    ])));
  }
  for (const duplicate of [row('saved'), { ...row('saved'), text: 'different' }, { ...row('saved'), read: true },
    { ...row('saved'), text: 'Playwright smoke hidden row' }]) {
    await test(`Duplicate ID is not silently discarded: ${JSON.stringify(duplicate)}`, () => preserve(JSON.stringify([
      thread('owner', 'peer', [row('saved'), duplicate]),
    ])));
  }
  await test('Same message IDs in separate conversations remain valid', async () => {
    const f = fixture(JSON.stringify([thread('owner', 'peer', [row('same')]), thread('owner', 'other', [row('same')])]));
    assert.equal((await f.api.fetchLocalChatThreads('owner')).length, 2);
  });
  await test('Storage failures remain recoverable without replacement', async () => {
    const raw = JSON.stringify([thread('owner', 'peer', [row('saved')])]), f = fixture(raw);
    f.state.failure = 'read'; await assert.rejects(f.api.fetchLocalChatMessages('owner', 'peer'));
    assert.equal(f.memory.get(storageKey), raw); f.state.failure = null;
    assert.equal((await f.api.fetchLocalChatMessages('owner', 'peer'))[0].id, 'saved');
  });
  await test('Hidden QA rows and unknown metadata survive an unrelated append', async () => {
    const hidden = { ...row('qa-row', 'Playwright smoke hidden row'), futureField: { retained: true } };
    const original = { ...thread('owner', 'peer', [hidden, row('visible')]), futureThreadField: { version: 7 } };
    const other = thread('someone-else', 'peer', [row('other')]);
    const f = fixture(JSON.stringify([original, other]));
    assert.equal((await f.api.fetchLocalChatMessages('owner', 'peer')).length, 1);
    const displayed = await f.api.appendLocalChatMessage('owner', 'peer', row('new'));
    assert.deepEqual(Array.from(displayed, item => item.id), ['visible', 'new']);
    const saved = JSON.parse(f.memory.get(storageKey));
    assert.deepEqual(saved[0].messages, [hidden, row('visible'), row('new')]);
    assert.deepEqual(saved[0].futureThreadField, original.futureThreadField); assert.deepEqual(saved[1], other);
  });
  await test('A hidden-row ID cannot be reused to overwrite its content', async () => {
    const raw = JSON.stringify([thread('owner', 'peer', [row('same', 'Playwright smoke hidden row')])]);
    const f = fixture(raw);
    await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('same', 'ordinary text')), /Nothing was deleted/);
    assert.equal(f.memory.get(storageKey), raw);
  });
  await test('Filtered incoming QA message causes no empty-thread write', async () => {
    const f = fixture(); assert.equal((await f.api.appendLocalChatMessage('owner', 'peer', row('qa', 'Playwright smoke test'))).length, 0);
    assert.equal(f.state.writes, 0); assert.equal(f.memory.has(storageKey), false);
  });
  for (const fallback of [[row('same'), row('same')], [{ ...row('bad'), senderId: '' }], null]) {
    await test(`Invalid fallback cannot become readable or persisted history: ${JSON.stringify(fallback)}`, async () => {
      const f = fixture(); await assert.rejects(f.api.fetchLocalChatMessages('owner', 'peer', fallback));
      await assert.rejects(f.api.appendLocalChatMessage('owner', 'peer', row('new'), fallback));
      assert.equal(f.state.writes, 0);
    });
  }
  for (const owner of ['', ' owner']) await test(`Invalid caller owner=${JSON.stringify(owner)} cannot read or write`, async () => {
    const f = fixture(); await assert.rejects(f.api.fetchLocalChatThreads(owner));
    await assert.rejects(f.api.fetchLocalChatMessages(owner, 'peer'));
    await assert.rejects(f.api.appendLocalChatMessage(owner, 'peer', row('new'))); assert.equal(f.state.writes, 0);
  });
  await test('Fallback read snapshots caller data before queue wait', async () => {
    const f = fixture(), fallback = [row('old')];
    const read = f.api.fetchLocalChatMessages('owner', 'peer', fallback); fallback[0].text = 'changed'; fallback.push(row('added'));
    const saved = await read; assert.equal(saved.length, 1); assert.equal(saved[0].text, 'old');
  });
  for (const timestamp of ['12:05 PM', '١٢:٠٥', '12:05', '۱۲:۰۵']) await test(`Legacy display time retained: ${timestamp}`, async () => {
    const f = fixture(); await f.api.appendLocalChatMessage('owner', 'peer', { ...row('saved'), timestamp });
    assert.equal((await f.api.fetchLocalChatMessages('owner', 'peer'))[0].timestamp, timestamp);
  });
  await test('Same-ID fallback retry preserves read state and order', async () => {
    const f = fixture(), fallback = [{ ...row('first'), read: true }, row('last')];
    const saved = await f.api.appendLocalChatMessage('owner', 'peer', row('first'), fallback);
    assert.deepEqual(Array.from(saved, item => item.id), ['first', 'last']); assert.equal(saved[0].read, true);
  });
  await test('Inbox uses actual local time and excludes outgoing me messages from unread', () => {
    const rows = [row('mine'), { ...row('incoming'), senderId: 'peer', timestamp: '09:17' }];
    const value = initializer(inbox, 'localConversations', { profiles: [], liveCurrentUserId: 'owner',
      localConversationsQuery: { data: [thread('owner', 'peer', rows)] },
      language: 'en', timeZone: undefined, ...loadSource(root + 'lib/messages/messageTime.ts', { imports: { '@/lib/i18n': { formatAppTime: () => { throw new Error('Legacy time must not be parsed'); } } } }),
      ...loadSource(root + 'lib/api/userIds.ts'),
    });
    assert.equal(value[0].lastMessageTime, '09:17'); assert.equal(value[0].unreadCount, 1);
  });
  for (const dataSourceMode of ['local', 'live']) await test(`${dataSourceMode} history error hides cached rows`, () => {
    const value = initializer(chat, 'messages', { hasResolvedRecipient: true, historyQuery: { isError: true }, dataSourceMode,
      liveCurrentUserId: 'owner', liveMessagesQuery: { data: [row('stale')] }, localMessagesQuery: { data: [row('stale')] }, localFallbackMessages: [],
    });
    assert.equal(value.length, 0);
    const conversations = initializer(inbox, 'conversations', { conversationsQuery: { isError: true }, dataSourceMode,
      liveConversationsQuery: { data: ['stale'] }, localConversations: ['stale'],
    });
    assert.equal(conversations.length, 0);
  });
  for (const isLiveMode of [false, true]) await test(`Refresh reads the active inbox sources: live=${isLiveMode}`, async () => {
    const calls = [], state = [];
    const queries = Object.fromEntries(['liveConversationsQuery', 'liveMatchesQuery', 'localConversationsQuery', 'localMessageRequestsQuery', 'messageRequestsQuery']
      .map(name => [name, { refetch: async () => { calls.push(name); } }]));
    initializer(inbox, 'handleRefresh', { isLiveMode, setRefreshing: value => state.push(value), ...queries })();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls.sort(), (isLiveMode ? ['liveConversationsQuery', 'liveMatchesQuery', 'messageRequestsQuery'] : ['localConversationsQuery', 'localMessageRequestsQuery']).sort());
    assert.deepEqual(state, [true, false]);
  });
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual local storage and message-screen expressions; injected storage. No backend/native acceptance or pagination claim.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
