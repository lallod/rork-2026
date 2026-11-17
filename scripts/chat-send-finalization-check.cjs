const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const scope = JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const key = 'kurdlove:chat-draft:v1:' + scope;
const results = [];
function fixture(memory = new Map()) {
  const state = { hook: null };
  const step = async (phase, key, value) => state.hook?.(phase, key, value);
  const api = loadChatDraft({ imports: {
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
    '@react-native-async-storage/async-storage': { default: {
      getItem: async key => { await step('read', key); return memory.get(key) ?? null; },
      setItem: async (key, value) => { await step('write', key, value); memory.set(key, value); await step('ack', key, value); },
      removeItem: async key => memory.delete(key), getAllKeys: async () => [...memory.keys()],
    } },
  } });
  return { api, memory, state };
}
async function prepared() {
  const f = fixture(), draft = f.api.createChatDraft(scope);
  await draft.start(); draft.setText('Original'); await draft.flush();
  return { ...f, draft, finish: draft.captureSend('Original') };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Confirmation clears persisted text before returning and never revives the route seed', async () => {
    const f = await prepared(); assert.equal(await f.finish(), true);
    assert.equal(f.draft.getSnapshot().text, ''); assert.equal(JSON.parse(f.memory.get(key)).text, '');
    const next = fixture(f.memory).api.createChatDraft(scope, 'Original'); await next.start(); assert.equal(next.getSnapshot().text, '');
  });
  await test('New typing before acknowledgement remains durable', async () => {
    const f = await prepared(); f.draft.setText('Next message'); assert.equal(await f.finish(), false);
    assert.equal(f.draft.getSnapshot().text, 'Next message'); assert.equal(JSON.parse(f.memory.get(key)).text, 'Next message');
  });
  await test('Editing away and back to the same words creates a new draft, not a clear target', async () => {
    const f = await prepared(); f.draft.setText('Changed'); f.draft.setText('Original');
    assert.equal(await f.finish(), false); assert.equal(JSON.parse(f.memory.get(key)).text, 'Original');
  });
  await test('Repeated confirmation cannot clear later text', async () => {
    const f = await prepared(); await f.finish(); await f.finish(); f.draft.setText('New');
    assert.equal(await f.finish(), false); assert.equal(JSON.parse(f.memory.get(key)).text, 'New');
  });
  await test('Failed clear keeps original visible; retry clears instead of resurrecting sent text', async () => {
    const f = await prepared();
    f.state.hook = phase => { if (phase === 'write') throw Error('disk'); };
    await assert.rejects(f.finish(), /could not be saved/);
    assert.equal(f.draft.getSnapshot().text, 'Original'); assert.equal(JSON.parse(f.memory.get(key)).text, 'Original');
    f.state.hook = null; await f.draft.retry(); assert.equal(f.draft.getSnapshot().text, ''); assert.equal(JSON.parse(f.memory.get(key)).text, '');
  });
  await test('Lost clear acknowledgement preserves empty record across restart and can reconcile', async () => {
    const f = await prepared(); f.state.hook = phase => { if (phase === 'ack') throw Error('lost'); };
    await assert.rejects(f.finish()); assert.equal(JSON.parse(f.memory.get(key)).text, '');
    const next = fixture(f.memory).api.createChatDraft(scope, 'Original'); await next.start(); assert.equal(next.getSnapshot().text, '');
    f.state.hook = null; await f.draft.retry(); assert.equal(f.draft.getSnapshot().text, '');
  });
  await test('Typing after failed clear is preserved by the retry action', async () => {
    const f = await prepared(); f.state.hook = phase => { if (phase === 'write') throw Error('disk'); };
    await assert.rejects(f.finish()); f.draft.setText('New message'); await f.draft.flush();
    f.state.hook = null; await f.draft.retry(); assert.equal(JSON.parse(f.memory.get(key)).text, 'New message');
  });
  await test('Typing during delayed clear is persisted before completion returns', async () => {
    const f = await prepared(); let release, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    f.state.hook = async (phase, target, value) => {
      if (phase === 'write' && target === key && JSON.parse(value).text === '') { entered(); await gate; }
    };
    let finished = false; const completing = f.finish().then(value => { finished = true; return value; });
    await started; f.draft.setText('During send'); assert.equal(finished, false); release();
    assert.equal(await completing, false); assert.equal(JSON.parse(f.memory.get(key)).text, 'During send');
  });
  await test('Failure to persist newer typing also blocks finalization', async () => {
    const f = await prepared(); f.draft.setText('New');
    f.state.hook = phase => { if (phase === 'write') throw Error('disk'); };
    await assert.rejects(f.finish()); assert.equal(f.draft.getSnapshot().text, 'New');
    f.state.hook = null; await f.draft.retry(); assert.equal(JSON.parse(f.memory.get(key)).text, 'New');
  });
  await test('Another controller conflict cannot erase its persisted draft', async () => {
    const f = await prepared(), other = f.api.createChatDraft(scope); await other.start();
    other.setText('Other view'); await other.flush(); await assert.rejects(f.finish(), /another chat/);
    assert.equal(JSON.parse(f.memory.get(key)).text, 'Other view'); assert.equal(f.draft.getSnapshot().text, 'Original');
  });
  await test('Malformed draft bytes are retained during finalization', async () => {
    const f = await prepared(); f.memory.set(key, '{broken'); await assert.rejects(f.finish(), /could not be read/);
    assert.equal(f.memory.get(key), '{broken');
  });
  await test('Confirmed account deletion invalidates captured acknowledgement', async () => {
    const f = await prepared(); await f.api.captureChatDraftDeletion('owner')();
    await assert.rejects(f.finish(), /unavailable/); assert.equal(f.memory.has(key), false);
  });
  await test('Unloaded or mismatched text cannot authorize draft finalization', async () => {
    const f = fixture(), draft = f.api.createChatDraft(scope, 'Seed');
    assert.equal(draft.captureSend('Seed'), null); await draft.start();
    assert.equal(draft.captureSend('Other'), null); assert.equal(draft.captureSend(''), null);
  });
  await test('A prefilled untouched route prompt also persists an empty consumed draft', async () => {
    const f = fixture(), draft = f.api.createChatDraft(scope, '  Seed  '); await draft.start();
    await draft.captureSend('Seed')(); assert.equal(JSON.parse(f.memory.get(key)).text, '');
  });
  for (const live of [true, false]) for (const outcome of ['success', 'failure', 'new-text', 'departure']) {
    await test(`Actual manual send ordering live=${live}, ${outcome}`, async () => {
      const f = screen({ live }); const order = []; let context = null;
      Object.assign(f.globals, {
        inputText: 'Original', isSendingMessage: false, setIsSendingMessage() {},
        sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { sequence: () => ({ start() {} }), timing() {} },
        clearSentComposerContext: preserve => { context = preserve; },
        captureDraftSend: () => Object.assign(async () => {
          order.push('draft'); if (outcome === 'failure') throw Error('Draft changes could not be saved on this device.');
          if (outcome === 'departure') f.state.current = false;
          return outcome !== 'new-text';
        }, { persist: async () => ({ scope: JSON.stringify([live ? 'live' : 'local', 'owner', 'peer', 'plain', 'https://fixture.invalid']), generation: 'test-generation' }) }),
      });
      if (live) {
        f.globals.sendLiveMessage = async () => { order.push('send'); return { id: 'message' }; };
        f.globals.clearPendingLiveMessage = async () => { order.push('release'); };
      } else {
        f.globals.appendLocalChatMessage = async () => { order.push('send'); };
        f.globals.localSendAttempts.current.complete = async () => { order.push('release'); };
      }
      await callback('handleSend', f.globals)();
      assert.deepEqual(order, ['send', 'draft', ...(['success', 'new-text'].includes(outcome) ? ['release'] : [])]);
      assert.equal(context, ['failure', 'departure'].includes(outcome) ? null : outcome === 'new-text');
      if (!live && outcome === 'failure') assert.equal(f.state.cache.length, 1, 'Do not roll back a confirmed message');
    });
  }
  await test('Manual send cannot race an automatic outbox retry', async () => {
    const f = screen(); f.globals.retryingOutboxRef.current = true;
    Object.assign(f.globals, { inputText: 'Original', isSendingMessage: false });
    await callback('handleSend', f.globals)(); assert.equal(f.state.calls.length, 0);
  });
  for (const live of [true, false]) await test(`New typing during queue cleanup keeps route context, live=${live}`, async () => {
    const f = screen({ live }); let empty = true, preserve = null;
    Object.assign(f.globals, {
      inputText: 'Original', isSendingMessage: false, setIsSendingMessage() {},
      sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { sequence: () => ({ start() {} }), timing() {} },
      canResetDraftContext: () => empty, clearSentComposerContext: value => { preserve = value; },
    });
    if (live) f.globals.clearPendingLiveMessage = async () => { empty = false; };
    else f.globals.localSendAttempts.current.complete = async () => { empty = false; };
    await callback('handleSend', f.globals)(); assert.equal(preserve, true);
  });
  await test('Automatic outbox retry cannot race a manual send', async () => {
    const f = screen(); f.globals.sendPending.current = true; await f.retry(); assert.equal(f.state.calls.length, 0);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`New text prevents route replacement on ${platform}`, () => {
    const effects = [];
    const run = callback('clearSentComposerContext', {
      hasOneTimeComposerContext: true, setHasConsumedComposerContext: value => effects.push(value),
      Platform: { OS: platform }, router: { replace() { throw Error('Lost draft context'); } },
    });
    run(true); assert.deepEqual(effects, [true]);
  });
  const failures = results.filter(item => item.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Manual text send finalization and captured draft controller. Automatic replay/restart association remains separate.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
