const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};

function transport(options = {}) {
  let user = 'owner-a';
  const listeners = new Set(), calls = [];
  const change = (next) => {
    user = next;
    for (const listener of listeners) listener(next ? 'SIGNED_IN' : 'SIGNED_OUT', next ? { user: { id: next } } : null);
  };
  const rpc = async (identity, name, args) => {
    calls.push({ identity, name, args });
    await options.rpc?.(change);
    if (options.error) return { data: null, error: new Error('private backend detail') };
    const data = name === 'beta_synthetic_profile_engagement'
      ? [{ profile_id: 'profile-b', blocked: true }]
      : { profileId: args.profile_id_value, interactionType: args.interaction_type_value, enabled: args.enabled_value, count: 1 };
    return { data: Object.hasOwn(options, 'response') ? options.response : data, error: null };
  };
  const client = {
    isSupabaseAuthEnabled: () => true,
    supabase: {
      auth: {
        getSession: async () => {
          await options.session?.(change);
          return { data: { session: user ? { user: { id: user }, access_token: user } : null }, error: null };
        },
        onAuthStateChange: listener => { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
      },
      rpc: (name, args) => rpc('global', name, args),
    },
    createAccountSupabaseClient: identity => ({ rpc: (name, args) => rpc(identity, name, args) }),
  };
  const account = loadSource('rork-2026-main/expo/lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource('rork-2026-main/expo/lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': client, '@/lib/supabase/accountScope': account,
  } });
  const api = loadSource('rork-2026-main/expo/lib/api/syntheticInteractions.ts', { imports: {
    '@/lib/supabase/client': client, '@/lib/api/publicationAccount': publication,
    '@/lib/api/syntheticActivity': loadSource('rork-2026-main/expo/lib/api/syntheticActivity.ts', { imports: { '@/lib/supabase/client': client } }),
  } });
  return { api, client, publication, change, calls, listeners };
}

function ui(screen, options = {}) {
  let current = true;
  const effects = [], calls = [], cache = new Map();
  const globals = {
    useCallback: callback => callback, useMemo: callback => callback(),
    safetyAccount: { isCurrent: () => current }, safetyPending: { current: false }, blockPending: { current: false }, unmatchPending: { current: false },
    profile: { id: 'profile-b', isSynthetic: !options.real }, isLiveMode: !options.local,
    liveCurrentUserId: 'owner-a', liveRecipientId: 'profile-b', syntheticProfileId: 'profile-b',
    hasResolvedRecipient: true, isSyntheticConversation: !options.real, isBlocked: false, isKnownBlockedRecipient: false,
    queryKeys: loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys,
    preferencesQueryKey: ['preferences', 'owner-a'], syntheticProfileEngagementQueryKey: ['engagement', 'profile-b', 'owner-a'],
    isSameLiveUserId: (a, b) => a === b, toLiveUserId: value => value,
    queryClient: {
      getQueryData: key => cache.get(JSON.stringify(key)),
      setQueryData: (key, update) => {
        const encoded = JSON.stringify(key), previous = cache.get(encoded);
        cache.set(encoded, typeof update === 'function' ? update(previous) : update);
        effects.push(['cache', key, update]);
      },
      invalidateQueries: args => { effects.push(['invalidate', args]); return options.invalidateFails ? Promise.reject(new Error('refetch failed')) : Promise.resolve(); },
    },
    setSyntheticProfileInteraction: async (...args) => { calls.push(['rpc', ...args]); await options.write?.(); },
    endCall: () => effects.push(['endCall']),
  };
  for (const mode of ['Live', 'Local']) {
    globals[`fetch${mode}UserPreferences`] = async () => { calls.push(['read']); await options.read?.(); return { blockedProfileIds: ['keep-me'], hiddenProfileIds: ['keep-me'] }; };
    globals[`update${mode}UserPreferences`] = async (...args) => { calls.push(['write', ...args]); await options.write?.(); return args[0]; };
  }
  for (const name of ['setPendingProfileActions', 'setShowProfileOptions', 'setActionNotice', 'setIsHiddenFromProfile', 'setIsBlocked', 'setIsBlockActionPending', 'setShowChatActions', 'showChatNotice']) {
    globals[name] = value => effects.push([name, value]);
  }
  Object.assign(globals, options.globals);
  const path = screen === 'profile' ? 'rork-2026-main/expo/app/user-profile.tsx' : 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
  const { node, source } = variableInitializer(path, screen === 'profile' ? 'syncProfileListPreference' : 'handleBlockAction');
  const callback = evaluate(`module.exports = ${node.getText(source)}`, 'safety-ui.ts', { globals });
  return { globals, effects, calls, cache, stale: () => { current = false; }, run: (key = 'blockedProfileIds', enabled = true) => callback(key, enabled) };
}

