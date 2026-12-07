const assert = require('node:assert/strict');
const { fixture, screenFixture, list } = require('./message-request-action-check.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  await test('Saved acceptance survives a fresh reader after conversation failure', async () => {
    const first = fixture({ rpcFailures: 1 });
    await assert.rejects(first.run(), /Conversation failed/);
    assert.equal(first.database.row.status, 'accepted');
    const reopened = fixture({ database: first.database });
    const requests = await reopened.fetchLiveMessageRequests('owner');
    assert.equal(requests.length, 1, 'The accepted request must remain recoverable after reopening');
    assert.equal(requests[0].id, 'request');
    assert.equal(requests[0].status, 'accepted');
    assert.equal(reopened.state.writes, 0);
    assert.equal(reopened.state.rpcCalls, 0, 'Reading must never create a conversation');
    await reopened.run();
    assert.equal(reopened.state.writes, 0, 'Retry must not insert or re-accept the request');
    assert.equal(reopened.database.conversations.length, 1);
    assert.equal((await reopened.fetchLiveMessageRequests('owner')).length, 0);
  });
  await test('Lost RPC acknowledgement uses an already-created pair on reopening', async () => {
    const f = fixture({ rpcFailures: 1, rpcCommits: true });
    await assert.rejects(f.run(), /Conversation failed/);
    const reopened = fixture({ database: f.database });
    assert.equal((await reopened.fetchLiveMessageRequests('owner')).length, 0);
    assert.equal(reopened.state.rpcCalls, 0);
    await reopened.run();
    assert.equal(reopened.state.writes, 0);
    assert.equal(reopened.database.conversations.length, 1);
  });
  await test('Repeated failure and multiple fresh readers retain the same acceptance', async () => {
    const f = fixture({ rpcFailures: 1 }); await assert.rejects(f.run());
    for (let i = 0; i < 3; i++) {
      const reopened = fixture({ database: f.database, rpcFailures: 1 });
      assert.equal((await reopened.fetchLiveMessageRequests('owner'))[0].status, 'accepted');
      await assert.rejects(reopened.run());
      assert.equal(reopened.state.writes, 0); assert.equal(reopened.database.conversations.length, 0);
    }
    const final = fixture({ database: f.database }); await final.run();
    assert.equal(final.state.writes, 0); assert.equal(final.database.conversations.length, 1);
  });
  await test('A separate client sees the same saved acceptance and completed pair', async () => {
    const first = fixture({ rpcFailures: 1 }); await assert.rejects(first.run());
    const second = fixture({ database: first.database });
    assert.equal((await second.fetchLiveMessageRequests('owner')).length, 1);
    await first.run();
    assert.equal((await second.fetchLiveMessageRequests('owner')).length, 0);
    await second.run(); assert.equal(second.database.conversations.length, 1); assert.equal(second.state.writes, 0);
  });
  await test('Accepted request cannot be declined by a stale client', async () => {
    const f = fixture({ existing: { status: 'accepted' }, operation: 'decline' });
    await assert.rejects(f.run(), /Invalid message request/);
    assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0); assert.equal(f.database.row.status, 'accepted');
  });
  await test('Decline winning before acceptance does not create a conversation', async () => {
    const f = fixture({ step(name, state) { if (name === 'read-1') state.row = { ...state.row, status: 'declined' }; } });
    await assert.rejects(f.run(), /Invalid message request/);
    assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
  });
  const accepted = () => fixture({ existing: { status: 'accepted' } }).database;
  const conversation = (members = ['owner', 'peer'], extra = {}) => ({ id: 'conversation', deleted_at: null,
    conversation_members: members.map(user_id => ({ user_id })), ...extra });
  for (const [name, row] of [
    ['deleted', conversation(undefined, { deleted_at: '2026-09-27T12:00:00Z' })],
    ['foreign', conversation(['stranger', 'peer'])], ['other peer', conversation(['owner', 'another'])],
    ['one member', conversation(['owner'])], ['three members', conversation(['owner', 'peer', 'third'])],
    ['duplicate self', conversation(['owner', 'owner'])],
  ]) await test(`${name} conversation is not evidence of a completed pair`, async () => {
    const database = accepted(); database.conversations = [row]; const f = fixture({ database });
    assert.equal((await f.fetchLiveMessageRequests('owner')).length, 1); assert.equal(f.state.rpcCalls, 0);
  });
  for (const members of [['owner', 'peer'], ['peer', 'owner']]) await test(`Live two-member pair hides completed request: ${members}`, async () => {
    const database = accepted(); database.conversations = [conversation(members)];
    const f = fixture({ database }); assert.equal((await f.fetchLiveMessageRequests('owner')).length, 0);
    const call = f.state.calls.find(c => c.name === 'conversations');
    assert.ok(call.details.filters.some(f => f[0] === 'eq' && f[1] === 'own.user_id' && f[2] === 'owner'));
    assert.ok(call.details.filters.some(f => f[0] === 'is' && f[1] === 'deleted_at' && f[2] === null));
    assert.ok(call.details.filters.some(f => f[0] === 'select' && f[1].includes('own:conversation_members!inner(user_id)')));
    assert.equal(f.state.rpcCalls, 0);
  });
  for (const truncated of [false, true]) await test(`Recovery is found after 60 older completed requests, server short pages=${truncated}`, async () => {
    const database = accepted();
    database.requests = Array.from({ length: 61 }, (_, i) => ({ ...database.row, id: `request-${String(i).padStart(3, '0')}`, sender_id: i === 60 ? 'peer' : `done-${i}` }));
    database.conversations = database.requests.slice(0, 60).map((row, i) => conversation(['owner', row.sender_id], { id: `conversation-${String(i).padStart(3, '0')}` }));
    const f = fixture({ database, listResult(name, rows, filters) { const page = list(rows, filters); return truncated ? page.slice(0, 7) : page; } });
    const requests = await f.fetchLiveMessageRequests('owner');
    assert.equal(requests.length, 1); assert.equal(requests[0].id, 'request-060');
    for (const name of ['accepted-requests', 'conversations']) assert.ok(f.state.calls.filter(c => c.name === name).length >= 3);
    assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
  });
  await test('A completed pair past the first conversation page is not shown as unfinished', async () => {
    const database = accepted(); database.conversations = Array.from({ length: 61 }, (_, i) => conversation(['owner', i === 60 ? 'peer' : `done-${i}`], { id: `conversation-${String(i).padStart(3, '0')}` }));
    const f = fixture({ database }); assert.equal((await f.fetchLiveMessageRequests('owner')).length, 0);
  });
  for (const completed of [false, true]) await test(`Pending snapshot does not duplicate a newly accepted request, completed=${completed}`, async () => {
    const f = fixture({ step(name, state) { if (name === 'accepted-requests') state.row = { ...state.row, status: 'accepted' }; } });
    if (completed) f.database.conversations = [conversation()];
    const rows = await f.fetchLiveMessageRequests('owner'); assert.equal(rows.length, completed ? 0 : 1);
    if (!completed) assert.equal(rows[0].status, 'accepted');
  });
  await test('Pending and unfinished acceptance are both returned without sharing a page limit', async () => {
    const database = accepted(); database.requests = [database.row, { ...database.row, id: 'pending', status: 'pending' }];
    const f = fixture({ database }); const rows = await f.fetchLiveMessageRequests('owner');
    assert.equal(JSON.stringify(rows.map(r => r.status).sort()), JSON.stringify(['accepted', 'pending']));
  });
  for (const name of ['pending-requests', 'accepted-requests', 'conversations']) {
    for (const invalid of [null, {}, [null]]) await test(`Reject malformed ${name} result ${JSON.stringify(invalid)}`, async () => {
      const f = fixture({ database: accepted(), listResult(phase, rows, filters) { return phase === name ? invalid : list(rows, filters); } });
      await assert.rejects(f.fetchLiveMessageRequests('owner')); assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
    });
    await test(`Read failure at ${name} never becomes a confirmed empty list`, async () => {
      const f = fixture({ database: accepted(), fail: name }); await assert.rejects(f.fetchLiveMessageRequests('owner'), /Transport failed/);
      assert.equal(f.state.writes, 0); assert.equal(f.state.rpcCalls, 0);
    });
  }
  for (const mutation of [{ receiver_id: 'other' }, { sender_id: 'owner' }, { sender_id: '' }, { status: 'declined' }, { id: '' }, { created_at: 'invalid' }]) {
    await test(`Reject wrong accepted-request identity/status: ${JSON.stringify(mutation)}`, async () => {
      const database = accepted();
      const f = fixture({ database, listResult(name, rows, filters) { return name === 'accepted-requests' ? [{ ...database.row, ...mutation }] : list(rows, filters); } });
      await assert.rejects(f.fetchLiveMessageRequests('owner'), /Invalid message request/); assert.equal(f.state.rpcCalls, 0);
    });
  }
  for (const mutation of [{ id: '' }, { deleted_at: 'not-null' }, { conversation_members: null }, { conversation_members: [null] }, { conversation_members: [{ user_id: '' }] }]) {
    await test(`Reject malformed conversation proof: ${JSON.stringify(mutation)}`, async () => {
      const f = fixture({ database: accepted(), listResult(name, rows, filters) { return name === 'conversations' ? [{ ...conversation(), ...mutation }] : list(rows, filters); } });
      await assert.rejects(f.fetchLiveMessageRequests('owner'), /Invalid conversation recovery/); assert.equal(f.state.rpcCalls, 0);
    });
  }
  for (const name of ['accepted-requests', 'conversations']) {
    await test(`Reject repeated page cursor in ${name}`, async () => {
      const database = accepted();
      const f = fixture({ database, listResult(phase, rows, filters) { return name === phase ? name === 'conversations' ? [conversation()] : [database.row] : list(rows, filters); } });
      await assert.rejects(f.fetchLiveMessageRequests('owner'), /Invalid/); assert.ok(f.state.calls.filter(c => c.name === name).length <= 2);
    });
    for (const user of [null, 'other']) await test(`Departure during ${name}: ${user}`, async () => {
      const f = fixture({ database: accepted(), step(phase, state, change) { if (phase === name) change(user); } });
      await assert.rejects(f.fetchLiveMessageRequests('owner'), /Not signed in/);
      assert.equal(f.state.listeners.size, 0); assert.equal(f.state.writes, 0);
    });
  }
  await test('Hidden sender is not exposed by the recovery reader', async () => {
    const f = fixture({ database: accepted(), hiddenProfile: true }); assert.equal((await f.fetchLiveMessageRequests('owner')).length, 0);
  });
  await test('Actual screen refreshes requests and conversations on an uncertain action, without navigation', async () => {
    const f = screenFixture('requests'); const run = f.run(); f.reject(Error('Lost response')); await run;
    const invalidations = f.calls.filter(c => c[0] === 'invalidate').map(c => c[1].queryKey[0]).sort();
    assert.deepEqual(invalidations, ['conversations', 'requests']); assert.ok(!f.calls.some(c => c[0] === 'navigate'));
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
