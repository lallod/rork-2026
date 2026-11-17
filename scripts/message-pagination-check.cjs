const assert = require('node:assert/strict');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { fixture } = require('./message-history-account-check.cjs');
const root = 'rork-2026-main/expo/';
const history = loadSource(root + 'lib/messages/messageHistory.ts', { imports: { '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts') } });
const keys = loadSource(root + 'lib/api/queryKeys.ts');
const loadPages = fetchLiveMessages => loadSource(root + 'lib/messages/messagePages.ts', { imports: {
  '@/lib/api/social': { fetchLiveMessages }, '@/lib/api/queryKeys': keys, './messageHistory': history,
} });
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const conversation = uid(9999), time = '2026-09-25T10:00:00.123456+00:00';
const row = n => ({ id: uid(n), conversation_id: conversation, sender_id: 'peer', body: `Message ${n}`, created_at: time, message_type: 'text' });
function transport(options = {}) {
  const all = Array.from({ length: options.count ?? 451 }, (_, i) => row(i + 1));
  return fixture({ ...options, transform(name, data, details) {
    if (name === 'members-owner' || name === 'members-peer') return [{ conversation_id: conversation }];
    if (name === 'members-conversation') return data.map(member => ({ ...member, conversation_id: conversation }));
    if (name === 'messages') {
      const cursor = details.filters.find(f => f[0] === 'or')?.[1];
      const beforeId = cursor?.match(/id\.lt\.([^,)]+)/)?.[1];
      assert.ok(details.filters.some(f => f[0] === 'order' && f[1] === 'id' && f[2].ascending === false));
      const selected = all.filter(item => !beforeId || item.id < beforeId).slice(-200).reverse();
      return options.rows ? options.rows(selected) : selected;
    }
    if (name === 'message_read_receipts') return [];
    return data;
  } });
}
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function loadAction(globals) {
  const file = root + 'app/(tabs)/messages/chat.tsx';
  const { node, source } = variableInitializer(file, 'loadOlderMessages');
  return evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals });
}
async function main() {
  await test('Native inverted history follows new messages only near the latest edge', () => {
    const file = root + 'app/(tabs)/messages/chat.tsx';
    const { source } = variableInitializer(file, 'newestFirstMessages');
    const lists = [];
    function visit(node) {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'FlatList') lists.push(node);
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(lists.length, 1);
    const attributes = lists[0].attributes.properties;
    const attribute = name => attributes.find(node => ts.isJsxAttribute(node) && node.name.getText(source) === name);
    assert(attribute('inverted') && !attribute('inverted').initializer);
    assert.equal(attribute('data').initializer.expression.getText(source), 'newestFirstMessages');
    const config = attribute('maintainVisibleContentPosition').initializer.expression.getText(source);
    for (const platform of ['android', 'ios', 'web']) {
      const value = evaluate('module.exports = ' + config, file, { globals: { Platform: { OS: platform } } });
      if (platform === 'web') assert.equal(value, undefined);
      else {
        assert.equal(value.minIndexForVisible, 1);
        assert.equal(value.autoscrollToTopThreshold, 48);
      }
    }
  });
  await test('451 equal-time messages traverse three pages without omissions or duplicates', async () => {
    const f = transport(), pages = loadPages(f.fetchLiveMessages), loaded = [];
    let before;
    do { const page = await pages.fetchMessageHistoryPage('owner', 'peer', false, true, before); loaded.push(page); before = page.nextCursor; } while (before);
    assert.deepEqual(loaded.map(page => page.messages.length), [200, 200, 51]);
    const flat = pages.flattenMessagePages({ pages: loaded, pageParams: [] });
    assert.deepEqual(Array.from(flat, message => message.id), Array.from({ length: 451 }, (_, i) => uid(i + 1)));
    assert.equal(f.state.calls.filter(call => call.name === 'members-owner').length, 1);
    assert.equal(f.state.calls.filter(call => call.name === 'members-conversation').length, 3);
    assert.equal(f.state.listeners.size, 0);
  });
  await test('An exact-size final page terminates on one empty page', async () => {
    const f = transport({ count: 200 }), pages = loadPages(f.fetchLiveMessages);
    const initial = await pages.fetchMessageHistoryPage('owner', 'peer', false, true);
    const last = await pages.fetchMessageHistoryPage('owner', 'peer', false, true, initial.nextCursor);
    assert.equal(last.messages.length, 0); assert.equal(last.nextCursor, undefined);
  });
  await test('Microseconds, timezone offsets and exact ties order consistently', () => {
    assert.ok(history.compareMessageTimes('2026-09-25T10:00:00.123455Z', time) < 0);
    assert.equal(history.compareMessageTimes('2026-09-25T12:00:00.123456+02:00', time), 0);
    assert.ok(history.compareMessageTimes('2026-09-25T10:00:00.123457Z', time) > 0);
    assert.ok(history.compareMessageTimes('2026-09-25T09:59:59.999999Z', time) < 0);
  });
  await test('Date separators use actual calendar days, without moving the incomplete oldest page boundary', () => {
    const pages = loadPages(async () => []);
    const rows = [{ id: 'a', createdAt: '2026-09-21T12:00:00Z' }, { id: 'b', createdAt: '2026-09-21T12:02:00Z' },
      { id: 'c', createdAt: '2026-09-22T12:00:00Z' }];
    assert.deepEqual(Array.from(pages.messageDayStarts(rows, true).keys()), ['c']);
    assert.deepEqual(Array.from(pages.messageDayStarts(rows, false).keys()), ['a', 'c']);
  });
  await test('Read receipt selection advances in bounded 200-ID batches and excludes other participants/threads', () => {
    const file = root + 'app/(tabs)/messages/chat.tsx';
    const { node, source } = variableInitializer(file, 'unreadLiveMessageIdsKey');
    const messages = Array.from({ length: 451 }, (_, i) => ({ id: uid(i + 1), conversationId: conversation, senderId: 'peer', read: false }));
    messages.push({ id: 'own', conversationId: conversation, senderId: 'owner', read: false }, { id: 'foreign', conversationId: 'other', senderId: 'peer', read: false });
    const select = evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals: {
      isLiveMode: true, activeConversationId: conversation, liveCurrentUserId: 'owner', messages,
      isSupabaseAuthEnabled: () => true, isSameLiveUserId: (a, b) => a === b,
    } });
    const batches = [];
    for (let key; (key = select());) {
      const ids = JSON.parse(key); batches.push(ids.length);
      for (const message of messages) if (ids.includes(message.id)) message.read = true;
    }
    assert.deepEqual(batches, [200, 200, 51]);
    assert.equal(messages.at(-1).read, false); assert.equal(messages.at(-2).read, false);
  });
  const cursor = { id: uid(252), createdAt: time, conversationId: conversation };
  for (const patch of [{ id: 'x),id.gt.0' }, { id: uid(1).toUpperCase() + ' ' }, { conversationId: 'other' }, { createdAt: 'now()' }, { createdAt: time + ',id.gt.0' }, { createdAt: '' }]) {
    await test(`Invalid cursor rejected before credentials/read: ${JSON.stringify(patch)}`, async () => {
      const f = transport(); await assert.rejects(f.fetchLiveMessages('peer', 'owner', false, { before: { ...cursor, ...patch } }), /Could not load messages/);
      assert.equal(f.state.calls.length, 0);
    });
  }
  for (const invalid of [{ id: cursor.id }, { id: uid(999) }, { created_at: '2026-09-25T10:00:00.123457Z' }, { conversation_id: uid(555) }, { sender_id: 'foreign' }]) {
    await test(`Older page rejects crossed boundary before private-media hydration: ${JSON.stringify(invalid)}`, async () => {
      const f = transport({ rows: rows => [{ ...rows[0], ...invalid }] });
      await assert.rejects(f.fetchLiveMessages('peer', 'owner', false, { before: cursor }), /Could not load messages/);
      assert.ok(!f.state.calls.some(call => ['media_assets', 'message_read_receipts', 'sign'].includes(call.name)));
    });
  }
  for (const phase of ['members-conversation', 'messages', 'message_read_receipts']) {
    await test(`Older read rejects account departure during ${phase}`, async () => {
      const f = transport({ step(name, state, change) { if (name === phase) change('other'); } });
      await assert.rejects(f.fetchLiveMessages('peer', 'owner', false, { before: cursor }), /Not signed in/);
      assert.equal(f.state.listeners.size, 0);
    });
    await test(`Older read rejects foreground departure during ${phase}`, async () => {
      let current = true;
      const f = transport({ step(name) { if (name === phase) current = false; } });
      await assert.rejects(f.fetchLiveMessages('peer', 'owner', false, { before: cursor, isCurrent: () => current }), /Not signed in/);
    });
  }
  await test('The 161st membership remains reachable with bounded keyset batches', async () => {
    const memberships = Array.from({ length: 161 }, (_, i) => uid(i + 1));
    const target = memberships.at(-1);
    const f = fixture({ transform(name, data, { filters } = {}) {
      if (name === 'members-owner') {
        const after = filters.find(f => f[0] === 'gt')?.[2];
        return memberships.filter(id => !after || id > after).slice(0, 80).map(conversation_id => ({ conversation_id }));
      }
      if (name === 'members-peer') return filters.find(f => f[0] === 'in')[2].includes(target) ? [{ conversation_id: target }] : [];
      if (name === 'members-conversation') return data.map(row => ({ ...row, conversation_id: target }));
      if (name === 'messages') return [{ ...row(1), conversation_id: target }];
      if (name === 'message_read_receipts') return [];
      return data;
    } });
    assert.equal((await f.run())[0].conversationId, target);
    assert.equal(f.state.calls.filter(call => call.name === 'members-owner').length, 3);
    assert.ok(f.state.calls.filter(call => call.name === 'members-owner').every(call => call.details.filters.some(f => f[0] === 'limit' && f[1] === 80)));
  });
  await test('Non-advancing membership results fail instead of looping', async () => {
    const f = fixture({ transform(name, data) {
      if (name === 'members-owner') return Array.from({ length: 80 }, (_, i) => ({ conversation_id: uid(i + 1) }));
      if (name === 'members-peer') return [];
      return data;
    } });
    await assert.rejects(f.run(), /Could not load messages/);
    assert.equal(f.state.calls.filter(call => call.name === 'members-owner').length, 2);
  });
  await test('A missing API page transport cannot silently report complete history', async () => {
    const pages = loadPages(async () => Array.from({ length: 200 }, (_, i) => ({ ...row(i), createdAt: time, conversationId: conversation })));
    await assert.rejects(pages.fetchMessageHistoryPage('owner', 'peer', true, false));
  });
  await test('Report target filter rejects a server reply containing other messages', async () => {
    const f = transport();
    await assert.rejects(f.fetchLiveConversationMessages(conversation, 'owner', uid(1)), /Could not load messages/);
    const call = f.state.calls.find(call => call.name === 'messages');
    assert.ok(call.details.filters.some(filter => filter[0] === 'eq' && filter[1] === 'id' && filter[2] === uid(1)));
    assert.ok(!f.state.calls.some(call => call.name === 'message_read_receipts'));
  });
  await test('Reporting a message outside the newest 200 resolves the exact owned-conversation row', async () => {
    const f = transport({ rows: () => [row(1)] });
    const result = await f.fetchLiveConversationMessages(conversation, 'owner', uid(1));
    assert.deepEqual(Array.from(result, message => message.id), [uid(1)]);
    const names = f.state.calls.map(call => call.name);
    assert.ok(names.indexOf('members-conversation') < names.indexOf('messages'));
  });
  const { QueryClient } = require(require.resolve('@tanstack/query-core', { paths: [path.resolve(root)] }));
  await test('Confirmed sends update only existing owned pages without changing cursors or page params', () => {
    const client = new QueryClient(), pages = loadPages(async () => []);
    const key = pages.messagePagesKey('owner', 'peer', false), other = pages.messagePagesKey('other', 'peer', false);
    const initial = { pages: [{ messages: [{ id: uid(2), createdAt: time }], nextCursor: cursor }, { messages: [{ id: uid(1), createdAt: time }] }], pageParams: [undefined, cursor] };
    client.setQueryData(key, initial); client.setQueryData(other, initial);
    pages.cachePagedMessage(client, 'owner', 'peer', { id: uid(3), createdAt: time });
    pages.cachePagedMessage(client, 'owner', 'peer', { id: uid(3), createdAt: time });
    const next = client.getQueryData(key);
    assert.deepEqual(Array.from(pages.flattenMessagePages(next), row => row.id), [uid(1), uid(2), uid(3)]);
    assert.deepEqual(next.pageParams, initial.pageParams); assert.equal(next.pages[0].nextCursor, cursor);
    assert.deepEqual(client.getQueryData(other), initial);
    pages.cachePagedMessage(client, 'owner', 'absent', { id: 'new', createdAt: time });
    assert.equal(client.getQueryData(pages.messagePagesKey('owner', 'absent', false)), undefined);
    client.clear();
  });
  await test('Receipt patches preserve page boundaries and unrelated messages/accounts', () => {
    const client = new QueryClient(), pages = loadPages(async () => []), key = pages.messagePagesKey('owner', 'peer', false);
    client.setQueryData(key, { pages: [{ messages: [{ id: 'a', conversationId: conversation, read: false }, { id: 'b', conversationId: 'other', read: false }] }], pageParams: [undefined] });
    pages.cachePagedReadReceipts(client, 'owner', 'peer', new Set(['a', 'b']), conversation);
    assert.deepEqual(Array.from(client.getQueryData(key).pages[0].messages, row => row.read), [true, false]);
    client.clear();
  });
  for (const outcome of ['success', 'error', 'empty', 'departed', 'throw']) await test(`Actual load-more callback: duplicate guard and ${outcome}`, async () => {
    let resolve, current = true, calls = 0;
    const pending = new Promise(yes => { resolve = yes; });
    const globals = { isMessageCurrent: () => current, historyPagePending: { current: false },
      liveMessagePagesQuery: { isFetching: false, hasNextPage: true, data: { pages: [{}] }, fetchNextPage: async config => {
        assert.equal(config.cancelRefetch, false); calls++; await pending;
        if (outcome === 'throw') throw Error('Lost response');
        return { isError: outcome === 'error', data: { pages: [{ messages: outcome === 'empty' ? [] : [row(1)] }] } };
      } },
    };
    const action = loadAction(globals), first = action(); await action(); assert.equal(calls, 1);
    if (outcome === 'departed') current = false;
    resolve(); await first; assert.equal(globals.historyPagePending.current, false);
  });
  for (const key of ['isFetching', 'hasNextPage', 'isCurrent']) await test(`Actual load-more callback does not start with ${key} guard`, async () => {
    let calls = 0;
    await loadAction({ isMessageCurrent: () => key !== 'isCurrent', historyPagePending: { current: false }, liveMessagePagesQuery: {
      isFetching: key === 'isFetching', hasNextPage: key !== 'hasNextPage', fetchNextPage() { calls++; },
    } })(); assert.equal(calls, 0);
  });
  const failures = results.filter(result => result.status !== 'PASS');
  console.log(JSON.stringify({ total: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
