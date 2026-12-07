const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: eventFixture } = require('./local-event-recovery-check.cjs');
const { fixture: storyFixture, A, IMAGE } = require('./story-publication-journal-check.cjs');
const { journalFixture } = require('./verification-project-recovery-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const base = 'rork-2026-main/expo/lib/privacy/';
const statusFixture = () => loadSource(base + 'localCleanupStatus.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; };
function runtime(status, actions) {
  return loadSource(base + 'deviceRecoveryCleanup.ts', { imports: {
    './localCleanupStatus': status,
    '@/lib/events/localEventRecovery': { retryLocalEventRecoveryDeletions: actions[0] },
    '@/lib/events/liveEventRecovery': { retryLiveEventRecoveryDeletions: actions[6] ?? (async () => true) },
    '@/lib/services/liveServiceRecovery': { retryLiveServiceRecoveryDeletions: actions[8] ?? (async () => true) },
    '@/lib/services/serviceMediaEditRecovery': { retryServiceMediaEditRecoveryDeletions: actions[9] ?? (async () => true) },
    '@/lib/moderation/reportRecovery': { retryReportRecoveryDeletions: actions[7] ?? (async () => true) },
    '@/lib/stories/storyPublicationJournal': { retryStoryRecoveryDeletions: actions[1] },
    '@/lib/supabase/verificationAttempt': { retryVerificationRecoveryDeletions: actions[2] },
    '@/lib/messages/chatDraft': { retryChatDraftDeletions: actions[3] ?? (async () => true) },
    '@/lib/messages/messageOutbox': { retryMessageOutboxDeletions: actions[4] ?? (async () => true) },
    '@/lib/onboarding/onboardingDraft': { retryOnboardingDraftDeletions: actions[5] ?? (async () => true) },
    '@/lib/media/cameraInterruption': { retryCameraInterruptionDeletions: actions[10] ?? (async () => true) },
  } });
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Snapshot contains only an anonymous stable status; subscriptions unsubscribe', async () => {
    const s = statusFixture(), states = [], stop = s.subscribeLocalCleanupStatus(() => states.push(s.getLocalCleanupStatus()));
    assert.equal(s.getLocalCleanupStatus(), 'idle');
    await s.observeLocalRecoveryCleanup([Promise.reject(Error('private account/path/token'))]);
    assert.deepEqual(states, ['checking', 'pending']); stop();
    await s.checkLocalRecoveryCleanup(async () => true);
    assert.deepEqual(states, ['checking', 'pending']); assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  await test('Observer exceptions do not prevent cleanup', async () => {
    const s = statusFixture(); s.subscribeLocalCleanupStatus(() => { throw Error('view failed'); });
    await s.observeLocalRecoveryCleanup([Promise.resolve()]); assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  await test('Concurrent successful cleanup cannot clear an earlier failure', async () => {
    const s = statusFixture(), gate = deferred();
    await s.observeLocalRecoveryCleanup([Promise.reject(Error('disk'))]);
    const pending = s.observeLocalRecoveryCleanup([gate.promise]);
    assert.equal(s.getLocalCleanupStatus(), 'checking'); gate.resolve(); await pending;
    assert.equal(s.getLocalCleanupStatus(), 'pending');
  });
  await test('Late successful check cannot clear a newer failed deletion', async () => {
    const s = statusFixture(), gate = deferred(); const check = s.checkLocalRecoveryCleanup(() => gate.promise);
    await s.observeLocalRecoveryCleanup([Promise.reject(Error('new disk failure'))]);
    gate.resolve(true); await check; assert.equal(s.getLocalCleanupStatus(), 'pending');
    await s.checkLocalRecoveryCleanup(async () => true); assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  await test('A check cannot clear an unfinished direct cleanup', async () => {
    const s = statusFixture(), gate = deferred(); const pending = s.observeLocalRecoveryCleanup([gate.promise]);
    await s.checkLocalRecoveryCleanup(async () => true); assert.equal(s.getLocalCleanupStatus(), 'checking');
    gate.reject(Error('late failure')); await pending; assert.equal(s.getLocalCleanupStatus(), 'pending');
  });
  await test('Rapid foreground/manual retries share one operation', async () => {
    const s = statusFixture(), gate = deferred(); let runs = 0;
    const one = s.checkLocalRecoveryCleanup(() => { runs++; return gate.promise; });
    const two = s.checkLocalRecoveryCleanup(async () => { runs++; return true; });
    assert.equal(one, two); await tick(); assert.equal(runs, 1);
    gate.resolve(true); await one; assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  for (const value of [false, undefined, 'true', 1]) await test(`Only explicit completion clears a check: ${value}`, async () => {
    const s = statusFixture(); await s.checkLocalRecoveryCleanup(async () => value);
    assert.equal(s.getLocalCleanupStatus(), 'pending');
  });
  await test('Synchronous and asynchronous check failures are contained and retryable', async () => {
    const s = statusFixture();
    await s.checkLocalRecoveryCleanup(() => { throw Error('disk'); }); assert.equal(s.getLocalCleanupStatus(), 'pending');
    await s.checkLocalRecoveryCleanup(async () => { throw Error('disk'); }); assert.equal(s.getLocalCleanupStatus(), 'pending');
    await s.checkLocalRecoveryCleanup(async () => true); assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  for (let failed = 0; failed < 11; failed++) for (const mode of ['reject', 'incomplete']) await test(`All journals run despite journal ${failed} ${mode}`, async () => {
    const s = statusFixture(), calls = [];
    const r = runtime(s, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => async () => { calls.push(i); if (i === failed) { if (mode === 'reject') throw Error('disk'); return false; } return true; }));
    await r.retryDeviceRecoveryCleanup(); assert.deepEqual(calls, [0, 6, 8, 9, 7, 1, 2, 3, 4, 5, 10]); assert.equal(s.getLocalCleanupStatus(), 'pending');
  });
  await test('A hanging journal does not prevent other journals starting', async () => {
    const s = statusFixture(), gate = deferred(), calls = [];
    const r = runtime(s, [() => gate.promise, async () => { calls.push('story'); return true; }, async () => { calls.push('verification'); return true; }]);
    const pending = r.retryDeviceRecoveryCleanup(); await tick(); assert.deepEqual(calls, ['story', 'verification']);
    assert.equal(s.getLocalCleanupStatus(), 'checking'); gate.resolve(true); await pending; assert.equal(s.getLocalCleanupStatus(), 'idle');
  });
  for (const platform of ['web', 'ios', 'android']) await test(`Actual event journal reports pending then complete: ${platform}`, async () => {
    const f = eventFixture(platform); await f.save();
    f.state.fail = platform === 'web' ? 'before-write' : 'delete-key';
    await assert.rejects(f.api.captureLocalEventRecoveryDeletion('owner')());
    assert.equal(await f.api.retryLocalEventRecoveryDeletions(), false);
    f.state.fail = null; assert.equal(await f.api.retryLocalEventRecoveryDeletions(), true);
    f.reload(); assert.equal(await f.api.retryLocalEventRecoveryDeletions(), true);
  });
  await test('Actual story journal rediscovers failure after restart and later completes', async () => {
    const f = storyFixture(), j = f.journal(); await j.retainStoryPublication(A, A, IMAGE);
    f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
    await assert.rejects(j.captureStoryRecoveryDeletion(A)());
    const restarted = f.journal(); assert.equal(await restarted.retryStoryRecoveryDeletions(), false);
    f.state.hook = async () => {}; assert.equal(await restarted.retryStoryRecoveryDeletions(), true);
  });
  await test('Actual verification journal reports failed removal after restart', async () => {
    const f = journalFixture(); await f.journal.createVerificationAttempt(A);
    f.once('remove', () => { throw Error('disk'); }); await assert.rejects(f.journal.captureVerificationRecoveryDeletion(A)());
    const restarted = f.runtime(); f.once('remove', () => { throw Error('disk'); });
    assert.equal(await restarted.retryVerificationRecoveryDeletions(), false);
    assert.equal(await restarted.retryVerificationRecoveryDeletions(), true);
  });
  await test('Corrupt known verification marker is preserved and not called complete', async () => {
    const f = journalFixture(); await f.journal.captureVerificationRecoveryDeletion(A)();
    const key = [...f.memory.keys()].find(key => key.includes('verification-deletion'));
    f.memory.set(key, '{bad'); assert.equal(await f.runtime().retryVerificationRecoveryDeletions(), false);
    assert.equal(f.memory.get(key), '{bad');
  });
  for (const outcome of ['accepted', 'invalid', 'cleanup-failed', 'hung', 'switched']) await test(`Actual auth observer: ${outcome}`, async () => {
    const s = statusFixture(), gate = deferred();
    const f = authFixture({ cleanupStatus: s, setTimeout: fn => setTimeout(fn, 0),
      verificationRecovery: { captureVerificationRecoveryDeletion: () => async () => {
        if (outcome === 'cleanup-failed') throw Error('disk');
        if (outcome === 'hung') await gate.promise;
      } },
    });
    const pending = f.api.deleteLiveAccount('fixture-a', () => outcome !== 'switched' || !f.calls.some(c => c[0] === 'invoke'));
    await tick(); assert.equal(s.getLocalCleanupStatus(), 'idle');
    if (outcome === 'switched') f.switchUser('fixture-b');
    f.response.resolve({ data: { data: outcome === 'invalid' ? { deleted: true } : deletionReceipt() }, error: null });
    if (outcome === 'invalid') await assert.rejects(pending); else await pending;
    assert.equal(s.getLocalCleanupStatus(), outcome === 'hung' ? 'checking' : outcome === 'cleanup-failed' ? 'pending' : 'idle');
    if (outcome === 'hung') { gate.resolve(); await tick(); assert.equal(s.getLocalCleanupStatus(), 'idle'); }
    if (outcome === 'invalid') assert.equal(f.recoveryCalls.length, 0);
    if (outcome === 'switched') assert.equal(f.calls.some(c => c[0] === 'logout'), false);
  });
  const failures = results.filter(r => r.status === 'FAIL');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', passed: results.length - failures.length, failures, scope: 'Actual source with isolated storage/auth fixtures. No live deletion or physical-device acceptance.' }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
