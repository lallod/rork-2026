const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const files = { post: 'create-post', story: 'create-post', event: 'create-event', question: 'create-question', service: 'create-service-profile' };
function expression(kind, name, globals, callback = false) {
  const { node, source } = variableInitializer(root + 'app/' + files[kind] + '.tsx', name);
  const value = callback && ts.isCallExpression(node) ? node.arguments[0] : node;
  return evaluate(`module.exports = ${value.getText(source)}`, 'callback.ts', { globals });
}
function fixture(kind, options = {}) {
  const calls = [], effects = [];
  const releasedImages = [];
  const { createPickedImageLease } = loadSource(root + 'lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => releasedImages.push(uri) },
  } });
  const composerImages = loadSource(root + 'lib/media/pickedImageDraft.ts').createPickedImageDraft();
  const eventImages = loadSource(root + 'lib/media/pickedImageDraft.ts').createPickedImageDraft();
  const localCoverDraft = loadSource(root + 'lib/events/localEventCoverDraft.ts').createLocalEventCoverDraft();
  const serviceImages = loadSource(root + 'lib/media/pickedImageDraft.ts').createPickedImageDraft();
  let serial = 0;
  let current = true;
  const created = { id: 'created-a', userId: 'a', userName: 'A', userAvatar: 'avatar', imageUrl: 'https://example.test/photo.jpg', caption: '' };
  const step = async (name, result = created) => { calls.push(name); await options[name]?.(); return result; };
  const globals = {
    t: value => value,
    createPickedImageLease, composerImages, eventImages, localCoverDraft, serviceImages,
    withCameraInterruption: async (account, run) => { if (!account.isCurrent()) throw Error('stale camera owner'); return run(); },
    account: { isCurrent: () => current }, submitPending: { current: false }, pickerPending: { current: false },
    savedExitPending: { current: false },
    uploadedImages: { current: new Map() }, mediaLimit: kind === 'story' ? 1 : 6,
    uploadAttempts: { current: new Map() },
    publicationAttempts: { current: new Map() },
    localEventAttempt: { current: undefined }, isLocalEventPending: false,
    liveEventAttempt: { current: null }, isLiveEventPending: false, liveRecovery: null,
    liveServiceAttempt: { current: null }, serviceSubmission: { current: null }, servicePendingImages: { current: undefined }, isServicePending: false,
    retainLiveServiceRecovery: async input => ({ ...input, version: 1, project: 'https://project.test', createdAt: Date.now() }),
    requireLiveServiceRecovery: async () => { if (!current) throw Error('Not signed in'); }, clearLiveServiceRecovery: async () => {},
    retainLocalEventRecovery: async () => {}, clearLocalEventRecovery: async () => {},
    retainLiveEventRecovery: async input => ({ ...input, version: 1, project: 'https://project.test', createdAt: Date.now() }),
    requireLiveEventRecovery: async () => {}, clearLiveEventRecovery: async () => {},
    retryLiveEventPublication: async (_payload, beforeCreate) => { await beforeCreate?.(); return step('create'); },
    retryLiveServiceProfile: async (payload, beforeCreate) => { await beforeCreate(); return globals.createLiveServiceProfile(payload); },
    prepareLocalEventCover: async uri => uri,
    publicationAttemptId: loadSource(root + 'lib/api/publicationAttempt.ts', { imports: { 'expo-crypto': { randomUUID: () => `request-${++serial}` } } }).publicationAttemptId,
    isPublicPostVisibility: loadSource(root + 'lib/api/postPublication.ts', { imports: { uuid: require('../rork-2026-main/expo/node_modules/uuid') } }).isPublicPostVisibility,
    normalizePostAudience: loadSource(root + 'lib/feed/postAudience.ts').normalizePostAudience,
    requirePostAudienceCapability: async () => { if (!options.audienceCapability) throw new Error('Post visibility is not available'); },
    reuseDraftUpload: loadSource(root + 'lib/media/draftUploadCache.ts').reuseDraftUpload,
    PublishedContentReadError: loadSource(root + 'lib/api/publicationResult.ts').PublishedContentReadError,
    draftNavigation: { allowSavedExit: () => effects.push(['allowExit']) },
    dataSourceMode: options.local ? 'local' : 'live', isLiveMode: !options.local, isStoryMode: kind === 'story',
    liveCurrentUserId: 'a', authUserId: 'a', isSaving: false, isPosting: false, isPickingMedia: false, isPickingCover: false, isPickingImage: null,
    currentUser: { id: 'a', name: 'A', avatar: 'avatar', location: 'Erbil', verified: true },
    content: 'My unsent post', selectedTags: ['Culture'], visibility: 'Public', selectedMood: null, selectedLocation: null,
    title: 'My unsent title', body: 'My unsent question body', description: 'My unsent event description', city: 'Erbil, Iraq',
    date: '2099-12-12', time: '12:30', startsAt: '2099-12-12T12:30:00.000Z', capacity: '50', capacityValue: 50, hasValidCapacity: true,
    category: kind === 'event' ? 'Cultural' : 'Dating', defaultCategory: kind === 'event' ? 'Cultural' : 'Dating', isAnonymous: false,
    mediaAttachments: options.media || kind === 'story' ? ['file:///photo.jpg'] : [], coverImageUrl: options.media ? 'file:///cover.jpg' : '',
    businessName: 'My unsent business', location: 'Erbil', bio: 'My unsent service description', price: '50', profileImageUrl: options.media ? 'file:///logo.jpg' : '',
    galleryUrls: options.media ? ['file:///gallery.jpg'] : [], servicesOffered: [{ id: 'one', name: 'Haircut', price: '50', duration: '30 min' }],
    selectedCategory: 'wellness', selectedCategoryData: { audience: 'all' }, selectedSubcategories: ['Hair'], selectedPeriod: 'week',
    MAX_EVENT_CAPACITY: 10000, MAX_MEDIA_ATTACHMENTS: 6, MAX_SERVICE_GALLERY_IMAGES: 8,
    isImageReference: () => true, isHttpUrl: value => /^https?:\/\//.test(value), isSupabaseAuthEnabled: () => true, formatAppNumber: String, formatEventDate: value => value, formatEventTime: value => value,
    mergeHashtags: (...items) => items.flat(), extractHashtags: () => [], stripInlineHashtags: value => value,
    // Native service-image recovery is exercised with the real journal/uploader fixture.
    Platform: { OS: kind === 'service' ? 'web' : 'ios' },
    queryKeys: loadSource(root + 'lib/api/queryKeys.ts').queryKeys,
    queryClient: {
      cancelQueries: () => step('cancel', undefined),
      setQueryData: (...args) => effects.push(['cache', args]), invalidateQueries: (...args) => { effects.push(['invalidate', args]); return Promise.resolve(); },
    },
    router: { replace: value => effects.push(['navigate', value]) }, showAppAlert: (...args) => effects.push(['alert', args]),
    createLivePost: () => step('create', created.id), createLiveStory: () => step('create', created.id),
    createLiveEvent: () => step('create'), createLiveQuestion: () => step('create'), createLiveServiceProfile: () => step('create'),
    fetchLiveFeedPost: () => step('read'), fetchLiveStory: () => step('read'), fetchLiveServiceProvider: () => step('read'),
    uploadSupabasePostImageAsset: () => step('upload', { id: 'asset-a', url: 'https://example.test/photo.jpg' }),
    uploadSupabaseStoryImage: () => step('upload', { id: 'asset-a', url: 'https://example.test/photo.jpg' }),
    uploadSupabaseEventImage: () => step('upload', { id: 'asset-a', url: 'https://example.test/photo.jpg' }),
    uploadSupabaseServiceImage: (_user, _uri, target) => step('upload-' + target, { id: 'asset-a', url: 'https://example.test/photo.jpg' }),
    pickImageUris: () => step('pick', ['file:///picked.jpg']), takeImageUri: () => step('pick', 'file:///camera.jpg'),
  };
  globals.uploadComposerImage = ({ ownerId, uri, bucket, slot }) => {
    if (bucket === 'story-media') return globals.uploadSupabaseStoryImage(ownerId, uri);
    if (bucket === 'event-media') return globals.uploadSupabaseEventImage(ownerId, uri).then(value => ({ ...value,
      id: globals.uploadAttempts.current.get(JSON.stringify([ownerId, bucket, uri])) ?? value.id }));
    if (bucket === 'service-media') return globals.uploadSupabaseServiceImage(ownerId, uri, slot);
    return globals.uploadSupabasePostImageAsset(ownerId, uri);
  };
  const storyApi = loadSource(root + 'lib/stories/directStory.ts', { imports: {
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    'expo-router': { router: globals.router },
    '@/lib/api/social': { createLiveStory: value => globals.createLiveStory(value), fetchLiveStory: id => globals.fetchLiveStory(id) },
    '@/lib/api/queryKeys': { queryKeys: globals.queryKeys }, '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
    '@/lib/feed/localFeed': {}, '@/lib/media/uploadMedia': {}, '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    './storyPublicationJournal': { retainStoryPublication: async (userId, requestId, mediaAssetId, version) => ({ userId, requestId, mediaAssetId, version }), clearStoryPublication: async () => {} },
    './storyPublicationRecovery': { resolveStoryPublication: async () => null },
    './storyUploadRecovery': { resumeDirectStoryUpload: async (record, uri) => {
      globals.uploadAttempts.current.set(JSON.stringify([record.userId, 'story-media', uri]), record.mediaAssetId);
      const uploaded = await globals.uploadComposerImage({ attempts: globals.uploadAttempts.current, ownerId: record.userId, uri, bucket: 'story-media', isCurrent: globals.account.isCurrent });
      return { ...uploaded, id: record.mediaAssetId };
    } },
  } });
  let storyAttempt, storyBusy = false;
  globals.storyCreation = { isBusy: () => storyBusy, publishSelectedStory: async uri => {
    storyAttempt ??= storyApi.createDirectStoryAttempt(globals.liveCurrentUserId, 'live', uri);
    storyBusy = true;
    try {
      await storyApi.createDirectStoryFromUri({ currentUser: globals.currentUser, dataSourceMode: 'live', liveCurrentUserId: globals.liveCurrentUserId,
        queryClient: globals.queryClient, uri, attempt: storyAttempt, isCurrent: globals.account.isCurrent,
        beforeNavigate: globals.draftNavigation.allowSavedExit });
    } catch { if (current) globals.showAppAlert('Could not confirm publication'); }
    finally { storyBusy = false; }
  } };
  Object.assign(globals, loadSource(root + 'lib/services/serviceImageRecovery.ts', { imports: {
    '@/lib/api/publicationAttempt': { publicationAttemptId: (...args) => globals.publicationAttemptId(...args) },
    '@/lib/events/localEventCover': { prepareLocalEventCover: (...args) => globals.prepareLocalEventCover(...args) },
    '@/lib/events/localEventCoverOwnership': { isManagedLocalEventCover: () => true },
    '@/lib/media/composerImageUpload': { uploadComposerImage: async input => {
      const value = await globals.uploadComposerImage(input);
      return { ...value, id: input.attempts.get(JSON.stringify([input.ownerId, input.bucket, input.slot, input.uri])) };
    } },
    './liveServiceRecovery': { requireLiveServiceRecovery: (...args) => globals.requireLiveServiceRecovery(...args), InvalidLiveServiceRecoveryError: Error },
  } }));
  for (const name of ['FeedPost', 'Story', 'Event', 'Question', 'ServiceProvider']) globals['prependLocal' + name] = () => step('create');
  for (const name of ['FeedPosts', 'Stories', 'Events', 'Questions', 'ServiceProviders']) globals['fetchLocal' + name] = () => step('read', [created]);
  globals.fetchLocalEvent = () => step('read', globals.localEventAttempt.current);
  globals.openConfirmedLocalEvent = event => expression('event', 'openConfirmedLocalEvent', globals)(event);
  globals.openSavedEvent = id => expression('event', 'openSavedEvent', globals)(id);
  globals.openSavedService = id => expression('service', 'openSavedService', globals)(id);
  globals.publishService = payload => expression('service', 'publishService', globals)(payload);
  globals.setIsServicePending = value => { globals.isServicePending = value; effects.push(['IsServicePending', value]); };
  globals.setIsLocalEventPending = value => { globals.isLocalEventPending = value; effects.push(['IsLocalEventPending', value]); };
  globals.setIsLiveEventPending = value => { globals.isLiveEventPending = value; effects.push(['IsLiveEventPending', value]); };
  for (const name of ['IsSaving', 'IsPosting', 'IsPickingMedia', 'IsPickingCover', 'IsPickingImage', 'MediaAttachments', 'ProfileImageUrl', 'CoverImageUrl', 'GalleryUrls']) {
    globals['set' + name] = value => effects.push([name, value]);
  }
  return { globals, calls, effects, releasedImages, stale: () => { current = false; composerImages.release(); eventImages.release(); localCoverDraft.release(); serviceImages.release(); }, save: () => expression(kind, kind === 'post' || kind === 'story' ? 'handlePost' : 'handleSave', globals, true)() };
}
function navigationFixture() {
  const refs = [], prompts = [], alerts = [], dispatched = [], effects = [], events = new Map();
  let cursor = 0, listener, current = true, pending = false;
  const hook = loadSource(root + 'lib/ui/useUnsavedChanges.ts', { imports: {
    react: { useRef(value) { const index = cursor++; refs[index] ??= { current: value }; return refs[index]; }, useEffect(fn) { effects.push(fn); } },
    'react-native': { Platform: { OS: 'web' } },
    'expo-router/react-navigation': { useNavigation: () => ({ dispatch: action => dispatched.push(action) }), usePreventRemove(enabled, fn) { listener = enabled ? fn : null; } },
    '@/contexts/LanguageContext': { useLanguage: () => ({ t: value => 'translated:' + value }) },
    '@/lib/ui/alerts': { confirmAppAction: (...args) => prompts.push(args), showAppAlert: (...args) => alerts.push(args) },
  }, globals: { window: { addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name) } } });
  return { prompts, alerts, dispatched, effects, events, stale: () => { current = false; }, busy: value => { pending = value; },
    render(dirty, busy = false, scope) { cursor = 0; return hook.useUnsavedChanges(dirty, busy, () => current, { kind: 'draft', isBusy: () => pending, scope }); },
    back() { listener?.({ data: { action: { type: 'GO_BACK' } } }); },
  };
}
async function main() {
  for (const kind of Object.keys(files)) {
    for (const local of [false, true]) await test(`${kind}: ${local ? 'local' : 'live'} success exits once without discard prompt`, async () => {
      const f = fixture(kind, { local }); await f.save();
      assert.equal(f.effects.filter(c => c[0] === 'navigate').length, 1);
      assert.equal(f.effects.filter(c => c[0] === 'allowExit').length, 1);
      assert.ok(f.effects.findIndex(c => c[0] === 'allowExit') < f.effects.findIndex(c => c[0] === 'navigate'));
      assert.equal(f.globals.submitPending.current, kind === 'event' || (kind === 'service' && !local));
    });
    await test(`${kind}: failed save retains draft and restores submission controls`, async () => {
      const f = fixture(kind, { create: async () => { throw new Error('offline'); } }); await f.save();
      assert.equal(f.effects.some(c => ['allowExit', 'navigate', 'cache'].includes(c[0])), false);
      assert.equal(f.effects.filter(c => c[0] === 'alert').length, 1); assert.equal(f.globals.submitPending.current, false);
      assert.equal(f.globals.title, 'My unsent title'); assert.equal(f.globals.content, 'My unsent post');
    });
    await test(`${kind}: repeated submit in the same render sends one request`, async () => {
      const gate = deferred(), f = fixture(kind, { create: () => gate.promise });
      const first = f.save(); await tick(); await f.save(); assert.equal(f.calls.filter(c => c === 'create').length, 1);
      gate.resolve(); await first; assert.equal(f.effects.filter(c => c[0] === 'navigate').length, 1);
    });
    for (const phase of kind === 'post' ? ['create'] : ['create', 'cancel']) await test(`${kind}: late ${phase} response cannot publish effects after leaving/account switch`, async () => {
      const actualPhase = kind === 'story' && phase === 'cancel' ? 'read' : phase;
      const gate = deferred(), f = fixture(kind, { [actualPhase]: () => gate.promise });
      const pending = f.save(); await tick(); const before = f.effects.length; f.stale(); gate.resolve(); await pending;
      assert.equal(f.effects.length, before); assert.equal(f.globals.submitPending.current, false);
    });
    await test(`${kind}: stale submit is inert`, async () => {
      const f = fixture(kind); f.stale(); await f.save(); assert.deepEqual(f.calls, []); assert.deepEqual(f.effects, []);
    });
    await test(`${kind}: picker lock blocks submission before React re-renders`, async () => {
      const f = fixture(kind); if (kind === 'question') f.globals.submitPending.current = true; else f.globals.pickerPending.current = true;
      await f.save(); assert.deepEqual(f.calls, []);
    });
  }
  await test('Post: confirmed publication exits without waiting for feed hydration or cache cancellation', async () => {
    const never = () => new Promise(() => {});
    const f = fixture('post', { read: never, cancel: never });
    await f.save();
    assert.deepEqual(f.calls, ['create']);
    assert.equal(f.effects.filter(item => item[0] === 'navigate').length, 1);
    assert.equal(f.globals.submitPending.current, false);
  });
  for (const kind of ['post', 'story', 'event', 'service']) {
    const phase = kind === 'service' ? 'upload-logo' : 'upload';
    await test(`${kind}: failed media upload retains navigation protection`, async () => {
      const f = fixture(kind, { media: true, [phase]: async () => { throw new Error('offline'); } }); await f.save();
      assert.equal(f.calls.includes('create'), false); assert.equal(f.effects.some(c => c[0] === 'allowExit'), false); assert.equal(f.globals.submitPending.current, false);
    });
    await test(`${kind}: late media upload cannot continue publishing`, async () => {
      const gate = deferred(), f = fixture(kind, { media: true, [phase]: () => gate.promise });
      const pending = f.save(); await tick(); const before = f.effects.length; f.stale(); gate.resolve(); await pending;
      assert.equal(f.calls.includes('create'), false); assert.equal(f.effects.length, before); assert.equal(f.globals.submitPending.current, false);
    });
  }
  for (const [kind, method, args] of [['post', 'pickMedia', []], ['post', 'takePhoto', []], ['event', 'pickCoverImage', []], ['service', 'pickProviderImage', ['gallery']]]) {
    for (const stale of [false, true]) await test(`${kind}/${method}: one picker, ${stale ? 'stale result ignored' : 'current result kept'}`, async () => {
      const gate = deferred(), f = fixture(kind, { pick: () => gate.promise });
      const pick = expression(kind, method, f.globals, true); const pending = pick(...args); await tick(); await pick(...args);
      assert.equal(f.calls.filter(c => c === 'pick').length, 1); const before = f.effects.length;
      if (stale) f.stale(); gate.resolve(); await pending;
      assert.equal(f.effects.length > before, !stale); assert.equal(f.globals.pickerPending.current, false);
    });
  }
  const blank = { isLocalEventPending: false, isLiveEventPending: false, content: '', selectedTags: [], visibility: 'Public', selectedMood: null, selectedLocation: null, mediaAttachments: [], title: '', body: '', description: '', city: '', date: '', time: '', coverImageUrl: '', capacity: '50', category: 'Cultural', defaultCategory: 'Cultural', isAnonymous: false };
  for (const [kind, changes] of [
    ['post', { content: ' ', selectedTags: ['Culture'], visibility: 'Private', selectedMood: 'Happy', selectedLocation: 'Erbil', mediaAttachments: ['file:///photo.jpg'] }],
    ['event', { title: 'A', description: 'B', city: 'Erbil', date: '2099-12-12', time: '12:30', coverImageUrl: 'file:///cover.jpg', capacity: '51', category: 'Food' }],
    ['question', { title: 'A', body: 'B', city: 'Erbil', category: 'Food', isAnonymous: true }],
  ]) await test(`${kind}: every persisted draft field is protected, clean defaults are not`, async () => {
    assert.equal(expression(kind, 'hasDraft', blank), false);
    for (const [name, value] of Object.entries(changes)) assert.equal(expression(kind, 'hasDraft', { ...blank, [name]: value }), true, name);
  });
  await test('Service: all six steps contribute to dirty state, step navigation itself does not', async () => {
    const clean = { isServicePending: false, businessName: '', location: '', price: '', bio: '', profileImageUrl: '', coverImageUrl: '', galleryUrls: [], servicesOffered: [{ id: 'one', name: '', price: '', duration: '' }], selectedCategory: 'wellness', defaultCategory: { id: 'wellness' }, DEFAULT_SERVICE_CATEGORY_ID: 'wellness', selectedPeriod: 'week', selectedSubcategories: ['Hair'], defaultSubcategories: ['Hair'] };
    assert.equal(expression('service', 'hasDraft', clean), false);
    for (const [name, value] of Object.entries({ businessName: 'A', location: 'Erbil', price: '50', bio: 'B', profileImageUrl: 'file:///logo.jpg', coverImageUrl: 'file:///cover.jpg', galleryUrls: ['file:///gallery.jpg'], servicesOffered: [{ name: 'Cut' }], selectedCategory: 'food', selectedPeriod: 'month', selectedSubcategories: ['Other'] })) assert.equal(expression('service', 'hasDraft', { ...clean, [name]: value }), true, name);
    assert.equal(expression('service', 'hasDraft', { ...clean, activeStep: 5 }), false);
  });
  await test('Draft back: cancel preserves screen; discard dispatches the original action', async () => {
    const f = navigationFixture(); f.render(true); f.back(); assert.equal(f.dispatched.length, 0);
    assert.equal(f.prompts[0][0], 'translated:Discard draft?'); assert.equal(f.prompts[0][4], 'translated:Cancel');
    f.prompts[0][3](); assert.equal(f.dispatched.length, 1);
  });
  await test('Clean form leaves directly; success bypasses subsequent removal', async () => {
    const f = navigationFixture(); let exits = 0; f.render(false).requestLeave(() => exits++); assert.equal(exits, 1); assert.equal(f.prompts.length, 0);
    f.render(true).allowSavedExit(); f.back(); assert.equal(f.prompts.length, 0); assert.equal(f.dispatched.length, 1);
  });
  await test('Pending operation blocks old discard confirmation and direct leave before re-render', async () => {
    const f = navigationFixture(), guard = f.render(true); f.back(); f.busy(true); f.prompts[0][3](); guard.requestLeave(() => f.dispatched.push('leave'));
    assert.equal(f.dispatched.length, 0); assert.equal(f.alerts[0][1], 'translated:Please wait until the current action finishes.');
  });
  await test('Newer leave request and account change invalidate older confirmation', async () => {
    const f = navigationFixture(); f.render(true); f.back(); f.back(); f.prompts[0][3](); assert.equal(f.dispatched.length, 0);
    f.stale(); f.prompts[1][3](); assert.equal(f.dispatched.length, 0);
  });
  await test('Unload is guarded for draft/pending work and removed at unmount', async () => {
    const f = navigationFixture(), guard = f.render(true); const cleanup = f.effects.at(-1)(); let prevented = 0;
    const event = { preventDefault: () => prevented++ }; f.events.get('beforeunload')(event); assert.equal(prevented, 1);
    f.render(false); f.busy(true); f.events.get('beforeunload')(event); assert.equal(prevented, 2);
    guard.allowSavedExit(); f.events.get('beforeunload')(event); assert.equal(prevented, 2); cleanup(); assert.equal(f.events.size, 0);
  });
  await test('Changing story scope resets a prior discard bypass', () => {
    const f = navigationFixture(), first = f.render(true, false, 'story-one');
    f.effects.splice(0).forEach(effect => effect()); first.allowSavedExit();
    f.render(true, false, 'story-two'); f.effects.splice(0).forEach(effect => effect());
    f.back(); assert.equal(f.dispatched.length, 0); assert.equal(f.prompts.length, 1);
  });
  await test('Every creation screen keys drafts by account and routes explicit exits through the guard', async () => {
    for (const file of new Set(Object.values(files))) {
      const source = fs.readFileSync(root + 'app/' + file + '.tsx', 'utf8');
      assert.match(source, /key=\{`\$\{dataSourceMode\}:\$\{authUserId/); assert.match(source, /useUnsavedChanges\(hasDraft/);
      if (file !== 'create-post') assert.doesNotMatch(source, /onPress=\{\(\) => (?:goBackOrReplace|router\.replace)/);
    }
  });
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', checks: results.length, results }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture, expression };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
