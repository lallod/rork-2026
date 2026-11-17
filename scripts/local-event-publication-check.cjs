const assert = require('node:assert/strict');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const clone = value => JSON.parse(JSON.stringify(value));
function fixture(hooks = {}) {
  let raw = null, reads = 0; const writes = [];
  const form = formFixture('event', { local: true });
  const store = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore('rork-2026-main/expo/lib/events/localEvents.ts', { imports: {
    './localEventStorageLock': require('./lib/event-storage-lock-fixture.cjs').lockFixture('web').api,
    './localEventCoverOwnership': loadSource('rork-2026-main/expo/lib/events/localEventCoverOwnership.ts'),
    '@react-native-async-storage/async-storage': { default: {
      async getItem() { reads += 1; await hooks.read?.(reads); return raw; },
      async setItem(_key, value) { writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
    } }, '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
  } });
  Object.assign(form.globals, store);
  return { ...form, store, writes, reads: () => reads, raw: () => raw, replace: value => { raw = value; },
    attempt: () => form.globals.localEventAttempt.current,
    pending: () => form.globals.isLocalEventPending,
    navigations: () => form.effects.filter(item => item[0] === 'navigate'),
    alerts: () => form.effects.filter(item => item[0] === 'alert'),
  };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function preparePendingCheck(form) {
  const replace = form.globals.router.replace;
  form.globals.router.replace = () => { throw Error('navigation unavailable'); };
  try { await form.save(); } finally { form.globals.router.replace = replace; }
  assert.equal(form.pending(), true);
  assert.equal(form.globals.submitPending.current, false);
  assert.equal(form.navigations().length, 0);
}
async function main() {
  await test('Confirmed local publication writes once and opens exact ID', async () => {
    const f = fixture(); await f.save(); const rows = JSON.parse(f.raw());
    assert.equal(rows.length, 1); assert.equal(rows[0].id, 'local-event-request-1'); assert.equal(f.writes.length, 1);
    assert.equal(f.navigations()[0][1].params.eventId, rows[0].id); assert.equal(Object.isFrozen(f.attempt()), true);
  });
  await test('Lost acknowledgement and failed reconciliation retain exact payload; check only reads', async () => {
    let lostAck = false;
    const f = fixture({ afterWrite: () => { lostAck = true; throw Error('lost ack'); },
      read: () => { if (lostAck) { lostAck = false; throw Error('disk unavailable'); } } });
    await f.save(); const original = clone(f.attempt()); assert.equal(f.pending(), true); assert.equal(f.navigations().length, 0);
    f.globals.title = 'Changed after failure'; f.globals.currentUser.name = 'New display name'; f.globals.startsAt = '2000-01-01T00:00:00Z';
    await f.save(); assert.equal(f.writes.length, 1); assert.deepEqual(JSON.parse(f.raw()), [original]);
    assert.equal(f.navigations().length, 1); assert.equal(f.navigations()[0][1].params.eventId, original.id);
  });
  await test('Rejected write with readable committed value is immediately confirmed', async () => {
    const f = fixture({ afterWrite: () => { throw Error('lost ack'); } }); await f.save(); assert.equal(f.writes.length, 1); assert.equal(f.navigations().length, 1);
  });
  await test('Absent recovery enables editing without writing; explicit resubmit retains ID', async () => {
    let fail = true; const f = fixture({ beforeWrite: () => { if (fail) throw Error('disk full'); } });
    await f.save(); const first = clone(f.attempt()); assert.equal(f.pending(), true); assert.equal(f.raw(), null);
    await f.save(); assert.equal(f.writes.length, 1); assert.equal(f.pending(), false); assert.equal(f.attempt(), undefined);
    assert.equal(f.globals.title, first.title); assert.equal(f.navigations().length, 0);
    fail = false; f.globals.description = 'Revised description'; await f.save();
    const rows = JSON.parse(f.raw()); assert.equal(rows.length, 1); assert.equal(rows[0].id, first.id); assert.equal(rows[0].description, 'Revised description');
  });
  await test('Delayed old row after absent check cannot be overwritten by revised submission', async () => {
    const f = fixture({ beforeWrite: () => { throw Error('write unknown'); } }); await f.save(); const original = clone(f.attempt());
    await f.save(); f.replace(JSON.stringify([original])); f.globals.title = 'Different event'; await f.save();
    assert.equal(f.pending(), true); assert.equal(f.writes.length, 1); assert.deepEqual(JSON.parse(f.raw()), [original]); assert.equal(f.navigations().length, 0);
  });
  for (const patch of [{ organizerId: 'other' }, { title: 'Changed title' }, { status: 'hidden' }, { cover: 'other.jpg' }, { extra: true }]) await test(`Conflicting saved row is neither replaced nor accepted: ${Object.keys(patch)[0]}`, async () => {
    const f = fixture({ beforeWrite: () => { throw Error('unknown'); } }); await f.save();
    const row = { ...clone(f.attempt()), ...patch }; const raw = JSON.stringify([row]); f.replace(raw); await f.save();
    assert.equal(f.writes.length, 1); assert.equal(f.raw(), raw); assert.equal(f.pending(), true); assert.equal(f.navigations().length, 0);
  });
  for (const raw of ['', '{broken', 'null', '{}', '[{}]']) await test(`Corrupt storage never resets submission identity: ${raw}`, async () => {
    const f = fixture(); f.replace(raw); await f.save(); const attempt = f.attempt(); await f.save(); await f.save();
    assert.equal(f.attempt(), attempt); assert.equal(f.pending(), true); assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0); assert.equal(f.navigations().length, 0);
  });
  await test('Repeated failed checks retain draft without automatic writes', async () => {
    let failed = false; const f = fixture({ afterWrite: () => { failed = true; throw Error('unknown'); }, read: () => { if (failed) throw Error('offline'); } });
    await f.save(); const original = f.attempt(); for (let count = 0; count < 3; count++) await f.save();
    assert.equal(f.attempt(), original); assert.equal(f.writes.length, 1); assert.equal(f.pending(), true); assert.equal(f.globals.submitPending.current, false);
  });
  for (const phase of ['write', 'check', 'refresh']) await test(`Account change during ${phase} prevents late UI effects`, async () => {
    const gate = deferred(); let hold = false;
    const f = fixture({ beforeWrite: () => phase === 'write' ? gate.promise : undefined,
      read: () => phase === 'check' && hold ? gate.promise : undefined });
    if (phase === 'refresh') f.globals.fetchLocalEvents = async () => { await gate.promise; return f.store.fetchLocalEvents(); };
    if (phase === 'check') { await preparePendingCheck(f); f.effects.length = 0; hold = true; }
    const pending = f.save(); await tick(); const before = f.effects.length; f.stale(); gate.resolve(); await pending;
    assert.equal(f.effects.length, before); assert.equal(f.globals.submitPending.current, false);
  });
  await test('Changed owner rejects pending recovery before storage reads', async () => {
    const f = fixture({ beforeWrite: () => { throw Error('full'); } }); await f.save(); const reads = f.reads();
    f.globals.liveCurrentUserId = 'different-owner'; await f.save(); assert.equal(f.reads(), reads); assert.equal(f.writes.length, 1); assert.equal(f.pending(), true);
  });
  for (const phase of ['write', 'check']) await test(`Same-render duplicate ${phase} is synchronously locked`, async () => {
    const gate = deferred(); let hold = false;
    const f = fixture({ beforeWrite: () => phase === 'write' ? gate.promise : undefined, read: () => hold ? gate.promise : undefined });
    if (phase === 'check') { await preparePendingCheck(f); hold = true; }
    const pending = f.save(); await tick(); assert.equal(f.globals.submitPending.current, true); const reads = f.reads(), writes = f.writes.length; await f.save();
    assert.equal(f.reads(), reads); assert.equal(f.writes.length, writes); gate.resolve(); await pending;
  });
  await test('Pending snapshot blocks old cover-picker callback before opening picker', async () => {
    const f = fixture({ beforeWrite: () => { throw Error('full'); } }); await f.save();
    await expression('event', 'pickCoverImage', f.globals, true)(); assert.equal(f.calls.includes('pick'), false);
  });
  for (const failure of ['refresh', 'cache', 'navigation']) await test(`Confirmed ${failure} failure cannot start another write`, async () => {
    const f = fixture();
    if (failure === 'refresh') f.globals.fetchLocalEvents = async () => { throw Error('refresh failed'); };
    if (failure === 'cache') f.globals.queryClient.setQueryData = () => { throw Error('cache failed'); };
    if (failure === 'navigation') f.globals.router.replace = () => { throw Error('navigation failed'); };
    await f.save(); await f.save(); assert.equal(f.writes.length, 1); assert.equal(JSON.parse(f.raw()).length, 1);
    if (failure !== 'navigation') { assert.equal(f.navigations().length, 1); assert.equal(f.globals.submitPending.current, true); }
    else assert.equal(f.pending(), true);
  });
  await test('Expired pending event can be found; absent expired draft cannot be newly submitted', async () => {
    const f = fixture({ beforeWrite: () => { throw Error('full'); } }); await f.save(); f.globals.startsAt = '2000-01-01T00:00:00Z';
    await f.save(); assert.equal(f.pending(), false); await f.save(); assert.equal(f.writes.length, 1); assert.equal(f.navigations().length, 0);
    assert.equal(f.alerts().at(-1)[1][0], 'Event date must be in the future');
  });
  await test('Pending state protects even blank visible fields and enables read-only check', () => {
    const f = fixture(); Object.assign(f.globals, { isLocalEventPending: true, isSaving: false, title: '', description: '', city: '', startsAt: undefined, hasValidCapacity: false });
    assert.equal(expression('event', 'hasDraft', f.globals), true); assert.equal(expression('event', 'formLocked', f.globals), true);
    assert.equal(expression('event', 'canPublish', f.globals), true); assert.equal(expression('event', 'eventSubmitLabel', f.globals), 'Check saved event');
  });
  const failures = results.filter(result => result.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', total: results.length, passed: results.length - failures.length, failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
