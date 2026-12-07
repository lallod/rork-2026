const assert = require('node:assert/strict');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const row = (id, text = 'Hello', extra = {}) => ({ id, text, type: 'text', read: false, senderId: 'me', timestamp: '12:00', ...extra });
const key = require('./lib/local-message-storage-fixture.cjs').attemptKey();
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const type of ['text', 'image', 'voice']) await test(`${type}: process restart retains ID after ambiguous message write`, async () => {
    const f = localSendFixture();
    const first = await f.attempts.prepare('owner', 'peer', row('first', 'Hello', { type }));
    f.state.hook = phase => { if (phase === 'ack') throw Error('lost acknowledgement'); };
    await assert.rejects(f.threads.appendLocalChatMessage('owner', 'peer', first));
    const restarted = localSendFixture(f.memory);
    const retry = await restarted.attempts.prepare('owner', 'peer', row('new-id', 'Hello', { type }));
    assert.equal(retry.id, first.id);
    await restarted.threads.appendLocalChatMessage('owner', 'peer', retry);
    assert.equal((await restarted.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
    await restarted.attempts.complete('owner', 'peer', retry.id);
    assert.equal((await localSendFixture(f.memory).attempts.prepare('owner', 'peer', row('intentional-next', 'Hello', { type }))).id, 'intentional-next');
  });
  await test('Preparation alone never publishes a message, including after restart', async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('first'));
    const restarted = localSendFixture(f.memory);
    assert.equal((await restarted.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
    assert.equal(restarted.state.writes, 0);
  });
  await test('Different factory instances in one runtime serialize identical attempts', async () => {
    const f = localSendFixture();
    const saved = await Promise.all(Array.from({ length: 20 }, (_, i) => f.api.createLocalSendAttempts().prepare('owner', 'peer', row(`id-${i}`))));
    assert.equal(new Set(saved.map(item => item.id)).size, 1); assert.equal(f.state.writes, 1);
  });
  await test('Concurrent different attempts and acknowledgements preserve remaining entries', async () => {
    const f = localSendFixture();
    await Promise.all(Array.from({ length: 20 }, (_, i) => f.attempts.prepare('owner', 'peer', row(`id-${i}`, `text-${i}`))));
    await Promise.all(Array.from({ length: 10 }, (_, i) => f.attempts.complete('owner', 'peer', `id-${i}`)));
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, 10);
  });
  for (const phase of ['read', 'write']) await test(`${phase} failure preserves journal and recovers without poisoned queue`, async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('first'));
    const raw = f.memory.get(key); f.state.hook = step => { if (step === phase) throw Error('disk unavailable'); };
    await assert.rejects(f.attempts.prepare('owner', 'peer', row('other', 'Other')));
    assert.equal(f.memory.get(key), raw); f.state.hook = null;
    assert.equal((await f.attempts.prepare('owner', 'peer', row('retry'))).id, 'first');
  });
  for (const operation of ['prepare', 'complete']) await test(`${operation}: lost journal acknowledgement reconciles committed bytes`, async () => {
    const f = localSendFixture();
    if (operation === 'complete') await f.attempts.prepare('owner', 'peer', row('first'));
    f.state.hook = step => { if (step === 'ack') throw Error('lost acknowledgement'); };
    if (operation === 'prepare') assert.equal((await f.attempts.prepare('owner', 'peer', row('first'))).id, 'first');
    else await f.attempts.complete('owner', 'peer', 'first');
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, operation === 'prepare' ? 1 : 0);
  });
  await test('Failed completion before commit retains ID across restart', async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('first'));
    f.state.hook = step => { if (step === 'write') throw Error('disk unavailable'); };
    await assert.rejects(f.attempts.complete('owner', 'peer', 'first'));
    assert.equal((await localSendFixture(f.memory).attempts.prepare('owner', 'peer', row('retry'))).id, 'first');
  });
  const envelope = messages => ({ version: 1, owner: 'owner', recipient: 'peer', messages });
  for (const [name, value] of [
    ['invalid JSON', '{bad'], ['null', 'null'], ['unknown version', JSON.stringify({ ...envelope([]), version: 2 })],
    ['wrong owner', JSON.stringify({ ...envelope([row('first')]), owner: 'other' })],
    ['wrong recipient', JSON.stringify({ ...envelope([row('first')]), recipient: 'other' })],
    ['invalid message', JSON.stringify(envelope([{}]))],
    ['duplicate ID', JSON.stringify(envelope([row('same'), row('same', 'Different')]))],
    ['duplicate payload', JSON.stringify(envelope([row('one'), row('two')]))],
    ['over capacity', JSON.stringify(envelope(Array.from({ length: 51 }, (_, i) => row(`${i}`, `${i}`))))],
  ]) await test(`Corrupt journal ${name} is preserved on prepare and complete`, async () => {
    const f = localSendFixture(new Map([[key, value]]));
    await assert.rejects(f.attempts.prepare('owner', 'peer', row('new')), /Nothing was deleted/);
    await assert.rejects(f.attempts.complete('owner', 'peer', 'first'), /Nothing was deleted/);
    assert.equal(f.memory.get(key), value); assert.equal(f.state.writes, 0);
  });
  await test('Separator-containing identities cannot alias another conversation', async () => {
    const f = localSendFixture();
    await f.attempts.prepare('a:b', 'c', row('one'));
    await f.attempts.prepare('a', 'b:c', row('two'));
    assert.equal(f.memory.size, 2);
  });
  for (const args of [['', 'peer', row('one')], ['owner', ' ', row('one')], ['owner', 'peer', row('')], ['owner', 'peer', row('one', null)]]) {
    await test(`Invalid incoming scope/message leaves storage untouched ${JSON.stringify(args)}`, async () => {
      const f = localSendFixture(); await assert.rejects(f.attempts.prepare(...args)); assert.equal(f.memory.size, 0);
    });
  }
  await test('ID collision with different content never replaces existing attempt', async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('one'));
    const raw = f.memory.get(key); await assert.rejects(f.attempts.prepare('owner', 'peer', row('one', 'Changed')));
    assert.equal(f.memory.get(key), raw);
  });
  for (const kind of ['text', 'image', 'voice']) for (const reject of [false, true]) await test(`${kind}: departure during journal preparation has no UI/send effects; rejection=${reject}`, async () => {
    const f = screen({ live: false });
    Object.assign(f.globals, {
      inputText: 'Hello', isSendingMessage: false, sendPending: { current: false }, setIsSendingMessage() {},
      setInputText() { throw Error('stale clear'); }, clearSentComposerContext() { throw Error('stale context'); },
      sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { sequence: () => ({ start() {} }), timing() {} },
      localSendAttempts: { current: { prepare: async () => { f.state.current = false; if (reject) throw Error('disk'); return row('one'); } } },
    });
    if (kind === 'text') await callback('handleSend', f.globals)(); else await callback('appendDraftAttachment', f.globals)(kind, 'Hello');
    assert.equal(f.state.calls.length, 0); assert.equal(f.state.cache.length, 0); assert.equal(f.state.notices.length, 0);
  });
  const failures = results.filter(item => item.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Local/demo journal restart simulation and actual send callbacks; no native process-death or live-backend acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
