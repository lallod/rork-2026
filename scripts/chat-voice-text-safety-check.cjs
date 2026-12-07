const assert = require('node:assert/strict');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { screen, transport, callback, declaration } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const factory = () => loadSource(root + 'lib/messages/voiceRecordingSession.ts', { imports: {
  '@/lib/media/mediaActivity': require('./lib/media-activity-fixture.cjs').mediaActivityFixture().api,
} }).createVoiceRecordingSession;
function recorderFixture(options = {}, create = factory()) {
  const state = { current: true, calls: [] };
  const step = async name => { state.calls.push(name); await options.step?.(name, state); if (options.fail === name) throw Error('Injected'); };
  const session = create({ uri: 'file:///voice.m4a', prepareToRecordAsync: () => step('prepare'),
    record: () => { state.calls.push('record'); }, stop: () => step('stop') }, {
    requestPermission: async () => { await step('permission'); return { granted: options.granted !== false }; },
    setMode: mode => step(mode.allowsRecording ? 'mode' : 'reset'),
  });
  return { state, session, current: () => state.current };
}
function voice(options = {}) {
  const f = screen(options);
  const g = f.globals;
  const step = async (name, value) => { f.state.calls.push(name); await options.voiceStep?.(name, f.state); return value; };
  Object.assign(g, {
    voicePending: { current: false }, audioRecorderState: { durationMillis: 1000 }, formatVoiceDuration: () => '0:01',
    setIsPreparingVoice: value => f.state.busy.push(value), setIsVoiceUploading: value => f.state.busy.push(value),
    voiceSession: { isRecording: !!options.recording, start: async guard => { assert.equal(guard(), true); return step('start', 'recording'); },
      finish: async guard => { assert.equal(guard(), true); return step('stop', 'file:///voice.m4a'); } },
    uploadSupabaseMessageAudio: async (owner, uri, guard) => { assert.equal(owner, 'owner'); assert.equal(guard(), true); return step('audio-upload', { url: 'https://media.test/audio', id: 'asset', path: 'owner/audio' }); },
    createPendingMessageAudio: (owner, uri) => { assert.equal(owner, 'owner'); assert.equal(uri, 'file:///voice.m4a'); return { id: 'asset', path: 'owner/outbox-voice-asset.m4a' }; },
    uploadAudioReference: async (uri, account) => { assert.ok(account.headers.Authorization); return step('audio-upload', 'https://media.test/audio'); },
  });
  return { ...f, run: callback('handleVoiceAttachment', g) };
}
async function main() {
  for (const stage of ['valid', 'bytes', 'response']) await test(`API audio guard ${stage}`, async () => {
    let current = true; const calls = [];
    const run = declaration(root + 'lib/media/uploadMedia.ts', 'uploadAudioReference', {
      isHttpUrl: () => false,
      mediaReferenceToDataUrl: async () => { if (stage === 'bytes') current = false; return 'data:audio/mp4;base64,fixture'; },
      requestJson: async (url, options) => { calls.push(options); if (stage === 'response') current = false; return { media: { url: 'https://media.test/audio' } }; },
    });
    const result = run('file:///voice.m4a', { headers: { Authorization: 'Bearer owner' }, assertCurrent: () => { if (!current) throw Error('Departed'); } });
    if (stage === 'valid') assert.equal(await result, 'https://media.test/audio'); else await assert.rejects(result);
    assert.equal(calls.length, stage === 'bytes' ? 0 : 1);
    if (calls.length) assert.equal(calls[0].headers.Authorization, 'Bearer owner');
  });
  await test('Recording starts, stops once, and restores non-recording audio mode', async () => {
    const f = recorderFixture(); assert.equal(await f.session.start(f.current), 'recording'); assert.equal(f.session.isRecording, true);
    assert.equal(await f.session.finish(f.current), 'file:///voice.m4a');
    assert.deepEqual(f.state.calls, ['permission', 'mode', 'prepare', 'record', 'stop', 'reset']); assert.equal(f.session.isRecording, false);
  });
  for (const stage of ['permission', 'mode', 'prepare', 'stop', 'reset']) await test(`Departure during recorder ${stage}`, async () => {
    const f = recorderFixture({ step: async (name, state) => { if (name === stage) state.current = false; } });
    const started = await f.session.start(f.current);
    if (['stop', 'reset'].includes(stage)) assert.equal(await f.session.finish(f.current), null);
    else { assert.equal(started, 'cancelled'); assert.equal(f.state.calls.includes('record'), false); }
    assert.equal(f.session.isRecording, false);
  });
  for (const stage of ['permission', 'mode', 'prepare', 'stop']) await test(`Recorder error during ${stage} cannot send audio`, async () => {
    const f = recorderFixture({ fail: stage });
    if (stage === 'stop') { await f.session.start(f.current); await assert.rejects(() => f.session.finish(f.current)); }
    else await assert.rejects(() => f.session.start(f.current));
    assert.equal(f.session.isRecording, false);
    if (stage !== 'permission') assert.ok(f.state.calls.includes('reset'));
  });
  await test('Permission denial does not configure or prepare microphone', async () => {
    const f = recorderFixture({ granted: false }); assert.equal(await f.session.start(f.current), 'denied'); assert.deepEqual(f.state.calls, ['permission']);
  });
  await test('Cancellation during preparation prevents recording and allows later fresh attempt', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; });
    const f = recorderFixture({ step: async name => { if (name === 'prepare') await gate; } });
    const start = f.session.start(f.current); await new Promise(resolve => setImmediate(resolve));
    const cancel = f.session.cancel(); release(); assert.equal(await start, 'cancelled'); await cancel;
    assert.equal(f.state.calls.includes('record'), false);
    assert.equal(await f.session.start(f.current), 'recording'); await f.session.cancel();
  });
  await test('Old cancellation cannot reset another session recording', async () => {
    const create = factory(), first = recorderFixture({}, create), next = recorderFixture({}, create);
    await first.session.start(first.current); await first.session.cancel(); await next.session.start(next.current);
    const before = next.state.calls.length; await first.session.cancel(); assert.equal(next.state.calls.length, before);
    assert.equal(next.session.isRecording, true); await next.session.cancel();
  });
  await test('Concurrent recorder cannot seize an active audio lease', async () => {
    const create = factory(), first = recorderFixture({}, create), next = recorderFixture({}, create);
    await first.session.start(first.current); await assert.rejects(() => next.session.start(next.current));
    assert.equal(next.state.calls.length, 0); await first.session.cancel();
  });
  await test('Failed audio reset retains lease until cleanup succeeds', async () => {
    const create = factory(); let fail = true;
    const first = recorderFixture({ step: async name => { if (fail && name === 'reset') throw Error('reset'); } }, create), next = recorderFixture({}, create);
    await first.session.start(first.current); await assert.rejects(() => first.session.cancel());
    await assert.rejects(() => next.session.start(next.current)); fail = false; await first.session.cancel();
    await next.session.start(next.current); await next.session.cancel();
  });
  for (const options of [{}, { recording: true }, { recording: true, supabase: false }, { recording: true, live: false }]) await test(`Voice handler success ${JSON.stringify(options)}`, async () => {
    const f = voice(options); await f.run(); assert.equal(f.globals.voicePending.current, false);
    assert.equal(f.state.notices.at(-1), options.recording ? 'Voice message sent' : 'Recording voice note. Tap again to send.');
  });
  for (const stage of ['start', 'stop', 'audio-upload']) await test(`Voice handler departure at ${stage}`, async () => {
    const f = voice({ recording: stage !== 'start', voiceStep: async (name, state) => { if (name === stage) { state.current = false; state.mounted = false; } } });
    await f.run(); assert.equal(f.state.notices.length, 0); assert.equal(f.state.calls.includes('send'), false); assert.equal(f.globals.voicePending.current, false);
  });
  await test('Voice same-render duplicate press starts one operation', async () => {
    let release; const gate = new Promise(resolve => { release = resolve; });
    const f = voice({ voiceStep: async () => gate }); const pending = f.run(); await f.run(); assert.deepEqual(f.state.calls, ['start']); release(); await pending;
  });
  for (const stage of ['valid', 'session', 'bytes', 'upload', 'sign']) await test(`Pinned audio upload ${stage}`, async () => {
    const f = transport({ step: async (name, state, change) => { if (name === stage) change('other'); } });
    const pending = f.media.uploadSupabaseMessageAudio('owner', 'file:///voice.m4a', () => f.state.screen);
    if (stage === 'valid') assert.equal((await pending).id, 'asset'); else await assert.rejects(pending);
    assert.equal(f.state.listeners.size, 0);
  });
  for (const phase of ['success', 'prepare', 'send', 'clear', 'local', 'failure']) await test(`Text send ${phase} retains new typing and rejects double send`, async () => {
    const f = screen({ live: phase !== 'local', step: async (name, state) => { if (name === phase) state.current = false; if (phase === 'failure' && name === 'send') throw Error('send failed'); } });
    let text = 'New typing'; const effects = [];
    Object.assign(f.globals, { inputText: 'Original', isSendingMessage: false, sendPending: { current: false },
      setIsSendingMessage: value => effects.push(['busy', value]), setInputText: update => { text = update(text); },
      clearSentComposerContext: () => effects.push(['clear']), sendScale: {}, USE_NATIVE_DRIVER: false,
      Animated: { sequence: () => ({ start() {} }), timing() {} },
    });
    const run = callback('handleSend', f.globals); const first = run(); await run(); await first;
    assert.equal(f.state.calls.filter(name => name === 'prepare' || name === 'local').length, 1);
    assert.equal(f.globals.sendPending.current, false); assert.equal(text, 'New typing');
    if (phase !== 'success') assert.equal(effects.some(x => x[0] === 'clear'), false);
  });
  for (const live of [true, false]) for (const outcome of ['success', 'stale', 'error']) await test(`Story reply live=${live}, ${outcome}`, async () => {
    let current = true, text = 'New typing', writes = 0, sends = 0, notices = 0;
    const account = { isCurrent: () => current };
    const send = async () => { sends++; await Promise.resolve(); if (outcome === 'stale') current = false; if (outcome === 'error') throw Error('offline'); return { id: 'sent' }; };
    const { node, source } = variableInitializer(root + 'app/story-viewer.tsx', 'handleReply');
    const run = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'story.ts', { globals: {
      replyAccount: account, isReplyFocused: true, replyPending: { current: null }, isSendingReply: false, replyText: 'Original',
      isReplyCurrent: () => current, isReplyReady: true, isLiveMode: live, replyDraft: {}, replyScope: 'scope', setReplyRecoveryRevision() {},
      hasReplyRecipient: true, liveStoryUserId: 'peer', liveCurrentUserId: 'owner', dataSourceMode: live ? 'live' : 'local',
      isSyntheticStory: false, currentStory: { id: 'story' }, sendStoryReply: async target => {
        assert.equal(target.owner, 'owner'); assert.equal(target.recipient, 'peer'); assert.equal(target.isAccountCurrent(), true);
        const message = await send(); return live ? { live: message } : { local: [message] };
      },
      Crypto: { randomUUID: () => 'story-reply-id' }, appendLocalChatMessage: send, queryClient: { setQueryData: () => writes++ }, queryKeys: { messages: { thread: () => [], localThread: () => [] } },
      setIsSendingReply() {}, showSentReply: () => notices++, setReplyText: update => { text = update(text); },
      setIsReplyInputFocused() {}, replyInputRef: { current: { blur() {} } }, formatAppTime: () => '12:00',
    } });
    const first = run(); await run(); await first; assert.equal(sends, 1); assert.equal(text, 'New typing');
    assert.equal(writes, outcome === 'success' ? 1 : 0); assert.equal(notices, outcome === 'stale' ? 0 : 1);
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { voice, recorderFixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
