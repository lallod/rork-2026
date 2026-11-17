const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const visibility = loadSource(root + 'lib/events/publicEventVisibility.ts');
const event = { id: 'event-one', title: 'Stored event', cover: 'stored.jpg', status: 'published' };
function expression(file, name, globals = {}) {
  const { node, source } = variableInitializer(root + 'app/' + file + '.tsx', name);
  return evaluate('module.exports = ' + node.getText(source), 'fixture.ts', { globals: {
    useMemo: fn => fn(), useCallback: fn => fn, reducedMotion: false, ...visibility, ...globals,
  } });
}
function fixture(initial = null, hooks = {}) {
  let raw = initial, reads = 0; const writes = [];
  const api = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore(root + 'lib/events/localEventVisibilityState.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { assert.equal(key, 'kurdlove_local_event_visibility_state'); reads += 1; await hooks.read?.(reads); return raw; },
      async setItem(key, value) { assert.equal(key, 'kurdlove_local_event_visibility_state'); writes.push(value); await hooks.beforeWrite?.(); raw = value; await hooks.afterWrite?.(); },
    } },
  } });
  return { api, writes, raw: () => raw, reads: () => reads, replace: value => { raw = value; } };
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  for (const raw of ['', '{bad', 'null', '[]', '1', 'true', '"text"', '{"": {"status":"hidden"}}', '{" padded ":{"status":"hidden"}}',
    ...[null, [], {}, { status: null }, { status: '' }, { status: 'unknown' }].map(value => JSON.stringify({ one: value }))]) {
    await check(`Invalid visibility store preserves bytes: ${raw}`, async () => {
      const f = fixture(raw); await assert.rejects(f.api.fetchLocalEventVisibilityState());
      await assert.rejects(f.api.updateLocalEventVisibilityState('one', 'published'));
      assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
    });
  }
  for (const status of ['published', 'pending', 'hidden', 'reported']) await check(`Status ${status} round trip preserves foreign metadata`, async () => {
    const before = { one: { status: 'published', extra: { keep: true } }, foreign: { status: 'reported', more: [1] } };
    const f = fixture(JSON.stringify(before)); await f.api.updateLocalEventVisibilityState('one', status);
    assert.deepEqual(copy(await f.api.fetchLocalEventVisibilityState()), { ...before, one: { ...before.one, status } });
    assert.equal(f.writes.length, status === 'published' ? 0 : 1);
  });
  for (const id of [undefined, null, '', ' ', ' padded ', 1, {}, []]) await check(`Invalid ID ${JSON.stringify(id)} before I/O`, async () => {
    const f = fixture(); await assert.rejects(f.api.updateLocalEventVisibilityState(id, 'hidden')); assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const status of [undefined, null, '', 'unknown', 1]) await check(`Invalid status ${JSON.stringify(status)} before I/O`, async () => {
    const f = fixture(); await assert.rejects(f.api.updateLocalEventVisibilityState('one', status)); assert.equal(f.reads(), 0);
  });
  await check('Only absent storage defaults to empty', async () => { const f = fixture(); assert.deepEqual(copy(await f.api.fetchLocalEventVisibilityState()), {}); assert.equal(f.writes.length, 0); });
  await check('Concurrent updates and reads are ordered without lost entries', async () => {
    const gate = deferred(); const f = fixture(null, { beforeWrite: () => gate.promise });
    const first = f.api.updateLocalEventVisibilityState('one', 'hidden'); await tick();
    const readsBeforeQueuedCalls = f.reads();
    const second = f.api.updateLocalEventVisibilityState('two', 'pending'); const read = f.api.fetchLocalEventVisibilityState();
    await tick(); assert.equal(f.reads(), readsBeforeQueuedCalls); assert.equal(f.writes.length, 1); gate.resolve(); await first; await second;
    assert.deepEqual(copy(await read), { one: { status: 'hidden' }, two: { status: 'pending' } });
  });
  await check('Failed read does not poison the queue', async () => {
    const f = fixture(null, { read: count => { if (count === 1) throw Error('disk unavailable'); } });
    await assert.rejects(f.api.fetchLocalEventVisibilityState()); await f.api.updateLocalEventVisibilityState('one', 'hidden'); assert.equal(f.writes.length, 1);
  });
  await check('Rejected write before commit preserves prior bytes', async () => {
    const f = fixture('{}', { beforeWrite: () => { throw Error('full'); } });
    await assert.rejects(f.api.updateLocalEventVisibilityState('one', 'hidden')); assert.equal(f.raw(), '{}'); assert.equal(f.writes.length, 1);
  });
  await check('Lost acknowledgement reconciles exact complete stored value without rewriting', async () => {
    const f = fixture(null, { afterWrite: () => { throw Error('ack lost'); } });
    assert.equal((await f.api.updateLocalEventVisibilityState('one', 'hidden')).one.status, 'hidden'); assert.equal(f.writes.length, 1);
  });
  await check('Different data after rejected acknowledgement is not accepted or overwritten', async () => {
    const f = fixture(null, { afterWrite: () => { f.replace('{"foreign":{"status":"pending"}}'); throw Error('ack lost'); } });
    await assert.rejects(f.api.updateLocalEventVisibilityState('one', 'hidden')); assert.equal(f.raw(), '{"foreign":{"status":"pending"}}'); assert.equal(f.writes.length, 1);
  });
  await check('Prototype-like IDs remain ordinary owned keys', async () => {
    const f = fixture(); await f.api.updateLocalEventVisibilityState('__proto__', 'hidden'); await f.api.updateLocalEventVisibilityState('constructor', 'pending');
    const value = await f.api.fetchLocalEventVisibilityState(); assert.equal(Object.hasOwn(value, '__proto__'), true); assert.equal(value.__proto__.status, 'hidden');
    assert.equal(visibility.getPublicEvents([{ ...event, id: '__proto__' }], value).length, 0);
    assert.equal(visibility.getPublicEvents([event], Object.create({ 'event-one': { status: 'hidden' } })).length, 1);
  });
  for (const status of [undefined, 'published', 'pending', 'hidden', 'reported', null, '']) await check(`Public status is strict: ${status}`, () => {
    assert.equal(visibility.isPublicEventStatus(status), status === undefined || status === 'published');
  });
  const notificationApi = loadSource(root + 'lib/notifications/visibility.ts', { imports: {
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/events/publicEventVisibility': visibility,
    '@/lib/safety/profileVisibility': { canShowProfileId: () => true, isOwnProfileId: () => false, isProfileHiddenOrBlocked: () => false },
  } });
  const chat = '(tabs)/messages/chat';
  for (const file of ['(tabs)/profile/index', 'search', '(tabs)/notifications/index', 'report', chat]) await check(`${file} requires both successful local reads and leaves live mode unchanged`, () => {
    for (const live of [false, true]) for (const eventsReady of [false, true]) for (const visibilityReady of [false, true]) {
      const query = { isSuccess: eventsReady };
      const globals = { isLiveMode: live, usingLiveData: live, dataSourceMode: live ? 'live' : 'local', targetType: 'event',
        localEventsQuery: query, localDraftEventsQuery: query, sharedEventsQuery: query, localEventVisibilityStateQuery: { isSuccess: visibilityReady } };
      assert.equal(expression(file, 'localEventReadBlocked', globals), !live && (!eventsReady || !visibilityReady));
    }
  });
  for (const state of ['ready', 'missing', 'hidden', 'pending', 'event-error', 'visibility-error', 'loading']) {
    const rows = state === 'missing' ? [] : [{ ...event, status: ['hidden', 'pending'].includes(state) ? state : 'published' }];
    const eventQuery = { data: rows, isSuccess: !['event-error', 'loading'].includes(state), isError: state === 'event-error' };
    const visibilityQuery = { data: {}, isSuccess: !['visibility-error', 'loading'].includes(state), isError: state === 'visibility-error' };
    const blocked = !eventQuery.isSuccess || !visibilityQuery.isSuccess;
    const visible = state === 'ready';
    await check(`Saved list fails closed while preserving non-event items: ${state}`, () => {
      const canShow = expression('(tabs)/profile/index', 'canShowSavedItem', { dataSourceMode: 'local', localEventReadBlocked: blocked,
        localEventsQuery: eventQuery, localEventVisibilityStateQuery: visibilityQuery, canShowProfileId: () => true, savedEntityIdMatches: (a, b) => a === b });
      assert.equal(canShow({ entityType: 'event', entityId: event.id }), visible); assert.equal(canShow({ entityType: 'post', entityId: 'post' }), true);
    });
    await check(`Search excludes unavailable events: ${state}`, () => {
      const events = expression('search', 'eventsSource', { usingLiveData: false, localEventReadBlocked: blocked, localDraftEventsQuery: eventQuery, localEventVisibilityStateQuery: visibilityQuery });
      assert.equal(events.length, visible ? 1 : 0);
    });
    await check(`Notifications require a verified local event: ${state}`, () => {
      const input = { notification: { type: 'event', entityId: event.id }, profiles: [], isLiveMode: false, events: rows, isLocalEventVisibilityStateLoading: blocked };
      assert.equal(notificationApi.isNotificationVisible(input), visible);
      assert.equal(notificationApi.isNotificationVisible({ ...input, notification: { type: 'social' } }), true);
      assert.equal(notificationApi.isNotificationVisible({ ...input, isLiveMode: true }), true);
    });
    await check(`Chat never displays unavailable cached event metadata: ${state}`, () => {
      const source = expression(chat, 'sharedEventSource', { dataSourceMode: 'local', localEventReadBlocked: blocked, sharedEventsQuery: eventQuery, localEventVisibilityStateQuery: visibilityQuery });
      assert.equal(source.length, visible ? 1 : 0);
      const sharedEvent = source[0];
      for (const [name, expected] of [['resolvedSharedEventName', visible ? event.title : undefined], ['resolvedSharedEventImage', visible ? event.cover : undefined]]) {
        assert.equal(expression(chat, name, { canShowSharedEvent: !!sharedEvent, dataSourceMode: 'local', sharedEvent, sharedEventName: 'URL title', sharedEventImage: 'URL image' }), expected);
      }
    });
  }
  await check('Notification without event ID cannot navigate to unverified content', () => {
    assert.equal(notificationApi.isNotificationVisible({ notification: { type: 'event' }, profiles: [], isLiveMode: false, events: [event] }), false);
  });
  await check('Saved and notification navigation reject unavailable entries', () => {
    expression('(tabs)/profile/index', 'openSavedItem', { canShowSavedItem: () => false })({ entityType: 'event' });
    expression('(tabs)/notifications/index', 'handleNotificationPress', { visibleNotifications: [], isMarkingAllRead: false,
      markReadMutation: {}, notificationAccount: {}, pendingReadNotificationIds: [],
      notifications: [], currentUser: {}, liveCurrentUserId: '', isLiveMode: false, markAsRead: () => { throw Error('unexpected write'); }, router: {} })({ id: 'missing' });
  });
  await check('Report cannot fall back to live cached event in local mode', () => {
    assert.equal(expression('report', 'targetExists', { isLiveMode: false, targetType: 'event', localTargetExists: false, liveTargetExists: true }), false);
  });
  await check('Report read failure preserves draft and avoids any mutation', async () => {
    const errors = []; await expression('report', 'handleSubmit', { account: { isCurrent: () => true }, submitPending: { current: false }, pickerPending: { current: false },
      reportAttempted: { current: false }, submitted: false, localEventReadBlocked: true, setSubmitError: value => errors.push(value) })();
    assert.deepEqual(errors, ['Could not load events']);
  });
  const sendDeps = { sendPending: { current: false }, retryingOutboxRef: { current: false }, safetyAccount: { isCurrent: () => true }, isAttachmentCurrent: () => true, clearSentComposerContext: undefined, hasResolvedRecipient: true, inputText: 'Keep draft', isBlocked: false, isLiveMode: false,
    captureContextSend() { throw Error('Blocked context was captured'); }, captureDraftSend() { throw Error('Blocked draft was captured'); }, canResetDraftContext() { throw Error('Blocked draft was reset'); }, hasOneTimeComposerContext: true, hasConsumedComposerContext: false,
    isComposerReady: true, isSendingMessage: false, isSyntheticConversation: false, liveCurrentUserId: 'owner', liveRecipientId: 'recipient', localFallbackMessages: [],
    localThreadRecipientId: 'recipient', queryClient: undefined, scrollToLatestMessage: undefined, sendScale: undefined };
  for (const stale of [false, true]) for (const name of ['handleSend', 'appendDraftAttachment']) await check(`${name} blocks ${stale ? 'stale picker context' : 'unavailable event'} without touching draft`, async () => {
    const context = { sharedEventId: event.id }, notices = [];
    const action = expression(chat, name, { ...sendDeps, isMessageCurrent: () => true, resumeInterruptedMessages() {}, outboundSharedContext: context,
      eventSendScopeRef: { current: { blocked: !stale, context: stale ? {} : context } }, showChatNotice: value => notices.push(value) });
    await action('image', 'draft', 'file.jpg'); assert.equal(notices.length, 1);
  });
  for (const dismissed of [false, true]) await check(`Shared event dismissal only releases send block when explicit: ${dismissed}`, () => {
    assert.equal(expression(chat, 'localEventShareBlocked', { dataSourceMode: 'local', hasConsumedComposerContext: false, eventContextDismissed: dismissed,
      sharedEventId: event.id, sharedEventName: undefined, sharedEventImage: undefined, localEventReadBlocked: true, sharedEvent: undefined }), !dismissed);
  });
  for (const file of ['(tabs)/profile/index', 'search', '(tabs)/notifications/index', 'report', chat]) await check(`${file} retries both event readers`, () => {
    const source = fs.readFileSync(root + 'app/' + file + '.tsx', 'utf8'); assert.match(source, /<LocalEventFeedback/);
    assert.match(source, /void localEventVisibilityStateQuery\.refetch\(\)/);
    assert.match(source, /void (localEventsQuery|localDraftEventsQuery|sharedEventsQuery)\.refetch\(\)/);
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', total: results.length, passed: results.length - failures.length, failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
