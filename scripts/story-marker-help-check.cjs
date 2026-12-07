const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixture } = require('./story-publication-journal-check.cjs');
const { hookFixture } = require('./direct-story-recovery-check.cjs');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const IMAGE = '33333333-3333-4333-8333-333333333333';
const marker = (owner = A, project = 'https://staging.example.test') => `kurdlove:story-deletion:v1:${encodeURIComponent(project)}:${owner}`;
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function damaged() {
  const f = fixture(), j = f.journal();
  await j.retainStoryPublication(A, randomUUID(), IMAGE);
  f.storage.set(marker(), '{broken private status');
  let error;
  try { await j.readStoryRecovery(A); } catch (caught) { error = caught; }
  return { f, j, error };
}
async function main() {
  await test('Unreadable retirement marker has a distinct safe error without private bytes', async () => {
    const { f, j, error } = await damaged(), before = [...f.storage];
    assert.equal(error?.code, 'STORY_RECOVERY_MARKER_UNREADABLE');
    assert.doesNotMatch(JSON.stringify(error) + error.message, /broken|private status|11111111|https/);
    await assert.rejects(() => j.retainStoryPublication(A, randomUUID(), IMAGE));
    assert.equal(await j.retryStoryRecoveryDeletions(), false);
    assert.deepEqual([...f.storage], before);
  });
  await test('Blocked story state offers support without stale resume or removal', async () => {
    const { error } = await damaged();
    const options = { recoveryError: error, entries: [{ key: 'old', record: { requestId: 'old' } }] };
    const h = hookFixture(options), recovery = h.recovery();
    assert.equal(recovery.needsHelp, true); assert.equal(recovery.canRemove, false);
    recovery.onRemove(); assert.equal(h.prompts.length, 0);
    recovery.onResume(); h.open();
    assert.equal(h.calls.filter(x => x === 'recovery-refetch').length, 2);
    assert.equal(h.calls.includes('picker'), false); assert.equal(h.calls.includes('create'), false);
    recovery.onHelp();
    assert.deepEqual(JSON.parse(JSON.stringify(h.effects.filter(x => x[0] === 'help'))), [['help', { pathname: '/settings-detail', params: { section: 'help' } }]]);
  });
  await test('An ordinary read failure also hides stale remove controls', async () => {
    const h = hookFixture({ recoveryError: new Error('offline'), entries: [{ key: 'old', record: null }] });
    assert.equal(h.recovery().needsHelp, false); assert.equal(h.recovery().canRemove, false);
    h.recovery().onRemove(); assert.deepEqual(h.prompts, []);
  });
  for (const raw of ['', 'null', '{}', '[]', '{"version":2,"accountDeleted":true}', '{"version":1,"accountDeleted":false}', '{"version":1,"accountDeleted":true,"extra":"unknown"}']) {
    await test(`Unknown marker is preserved and blocks content reads: ${raw || '(empty)'}`, async () => {
      const { f, j } = await damaged(); f.storage.set(marker(), raw);
      const before = [...f.storage], phases = [];
      f.state.hook = async phase => { phases.push(phase); };
      await assert.rejects(() => j.readStoryRecovery(A), error => error.code === 'STORY_RECOVERY_MARKER_UNREADABLE');
      assert.deepEqual(phases, ['get']); assert.deepEqual([...f.storage], before);
      await assert.rejects(() => f.journal().readStoryRecovery(A), error => error.code === 'STORY_RECOVERY_MARKER_UNREADABLE');
    });
  }
  await test('Storage I/O failure stays retryable and is not called marker corruption', async () => {
    const f = fixture(); f.state.hook = async () => { throw new Error('disk offline'); };
    let error; try { await f.journal().readStoryRecovery(A); } catch (caught) { error = caught; }
    assert.equal(error.message, 'disk offline'); assert.equal(error.code, undefined);
    const h = hookFixture({ recoveryError: error });
    assert.equal(h.recovery().needsHelp, false); h.recovery().onResume(); h.recovery().onHelp();
    assert.deepEqual(h.calls, ['recovery-refetch']); assert.deepEqual(h.effects, []);
  });
  for (const key of [marker(B), marker(A, 'https://another.example.test')]) {
    await test(`Another account/project marker never blocks or gets removed: ${key}`, async () => {
      const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
      f.storage.set(key, '{unknown');
      assert.equal((await j.readStoryRecovery(A)).length, 1); assert.equal(f.storage.get(key), '{unknown');
    });
  }
  await test('A valid account-deletion marker retains its existing retirement behavior', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    f.storage.set(marker(), JSON.stringify({ version: 1, accountDeleted: true }));
    assert.equal((await j.readStoryRecovery(A)).length, 0);
    await assert.rejects(() => j.retainStoryPublication(A, randomUUID(), IMAGE));
    assert.equal(await j.retryStoryRecoveryDeletions(), true); assert.equal(f.storage.size, 1);
  });
  await test('Retry reads changed storage without deleting, overwriting or publishing', async () => {
    const { f, j } = await damaged(), before = [...f.storage];
    await assert.rejects(() => j.readStoryRecovery(A)); assert.deepEqual([...f.storage], before);
    // External support correction is simulated, not performed by the recovery action.
    f.storage.delete(marker());
    const entries = await j.readStoryRecovery(A); assert.equal(entries.length, 1);
    assert.equal(entries[0].record.mediaAssetId, IMAGE); assert.deepEqual(f.calls, []);
  });
  for (const departure of ['account', 'unmount']) await test(`Old support action is inert after ${departure}`, async () => {
    const { error } = await damaged(); const h = hookFixture({ recoveryError: error }), old = h.recovery(), oldOpen = h.render().openDirectStoryPicker;
    if (departure === 'account') h.switchUser('b'); else h.stale();
    old.onHelp(); old.onResume(); old.onRemove(); oldOpen();
    assert.deepEqual(h.effects, []); assert.deepEqual(h.calls, []); assert.deepEqual(h.prompts, []);
  });
  await test('Support is disabled while the recovery query is reading', async () => {
    const { error } = await damaged(); const h = hookFixture({ recoveryError: error, recoveryFetching: true });
    assert.equal(h.recovery().busy, true); h.recovery().onHelp(); assert.deepEqual(h.effects, []);
  });
  await test('A successful refreshed read restores only the normal unfinished-story controls', async () => {
    const { error } = await damaged(); const options = { recoveryError: error, entries: [] };
    const h = hookFixture(options); assert.equal(h.recovery().needsHelp, true);
    options.recoveryError = null; options.entries = [{ key: 'owned', record: { requestId: 'saved' } }]; h.render();
    assert.equal(h.recovery().needsHelp, false); assert.equal(h.recovery().canRemove, true);
    h.recovery().onHelp(); assert.deepEqual(h.effects, []); assert.deepEqual(h.calls, []);
  });
  const failures = results.filter(x => x.status === 'FAIL');
  console.log(JSON.stringify({ checked: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 2; });
