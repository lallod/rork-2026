const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const expoRequire = createRequire(path.resolve('rork-2026-main/expo/package.json'));
const { QueryClient, QueryObserver, InfiniteQueryObserver } = expoRequire('@tanstack/react-query');
const root = 'rork-2026-main/expo/';
const { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const { confirmEventRsvp } = loadSource(root + 'lib/api/eventRsvps.ts', { imports: { './publicationAccount': {} } });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const event = (patch = {}) => ({ id: 'e1', title: 'Preserved title', cover: 'fixture.jpg', isRsvp: false, attendees: 3, ...patch });
const copy = x => JSON.parse(JSON.stringify(x));
function hookFixture(options = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  let cursor = 0, identity, previousKey, active, value;
  const slots = [], writes = [], effects = [];
  const cancel = client.cancelQueries.bind(client), setMany = client.setQueriesData.bind(client), setOne = client.setQueryData.bind(client), invalidate = client.invalidateQueries.bind(client);
  client.cancelQueries = async (opts) => { effects.push(['cancel', opts]); await options.cancel?.(effects.filter(x => x[0] === 'cancel').length); return cancel(opts); };
  client.setQueriesData = (...args) => { options.cache?.('many'); effects.push(['cache']); return setMany(...args); };
  client.setQueryData = (...args) => { options.cache?.('one'); effects.push(['cache']); return setOne(...args); };
  client.invalidateQueries = (...args) => { effects.push(['invalidate', ...args]); return options.liveInvalidate ? invalidate(...args) : options.invalidate?.(); };
  const api = loadSource(root + 'lib/events/useLiveEventRsvps.ts', { imports: {
    react: {
      useRef(initial) { const i = cursor++; return slots[i] ?? (slots[i] = { current: initial }); },
      useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], update => { slots[i] = typeof update === 'function' ? update(slots[i]) : update; effects.push(['state']); }]; },
    },
    '@tanstack/react-query': { useQueryClient: () => client },
    '@/lib/api/events': { async rsvpLiveEvent(id, desired, user) { writes.push([id, desired, user]); return options.write ? options.write(id, desired, user) : { id, isRsvp: desired, attendees: desired ? 4 : 3 }; } },
    '@/lib/api/eventRsvps': { confirmEventRsvp }, '@/lib/api/queryKeys': { queryKeys },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount(userId, mode) {
      const key = JSON.stringify([userId, mode]);
      if (key !== previousKey) { identity = { userId, mode, isCurrent: () => active === identityAtCreation }; const identityAtCreation = identity; previousKey = key; }
      active = identity; return identity;
    } },
  } });
  return { client, writes, effects, merge: api.mergeEventRsvpCache, render(user = 'owner', scope = 'e1', enabled = true) { cursor = 0; value = api.useLiveEventRsvps(user, enabled, scope); return value; }, get value() { return value; }, leave() { active = null; } };
}

function consumer(screen, cached, options = {}) {
  const currentEvent = event({ cover: 'https://example.test/photo.jpg', ...options.event }), h = hookFixture();
  h.render();
  h.client.setQueryData(queryKeys.events.detail('e1', 'owner'), cached ? { ...currentEvent, title: 'Newer title' } : undefined);
  h.client.setQueryData(queryKeys.events.liveFiltered('filter', 'owner'), [currentEvent]);
  const file = root + `app/${screen}.tsx`, name = screen === 'events' ? 'toggleRsvp' : 'handleRsvp';
  const { node, source } = variableInitializer(file, name);
  const notices = [], routes = [];
  let waitlistSetup = '';
  if (screen === 'event-detail') for (const key of ['canOpenWaitlist', 'useWaitlistForFullEvent']) {
    const initializer = variableInitializer(file, key);
    waitlistSetup += 'const ' + key + ' = ' + initializer.node.getText(initializer.source) + ';\n';
  }
  const run = evaluate(waitlistSetup + 'module.exports = ' + node.getText(source), file, { globals: {
    useCallback: fn => fn, sourceEvents: [currentEvent], event: currentEvent, sourceEvent: currentEvent,
    usingLiveEvents: true, shouldUseLiveSavedItems: true, rsvpDisabled: false, liveRsvpState: h.value, localRsvpState: {},
    setRsvpNotice: value => notices.push(value), setSavedNotice() {},
    eventUsesLiveApi: true, isSyntheticEvent: options.synthetic ?? false, isOwnOrganizer: false,
    isGoing: currentEvent.isRsvp, attendeeCount: currentEvent.attendees, router: { push: route => routes.push(copy(route)) },
  } });
  return { h, notices, routes, state: { get detail() { return h.client.getQueryData(queryKeys.events.detail('e1', 'owner')); }, get events() { return h.client.getQueryData(queryKeys.events.liveFiltered('filter', 'owner')); } },
    async run() { await run('e1'); await tick(); } };
}

