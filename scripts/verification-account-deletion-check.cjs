const assert = require('node:assert/strict');
const { journalFixture, P, Q, legacyKey, old, seedLegacy } = require('./verification-project-recovery-check.cjs');
const { fixture, A, B, uuid } = require('./verification-recovery-behavior-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const marker = (user = A, project = P) => `kurdlove:verification-deletion:v1:${encodeURIComponent(project)}:${user}`;
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Capture is inert; accepted cleanup removes the exact journal, not other owners/projects', async () => {
    const f = journalFixture(), j = f.journal, other = f.runtime(Q);
    await j.createVerificationAttempt(A); const b = await j.createVerificationAttempt(B), q = await other.createVerificationAttempt(A);
    const before = [...f.memory], remove = j.captureVerificationRecoveryDeletion(A);
    assert.deepEqual([...f.memory], before);
    await remove();
    assert.equal(f.memory.get(marker()), deleted);
    assert.equal(f.memory.has(j.verificationAttemptScope(A)), false);
    assert.equal((await j.readVerificationAttempt(B)).requestId, b.requestId);
    assert.equal((await other.readVerificationAttempt(A)).requestId, q.requestId);
    await assert.rejects(() => j.readVerificationAttempt(A));
    await assert.rejects(() => j.createVerificationAttempt(A));
  });
  await test('Restart blocks read/create/clear and synchronous continuation guards', async () => {
    const f = journalFixture(), a = await f.journal.createVerificationAttempt(A);
    await f.journal.captureVerificationRecoveryDeletion(A)();
    const restarted = f.runtime();
    await assert.rejects(() => restarted.readVerificationAttempt(A));
    await assert.rejects(() => restarted.createVerificationAttempt(A));
    await assert.rejects(() => restarted.clearVerificationAttempt(a));
    assert.throws(() => restarted.assertVerificationRecoveryActive(A));
    assert.equal(f.memory.size, 1);
  });
  await test('A failed marker write retires in memory and retries without erasing the journal first', async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
    f.once('set', () => { throw Error('disk'); });
    await assert.rejects(j.captureVerificationRecoveryDeletion(A)());
    assert.ok(f.memory.has(j.verificationAttemptScope(A)));
    assert.throws(() => j.assertVerificationRecoveryActive(A));
    await assert.rejects(() => j.readVerificationAttempt(A));
    await j.retryVerificationRecoveryDeletions();
    assert.equal(f.memory.size, 1); assert.equal(f.memory.get(marker()), deleted);
  });
  await test('Lost marker write acknowledgement reconciles committed retirement', async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
    f.once('set', action => { action(); throw Error('lost response'); });
    await j.captureVerificationRecoveryDeletion(A)();
    assert.equal(f.memory.size, 1);
  });
  for (const operation of ['get', 'remove']) await test(`Interrupted journal ${operation} retries after restart`, async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
    f.once(operation, () => { throw Error('disk'); });
    await assert.rejects(j.captureVerificationRecoveryDeletion(A)());
    assert.equal(f.memory.get(marker()), deleted);
    assert.ok(f.memory.has(j.verificationAttemptScope(A)));
    await f.runtime().retryVerificationRecoveryDeletions();
    assert.equal(f.memory.size, 1);
  });
  await test('Lost journal removal acknowledgement does not leave cleanup failed', async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
    f.once('remove', action => { action(); throw Error('lost response'); });
    await j.captureVerificationRecoveryDeletion(A)(); assert.equal(f.memory.size, 1);
  });
  await test('A failed startup enumeration preserves the durable marker for the next retry', async () => {
    const f = journalFixture(), j = f.journal, a = await j.createVerificationAttempt(A);
    await j.captureVerificationRecoveryDeletion(A)(); f.memory.set(j.verificationAttemptScope(A), JSON.stringify(a));
    const restarted = f.runtime(); f.once('keys', () => { throw Error('storage'); });
    await assert.rejects(() => restarted.retryVerificationRecoveryDeletions());
    assert.equal(f.memory.size, 2);
    await restarted.retryVerificationRecoveryDeletions(); assert.equal(f.memory.size, 1);
  });
  for (const otherRuntime of [false, true]) await test(`${otherRuntime ? 'Other' : 'Same'} runtime late write cannot return a usable attempt`, async () => {
    const f = journalFixture(), writer = f.journal, cleaner = otherRuntime ? f.runtime() : writer;
    const gate = deferred(), reached = deferred();
    f.once('set', async action => { reached.resolve(); await gate.promise; return action(); });
    const saving = writer.createVerificationAttempt(A), rejected = assert.rejects(saving);
    await reached.promise;
    const removing = cleaner.captureVerificationRecoveryDeletion(A)();
    if (otherRuntime) await removing; else await tick();
    assert.equal(f.memory.get(marker()), deleted);
    gate.resolve(); await rejected; await removing;
    await f.runtime().retryVerificationRecoveryDeletions();
    assert.equal(f.memory.size, 1);
  });
  await test('Hung legacy lookup cannot prevent marker persistence before app restart', async () => {
    const f = journalFixture(), j = f.journal, gate = deferred(), reached = deferred();
    f.memory.set(legacyKey, JSON.stringify(old));
    const reading = j.readVerificationAttempt(A, async () => { reached.resolve(); await gate.promise; return true; });
    const rejected = assert.rejects(reading); await reached.promise;
    const removing = j.captureVerificationRecoveryDeletion(A)(); await tick();
    assert.equal(f.memory.get(marker()), deleted);
    const restarted = f.runtime();
    await assert.rejects(() => restarted.readVerificationAttempt(A));
    await restarted.retryVerificationRecoveryDeletions();
    gate.resolve(); await rejected; await removing;
    assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
    assert.equal(f.memory.has(j.verificationAttemptScope(A)), false);
  });
  await test('Proven legacy identity is removed before the scoped proof is discarded', async () => {
    const f = journalFixture(), j = f.journal;
    f.memory.set(legacyKey, JSON.stringify(old)); await j.readVerificationAttempt(A, async () => true);
    await j.captureVerificationRecoveryDeletion(A)();
    assert.deepEqual(f.operations.filter(row => row.operation === 'remove').map(row => row.key), [legacyKey, j.verificationAttemptScope(A)]);
    assert.equal(f.memory.size, 1);
  });
  await test('Failed legacy removal retains scoped proof and retries after restart', async () => {
    const f = journalFixture(), j = f.journal;
    f.memory.set(legacyKey, JSON.stringify(old)); await j.readVerificationAttempt(A, async () => true);
    f.once('remove', () => { throw Error('storage'); });
    await assert.rejects(j.captureVerificationRecoveryDeletion(A)()); assert.equal(f.memory.size, 3);
    await f.runtime().retryVerificationRecoveryDeletions(); assert.equal(f.memory.size, 1);
  });
  for (const raw of ['{bad', JSON.stringify({ ...old, requestId: uuid(99) }), JSON.stringify({ ...old, mediaAssetId: uuid(99) })]) {
    await test(`Unproven replacement legacy data is preserved: ${raw}`, async () => {
      const f = journalFixture(), j = f.journal;
      f.memory.set(legacyKey, JSON.stringify(old)); await j.readVerificationAttempt(A, async () => true);
      f.memory.set(legacyKey, raw); await j.captureVerificationRecoveryDeletion(A)();
      assert.equal(f.memory.get(legacyKey), raw); assert.equal(f.memory.has(j.verificationAttemptScope(A)), false);
    });
  }
  await test('Unmigrated global legacy data is not assumed to belong to this project', async () => {
    const f = journalFixture(), j = f.journal;
    f.memory.set(legacyKey, JSON.stringify(old)); await j.captureVerificationRecoveryDeletion(A)();
    assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
  });
  await test('Corrupt owned journal is removed without touching other or unknown keys', async () => {
    const f = journalFixture(), j = f.journal, key = j.verificationAttemptScope(A);
    f.memory.set(key, '{bad'); f.memory.set(key + ':unknown', 'untouched'); f.memory.set('other-store', 'untouched');
    f.memory.set(legacyKey, JSON.stringify(old));
    await j.captureVerificationRecoveryDeletion(A)();
    assert.equal(f.memory.has(key), false);
    assert.equal(f.memory.get(key + ':unknown'), 'untouched'); assert.equal(f.memory.get('other-store'), 'untouched');
    assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
  });
  for (const value of ['', '{bad', '{}', JSON.stringify({ version: 1, accountDeleted: false })]) {
    await test(`Unreadable marker fails closed without erasing data: ${value}`, async () => {
      const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
      f.memory.set(marker(), value); const before = [...f.memory];
      await assert.rejects(() => j.readVerificationAttempt(A)); await assert.rejects(() => j.createVerificationAttempt(A));
      await j.retryVerificationRecoveryDeletions(); assert.deepEqual([...f.memory], before);
    });
  }
  for (const key of [marker(A, Q), marker('not-a-uuid'), marker() + ':unknown', marker().replace('https%3A', 'https%3a')]) {
    await test(`Startup ignores foreign or noncanonical marker: ${key}`, async () => {
      const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
      f.memory.set(key, deleted); const before = [...f.memory];
      await j.retryVerificationRecoveryDeletions(); assert.deepEqual([...f.memory], before);
    });
  }
  await test('Repeat deletion and maintenance remain idempotent', async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A);
    const remove = j.captureVerificationRecoveryDeletion(A);
    await Promise.all([remove(), remove(), j.retryVerificationRecoveryDeletions()]);
    assert.equal(f.memory.size, 1);
  });
  for (const userId of [null, '', 'invalid', 1]) await test(`Invalid owner never starts deletion: ${userId}`, () => {
    const f = journalFixture(); assert.throws(() => f.journal.captureVerificationRecoveryDeletion(userId));
    assert.equal(f.operations.length, 0);
  });
  for (const outcome of ['accepted', 'invalid', 'error', 'switched', 'cleanup-failed']) {
    await test(`Actual auth/journal integration: ${outcome}`, async () => {
      const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A); await j.createVerificationAttempt(B);
      const auth = authFixture({ userId: A, verificationRecovery: j });
      const request = auth.api.deleteLiveAccount(A, () => true);
      const done = ['invalid', 'error'].includes(outcome) ? assert.rejects(request) : request;
      await tick(); if (outcome === 'switched') auth.switchUser(B);
      if (outcome === 'cleanup-failed') f.once('remove', () => { throw Error('disk'); });
      auth.response.resolve(outcome === 'error' ? { error: Error('offline') }
        : { data: { data: outcome === 'invalid' ? { deleted: 'true' } : deletionReceipt() } });
      await done;
      if (['invalid', 'error'].includes(outcome)) assert.ok(await j.readVerificationAttempt(A));
      else await assert.rejects(() => j.readVerificationAttempt(A));
      assert.ok(await j.readVerificationAttempt(B)); assert.equal(auth.listeners.size, 0);
      if (outcome === 'switched') assert.ok(!auth.calls.some(call => ['logout', 'clear'].includes(call[0])));
      if (outcome === 'cleanup-failed') {
        assert.ok(auth.calls.some(call => call[0] === 'logout'));
        await f.runtime().retryVerificationRecoveryDeletions(); assert.equal(f.memory.has(j.verificationAttemptScope(A)), false);
      }
    });
  }
  for (const action of ['logout', 'alternative API deletion']) await test(`${action} does not retire Supabase verification`, async () => {
    const f = journalFixture(), j = f.journal; await j.createVerificationAttempt(A); const before = [...f.memory];
    const auth = authFixture({ userId: A, live: action === 'logout', verificationRecovery: j });
    if (action === 'logout') await auth.api.logoutLiveUser(A, () => true);
    else {
      const done = auth.api.deleteLiveAccount(A, () => true); await tick();
      auth.response.resolve({ data: { deleted: true, userId: A } }); await done;
    }
    assert.deepEqual([...f.memory], before);
  });
  await test('Hung verification cleanup cannot hold accepted deletion sign-out open', async () => {
    const gate = deferred();
    const auth = authFixture({ userId: A, verificationRecovery: { captureVerificationRecoveryDeletion: () => () => gate.promise },
      setTimeout: (fn, ms) => { assert.equal(ms, 5000); return setTimeout(fn, 10); } });
    const done = auth.api.deleteLiveAccount(A, () => true); await tick();
    auth.response.resolve({ data: { data: deletionReceipt() } });
    assert.equal(await done, true); assert.ok(auth.calls.some(call => call[0] === 'logout'));
    gate.resolve(); await tick();
  });
  for (const stage of ['storage:upload', 'media_assets:insert', 'profile_verifications:insert', 'profiles:read', 'profiles:update']) {
    await test(`Retirement during ${stage} prevents further same-runtime verification steps`, async () => {
      const f = fixture();
      f.once(stage, async action => { const value = action(); await f.journal.captureVerificationRecoveryDeletion(A)(); return value; });
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /restore/);
      assert.equal(f.calls.at(-1).stage, stage);
      assert.equal(f.memory.size, 1); assert.equal(f.memory.get(marker()), deleted);
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('Retired account cannot query latest pending request and bypass a missing journal', async () => {
    const f = fixture(); seedLegacy(f, 'request');
    await f.journal.captureVerificationRecoveryDeletion(A)(); f.calls.length = 0;
    await assert.rejects(() => f.api.fetchVerificationResumeState(A));
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
    assert.equal(f.calls.length + f.reads, 0); assert.equal(f.listeners.size, 0);
  });
  const failed = results.filter(row => row.status === 'FAIL').length;
  console.log(JSON.stringify({ passed: results.length - failed, failed,
    scope: 'Actual-source isolated storage, auth and verification transport fixtures. Not live deletion or cross-device erasure.', results }, null, 2));
  if (failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
