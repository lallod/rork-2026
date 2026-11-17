const assert = require('node:assert/strict');
const { setup } = require('./own-event-reads-check.cjs');
const { OWNER, OTHER, id } = require('./lib/community-client-fixture.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const CREATED = id(90), results = [];
const payload = () => ({ userId: OWNER, clientActionId: CREATED, title: 'Created event', description: 'Retained draft', city: 'Erbil', category: 'Cultural', startsAt: '2030-09-01T12:00:00Z', capacity: 50, coverMediaAssetId: id(70) });
const isInsert = call => call.name === 'events' && call.args.some(arg => arg.method === 'insert');
const run = (f, overrides = {}) => f.api.createLiveEvent({ ...payload(), ...overrides });
const readFailure = error => error.name === 'PublishedContentReadError' && error.contentId === CREATED;
function settled(f) { assert.equal(f.listeners.size, 0); assert.ok(f.calls.every(call => call.identity === OWNER)); }
async function test(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }

async function main() {
  for (const v2 of [false, true]) {
    await test(`Creation, RSVP, organizer and both media pipelines use initiating account: v2=${v2}`, async () => {
      const f = setup({ v2 }); const event = await run(f);
      assert.equal(event.id, CREATED); assert.equal(event.organizerId, OWNER); assert.equal(event.status, 'pending');
      assert.ok(event.cover.startsWith('https://')); assert.ok(event.organizerAvatar.startsWith('https://'));
      assert.equal(f.calls.some(call => call.name === 'resolve-profile-media'), v2);
      assert.equal(f.base.state.writes.length, 1); settled(f);
      const insert = f.calls.find(isInsert); assert.ok(insert.args.find(arg => arg.method === 'select').values[0].includes('deleted_at'));
    });
    const baseline = setup({ v2 }); await run(baseline);
    for (const name of new Set(baseline.calls.map(call => call.name))) {
      for (const returnToOwner of [false, true]) await test(`Departure during ${name}, return=${returnToOwner}, v2=${v2}`, async () => {
        const f = setup({ v2, after: (call, response, change) => { if (call.name === name) { change(OTHER); if (returnToOwner) change(OWNER); } return response; } });
        await assert.rejects(() => run(f), error => /signed in/i.test(error.message) && !readFailure(error));
        assert.equal(f.base.state.writes.length, 1); settled(f);
      });
      if (name !== 'events') for (const rejects of [false, true]) await test(`Acknowledged ID survives ${name} ${rejects ? 'rejection' : 'error'}, v2=${v2}`, async () => {
        const f = setup({ v2, after: (call, response) => { if (call.name !== name) return response; if (rejects) throw Error('offline'); return { data: null, error: Error('offline') }; } });
        await assert.rejects(() => run(f), readFailure); assert.equal(f.base.state.writes.length, 1);
        assert.equal(f.calls.filter(isInsert).length, 1); settled(f);
      });
    }
    for (const reject of [false, true]) await test(`Lost write acknowledgement reconciles once without replay, v2=${v2}, reject=${reject}`, async () => {
      const f = setup({ v2, after: (call, response) => { if (!isInsert(call)) return response; if (reject) throw Error('lost acknowledgement'); return { data: null, error: Error('lost acknowledgement') }; } });
      assert.equal((await run(f)).id, CREATED); assert.equal(f.calls.filter(isInsert).length, 1); assert.equal(f.base.state.writes.length, 1);
      const lookup = f.calls.find(call => call.name === 'events' && !isInsert(call));
      assert.ok(lookup.args.some(arg => arg.method === 'eq' && arg.values[0] === 'organizer_id' && arg.values[1] === OWNER)); settled(f);
    });
  }
  for (const owner of ['', OTHER, null]) await test(`Invalid initiating owner ${owner} never dispatches`, async () => {
    const f = setup(); await assert.rejects(() => run(f, { userId: owner })); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Signed out never dispatches', async () => { const f = setup(); f.change(null); await assert.rejects(() => run(f)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0); });
  await test('Foreign owner acknowledgement is not proof of our publication', async () => {
    const f = setup({ after: (call, response) => isInsert(call) ? { ...response, data: { ...response.data, organizer_id: OTHER } } : response });
    await assert.rejects(() => run(f), error => !readFailure(error)); assert.equal(f.calls.length, 1); settled(f);
  });
  for (const patch of [{ title: null }, { starts_at: 'invalid' }, { status: 'unknown' }, { deleted_at: '2030-01-01T00:00:00Z' }]) await test(`Invalid owned acknowledgement cannot be hydrated: ${JSON.stringify(patch)}`, async () => {
    const f = setup({ after: (call, response) => isInsert(call) ? { ...response, data: { ...response.data, ...patch } } : response });
    await assert.rejects(() => run(f), readFailure); assert.equal(f.calls.length, 1); settled(f);
  });
  await test('Mismatched acknowledged ID with failed lookup never enriches or claims a saved ID', async () => {
    const f = setup({ after: (call, response) => call.name !== 'events' ? response : isInsert(call) ? { ...response, data: { ...response.data, id: id(91) } } : { data: null, error: Error('offline') } });
    await assert.rejects(() => run(f), error => !readFailure(error)); assert.equal(f.calls.length, 2); assert.equal(f.calls.filter(isInsert).length, 1); settled(f);
  });
  for (const name of ['profiles', 'media_assets', 'profile_photos', 'get_event_rsvp_summaries']) for (const data of [null, [{}]]) await test(`Malformed ${name}: ${JSON.stringify(data)} retains acknowledged ID`, async () => {
    const f = setup({ after: (call, response) => call.name === name ? { data, error: null } : response });
    await assert.rejects(() => run(f), readFailure); assert.equal(f.calls.filter(isInsert).length, 1); settled(f);
  });
  await test('Wrong-owner avatar is rejected before signing private media', async () => {
    const f = setup({ after: (call, response) => call.name === 'profile_photos' ? { data: [{ user_id: OTHER, storage_path: `${OTHER}/private.jpg` }], error: null } : response });
    await assert.rejects(() => run(f), readFailure); assert.ok(!f.calls.some(call => call.name === 'sign:profile-photos')); settled(f);
  });
  for (const count of [-1, 1.5, true, '01', Number.MAX_SAFE_INTEGER + 1]) await test(`Invalid hydrated attendance ${count}`, async () => {
    const f = setup({ after: (call, response) => call.name === 'get_event_rsvp_summaries' ? { data: [{ event_id: CREATED, going_count: count, current_status: null }], error: null } : response });
    await assert.rejects(() => run(f), readFailure); settled(f);
  });
  await test('A legitimate empty organizer/media set does not require launch-ready status', async () => {
    const f = setup(); f.base.state.rows.profiles = []; f.base.state.rows.profile_photos = []; f.base.state.rows.media_assets = [];
    const event = await run(f); assert.equal(event.id, CREATED); assert.equal(event.status, 'pending'); settled(f);
  });
  await test('Same-ID explicit retry returns original event without another stored row', async () => {
    const f = setup(); await run(f); await run(f); assert.equal(f.base.state.rows.events.filter(row => row.id === CREATED).length, 1); assert.equal(f.base.state.writes.length, 1); settled(f);
  });
  for (const outcome of ['success', 'hydrate-failed', 'write-unknown', 'wrong-owner', 'account-left', 'screen-left']) await test(`Actual Create Event handler and API: ${outcome}`, async () => {
    const form = formFixture('event');
    const f = setup({ after: (call, response, change) => {
      if (outcome === 'write-unknown' && call.name === 'events') return { data: null, error: Error('unknown') };
      if (outcome === 'wrong-owner' && isInsert(call)) return { ...response, data: { ...response.data, organizer_id: OTHER } };
      if (call.name === 'get_event_rsvp_summaries') {
        if (outcome === 'hydrate-failed') return { data: null, error: Error('offline') };
        if (outcome === 'account-left' || outcome === 'screen-left') { form.stale(); if (outcome === 'account-left') change(OTHER); }
      }
      return response;
    } });
    form.globals.liveCurrentUserId = OWNER;
    form.globals.publicationAttemptId = () => CREATED;
    form.globals.PublishedContentReadError = f.base.imports['./publicationResult'].PublishedContentReadError;
    form.globals.createLiveEvent = f.api.createLiveEvent;
    await form.save();
    const navigations = form.effects.filter(effect => effect[0] === 'navigate');
    if (outcome === 'success' || outcome === 'hydrate-failed') {
      assert.equal(navigations.length, 1); assert.equal(navigations[0][1].params.eventId, CREATED);
      assert.equal(form.effects.filter(effect => effect[0] === 'allowExit').length, 1);
      assert.ok(!form.effects.some(effect => effect[0] === 'alert'));
    } else {
      assert.equal(navigations.length, 0); assert.ok(!form.effects.some(effect => ['cache', 'allowExit'].includes(effect[0])));
      assert.equal(form.globals.description, 'My unsent event description');
      assert.equal(form.effects.filter(effect => effect[0] === 'alert').length, outcome.endsWith('left') ? 0 : 1);
    }
    if (outcome === 'hydrate-failed') assert.ok(!form.effects.some(effect => effect[0] === 'cache'));
    assert.equal(f.calls.filter(isInsert).length, 1); assert.equal(f.base.state.writes.length, 1);
    assert.equal(form.globals.submitPending.current, outcome === 'success' || outcome === 'hydrate-failed'); settled(f);
  });
  console.log(JSON.stringify({ status: results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(result => result.status === 'PASS').length, failures: results.filter(result => result.status !== 'PASS') }, null, 2));
  if (results.some(result => result.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
