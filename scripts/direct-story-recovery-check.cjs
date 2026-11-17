const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(options = {}) {
  const calls = [], effects = [], created = new Map();
  let current = true, serial = 0;
  const state = { hook: async () => {}, current: () => current };
  const step = async (name, value) => { calls.push(name); await state.hook(name); return value; };
  const api = loadSource(root + 'lib/stories/directStory.ts', { imports: {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-crypto': { randomUUID: () => `request-${++serial}` },
    'expo-router': { router: { replace: value => { effects.push(['navigate', value]); if (options.navigationError) throw new Error('navigation'); } } },
    '@/lib/api/social': {
      createLiveStory: async payload => {
        calls.push('create'); const id = payload.clientActionId ?? `server-${++serial}`;
        created.set(id, { id, userId: payload.userId, userName: 'A', userAvatar: '', caption: '', imageUrl: 'https://example.test/photo?secret=signature' });
        await state.hook('create'); return id;
      },
      fetchLiveStory: async id => step('read', options.foreignStory ? { id, userId: 'b' } : created.get(id)),
    },
    '@/lib/api/queryKeys': loadSource(root + 'lib/api/queryKeys.ts'),
    '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
    '@/lib/feed/localFeed': {
      prependLocalStory: async story => { calls.push('local-create'); created.set(story.id, story); await state.hook('local-create'); },
      fetchLocalStories: () => step('local-read', [...created.values()]),
    },
    '@/lib/media/uploadMedia': { uploadImageReferences: () => step('legacy-upload', [options.legacyReference ?? 'https://example.test/photo']) },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !options.legacy },
    './storyUploadRecovery': { resumeDirectStoryUpload: (record, uri) => {
      options.onUpload?.(record, uri);
      return step('upload', { id: record.mediaAssetId, url: '' });
    } },
    './storyPublicationJournal': {
      retainStoryPublication: async (userId, requestId, mediaAssetId, version = 1) => {
        const record = { version, userId, requestId, mediaAssetId, createdAt: Date.now() };
        options.onRetain?.(record);
        return record;
      },
      clearStoryPublication: async () => {},
    },
    './storyPublicationRecovery': { resolveStoryPublication: async () => null },
  } });
  const input = {
    currentUser: { id: 'a', name: 'A', avatar: 'https://example.test/avatar' },
    liveCurrentUserId: 'a', dataSourceMode: options.local ? 'local' : 'live', uri: 'file:///photo.jpg',
    isCurrent: () => current,
    queryClient: {
      setQueryData: (...args) => { effects.push(['cache', args]); if (options.cacheError) throw new Error('cache'); if (options.switchAtCache) current = false; },
      invalidateQueries: () => step('invalidate'),
    },
  };
  if (api.createDirectStoryAttempt) input.attempt = api.createDirectStoryAttempt(input.liveCurrentUserId, input.dataSourceMode, input.uri);
  return { api, input, state, calls, effects, created, stale: () => { current = false; }, run: () => api.createDirectStoryFromUri(input) };
}
function hookFixture(options = {}) {
  const f = fixture(options), menus = [], prompts = [], alerts = [], slots = [];
  const releasedImages = [], pendingEffects = [];
  const images = loadSource(root + 'lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => releasedImages.push(uri) },
  } });
  let cursor = 0, active = { userId: 'a' }, hookResult, mounted = true;
  const react = {
    useRef(value) { const i = cursor++; if (!slots[i]) slots[i] = { current: value }; return slots[i]; },
    useCallback: fn => fn,
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((d, n) => d !== slots[i].deps[n])) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useState(value) { const i = cursor++; if (!slots[i]) slots[i] = { value }; return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; f.effects.push(['state', next]); }]; },
    useEffect(setup, deps) {
      const i = cursor++, previous = slots[i];
      if (previous && deps.every((d, n) => d === previous.deps[n])) return;
      const slot = { deps, setup, cleanup: undefined }; slots[i] = slot;
      pendingEffects.push(() => { previous?.cleanup?.(); slot.cleanup = setup(); });
    },
  };
  const imageHook = loadSource(root + 'lib/media/usePickedImageDraft.ts', { globals: { queueMicrotask }, imports: {
    react, './pickedImageDraft': loadSource(root + 'lib/media/pickedImageDraft.ts'),
  } });
  const t = value => `translated:${value}`;
  const accountFor = value => ({ userId: value.userId, isCurrent: () => mounted && active === value && f.state.current() });
  let account = accountFor(active);
  const hook = loadSource(root + 'lib/stories/useDirectStory.ts', { globals: { Error }, imports: {
    '@tanstack/react-query': { useQuery: () => ({ data: options.entries ?? [], error: options.recoveryError, isPending: Boolean(options.recoveryPending), isError: Boolean(options.recoveryError), isFetching: Boolean(options.recoveryFetching), refetch: async () => { f.calls.push('recovery-refetch'); } }) },
    'expo-router': { router: { push: value => f.effects.push(['help', value]) } },
    react,
    'react-native': { Platform: { OS: options.platform ?? 'web' }, ActionSheetIOS: { showActionSheetWithOptions: (...args) => menus.push(args) } },
    '@/components/LocalizedText': { LocalizedAlert: { alert: (...args) => menus.push(args) } },
    '@/contexts/AppAccessContext': { useAppAccess: () => ({ authUserId: active.userId, dataSourceMode: f.input.dataSourceMode }) },
    '@/contexts/LanguageContext': { useLanguage: () => ({ t }) },
    '@/lib/media/imagePicker': {
      pickImageUris: async args => {
        const uris = options.uris ?? ['file:///photo.jpg']; args.lease?.adopt(uris, [options.original ?? 'file:///original.jpg']);
        f.calls.push('picker'); await f.state.hook('picker'); return options.cancel ? [] : uris;
      },
      takeImageUri: async args => {
        const uri = options.uris?.[0] ?? 'file:///camera.jpg'; args.lease?.adopt([uri], [options.original ?? 'file:///original.jpg']);
        f.calls.push('camera'); await f.state.hook('camera'); return options.cancel ? null : uri;
      },
    },
    '@/lib/media/pickedImageLease': images,
    '@/lib/media/cameraInterruption': { withCameraInterruption: async (account, run) => { if (!account.isCurrent()) throw Error('stale camera owner'); return run(); } },
    '@/lib/media/usePickedImageDraft': imageHook,
    '@/lib/settings/useSettingsAccount': { useSettingsAccount: () => account },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !options.legacy },
    '@/lib/ui/alerts': { confirmAppAction: (...args) => prompts.push(args), showAppAlert: (...args) => alerts.push(args) },
    './directStory': f.api,
    './storyPublicationJournal': { readStoryRecovery: async () => [], removeStoryRecoveryEntry: async (...args) => { f.calls.push('recovery-remove'); await f.state.hook('recovery-remove'); } },
  } });
  const render = () => {
    cursor = 0;
    hookResult = hook.useDirectStory({ ...f.input.currentUser, id: active.userId }, options.profileMismatch ? 'different' : active.userId, f.input.queryClient, options.beforeNavigate);
    for (const effect of pendingEffects.splice(0)) effect();
    return hookResult;
  };
  render();
  return { ...f, menus, prompts, alerts, render, releasedImages, open: () => hookResult.openDirectStoryPicker(),
    recovery: () => hookResult.recovery,
    switchUser: userId => { active = { userId }; account = accountFor(active); render(); },
    unmount: () => { mounted = false; for (const slot of slots) slot?.cleanup?.(); },
    replayEffects: () => {
      for (const slot of slots) slot?.cleanup?.();
      for (const slot of slots) if (slot?.setup) slot.cleanup = slot.setup();
    },
  };
}
async function main() {
  await test('Composer-selected photo journals before upload and bypasses the picker', async () => {
    const records = [], f = hookFixture({ onRetain: value => records.push(value), onUpload: () => assert.equal(records.length, 1) });
    await f.render().publishSelectedStory('file:///composer.jpg');
    assert.equal(f.calls.includes('picker'), false); assert.equal(f.created.size, 1);
    assert.equal(records[0].version, 2); assert.equal(records[0].requestId, [...f.created.keys()][0]);
  });
  await test('Composer confirmation unlocks navigation only after a confirmed publication', async () => {
    let exits = 0; const f = hookFixture({ beforeNavigate: () => { assert.equal(f.created.size, 1); exits++; } });
    f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    await f.render().publishSelectedStory('file:///composer.jpg'); assert.equal(exits, 0);
    f.state.hook = async () => {}; f.prompts[0][3](); await tick();
    assert.equal(exits, 1); assert.equal(f.created.size, 1); assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  });
  await test('Composer double submit uses one request before a render', async () => {
    const gate = deferred(), f = hookFixture(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    const ui = f.render(), first = ui.publishSelectedStory('file:///composer.jpg');
    await tick(); assert.equal(ui.isBusy(), true); await ui.publishSelectedStory('file:///composer.jpg');
    gate.resolve(); await first; assert.equal(f.created.size, 1); assert.equal(ui.isBusy(), false);
  });
  for (const options of [{ recoveryPending: true }, { recoveryFetching: true }, { recoveryError: Error('unreadable') },
    { entries: [{ record: { requestId: 'older' } }] }, { entries: [{ record: null }] }]) {
    await test('Composer cannot replace a pending, unreadable or older recovery record: ' + Object.keys(options)[0], async () => {
      const f = hookFixture(options); await f.render().publishSelectedStory('file:///new.jpg');
      assert.equal(f.calls.includes('upload'), false); assert.equal(f.created.size, 0);
    });
  }
  await test('Composer cannot replace an uncertain attempt with another photo', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    await f.render().publishSelectedStory('file:///one.jpg'); const count = f.calls.length;
    await f.render().publishSelectedStory('file:///two.jpg'); assert.equal(f.calls.length, count); assert.equal(f.created.size, 1);
  });
  await test('Composer stale submit and retry cannot act after account switches', async () => {
    const f = hookFixture(), old = f.render(); f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    await old.publishSelectedStory('file:///one.jpg'); const retry = f.prompts[0][3];
    f.switchUser('b'); f.switchUser('a'); const count = f.calls.length;
    await old.publishSelectedStory('file:///one.jpg'); retry(); await tick(); assert.equal(f.calls.length, count);
  });
  await test('Navigation callback cannot navigate a newly departed account', async () => {
    const f = fixture(); f.input.beforeNavigate = () => f.stale(); await assert.rejects(f.run());
    assert.equal(f.effects.some(row => row[0] === 'navigate'), false);
  });
  await test('Confirmed story still opens after display read failure', async () => {
    const f = fixture(); f.state.hook = async name => { if (name === 'read') throw new Error('offline'); };
    await f.run(); assert.equal(f.created.size, 1); assert.equal(f.effects.filter(row => row[0] === 'navigate').length, 1);
  });
  await test('Retry after lost creation response reuses upload and request identity', async () => {
    const f = fixture(); f.state.hook = async name => { if (name === 'create') throw new Error('lost response'); };
    await assert.rejects(f.run()); f.state.hook = async () => {}; await f.run();
    assert.equal(f.created.size, 1); assert.equal(f.calls.filter(name => name === 'upload').length, 1);
  });
  await test('Late read result cannot cache or navigate for a departed account', async () => {
    const f = fixture(); f.state.hook = async name => { if (name === 'read') f.stale(); };
    await assert.rejects(f.run()); assert.deepEqual(f.effects, []);
  });
  for (const local of [false, true]) await test(`${local ? 'Local' : 'Supabase'} success navigates with an ID only`, async () => {
    const f = fixture({ local }); await f.run();
    const navigation = f.effects.find(row => row[0] === 'navigate')[1];
    assert.deepEqual(Object.keys(navigation.params), ['storyId']); assert.equal(navigation.pathname, '/story-viewer');
    assert.equal(f.input.attempt.pending, undefined); assert.equal(f.created.size, 1);
  });
  for (const phase of ['upload', 'create', 'read', 'invalidate', 'local-create', 'local-read']) await test(`Account departs during ${phase}: no later cache/navigation`, async () => {
    const f = fixture({ local: phase.startsWith('local') }); let effectsBefore;
    f.state.hook = async name => { if (name === phase) { effectsBefore = f.effects.length; f.stale(); } };
    await assert.rejects(f.run()); assert.equal(f.effects.length, effectsBefore); assert.equal(f.input.attempt.pending, undefined);
    if (phase === 'upload') assert.equal(f.calls.includes('create'), false);
  });
  for (const change of ['userId', 'mode', 'uri']) await test(`Mismatched attempt ${change} is rejected before side effects`, async () => {
    const f = fixture(); f.input.attempt[change] = 'wrong'; await assert.rejects(f.run()); assert.deepEqual(f.calls, []);
  });
  await test('Stale invocation is inert', async () => {
    const f = fixture(); f.stale(); await assert.rejects(f.run()); assert.deepEqual(f.calls, []);
  });
  await test('Concurrent same-attempt calls share upload/create/navigation', async () => {
    const f = fixture(), gate = deferred(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    const first = f.run(), second = f.run(); gate.resolve(); await Promise.all([first, second]);
    assert.equal(f.calls.filter(x => x === 'upload').length, 1); assert.equal(f.calls.filter(x => x === 'create').length, 1);
    assert.equal(f.effects.filter(x => x[0] === 'navigate').length, 1);
  });
  for (const local of [false, true]) for (const phase of ['read', 'cache']) await test(`${local ? 'Local' : 'Live'} ${phase} failure cannot repeat an acknowledged write`, async () => {
    const f = fixture({ local, cacheError: phase === 'cache' });
    f.state.hook = async name => { if (name === (local ? 'local-read' : 'read') && phase === 'read') throw new Error('read'); };
    await f.run(); await f.run(); assert.equal(f.calls.filter(x => x === (local ? 'local-create' : 'create')).length, 1);
    assert.equal(f.created.size, 1);
  });
  await test('Navigation failure retries only display/navigation', async () => {
    const f = fixture({ navigationError: true }); await assert.rejects(f.run()); await assert.rejects(f.run());
    assert.equal(f.calls.filter(x => x === 'create').length, 1); assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  });
  await test('Foreign display row is never cached; acknowledged own ID remains the destination', async () => {
    const f = fixture({ foreignStory: true }); await f.run(); assert.equal(f.effects.filter(x => x[0] === 'cache').length, 0);
    assert.equal(f.effects.find(x => x[0] === 'navigate')[1].params.storyId, f.input.attempt.savedStoryId);
  });
  await test('Account switch inside cache update prevents following cache/navigation', async () => {
    const f = fixture({ local: true, switchAtCache: true }); await assert.rejects(f.run()); assert.equal(f.effects.length, 1);
  });
  await test('Uncertain legacy HTTP creation cannot be retried as an idempotent operation', async () => {
    const f = fixture({ legacy: true }); f.state.hook = async name => { if (name === 'create') throw new Error('lost'); };
    await assert.rejects(f.run()); f.state.hook = async () => {}; await assert.rejects(f.run());
    assert.equal(f.calls.filter(x => x === 'create').length, 1);
  });
  await test('Legacy acknowledgement followed by read failure still opens the saved story', async () => {
    const f = fixture({ legacy: true }); f.state.hook = async name => { if (name === 'read') throw new Error('read'); };
    await f.run(); assert.equal(f.effects.filter(x => x[0] === 'navigate').length, 1);
  });
  for (const phase of ['picker', 'upload', 'create']) await test(`Hook repeated taps during ${phase} are suppressed synchronously`, async () => {
    const f = hookFixture(), gate = deferred(); f.state.hook = name => name === phase ? gate.promise : Promise.resolve();
    f.open(); await tick(); f.open(); f.open(); assert.equal(f.calls.filter(x => x === 'picker').length, 1);
    assert.equal(f.render().isCreatingStory, true); gate.resolve(); await tick();
    assert.equal(f.created.size, 1); assert.equal(f.render().isCreatingStory, false);
  });
  for (const phase of ['picker', 'upload', 'read']) await test(`Hook suppresses old-account UI effects after ${phase}`, async () => {
    const f = hookFixture(), gate = deferred(); f.state.hook = name => name === phase ? gate.promise : Promise.resolve();
    f.open(); await tick(); f.switchUser('b'); const before = f.effects.length; gate.resolve(); await tick();
    assert.equal(f.effects.length, before); assert.deepEqual(f.prompts, []); assert.deepEqual(f.alerts, []); assert.equal(f.render().isCreatingStory, false);
  });
  await test('Hook cancellation releases busy state without creating anything', async () => {
    const f = hookFixture({ cancel: true }); f.open(); await tick(); assert.equal(f.render().isCreatingStory, false); assert.equal(f.created.size, 0);
  });
  await test('Hook picker exception is handled without an unhandled rejection', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'picker') throw new Error('native failure'); };
    f.open(); await tick(); assert.equal(f.alerts.length, 1); assert.equal(f.render().isCreatingStory, false); assert.equal(f.created.size, 0);
  });
  await test('Hook retries the same pending photo without opening the picker or uploading again', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'create') throw new Error('lost'); };
    f.open(); await tick(); assert.equal(f.prompts.length, 1); const retry = f.prompts[0][3];
    f.state.hook = async () => {}; retry(); retry(); await tick(); assert.equal(f.created.size, 1);
    assert.equal(f.calls.filter(x => x === 'picker').length, 1); assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  });
  await test('Hook pending failure remains available when the create control is opened again', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'create') throw new Error('lost'); };
    f.open(); await tick(); f.open(); assert.equal(f.prompts.length, 2); assert.equal(f.calls.filter(x => x === 'picker').length, 1);
  });
  await test('Old retry callback is inert after A to B to A', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'create') throw new Error('lost'); };
    f.open(); await tick(); const retry = f.prompts[0][3]; f.switchUser('b'); f.switchUser('a'); const before = f.calls.length;
    retry(); await tick(); assert.equal(f.calls.length, before);
  });
  await test('Uncertain legacy hook offers no unsafe automatic retry', async () => {
    const f = hookFixture({ legacy: true }); f.state.hook = async name => { if (name === 'create') throw new Error('lost'); };
    f.open(); await tick(); f.open(); assert.equal(f.prompts.length, 0); assert.equal(f.alerts.length, 2); assert.equal(f.created.size, 1);
  });
  await test('Live profile/auth mismatch cannot open a picker', async () => {
    const f = hookFixture({ profileMismatch: true }); f.open(); await tick(); assert.deepEqual(f.calls, []);
  });
  for (const platform of ['ios', 'android']) await test(`${platform} menu cancels safely and rejects repeated/stale callbacks`, async () => {
    const f = hookFixture({ platform, cancel: true }); f.open(); f.open(); assert.equal(f.menus.length, 1);
    const select = platform === 'ios' ? () => f.menus[0][1](1) : () => f.menus[0][2][1].onPress();
    select(); select(); await tick(); assert.equal(f.calls.filter(x => x === 'picker').length, 1);
    f.open(); const old = platform === 'ios' ? () => f.menus[1][1](0) : () => f.menus[1][2][0].onPress();
    f.switchUser('b'); old(); await tick(); assert.equal(f.calls.includes('camera'), false);
  });
  await test('iOS action sheet uses localized labels', async () => {
    const f = hookFixture({ platform: 'ios' }); f.open();
    assert.ok(f.menus[0][0].options.every(x => x.startsWith('translated:'))); assert.match(f.menus[0][0].title, /^translated:/);
    f.menus[0][1](2); assert.equal(f.render().isCreatingStory, false);
  });
  await test('Sorani retry warning is translated', async () => {
    const { soraniManualTranslations } = loadSource(root + 'lib/i18n/soraniManual.ts');
    assert.match(soraniManualTranslations['Your story may have been saved. Retry the same photo or check your stories first.'], /[\u0600-\u06ff]/);
  });
  console.log(JSON.stringify({ check: 'direct-story-recovery', results, passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, hookFixture };
