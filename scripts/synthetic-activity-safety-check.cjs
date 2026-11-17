const assert = require('node:assert/strict');
const { transport } = require('./synthetic-profile-safety-check.cjs');
const { fixture, OWNER, OTHER, id } = require('./lib/community-client-fixture.cjs');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const ACTIVITY = `ai:${id(90)}`;
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};
const ack = (interactionType = 'save', enabled = true, reaction = null) => ({ activityId: ACTIVITY, interactionType, enabled, count: 1, reaction });
const row = () => ({ activity_id: id(90), liked: false, reaction: null, like_count: 0, reaction_counts: {}, saved: false, hidden: false, viewed: false, rsvp: false, rsvp_count: 0 });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function activityFixture() {
  const f = fixture({ post_hides: [] });
  const activity = { id: ACTIVITY, isSynthetic: true, activityType: 'event', occurredAt: '2030-01-01', actor: { id: OTHER, name: 'Fixture', avatar: '' }, attendees: 2, likes: 2 };
  f.state.rpc.set('beta_synthetic_public_activities', () => ({ data: [activity], error: null }));
  let isRsvp = false;
  f.state.rpc.set('beta_synthetic_activity_engagement', () => ({ data: [{ ...row(), rsvp: isRsvp, rsvp_count: isRsvp ? 1 : 0 }], error: null }));
  f.state.rpc.set('beta_synthetic_user_activity_ids', () => ({ data: [{ activity_id: ACTIVITY }], error: null }));
  f.state.rpc.set('set_beta_synthetic_activity_interaction', args => {
    if (args.interaction_type_value === 'rsvp') isRsvp = args.enabled_value;
    return { data: ack(args.interaction_type_value, args.enabled_value, args.interaction_type_value === 'like' && args.enabled_value ? args.reaction_value ?? 'like' : null), error: null };
  });
  return f;
}

function storyLikeUI(options = {}) {
  let current = true;
  const effects = [], writes = [];
  const globals = {
    useCallback: callback => callback, storyInteractionAccount: { isCurrent: () => current }, likePending: { current: null },
    storyLikeId: ACTIVITY, liveCurrentUserId: OWNER, liked: false, isLiveMode: !options.local, isProfilePhotoStory: false,
    storyLikeQuery: { data: false, isError: false }, storyLikeReadBlocked: false,
    queryKeys: { stories: { liveLike: (owner, story) => ['live-like', owner, story], localLike: (owner, story) => ['local-like', owner, story] } },
    queryClient: { cancelQueries: async () => {}, setQueryData: (...args) => effects.push(['cache', ...args]) },
    setIsLiking: value => effects.push(['pending', value]), setLiked: value => effects.push(['liked', value]),
    showSentReply: value => effects.push(['notice', value]),
    setLiveStoryLike: async (...args) => { writes.push(args); await options.write?.(); return Object.hasOwn(options, 'confirmed') ? options.confirmed : args[1]; },
    saveLocalStoryLike: async (...args) => { writes.push(args); await options.write?.(); return { userId: args[0], storyId: args[1], liked: args[2] }; },
    Haptics: { ImpactFeedbackStyle: { Light: 'light' }, impactAsync: () => Promise.resolve() },
    Animated: { timing: () => ({}), spring: () => ({}), sequence: () => ({ start: () => effects.push(['animation']) }) },
    heartScale: {}, USE_NATIVE_DRIVER: false, reducedMotion: false, ...options.globals,
  };
  const { node, source } = variableInitializer('rork-2026-main/expo/app/story-viewer.tsx', 'handleLike');
  return { globals, effects, writes, stale: () => { current = false; }, run: evaluate(`module.exports = ${node.getText(source)}`, 'story-like-ui.ts', { globals }) };
}

