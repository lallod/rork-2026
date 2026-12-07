const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, variableInitializer, loadSource } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/report.tsx';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function expression(name, globals) {
  const { node, source } = variableInitializer(file, name);
  return evaluate(`module.exports = ${node.getText(source)}`, 'report-callback.ts', { globals });
}
function fixture(options = {}) {
  let current = true;
  const calls = [], effects = [];
  const releasedImages = [];
  const imageLeases = loadSource('rork-2026-main/expo/lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => releasedImages.push(uri) },
  } });
  const evidenceImages = loadSource('rork-2026-main/expo/lib/media/pickedImageDraft.ts').createPickedImageDraft();
  const step = async (name, value) => { calls.push(name); await options[name]?.(); return value; };
  const globals = {
    ...imageLeases, evidenceImages,
    localEventReadBlocked: false,
    account: { userId: 'owner-a', isCurrent: () => current }, submitPending: { current: false }, pickerPending: { current: false }, safetyPending: { current: false },
    reportAttempted: { current: false }, submitted: false, submissionUncertain: false, isSubmitting: false, isPickingEvidence: false,
    durableReports: false, pendingReport: null, pendingReportRef: { current: null }, recoveryPhase: 'ready', recoveryLoading: { current: false }, reportConfirmed: { current: false },
    hasValidTarget: true, hasRecognizedTarget: true, isOwnTarget: false, isOwnLiveTarget: false, isCheckingTarget: false,
    targetType: 'post', targetId: 'post-a', localTargetId: undefined, reason: 'Spam', details: 'Unsent details',
    evidenceImageUris: ['file:///evidence.jpg'], MAX_REPORT_EVIDENCE_IMAGES: 3,
    isLiveMode: !options.local, dataSourceMode: options.local ? 'local' : 'live', liveTargetExists: !options.local,
    isSupabaseAuthEnabled: () => !options.rest, liveCurrentUserId: 'owner-a', authUserId: 'owner-a',
    isCurrentUserLoading: false, isCurrentUserError: false, currentUser: { id: 'owner-a', name: 'A' },
    selectedReportCategory: { slug: 'spam', severity: 'low' }, liveTargetIsSynthetic: false,
    pickImageUris: options => { options.lease?.adopt(['file:///picked.jpg'], ['file:///original.jpg']); return step('pick', ['file:///picked.jpg']); },
    getApiAuthToken: () => step('auth', 'token-a'),
    uploadSupabaseReportImages: () => step('upload', [{ id: 'media-a', path: 'owner-a/evidence.jpg' }]),
    createLiveReport: (payload, owner) => { effects.push(['payload', payload, owner]); return step('create', 'report-a'); },
    finalizeSupabaseReportImages: () => step('finalize'), discardSupabaseReportImages: () => step('discard'),
    getReportSubmitError: (_error, fallback) => fallback,
    appendLocalModerationItem: async (_owner, _item, isCurrent) => { await step('read'); if (!isCurrent()) return; await step('save'); },
    LocalModerationStorageError: class extends Error {}, randomUUID: () => 'uuid', mapReportSeverityToModerationCard: value => value,
    draftNavigation: { requestLeave: callback => effects.push(['requestLeave', callback]), allowSavedExit: () => effects.push(['allowExit']) },
    goBackOrReplace: path => effects.push(['navigate', path]),
    queryKeys: loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys,
    queryClient: { getQueryData: () => undefined, setQueryData: (...args) => effects.push(['cache', ...args]), invalidateQueries: (...args) => { effects.push(['invalidate', ...args]); return Promise.resolve(); } },
    reportedProfileId: 'profile-b', pendingSafetyAction: null,
    setSyntheticProfileInteraction: (...args) => { effects.push(['syntheticArgs', ...args]); return step('safety'); },
    fetchLiveUserPreferences: () => step('preferences', {}), fetchLocalUserPreferences: () => step('preferences', {}),
    updateLiveUserPreferences: () => step('safety', {}), updateLocalUserPreferences: () => step('safety', {}),
  };
  for (const name of ['IsSubmitting', 'Submitted', 'SavedLocally', 'SubmitError', 'IsPickingEvidence', 'EvidenceImageUris', 'PendingSafetyAction', 'SafetyActionNotice', 'SubmissionUncertain']) {
    globals['set' + name] = value => effects.push([name, value]);
  }
  return { globals, calls, effects, releasedImages, stale: () => { current = false; evidenceImages.release(); }, run: (name, ...args) => expression(name, globals)(...args) };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const action of ['handleSubmit', 'pickEvidenceImages', 'handleSafetyActionAfterReport']) {
    await test(`${action}: stale callback is inert`, async () => {
      const f = fixture(); f.stale(); await f.run(action, 'hide'); assert.deepEqual(f.calls, []); assert.deepEqual(f.effects, []);
    });
    const phase = action === 'handleSubmit' ? 'upload' : action === 'pickEvidenceImages' ? 'pick' : 'preferences';
    await test(`${action}: repeated same-render invocation starts once`, async () => {
      const gate = deferred(), f = fixture({ [phase]: () => gate.promise });
      const pending = f.run(action, 'hide'); await tick(); const second = f.run(action, 'hide'); await tick();
      const count = f.calls.filter(call => call === phase).length; gate.resolve(); await pending; await second;
      assert.equal(count, 1);
    });
    await test(`${action}: late ${phase} cannot affect a departed form`, async () => {
      const gate = deferred(), f = fixture({ [phase]: () => gate.promise });
      const pending = f.run(action, 'hide'); await tick(); const before = f.effects.length; f.stale(); gate.resolve(); await pending;
      assert.equal(f.effects.length, before); assert.equal(f.calls.includes('create'), false); assert.equal(f.calls.includes('safety'), false);
    });
  }
  for (const ref of ['submitPending', 'pickerPending']) await test(`${ref}: synchronously blocks report submission`, async () => {
    const f = fixture(); f.globals[ref].current = true; await f.run('handleSubmit'); assert.deepEqual(f.calls, []);
  });
  await test('Close requests unsaved-change protection', () => {
    const f = fixture(); f.run('closeReport'); assert.equal(f.effects[0]?.[0], 'requestLeave');
  });
  for (const local of [false, true]) await test(`${local ? 'local' : 'live'}: success exits draft mode after persistence`, async () => {
    const f = fixture({ local }); await f.run('handleSubmit');
    assert.ok(f.effects.some(item => item[0] === 'Submitted' && item[1] === true));
    assert.ok(f.effects.some(item => item[0] === 'allowExit')); assert.equal(f.globals.submitPending.current, false);
    if (!local) assert.equal(f.effects.find(item => item[0] === 'payload')[2], 'owner-a');
  });
  await test('Confirmed report remains successful when local journal finalization fails', async () => {
    const f = fixture({ finalize: async () => { throw new Error('disk full'); } }); await f.run('handleSubmit');
    assert.equal(f.calls.includes('discard'), false); assert.ok(f.effects.some(item => item[0] === 'Submitted' && item[1] === true));
  });
  await test('Unknown report result retains private evidence and blocks blind repeat submission', async () => {
    const f = fixture({ create: async () => { throw new Error('response lost'); } }); await f.run('handleSubmit'); await f.run('handleSubmit');
    assert.equal(f.calls.filter(call => call === 'create').length, 1); assert.equal(f.calls.includes('discard'), false);
    assert.ok(f.effects.some(item => item[0] === 'SubmissionUncertain' && item[1] === true));
  });
  await test('Local storage failure does not publish optimistic cache or success', async () => {
    const f = fixture({ local: true, save: async () => { throw new Error('disk full'); } }); await f.run('handleSubmit');
    assert.equal(f.effects.some(item => item[0] === 'cache' || item[0] === 'allowExit'), false);
  });
  await test('Failed local read is not replaced with an incomplete cached moderation queue', async () => {
    const f = fixture({ local: true, read: async () => { throw new Error('read failed'); } }); await f.run('handleSubmit'); assert.equal(f.calls.includes('save'), false);
  });
  for (const [name, value] of [['reason', 'Spam'], ['details', ' '], ['evidenceImageUris', ['file:///evidence.jpg']]]) await test(`Draft protection includes ${name}`, () => {
    const clean = { submitted: false, pendingReport: null, reason: null, details: '', evidenceImageUris: [] };
    assert.equal(expression('hasDraft', clean), false);
    assert.equal(expression('hasDraft', { ...clean, [name]: value }), true);
    assert.equal(expression('hasDraft', { ...clean, [name]: value, submitted: true }), false);
  });
  await test('Account, mode, target and every contextual parent change the mounted form key', () => {
    const context = { authUserId: 'a', localOwnerId: '', dataSourceMode: 'live', targetType: 'comment', targetId: 'c1', reportQuestionId: 'q1', reportPostId: 'p1', reportProviderId: 's1', reportConversationId: 'chat1' };
    const original = expression('formKey', context);
    for (const key of Object.keys(context)) assert.notEqual(expression('formKey', { ...context, [key]: 'changed' }), original, key);
    assert.match(fs.readFileSync(file, 'utf8'), /<ReportForm key=\{formKey\}/);
  });
  for (const phase of ['create', 'finalize', 'auth', 'read', 'save']) await test(`Late ${phase} completion has no current-form effects`, async () => {
    const gate = deferred(), f = fixture({ local: ['read', 'save'].includes(phase), rest: phase === 'auth', [phase]: () => gate.promise });
    const pending = f.run('handleSubmit'); await tick(); assert.ok(f.calls.includes(phase));
    const before = f.effects.length; f.stale(); gate.resolve(); await pending;
    assert.equal(f.effects.length, before); assert.equal(f.globals.submitPending.current, false);
  });
  for (const phase of ['upload', 'create', 'save']) await test(`Late ${phase} failure has no current-form errors`, async () => {
    const gate = deferred(), f = fixture({ local: phase === 'save', [phase]: async () => { await gate.promise; throw new Error('private backend detail'); } });
    const pending = f.run('handleSubmit'); await tick(); const before = f.effects.length; f.stale(); gate.resolve(); await pending;
    assert.equal(f.effects.length, before); assert.equal(f.globals.submitPending.current, false);
  });
  await test('Upload failure remains retryable without losing text, reason or image selection', async () => {
    let fail = true;
    const f = fixture({ upload: async () => { if (fail) throw new Error('private backend detail'); } });
    await f.run('handleSubmit'); assert.equal(f.globals.reportAttempted.current, false); assert.equal(f.calls.includes('create'), false);
    assert.equal(JSON.stringify(f.effects).includes('private backend detail'), false);
    assert.equal(f.globals.details, 'Unsent details'); assert.equal(f.globals.reason, 'Spam'); assert.equal(f.globals.evidenceImageUris.length, 1);
    fail = false; await f.run('handleSubmit'); assert.equal(f.calls.filter(item => item === 'create').length, 1);
  });
  await test('Confirmed same-render callback cannot submit a second report', async () => {
    const f = fixture(); await f.run('handleSubmit'); await f.run('handleSubmit'); assert.equal(f.calls.filter(item => item === 'create').length, 1);
  });
  await test('Supabase submission never requests the legacy API token', async () => {
    const f = fixture(); await f.run('handleSubmit'); assert.equal(f.calls.includes('auth'), false);
  });
  for (const overrides of [{ isOwnTarget: true }, { isOwnLiveTarget: true }, { hasValidTarget: false }, { reason: null }, { isCurrentUserLoading: true }, { isCurrentUserError: true }, { liveCurrentUserId: '' }]) await test(`Invalid input is rejected before upload: ${Object.keys(overrides)[0]}`, async () => {
    const f = fixture(); Object.assign(f.globals, overrides); await f.run('handleSubmit'); assert.deepEqual(f.calls, []); assert.ok(f.effects.some(item => item[0] === 'SubmitError'));
  });
  for (const ref of ['submitPending', 'pickerPending', 'reportAttempted']) await test(`Evidence picker respects ${ref}`, async () => {
    const f = fixture(); f.globals[ref].current = true; await f.run('pickEvidenceImages'); assert.deepEqual(f.calls, []);
  });
  await test('Evidence picker deduplicates and caps selected images at three', async () => {
    const f = fixture(); f.globals.pickImageUris = async () => ['one', 'two', 'three', 'four', 'one'];
    await f.run('pickEvidenceImages');
    const update = f.effects.find(item => item[0] === 'EvidenceImageUris')[1];
    assert.equal(JSON.stringify(update(['one'])), JSON.stringify(['one', 'two', 'three']));
    assert.equal(f.globals.pickerPending.current, false);
  });
  await test('Picker failure is handled without an unhandled rejection', async () => {
    const f = fixture({ pick: async () => { throw new Error('private picker detail'); } }); await f.run('pickEvidenceImages');
    assert.equal(f.globals.pickerPending.current, false); assert.equal(JSON.stringify(f.effects).includes('private picker detail'), false);
    assert.ok(f.effects.some(item => item[0] === 'SubmitError'));
  });
  for (const synthetic of [false, true]) for (const fails of [false, true]) await test(`${synthetic ? 'synthetic' : 'real'} safety ${fails ? 'failure' : 'success'} after account switch is inert`, async () => {
    const gate = deferred(), f = fixture({ safety: async () => { await gate.promise; if (fails) throw new Error('offline'); } });
    f.globals.liveTargetIsSynthetic = synthetic; const pending = f.run('handleSafetyActionAfterReport', 'block'); await tick();
    const before = f.effects.length; f.stale(); gate.resolve(); await pending; assert.equal(f.effects.length, before); assert.equal(f.globals.safetyPending.current, false);
  });
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results }, null, 2));
  process.exitCode = results.some(item => item.status === 'FAIL') ? 1 : 0;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, expression };
