const assert = require('node:assert/strict');
const { fixture, OWNER, OTHER, EVENT } = require('./lib/community-client-fixture.cjs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
const operation = args => args.find(x => ['upsert', 'delete'].includes(x.method))?.method ?? 'select';
const own = () => ({ event_id: EVENT, user_id: OWNER, status: 'going' });

function setup(options = {}) {
  const base = fixture();
  let current = OWNER, serial = 0;
  const listeners = new Set(), calls = [];
  const change = id => { current = id; for (const listener of listeners) listener(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null); };
  async function request(identity, table, args, fallback) {
    const call = { identity, table, args, index: ++serial, operation: Array.isArray(args) ? operation(args) : 'rpc' };
    calls.push(call);
    await options.before?.(call, change, base);
    const response = await fallback();
    return options.after ? options.after(call, response, change, base) : response;
  }
  const clientFor = identity => ({
    rpc: (name, args) => request(identity, name, args, () => base.supabase.rpc(name, args)),
    from: table => {
      const query = base.supabase.from(table), args = [];
      let proxy;
      proxy = new Proxy(query, { get(target, key) {
        if (key === 'then') return (yes, no) => request(identity, table, args, () => Promise.resolve(query)).then(yes, no);
        return typeof target[key] === 'function' ? (...values) => { args.push({ method: key, args: values }); target[key](...values); return proxy; } : target[key];
      } });
      return proxy;
    },
  });
  const client = { isSupabaseAuthEnabled: () => true, createAccountSupabaseClient: clientFor, supabase: { ...clientFor('GLOBAL'), auth: {
    getSession: async () => { await options.session?.(change); return { data: { session: current ? { user: { id: current }, access_token: current } : null }, error: null }; },
    onAuthStateChange: fn => { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
  } } };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const helper = loadSource(root + 'lib/api/eventRsvps.ts', { imports: { './publicationAccount': publication } });
  const api = loadSource(root + 'lib/api/events.ts', { imports: { ...base.imports, '@/lib/supabase/client': client, './publicationAccount': publication, './eventRsvps': helper } });
  return { base, helper, calls, listeners, change, run: (desired = true, user = OWNER, event = EVENT) => api.rsvpLiveEvent(event, desired, user) };
}

const { consumer } = require('./live-event-ui-check.cjs');

async function main() {
  for (const desired of [true, false]) await test(`Confirmed ${desired}, repeated desired state and foreign attendee preservation`, async () => {
    const f = setup(); f.base.state.rows.event_rsvps = [{ ...own(), user_id: OTHER }];
    if (!desired) f.base.state.rows.event_rsvps.push(own());
    for (let i = 0; i < 2; i++) {
      const value = await f.run(desired);
      assert.deepEqual(JSON.parse(JSON.stringify(value)), { id: EVENT, isRsvp: desired, attendees: desired ? 2 : 1 });
    }
    assert.equal(f.base.state.rows.event_rsvps.length, desired ? 2 : 1);
    assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
    const writes = f.base.state.calls.filter(q => ['upsert', 'delete'].includes(q.operation));
    assert.equal(writes.length, 2);
    if (desired) assert.ok(writes.every(q => q.options.onConflict === 'event_id,user_id'));
    else assert.ok(writes.every(q => q.filters.some(x => x.key === 'user_id' && x.value === OWNER)));
  });
  for (const owner of ['', OTHER, null]) await test(`Mismatched initiating owner ${owner} never dispatches`, async () => {
    const f = setup(); await assert.rejects(() => f.run(true, owner)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const value of ['', 'bad', EVENT + 'x', null, 123]) await test(`Invalid target ${value} never dispatches`, async () => { const f = setup(); await assert.rejects(() => f.run(true, OWNER, value)); assert.equal(f.calls.length, 0); });
  for (const value of [null, 0, 'true', {}]) await test(`Invalid desired state ${JSON.stringify(value)}`, async () => { const f = setup(); await assert.rejects(() => f.run(value)); assert.equal(f.calls.length, 0); });
  await test('Account changes while capturing session reject before dispatch', async () => { const f = setup({ session: change => change(OTHER) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0); });
  for (const step of [1, 2, 3, 4, 5]) for (const back of [false, true]) await test(`Account departure at request ${step}, return=${back}`, async () => {
    const f = setup({ before: (call, change) => { if (call.index === step) { change(OTHER); if (back) change(OWNER); } } });
    await assert.rejects(() => f.run()); assert.equal(f.calls.length, step); assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
  });
  for (const desired of [true, false]) for (const thrown of [false, true]) await test(`Lost write acknowledgement ${desired}/${thrown} reconciles without another write`, async () => {
    const f = setup({ after: (call, response) => { if (call.operation !== 'select' && call.operation !== 'rpc') { if (thrown) throw Error('Lost response'); return { data: null, error: Error('Lost response') }; } return response; } });
    if (!desired) f.base.state.rows.event_rsvps = [own()];
    assert.equal((await f.run(desired)).isRsvp, desired); assert.equal(f.base.state.writes.length, 1); assert.equal(f.listeners.size, 0);
  });
  for (const status of ['hidden', 'pending', 'reported']) await test(`Unavailable event ${status} is blocked before write`, async () => { const f = setup(); f.base.state.rows.events[0].status = status; await assert.rejects(() => f.run()); assert.equal(f.base.state.writes.length, 0); });
  await test('Event disappears after cancellation; absent RSVP is not false success', async () => {
    const f = setup({ before: (call, _change, base) => { if (call.index === 5) base.state.rows.events = []; } }); await assert.rejects(() => f.run(false));
  });
  for (const value of [null, {}, [], { ...own(), user_id: OTHER }, { ...own(), event_id: OTHER }, { ...own(), status: 'interested' }]) await test(`Bad own-row confirmation ${JSON.stringify(value)}`, async () => {
    const f = setup({ after: (call, response) => call.index === 3 ? { data: value, error: null } : response }); await assert.rejects(() => f.run());
  });
  await test('Undefined cancellation result is not an absent row', async () => { const f = setup({ after: (call, response) => call.index === 3 ? { data: undefined, error: null } : response }); await assert.rejects(() => f.run(false)); });
  const summary = () => ({ event_id: EVENT, current_status: 'going', going_count: 1 });
  const badSummaries = [null, {}, [], [null], [{}], [summary(), summary()], [{ ...summary(), event_id: OTHER }], [{ ...summary(), current_status: null }],
    ...[-1, 0, 1.5, null, true, '1.5', ' 1', '01', 'Infinity', Number.MAX_SAFE_INTEGER + 1].map(going_count => [{ ...summary(), going_count }])];
  for (const value of badSummaries) await test(`Invalid summary ${JSON.stringify(value)}`, async () => {
    const f = setup({ after: (call, response) => call.operation === 'rpc' ? { data: value, error: null } : response }); await assert.rejects(() => f.run()); assert.equal(f.base.state.writes.length, 1);
  });
  await test('Postgres bigint decimal count accepted', async () => { const f = setup({ after: (call, response) => call.operation === 'rpc' ? { data: [{ ...summary(), going_count: '12' }], error: null } : response }); assert.equal((await f.run()).attendees, 12); });
  for (const step of [1, 2, 3, 4, 5]) await test(`Request error ${step} propagates without replay`, async () => {
    const f = setup({ before: call => { if (call.index === step) throw Error('transport unavailable'); } }); await assert.rejects(() => f.run()); assert.ok(f.base.state.writes.length <= 1); assert.equal(f.listeners.size, 0);
  });
  for (const screen of ['events', 'event-detail']) for (const cached of [false, true]) await test(`${screen} keeps title and cover while merging confirmation (cached=${cached})`, async () => {
    const f = consumer(screen, cached); await f.run(); assert.equal(f.state.detail.title, cached ? 'Newer title' : 'Preserved title'); assert.equal(f.state.detail.cover, 'https://example.test/photo.jpg'); assert.equal(f.state.detail.isRsvp, true); assert.equal(f.state.detail.attendees, 4);
    if (screen === 'events') assert.equal(f.state.events[0].title, 'Preserved title');
  });
  await test('Full real-event detail opens waitlist without an RSVP write', async () => {
    const f = consumer('event-detail', true, { event: { maxAttendees: 3 } }); await f.run();
    assert.deepEqual(f.routes, [{ pathname: '/event-waitlist', params: { eventId: 'e1' } }]);
    assert.equal(f.h.writes.length, 0); assert.equal(f.state.detail.isRsvp, false);
  });
  for (const options of [{ event: { maxAttendees: 3, isRsvp: true } }, { event: { maxAttendees: 3 }, synthetic: true }]) await test('Existing RSVP cancellation and synthetic event never enter the real waitlist: '+JSON.stringify(options), async () => {
    const f = consumer('event-detail', true, options); await f.run(); assert.equal(f.routes.length, 0); assert.equal(f.h.writes.length, 1);
  });
  const f = setup();
  await test('Direct helper refuses coercible target objects before capture', async () => {
    await assert.rejects(() => f.helper.setSupabaseEventRsvp({ toString: () => EVENT }, true, OWNER)); assert.equal(f.calls.length, 0);
  });
  await test('Confirmation refuses a nonboolean desired value', () => {
    assert.throws(() => f.helper.confirmEventRsvp({ id: EVENT, isRsvp: 'true', attendees: 1 }, EVENT, 'true'));
  });
  for (const value of [null, {}, { id: OTHER, isRsvp: true, attendees: 1 }, { id: EVENT, isRsvp: false, attendees: 1 }, { id: EVENT, isRsvp: true, attendees: '1' }]) await test(`Invalid external confirmation ${JSON.stringify(value)}`, () => { assert.throws(() => f.helper.confirmEventRsvp(value, EVENT, true)); });
  console.log(JSON.stringify({ ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (results.some(x => x.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
