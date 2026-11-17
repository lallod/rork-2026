const assert = require('node:assert/strict');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const scope = JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const draftKey = 'kurdlove:chat-draft:v1:' + scope;
const key = require('./lib/local-message-storage-fixture.cjs').attemptKey();
const row = (id, text = 'Hello', extra = {}) => ({ id, text, type: 'text', read: false, senderId: 'me', timestamp: '12:00', ...extra });
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function prepared(extra = {}) {
  const f = localSendFixture();
  const draft = f.drafts.createChatDraft(scope);
  draft.subscribe(() => {});
  await draft.start(); draft.setText('Hello'); await draft.flush();
  const finish = draft.captureSend('Hello', Boolean(extra.preserveText));
  const binding = await finish.persist();
  const message = await f.attempts.prepare('owner', 'peer', row('first', 'Hello', extra.message), binding);
  return { ...f, draft, finish, binding, message };
}
async function store(f) {
  await f.threads.appendLocalChatMessage('owner', 'peer', f.message);
  await f.attempts.confirm('owner', 'peer', f.message.id);
}
async function recover(f, isCurrent = () => true) {
  await f.attempts.recoverConfirmed('owner', 'peer', f.drafts.finalizeChatDraft, isCurrent);
}
async function main() {
  await test('Restart settles confirmed text without another message append', async () => {
    const f = await prepared(); await store(f);
    const next = localSendFixture(f.memory); await recover(next);
    assert.equal(JSON.parse(f.memory.get(draftKey)).text, '');
    assert.equal(JSON.parse(f.memory.get(draftKey)).contextConsumed, true);
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, 0);
    assert.equal((await next.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  await test('Unconfirmed preparation is never automatically sent or cleared', async () => {
    const f = await prepared(); const before = [...f.memory];
    await recover(localSendFixture(f.memory)); assert.deepEqual([...f.memory], before);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
  });
  await test('Message commit before confirmation retains the same retry identity', async () => {
    const f = await prepared(); await f.threads.appendLocalChatMessage('owner', 'peer', f.message);
    const next = localSendFixture(f.memory); await recover(next);
    const retried = await next.attempts.prepare('owner', 'peer', row('replacement'), f.binding);
    assert.equal(retried.id, 'first');
    await next.threads.appendLocalChatMessage('owner', 'peer', retried);
    await next.attempts.confirm('owner', 'peer', retried.id); await recover(next);
    assert.equal((await next.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  await test('New identical text is a new operation even if old cleanup failed', async () => {
    const f = await prepared(); await store(f); await f.finish();
    f.state.hook = (phase, target) => { if (phase === 'write' && target === key) throw Error('cleanup unavailable'); };
    await assert.rejects(f.attempts.complete('owner', 'peer', 'first'));
    const next = localSendFixture(f.memory), draft = next.drafts.createChatDraft(scope);
    await draft.start(); draft.setText('Hello'); await draft.flush();
    const binding = await draft.captureSend('Hello').persist();
    const message = await next.attempts.prepare('owner', 'peer', row('second'), binding);
    assert.equal(message.id, 'second'); assert.notEqual(binding.generation, f.binding.generation);
    await recover(next); assert.equal(draft.getSnapshot().text, 'Hello');
    assert.deepEqual(JSON.parse(f.memory.get(key)).messages.map(item => item.id), ['second']);
  });
  for (const text of ['New words', 'Hello']) await test(`Older confirmation preserves a newer generation: ${text}`, async () => {
    const f = await prepared(); await store(f); f.draft.setText('Changed'); f.draft.setText(text); await f.draft.flush();
    await recover(f); assert.equal(f.draft.getSnapshot().text, text);
    assert.equal(f.draft.getSnapshot().contextConsumed, true);
    f.draft.setText('After recovery'); await f.draft.flush(); assert.equal(f.draft.getSnapshot().error, null);
  });
  for (const type of ['image', 'voice']) await test(`${type} receipt consumes sharing without clearing typed text`, async () => {
    const f = await prepared({ preserveText: true, message: { type } }); await store(f);
    const next = localSendFixture(f.memory); await recover(next);
    const record = JSON.parse(f.memory.get(draftKey)); assert.equal(record.text, 'Hello'); assert.equal(record.contextConsumed, true);
  });
  for (const phase of ['write', 'ack']) await test(`Confirmation ${phase} failure never loses the stored message`, async () => {
    const f = await prepared(); await f.threads.appendLocalChatMessage('owner', 'peer', f.message);
    f.state.hook = (step, target) => { if (step === phase && target === key) throw Error('disk'); };
    if (phase === 'write') await assert.rejects(f.attempts.confirm('owner', 'peer', 'first'));
    else await f.attempts.confirm('owner', 'peer', 'first');
    const next = localSendFixture(f.memory);
    if (phase === 'write') await next.attempts.confirm('owner', 'peer', 'first');
    await recover(next); assert.equal((await next.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  for (const target of [draftKey, key]) await test(`Recovery write failure preserves the receipt: ${target}`, async () => {
    const f = await prepared(); await store(f);
    f.state.hook = (phase, path) => { if (phase === 'write' && path === target) throw Error('disk'); };
    await assert.rejects(recover(f)); assert.equal(JSON.parse(f.memory.get(key)).receipts[0].confirmed, true);
    await recover(localSendFixture(f.memory)); assert.equal(JSON.parse(f.memory.get(key)).messages.length, 0);
  });
  await test('Lost cleanup acknowledgement reconciles committed bytes', async () => {
    const f = await prepared(); await store(f);
    f.state.hook = (phase, path) => { if (phase === 'ack' && path === key) throw Error('lost'); };
    await recover(f); assert.equal(JSON.parse(f.memory.get(key)).messages.length, 0);
  });
  await test('Binding is snapshotted before async reads', async () => {
    const f = localSendFixture(), binding = { scope, generation: 'first' };
    const pending = f.attempts.prepare('owner', 'peer', row('first'), binding); binding.generation = 'changed';
    await pending; assert.equal(JSON.parse(f.memory.get(key)).receipts[0].draft.generation, 'first');
  });
  for (const invalid of [
    { scope: JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']), generation: 'one' },
    { scope: JSON.stringify(['local', 'other', 'peer', 'plain', 'https://fixture.invalid']), generation: 'one' },
    { scope: JSON.stringify(['local', 'owner', 'other', 'plain', 'https://fixture.invalid']), generation: 'one' },
    { scope, generation: 'invalid generation' }, { scope, generation: 'one', preserveText: false },
  ]) await test(`Invalid binding is rejected before a write ${JSON.stringify(invalid)}`, async () => {
    const f = localSendFixture(); await assert.rejects(f.attempts.prepare('owner', 'peer', row('first'), invalid)); assert.equal(f.memory.size, 0);
  });
  for (const mutation of [
    saved => { saved.receipts = null; }, saved => { saved.receipts[0].confirmed = false; },
    saved => { saved.receipts.push(saved.receipts[0]); }, saved => { saved.receipts[0].id = 'orphan'; },
    saved => { saved.receipts[0].draft.scope = JSON.stringify(['local', 'other', 'peer', 'plain', 'https://fixture.invalid']); },
  ]) await test(`Malformed receipt remains intact: ${mutation}`, async () => {
    const f = await prepared(), saved = JSON.parse(f.memory.get(key)); mutation(saved);
    const raw = JSON.stringify(saved); f.memory.set(key, raw);
    await assert.rejects(recover(f)); await assert.rejects(f.attempts.confirm('owner', 'peer', 'first'));
    await assert.rejects(f.attempts.complete('owner', 'peer', 'first')); assert.equal(f.memory.get(key), raw);
  });
  await test('A bound unconfirmed attempt cannot be released', async () => {
    const f = await prepared(); await assert.rejects(f.attempts.complete('owner', 'peer', 'first'));
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, 1);
  });
  await test('Legacy same-payload attempt is preserved, not rebound to a new draft', async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('legacy'));
    const before = f.memory.get(key);
    await assert.rejects(f.attempts.prepare('owner', 'peer', row('new'), { scope, generation: 'new' }), /previous message/);
    assert.equal(f.memory.get(key), before);
  });
  await test('Receipt recovery does not mistake a plain image for a text draft', async () => {
    const f = localSendFixture(); await f.attempts.prepare('owner', 'peer', row('image', 'Image', { type: 'image' }));
    await f.attempts.confirm('owner', 'peer', 'image');
    await f.attempts.recoverConfirmed('owner', 'peer', async () => { throw Error('must not clear'); }, () => true);
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, 0);
  });
  await test('Text and preserve-text binding identities are different', async () => {
    const f = await prepared();
    assert.equal((await f.attempts.prepare('owner', 'peer', row('attachment'), { ...f.binding, preserveText: true })).id, 'attachment');
  });
  await test('Stale recovery cannot finalize or write', async () => {
    const f = await prepared(); await store(f); const before = [...f.memory];
    await recover(f, () => false); assert.deepEqual([...f.memory], before);
  });
  await test('Departure after finalization retains the receipt for the next owner runtime', async () => {
    const f = await prepared(); await store(f); let current = true;
    await f.attempts.recoverConfirmed('owner', 'peer', async binding => { await f.drafts.finalizeChatDraft(binding); current = false; }, () => current);
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, 1);
    await recover(localSendFixture(f.memory)); assert.equal(JSON.parse(f.memory.get(key)).messages.length, 0);
  });
  await test('Concurrent recovery settles each receipt once within one runtime', async () => {
    const f = await prepared(); await store(f); let count = 0;
    await Promise.all(Array.from({ length: 10 }, () => f.api.createLocalSendAttempts().recoverConfirmed('owner', 'peer', async binding => { count++; await f.drafts.finalizeChatDraft(binding); }, () => true)));
    assert.equal(count, 1);
  });
  await test('Live account deletion remains isolated from the local/demo owner', async () => {
    const f = await prepared(); await store(f); await f.drafts.captureChatDraftDeletion('owner')();
    assert.equal(JSON.parse(f.memory.get(draftKey)).text, 'Hello');
    await recover(f); assert.equal(JSON.parse(f.memory.get(draftKey)).text, '');
    assert.equal(JSON.parse(f.memory.get(key)).receipts.length, 0);
  });
  for (const failure of ['none', 'confirm', 'draft', 'complete']) await test(`Actual text callback order and retained receipt: ${failure}`, async () => {
    const f = await prepared();
    // Use the prepared candidate identity with the actual screen callback.
    const ui = screen({ live: false }), order = [];
    Object.assign(ui.globals, {
      inputText: 'Hello', isSendingMessage: false, setIsSendingMessage() {},
      sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { sequence: () => ({ start() {} }), timing() {} },
      createLocalMessage: () => row('second'), captureDraftSend: () => Object.assign(async () => {
        order.push('draft'); if (failure === 'draft') throw Error('draft unavailable'); return f.finish();
      }, { persist: () => f.finish.persist() }),
      clearSentComposerContext() {}, localSendAttempts: { current: {
        prepare: (...args) => f.attempts.prepare(...args),
        confirm: async (...args) => { order.push('confirm'); if (failure === 'confirm') throw Error('receipt unavailable'); await f.attempts.confirm(...args); },
        complete: async (...args) => { order.push('complete'); if (failure === 'complete') throw Error('cleanup unavailable'); await f.attempts.complete(...args); },
      } },
      appendLocalChatMessage: async (...args) => { order.push('append'); await f.threads.appendLocalChatMessage(...args); },
    });
    await callback('handleSend', ui.globals)();
    assert.deepEqual(order, failure === 'confirm' ? ['append', 'confirm'] : failure === 'draft' ? ['append', 'confirm', 'draft'] : ['append', 'confirm', 'draft', 'complete']);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, failure === 'none' ? 0 : 1);
    assert.equal(ui.globals.sendPending.current, false);
  });
  for (const type of ['image', 'voice']) for (const failDraft of [false, true]) await test(`Actual local ${type} context receipt; draft failure=${failDraft}`, async () => {
    const shared = { sharedPostId: 'post' };
    const f = await prepared({ preserveText: true, message: { type, ...shared } });
    const ui = screen({ live: false });
    Object.assign(ui.globals, {
      hasOneTimeComposerContext: true, captureContextSend: () => f.draft.captureSend('', true),
      outboundSharedContext: shared, eventSendScopeRef: { current: { blocked: false, context: shared } },
      createLocalMessage: () => row('second', 'Hello', { type, ...shared }),
      localSendAttempts: { current: f.attempts }, appendLocalChatMessage: (...args) => f.threads.appendLocalChatMessage(...args),
      clearSentComposerContext() {},
    });
    if (failDraft) f.state.hook = (phase, target, value) => {
      if (phase === 'write' && target === draftKey && JSON.parse(value).contextConsumed) throw Error('draft unavailable');
    };
    assert.equal(await callback('appendDraftAttachment', ui.globals)(type, 'Hello'), !failDraft);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
    assert.equal(f.draft.getSnapshot().text, 'Hello');
    assert.equal(JSON.parse(f.memory.get(key)).messages.length, failDraft ? 1 : 0);
    await recover(localSendFixture(f.memory));
    const saved = JSON.parse(f.memory.get(draftKey)); assert.equal(saved.text, 'Hello'); assert.equal(saved.contextConsumed, true);
  });
  await test('Actual recovery callback settles only confirmed attempts and releases its lock', async () => {
    const f = await prepared(); await store(f); const ui = screen({ live: false });
    ui.globals.localSendAttempts = { current: f.attempts }; ui.globals.finalizeChatDraft = f.drafts.finalizeChatDraft;
    await callback('recoverConfirmedLocalMessages', ui.globals)();
    assert.equal(JSON.parse(f.memory.get(draftKey)).text, ''); assert.equal(ui.globals.retryingOutboxRef.current, false);
    assert.equal(ui.state.notices.length, 0); assert.deepEqual(ui.state.calls, ['invalidate']);
  });
  for (const blocked of ['live', 'not-ready', 'stale', 'sending', 'recovering']) await test(`Actual recovery callback guard: ${blocked}`, async () => {
    const ui = screen({ live: blocked === 'live' });
    ui.globals.isComposerReady = blocked !== 'not-ready'; ui.state.current = blocked !== 'stale';
    ui.globals.sendPending.current = blocked === 'sending'; ui.globals.retryingOutboxRef.current = blocked === 'recovering';
    ui.globals.localSendAttempts = { current: { recoverConfirmed: async () => { throw Error('unexpected recovery'); } } };
    await callback('recoverConfirmedLocalMessages', ui.globals)(); assert.equal(ui.state.notices.length, 0);
  });
  const failures = results.filter(item => item.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Local journal, real draft controller and actual screen callbacks with injected storage; no live/native acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