function storyViewUI(options = {}) {
  const gate = deferred(), effects = [], writes = [];
  let current = true;
  const { source } = variableInitializer('rork-2026-main/expo/app/story-viewer.tsx', 'handleLike');
  let effect;
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes('void markLiveStoryViewed')) effect = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(source); assert.ok(effect, 'Expected actual viewed effect');
  const run = evaluate(`module.exports = ${effect.getText(source)}`, 'story-view-effect.ts', { globals: {
    isLiveMode: true, isProfilePhotoStory: false, hasMissingStory: false, isCurrentUserStory: false,
    currentStory: { id: ACTIVITY }, liveCurrentUserId: OWNER,
    storyInteractionAccount: { isCurrent: () => current },
    queryKeys: { stories: { live: ['stories'], detail: id => ['story', id] } },
    queryClient: { setQueryData: (...args) => effects.push(args) },
    markLiveStoryViewed: async (...args) => { writes.push(args); await gate.promise; if (options.fail) throw new Error('offline'); },
  } });
  return { run, gate, effects, writes, stale: () => { current = false; } };
}

async function main() {
  for (const action of ['like', 'save', 'hide', 'view', 'rsvp']) for (const enabled of [true, false]) {
    await test(`${action}/${enabled}: exact acknowledgement uses initiating account token`, async () => {
      const response = ack(action, enabled, action === 'like' && enabled ? 'like' : null);
      const f = transport({ response });
      const result = await f.api.setSyntheticActivityInteraction(ACTIVITY, action, enabled, 'owner-a');
      assert.equal(result.enabled, enabled); assert.equal(result.count, 1);
      assert.equal(f.calls[0].identity, 'owner-a'); assert.equal(f.listeners.size, 0);
    });
  }
  for (const reaction of ['like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful', 'laugh', 'angry', ' LOVE ']) await test(`Like reaction follows SQL normalization: ${reaction}`, async () => {
    const f = transport({ response: ack('like', true, reaction.trim().toLowerCase()) });
    assert.equal((await f.api.setSyntheticActivityInteraction(ACTIVITY, 'like', true, 'owner-a', reaction)).reaction, reaction.trim().toLowerCase());
  });
  for (const reaction of ['like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful', 'laugh', 'angry']) await test(`Engagement reads current and legacy reactions: ${reaction}`, async () => {
    const f = transport({ response: [{ ...row(), liked: true, reaction, like_count: 2, reaction_counts: { [reaction]: '2' } }] });
    const result = (await f.api.fetchSyntheticActivityEngagement([ACTIVITY], 'owner-a')).get(ACTIVITY);
    assert.equal(result.reaction, reaction); assert.equal(result.reactionCounts[reaction], 2);
  });
  for (const reaction of ['', 'invalid', 4, {}, []]) for (const enabled of [true, false]) await test(`Invalid like value rejected before dispatch: ${JSON.stringify(reaction)}/${enabled}`, async () => {
    const f = transport({ response: ack('like', enabled, reaction) });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'like', enabled, 'owner-a', reaction));
    assert.equal(f.calls.length, 0);
  });
  for (const response of [
    { ...row(), reaction: 'invalid' }, { ...row(), reaction_counts: { invalid: 1 } },
    { ...row(), reaction: ' FIRE ' }, { ...row(), reaction_counts: { fire: -1 } },
  ]) await test(`Invalid reaction read remains rejected: ${JSON.stringify(response)}`, async () => {
    const f = transport({ response: [response] });
    await assert.rejects(() => f.api.fetchSyntheticActivityEngagement([ACTIVITY], 'owner-a'));
  });
  for (const owner of ['', undefined, 'owner-b']) await test(`Missing or mismatched initiating owner cannot dispatch: ${owner}`, async () => {
    const f = transport({ response: ack() });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'save', true, owner));
    assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const next of [null, 'owner-b']) for (const phase of ['session', 'rpc']) await test(`Account change at ${phase} (${next}) rejects old operation`, async () => {
    const f = transport({ response: ack(), [phase]: change => change(next) });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'save', true, 'owner-a'));
    assert.equal(f.calls.length, phase === 'session' ? 0 : 1);
    if (f.calls.length) assert.equal(f.calls[0].identity, 'owner-a');
    assert.equal(f.listeners.size, 0);
  });
  await test('Sign-out and back cannot revive an old acknowledgement', async () => {
    const f = transport({ response: ack(), rpc: change => { change(null); change('owner-a'); } });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'save', true, 'owner-a'));
    assert.equal(f.listeners.size, 0);
  });
  const good = ack();
  for (const response of [null, {}, [], { ...good, activityId: `ai:${id(91)}` }, { ...good, activityId: id(90) }, { ...good, interactionType: 'hide' }, { ...good, enabled: 'true' }, { ...good, enabled: false }, { ...good, count: -1 }, { ...good, count: 1.2 }, { ...good, count: '1' }, { ...good, count: null }, { ...good, count: Infinity }, { ...good, count: Number.MAX_SAFE_INTEGER + 1 }, { ...good, reaction: 'like' }, { ...good, reaction: undefined }]) {
    await test(`Malformed acknowledgement is rejected: ${JSON.stringify(response)}`, async () => {
      const f = transport({ response });
      await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'save', true, 'owner-a'));
      assert.equal(f.listeners.size, 0);
    });
  }
  for (const reaction of [null, 'love', 1]) await test(`Mismatched like reaction is rejected: ${reaction}`, async () => {
    const f = transport({ response: ack('like', true, reaction) });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'like', true, 'owner-a', 'like'));
  });
  await test('Transport failure never retries a mutation automatically', async () => {
    const f = transport({ error: true });
    await assert.rejects(() => f.api.setSyntheticActivityInteraction(ACTIVITY, 'save', true, 'owner-a'));
    assert.equal(f.calls.length, 1); assert.equal(f.listeners.size, 0);
  });
  for (const changed of [false, true]) for (const read of ['engagement', 'ids']) await test(`${read}: account-scoped read ${changed ? 'rejects late change' : 'pins token'}`, async () => {
    const f = transport({ response: read === 'engagement' ? [row()] : [{ activity_id: ACTIVITY }], rpc: change => { if (changed) change('owner-b'); } });
    const run = () => read === 'engagement' ? f.api.fetchSyntheticActivityEngagement([ACTIVITY], 'owner-a') : f.api.fetchSyntheticUserActivityIds('hide', 'owner-a', 'post');
    if (changed) await assert.rejects(run); else { const result = await run(); assert.equal(read === 'engagement' ? result.size : result.length, 1); }
    assert.equal(f.calls[0].identity, 'owner-a'); assert.equal(f.listeners.size, 0);
  });
  for (const response of [null, {}, [null], [{ activity_id: 5 }], [{ activity_id: id(90) }]]) await test(`Private activity IDs reject malformed response: ${JSON.stringify(response)}`, async () => {
    const f = transport({ response });
    await assert.rejects(() => f.api.fetchSyntheticUserActivityIds('hide', 'owner-a', 'post'));
  });
  for (const response of [null, {}, [null], [{ ...row(), saved: 'false' }], [{ ...row(), saved: undefined }], [{ ...row(), activity_id: id(91) }], [row(), row()], [{ ...row(), like_count: -1 }], [{ ...row(), rsvp_count: 'invalid' }], [{ ...row(), reaction_counts: [] }]]) await test(`Engagement rejects malformed state: ${JSON.stringify(response)}`, async () => {
    const f = transport({ response });
    await assert.rejects(() => f.api.fetchSyntheticActivityEngagement([ACTIVITY], 'owner-a'));
  });
  await test('Valid SQL bigint strings remain supported for engagement counts', async () => {
    const f = transport({ response: [{ ...row(), like_count: '12', rsvp_count: '0' }] });
    assert.equal((await f.api.fetchSyntheticActivityEngagement([ACTIVITY], 'owner-a')).get(ACTIVITY).likeCount, 12);
  });
  const callers = [
    ['post like', 'social', api => api.likeLivePost(ACTIVITY, OWNER)],
    ['comment like', 'social', api => api.likeLivePostComment(ACTIVITY, ACTIVITY, OWNER)],
    ['save', 'social', api => api.toggleLiveSavedItem('event', ACTIVITY, OWNER)],
    ['hide', 'social', api => api.hideLiveFeedPost(ACTIVITY, OWNER)],
    ['unhide', 'social', api => api.unhideLiveFeedPost(ACTIVITY, OWNER)],
    ['view', 'social', api => api.markLiveStoryViewed(ACTIVITY, OWNER)],
    ['story like', 'social', api => api.setLiveStoryLike(ACTIVITY, true, OWNER)],
    ['rsvp', 'events', api => api.rsvpLiveEvent(ACTIVITY, true, OWNER)],
  ];
  for (const [label, module, run] of callers) for (const changed of [false, true]) await test(`${label}: caller ${changed ? 'rejects stale owner' : 'forwards owner'}`, async () => {
    const f = activityFixture(); if (changed) f.state.user = OTHER;
    if (changed) await assert.rejects(() => run(f.api(module))); else await run(f.api(module));
    assert.equal(f.state.calls.filter(x => x.rpc === 'set_beta_synthetic_activity_interaction').length, changed ? 0 : 1);
  });
  await test('Unavailable save target does not become a blind insert', async () => {
    const f = activityFixture(); f.state.rpc.set('beta_synthetic_activity_engagement', () => ({ data: [], error: null }));
    await assert.rejects(() => f.api('social').toggleLiveSavedItem('event', ACTIVITY, OWNER));
    assert.equal(f.state.calls.some(x => x.rpc === 'set_beta_synthetic_activity_interaction'), false);
  });
  await test('Hidden-post read cannot load another signed-in account', async () => {
    const f = activityFixture(); f.state.user = OTHER;
    await assert.rejects(() => f.api('social').fetchLiveHiddenPostIds(OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Account change during save read prevents mutation', async () => {
    const f = activityFixture(); f.state.rpc.set('beta_synthetic_activity_engagement', () => { f.state.user = OTHER; return { data: [row()], error: null }; });
    await assert.rejects(() => f.api('social').toggleLiveSavedItem('event', ACTIVITY, OWNER));
    assert.equal(f.state.calls.some(x => x.rpc === 'set_beta_synthetic_activity_interaction'), false);
  });
  await test('RSVP follow-up rejects an account change before returning private event state', async () => {
    const f = activityFixture(); f.state.rpc.set('beta_synthetic_activity_engagement', () => { f.state.user = OTHER; return { data: [row()], error: null }; });
    await assert.rejects(() => f.api('events').rsvpLiveEvent(ACTIVITY, true, OWNER));
    assert.equal(f.state.calls.filter(x => x.rpc === 'set_beta_synthetic_activity_interaction').length, 1);
  });
  await test('Private story-like read rejects a stale owner', async () => {
    const f = activityFixture(); f.state.user = OTHER;
    await assert.rejects(() => f.api('social').fetchLiveStoryLike(ACTIVITY, OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  await test('Story like never dispatches a departed screen callback', async () => {
    const f = storyLikeUI(); f.stale(); await f.run(); assert.deepEqual(f.effects, []); assert.deepEqual(f.writes, []);
  });
  for (const local of [false, true]) await test(`Story ${local ? 'local' : 'live'} double press sends once and confirms only after storage`, async () => {
    const gate = deferred(), f = storyLikeUI({ local, write: () => gate.promise });
    const pending = f.run(); await tick(); await f.run();
    assert.equal(f.writes.length, 1); assert.deepEqual(f.effects, [['pending', true]]);
    assert.equal(f.writes[0][local ? 0 : 2], OWNER);
    gate.resolve(); await pending;
    assert.ok(f.effects.some(x => x[0] === 'liked' && x[1] === true));
    assert.ok(f.effects.some(x => x[0] === 'cache' && x[1][1] === OWNER && x[1][2] === ACTIVITY));
    assert.equal(f.globals.likePending.current, null);
  });
  for (const fails of [false, true]) await test(`Late story ${fails ? 'failure' : 'success'} cannot change another story or account`, async () => {
    const gate = deferred(), f = storyLikeUI({ write: async () => { await gate.promise; if (fails) throw new Error('private detail'); } });
    const pending = f.run(); await tick(); const count = f.effects.length; f.stale(); gate.resolve(); await pending;
    assert.equal(f.effects.length, count);
  });
  await test('Failed story like keeps confirmed state and can be retried', async () => {
    let fail = true; const f = storyLikeUI({ write: () => { if (fail) throw new Error('private'); } });
    await f.run(); assert.equal(f.effects.some(x => x[0] === 'cache' || x[0] === 'liked'), false);
    assert.ok(f.effects.some(x => x[0] === 'notice' && x[1] === 'Could not save story like'));
    assert.equal(JSON.stringify(f.effects).includes('private'), false);
    fail = false; await f.run(); assert.equal(f.writes.length, 2); assert.ok(f.effects.some(x => x[0] === 'liked'));
  });
  for (const confirmed of [false, null, undefined, 'true']) await test(`Story UI rejects inconsistent saved state: ${confirmed}`, async () => {
    const f = storyLikeUI({ confirmed }); await f.run(); assert.equal(f.effects.some(x => x[0] === 'cache' || x[0] === 'liked'), false);
  });
  for (const storyLikeQuery of [{ data: undefined, isError: false }, { data: false, isError: true }]) await test(`Unknown or failed story read is not assumed unliked: ${JSON.stringify(storyLikeQuery)}`, async () => {
    const f = storyLikeUI({ globals: { storyLikeQuery } }); await f.run(); assert.equal(f.writes.length, 0);
  });
  await test('New story pending reference is not cleared by an older completion', async () => {
    const gate = deferred(), f = storyLikeUI({ write: () => gate.promise }); const pending = f.run(); await tick();
    f.stale(); const newer = {}; f.globals.likePending.current = newer; gate.resolve(); await pending;
    assert.equal(f.globals.likePending.current, newer);
  });
  await test('Story screen remounts on account, mode or route changes', () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/story-viewer.tsx', 'storyScreenKey');
    const key = globals => evaluate(`module.exports = ${node.getText(source)}`, 'story-key.ts', { globals: { ...globals, firstParam: value => value } });
    const initial = { authUserId: 'a', dataSourceMode: 'live', params: { storyId: 'one' } };
    for (const changed of [{ ...initial, authUserId: 'b' }, { ...initial, dataSourceMode: 'local' }, { ...initial, params: { storyId: 'two' } }]) assert.notEqual(key(initial), key(changed));
    assert.ok(source.text.includes('key={storyScreenKey}'));
  });
  await test('Supabase story owner is authoritative despite stale profile data', () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/story-viewer.tsx', 'liveCurrentUserId');
    const owner = authUserId => evaluate(`module.exports = ${node.getText(source)}`, 'story-owner.ts', { globals: {
      isLiveMode: true, isSupabaseAuthEnabled: () => true, isCurrentUserLoading: false,
      authUserId, currentUser: { id: 'old-owner' }, toLiveUserId: value => value,
    } });
    assert.equal(owner('new-owner'), 'new-owner'); assert.equal(owner(null), '');
  });
  for (const state of ['current', 'unmounted', 'changed', 'failed']) await test(`Viewed state ${state} is guarded after server acknowledgement`, async () => {
    const f = storyViewUI({ fail: state === 'failed' }); const cleanup = f.run();
    assert.deepEqual(f.writes, [[ACTIVITY, OWNER]]); assert.equal(f.effects.length, 0);
    if (state === 'unmounted') cleanup(); if (state === 'changed') f.stale();
    f.gate.resolve(); await tick(); await tick();
    assert.equal(f.effects.length, state === 'current' ? 2 : 0);
    cleanup();
  });
  console.log(JSON.stringify({ status: results.every(x => x.status === 'PASS') ? 'PASS' : 'FAIL', scope: 'Actual client source with isolated transport. No network, database writes or RLS verification.', checks: results.length, results }, null, 2));
  process.exitCode = results.some(x => x.status === 'FAIL') ? 1 : 0;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { storyLikeUI };