async function main() {
  const results = [];
  async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
  function detailOptions(fetchLiveEvent) {
    const file = root + 'app/event-detail.tsx', { node, source } = variableInitializer(file, 'liveEventQuery');
    return evaluate('module.exports = ' + node.getText(source), file, { globals: {
      useQuery: options => options, queryKeys, eventId: 'e1', liveCurrentUserId: 'owner', fetchLiveEvent,
      usingLiveEvents: true, shouldFetchLiveEventDetail: true, isCurrentUserLoading: false,
    } });
  }
  function selectedLiveEvent(liveEventQuery) {
    const file = root + 'app/event-detail.tsx', { node, source } = variableInitializer(file, 'liveEvent');
    return evaluate('module.exports = ' + node.getText(source), file, { globals: { liveEventQuery } });
  }
  for (const failure of [Error('Event is not available'), { code: 'PGRST116', message: 'No rows' }, Error('offline')]) {
    await test(`Detail does not show cached event after failed revalidation: ${failure.message}`, async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
      const options = detailOptions(async () => { throw failure; });
      client.setQueryData(options.queryKey, event());
      const observer = new QueryObserver(client, options), stop = observer.subscribe(() => {});
      try {
        await observer.refetch(); const result = observer.getCurrentResult();
        assert.equal(result.isError, true); assert.equal(result.data.title, 'Preserved title');
        assert.equal(selectedLiveEvent(result), undefined);
      } finally { stop(); client.clear(); }
    });
  }
  await test('Detail rechecks even fresh cached data on entry and waits for the result', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const gate = deferred(); let reads = 0;
    const options = detailOptions(() => { reads++; return gate.promise; });
    client.setQueryData(options.queryKey, event());
    const observer = new QueryObserver(client, options), stop = observer.subscribe(() => {});
    try {
      await tick(); assert.equal(reads, 1); assert.equal(observer.getCurrentResult().isFetching, true);
      assert.equal(selectedLiveEvent(observer.getCurrentResult()), undefined);
      gate.resolve(event({ title: 'Freshly authorized event' })); await tick(); await tick();
      assert.equal(selectedLiveEvent(observer.getCurrentResult()).title, 'Freshly authorized event');
    } finally { gate.resolve(event()); stop(); client.clear(); }
  });
  for (const patch of [{ fetchStatus: 'paused' }, { fetchStatus: 'fetching' }, { isFetchedAfterMount: false }, { isSuccess: false }]) {
    await test(`Detail never authorizes cached data in ${JSON.stringify(patch)}`, () => {
      assert.equal(selectedLiveEvent({ data: event(), isSuccess: true, fetchStatus: 'idle', isFetchedAfterMount: true, ...patch }), undefined);
    });
  }
  await test('Missing event classification accepts PostgREST objects without hiding network errors', () => {
    const file = root + 'app/event-detail.tsx', { source } = variableInitializer(file, 'liveEvent');
    const fn = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'isNotFoundError');
    const check = evaluate(fn.getText(source) + '\nmodule.exports = isNotFoundError;', file);
    for (const value of [{ code: 'PGRST116' }, { message: 'Event is not available' }, Error('Event not found'), Error('removed')]) assert.equal(check(value), true);
    for (const value of [null, undefined, 'offline', {}, Error('offline'), { code: '42501' }]) assert.equal(check(value), false);
  });
  for (const key of ['liveFiltered', 'livePaged', 'detail']) await test(`${key} differs by owner and target`, () => {
    assert.notDeepEqual(copy(queryKeys.events[key]('x', 'a')), copy(queryKeys.events[key]('x', 'b')));
    assert.notDeepEqual(copy(queryKeys.events[key]('x', 'a')), copy(queryKeys.events[key]('y', 'a')));
  });
  await test('Paged, flat, detail and own namespaces cannot alias', () => {
    const keys = [queryKeys.events.liveFiltered('x', 'a'), queryKeys.events.livePaged('x', 'a'), queryKeys.events.detail('x', 'a'), queryKeys.events.own('a')];
    assert.equal(new Set(keys.map(x => JSON.stringify(x))).size, 4);
  });
  for (const desired of [true, false]) await test(`Confirmed ${desired} updates only the initiating account, preserving all cache shapes`, async () => {
    const h = hookFixture(), source = event({ isRsvp: !desired }); h.render();
    for (const user of ['owner', 'other']) {
      h.client.setQueryData(queryKeys.events.liveFiltered('f', user), [source, event({ id: 'e2' })]);
      h.client.setQueryData(queryKeys.events.livePaged('f', user), { pages: [[source], [event({ id: 'e2' })]], pageParams: [0, 20] });
      h.client.setQueryData(queryKeys.events.own(user), [source]);
      h.client.setQueryData(queryKeys.events.detail('e1', user), event({ isRsvp: !desired, title: 'New title' }));
    }
    assert.equal(await h.value.toggle(source), desired); h.render();
    assert.equal(h.value.apply(source).isRsvp, desired);
    const d = h.client.getQueryData(queryKeys.events.detail('e1', 'owner')); assert.equal(d.title, 'New title'); assert.equal(d.cover, 'fixture.jpg'); assert.equal(d.isRsvp, desired);
    assert.equal(h.client.getQueryData(queryKeys.events.detail('e1', 'other')).isRsvp, !desired);
    const pages = h.client.getQueryData(queryKeys.events.livePaged('f', 'owner')); assert.deepEqual(pages.pageParams, [0, 20]); assert.equal(pages.pages[0][0].isRsvp, desired); assert.equal(pages.pages[1][0].id, 'e2');
    assert.equal(h.client.getQueryData(queryKeys.events.own('owner'))[0].isRsvp, desired);
  });
  for (const desired of [true, false]) await test(`Pending ${desired} does not change displayed state; duplicate clicks are locked synchronously`, async () => {
    const gate = deferred(), h = hookFixture({ write: () => gate.promise }), source = event({ isRsvp: !desired }); h.render();
    const a = h.value.toggle(source), b = h.value.toggle(source); await tick(); assert.equal(h.writes.length, 1); h.render();
    assert.equal(h.value.isPending('e1'), true); assert.equal(h.value.apply(source).isRsvp, !desired);
    gate.resolve({ id: 'e1', isRsvp: desired, attendees: 4 }); await a; await b; h.render(); assert.equal(h.value.isPending('e1'), false); assert.equal(h.value.apply(source).isRsvp, desired);
  });
  for (const desired of [true, false]) await test(`Unknown result retains ${desired} retry intent despite fresh server state`, async () => {
    let fail = true; const h = hookFixture({ write: (id, value) => { if (fail) { fail = false; throw Error('lost'); } return { id, isRsvp: value, attendees: 4 }; } }); h.render();
    await h.value.toggle(event({ isRsvp: !desired })); h.render(); assert.equal(h.value.hasError('e1'), true);
    assert.equal(await h.value.toggle(event({ isRsvp: desired })), desired); assert.deepEqual(h.writes.map(x => x[1]), [desired, desired]);
  });
  await test('Rejected last-seat RSVP refreshes capacity for the current account without another write', async () => {
    let fail = true, seats = 0;
    const reads = { owner: 0, other: 0 };
    const h = hookFixture({ liveInvalidate: true, write: (id, desired) => {
      if (fail) throw Error('Event capacity has been reached.');
      return { id, isRsvp: desired, attendees: desired ? 1 : 0 };
    } }); h.render();
    const observers = ['owner', 'other'].map(user => new QueryObserver(h.client, {
      queryKey: queryKeys.events.detail('e1', user),
      queryFn: async () => { reads[user]++; return event({ attendees: seats, maxAttendees: 1 }); },
    }));
    const stops = observers.map(observer => observer.subscribe(() => {}));
    try {
      await observers[0].refetch(); await observers[1].refetch();
      const source = observers[0].getCurrentResult().data, before = { ...reads }; seats = 1;
      assert.equal(await h.value.toggle(source), undefined); await tick(); await tick(); h.render();
      assert.equal(observers[0].getCurrentResult().data.attendees, 1);
      assert.equal(observers[0].getCurrentResult().data.isRsvp, false);
      assert(reads.owner > before.owner); assert.equal(reads.other, before.other);
      assert.equal(h.value.hasError('e1'), true); assert.equal(h.value.isPending('e1'), false);
      assert.equal(h.writes.length, 1);
      fail = false; seats = 0;
      assert.equal(await h.value.toggle(observers[0].getCurrentResult().data), true);
      assert.deepEqual(h.writes.map(x => x[1]), [true, true]);
    } finally { stops.forEach(stop => stop()); h.client.clear(); }
  });
  for (const failure of ['sync', 'async']) await test(`Rejected write with ${failure} refresh failure stays retryable without automatic mutation`, async () => {
    const h = hookFixture({ write: () => { throw Error('capacity'); }, invalidate: () => {
      if (failure === 'sync') throw Error('offline');
      return Promise.reject(Error('offline'));
    } }); h.render();
    assert.equal(await h.value.toggle(event()), undefined); await tick(); h.render();
    assert.equal(h.value.hasError('e1'), true); assert.equal(h.value.isPending('e1'), false);
    assert.equal(h.value.apply(event()).isRsvp, false); assert.equal(h.writes.length, 1);
    assert.equal(h.effects.filter(x => x[0] === 'invalidate').length, 1);
  });
  for (const transition of ['account', 'target', 'leave']) await test(`Rejected old write cannot refresh after ${transition} change`, async () => {
    const gate = deferred(), h = hookFixture({ write: () => gate.promise }); h.render();
    const pending = h.value.toggle(event()); await tick();
    if (transition === 'leave') h.leave(); else h.render(transition === 'account' ? 'other' : 'owner', transition === 'target' ? 'e2' : 'e1');
    const before = h.effects.length; gate.reject(Error('capacity'));
    assert.equal(await pending, undefined); await tick(); assert.equal(h.effects.length, before);
  });
  for (const phase of ['before', 'write', 'after']) for (const transition of ['account', 'target', 'filter', 'disabled', 'leave', 'return']) await test(`${transition} at ${phase} suppresses old callbacks`, async () => {
    const gate = deferred(), source = event();
    const h = hookFixture({ cancel: n => (phase === 'before' && n === 1) || (phase === 'after' && n === 2) ? gate.promise : undefined,
      write: () => phase === 'write' ? gate.promise : { id: 'e1', isRsvp: true, attendees: 4 } }); h.render(); const action = h.value.toggle(source); await tick();
    if (transition === 'leave') h.leave(); else if (transition === 'disabled') h.render('owner', 'e1', false); else if (transition === 'target' || transition === 'filter') h.render('owner', transition); else { h.render('other'); if (transition === 'return') h.render(); }
    const before = h.effects.length; gate.resolve({ id: 'e1', isRsvp: true, attendees: 4 }); assert.equal(await action, undefined); await tick(); assert.equal(h.effects.length, before);
    if (phase === 'before') assert.equal(h.writes.length, 0);
    if (transition !== 'leave') assert.equal(h.value.apply(source).isRsvp, false);
  });
  for (const invalid of [null, {}, { id: 'e2', isRsvp: true, attendees: 4 }, { id: 'e1', isRsvp: false, attendees: 4 }, { id: 'e1', isRsvp: true, attendees: -1 }]) await test(`Invalid confirmation ${JSON.stringify(invalid)} stays unconfirmed`, async () => {
    const h = hookFixture({ write: () => invalid }), source = event(); h.render(); assert.equal(await h.value.toggle(source), undefined); h.render(); assert.equal(h.value.apply(source).isRsvp, false); assert.equal(h.value.hasError('e1'), true);
  });
  for (const failure of ['many', 'one', 'cancel', 'invalidate-sync', 'invalidate-async']) await test(`Post-write ${failure} failure cannot turn confirmed success into failure`, async () => {
    const h = hookFixture({ cache: type => { if (failure === type) throw Error('cache'); }, cancel: n => { if (failure === 'cancel' && n === 2) throw Error('cancel'); },
      invalidate: () => { if (failure === 'invalidate-sync') throw Error('refetch'); if (failure === 'invalidate-async') return Promise.reject(Error('refetch')); } });
    const source = event(); h.render(); assert.equal(await h.value.toggle(source), true); await tick(); h.render(); assert.equal(h.value.hasError('e1'), false); assert.equal(h.value.apply(source).isRsvp, true);
    assert.equal(await h.value.toggle(source), false); assert.deepEqual(h.writes.map(x => x[1]), [true, false]);
  });
  for (const state of ['disabled', 'ownerless']) await test(`${state} does not write`, async () => { const h = hookFixture(); h.render(state === 'ownerless' ? '' : 'owner', 'e1', state !== 'disabled'); await h.value.toggle(event()); assert.equal(h.writes.length, 0); });
  await test('Fresh event snapshot supersedes a fallback confirmation', async () => {
    const h = hookFixture({ cache: () => { throw Error('cache'); } }), source = event(); h.render(); await h.value.toggle(source); h.render(); assert.equal(h.value.apply(source).isRsvp, true); assert.equal(h.value.apply(event()).isRsvp, false);
  });
  for (const screen of ['events', 'event-detail']) for (const cached of [false, true]) await test(`${screen} delegates confirmation and keeps metadata (${cached})`, async () => {
    const f = consumer(screen, cached); await f.run(); assert.equal(f.state.detail.title, cached ? 'Newer title' : 'Preserved title'); assert.equal(f.state.detail.isRsvp, true); assert.equal(f.state.events[0].isRsvp, true);
    if (screen === 'event-detail') assert.deepEqual(f.notices, [null, 'RSVP saved']);
  });
  for (const transition of ['account', 'filter']) await test(`Infinite query isolates late pages after ${transition} change`, async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }), gate = deferred(); let calls = 0;
    const options = (user, filter) => ({ queryKey: queryKeys.events.livePaged(filter, user), initialPageParam: 0, getNextPageParam: () => 20,
      queryFn: ({ pageParam }) => { calls++; return pageParam ? gate.promise : [event({ title: user + filter })]; } });
    const observer = new InfiniteQueryObserver(client, options('a', 'first')), stop = observer.subscribe(() => {}); await observer.refetch();
    const old = observer.fetchNextPage({ cancelRefetch: false }); const duplicate = observer.fetchNextPage({ cancelRefetch: false }); await tick(); const count = calls;
    observer.setOptions(options(transition === 'account' ? 'b' : 'a', transition === 'filter' ? 'second' : 'first')); await observer.refetch(); gate.resolve([event({ id: 'old-page' })]); await old; await duplicate;
    const pages = observer.getCurrentResult().data.pages; assert.equal(pages.length, 1); assert.notEqual(pages[0][0].id, 'old-page'); assert.equal(count, 2); stop(); client.clear();
  });
  await test('Every detail/filter cache call supplies an owner, and live consumers use the controller', () => {
    const app = root + 'app/';
    for (const file of ['events.tsx', 'event-detail.tsx', 'search.tsx', 'report.tsx', 'my-events.tsx', 'create-event.tsx', '(tabs)/messages/chat.tsx']) {
      const source = fs.readFileSync(app + file, 'utf8'); for (const match of source.matchAll(/queryKeys\.events\.(?:detail|liveFiltered|livePaged)\(([^)]*)\)/g)) assert.match(match[1], /, liveCurrentUserId$/);
    }
    const list = fs.readFileSync(app + 'events.tsx', 'utf8'); assert.match(list, /useInfiniteQuery\(/); assert.doesNotMatch(list, /setEvents\(/);
    for (const file of ['events.tsx', 'event-detail.tsx']) { const source = fs.readFileSync(app + file, 'utf8'); assert.match(source, /useLiveEventRsvps\(/); assert.doesNotMatch(source, /rsvpLiveEvent\(/); }
  });
  await test('Technical cache-word exclusion never excludes a visible detail label', () => {
    const source = fs.readFileSync('scripts/i18n-build-sorani-catalog.cjs', 'utf8');
    const start = source.indexOf('function isTechnicalSource('), end = source.indexOf('\nfunction isProtectedContent', start);
    const check = evaluate(source.slice(start, end) + '\nmodule.exports = isTechnicalSource;', 'catalog.ts', { globals: { TECHNICAL_EXACT: new Set(), TEST_ID_PREFIXES: [] } });
    assert.equal(check({ source: 'detail', files: new Set([root + 'lib/api/queryKeys.ts']) }), true);
    assert.equal(check({ source: 'detail', files: new Set([root + 'lib/api/queryKeys.ts', root + 'app/events.tsx']) }), false);
    assert.equal(check({ source: 'detail', files: new Set([root + 'app/events.tsx']) }), false);
  });
  console.log(JSON.stringify({ ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (results.some(x => x.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { hookFixture, consumer, queryKeys, event };
