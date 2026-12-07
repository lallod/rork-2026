const assert = require('node:assert/strict');
const { fixture } = require('./local-message-project-check.cjs');
const P = 'https://fixture.invalid';
const row = id => ({ id, text: id, senderId: 'me', timestamp: '12:00', read: true, type: 'text' });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function lockManager() {
  const held = new Set(), calls = [];
  return { held, calls, async request(name, options, run) {
    calls.push({ name, options });
    assert.deepEqual(JSON.parse(JSON.stringify(options)), { ifAvailable: true });
    if (held.has(name)) return run(null);
    held.add(name);
    try { return await run({ name }); } finally { held.delete(name); }
  } };
}
function webPair() {
  const locks = lockManager(), memory = new Map();
  const options = { platform: 'web', globals: { navigator: { locks } } };
  return { locks, memory, options, a: fixture(memory, P, 'supabase', options), b: fixture(memory, P, 'supabase', options) };
}
const lockKey = (f, kind, owner = 'owner', peer = 'peer') => 'kurdlove:local-message-lock:' + f.key(kind, owner, peer);
const operations = {
  threads: f => f.threads.appendLocalChatMessage('owner', 'peer', row('first')),
  requests: async f => {
    const [request] = await f.requests.fetchLocalMessageRequests('owner');
    return f.requests.resolveLocalMessageRequest('owner', request, 'accept', () => true);
  },
  attempts: f => f.attempts.prepare('owner', 'peer', row('first')),
};
async function main() {
  await test('Two independent tabs cannot acknowledge a lost thread write; retry retains both', async () => {
    const { a, b, locks } = webPair();
    const jobs = [() => a.threads.appendLocalChatMessage('owner', 'peer', row('first')),
      () => b.threads.appendLocalChatMessage('owner', 'peer', row('second'))];
    const outcomes = await Promise.allSettled(jobs.map(run => run()));
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
    const index = outcomes.findIndex(x => x.status === 'rejected');
    assert.match(outcomes[index].reason.message, /Another tab/);
    await jobs[index]();
    assert.deepEqual(Array.from(await a.threads.fetchLocalChatMessages('owner', 'peer'), x => x.id).sort(), ['first', 'second']);
    assert.equal(locks.held.size, 0);
  });
  await test('Shared thread record is coordinated across different accounts and peers', async () => {
    const { a, b } = webPair();
    const jobs = [() => a.threads.appendLocalChatMessage('owner', 'peer', row('first')),
      () => b.threads.appendLocalChatMessage('other', 'elsewhere', row('second'))];
    const outcomes = await Promise.allSettled(jobs.map(run => run()));
    for (let i = 0; i < outcomes.length; i++) if (outcomes[i].status === 'rejected') await jobs[i]();
    assert.equal(JSON.parse(a.memory.get(a.key('threads'))).length, 2);
  });
  await test('Two independent send journals preserve both operation identities after retry', async () => {
    const { a, b } = webPair();
    const jobs = [() => a.attempts.prepare('owner', 'peer', row('first')), () => b.attempts.prepare('owner', 'peer', row('second'))];
    const outcomes = await Promise.allSettled(jobs.map(run => run()));
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
    for (let i = 0; i < outcomes.length; i++) if (outcomes[i].status === 'rejected') await jobs[i]();
    assert.deepEqual(Array.from(await a.attempts.loadUnbound('owner', 'peer'), x => x.id).sort(), ['first', 'second']);
    assert.ok(!a.memory.get(a.key('attempts')).includes('"raw"'));
  });
  await test('Opposite request decisions cannot both succeed across tabs', async () => {
    const { a, b } = webPair(); a.seedRequest();
    const [request] = await a.requests.fetchLocalMessageRequests('owner');
    const outcomes = await Promise.allSettled([
      a.requests.resolveLocalMessageRequest('owner', request, 'accept', () => true),
      b.requests.resolveLocalMessageRequest('owner', request, 'decline', () => true),
    ]);
    assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
    const stored = JSON.parse(a.memory.get(a.key('requests'))).requests[0];
    assert.equal(stored.resolution.stage, 'completed');
    const opposite = stored.resolution.action === 'accept' ? 'decline' : 'accept';
    await assert.rejects(b.requests.resolveLocalMessageRequest('owner', request, opposite, () => true), /changed/);
    const messages = await a.threads.fetchLocalChatMessages('owner', 'peer');
    assert.equal(messages.length, stored.resolution.action === 'accept' ? 1 : 0);
  });
  for (const kind of Object.keys(operations)) {
    await test(`${kind}: busy lock refuses access before reading private payloads`, async () => {
      const { a, locks } = webPair(); a.seedRequest();
      locks.held.add(lockKey(a, kind));
      const before = new Map(a.memory);
      await assert.rejects(operations[kind](a), /Another tab/);
      assert.deepEqual(a.memory, before); assert.equal(a.state.calls.length, 0);
      locks.held.clear(); await operations[kind](a);
    });
    for (const globals of [{}, { navigator: {} }]) await test(`${kind}: unavailable browser coordination fails closed (${Object.keys(globals)})`, async () => {
      const f = fixture(new Map(), P, 'supabase', { platform: 'web', globals }); f.seedRequest();
      const before = new Map(f.memory);
      await assert.rejects(operations[kind](f), /updated browser over HTTPS/);
      assert.deepEqual(f.memory, before); assert.equal(f.state.calls.length, 0);
    });
    await test(`${kind}: storage exception releases the lock for a later retry`, async () => {
      const { a, b, locks } = webPair(); a.seedRequest();
      a.state.hook = () => { throw new Error('storage unavailable'); };
      await assert.rejects(operations[kind](a)); assert.equal(locks.held.size, 0);
      a.state.hook = null; await operations[kind](b); assert.equal(locks.held.size, 0);
    });
    await test(`${kind}: silent write loss is never reported as success`, async () => {
      const { a, locks } = webPair(); a.seedRequest();
      const key = a.key(kind), previous = a.memory.get(key);
      a.state.hook = (op, target) => {
        if (op === 'ack' && target === key) {
          if (previous === undefined) a.memory.delete(key); else a.memory.set(key, previous);
        }
      };
      await assert.rejects(operations[kind](a), /Could not verify/);
      assert.equal(a.memory.get(key), previous); assert.equal(locks.held.size, 0);
      if (kind === 'requests') assert.equal(a.memory.has(a.key('threads')), false);
      a.state.hook = null; await operations[kind](a);
    });
    await test(`${kind}: changed snapshot is preserved without overwriting it`, async () => {
      const { a } = webPair(); a.seedRequest(); const key = a.key(kind); let reads = 0;
      const foreign = 'NEWER BYTES FROM AN OLDER CLIENT';
      a.state.hook = (op, target) => { if (op === 'read' && target === key && ++reads === (kind === 'requests' ? 3 : 2)) a.memory.set(key, foreign); };
      await assert.rejects(operations[kind](a), /changed in another tab/);
      assert.equal(a.memory.get(key), foreign);
      assert.equal(a.state.calls.filter(([op, target]) => op === 'write' && target === key).length, 0);
    });
  }
  await test('Different projects and per-peer journals do not contend', async () => {
    const { a, locks, options, memory } = webPair();
    locks.held.add(lockKey(a, 'threads')); locks.held.add(lockKey(a, 'attempts'));
    const other = fixture(memory, 'https://other.invalid', 'supabase', options);
    await other.threads.appendLocalChatMessage('owner', 'peer', row('other-project'));
    await a.attempts.prepare('owner', 'different-peer', row('different-peer'));
    assert.equal(memory.has(a.key('threads')), false);
  });
  await test('Request -> thread and journal -> thread nesting completes without deadlock', async () => {
    const { a, locks } = webPair(); a.seedRequest(); await operations.requests(a);
    const pending = await a.attempts.prepare('owner', 'peer', row('reply'));
    await a.attempts.retryUnbound('owner', 'peer', pending,
      message => a.threads.appendLocalChatMessage('owner', 'peer', message), () => true);
    assert.equal((await a.threads.fetchLocalChatMessages('owner', 'peer')).length, 2);
    assert.equal((await a.attempts.loadUnbound('owner', 'peer')).length, 0);
    assert.equal(locks.held.size, 0);
  });
  await test('Native same-runtime queue still saves every concurrent message', async () => {
    const f = fixture(); await Promise.all(Array.from({ length: 20 }, (_, i) => f.threads.appendLocalChatMessage('owner', 'peer', row(String(i)))));
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 20);
  });
  await test('Read receipts cannot overwrite a tab currently saving a message', async () => {
    const { a, locks } = webPair();
    await a.threads.appendLocalChatMessage('owner', 'peer', { ...row('incoming'), senderId: 'peer', read: false });
    const before = new Map(a.memory); locks.held.add(lockKey(a, 'threads'));
    await assert.rejects(a.threads.markLocalChatMessagesRead('owner', 'peer', ['incoming'], () => true), /Another tab/);
    assert.deepEqual(a.memory, before); locks.held.clear();
    await a.threads.markLocalChatMessagesRead('owner', 'peer', ['incoming'], () => true);
    assert.equal((await a.threads.fetchLocalChatMessages('owner', 'peer'))[0].read, true);
  });
  await test('Confirmed journal cleanup verifies each saved snapshot and preserves unrelated attempts', async () => {
    const { a } = webPair();
    for (const id of ['one', 'two', 'pending']) await a.attempts.prepare('owner', 'peer', row(id));
    for (const id of ['one', 'two']) await a.attempts.confirm('owner', 'peer', id);
    await a.attempts.recoverConfirmed('owner', 'peer', async () => assert.fail('unbound attempt has no draft'), () => true);
    assert.deepEqual(Array.from(await a.attempts.loadUnbound('owner', 'peer'), x => x.id), ['pending']);
  });
  await test('Account invalidation at snapshot validation prevents a thread write', async () => {
    const { a } = webPair(); let reads = 0, current = true;
    a.state.hook = (op, key) => { if (op === 'read' && key === a.key('threads') && ++reads === 2) current = false; };
    await assert.rejects(a.threads.appendLocalChatMessage('owner', 'peer', row('first'), [], () => current), /already be saved/);
    assert.equal(a.memory.size, 0);
  });
  await test('Unverified accepted-message write leaves a prepared request that retries exactly once', async () => {
    const { a } = webPair(); a.seedRequest();
    a.state.hook = (op, key) => { if (op === 'ack' && key === a.key('threads')) a.memory.delete(key); };
    await assert.rejects(operations.requests(a), /Could not verify/);
    assert.equal(JSON.parse(a.memory.get(a.key('requests'))).requests[0].resolution.stage, 'prepared');
    a.state.hook = null; await operations.requests(a);
    assert.equal((await a.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
    assert.equal((await a.requests.fetchLocalMessageRequests('owner')).length, 0);
  });
  await test('Unverified send acknowledgement retains its journal entry and cannot finalize a draft', async () => {
    const { a } = webPair();
    const draft = { scope: JSON.stringify(['local', 'owner', 'peer', 'plain', P]), generation: 'one' };
    await a.attempts.prepare('owner', 'peer', row('bound'), draft);
    const before = a.memory.get(a.key('attempts'));
    a.state.hook = (op, key) => { if (op === 'ack' && key === a.key('attempts')) a.memory.set(key, before); };
    await assert.rejects(a.attempts.confirm('owner', 'peer', 'bound'), /Could not verify/);
    let finalized = 0;
    await a.attempts.recoverConfirmed('owner', 'peer', async () => { finalized++; }, () => true);
    assert.equal(finalized, 0); assert.equal(a.memory.get(a.key('attempts')), before);
    await assert.rejects(a.attempts.complete('owner', 'peer', 'bound'));
  });
  await test('Lost acknowledgement of an actually persisted send journal is verified and recovered', async () => {
    const { a, locks } = webPair();
    a.state.hook = (op, key) => { if (op === 'ack' && key === a.key('attempts')) throw new Error('lost acknowledgement'); };
    const message = await a.attempts.prepare('owner', 'peer', row('first'));
    assert.equal(message.id, 'first'); assert.equal(locks.held.size, 0);
    assert.equal((await a.attempts.loadUnbound('owner', 'peer')).length, 1);
  });
  await test('Unavailable readback refuses success and retry reuses the persisted message', async () => {
    const { a } = webPair(); let written = false;
    a.state.hook = (op, key) => {
      if (key !== a.key('threads')) return;
      if (op === 'ack') written = true;
      if (op === 'read' && written) throw new Error('readback unavailable');
    };
    await assert.rejects(operations.threads(a), /readback unavailable/);
    a.state.hook = null; await operations.threads(a);
    assert.equal((await a.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  await test('Account departure during journal snapshot validation prevents cleanup', async () => {
    const { a } = webPair(); await a.attempts.prepare('owner', 'peer', row('first'));
    await a.attempts.confirm('owner', 'peer', 'first');
    const before = a.memory.get(a.key('attempts')); let reads = 0, current = true;
    a.state.hook = (op, key) => { if (op === 'read' && key === a.key('attempts') && ++reads === 2) current = false; };
    await assert.rejects(a.attempts.recoverConfirmed('owner', 'peer', async () => undefined, () => current), /already be saved/);
    assert.equal(a.memory.get(a.key('attempts')), before);
  });
  console.log(JSON.stringify({ passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
