const assert = require('node:assert/strict');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { screen, callback, transport } = require('./chat-image-account-safety-check.cjs');
const { fixture, prepare } = require('./chat-outbox-draft-recovery-check.cjs');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const { hooks } = require('./message-foreground-check.cjs');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function bindForeground(f, lifecycle = hooks()) {
  const foreground = lifecycle.render();
  const latest = { current: foreground };
  const state = { resumptions: 0 };
  Object.assign(f.globals, {
    messageForeground: foreground, latestMessageForeground: latest,
    setMessageRecoveryRevision: update => { state.resumptions = update(state.resumptions); },
  });
  f.globals.isMessageCurrent = callback('isMessageCurrent', f.globals);
  f.globals.resumeInterruptedMessages = callback('resumeInterruptedMessages', f.globals);
  return { lifecycle, state, depart(returned = false) {
    lifecycle.emit('change', 'background');
    if (returned) lifecycle.emit('change', 'active');
    latest.current = lifecycle.render();
  } };
}
function textCallback(f, capture) {
  Object.assign(f.globals, {
    inputText: 'Original', isSendingMessage: false, setIsSendingMessage: value => f.state.busy.push(value),
    clearSentComposerContext: () => f.state.calls.push('clear-context'),
    Animated: { sequence: () => ({ start() {} }), timing() {} }, sendScale: {}, USE_NATIVE_DRIVER: false,
  });
  if (capture) f.globals.captureDraftSend = capture;
  return callback('handleSend', f.globals);
}
async function story(live, options = {}) {
  const storage = storyReplyFixture(), saved = await storage.draft(live ? 'live' : 'local');
  const lifecycle = hooks(), state = { current: true, writes: 0, notices: [], sends: [], busy: false };
  Object.defineProperty(state, 'text', { get: () => saved.model.getSnapshot().text, set: text => saved.model.setText(text) });
  const account = { isCurrent: () => state.current };
  const globals = {
    replyAccount: account, replyPending: { current: null }, replyDraft: saved.model, replyScope: saved.address.scope,
    isReplyFocused: true, isReplyReady: true, isLiveMode: live, isSendingReply: false, replyText: 'Original', hasReplyRecipient: true,
    liveStoryUserId: 'peer', liveCurrentUserId: 'owner', dataSourceMode: live ? 'live' : 'local',
    isSyntheticStory: false, currentStory: { id: 'story' }, sendStoryReply: storage.api.sendStoryReply,
    queryClient: { setQueryData: () => { state.writes++; if (options.cacheFails) throw Error('Cache unavailable'); }, invalidateQueries: async () => {} }, queryKeys: { messages: { thread: () => [], localThread: () => [] } },
    setIsSendingReply: value => { state.busy = value; }, showSentReply: text => state.notices.push(text),
    setReplyRecoveryRevision() {}, setIsReplyInputFocused() {}, replyInputRef: { current: { blur() {} } },
  };
  storage.state.step = async (_phase, payload) => {
    state.sends.push(payload.clientMessageId ?? payload.id); await options.step?.(state, lifecycle);
  };
  const render = () => {
    const foreground = lifecycle.render();
    globals.replyText = state.text; globals.isSendingReply = state.busy;
    globals.isReplyCurrent = () => account.isCurrent() && foreground.isCurrent();
    const file = 'rork-2026-main/expo/app/story-viewer.tsx';
    const { node, source } = variableInitializer(file, 'handleReply');
    return evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals: { ...globals } });
  };
  return { globals, lifecycle, state, render, storage, saved };
}
async function main() {
  for (const provider of ['supabase', 'synthetic', 'api']) for (const phase of ['before', 'capture', 'write', 'account']) {
    await test(`${provider} delivery: interruption at ${phase}`, async () => {
      let foreground = phase !== 'before';
      const f = transport({ supabase: provider !== 'api', step: (name, state, change) => {
        if (phase === 'capture' && ['session', '/api/auth/me'].includes(name)) foreground = false;
        if (['rpc', '/api/messages/send'].includes(name)) {
          if (phase === 'write') foreground = false;
          if (phase === 'account') change('other');
        }
      } });
      const run = f.send({ recipientId: 'peer', text: 'Original', clientMessageId: 'stable', recipientIsSynthetic: provider === 'synthetic' }, 'owner', () => f.state.screen, () => foreground);
      if (phase === 'write') assert.equal((await run).id, 'saved'); else await assert.rejects(run);
      assert.equal(f.state.calls.filter(row => ['rpc', '/api/messages/send'].includes(row.name)).length, ['write', 'account'].includes(phase) ? 1 : 0);
      assert.equal(f.state.listeners.size, 0);
    });
  }
  for (const action of ['handleSend', 'retryPendingLiveMessage', 'recoverConfirmedLocalMessages', 'retrySavedLocalMessage']) await test(`${action} cannot start in background`, async () => {
    const f = screen(); bindForeground(f, hooks({ initial: 'background' }));
    f.globals.localRecoveryQuery = { data: [{ id: 'saved' }] };
    const run = action === 'handleSend' ? textCallback(f) : callback(action, f.globals);
    await run(); assert.equal(f.state.calls.length, 0);
  });
  for (const manual of [true, false]) for (const returned of [true, false]) for (const newer of [true, false]) {
    await test(`${manual ? 'Manual' : 'Queued'} known acknowledgement survives interruption, returned=${returned}, newer=${newer}`, async () => {
      const f = fixture(), p = await prepare(f), chat = f.chat(), fg = bindForeground(chat);
      f.state.hook = operation => { if (operation === 'send') fg.depart(returned); };
      if (newer) { p.draft.setText('New typing'); await p.draft.flush(); }
      const run = manual ? textCallback(chat, () => p.finish) : callback('retryPendingLiveMessage', chat.globals);
      await run();
      let queued = await f.outbox.loadPendingLiveMessages('owner', 'peer');
      assert.equal(queued[0].confirmed, true); assert.equal(chat.state.cache.length, 0); assert.equal(chat.state.scrolls, 0);
      assert.equal(chat.state.notices.length, 0); assert.equal(fg.state.resumptions, returned ? 1 : 0);
      assert.equal(p.draft.getSnapshot().text, newer ? 'New typing' : 'Original');
      const restarted = fixture(f.memory); await restarted.chat().retry();
      assert.deepEqual(restarted.state.sends, []); queued = await restarted.outbox.loadPendingLiveMessages('owner', 'peer'); assert.equal(queued.length, 0);
      const reopened = restarted.drafts.createChatDraft(p.binding.scope); await reopened.start();
      assert.equal(reopened.getSnapshot().text, newer ? 'New typing' : ''); fg.lifecycle.unmount();
    });
  }
  for (const phase of ['persist', 'prepare', 'send-error']) await test(`Manual interruption at ${phase} preserves draft and attempt`, async () => {
    const f = screen(), fg = bindForeground(f);
    const persist = f.globals.captureDraftSend;
    if (phase === 'persist') f.globals.captureDraftSend = () => {
      const finish = persist(); const old = finish.persist;
      finish.persist = async () => { const value = await old(); fg.depart(true); return value; }; return finish;
    };
    const key = phase === 'prepare' ? 'preparePendingLiveMessage' : 'sendLiveMessage';
    if (phase !== 'persist') { const original = f.globals[key]; f.globals[key] = async (...args) => { const result = await original(...args); fg.depart(true); if (phase === 'send-error') throw Error('lost response'); return result; }; }
    await textCallback(f)();
    assert.equal(f.state.notices.length, 0); assert.equal(f.state.calls.includes('draft'), false);
    assert.equal(f.state.calls.includes('clear'), false); assert.equal(f.globals.sendPending.current, false);
    assert.equal(f.state.calls.includes('send'), phase === 'send-error'); fg.lifecycle.unmount();
  });
  for (const failed of [true, false]) await test(`Local completed write interrupted, failed=${failed}`, async () => {
    const local = localSendFixture(), f = screen({ live: false }), fg = bindForeground(f);
    const scope = JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']); const draft = local.drafts.createChatDraft(scope, 'Original'); await draft.start();
    const finish = draft.captureSend('Original'); let confirms = 0;
    f.globals.localSendAttempts.current = { ...local.attempts, confirm: async (...args) => { confirms++; return local.attempts.confirm(...args); } };
    f.globals.createLocalMessage = () => ({ id: 'local-id', senderId: 'me', text: 'Original', type: 'text', timestamp: '12:00', read: false });
    f.globals.appendLocalChatMessage = async () => { fg.depart(true); if (failed) throw Error('disk'); };
    await textCallback(f, () => finish)();
    assert.equal(confirms, failed ? 0 : 1); assert.equal(f.state.notices.length, 0); assert.equal(draft.getSnapshot().text, 'Original');
    if (failed) assert.equal(f.state.cache.length, 2, 'Only the failed optimistic row is rolled back even while interrupted');
    else { await local.attempts.recoverConfirmed('owner', 'peer', local.drafts.finalizeChatDraft, () => true); assert.equal((await local.attempts.loadUnbound('owner', 'peer')).length, 0); }
    fg.lifecycle.unmount();
  });
  for (const returned of [false, true]) for (const owner of [false, true]) await test(`Resume trigger, returned=${returned}, account=${owner}`, () => {
    const f = screen(), fg = bindForeground(f); fg.depart(returned); f.state.current = owner;
    f.globals.resumeInterruptedMessages(); assert.equal(fg.state.resumptions, returned && owner ? 1 : 0); fg.lifecycle.unmount();
  });
  await test('Normal completion cannot schedule a recovery loop', () => {
    const f = screen(), fg = bindForeground(f); f.globals.resumeInterruptedMessages(); assert.equal(fg.state.resumptions, 0); fg.lifecycle.unmount();
  });
  for (const live of [false, true]) {
    await test(`Story live=${live}: cache failure cannot turn acknowledged delivery into failure`, async () => {
      const f = await story(live, { cacheFails: true }); await f.render()();
      assert.equal(f.state.sends.length, 1); assert.equal(f.state.text, '');
      assert.deepEqual(f.state.notices, [live ? 'Reply sent' : 'Reply sent to chat']); f.lifecycle.unmount();
    });
    await test(`Story live=${live}: background blocks start`, async () => {
      const f = await story(live); f.lifecycle.emit('change', 'background'); await f.render()(); assert.equal(f.state.sends.length, 0); f.lifecycle.unmount();
    });
    for (const returned of [false, true]) await test(`Story live=${live}: known response is reused after interruption, returned=${returned}`, async () => {
      const f = await story(live, { step: (_state, lifecycle) => { lifecycle.emit('change', 'background'); if (returned) lifecycle.emit('change', 'active'); } });
      const run = f.render(); const sending = run(); await run(); await sending;
      assert.equal(f.state.sends.length, 1); assert.equal(f.state.writes, 0); assert.equal(f.state.notices.length, 0); assert.equal(f.state.text, 'Original');
      f.lifecycle.emit('change', 'active'); await f.render()();
      assert.equal(f.state.sends.length, 1); assert.equal(f.state.text, ''); assert.equal(f.state.writes, 0, 'Recovery finalizes storage without inserting an invented message');
      assert.equal(f.state.notices.length, 0); f.lifecycle.unmount();
    });
    await test(`Story live=${live}: uncertain retry keeps its client identity`, async () => {
      let fail = true; const f = await story(live, { step: () => { if (fail) throw Error('lost response'); } });
      await f.render()(); fail = false; await f.render()(); assert.equal(f.state.sends.length, 2); assert.equal(f.state.sends[0], f.state.sends[1]);
      f.state.text = 'Original'; await f.render()(); assert.notEqual(f.state.sends[2], f.state.sends[1]); f.lifecycle.unmount();
    });
    await test(`Story live=${live}: account departure cannot save late result or touch UI`, async () => {
      const f = await story(live, { step: state => { state.current = false; } }); await f.render()();
      assert.equal(f.state.writes, 0); assert.equal(f.state.notices.length, 0); assert.equal(f.state.text, 'Original');
      if (live) assert.equal((await f.storage.outbox.loadPendingLiveMessages('owner', 'peer'))[0].confirmed, undefined);
      else assert.equal(JSON.parse([...f.storage.memory.entries()].find(([key]) => key.startsWith('kurdlove:local-send-attempts:'))[1]).receipts[0].confirmed, undefined);
      f.lifecycle.unmount();
    });
  }
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { textCallback, story };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
