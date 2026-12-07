const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const copy = value => JSON.parse(JSON.stringify(value));
const row = (patch = {}) => ({ userId: 'owner', eventId: 'e1', isGoing: true, updatedAt: '2026-09-15T00:00:00.000Z', ...patch });
async function check(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(initial = null, hooks = {}) {
  let raw = initial, reads = 0; const writes = [];
  const api = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore('rork-2026-main/expo/lib/events/localRsvps.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { assert.equal(key, 'kurdlove_local_event_rsvps'); const value = raw; await hooks.read?.(++reads); return value; },
      async setItem(key, value) { assert.equal(key, 'kurdlove_local_event_rsvps'); writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
    } },
  } });
  return { api, writes, reads: () => reads, raw: () => raw, replace: value => { raw = value; }, rows: () => JSON.parse(raw),
    fetch: (user = 'owner', signal) => api.fetchLocalEventRsvps(user, signal), set: (going, user = 'owner', event = 'e1') => api.saveLocalEventRsvp(user, event, going) };
}
function hookFixture(storage, options = {}) {
  const slots = []; let cursor = 0, active, previousKey, previousIdentity, result, queryOptions;
  const queries = new Map(), writes = [], effects = [];
  const getQuery = user => { if (!queries.has(user)) queries.set(user, { data: {}, isSuccess: true, isError: false, isFetching: false }); return queries.get(user); };
  const client = {
    async cancelQueries() { await options.cancel?.(); },
    getQueryData(key) { options.readCache?.(); return getQuery(key[1]).data; },
    setQueryData(key, value) { options.cache?.(); effects.push(['cache', key]); const q = getQuery(key[1]); q.data = typeof value === 'function' ? value(q.data) : value; },
    invalidateQueries() { effects.push(['invalidate']); return options.invalidate?.(); },
  };
  const hook = loadSource('rork-2026-main/expo/lib/events/useLocalEventRsvps.ts', { imports: {
    react: {
      useRef(value) { const i = cursor++; return slots[i] ?? (slots[i] = { current: value }); },
      useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; effects.push(['state']); }]; },
    },
    '@tanstack/react-query': { useQueryClient: () => client, useQuery: opts => { queryOptions = opts; return getQuery(opts.queryKey[1]); } },
    '@/lib/api/queryKeys': { queryKeys: { events: { localRsvps: (user, scope) => ['rsvps', user, scope] } } },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount(userId, mode) {
      const key = JSON.stringify([userId, mode]);
      if (previousKey !== key) { const identity = { userId, mode, isCurrent: () => active === identity }; previousKey = key; previousIdentity = identity; }
      active = previousIdentity; return active;
    } },
    './localRsvps': { ...storage.api, async saveLocalEventRsvp(user, event, going) { writes.push([user, event, going]); return options.result ? options.result(user, event, going) : storage.set(going, user, event); } },
  } });
  return { render(user = 'owner', scope = 'e1', enabled = true) { cursor = 0; result = hook.useLocalEventRsvps(user, enabled, scope); return result; },
    get value() { return result; }, get queryOptions() { return queryOptions; }, getQuery, writes, effects, leave() { active = null; } };
}
async function main() {
  const invalid = [null, {}, [], ...['userId', 'eventId'].flatMap(key => ['', ' ', ' padded ', null, 1].map(value => row({ [key]: value }))),
    ...[null, 'true', 1].map(isGoing => row({ isGoing })), ...['', 'bad', null, 1].map(updatedAt => row({ updatedAt }))];
  for (const [i, raw] of ['', '{broken', '{}', 'null', 'true', '1', '"text"', ...invalid.map(value => JSON.stringify([value])),
    JSON.stringify([row(), row()]), JSON.stringify([row(), row({ userId: 'other', updatedAt: 'bad' })])].entries()) {
    await check(`Corrupt store ${i} rejects read/save/remove unchanged`, async () => {
      const f = fixture(raw); await assert.rejects(f.fetch()); await assert.rejects(f.set(true)); await assert.rejects(f.set(false));
      assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
    });
  }
  for (const key of ['user', 'event']) for (const value of ['', ' ', ' x ', null, undefined, 1, [], {}]) await check(`Invalid ${key} input ${JSON.stringify(value)} before I/O`, async () => {
    const f = fixture(); const user = key === 'user' ? value : 'owner', event = key === 'event' ? value : 'e1';
    await assert.rejects(f.api.saveLocalEventRsvp(user, event, true)); await assert.rejects(f.api.fetchLocalEventRsvp(user, event)); assert.equal(f.reads(), 0);
  });
  for (const value of [null, undefined, 'true', 0, 1]) await check(`Invalid desired state ${value}`, async () => { const f = fixture(); await assert.rejects(f.set(value)); assert.equal(f.reads(), 0); });
  for (const initial of [null, '[]']) await check(`Missing/empty store ${initial} and explicit false override`, async () => {
    const f = fixture(initial); assert.deepEqual(copy(await f.fetch()), {}); assert.equal(await f.api.fetchLocalEventRsvp('owner', 'e1'), null);
    await f.set(false); assert.equal(f.rows()[0].isGoing, false); const raw = f.raw(); await f.set(false); assert.equal(f.raw(), raw); assert.equal(f.writes.length, 1);
    await f.set(true); await f.set(true); assert.equal(f.writes.length, 2);
  });
  await check('Foreign rows, unknown metadata and order survive target updates', async () => {
    const rows = [row({ userId: 'other', extra: { keep: 1 } }), row({ extra: ['retain'] }), row({ eventId: 'e2' })];
    const f = fixture(JSON.stringify(rows)); await f.set(false); assert.deepEqual(f.rows()[0], rows[0]); assert.deepEqual(f.rows()[1].extra, ['retain']); assert.deepEqual(f.rows()[2], rows[2]);
    assert.deepEqual(copy(await f.fetch()), { e1: false, e2: true });
  });
  await check('Prototype-shaped and delimited IDs remain separate own properties', async () => {
    const f = fixture(); await f.set(true, 'owner', '__proto__'); await f.set(false, 'owner', 'constructor'); await f.set(true, 'a|b', 'c'); await f.set(false, 'a', 'b|c');
    const data = await f.fetch(); assert.equal(Object.hasOwn(data, '__proto__'), true); assert.equal(data.__proto__, true); assert.equal(data.constructor, false); assert.equal(f.rows().length, 4);
  });
  for (const phase of ['read', 'beforeWrite', 'afterWrite']) for (const going of [true, false]) await check(`${phase} failure/${going} retry`, async () => {
    const original = JSON.stringify([row({ isGoing: !going })]); const f = fixture(original, { [phase]: n => { if (n === 1) throw Error('isolated'); } });
    await assert.rejects(f.set(going)); if (phase !== 'afterWrite') assert.equal(f.raw(), original); await f.set(going); assert.equal(f.rows()[0].isGoing, going);
    if (phase === 'afterWrite') assert.equal(f.writes.length, 1);
  });
  await check('Shared queue serializes all owners and reads without lost rows', async () => {
    const gate = deferred(), started = deferred(); const f = fixture(null, { read: async n => { if (n === 1) { started.resolve(); await gate.promise; } } });
    const a = f.set(true); await started.promise; const b = f.set(true, 'other', 'e2'); const read = f.fetch(); const c = f.set(false);
    await tick(); assert.equal(f.reads(), 1); gate.resolve(); await a; await b; assert.equal((await read).e1, true); await c; assert.equal(f.rows().length, 2); assert.equal(f.rows()[0].isGoing, false);
  });
  for (const phase of ['before', 'after']) await check(`Abort ${phase} read`, async () => {
    const signal = { aborted: phase === 'before' }; const f = fixture('[]', { read: () => { signal.aborted = true; } }); await assert.rejects(f.fetch('owner', signal)); await f.fetch(); assert.equal(f.writes.length, 0);
  });
  await check('Hook preserves desired state after lost acknowledgement in both directions', async () => {
    let fail = true; const f = fixture(null, { afterWrite: () => { if (fail) { fail = false; throw Error('lost'); } } }); const h = hookFixture(f); h.render();
    assert.equal(await h.value.toggle('e1', false), undefined); h.render(); assert.equal(h.value.hasError('e1'), true); assert.equal(h.value.values.e1, undefined);
    assert.equal(await h.value.toggle('e1', false), true); h.render(); assert.equal(h.value.values.e1, true); assert.equal(f.writes.length, 1);
    fail = true; await h.value.toggle('e1', false); h.render(); assert.equal(h.value.values.e1, true); assert.equal(h.value.hasError('e1'), true);
    assert.equal(await h.value.toggle('e1', false), false); h.render(); assert.equal(h.value.values.e1, false); assert.equal(f.writes.length, 2);
  });
  await check('Retry keeps intent even when a refresh reveals the uncertain persisted state', async () => {
    let fail = true; const f = fixture(null, { afterWrite: () => { if (fail) { fail = false; throw Error('lost'); } } }); const h = hookFixture(f); h.render(); await h.value.toggle('e1', false);
    h.getQuery('owner').data = await f.fetch(); h.render(); assert.equal(await h.value.toggle('e1', true), true); assert.equal(f.writes.length, 1);
  });
  await check('Immediate per-event lock and concurrent other-event writes', async () => {
    const gate = deferred(); const f = fixture(null, { beforeWrite: n => n === 1 ? gate.promise : undefined }); const h = hookFixture(f); h.render();
    const a = h.value.toggle('e1', false), b = h.value.toggle('e1', false), c = h.value.toggle('e2', false); await tick(); assert.equal(h.writes.length, 2);
    h.render(); assert.equal(h.value.isPending('e1'), true); gate.resolve(); await Promise.all([a, b, c]); h.render(); assert.deepEqual(copy(h.value.values), { e1: true, e2: true });
  });
  for (const phase of ['before', 'after']) for (const transition of ['account', 'target', 'leave', 'return']) await check(`Departure ${transition}/${phase} suppresses callbacks`, async () => {
    const gate = deferred(); const f = fixture(null, phase === 'after' ? { afterWrite: () => gate.promise } : {}); const h = hookFixture(f, phase === 'before' ? { cancel: () => gate.promise } : {});
    h.render(); const action = h.value.toggle('e1', false); await tick();
    if (transition === 'leave') h.leave(); else if (transition === 'target') h.render('owner', 'e2'); else { h.render('other'); if (transition === 'return') h.render(); }
    const count = h.effects.length; gate.resolve(); assert.equal(await action, undefined); assert.equal(h.effects.length, count); if (phase === 'before') assert.equal(f.writes.length, 0);
  });
  for (const state of ['error', 'pending', 'disabled', 'ownerless']) await check(`Unresolved ${state} blocks writes`, async () => {
    const f = fixture(), h = hookFixture(f); if (state === 'error' || state === 'pending') h.getQuery('owner').isSuccess = false;
    h.render(state === 'ownerless' ? '' : 'owner', 'e1', state !== 'disabled'); assert.equal(h.value.blocked, true); await h.value.toggle('e1', false); assert.equal(h.writes.length, 0);
    assert.equal(h.queryOptions.retry, false); assert.equal(h.queryOptions.refetchOnMount, 'always');
  });
  for (const result of [undefined, null, {}, 'true', false]) await check(`Invalid acknowledgement ${JSON.stringify(result)}`, async () => {
    const h = hookFixture(fixture(), { result: () => result }); h.render(); assert.equal(await h.value.toggle('e1', false), undefined); h.render(); assert.equal(h.value.hasError('e1'), true);
  });
  for (const invalidate of [() => { throw Error('sync'); }, () => Promise.reject(Error('async'))]) await check('Cache failure is not persistence failure', async () => {
    const f = fixture(), h = hookFixture(f, { cache: () => { throw Error('cache'); }, invalidate }); h.render(); assert.equal(await h.value.toggle('e1', false), true);
    await tick(); h.render(); assert.equal(h.value.values.e1, true); assert.equal(h.value.hasError('e1'), false); assert.equal(await h.value.toggle('e1', false), false); h.render(); assert.equal(h.value.values.e1, false);
  });
  await check('Concurrent cache failure uses the latest cache snapshot without reviving old states', async () => {
    let calls = 0; const f = fixture(), h = hookFixture(f, { cache: () => { if (++calls > 1) throw Error('cache'); } }); h.render();
    await Promise.all([h.value.toggle('e1', false), h.value.toggle('e2', false)]); h.render(); assert.deepEqual(copy(h.value.values), { e1: true, e2: true });
    h.getQuery('owner').data = { e1: false, e2: true }; h.render(); await h.value.toggle('e3', false); h.render(); assert.equal(h.value.values.e1, false); assert.equal(h.value.values.e3, true);
  });
  await check('Query consumes the supplied AbortSignal', async () => { const h = hookFixture(fixture()); h.render(); await assert.rejects(h.queryOptions.queryFn({ signal: { aborted: true } })); });
  await check('Both consumers use the shared controller, feedback and no old local writer', async () => {
    for (const file of ['events.tsx', 'event-detail.tsx']) { const source = fs.readFileSync(`rork-2026-main/expo/app/${file}`, 'utf8'); assert.match(source, /useLocalEventRsvps\(/); assert.match(source, /LocalRsvpFeedback/); assert.doesNotMatch(source, /saveLocalEventRsvp\(/); }
    const detail = fs.readFileSync('rork-2026-main/expo/app/event-detail.tsx', 'utf8'); assert.match(detail, /authUserId \?\? ""/); assert.match(detail, /disabled: rsvpDisabled, busy: rsvpBusy/);
    assert.match(detail, /typeof storedGoing === "boolean"/); assert.match(detail, /rsvpNoticeState\?\.scope === rsvpNoticeScope/);
    const list = fs.readFileSync('rork-2026-main/expo/app/events.tsx', 'utf8'); assert.match(list, /disabled: featuredRsvpDisabled, busy: featuredRsvpPending/);
  });
  console.log(JSON.stringify({ ok: results.every(item => item.status === 'PASS'), passed: results.filter(item => item.status === 'PASS').length, total: results.length, failures: results.filter(item => item.status !== 'PASS') }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
