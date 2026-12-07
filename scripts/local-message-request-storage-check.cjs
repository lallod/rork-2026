const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { QueryClient } = require(path.resolve(__dirname, '../rork-2026-main/expo/node_modules/@tanstack/react-query'));
const root = 'rork-2026-main/expo/';
const { messageStorageFixture, requestKey, threadKey } = require('./lib/local-message-storage-fixture.cjs');
const results = [];
const request = (id = 'first', recipientId = 'owner') => ({ id, recipientId, requesterId: `peer-${id}`, name: 'Member', avatar: '', message: `Hello ${id}`, time: '1h' });
const stored = requests => ({ requests, seededRecipientIds: ['owner'] });
const accepted = row => ({ id: `accepted-${row.id}`, senderId: row.requesterId, text: row.message, timestamp: 'original time', read: true, type: 'text' });
const thread = (row, messages = [accepted(row)]) => ({ userId: row.recipientId, recipientId: row.requesterId, messages, updatedAt: '2026-09-25T10:00:00Z' });
const clean = value => JSON.parse(JSON.stringify(value));

function fixture(raw = JSON.stringify(stored([request()])), existingMemory) {
  const memory = existingMemory ?? new Map(raw === null ? [] : [[requestKey, raw]]);
  const state = { writes: [], reads: [], failure: null, hook: null, current: true, time: 0 };
  const storage = {
    getAllKeys: async () => [...memory.keys()],
    async getItem(key) { state.reads.push(key); await state.hook?.('read', key); if (state.failure === 'read') throw Error('read failed'); return memory.get(key) ?? null; },
    async setItem(key, value) {
      const number = state.writes.filter(item => item.key === key).length + 1;
      await state.hook?.('before-write', key, number);
      const fails = state.failure && state.failure.key === key && state.failure.number === number;
      if (fails && !state.failure.after) throw Error('write failed');
      memory.set(key, value); state.writes.push({ key, number, value });
      await state.hook?.('after-write', key, number);
      if (fails) throw Error('lost acknowledgement');
    },
  };
  const threads = loadSource(root + 'lib/messages/localThreads.ts', { imports: {
    '@/lib/messages/localMessageStorage': messageStorageFixture(storage),
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/dev/localQaArtifacts': loadSource(root + 'lib/dev/localQaArtifacts.ts'),
    '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
  } });
  const api = loadSource(root + 'lib/messages/localRequests.ts', { imports: {
    '@/lib/messages/localMessageStorage': messageStorageFixture(storage),
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/messages/localThreads': threads,
    '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
    '@/lib/i18n': { formatAppTime: () => `time-${++state.time}` },
  } });
  return { api, threads, memory, state, run(row = request(), action = 'accept', user = row.recipientId) {
    return api.resolveLocalMessageRequest(user, row, action, () => state.current);
  }, restart() { return fixture(null, memory); } };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  const badRows = [null, {}, { ...request(), id: 1 }, { ...request(), requesterId: '' }, { ...request(), name: false },
    { ...request(), avatar: {} }, { ...request(), message: [] }, { ...request(), time: 3 }, { ...request(), recipientId: '' },
    { ...request(), resolution: null }, { ...request(), resolution: { action: 'accept', stage: 'prepared' } },
    { ...request(), resolution: { action: 'decline', stage: 'unknown' } },
    { ...request(), resolution: { action: 'decline', stage: 'completed', message: accepted(request()) } },
    { ...request(), resolution: { action: 'accept', stage: 'prepared', message: { ...accepted(request()), text: 'other' } } }];
  const badStores = ['', '{bad', 'null', 'false', '{}', '{"requests":[]}',
    JSON.stringify({ ...stored([]), version: 99 }), JSON.stringify({ ...stored([]), seededRecipientIds: ['owner', 'owner'] }),
    JSON.stringify(stored([request(), request()])), JSON.stringify([request(), {}]),
    ...badRows.map(row => JSON.stringify(stored([request('valid'), row])))];
  for (const [index, raw] of badStores.entries()) await test(`Malformed store ${index} blocks reads and both decisions without writes`, async () => {
    const f = fixture(raw);
    await assert.rejects(f.api.fetchLocalMessageRequests('owner'), /Nothing was deleted/);
    await assert.rejects(f.run(), /Nothing was deleted/);
    await assert.rejects(f.run(request(), 'decline'), /Nothing was deleted/);
    assert.equal(f.memory.get(requestKey), raw); assert.equal(f.state.writes.length, 0);
  });
  for (const shape of ['array', 'object']) await test(`Readable legacy ${shape} migrates only on a decision and preserves other owners/metadata`, async () => {
    const rows = [request(), { ...request('other', 'someone'), extra: { preserved: true } }, { ...request('unowned'), recipientId: undefined }];
    const raw = JSON.stringify(shape === 'array' ? rows : { ...stored(rows), custom: { kept: true } });
    const f = fixture(raw);
    assert.equal((await f.api.fetchLocalMessageRequests('owner')).length, 1); assert.equal(f.memory.get(requestKey), raw);
    await f.run(); const value = JSON.parse(f.memory.get(requestKey));
    assert.equal(value.version, 1); assert.deepEqual(value.requests.slice(1), clean(rows.slice(1)));
    if (shape === 'object') assert.deepEqual(value.custom, { kept: true });
    assert.equal((await f.api.fetchLocalMessageRequests('owner')).length, 0);
  });
  await test('Absent store is empty, not silently seeded', async () => {
    const f = fixture(null); assert.equal((await f.api.fetchLocalMessageRequests('owner')).length, 0);
    await assert.rejects(f.run(), /has changed/); assert.equal(f.state.writes.length, 0);
  });
  for (const id of ['', ' ', null, 5]) await test(`Invalid owner rejected: ${JSON.stringify(id)}`, async () => {
    const f = fixture(); await assert.rejects(f.api.fetchLocalMessageRequests(id)); await assert.rejects(f.run(request(), 'accept', id));
    assert.equal(f.state.reads.length, 0); assert.equal(f.state.writes.length, 0);
  });
  for (const mutation of [{ id: 'missing' }, { requesterId: 'different' }, { message: 'changed' }, { requesterId: 'owner' }]) {
    await test(`Stale/foreign/self selection cannot act: ${JSON.stringify(mutation)}`, async () => {
      const f = fixture(); await assert.rejects(f.run({ ...request(), ...mutation })); assert.equal(f.state.writes.length, 0);
    });
  }
  await test('Concurrent decisions preserve all requests and owners', async () => {
    const rows = Array.from({ length: 24 }, (_, i) => request(`r${i}`, i % 2 ? 'owner' : 'other'));
    const f = fixture(JSON.stringify(stored(rows)));
    await Promise.all(rows.map((row, i) => f.run(row, i % 3 ? 'accept' : 'decline')));
    const value = JSON.parse(f.memory.get(requestKey));
    assert.equal(value.requests.length, 24); assert.ok(value.requests.every(row => row.resolution.stage === 'completed'));
    assert.equal(JSON.parse(f.memory.get(threadKey)).flatMap(row => row.messages).length, 16);
  });
  for (const action of ['accept', 'decline']) await test(`Repeated and opposite decisions cannot reverse ${action}`, async () => {
    const f = fixture(); await Promise.all([f.run(request(), action), f.run(request(), action)]);
    const count = f.state.writes.length; await f.run(request(), action); assert.equal(f.state.writes.length, count);
    await assert.rejects(f.run(request(), action === 'accept' ? 'decline' : 'accept'), /has changed/);
    assert.equal(f.state.writes.length, count);
  });
  await test('Queued read observes completed decision', async () => {
    const f = fixture(); const writing = f.run(); const reading = f.api.fetchLocalMessageRequests('owner');
    await writing; assert.equal((await reading).length, 0);
  });
  await test('Simultaneous opposite decisions cannot both succeed', async () => {
    const f = fixture();
    const results = await Promise.allSettled([f.run(), f.run(request(), 'decline')]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.equal(JSON.parse(f.memory.get(requestKey)).requests[0].resolution.action, 'accept');
    assert.equal(JSON.parse(f.memory.get(threadKey))[0].messages.length, 1);
  });
  await test('Legacy numeric requester identity uses the existing canonical thread', async () => {
    const row = { ...request(), requesterId: '1' }, f = fixture(JSON.stringify(stored([row])));
    const message = { ...accepted(row), senderId: 'u2' };
    f.memory.set(threadKey, JSON.stringify([{ ...thread(row), recipientId: 'u2', messages: [message] }]));
    await f.run(row);
    assert.deepEqual(JSON.parse(f.memory.get(threadKey))[0].messages, [message]);
    assert.equal(f.state.writes.filter(item => item.key === threadKey).length, 0);
  });
  await test('Selection snapshot survives caller mutation while waiting', async () => {
    const f = fixture(), row = request(); const operation = f.run(row); row.id = 'changed'; row.requesterId = 'changed'; row.message = 'changed';
    await operation; assert.equal(JSON.parse(f.memory.get(threadKey))[0].messages[0].text, 'Hello first');
  });
  for (const key of [requestKey, threadKey]) for (const number of key === requestKey ? [1, 2] : [1]) for (const after of [false, true]) {
    await test(`Restart resumes ${key} write ${number}, failure ${after ? 'after' : 'before'} persistence`, async () => {
      const f = fixture(); f.state.failure = { key, number, after };
      await assert.rejects(f.run());
      const savedBefore = JSON.parse(f.memory.get(requestKey));
      const pending = savedBefore.requests[0].resolution;
      const retry = f.restart(); await retry.run();
      const messages = JSON.parse(f.memory.get(threadKey))[0].messages;
      assert.equal(messages.length, 1);
      if (pending?.message) assert.equal(messages[0].timestamp, pending.message.timestamp);
      assert.equal((await retry.api.fetchLocalMessageRequests('owner')).length, 0);
      if (after && key === requestKey && number === 2) assert.equal(retry.state.writes.length, 0);
    });
  }
  for (const after of [false, true]) await test(`Decline resumes interrupted final write, after=${after}`, async () => {
    const f = fixture(); f.state.failure = { key: requestKey, number: 2, after };
    await assert.rejects(f.run(request(), 'decline')); const retry = f.restart();
    await retry.run(request(), 'decline'); assert.equal(f.memory.has(threadKey), false);
    await assert.rejects(retry.run(), /has changed/);
  });
  for (const phase of ['before-read', 'after-request-read', 'after-thread-read', 'after-prepare', 'after-thread-write', 'after-final-write']) {
    await test(`Account/focus departure ${phase} preserves durable recovery and stops later writes`, async () => {
      const f = fixture();
      if (phase === 'before-read') f.state.current = false;
      f.state.hook = (event, key, number) => {
        if ((phase === 'after-request-read' && event === 'read' && key === requestKey)
          || (phase === 'after-thread-read' && event === 'read' && key === threadKey)
          || (phase === 'after-prepare' && event === 'after-write' && key === requestKey && number === 1)
          || (phase === 'after-thread-write' && event === 'after-write' && key === threadKey)
          || (phase === 'after-final-write' && event === 'after-write' && key === requestKey && number === 2)) f.state.current = false;
      };
      await assert.rejects(f.run());
      const counts = { 'before-read': 0, 'after-request-read': 0, 'after-thread-read': 0, 'after-prepare': 1, 'after-thread-write': 2, 'after-final-write': 3 };
      assert.equal(f.state.writes.length, counts[phase]);
      await f.restart().run(); assert.equal(JSON.parse(f.memory.get(threadKey))[0].messages.length, 1);
    });
  }
  await test('A queued thread append checks ownership again after its preceding operation', async () => {
    const f = fixture(); let release; const blocked = new Promise(resolve => { release = resolve; });
    f.state.hook = async (event, key) => { if (event === 'read' && key === threadKey) await blocked; };
    const prior = f.threads.fetchLocalChatMessages('other', 'peer');
    const write = f.threads.appendLocalChatMessage('owner', 'peer', accepted(request()), [], () => f.state.current);
    f.state.current = false; release(); await prior; await assert.rejects(write); assert.equal(f.state.writes.length, 0);
  });
  await test('Legacy partial acceptance reuses timestamp/read state and does not reorder history', async () => {
    const f = fixture(), row = request(), newer = { ...accepted(row), id: 'newer', timestamp: 'new time' };
    f.memory.set(threadKey, JSON.stringify([thread(row, [accepted(row), newer])]));
    await assert.rejects(f.run(row, 'decline'), /already accepted/); assert.equal(f.state.writes.length, 0);
    await f.run(row); const messages = JSON.parse(f.memory.get(threadKey))[0].messages;
    assert.deepEqual(messages, [accepted(row), newer]); assert.equal(f.state.writes.filter(item => item.key === threadKey).length, 0);
  });
  for (const patch of [{ text: 'different' }, { senderId: 'stranger' }, { type: 'image' }, { sharedPostId: 'other' }]) {
    await test(`Legacy partial mismatch preserved: ${JSON.stringify(patch)}`, async () => {
      const f = fixture(); const raw = JSON.stringify([thread(request(), [{ ...accepted(request()), ...patch }])]); f.memory.set(threadKey, raw);
      await assert.rejects(f.run(), /Nothing was deleted/); assert.equal(f.memory.get(threadKey), raw); assert.equal(f.state.writes.length, 0);
    });
  }
  await test('Read failure does not poison the queue', async () => {
    const f = fixture(); f.state.failure = 'read'; await assert.rejects(f.run()); f.state.failure = null; await f.run();
    assert.equal((await f.api.fetchLocalMessageRequests('owner')).length, 0);
  });
  await test('Prepared acceptance exposes only a recovery action, not its internal receipt', async () => {
    const f = fixture(); f.state.failure = { key: threadKey, number: 1 };
    await assert.rejects(f.run()); const visible = (await f.api.fetchLocalMessageRequests('owner'))[0];
    assert.equal(visible.pendingAction, 'accept'); assert.equal(visible.resolution, undefined); assert.equal(visible.recipientId, undefined);
    await assert.rejects(f.run(request(), 'decline'), /has changed/);
  });
  await test('A filtered message cannot falsely complete acceptance', async () => {
    const row = { ...request(), message: 'imgsmoke' }, f = fixture(JSON.stringify(stored([row])));
    await assert.rejects(f.run(row), /Nothing was deleted/);
    assert.equal(JSON.parse(f.memory.get(requestKey)).requests[0].resolution.stage, 'prepared');
  });
  await test('Identifiers containing separators do not collide', async () => {
    const a = request('b|c', 'a'), b = request('c', 'a|b'); const f = fixture(JSON.stringify(stored([a, b])));
    await f.run(a, 'decline'); assert.equal((await f.api.fetchLocalMessageRequests('a|b')).length, 1);
  });

  for (const kind of ['success', 'failure', 'departure']) await test(`Actual screen callback ${kind} uses current storage, not stale list replacement`, async () => {
    const f = fixture(JSON.stringify(stored([request(), request('second')])));
    const cache = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ['requests', 'local', 'owner']; cache.setQueryData(key, [request()]);
    const calls = [];
    if (kind === 'failure') f.state.failure = { key: threadKey, number: 1 };
    if (kind === 'departure') f.state.hook = (event, key) => { if (event === 'after-write' && key === threadKey) f.state.current = false; };
    const { node, source } = variableInitializer(root + 'app/message-requests.tsx', 'removeRequest');
    const fn = evaluate('module.exports = ' + node.getText(source), source.fileName, { globals: {
      beginMessageAction: () => ({ isCurrent: () => f.state.current, finish: () => calls.push('finish') }),
      isLiveMode: false, liveCurrentUserId: 'owner', localMessageRequestsKey: key, queryClient: cache,
      ...f.api, toLiveUserId: id => id, queryKeys: { messages: { localThread: (...ids) => ['threads', ...ids] } },
      setActionNotice: value => calls.push(['notice', value]), setPendingRequestId: value => calls.push(['pending', value]),
      openChat: value => calls.push(['open', value]),
    } });
    await fn(request(), 'accept');
    assert.equal(calls.filter(row => row[0] === 'open').length, kind === 'success' ? 1 : 0);
    assert.equal(cache.getQueryData(key)[0].id, kind === 'success' ? 'second' : 'first');
    if (kind === 'failure') assert.ok(calls.some(row => row[0] === 'notice' && row[1]));
    if (kind === 'departure') assert.equal(calls.filter(row => row[0] === 'notice' && row[1]).length, 0);
    assert.ok(calls.includes('finish')); cache.clear();
  });
  await test('Screen distinguishes unreadable local requests from a confirmed empty list and offers retry', async () => {
    const source = fs.readFileSync(root + 'app/message-requests.tsx', 'utf8');
    assert.match(source, /const activeRequestsQuery = isLiveMode \? liveRequestsQuery : localRequestsQuery/);
    assert.match(source, /testID="message-requests-read-error"/); assert.match(source, /activeRequestsQuery\.refetch\(\)/);
    assert.match(source, /!activeRequestsQuery\.isLoading && !activeRequestsQuery\.isError/);
    assert.doesNotMatch(source, /saveLocalMessageRequests|createLocalRequestMessage/);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ status: failures.length ? 'failed' : 'ok', passed: results.length - failures.length, failed: failures.length, results }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, request, requestKey, threadKey };
