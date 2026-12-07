const assert = require('node:assert/strict');
const { fixture, expression } = require('./creation-draft-safety-check.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const navigations = form => form.effects.filter(([kind]) => kind === 'navigate');
const lateUnlocks = form => {
  const index = form.effects.findIndex(([kind]) => kind === 'navigate');
  return index < 0 ? [] : form.effects.slice(index + 1).filter(([kind, value]) => kind === 'IsSaving' && value === false);
};
async function test(name, run) {
  try { await run(); results.push({ name, passed:true }); }
  catch (error) { results.push({ name, passed:false, error:error.stack }); }
}
async function main() {
  for (const local of [false, true]) for (const media of [false, true]) {
    await test(`${local ? 'local' : 'live'} ${media ? 'photo' : 'text'}: successful exit stays locked until unmount`, async () => {
      const f = fixture('event', { local, media });
      await f.save();
      assert.equal(navigations(f).length, 1);
      assert.equal(f.globals.savedExitPending.current, true);
      assert.equal(f.globals.submitPending.current, true);
      assert.deepEqual(lateUnlocks(f), []);
      const effects = f.effects.length, calls = f.calls.length;
      await f.save();
      assert.equal(f.effects.length, effects);
      assert.equal(f.calls.length, calls);
    });
  }
  await test('confirmed write with failed hydration exits without unlocking', async () => {
    const f = fixture('event');
    f.globals.createLiveEvent = async () => { throw new f.globals.PublishedContentReadError('event', 'saved-event'); };
    await f.save();
    assert.equal(navigations(f).length, 1);
    assert.equal(f.globals.savedExitPending.current, true);
    assert.deepEqual(lateUnlocks(f), []);
  });
  await test('cache refresh failure after confirmation still exits without unlocking', async () => {
    const f = fixture('event', { cancel:async () => { throw Error('cache unavailable'); } });
    await f.save();
    assert.equal(navigations(f).length, 1);
    assert.equal(f.globals.submitPending.current, true);
    assert.deepEqual(lateUnlocks(f), []);
  });
  await test('local pending recovery confirms the same event without unlocking', async () => {
    const f = fixture('event', { local:true });
    const saved = { id:'local-event-test', organizerId:'a' };
    f.globals.localEventAttempt.current = saved;
    await f.save();
    assert.equal(navigations(f)[0][1].params.eventId, saved.id);
    assert.equal(f.calls.includes('create'), false);
    assert.equal(f.globals.submitPending.current, true);
    assert.deepEqual(lateUnlocks(f), []);
  });
  for (const failure of ['upload', 'create']) await test(`${failure} failure retains draft and re-enables retry`, async () => {
    const f = fixture('event', { media:true, [failure]:async () => { throw Error('offline'); } });
    await f.save();
    assert.equal(navigations(f).length, 0);
    assert.equal(f.globals.savedExitPending.current, false);
    assert.equal(f.globals.submitPending.current, false);
    assert.deepEqual(f.effects.filter(([kind]) => kind === 'IsSaving').map(([, value]) => value), [true, false]);
    assert.equal(f.globals.title, 'My unsent title');
  });
  await test('account departure suppresses late state changes and navigation', async () => {
    let resolve;
    const wait = new Promise(done => { resolve = done; });
    const f = fixture('event', { create:() => wait });
    const save = f.save(); await tick(); const before = f.effects.length;
    f.stale(); resolve(); await save;
    assert.equal(f.effects.length, before);
    assert.equal(f.globals.submitPending.current, false);
  });
  await test('synchronous navigation failure restores retry controls', async () => {
    const f = fixture('event');
    f.globals.router.replace = () => { throw Error('navigation unavailable'); };
    await assert.rejects(f.save(), /navigation unavailable/);
    assert.equal(f.globals.savedExitPending.current, false);
    assert.equal(f.globals.submitPending.current, false);
    assert.ok(f.effects.some(([kind, value]) => kind === 'IsSaving' && value === false));
  });
  await test('counterfactual catches resetting the outgoing form after navigation', async () => {
    const f = fixture('event');
    f.globals.openSavedEvent = id => {
      expression('event', 'openSavedEvent', f.globals)(id);
      f.globals.savedExitPending.current = false;
    };
    await f.save();
    assert.equal(navigations(f).length, 1);
    assert.equal(lateUnlocks(f).length, 1);
  });
  const failed = results.filter(result => !result.passed);
  console.log(JSON.stringify({ scope:'Actual event submission handlers with isolated dependencies, not native acceptance', passed:results.length - failed.length, failed:failed.length, results }, null, 2));
  if (failed.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
