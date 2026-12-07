const assert = require('node:assert/strict');
const { setup } = require('./own-event-reads-check.cjs');
const { OWNER, OTHER, EVENT, id } = require('./lib/community-client-fixture.cjs');
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
const read = (f, kind, user = OWNER) => kind === 'list' ? f.api.fetchLiveEvents({ limit: 100 }, user) : f.api.fetchLiveEvent(EVENT, user);
const aiId = `ai:${id(82)}`;
function synthetic(f) {
  const activity = { id: aiId, activityType: 'event', isSynthetic: true, syntheticDisclosure: 'Fixture AI', occurredAt: '2030-01-01T12:00:00Z', title: 'Fixture', city: 'Oslo', actor: { id: OTHER, name: 'Fixture', avatar: '', isSynthetic: true } };
  f.base.state.rpc.set('beta_synthetic_public_activities', () => ({ data: [{ activity }], error: null }));
  f.base.state.rpc.set('beta_synthetic_activity_engagement', () => ({ data: [{ activity_id: id(82), liked: false, saved: false, hidden: false, viewed: false, rsvp: true, reaction: null, like_count: 0, rsvp_count: 1, reaction_counts: {} }], error: null }));
  return activity;
}
async function main() {
  for (const kind of ['list', 'detail']) for (const v2 of [false, true]) {
    await test(`${kind}: fixed account and images, v2=${v2}`, async () => {
      const f = setup({ v2 }); const value = await read(f, kind), event = kind === 'list' ? value[0] : value;
      assert.equal(event.id, EVENT); assert.ok(event.cover); assert.ok(event.organizerAvatar);
      assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0); assert.equal(f.base.state.writes.length, 0);
    });
    const baseline = setup({ v2 }); await read(baseline, kind);
    for (const name of new Set(baseline.calls.map(c => c.name))) {
      for (const back of [false, true]) await test(`${kind}: account departure at ${name}, v2=${v2}, return=${back}`, async () => {
        const f = setup({ v2, after: (c, response, change) => { if (c.name === name) { change(OTHER); if (back) change(OWNER); } return response; } });
        await assert.rejects(() => read(f, kind), /signed in/); assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0);
      });
      await test(`${kind}: error at ${name}, v2=${v2}`, async () => {
        const f = setup({ v2, after: (c, response) => c.name === name ? { data: null, error: Error('offline') } : response });
        await assert.rejects(() => read(f, kind)); assert.equal(f.listeners.size, 0);
      });
    }
  }
  for (const kind of ['list', 'detail']) for (const owner of ['', OTHER, null]) await test(`${kind}: invalid initiating owner ${owner}`, async () => { const f = setup(); await assert.rejects(() => read(f, kind, owner)); assert.equal(f.calls.length, 0); });
  await test('Missing initiating owner cannot fall back to a later session', async () => { const f = setup(); await assert.rejects(() => f.api.fetchLiveEvents()); await assert.rejects(() => f.api.fetchLiveEvent(EVENT)); assert.equal(f.calls.length, 0); });
  await test('Legacy string owner overload is retained', async () => { const f = setup(); assert.equal((await f.api.fetchLiveEvents(OWNER))[0].id, EVENT); });
  for (const target of ['', 'bad', 'ai:bad', 12, {}, null]) await test(`Invalid detail target ${JSON.stringify(target)} before dispatch`, async () => { const f = setup(); await assert.rejects(() => f.api.fetchLiveEvent(target, OWNER)); assert.equal(f.calls.length, 0); });
  for (const patch of [{ id: OTHER }, { organizer_id: 'bad' }, { deleted_at: '2030-01-01' }, { title: null }, { starts_at: 'bad' }]) await test(`Wrong detail payload ${JSON.stringify(patch)}`, async () => {
    const f = setup({ after: (c, response) => c.name === 'events' ? { ...response, data: { ...response.data, ...patch } } : response });
    await assert.rejects(() => read(f, 'detail')); assert.equal(f.calls.length, 1);
  });
  for (const data of [null, {}, [null], [{}]]) await test(`Malformed public rows ${JSON.stringify(data)}`, async () => { const f = setup({ after: (c, response) => c.name === 'events' ? { data, error: null } : response }); await assert.rejects(() => read(f, 'list')); assert.equal(f.calls.length, 1); });
  await test('Nonapproved injected public row is rejected', async () => { const f = setup({ after: (c, response) => c.name === 'events' ? { data: response.data.map(row => ({ ...row, status: 'pending' })), error: null } : response }); await assert.rejects(() => read(f, 'list')); });
  await test('Hidden organizer removes public event and makes detail unavailable', async () => {
    const f = setup(); f.base.state.rows.profiles.find(p => p.user_id === OWNER).status = 'inactive';
    assert.equal((await read(f, 'list')).length, 0); await assert.rejects(() => read(f, 'detail'));
  });
  await test('Only organizer can read a pending detail', async () => {
    const f = setup(); f.base.state.rows.events[0].status = 'pending'; assert.equal((await read(f, 'detail')).status, 'pending');
    f.base.state.rows.events[0].organizer_id = OTHER; await assert.rejects(() => read(f, 'detail'), /not available/);
  });
  await test('Empty live list remains valid', async () => { const f = setup(); f.base.state.rows.events = []; assert.equal((await read(f, 'list')).length, 0); });
  for (const kind of ['list', 'detail']) {
    const run = f => kind === 'list' ? f.api.fetchLiveEvents({ limit: 100 }, OWNER) : f.api.fetchLiveEvent(aiId, OWNER);
    await test(`AI ${kind} and engagement share fixed account`, async () => { const f = setup(); synthetic(f); const value = await run(f), event = kind === 'list' ? value.find(x => x.id === aiId) : value; assert.equal(event.isRsvp, true); assert.equal(event.attendees, 1); assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0); });
    for (const name of ['beta_synthetic_public_activities', 'beta_synthetic_activity_engagement']) for (const back of [false, true]) await test(`AI ${kind} departure at ${name}, return=${back}`, async () => {
      const f = setup({ after: (c, response, change) => { if (c.name === name) { change(OTHER); if (back) change(OWNER); } return response; } }); synthetic(f);
      await assert.rejects(() => run(f), /signed in/); assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0);
    });
    for (const data of [null, {}, [{}], [{ activity: null }]]) await test(`AI ${kind} malformed activity ${JSON.stringify(data)}`, async () => {
      const f = setup({ after: (c, response) => c.name === 'beta_synthetic_public_activities' ? { data, error: null } : response }); synthetic(f); await assert.rejects(() => run(f));
    });
  }
  await test('AI detail rejects a different target', async () => { const f = setup(); synthetic(f).id = `ai:${id(83)}`; await assert.rejects(() => f.api.fetchLiveEvent(aiId, OWNER)); });
  await test('Duplicate synthetic events cannot duplicate discovery results', async () => { const f = setup({ after: (c, response) => c.name === 'beta_synthetic_public_activities' ? { data: [...response.data, ...response.data], error: null } : response }); synthetic(f); await assert.rejects(() => read(f, 'list')); });
  console.log(JSON.stringify({ ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (results.some(x => x.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
