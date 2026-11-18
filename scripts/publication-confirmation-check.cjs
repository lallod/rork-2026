const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, expression } = require('./creation-draft-safety-check.cjs');
const { hookFixture: storyHookFixture } = require('./direct-story-recovery-check.cjs');
const { loadSource, evaluate, ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const EVENT_ID = '33333333-3333-4333-8333-000000000090';
const EVENT_OWNER = '33333333-3333-4333-8333-000000000001';
const fail = async () => { throw new Error('connection lost'); };
const tick = () => new Promise(resolve => setImmediate(resolve));
const shapes = {
  post: ['/post-detail', 'postId'], story: ['/story-viewer', 'storyId'],
  event: ['/event-detail', 'eventId'], question: ['/question-detail', 'questionId'], service: ['/service-profile', 'providerId'],
};
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function assertSaved(f, kind, local) {
  const navigation = f.effects.filter(item => item[0] === 'navigate');
  assert.equal(navigation.length, 1);
  if (kind === 'post' && !local) {
    assert.equal(navigation[0][1], '/');
  } else {
    assert.equal(navigation[0][1].pathname, shapes[kind][0]);
    const id = navigation[0][1].params[shapes[kind][1]];
    if (local) assert.match(id, /^local-/); else assert.equal(id, 'created-a');
  }
  assert.equal(f.calls.filter(item => item === 'create').length, 1);
  assert.equal(f.effects.filter(item => item[0] === 'allowExit').length, 1);
  assert.equal(f.effects.some(item => item[0] === 'alert'), false);
  assert.equal(f.globals.submitPending.current, kind === 'event' || (kind === 'service' && f.globals.dataSourceMode === 'live'));
}
function eventApi(globals) {
  const filename = root + 'lib/api/events.ts';
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'createLiveEvent');
  assert.ok(node);
  const account = { userId: EVENT_OWNER, client: globals.supabase, assertCurrent() {} };
  const validator = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'validateEventRows');
  const pattern = variableInitializer(filename, 'EVENT_UUID').node.getText(source);
  const { confirmPublication } = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': {}, '@/lib/supabase/accountScope': {},
  } });
  return evaluate(`const EVENT_UUID = ${pattern};\n${validator.getText(source)}\n${node.getText(source)}`, 'events.ts', { globals: {
    ...globals, confirmPublication, withPublicationAccount: (_id, run) => run(account), Crypto: { randomUUID: () => EVENT_ID },
  } }).createLiveEvent;
}
async function main() {
  for (const kind of Object.keys(shapes)) {
    const phase = ['post', 'story'].includes(kind) ? 'read' : 'cancel';
    await test(kind === 'post' ? 'post: acknowledged creation returns to the feed without hydration' : `${kind}: acknowledged creation survives failed ${phase}`, async () => {
      const f = fixture(kind, { [phase]: fail }); await f.save(); assertSaved(f, kind, false);
      if (kind === 'post') {
        assert.deepEqual(f.calls, ['create']);
      } else {
        assert.ok(f.calls.includes(phase), `The failed ${phase} must actually be exercised`);
      }
    });
    await test(`${kind}: local persistence survives failed read`, async () => {
      const f = fixture(kind, { local: true, read: fail }); await f.save(); assertSaved(f, kind, true);
    });
    for (const local of [false, true]) await test(`${kind}: ${local ? 'local' : 'live'} cache failure cannot invite duplicate creation`, async () => {
      const f = fixture(kind, { local }); f.globals.queryClient.setQueryData = () => { throw new Error('cache unavailable'); };
      await f.save(); assertSaved(f, kind, local);
    });
    for (const local of [false, true]) await test(`${kind}: ${local ? 'local' : 'live'} unknown write preserves draft without false failure claims`, async () => {
      if (kind === 'story' && !local) {
        const f = storyHookFixture({ beforeNavigate: () => f.effects.push(['allowExit']) });
        f.state.hook = async name => { if (name === 'create') await fail(); };
        const ui = f.render();
        await ui.publishSelectedStory('file:///photo.jpg');
        assert.equal(f.effects.some(item => ['navigate', 'allowExit', 'cache'].includes(item[0])), false);
        assert.equal(f.calls.filter(item => item === 'create').length, 1);
        assert.equal(f.created.size, 1);
        assert.equal(f.alerts.length, 0);
        assert.equal(f.prompts.length, 1);
        assert.equal(f.prompts[0][0], 'translated:Could not confirm publication');
        assert.match(f.prompts[0][1], /may have been saved/);
        assert.equal(f.prompts[0][2], 'translated:Retry');
        assert.equal(f.prompts[0][4], 'translated:Not now');
        assert.equal(f.releasedImages.includes('file:///photo.jpg'), false);
        assert.equal(ui.isBusy(), false);
        return;
      }
      const f = fixture(kind, { local, create: fail }); await f.save();
      assert.equal(f.effects.some(item => ['navigate', 'allowExit', 'cache'].includes(item[0])), false);
      const alert = f.effects.find(item => item[0] === 'alert');
      assert.equal(alert[1][0], 'Could not confirm publication'); assert.match(alert[1][1], /may have been saved/);
      assert.equal(f.globals.submitPending.current, false);
    });
    for (const local of [false, true]) {
      const stalePhase = local ? 'read' : kind === 'post' ? 'create' : phase;
      await test(`${kind}: stale ${local ? 'local ' : 'live '}${stalePhase} rejection never navigates`, async () => {
        let reject;
        const f = fixture(kind, { local, [stalePhase]: () => new Promise((_, no) => { reject = no; }) });
        const pending = f.save(); await tick(); const before = f.effects.length;
        assert.equal(typeof reject, 'function', `The delayed ${stalePhase} must actually be exercised`);
        assert.equal(f.effects.some(item => item[0] === 'navigate'), false);
        f.stale(); reject(new Error('late failure')); await pending; assert.equal(f.effects.length, before);
      });
    }
  }
  for (const kind of ['post', 'story', 'service']) await test(`${kind}: retry reuses acknowledged assets and preserves original local URIs`, async () => {
    const f = fixture(kind, { media: true, create: fail });
    await f.save(); const uploaded = f.calls.filter(item => item.startsWith('upload')).length; assert.ok(uploaded > 0);
    const ids = [...f.globals.uploadedImages.current.values()].map(item => item.id);
    await f.save(); assert.equal(f.calls.filter(item => item.startsWith('upload')).length, uploaded);
    assert.deepEqual([...f.globals.uploadedImages.current.values()].map(item => item.id), ids);
    assert.equal(f.effects.some(item => ['MediaAttachments', 'ProfileImageUrl', 'CoverImageUrl', 'GalleryUrls'].includes(item[0])), false);
  });
  await test('event: native recovery confirms the retained cover identity instead of allocating a new upload', async () => {
    const f = fixture('event', { media: true, create: fail }), uploads = [];
    const upload = f.globals.uploadComposerImage;
    f.globals.uploadComposerImage = options => {
      const key = JSON.stringify([options.ownerId, options.bucket, options.uri]);
      uploads.push({ uri: options.uri, assetId: options.attempts.get(key) });
      return upload(options);
    };
    await f.save(); const original = f.globals.liveEventAttempt.current;
    assert(original?.pendingCover?.assetId);
    await f.save();
    assert.deepEqual(uploads, Array.from({ length: 2 }, () => ({ uri: original.pendingCover.uri, assetId: original.pendingCover.assetId })));
    assert.equal(f.globals.liveEventAttempt.current, original);
    assert.equal(f.effects.some(item => item[0] === 'CoverImageUrl' && item[1] !== original.pendingCover.uri), false);
    assert.equal(f.effects.some(item => ['navigate', 'allowExit'].includes(item[0])), false);
  });
  for (const kind of ['post', 'service']) await test(`${kind}: partial image batch resumes only missing images and retains IDs in order`, async () => {
    const f = fixture(kind, { media: true }); const uploads = []; let failed = false, payload;
    const uris = ['file:///one.jpg', 'file:///two.jpg', 'file:///three.jpg'];
    const upload = async (_user, uri) => {
      uploads.push(uri); if (uri === uris[1] && !failed) { failed = true; throw new Error('upload interrupted'); }
      return { id: uri + '-id', path: uri + '-path', url: uri + '-url' };
    };
    if (kind === 'post') {
      f.globals.mediaAttachments = uris; f.globals.uploadSupabasePostImageAsset = upload;
      f.globals.createLivePost = async value => { payload = value; return 'created-a'; };
    } else {
      f.globals.profileImageUrl = ''; f.globals.coverImageUrl = ''; f.globals.galleryUrls = uris;
      f.globals.uploadSupabaseServiceImage = upload;
      f.globals.createLiveServiceProfile = async value => { payload = value; return { id: 'created-a' }; };
    }
    await f.save(); assert.equal(payload, undefined); assert.equal(f.globals.uploadedImages.current.size, 1);
    await f.save(); assert.deepEqual(uploads, [uris[0], uris[1], uris[1], uris[2]]);
    assert.deepEqual(Array.from(payload[kind === 'post' ? 'mediaAssetIds' : 'galleryMediaAssetIds']), uris.map(uri => uri + '-id'));
  });
  await test('Upload cache rejects stale hits/results and does not cache failures', async () => {
    const { reuseDraftUpload } = loadSource(root + 'lib/media/draftUploadCache.ts');
    const cache = new Map(); let current = true;
    await assert.rejects(reuseDraftUpload(cache, 'one', fail, () => current)); assert.equal(cache.size, 0);
    await assert.rejects(reuseDraftUpload(cache, 'one', async () => { current = false; return { id: 'one' }; }, () => current));
    assert.equal(cache.size, 0); cache.set('one', { id: 'one' });
    await assert.rejects(reuseDraftUpload(cache, 'one', fail, () => current));
  });
  await test('Changed image uses a new asset; same URI in another form/account has a separate cache', async () => {
    const a = fixture('event', { media: true, create: fail }); await a.save();
    a.globals.coverImageUrl = 'file:///replacement.jpg'; await a.save(); assert.equal(a.calls.filter(c => c === 'upload').length, 2);
    const b = fixture('event', { media: true, create: fail }); await b.save(); assert.equal(b.calls.filter(c => c === 'upload').length, 1);
    assert.notEqual(a.globals.uploadedImages.current, b.globals.uploadedImages.current);
  });
  for (const count of [0, 1, 2]) await test(`Story submit accepts exactly one image: ${count}`, async () => {
    const f = fixture('story'); f.globals.mediaAttachments = Array.from({ length: count }, (_, i) => `file:///${i}.jpg`);
    assert.equal(expression('story', 'canSubmit', f.globals), count === 1);
    await f.save(); assert.equal(f.calls.includes('create'), count === 1);
  });
  for (const kind of ['post', 'story']) await test(`${kind}: picker enforces its own limit even if platform returns extra files`, async () => {
    const f = fixture(kind); f.globals.mediaAttachments = []; let options, images;
    f.globals.pickImageUris = async value => { options = value; return Array.from({ length: 9 }, (_, i) => `file:///${i}.jpg`); };
    f.globals.setMediaAttachments = updater => { images = updater([]); };
    await expression(kind, 'pickMedia', f.globals, true)();
    const limit = kind === 'story' ? 1 : 6;
    assert.equal(options.selectionLimit, limit); assert.equal(options.allowsMultipleSelection, kind === 'post'); assert.equal(images.length, limit);
  });
  await test('Story camera and picker stop at one; removing it permits another choice', async () => {
    const f = fixture('story'); await expression('story', 'takePhoto', f.globals, true)(); await expression('story', 'pickMedia', f.globals, true)();
    assert.equal(f.calls.includes('pick'), false); f.globals.mediaAttachments = [];
    await expression('story', 'takePhoto', f.globals, true)(); assert.equal(f.calls.filter(c => c === 'pick').length, 1);
  });
  const { PublishedContentReadError } = loadSource(root + 'lib/api/publicationResult.ts');
  for (const outcome of ['hydrate-reject', 'hydrate-empty', 'success', 'insert-reject', 'missing-id']) await test(`Event API ${outcome}: preserve acknowledged ID only`, async () => {
    let hydrated = 0; const insertError = new Error('insert unavailable');
    const chain = { insert: () => chain, select: () => chain, eq: () => chain, is: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: outcome === 'missing-id' ? {} : { id: EVENT_ID, organizer_id: EVENT_OWNER, title: 'Fixture event', starts_at: '2030-09-01T12:00:00Z', status: 'pending', deleted_at: null }, error: outcome === 'insert-reject' ? insertError : null }) };
    const create = eventApi({ isSupabaseAuthEnabled: () => true, getCurrentUserId: async () => 'a', supabase: { from: () => chain }, PublishedContentReadError,
      mapEventRows: async (_rows, options) => { assert.equal(options.account.userId, EVENT_OWNER); hydrated++; if (outcome === 'hydrate-reject') throw new Error('read unavailable'); return outcome === 'hydrate-empty' ? [] : [{ id: EVENT_ID }]; },
    });
    if (outcome === 'success') assert.equal((await create({})).id, EVENT_ID);
    else await assert.rejects(create({}), error => outcome.startsWith('hydrate') ? error instanceof PublishedContentReadError && error.contentId === EVENT_ID : !(error instanceof PublishedContentReadError));
    assert.equal(hydrated, ['missing-id', 'insert-reject'].includes(outcome) ? 0 : 1);
  });
  await test('Event UI opens acknowledged API ID when enrichment failed; stale accounts remain inert', async () => {
    for (const stale of [false, true]) {
      const f = fixture('event');
      f.globals.createLiveEvent = async () => { f.calls.push('create'); if (stale) f.stale(); throw new f.globals.PublishedContentReadError('created-a'); };
      await f.save(); if (stale) assert.equal(f.effects.some(c => ['navigate', 'alert', 'allowExit'].includes(c[0])), false); else assertSaved(f, 'event', false);
    }
  });
  await test('All new publication/limit copy has Sorani translations', async () => {
    const { soraniManualTranslations: dictionary } = loadSource(root + 'lib/i18n/soraniManual.ts');
    for (const file of ['create-post', 'create-event', 'create-question', 'create-service-profile']) {
      const source = fs.readFileSync(root + `app/${file}.tsx`, 'utf8');
      for (const match of source.matchAll(/"([^"\n]*(?:may have been saved|Could not confirm publication|One photo per story|Keep one photo)[^"\n]*)"/g)) {
        assert.ok(dictionary[match[1]], match[1]); assert.match(dictionary[match[1]], /[\u0600-\u06ff]/);
      }
    }
  });
  await test('Story publish button has an explicit Sorani label', async () => {
    assert.equal(loadSource(root + 'lib/i18n/soraniManual.ts').soraniManualTranslations.Story, '\u0686\u06cc\u0631\u06c6\u06a9');
  });
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', checks: results.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
