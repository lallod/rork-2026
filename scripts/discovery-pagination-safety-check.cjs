const assert = require('node:assert/strict');
const { fixture, id, OWNER, OTHER } = require('./lib/community-client-fixture.cjs');
const results = [];
const instant = day => `2030-09-${String(day).padStart(2, '0')}T12:00:00Z`;
const event = (day, overrides = {}) => ({
  id: id(100 + day), organizer_id: OTHER, title: `Event ${day}`, description: '',
  starts_at: instant(day), city: 'Oslo', country: 'Norway', category: 'Community',
  status: 'approved', deleted_at: null, ...overrides,
});
function synthetic(f, entries) {
  const activities = entries.map(([day, type]) => ({
    id: `ai:${id(200 + day)}`, title: `Fixture ${day}`, businessName: `Fixture ${day}`,
    activityType: type, startsAt: instant(day), occurredAt: instant(day),
    isSynthetic: true, syntheticDisclosure: 'Fixture AI test', city: 'Oslo',
    actor: { id: id(300 + day), name: 'Fixture', isSynthetic: true, avatar: '' },
  }));
  f.state.rpc.set('beta_synthetic_public_activities', args => ({
    data: activities.filter(item => item.activityType === args.activity_type_value).slice(0, args.result_limit), error: null,
  }));
  f.state.rpc.set('beta_synthetic_activity_engagement', () => ({ data: [], error: null }));
  f.state.rpc.set('beta_synthetic_profile_engagement', () => ({ data: [], error: null }));
  f.state.rpc.set('beta_synthetic_service_review_stats', () => ({ data: [], error: null }));
  return activities;
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}
async function allPages(read, limit) {
  const all = [];
  for (let count = 0; count < 20; count += 1) {
    const page = await read({ limit, offset: all.length });
    all.push(...page);
    if (page.length < limit) return all;
  }
  throw new Error('Pagination failed to terminate');
}
async function main() {
  await check('Event ordering does not parse translated display dates', async () => {
    const f = fixture({ events: [event(4)] });
    f.state.formatDate = () => '\u0661\u0662 \u0626\u06d5\u06cc\u0644\u0648\u0648\u0644';
    f.state.formatTime = () => '\u0661\u0662:\u0660\u0660';
    const [ai] = synthetic(f, [[2, 'event']]);
    const events = await f.api('events').fetchLiveEvents(OWNER);
    assert.deepEqual(Array.from(events, item => item.id), [ai.id, id(104)]);
    assert.equal(events[0].startsAt, instant(2));
    assert.equal(events[1].startsAt, instant(4));
  });
  await check('Mixed real and AI event pages do not skip or duplicate entries', async () => {
    const f = fixture({ events: [event(2), event(4), event(6), event(8)] });
    const ai = synthetic(f, [[1, 'event'], [3, 'event'], [5, 'event']]);
    const rows = await allPages(params => f.api('events').fetchLiveEvents(params, OWNER), 2);
    assert.deepEqual(rows.map(item => item.id), [ai[0].id, id(102), ai[1].id, id(104), ai[2].id, id(106), id(108)]);
  });
  await check('Filtered-out organizers do not prematurely end event pagination', async () => {
    const hidden = Array.from({ length: 25 }, (_, n) => event(1, { id: id(800 + n), organizer_id: id(999) }));
    const f = fixture({ events: [...hidden, event(3), event(4)] });
    const rows = await allPages(params => f.api('events').fetchLiveEvents(params, OWNER), 2);
    assert.deepEqual(rows.map(item => item.id), [id(103), id(104)]);
  });
  await check('Event pages remain complete across the raw 100-row batch boundary', async () => {
    const real = Array.from({ length: 115 }, (_, n) => event(4, { id: id(1000 + n) }));
    const f = fixture({ events: real });
    const ai = synthetic(f, [[1, 'event'], [7, 'event']]);
    const rows = await allPages(params => f.api('events').fetchLiveEvents(params, OWNER), 25);
    assert.equal(rows.length, real.length + ai.length);
    assert.equal(new Set(rows.map(item => item.id)).size, rows.length);
    assert.equal(rows[0].id, ai[0].id);
    assert.equal(rows.at(-1).id, ai[1].id);
    assert.ok(f.state.calls.filter(call => call.table === 'events').every(call => call.limit <= 100));
  });
  await check('AI services remain reachable after a full real-service page', async () => {
    const providers = [1, 2, 3].map(n => ({ id: id(400 + n), owner_id: OTHER, business_name: `Provider ${n}`, status: 'approved', approved_at: instant(5 - n), deleted_at: null }));
    const f = fixture({ service_providers: providers, services: [] });
    const ai = synthetic(f, [[1, 'service'], [2, 'service'], [3, 'service']]);
    const rows = await allPages(params => f.api('services').fetchLiveServiceProviders(params), 2);
    assert.equal(rows.length, 6);
    assert.equal(new Set(rows.map(item => item.id)).size, 6);
    for (const item of [...providers, ...ai]) assert.ok(rows.some(row => row.id === item.id), item.id);
  });
  await check('Service pagination fills the page after owner visibility filtering', async () => {
    const providers = [1, 2, 3, 4].map(n => ({ id: id(400 + n), owner_id: n < 3 ? id(999) : OTHER, business_name: `Provider ${n}`, status: 'approved', approved_at: instant(6 - n), deleted_at: null }));
    const f = fixture({ service_providers: providers, services: [] });
    const rows = await allPages(params => f.api('services').fetchLiveServiceProviders(params), 2);
    assert.deepEqual(rows.map(row => row.id), [id(403), id(404)]);
  });
  await check('Search terms are quoted as values, never raw PostgREST filter syntax', async () => {
    for (const area of ['events', 'services']) {
      const query = 'Coffee, food (family) "hello" \\ ckb';
      const f = fixture();
      await (area === 'events' ? f.api(area).fetchLiveEvents({ query }, OWNER) : f.api(area).fetchLiveServiceProviders({ query }));
      const filter = f.state.calls.find(call => call.orFilter)?.orFilter;
      const columns = area === 'events' ? ['title', 'description', 'city'] : ['business_name', 'display_name', 'bio', 'city'];
      const quoted = `"%${query.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}%"`;
      assert.equal(filter, columns.map(column => `${column}.ilike.${quoted}`).join(','));
    }
  });
  await check('Hidden-event admin listing does not include synthetic public entries', async () => {
    const f = fixture({ events: [event(1, { status: 'pending' })] });
    synthetic(f, [[2, 'event']]);
    const rows = await f.api('events').fetchLiveAdminEvents();
    assert.deepEqual(rows.map(item => item.id), [id(101)]);
  });
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FINDINGS', checks: results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
