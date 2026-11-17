const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixture, A, B, IMAGE } = require('./story-publication-journal-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const results = [], tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
const save = (j, owner = A, request = randomUUID(), image = IMAGE) => j.retainStoryPublication(owner, request, image);
async function main() {
  await test('Capture does not delete; accepted cleanup removes multiple owned attempts', async () => {
    const f = fixture(), j = f.journal(); const record = await save(j); await save(j); const before = [...f.storage];
    const remove = j.captureStoryRecoveryDeletion(A); assert.deepEqual([...f.storage], before);
    await remove(); assert.equal(f.storage.size, 1); assert.equal((await j.readStoryRecovery(A)).length, 0);
    await assert.rejects(() => j.requireStoryPublication(record)); await assert.rejects(() => save(j)); assert.equal(f.calls.length, 0);
  });
  await test('Owner and project captured before network wait remain isolated', async () => {
    const f = fixture(), j = f.journal(); await save(j); await save(j, B); const remove = j.captureStoryRecoveryDeletion(A);
    f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://other.test'; await save(j); await remove();
    assert.equal((await j.readStoryRecovery(A)).length, 1);
    f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://staging.example.test'; assert.equal((await j.readStoryRecovery(A)).length, 0);
    assert.equal((await j.readStoryRecovery(B)).length, 1);
  });
  await test('Deletion marker blocks reads and writes after restart', async () => {
    const f = fixture(), j = f.journal(); await save(j); await j.captureStoryRecoveryDeletion(A)();
    const restarted = f.journal(); assert.equal((await restarted.readStoryRecovery(A)).length, 0); await assert.rejects(() => save(restarted));
  });
  await test('Failed marker write stays blocked in memory and can retry', async () => {
    const f = fixture(), j = f.journal(); await save(j); f.state.hook = async phase => { if (phase === 'set') throw Error('disk'); };
    await assert.rejects(j.captureStoryRecoveryDeletion(A)()); assert.equal((await j.readStoryRecovery(A)).length, 0); await assert.rejects(() => save(j));
    f.state.hook = async () => {}; await j.retryStoryRecoveryDeletions(); assert.equal(f.storage.size, 1);
    await assert.rejects(() => save(f.journal()));
  });
  await test('Lost marker acknowledgement reconciles the durable decision', async () => {
    const f = fixture(), j = f.journal(); await save(j); f.state.hook = async phase => { if (phase === 'set-ack') throw Error('lost'); };
    await j.captureStoryRecoveryDeletion(A)(); assert.equal(f.storage.size, 1);
  });
  for (const failure of ['keys', 'remove']) await test(`Partial ${failure} failure retries after restart`, async () => {
    const f = fixture(), j = f.journal(); await save(j); await save(j);
    f.state.hook = async phase => { if (phase === failure) throw Error('disk'); };
    await assert.rejects(j.captureStoryRecoveryDeletion(A)());
    f.state.hook = async () => {}; const restarted = f.journal(); assert.equal((await restarted.readStoryRecovery(A)).length, 0);
    await restarted.retryStoryRecoveryDeletions(); assert.equal(f.storage.size, 1);
  });
  await test('Same-runtime late writer settles before cleanup and cannot return recoverable state', async () => {
    const f = fixture(), j = f.journal(), gate = deferred(); let writes = 0;
    f.state.hook = async phase => { if (phase === 'set' && ++writes === 1) await gate.promise; };
    const saving = save(j), rejected = assert.rejects(saving); await tick(); const removing = j.captureStoryRecoveryDeletion(A)();
    gate.resolve(); await rejected; await removing; assert.equal(f.storage.size, 1);
  });
  await test('Other-runtime late payload cannot overwrite marker; maintenance removes it', async () => {
    const f = fixture(), writer = f.journal(), cleaner = f.journal(), gate = deferred(); let writes = 0;
    f.state.hook = async phase => { if (phase === 'set' && ++writes === 1) await gate.promise; };
    const saving = save(writer), rejected = assert.rejects(saving); await tick();
    await cleaner.captureStoryRecoveryDeletion(A)(); gate.resolve(); await rejected;
    assert.equal((await writer.readStoryRecovery(A)).length, 0); await f.journal().retryStoryRecoveryDeletions(); assert.equal(f.storage.size, 1);
  });
  await test('Concurrent conflicting same-ID retains cannot overwrite the winner', async () => {
    const f = fixture(), j = f.journal(), request = randomUUID();
    const first = save(j, A, request), second = assert.rejects(save(j, A, request, B)); await first; await second;
    assert.equal((await j.readStoryRecovery(A))[0].record.mediaAssetId, IMAGE);
  });
  await test('Concurrent identical retains return the original immutable timestamp', async () => {
    const f = fixture(), j = f.journal(), request = randomUUID();
    const [one, two] = await Promise.all([save(j, A, request), save(j, A, request)]); assert.deepEqual(one, two); assert.equal(f.storage.size, 1);
  });
  await test('Repeated cleanup and simultaneous maintenance are idempotent', async () => {
    const f = fixture(), j = f.journal(); await save(j); const remove = j.captureStoryRecoveryDeletion(A);
    await Promise.all([remove(), remove(), j.retryStoryRecoveryDeletions()]); assert.equal(f.storage.size, 1);
  });
  await test('Malformed owned request is erased; unknown suffix and other stores remain', async () => {
    const f = fixture(), j = f.journal(); await save(j); const key = [...f.storage.keys()][0];
    f.storage.set(key, '{bad'); f.storage.set(key + ':unknown', 'untouched'); f.storage.set('another-store', 'untouched');
    await j.captureStoryRecoveryDeletion(A)(); assert.equal(f.storage.has(key), false);
    assert.equal(f.storage.get(key + ':unknown'), 'untouched'); assert.equal(f.storage.get('another-store'), 'untouched');
  });
  for (const suffix of [`bad%:${A}`, `https%3A%2F%2Fstaging.example.test:invalid`, `https%3A%2F%2Fstaging.example.test%2F:${A}`, `null:${A}`]) {
    await test(`Malformed marker scope preserved: ${suffix}`, async () => {
      const f = fixture(), j = f.journal(); await save(j);
      f.storage.set('kurdlove:story-deletion:v1:' + suffix, JSON.stringify({ version: 1, accountDeleted: true }));
      const before = [...f.storage]; await j.retryStoryRecoveryDeletions(); assert.deepEqual([...f.storage], before);
    });
  }
  await test('Unreadable marker fails closed without erasing its journal', async () => {
    const f = fixture(), j = f.journal(); await save(j);
    f.storage.set(`kurdlove:story-deletion:v1:https%3A%2F%2Fstaging.example.test:${A}`, '{bad'); const before = [...f.storage];
    await assert.rejects(() => j.readStoryRecovery(A)); await assert.rejects(() => save(j));
    await j.retryStoryRecoveryDeletions(); assert.deepEqual([...f.storage], before);
  });
  for (const id of [null, undefined, '', '../owner', 123]) await test(`Invalid owner never starts deletion: ${id}`, () => {
    const f = fixture(); assert.throws(() => f.journal().captureStoryRecoveryDeletion(id)); assert.equal(f.storage.size, 0);
  });
  for (const outcome of ['accepted', 'invalid', 'error', 'switched', 'cleanup-failed']) await test(`Actual auth/journal integration: ${outcome}`, async () => {
    const f = fixture(), j = f.journal(); await save(j); await save(j, B);
    const auth = authFixture({ userId: A, storyRecovery: j });
    const request = auth.api.deleteLiveAccount(A, () => true);
    const done = ['invalid', 'error'].includes(outcome) ? assert.rejects(request) : request;
    await tick(); if (outcome === 'switched') auth.switchUser(B);
    if (outcome === 'cleanup-failed') f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
    auth.response.resolve(outcome === 'error' ? { error: Error('offline') } : { data: { data: outcome === 'invalid' ? { deleted: 'true' } : deletionReceipt() } });
    await done; f.state.hook = async () => {};
    assert.equal((await j.readStoryRecovery(A)).length, ['invalid', 'error'].includes(outcome) ? 1 : 0);
    assert.equal((await j.readStoryRecovery(B)).length, 1); assert.equal(auth.listeners.size, 0);
    if (outcome === 'cleanup-failed') { assert.ok(auth.calls.some(call => call[0] === 'logout')); await f.journal().retryStoryRecoveryDeletions(); }
    if (outcome === 'switched') assert.ok(!auth.calls.some(call => ['logout', 'clear'].includes(call[0])));
  });
  await test('Ordinary logout does not retire the story journal', async () => {
    const f = fixture(), j = f.journal(); await save(j); const before = [...f.storage];
    const auth = authFixture({ userId: A, storyRecovery: j }); await auth.api.logoutLiveUser(A, () => true); assert.deepEqual([...f.storage], before);
  });
  for (const live of [true, false]) await test(`${live ? 'Supabase' : 'API'} hung cleanup cannot block accepted deletion sign-out`, async () => {
    const f = fixture(), j = f.journal(); await save(j);
    const gate = deferred();
    const auth = authFixture({ live, userId: A, storyRecovery: j,
      eventRecovery: { captureLocalEventRecoveryDeletion: () => () => gate.promise },
      setTimeout: (fn, delay) => { assert.equal(delay, 5000); return setTimeout(fn, 10); },
    });
    const request = auth.api.deleteLiveAccount(A, () => true); await tick();
    auth.response.resolve(live ? { data: { data: deletionReceipt() } } : { data: { deleted: true, userId: A } });
    assert.equal(await request, true); assert.ok(auth.calls.some(call => call[0] === 'clear'));
    assert.equal((await j.readStoryRecovery(A)).length, live ? 0 : 1);
    gate.resolve(); await tick();
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
