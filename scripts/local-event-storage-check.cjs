const assert = require('node:assert/strict');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const row = (patch = {}) => ({
  id: 'local-event-one', organizerId: 'owner', title: 'Evening', description: 'Community gathering',
  cover: '', date: 'Sep 25, 2026', time: '18:00', location: 'Oslo', city: 'Oslo',
  attendees: 1, maxAttendees: 20, organizer: 'Host', organizerAvatar: '', category: 'Culture',
  isRsvp: true, price: 'Free', status: 'published', ...patch,
});
function fixture(initial = null, hooks = {}) {
  let raw = initial, reads = 0; const writes = [];
  const api = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore('rork-2026-main/expo/lib/events/localEvents.ts', { imports: {
    './localEventStorageLock': require('./lib/event-storage-lock-fixture.cjs').lockFixture('web').api,
    './localEventCoverOwnership': loadSource('rork-2026-main/expo/lib/events/localEventCoverOwnership.ts'),
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { assert.equal(key, 'kurdlove_local_events'); await hooks.read?.(++reads); return raw; },
      async setItem(key, value) { assert.equal(key, 'kurdlove_local_events'); writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
    } },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.some(value => value.includes('qa-fixture')) },
  } });
  return { api, writes, reads: () => reads, raw: () => raw, rows: () => JSON.parse(raw), replace: value => { raw = value; } };
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  const expression = (file, name, globals) => {
    const { node, source } = variableInitializer(`rork-2026-main/expo/app/${file}.tsx`, name);
    return evaluate(`module.exports = ${node.getText(source)};`, 'fixture.ts', { globals });
  };
  const invalidRows = [null, [], {}, ...['id', 'organizerId'].flatMap(key => ['', ' ', ' padded ', null, 1].map(value => row({ [key]: value }))),
    ...['title', 'description', 'cover', 'date', 'time', 'location', 'city', 'organizer', 'organizerAvatar', 'category', 'price'].map(key => row({ [key]: null })),
    ...['attendees', 'maxAttendees'].flatMap(key => [-1, 1.5, null, '2', Number.MAX_SAFE_INTEGER + 1].map(value => row({ [key]: value }))),
    ...[null, 'yes', 1].map(isRsvp => row({ isRsvp })), ...[null, '', 'approved', 1].map(status => row({ status })),
    row({ saved: 'true' }), row({ isSynthetic: 'false' }), row({ syntheticDisclosure: 1 }), row({ startsAt: 'bad' }), row({ startsAt: null })];
  const invalidStores = ['', '{broken', '{}', 'null', 'true', '1', '"text"', ...invalidRows.map(value => JSON.stringify([value])),
    JSON.stringify([row(), row()]), JSON.stringify([row(), row({ id: 'foreign', title: null })])];
  for (const [index, raw] of invalidStores.entries()) await check(`Corrupt store ${index} rejects every operation without rewriting`, async () => {
    const f = fixture(raw);
    await assert.rejects(f.api.fetchLocalEvents()); await assert.rejects(f.api.fetchLocalEvent('local-event-one'));
    await assert.rejects(f.api.prependLocalEvent(row({ id: 'new' }))); await assert.rejects(f.api.removeLocalEvent('local-event-one', 'owner'));
    assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
  });
  for (const initial of [null, '[]']) await check(`Absent/empty store ${initial} accepts creation`, async () => {
    const f = fixture(initial); assert.deepEqual(copy(await f.api.fetchLocalEvents()), []);
    assert.equal(await f.api.fetchLocalEvent('missing'), undefined);
    await f.api.prependLocalEvent(row()); assert.deepEqual(f.rows(), [row()]);
    assert.deepEqual(copy(await f.api.fetchLocalEvent('local-event-one')), row());
  });
  for (const key of ['event', 'owner']) for (const value of [undefined, null, '', ' ', ' padded ', 1, [], {}]) await check(`Invalid ${key} ${JSON.stringify(value)} before I/O`, async () => {
    const f = fixture(); await assert.rejects(f.api.removeLocalEvent(key === 'event' ? value : 'one', key === 'owner' ? value : 'owner'));
    if (key === 'event') await assert.rejects(f.api.fetchLocalEvent(value));
    assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const value of [undefined, ...invalidRows, row({ organizerId: undefined }), row({ attendees: NaN }), row({ maxAttendees: Infinity })]) await check(`Invalid creation ${results.length} before I/O`, async () => {
    const f = fixture(); await assert.rejects(f.api.prependLocalEvent(value)); assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const status of [undefined, 'published', 'pending', 'hidden', 'reported']) await check(`Valid status ${status} and optional metadata survive`, async () => {
    const event = row({ status, startsAt: '2026-09-25T18:00:00.000Z', saved: false, isSynthetic: false, syntheticDisclosure: '', extra: { keep: ['value'] } });
    const f = fixture(JSON.stringify([event])); await f.api.prependLocalEvent(row({ id: 'new', title: 'Other event' })); assert.deepEqual(f.rows()[1], copy(event));
  });
  await check('Legacy ownerless rows remain readable, cannot be removed and survive unrelated writes', async () => {
    const legacy = row({ organizerId: undefined }); const f = fixture(JSON.stringify([legacy]));
    assert.equal((await f.api.fetchLocalEvents()).length, 1); await assert.rejects(f.api.removeLocalEvent(legacy.id, 'owner'));
    await f.api.prependLocalEvent(row({ id: 'new' })); assert.deepEqual(f.rows()[1], copy(legacy));
  });
  await check('Missing/foreign/alias ownership never reports removal or writes', async () => {
    const f = fixture(JSON.stringify([row({ organizerId: 'u1' })]));
    for (const [id, owner] of [['missing', 'u1'], ['local-event-one', 'foreign'], ['local-event-one', 'me'], ['local-event-one', 'self'], ['local-event-one', '0'], ['local-event-one', '1']]) {
      await assert.rejects(f.api.removeLocalEvent(id, owner));
    }
    assert.equal(f.writes.length, 0); await f.api.removeLocalEvent('local-event-one', 'u1'); assert.deepEqual(f.rows(), []);
  });
  await check('Deletion preserves foreign rows, metadata, order and other IDs', async () => {
    const before = [row({ id: 'foreign', organizerId: 'other', extra: { nested: 1 } }), row(), row({ id: 'another', extra: ['keep'] })];
    const f = fixture(JSON.stringify(before)); await f.api.removeLocalEvent('local-event-one', 'owner');
    assert.deepEqual(f.rows(), [before[0], before[2]]); await assert.rejects(f.api.removeLocalEvent('local-event-one', 'owner')); assert.equal(f.writes.length, 1);
  });
  await check('Creation does not clean QA rows or replace similar events', async () => {
    const before = [row({ id: 'similar', extra: { retained: true } }), row({ id: 'qa-fixture' }), row({ id: 'foreign', organizerId: 'other' })];
    const f = fixture(JSON.stringify(before)); await f.api.prependLocalEvent(row()); assert.deepEqual(f.rows(), [row(), ...before]);
    const visible = await f.api.fetchLocalEvents(); assert.equal(visible.length, 2); assert.equal(visible.some(item => item.id === 'qa-fixture'), false);
    assert.deepEqual(f.rows(), [row(), ...before]);
  });
  await check('Dedupe uses structural fields, not ambiguous delimiters', async () => {
    const f = fixture(JSON.stringify([row({ title: 'a|b', city: 'c' }), row({ id: 'two', title: 'a', city: 'b|c' })]));
    assert.equal((await f.api.fetchLocalEvents()).length, 2);
  });
  await check('Same-ID retry is a no-op; conflicting content and owner cannot overwrite', async () => {
    const f = fixture(); await f.api.prependLocalEvent(row()); await f.api.prependLocalEvent(row());
    for (const patch of [{ title: 'changed' }, { organizerId: 'foreign' }]) await assert.rejects(f.api.prependLocalEvent(row(patch)));
    assert.deepEqual(f.rows(), [row()]); assert.equal(f.writes.length, 1);
  });
  await check('No exported whole-store writer can reintroduce stale snapshot replacement', async () => {
    const f = fixture(); assert.equal(f.api.saveLocalEvents, undefined); assert.equal(f.api.fetchLocalEventsForWrite, undefined);
  });
  for (const action of ['create', 'remove']) for (const phase of ['read', 'beforeWrite', 'afterWrite']) await check(`${action}/${phase} failure and reconciliation`, async () => {
    const initial = action === 'create' ? [] : [row()]; const f = fixture(JSON.stringify(initial), { [phase]: n => { if (n === 1) throw Error('isolated failure'); } });
    const perform = () => action === 'create' ? f.api.prependLocalEvent(row()) : f.api.removeLocalEvent('local-event-one', 'owner');
    if (phase === 'afterWrite') { await perform(); assert.equal(f.writes.length, 1); }
    else { await assert.rejects(perform()); assert.deepEqual(f.rows(), initial); await perform(); }
    assert.deepEqual(f.rows(), action === 'create' ? [row()] : []);
  });
  await check('Uncertain write with failed reconciliation rejects, queue remains usable', async () => {
    let lostAck = false;
    const f = fixture('[]', { afterWrite: n => { if (n === 1) { lostAck = true; throw Error('lost response'); } },
      read: () => { if (lostAck) { lostAck = false; throw Error('read unavailable'); } } });
    await assert.rejects(f.api.prependLocalEvent(row())); assert.equal(f.writes.length, 1);
    assert.deepEqual(f.rows(), [row()]); await f.api.prependLocalEvent(row()); assert.equal(f.writes.length, 1);
  });
  await check('Reconciliation does not accept another payload or rewrite corrupted bytes', async () => {
    let f; f = fixture('[]', { afterWrite: () => { f.replace('{broken'); throw Error('uncertain'); } });
    await assert.rejects(f.api.prependLocalEvent(row())); assert.equal(f.raw(), '{broken'); assert.equal(f.writes.length, 1);
  });
  await check('One queue serializes creates, reads and removal across owners', async () => {
    const gate = deferred(), started = deferred(); const f = fixture(null, { read: async n => { if (n === 1) { started.resolve(); await gate.promise; } } });
    const a = f.api.prependLocalEvent(row()); await started.promise;
    const b = f.api.prependLocalEvent(row({ id: 'two', organizerId: 'other' })); const read = f.api.fetchLocalEvents();
    const remove = f.api.removeLocalEvent('local-event-one', 'owner'); const detail = f.api.fetchLocalEvent('two');
    await tick(); assert.equal(f.reads(), 1); gate.resolve(); await a; await b; assert.equal((await read).length, 2);
    await remove; assert.equal((await detail).organizerId, 'other'); assert.deepEqual(f.rows(), [row({ id: 'two', organizerId: 'other' })]);
  });
  await check('Queued creation captures immutable input and nested metadata', async () => {
    const gate = deferred(), started = deferred(); const f = fixture(null, { read: async n => { if (n === 1) { started.resolve(); await gate.promise; } } });
    const first = f.api.fetchLocalEvents(); await started.promise;
    const input = row({ extra: { keep: true } }); const create = f.api.prependLocalEvent(input);
    input.title = 'changed'; input.organizerId = 'other'; input.extra.keep = false;
    gate.resolve(); await first; await create; assert.deepEqual(f.rows(), [row({ extra: { keep: true } })]);
  });
  await check('Failed queued operation does not block later valid operations', async () => {
    const f = fixture('[]'); const rejected = assert.rejects(f.api.removeLocalEvent('missing', 'owner'));
    const accepted = f.api.prependLocalEvent(row()); await rejected; await accepted; assert.equal(f.rows().length, 1);
  });
  for (const query of ['localDraftEventsQuery', 'localEventDetailQuery', 'localEventVisibilityStateQuery']) await check(`Detail blocks cached/fallback/live actions after ${query} failure`, async () => {
    const state = { usingLiveEvents: false, localDraftEventsQuery: {}, localEventDetailQuery: {}, localEventVisibilityStateQuery: {},
      fallbackEvent: row(), liveEvent: row(), publicLocalEvent: row(), eventId: row().id, hasLiveEventBackend: true,
      isLocalEventId: () => false, localEventReadLoading: false, useMemo: fn => fn() };
    state[query] = { isError: true }; state.localEventReadError = expression('event-detail', 'localEventReadError', state);
    assert.equal(state.localEventReadError, true); assert.equal(expression('event-detail', 'sourceEvent', state), undefined);
    assert.equal(expression('event-detail', 'localEvent', state), undefined); assert.equal(expression('event-detail', 'shouldFetchLiveEventDetail', state), false);
    state.usingLiveEvents = true; assert.equal(expression('event-detail', 'sourceEvent', state), state.liveEvent);
  });
  for (const loading of [true, false]) await check(`Detail local read loading=${loading} gates fallback`, async () => {
    const state = { usingLiveEvents: false, localEventReadError: false, localEventReadLoading: loading, liveEvent: undefined, publicLocalEvent: row() };
    assert.equal(expression('event-detail', 'sourceEvent', state), loading ? undefined : state.publicLocalEvent);
  });
  for (const query of ['localDraftEventsQuery', 'localEventVisibilityStateQuery']) await check(`List hides stale events and distinguishes ${query} failure from empty`, async () => {
    const state = { usingLiveEvents: false, localDraftEventsQuery: { data: [row()] }, localEventVisibilityStateQuery: {}, liveEventsQuery: {},
      isLocalEventVisibilityStateLoading: false, useMemo: fn => fn(), getPublicEvents: data => data,
      isEventsLoading: false, hasActiveEventFilter: false };
    state[query].isError = true; state.localEventReadError = expression('events', 'localEventReadError', state);
    assert.equal(state.localEventReadError, true); assert.deepEqual(copy(expression('events', 'sourceEvents', state)), []);
    assert.equal(expression('events', 'emptyEventsTitle', state), 'Could not load events');
  });
  for (const isSuccess of [false, true]) await check(`My events removal requires successful local read=${isSuccess}`, async () => {
    let enabled; expression('my-events', 'eventRemoval', { liveCurrentUserId: 'owner', isLiveMode: false, isCurrentUserLoading: false,
      isCurrentUserError: false, localEventsQuery: { isSuccess }, authUserId: 'owner', dataSourceMode: 'local',
      useEventRemoval: (user, live, allow) => { enabled = allow; } });
    assert.equal(enabled, isSuccess);
  });
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
