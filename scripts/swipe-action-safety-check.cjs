const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const file = root + 'app/(tabs)/swipe/index.tsx';
const source = ts.createSourceFile('social.ts', fs.readFileSync(root + 'lib/api/social.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const functions = source.statements.filter(node => ts.isFunctionDeclaration(node) && ['saveLiveDatingAction', 'removeLiveDatingAction'].includes(node.name?.text)).map(node => node.getText(source)).join('\n');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function transport(options = {}) {
  let current = true;
  const calls = [];
  const leave = () => { current = false; };
  const assertCurrent = () => { if (!current) throw Error('Not signed in'); };
  const response = action => options.response ?? { data: { userId: 'owner', profileId: 'peer', action, createdAt: '2026-09-25T00:00:00Z', ...(action === 'undo' ? { removed: true } : {}) } };
  const pinned = { functions: { invoke: async (name, config) => {
    calls.push(['write', name, config]); if (options.leaveAfterWrite) leave();
    return { data: response(config.body.action), error: options.error ? Error('Offline') : null };
  } } };
  const apiClient = {
    captureApiAuthScope: async () => ({ token: options.noToken ? '' : 'owner-token', isCurrent: () => current }),
    requestJson: async (url, config) => {
      assert.equal(config.headers.Authorization, 'Bearer owner-token');
      if (url === '/api/auth/me') { if (options.leaveAfterRead) leave(); return { user: { id: options.foreignOwner ? 'other' : 'owner' } }; }
      calls.push(['write', url, config]); if (options.leaveAfterWrite) leave();
      if (options.error) throw Error('Offline');
      return response(config.method === 'DELETE' ? 'undo' : JSON.parse(config.body).action);
    },
  };
  const account = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/api/client': apiClient,
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => options.supabase },
    '@/lib/api/publicationAccount': { withPublicationAccount: async (owner, run) => {
      if (owner !== 'owner' || options.foreignOwner) throw Error('Not signed in');
      assertCurrent(); const result = await run({ userId: owner, client: pinned, assertCurrent }); assertCurrent(); return result;
    } },
  } });
  const globals = { ...account, ...apiClient, isSameLiveUserId: (a, b) => a === b,
    fetchSyntheticProfileEngagement: async () => { if (options.leaveAfterRead) leave(); return new Map(options.synthetic ? [['peer', { datingAction: 'like' }]] : []); },
    setSyntheticProfileInteraction: async (...args) => { calls.push(['synthetic', ...args]); if (options.leaveAfterWrite) leave(); },
  };
  return { api: evaluate(functions, 'dating-actions.ts', { globals }), calls, leave, isCurrent: () => current };
}
function screen(options = {}) {
  let current = true, animationCallback, release;
  const pending = new Promise(resolve => { release = resolve; });
  const calls = [];
  const globals = { useCallback: fn => fn, swipePending: { current: false }, isSwiping: false,
    swipeAccount: { isCurrent: () => current }, isLiveMode: true, liveCurrentUserId: 'owner',
    currentIndex: 0, filteredProfiles: options.empty ? [] : [{ id: 'peer' }], dailyLimits: { likes: { used: 0, max: 10 }, superlikes: { used: options.superlikesUsed || 0, max: options.superlikesMax || 3 } },
    hasReachedDailyDatingLimit: (used, max) => used >= max, stageWidth: 360, reducedMotion: Boolean(options.reduced), USE_NATIVE_DRIVER: false,
    position: { setValue: value => calls.push(['position', value]) }, toLiveUserId: id => id,
    setIsSwiping: value => calls.push(['pending', value]), setActionNotice: value => calls.push(['notice', value]),
    setSwipeHistory: value => calls.push(['history', value]), setLocalDismissedProfileIds: value => calls.push(['dismissed', value]),
    syncSwipeAction: async (...args) => { calls.push(['save', ...args]); await pending; },
    Animated: Object.fromEntries(['timing', 'spring'].map(name => [name, () => ({ start: callback => { calls.push(['animate', name]); animationCallback = callback; } })])),
  };
  const { node, source } = variableInitializer(file, 'swipeCard');
  const run = evaluate('module.exports = ' + node.getText(source), file, { globals });
  return { run, globals, calls, leave() { current = false; }, finish(finished = true) { animationCallback({ finished }); }, release };
}
function rewind(options = {}) {
  let current = true, release;
  const pending = new Promise(resolve => { release = resolve; });
  const calls = [];
  const globals = { useCallback: fn => fn, swipePending: { current: false }, isSwiping: false,
    swipeAccount: { isCurrent: () => current }, liveCurrentUserId: 'owner',
    swipeHistory: options.empty ? [] : [{ direction: options.direction || 'left', index: 2, profile: { id: 'peer', isSynthetic: options.synthetic } }],
    removeProfileAction: async profile => { calls.push(['remove', profile.id]); await pending; if (options.removeError) throw Error('Offline'); },
    unhidePassedProfile: async profile => { calls.push(['unhide', profile.id]); if (options.unhideError) throw Error('Offline'); if (options.leaveAfterUnhide) current = false; },
    restoreFailedSwipe: (...args) => calls.push(['restore', ...args]),
    setIsSwiping: value => calls.push(['pending', value]), setActionNotice: value => calls.push(['notice', value]),
    queryKeys: { notifications: { live: owner => ['notifications', owner] }, messages: { conversations: owner => ['conversations', owner], matches: owner => ['matches', owner] } },
    queryClient: { invalidateQueries: args => calls.push(['invalidate', args]) },
    router: { push: route => calls.push(['route', route]) }, swipeCard: direction => calls.push(['swipe', direction]),
  };
  const { node, source } = variableInitializer(file, 'handleAction');
  return { run: evaluate('module.exports = ' + node.getText(source), file, { globals }), calls, globals, release, leave() { current = false; } };
}
function profileAction(options = {}) {
  const profileFile = root + 'app/user-profile.tsx';
  const { node, source } = variableInitializer(profileFile, 'handleDatingAction');
  const calls = [];
  let savedAction = 'like';
  const globals = {
    useCallback: fn => fn, isDatingActionSaving: false, canUseSwipeActions: true, isBlocked: false,
    activeDailyLimitMax: { likes: 10, superlikes: 3 }, dailyDatingCounts: { likes: 0, superlikes: 0 },
    hasReachedDailyDatingLimit: (used, limit) => limit !== null && used >= limit,
    setActionNotice: text => calls.push(['notice', text]),
    setIsDatingActionSaving: value => calls.push(['pending', value]),
    dataSourceMode: 'live', datingActionsQueryKey: ['dating', 'owner'], isLiveMode: true,
    liveCurrentUserId: 'owner', profile: { id: 'peer' }, profileBackFallback: '/swipe',
    Haptics: { impactAsync: async () => {}, ImpactFeedbackStyle: { Medium: 'medium', Heavy: 'heavy', Light: 'light' } },
    syncProfileListPreference: async (...args) => calls.push(['preference', ...args]),
    saveLiveDatingAction: async (owner, peer, action) => {
      calls.push(['save', owner, peer, action]);
      if (!options.error || options.committedBeforeError) savedAction = action;
      if (options.error) throw Error(options.error);
      return { userId: owner, profileId: peer, action, createdAt: '2026-10-20T12:00:00Z' };
    },
    removeLiveDatingAction: async (...args) => { calls.push(['remove', ...args]); savedAction = null; },
    isSameLiveUserId: (a, b) => a === b,
    queryKeys: { messages: { matches: owner => ['matches', owner], conversations: owner => ['conversations', owner] } },
    queryClient: {
      setQueryData: (key, update) => calls.push(['cache', key, update([{ profileId: 'peer', action: 'like' }])]),
      invalidateQueries: async ({ queryKey }) => {
        calls.push(['invalidate', queryKey]);
        if (options.refreshError) throw Error('Refresh failed');
      },
    },
    goBackOrReplace: route => calls.push(['route', route]),
    setTimeout: fn => { fn(); return 1; },
  };
  return {
    run: evaluate('module.exports = ' + node.getText(source), profileFile, { globals }),
    calls,
    savedAction: () => savedAction,
  };
}
async function main() {
  for (const supabase of [false, true]) for (const action of ['pass', 'like', 'superlike', 'undo']) await test(`Pinned ${supabase ? 'Supabase' : 'API'} ${action}`, async () => {
    const f = transport({ supabase });
    if (action === 'undo') await f.api.removeLiveDatingAction('owner', 'peer', f.isCurrent);
    else assert.equal((await f.api.saveLiveDatingAction('owner', 'peer', action, f.isCurrent)).action, action);
    assert.equal(f.calls.length, 1);
  });
  for (const supabase of [false, true]) for (const option of ['foreignOwner', 'leaveAfterRead', 'leaveAfterWrite', 'error']) for (const undo of [false, true]) await test(`Reject ${option}, supabase=${supabase}, undo=${undo}`, async () => {
    const f = transport({ supabase, [option]: true });
    await assert.rejects(undo ? f.api.removeLiveDatingAction('owner', 'peer', f.isCurrent) : f.api.saveLiveDatingAction('owner', 'peer', 'like', f.isCurrent));
    if (['foreignOwner', 'leaveAfterRead'].includes(option)) assert.equal(f.calls.length, 0);
  });
  for (const supabase of [false, true]) for (const patch of [{ userId: 'other' }, { profileId: 'other' }, { action: 'pass' }, { createdAt: 'bad' }]) await test(`Reject wrong acknowledgement ${JSON.stringify(patch)}, supabase=${supabase}`, async () => {
    const f = transport({ supabase, response: { data: { userId: 'owner', profileId: 'peer', action: 'like', createdAt: '2026-09-25T00:00:00Z', ...patch } } });
    await assert.rejects(f.api.saveLiveDatingAction('owner', 'peer', 'like', f.isCurrent));
  });
  for (const undo of [false, true]) await test(`Synthetic action uses explicit owner, undo=${undo}`, async () => {
    const f = transport({ supabase: true, synthetic: true });
    if (undo) await f.api.removeLiveDatingAction('owner', 'peer', f.isCurrent); else await f.api.saveLiveDatingAction('owner', 'peer', 'like', f.isCurrent);
    assert.deepEqual(f.calls[0], ['synthetic', 'peer', 'like', !undo, 'owner']);
  });
  for (const reduced of [false, true]) await test(`Rapid presses produce one operation, reduced=${reduced}`, async () => {
    const f = screen({ reduced }); f.run('right'); f.run('right'); assert.equal(f.calls.filter(row => row[0] === 'animate').length, 1);
    f.finish(); f.run('left'); assert.equal(f.calls.filter(row => row[0] === 'save').length, 1);
    f.release(); await tick(); assert.equal(f.globals.swipePending.current, false);
  });
  await test('Interrupted animation does not save or dismiss profile', () => {
    const f = screen(); f.run('left'); f.finish(false);
    assert.equal(f.calls.some(row => ['save', 'history', 'dismissed'].includes(row[0])), false);
    assert.equal(f.globals.swipePending.current, false);
  });
  await test('Departure before animation completion cannot save', () => {
    const f = screen(); f.run('right'); f.leave(); const before = f.calls.length; f.finish(); assert.equal(f.calls.length, before);
  });
  await test('Departure during save ignores late UI completion', async () => {
    const f = screen(); f.run('right'); f.finish(); f.leave(); const before = f.calls.length; f.release(); await tick(); assert.equal(f.calls.length, before);
  });
  await test('Missing card cannot start animation', () => { const f = screen({ empty: true }); f.run('right'); assert.equal(f.calls.length, 0); });
  for (const max of [3, 5]) await test(`Exhausted swipe Super Likes stop without upgrade or write, max=${max}`, () => {
    const f = screen({ superlikesUsed: max, superlikesMax: max });
    f.run('up');
    assert.deepEqual(f.calls, [['notice', 'Daily Super Like limit reached']]);
  });
  for (const max of [3, 5]) await test(`Exhausted profile Super Likes stop without upgrade or write, max=${max}`, async () => {
    const profileFile = root + 'app/user-profile.tsx';
    const { node, source } = variableInitializer(profileFile, 'handleDatingAction');
    const notices = [];
    const globals = { useCallback: fn => fn, isDatingActionSaving: false, canUseSwipeActions: true, isBlocked: false,
      activeDailyLimitMax: { likes: null, superlikes: max }, dailyDatingCounts: { likes: 0, superlikes: max },
      hasReachedDailyDatingLimit: (used, limit) => limit !== null && used >= limit,
      setActionNotice: text => notices.push(text), dataSourceMode: 'live', datingActionsQueryKey: [], isLiveMode: true,
      liveCurrentUserId: 'owner', profile: { id: 'peer' }, profileBackFallback: '/swipe', queryClient: {}, syncProfileListPreference() {},
      Haptics: { impactAsync() { throw Error('Exhausted quota must stop before effects'); } },
    };
    const action = evaluate('module.exports = ' + node.getText(source), profileFile, { globals });
    await action('superlike');
    assert.deepEqual(notices, ['Daily Super Like limit reached']);
  });
  for (const error of ['Offline', 'Daily like limit reached', 'Invalid acknowledgement']) {
    for (const action of ['like', 'superlike']) await test(`Profile ${action} failure preserves existing action: ${error}`, async () => {
      const f = profileAction({ error });
      await f.run(action); await tick();
      assert.equal(f.savedAction(), 'like', 'Failed save must not delete an existing server action');
      assert.equal(f.calls.some(row => row[0] === 'remove'), false);
      assert.equal(f.calls.some(row => row[0] === 'route'), false);
      assert.deepEqual(f.calls.filter(row => row[0] === 'invalidate').map(row => row[1][0]).sort(),
        ['conversations', 'dating', 'matches']);
      assert(f.calls.some(row => row[0] === 'notice' && row[1] === 'Could not save match action'));
      assert.deepEqual(f.calls.at(-1), ['pending', false]);
    });
  }
  await test('Lost profile acknowledgement reconciles without undoing a committed action', async () => {
    const f = profileAction({ error: 'Connection lost after commit', committedBeforeError: true });
    await f.run('superlike'); await tick();
    assert.equal(f.savedAction(), 'superlike');
    assert.equal(f.calls.some(row => row[0] === 'remove' || row[0] === 'route'), false);
    assert.equal(f.calls.filter(row => row[0] === 'invalidate').length, 3);
  });
  await test('Failed reconciliation never adds a destructive write or leaves profile busy', async () => {
    const f = profileAction({ error: 'Offline', refreshError: true });
    await f.run('like'); await tick();
    assert.equal(f.savedAction(), 'like');
    assert.equal(f.calls.some(row => row[0] === 'remove'), false);
    assert(f.calls.some(row => row[0] === 'pending' && row[1] === false));
  });
  await test('Successful profile like still updates the cache and returns to discovery', async () => {
    const f = profileAction();
    await f.run('like'); await tick();
    assert.equal(f.savedAction(), 'like');
    assert.equal(f.calls.filter(row => row[0] === 'cache').length, 1);
    assert.deepEqual(f.calls.find(row => row[0] === 'route'), ['route', '/swipe']);
    assert.equal(f.calls.some(row => row[0] === 'remove'), false);
  });
  await test('Rewind double tap waits for removal before unhiding and restoring', async () => {
    const f = rewind(); f.run('rewind'); f.run('rewind');
    assert.equal(f.calls.filter(row => row[0] === 'remove').length, 1);
    assert.equal(f.calls.some(row => ['unhide', 'restore'].includes(row[0])), false);
    f.release(); await tick();
    assert.deepEqual(f.calls.filter(row => ['remove', 'unhide', 'restore'].includes(row[0])).map(row => row[0]), ['remove', 'unhide', 'restore']);
    assert.equal(f.globals.swipePending.current, false);
  });
  for (const option of ['removeError', 'unhideError']) await test(`Rewind ${option} keeps card history for retry`, async () => {
    const f = rewind({ [option]: true }); f.run('rewind'); f.release(); await tick();
    assert.equal(f.calls.some(row => row[0] === 'restore'), false);
    assert.equal(f.calls.some(row => row[0] === 'notice' && row[1] === 'Could not undo saved swipe'), true);
    assert.equal(f.globals.swipePending.current, false);
  });
  await test('Rewind departure during removal prevents unhide and UI continuation', async () => {
    const f = rewind(); f.run('rewind'); f.leave(); const count = f.calls.length; f.release(); await tick();
    assert.equal(f.calls.length, count);
  });
  await test('Rewind departure during unhide prevents UI continuation', async () => {
    const f = rewind({ leaveAfterUnhide: true }); f.run('rewind'); f.release(); await tick();
    assert.equal(f.calls.some(row => ['restore', 'invalidate', 'notice'].includes(row[0])), false);
  });
  for (const options of [{ direction: 'right' }, { direction: 'up' }, { synthetic: true }]) await test(`Rewind does not unhide a non-hidden action ${JSON.stringify(options)}`, async () => {
    const f = rewind(options); f.run('rewind'); f.release(); await tick();
    assert.equal(f.calls.some(row => row[0] === 'unhide'), false);
    assert.equal(f.calls.some(row => row[0] === 'restore'), true);
  });
  await test('Empty rewind has no write', () => { const f = rewind({ empty: true }); f.run('rewind'); assert.equal(f.calls.some(row => row[0] === 'remove'), false); });
  await test('Retired boost action cannot navigate or write, including while a swipe is pending', () => {
    const f = rewind(); f.run('boost'); assert.deepEqual(f.calls, []);
    f.globals.swipePending.current = true; f.run('boost'); assert.deepEqual(f.calls, []);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