async function main() {
  for (const action of ['hide', 'block', 'follow', 'save', 'photo_request', 'pass', 'like', 'superlike']) {
    await test(`${action}: mutation uses the initiating account token`, async () => {
      const f = transport(); const result = await f.api.setSyntheticProfileInteraction('profile-b', action, true, 'owner-a');
      assert.equal(result.enabled, true); assert.equal(f.calls[0].identity, 'owner-a'); assert.equal(f.listeners.size, 0);
    });
  }
  for (const next of ['owner-b', null]) {
    await test(`Wrong current account is rejected before mutation (${next})`, async () => {
      const f = transport(); f.change(next);
      await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
      assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    await test(`Account change while starting prevents dispatch (${next})`, async () => {
      const f = transport({ session: change => change(next) });
      await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
      assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    await test(`Late acknowledgement cannot succeed after account change (${next})`, async () => {
      const f = transport({ rpc: change => change(next) });
      await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
      assert.equal(f.calls[0].identity, 'owner-a'); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Signing out and back in does not revive an old request', async () => {
    const f = transport({ rpc: change => { change(null); change('owner-a'); } });
    await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
    assert.equal(f.listeners.size, 0);
  });
  const good = { profileId: 'profile-b', interactionType: 'block', enabled: true, count: 1 };
  for (const response of [null, {}, [], { ...good, enabled: 'true' }, { ...good, enabled: false }, { ...good, profileId: 'other' }, { ...good, interactionType: 'hide' }, { ...good, count: -1 }, { ...good, count: null }, { ...good, count: '1' }, { ...good, count: 1.5 }]) {
    await test(`Malformed acknowledgement is not success: ${JSON.stringify(response)}`, async () => {
      const f = transport({ response });
      await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('Explicit unblock acknowledgement is accepted', async () => {
    const f = transport(); const result = await f.api.setSyntheticProfileInteraction('profile-b', 'block', false, 'owner-a');
    assert.equal(result.enabled, false);
  });
  await test('RPC failure disposes the account listener', async () => {
    const f = transport({ error: true });
    await assert.rejects(() => f.api.setSyntheticProfileInteraction('profile-b', 'block', true, 'owner-a'));
    assert.equal(f.listeners.size, 0);
  });
  for (const changed of [false, true]) await test(`Owner-scoped engagement read ${changed ? 'rejects late account change' : 'pins its token'}`, async () => {
    const f = transport({ rpc: change => { if (changed) change('owner-b'); } });
    if (changed) await assert.rejects(() => f.api.fetchSyntheticProfileEngagement(['profile-b'], 'owner-a'));
    else assert.equal((await f.api.fetchSyntheticProfileEngagement(['profile-b'], 'owner-a')).get('profile-b').blocked, true);
    assert.equal(f.calls[0].identity, 'owner-a'); assert.equal(f.listeners.size, 0);
  });
  for (const screen of ['profile', 'chat']) {
    for (const enabled of [true, false]) await test(`${screen}: confirmed AI ${enabled ? 'block' : 'unblock'} updates shared preference cache`, async () => {
      const f = ui(screen, { globals: { isBlocked: !enabled } });
      const key = JSON.stringify(f.globals.preferencesQueryKey);
      f.cache.set(key, { userId: 'owner-a', blockedProfileIds: ['keep-me', ...(!enabled ? ['profile-b'] : [])], hiddenProfileIds: ['hidden-other'] });
      await f.run('blockedProfileIds', enabled);
      const preferences = f.cache.get(key);
      assert.deepEqual(Array.from(preferences.blockedProfileIds), enabled ? ['keep-me', 'profile-b'] : ['keep-me']);
      assert.deepEqual(Array.from(preferences.hiddenProfileIds), ['hidden-other']);
      assert.ok(f.effects.some(x => x[0] === 'invalidate' && JSON.stringify(x[1].queryKey) === key));
    });
    await test(`${screen}: stale safety callback does nothing`, async () => {
      const f = ui(screen); f.stale(); await f.run(); assert.deepEqual(f.calls, []); assert.deepEqual(f.effects, []);
    });
    await test(`${screen}: same-render double press sends once, success waits for acknowledgement`, async () => {
      const gate = deferred(), f = ui(screen, { write: () => gate.promise });
      const pending = f.run(); await tick(); await f.run();
      assert.equal(f.calls.length, 1); assert.equal(f.calls[0].at(-1), 'owner-a');
      assert.equal(f.effects.some(x => x[0] === 'setIsBlocked' || x[0] === 'cache' || x[1] === 'User blocked'), false);
      gate.resolve(); await pending;
      assert.ok(f.effects.some(x => x[0] === 'setIsBlocked' && x[1] === true));
      assert.ok(f.effects.some(x => x[1] === 'User blocked'));
    });
    for (const fails of [false, true]) await test(`${screen}: late ${fails ? 'failure' : 'success'} cannot mutate a departed screen`, async () => {
      const gate = deferred(), f = ui(screen, { write: async () => { await gate.promise; if (fails) throw new Error('private'); } });
      const pending = f.run(); await tick(); const count = f.effects.length; f.stale(); gate.resolve(); await pending;
      assert.equal(f.effects.length, count);
    });
    await test(`${screen}: rejected write leaves confirmed state unchanged and is retryable`, async () => {
      let fail = true;
      const f = ui(screen, { write: async () => { if (fail) throw new Error('private'); } });
      await f.run();
      assert.equal(f.effects.some(x => x[0] === 'cache' || x[0] === 'setIsBlocked' || x[1] === 'User blocked'), false);
      assert.equal(JSON.stringify(f.effects).includes('private'), false);
      fail = false; await f.run(); assert.equal(f.calls.length, 2); assert.ok(f.effects.some(x => x[1] === 'User blocked'));
    });
    await test(`${screen}: refetch rejection does not turn confirmed block into failure`, async () => {
      const f = ui(screen, { invalidateFails: true }); await f.run(); await tick();
      assert.ok(f.effects.some(x => x[1] === 'User blocked')); assert.equal(f.effects.some(x => typeof x[1] === 'string' && x[1].includes('Could not')), false);
    });
    for (const local of [false, true]) {
      await test(`${screen}: ${local ? 'local' : 'live'} preference write preserves other blocked IDs and owner`, async () => {
        const f = ui(screen, { real: true, local }); await f.run();
        assert.deepEqual(JSON.parse(JSON.stringify(f.calls.find(x => x[0] === 'write'))), ['write', { blockedProfileIds: ['keep-me', 'profile-b'] }, 'owner-a']);
      });
      await test(`${screen}: surfaced ${local ? 'local' : 'live'} preference read error prevents UI-triggered overwrite`, async () => {
        const f = ui(screen, { real: true, local, read: async () => { throw new Error('offline'); } }); await f.run();
        assert.equal(f.calls.some(x => x[0] === 'write'), false);
      });
    }
    await test(`${screen}: account change during preference read prevents the write`, async () => {
      const gate = deferred(), f = ui(screen, { real: true, read: () => gate.promise });
      const pending = f.run(); await tick(); const count = f.effects.length; f.stale(); gate.resolve(); await pending;
      assert.equal(f.calls.some(x => x[0] === 'write'), false); assert.equal(f.effects.length, count);
    });
  }
  for (const mode of [{ name: 'live AI', real: false }, { name: 'live member', real: true }, { name: 'local member', real: true, local: true }]) {
    for (const isBlocked of [false, true]) await test(`chat: ${mode.name} ${isBlocked ? 'unblock' : 'block'} waits for the unmatch lock to clear`, async () => {
      const unmatchPending = { current: true };
      const f = ui('chat', { ...mode, globals: { isBlocked, unmatchPending } });
      await f.run();
      assert.deepEqual(f.calls, []);
      assert.deepEqual(f.effects, []);
      assert.equal(unmatchPending.current, true);
      assert.equal(f.globals.blockPending.current, false);
      unmatchPending.current = false;
      await f.run();
      const writes = f.calls.filter(call => ['rpc', 'write'].includes(call[0]));
      assert.equal(writes.length, 1);
      assert.equal(writes[0].at(-1), 'owner-a');
      assert.ok(f.effects.some(effect => effect[0] === 'setIsBlocked' && effect[1] === !isBlocked));
      assert.equal(f.globals.blockPending.current, false);
    });
  }
  await test('Profile hide is confirmed independently of block', async () => {
    const f = ui('profile');
    const key = JSON.stringify(f.globals.preferencesQueryKey);
    f.cache.set(key, { userId: 'owner-a', blockedProfileIds: ['blocked-other'], hiddenProfileIds: ['hidden-other'] });
    await f.run('hiddenProfileIds');
    assert.equal(f.calls[0][2], 'hide'); assert.ok(f.effects.some(x => x[0] === 'setIsHiddenFromProfile' && x[1]));
    assert.equal(f.effects.some(x => x[0] === 'setIsBlocked'), false);
    assert.deepEqual(Array.from(f.cache.get(key).hiddenProfileIds), ['hidden-other', 'profile-b']);
    assert.deepEqual(Array.from(f.cache.get(key).blockedProfileIds), ['blocked-other']);
  });
  await test('Unavailable blocked recipient can be unblocked without reconstructing their private profile', async () => {
    const f = ui('chat', { real: true, globals: { isKnownBlockedRecipient: true, hasResolvedRecipient: false } });
    await f.run(); assert.ok(f.calls.some(x => x[0] === 'write'));
    assert.ok(f.effects.some(x => x[0] === 'setIsBlocked' && x[1] === false));
  });
  await test('Unavailable unblocked recipient cannot receive a safety write', async () => {
    const f = ui('chat', { real: true, globals: { hasResolvedRecipient: false } });
    await f.run(); assert.deepEqual(f.calls, []);
  });
  await test('Report safety forwards initiating owner to synthetic RPC', async () => {
    const f = require('./report-draft-safety-check.cjs').fixture(); f.globals.liveTargetIsSynthetic = true;
    await f.run('handleSafetyActionAfterReport', 'block');
    assert.deepEqual(f.effects.find(x => x[0] === 'syntheticArgs'), ['syntheticArgs', 'profile-b', 'block', true, 'owner-a']);
  });
  for (const [path, name] of [['rork-2026-main/expo/app/user-profile.tsx', 'profileScreenKey'], ['rork-2026-main/expo/app/(tabs)/messages/chat.tsx', 'chatScreenKey']]) {
    await test(`${name}: stale current-profile data cannot select the previous owner's cache`, () => {
      const { node, source } = variableInitializer(path, 'liveCurrentUserId');
      const owner = authUserId => evaluate(`module.exports = ${node.getText(source)}`, 'owner.ts', { globals: {
        isLiveMode: true, isCurrentUserLoading: false, isSupabaseAuthEnabled: () => true,
        authUserId, currentUser: { id: 'old-owner' }, toLiveUserId: value => value,
      } });
      assert.equal(owner('new-owner'), 'new-owner'); assert.equal(owner(null), '');
    });
    await test(`${name}: private engagement cache includes owner`, () => {
      const { node, source } = variableInitializer(path, 'syntheticProfileEngagementQueryKey');
      const key = liveCurrentUserId => evaluate(`module.exports = ${node.getText(source)}`, 'engagement-key.ts', { globals: {
        useMemo: callback => callback(), profile: { id: 'profile-b' }, syntheticProfileId: 'profile-b', liveCurrentUserId,
      } });
      assert.notEqual(JSON.stringify(key('owner-a')), JSON.stringify(key('owner-b')));
    });
    await test(`${name}: account, mode and recipient changes remount the content`, () => {
      const { node, source } = variableInitializer(path, name);
      const key = globals => evaluate(`module.exports = ${node.getText(source)}`, 'screen-key.ts', { globals: { ...globals, firstParam: value => Array.isArray(value) ? value[0] : value } });
      const original = { authUserId: 'a', dataSourceMode: 'live', params: { userId: 'b', providerId: 'service' } };
      for (const value of [{ ...original, authUserId: 'c' }, { ...original, dataSourceMode: 'local' }, { ...original, params: { userId: 'c', providerId: 'service' } }]) assert.notEqual(key(original), key(value));
      assert.match(source.text, new RegExp(`key=\\{${name}\\}`));
    });
  }
  console.log(JSON.stringify({ status: results.every(x => x.status === 'PASS') ? 'PASS' : 'FAIL', scope: 'Actual source with isolated transport and callback dependencies. Does not verify server authorization or the underlying local-preferences parser/write queue.', checks: results.length, results }, null, 2));
  process.exitCode = results.some(x => x.status === 'FAIL') ? 1 : 0;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { transport };
