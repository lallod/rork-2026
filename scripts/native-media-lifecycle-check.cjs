const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { mediaActivityFixture } = require('./lib/media-activity-fixture.cjs');
const { imageManipulatorFixture } = require('./lib/image-manipulator-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const { fixture: outboxFixture } = require('./chat-outbox-draft-recovery-check.cjs');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function recorder(platform = 'ios', options = {}) {
  const life = mediaActivityFixture(platform), calls = [];
  let session;
  const step = async name => { calls.push(name); await options.step?.(name, life, session); };
  const create = loadSource(root + 'lib/messages/voiceRecordingSession.ts', { imports: { '@/lib/media/mediaActivity': life.api } }).createVoiceRecordingSession;
  session = create({ uri: 'file:///recording.m4a', prepareToRecordAsync: () => step('prepare'),
    record: () => calls.push('record'), stop: () => step('stop') }, {
    requestPermission: async () => { await step('permission'); return { granted: options.granted !== false }; },
    setMode: mode => step(mode.allowsRecording ? 'mode' : 'reset'),
  }, () => life.state.current);
  return { life, session, calls, current: () => life.state.current };
}
async function main() {
  for (const platform of ['ios', 'android', 'web']) {
    for (const initial of ['background', 'inactive', null]) await test(`${platform}: no dialog starts while ${initial}`, async () => {
      const f = mediaActivityFixture(platform); f.AppState.currentState = initial;
      const activity = f.api.createMediaActivity(() => true); let calls = 0;
      assert.equal(await activity.dialog(async () => ++calls), null); assert.equal(calls, 0);
      activity.dispose(); assert.equal(f.listenerCount(), 0);
    });
    for (const late of [false, true]) await test(`${platform}: expected dialog return, late foreground=${late}`, async () => {
      const f = mediaActivityFixture(platform); let interrupted = 0;
      const activity = f.api.createMediaActivity(() => f.state.current, () => interrupted++);
      let resolved = false;
      const pending = activity.dialog(async () => {
        f.emit('change', platform === 'ios' ? 'inactive' : 'background');
        if (platform === 'android') f.emit('blur');
        if (!late) { f.emit('change', 'active'); f.emit('focus'); }
        return 'photo';
      }).then(value => { resolved = true; return value; });
      await tick();
      if (late) { assert.equal(resolved, false); assert.equal(activity.isCurrent(), false);
        f.emit('change', 'active'); if (platform === 'android') { await tick(); assert.equal(resolved, false); f.emit('focus'); } }
      assert.equal(await pending, 'photo'); assert.equal(activity.isCurrent(), true); assert.equal(interrupted, 0);
      f.emit('change', 'background'); f.emit('change', 'active');
      assert.equal(activity.isCurrent(), false); assert.equal(interrupted, 1);
      assert.equal(await activity.dialog(async () => 'stale'), null); activity.dispose(); assert.equal(f.listenerCount(), 0);
    });
    for (const exit of ['owner', 'dispose', 'timeout', 'late-active']) await test(`${platform}: dialog return cancels on ${exit}`, async () => {
      const f = mediaActivityFixture(platform); const activity = f.api.createMediaActivity(() => f.state.current);
      const pending = activity.dialog(async () => { f.emit('change', 'background'); return 'photo'; }); await tick();
      if (exit === 'owner') f.state.current = false;
      if (exit === 'dispose') activity.dispose();
      if (exit === 'timeout' || exit === 'late-active') f.state.time = 5_001;
      f.emit('change', exit === 'late-active' ? 'active' : 'background'); assert.equal(await pending, null); activity.dispose(); assert.equal(f.listenerCount(), 0);
    });
    await test(`${platform}: overlapping dialogs cannot launch twice`, async () => {
      const f = mediaActivityFixture(platform); const activity = f.api.createMediaActivity(() => true);
      let release; const gate = new Promise(resolve => { release = resolve; });
      const pending = activity.dialog(() => gate); assert.equal(await activity.dialog(async () => 'duplicate'), null);
      release('photo'); assert.equal(await pending, 'photo'); activity.dispose();
    });
  }
  await test('Android notification shade interrupts without an AppState change', () => {
    const f = mediaActivityFixture('android'); const activity = f.api.createMediaActivity(() => true);
    f.emit('blur'); f.emit('focus'); assert.equal(activity.isCurrent(), false); activity.dispose();
  });
  for (const method of ['pickImageUris', 'takeImageUri']) for (const phase of ['permission', 'picker', 'convert']) await test(`${method}: ${phase} lifecycle uses actual picker`, async () => {
    const f = mediaActivityFixture('android'), released = [], calls = [], alerts = [];
    const step = async name => { calls.push(name); if (name === phase) { f.emit('change', 'background'); f.emit('blur');
      if (phase !== 'convert') { setImmediate(() => { f.emit('change', 'active'); f.emit('focus'); }); } else { f.emit('change', 'active'); f.emit('focus'); } } };
    const pick = async () => { await step('picker'); return { canceled: false, assets: [{ uri: 'file:///source', width: 800, height: 800 }] }; };
    const permission = async () => { await step('permission'); return { granted: true }; };
    const manipulator = imageManipulatorFixture(async () => { await step('convert'); return { uri: 'file:///private', width: 800, height: 800 }; });
    const picker = loadSource(root + 'lib/media/imagePicker.ts', { imports: {
      './mediaActivity': f.api, './releaseSanitizedImage': { releaseSanitizedImage: uri => released.push(uri) },
      '@/lib/ui/alerts': { showAppAlert: (...args) => alerts.push(args) },
      'expo-image-picker': { requestMediaLibraryPermissionsAsync: permission, requestCameraPermissionsAsync: permission, launchImageLibraryAsync: pick, launchCameraAsync: pick },
      'expo-image-manipulator': manipulator.expo, './manipulateImage': manipulator.api,
    } });
    const result = await picker[method]();
    if (phase === 'convert') { assert.ok(result === null || result.length === 0); assert.deepEqual(released, ['file:///private']); }
    else assert.equal(typeof result === 'string' ? result : result[0], 'file:///private');
    assert.equal(alerts.length, 0); assert.equal(f.listenerCount(), 0);
    assert.ok(manipulator.resources.every(({ context, image }) => context.releases === 1 && image.releases === 1));
  });
  for (const platform of ['ios', 'android']) {
    await test(`${platform}: microphone prompt does not cancel intentional recording`, async () => {
      const f = recorder(platform, { step: (name, life) => { if (name === 'permission') {
        life.emit('change', 'inactive'); if (platform === 'android') life.emit('blur');
        setImmediate(() => { life.emit('change', 'active'); life.emit('focus'); });
      } } });
      assert.equal(await f.session.start(f.current), 'recording'); assert.equal(f.session.isRecording, true);
      assert.equal(await f.session.finish(f.current), 'file:///recording.m4a'); assert.equal(f.life.listenerCount(), 0);
    });
    for (const phase of ['mode', 'prepare', 'recording', 'stop']) await test(`${platform}: interrupted ${phase} cannot return sendable audio`, async () => {
      const f = recorder(platform, { step: (name, life) => { if (name === phase) { life.emit('change', 'background'); life.emit('change', 'active'); } } });
      const result = await f.session.start(f.current);
      if (phase === 'recording') { f.life.emit(platform === 'android' ? 'blur' : 'change', 'inactive'); f.life.emit('change', 'active'); f.life.emit('focus'); }
      if (['mode', 'prepare'].includes(phase)) assert.equal(result, 'cancelled');
      assert.equal(await f.session.finish(f.current), null); await f.session.cancel(); assert.equal(f.session.isRecording, false); assert.equal(f.life.listenerCount(), 0);
    });
  }
  for (const status of [{ hasError: true }, { mediaServicesDidReset: true }, { isFinished: true }]) await test(`Native recorder interruption ${JSON.stringify(status)}`, async () => {
    const f = recorder(); await f.session.start(f.current); f.session.handleStatus({ hasError: false, isFinished: false, ...status });
    assert.equal(await f.session.finish(f.current), null); await f.session.cancel(); assert.equal(f.life.listenerCount(), 0);
  });
  await test('Expected recorder stop callback does not cancel a successful finish', async () => {
    const f = recorder('android', { step: (name, life, session) => { if (name === 'stop') session.handleStatus({ hasError: false, isFinished: true }); } });
    await f.session.start(f.current); assert.equal(await f.session.finish(f.current), 'file:///recording.m4a'); assert.equal(f.life.listenerCount(), 0);
  });
  await test('Recorder error while stopping cannot hand off an invalid audio file', async () => {
    const f = recorder('ios', { step: (name, life, session) => { if (name === 'stop') session.handleStatus({ hasError: true, isFinished: true }); } });
    await f.session.start(f.current); assert.equal(await f.session.finish(f.current), null); await f.session.cancel(); assert.equal(f.life.listenerCount(), 0);
  });
  for (const phase of ['permission', 'prepare', 'stop', 'reset']) await test(`Recorder ${phase} exception removes lifecycle listeners`, async () => {
    let fail = true; const f = recorder('ios', { step: name => { if (name === phase && fail) throw Error('injected'); } });
    if (['stop', 'reset'].includes(phase)) { await f.session.start(f.current); await assert.rejects(() => f.session.finish(f.current)); }
    else await assert.rejects(() => f.session.start(f.current));
    assert.equal(f.life.listenerCount(), 0); fail = false; await f.session.cancel();
  });
  for (const type of ['image', 'voice']) for (const returned of [false, true]) await test(`${type}: acknowledged send interrupted, return=${returned}, no retransmission`, async () => {
    const f = outboxFixture(), c = f.chat(); let current = true, resumed = 0;
    c.globals.latestMessageForeground.current.isCurrent = () => returned;
    c.globals.setMessageRecoveryRevision = update => { resumed = update(resumed); };
    f.state.hook = phase => { if (phase === 'send') current = false; };
    const run = callback('appendDraftAttachment', c.globals);
    assert.equal(await run(type, 'Media', 'https://media.test/file', {}, () => current), false);
    const rows = await f.outbox.loadPendingLiveMessages('owner', 'peer'); assert.equal(rows.length, 1); assert.equal(rows[0].confirmed, true);
    assert.equal(c.state.notices.length, 0); assert.equal(c.state.cache.length, 0); assert.equal(resumed, returned ? 1 : 0);
    const restart = outboxFixture(f.memory); await restart.chat().retry();
    assert.equal(restart.state.sends.length, 0); assert.equal((await restart.outbox.loadPendingLiveMessages('owner', 'peer')).length, 0);
  });
  for (const type of ['image', 'voice']) for (const phase of ['prepare', 'send', 'account']) await test(`${type}: ${phase} cannot invent acknowledgement`, async () => {
    const f = outboxFixture(), c = f.chat(); let current = true;
    const original = c.globals.preparePendingLiveMessage;
    if (phase === 'prepare') c.globals.preparePendingLiveMessage = async (...args) => { const row = await original(...args); current = false; return row; };
    f.state.hook = operation => { if (operation === 'send') { if (phase === 'account') c.state.current = false; else { current = false; throw Error('response lost'); } } };
    assert.equal(await callback('appendDraftAttachment', c.globals)(type, 'Media', 'https://media.test/file', {}, () => current), false);
    const rows = await f.outbox.loadPendingLiveMessages('owner', 'peer'); assert.equal(rows.length, 1); assert.notEqual(rows[0].confirmed, true);
    assert.equal(f.state.sends.length, phase === 'prepare' ? 0 : 1); assert.equal(c.state.notices.length, 0);
  });
  for (const type of ['image', 'voice']) await test(`${type}: confirmed local save can recover after background`, async () => {
    const local = localSendFixture(), c = screen({ live: false }); let current = true;
    c.globals.localSendAttempts.current = local.attempts;
    c.globals.appendLocalChatMessage = async (...args) => { await local.threads.appendLocalChatMessage(...args); current = false; };
    assert.equal(await callback('appendDraftAttachment', c.globals)(type, 'Media', 'file:///media', {}, () => current), false);
    const rows = await local.attempts.loadUnbound('owner', 'peer'); assert.equal(rows.length, 1);
    await local.attempts.recoverConfirmed('owner', 'peer', local.drafts.finalizeChatDraft, () => true);
    assert.equal((await local.attempts.loadUnbound('owner', 'peer')).length, 0); assert.equal(c.state.notices.length, 0);
  });
  for (const type of ['image', 'voice']) await test(`${type}: failed local write removes only its optimistic row after interruption`, async () => {
    const c = screen({ live: false }); let current = true;
    c.globals.appendLocalChatMessage = async () => { current = false; throw Error('disk'); };
    assert.equal(await callback('appendDraftAttachment', c.globals)(type, 'Media', 'file:///media', {}, () => current), false);
    assert.equal(c.state.cache.length, 2); assert.equal(c.state.notices.length, 0);
  });
  for (const phase of ['dialog', 'upload']) await test(`Actual image handler ${phase} boundary`, async () => {
    const life = mediaActivityFixture('android'), c = screen();
    c.globals.createMediaActivity = life.api.createMediaActivity;
    c.globals.pickImageUris = async config => config.activity.dialog(async () => {
      if (phase === 'dialog') { life.emit('change', 'background'); life.emit('blur');
        setImmediate(() => { life.emit('change', 'active'); life.emit('focus'); }); }
      return ['file:///selected'];
    });
    c.globals.uploadSupabaseMessageImage = async () => {
      if (phase === 'upload') { life.emit('blur'); life.emit('focus'); }
      return { url: 'https://media.test/image', id: 'asset', path: 'owner/path' };
    };
    await callback('handleImageAttachment', c.globals)();
    assert.equal(c.state.calls.includes('send'), phase === 'dialog'); assert.equal(life.listenerCount(), 0);
    assert.equal(c.globals.imagePending.current, false);
  });
  await test('Actual voice handler cannot upload or send after its foreground epoch changes', async () => {
    const c = screen(); let current = true;
    c.globals.latestMessageForeground = { current: { isCurrent: () => current } };
    Object.assign(c.globals, { voicePending: { current: false }, audioRecorderState: { durationMillis: 1000 }, formatVoiceDuration: () => '0:01',
      setIsPreparingVoice() {}, setIsVoiceUploading() {}, voiceSession: { isRecording: true, finish: async guard => { assert.equal(guard(), true); current = false; return 'file:///voice'; } },
      uploadSupabaseMessageAudio() { throw Error('Must not upload'); },
    });
    await callback('handleVoiceAttachment', c.globals)(); assert.equal(c.state.calls.length, 0); assert.equal(c.state.notices.length, 0);
  });
  for (const live of [true, false]) await test(`Media cache failure is not a delivery failure, live=${live}`, async () => {
    const c = screen({ live }); c.globals.queryClient.setQueryData = () => { throw Error('cache'); };
    assert.equal(await c.append('image', 'Media'), true); assert.equal(c.state.notices.length, 0);
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
