const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, A, B } = require('./composer-image-upload-recovery-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const targets = [
  ['event', 'event-media', undefined], ['logo', 'service-media', 'logo'],
  ['cover', 'service-media', 'cover'], ['gallery', 'service-media', 'gallery'],
];
const count = (form, name) => form.calls.filter(x => x === name).length;
const savedEffects = form => form.effects.filter(x => ['cache', 'navigate', 'allowExit'].includes(x[0]));
async function main() {
  for (const [label, bucket, slot] of targets) {
    await test(`${label}: stable identity precedes async work and signing is not required`, async () => {
      const f = fixture(bucket);
      f.state.hook = async phase => { if (phase === 'capture') assert.equal(f.attempts.size, 1); };
      const first = await f.run({ slot }), second = await f.run({ slot });
      assert.equal(first.id, second.id); assert.equal(first.url, '');
      assert.equal(first.path, `${A}/composer-${first.id}.jpg`);
      assert.equal(f.assets.get(first.id).bucket, bucket);
      for (const phase of ['decode', 'file-before', 'metadata-before']) assert.equal(f.count(phase), 1);
    });
    for (const phase of ['file-ack', 'metadata-ack']) for (const offline of [false, true]) {
      await test(`${label}: lost ${phase}, ${offline ? 'offline then warm retry' : 'immediate reconciliation'}`, async () => {
        const f = fixture(bucket); let failed = false;
        f.state.hook = async name => {
          if (name === phase) failed = true;
          if (name === phase || (offline && failed)) throw new Error('offline');
        };
        if (offline) await assert.rejects(f.run({ slot }), /offline/); else await f.run({ slot });
        const id = [...f.attempts.values()][0]; f.state.hook = async () => {};
        assert.equal((await f.run({ slot })).id, id);
        assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
        for (const step of ['decode', 'file-before', 'metadata-before']) assert.equal(f.count(step), 1);
      });
    }
    for (const field of ['status', 'deleted_at', 'storage_path', 'bucket']) {
      await test(`${label}: changed ${field} fails closed`, async () => {
        const f = fixture(bucket), image = await f.run({ slot });
        f.assets.get(image.id)[field] = 'changed'; await assert.rejects(f.run({ slot }));
        assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
      });
    }
  }
  for (const invalid of [{ bucket: 'service-media' }, { bucket: 'service-media', slot: 'profile' },
    { bucket: 'event-media', slot: 'cover' }, { bucket: 'post-media', slot: 'logo' }, { bucket: 'untrusted-media' }]) {
    await test(`Invalid target ${JSON.stringify(invalid)} allocates and uploads nothing`, async () => {
      const f = fixture(); await assert.rejects(f.run(invalid)); assert.equal(f.attempts.size, 0); assert.deepEqual(f.calls, []);
    });
  }
  await test('The same URI in three service slots remains distinct; gallery identity is not an index', async () => {
    const f = fixture('service-media'); const ids = [];
    for (const slot of ['logo', 'cover', 'gallery']) ids.push((await f.run({ slot })).id);
    assert.equal(new Set(ids).size, 3); assert.equal((await f.run({ slot: 'gallery' })).id, ids[2]);
    assert.equal(f.count('file-before'), 3);
  });
  await test('Post and story mounted-draft keys retain their existing format', async () => {
    for (const bucket of ['post-media', 'story-media']) {
      const f = fixture(bucket); f.attempts.set(JSON.stringify([A, bucket, 'file:///photo.jpg']), B);
      assert.equal((await f.run()).id, B); assert.equal(f.attempts.size, 1);
    }
  });
  for (const kind of ['event', 'service']) for (const phase of ['file-ack', 'metadata-ack']) {
    await test(`${kind}: submit retries uncertain ${phase} with original draft and no leaked transport error`, async () => {
      const f = fixture(), form = f.form(kind); let offline = false;
      f.state.hook = async name => { if (name === phase) offline = true; if (offline) throw new Error('secret token=DO_NOT_SHOW'); };
      await form.save(); assert.equal(count(form, 'create'), 0); assert.equal(savedEffects(form).length, 0);
      assert.equal(form.globals.submitPending.current, false); assert.doesNotMatch(JSON.stringify(form.effects), /DO_NOT_SHOW/);
      assert.equal(form.globals.coverImageUrl, 'file:///cover.jpg'); assert.equal(form.globals.description, 'My unsent event description');
      f.state.hook = async () => {}; await form.save();
      const images = kind === 'event' ? 1 : 3;
      assert.equal(count(form, 'create'), 1); assert.equal(f.objects.size, images); assert.equal(f.assets.size, images);
      assert.equal(f.count('file-before'), images); assert.equal(f.count('metadata-before'), images);
    });
  }
  for (const kind of ['event', 'service']) for (const mode of ['account', 'unmount']) {
    for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-ack', 'metadata-ack']) {
      await test(`${kind}: ${mode} departure during ${phase} prevents publication and late UI effects`, async () => {
        const f = fixture(), form = f.form(kind); let before;
        f.state.hook = async name => {
          if (name !== phase || before !== undefined) return;
          before = form.effects.length; form.stale();
          if (mode === 'account') f.state.owner = B; else f.state.mounted = false;
        };
        await form.save(); assert.equal(count(form, 'create'), 0); assert.equal(form.effects.length, before);
        assert.equal(form.globals.submitPending.current, false);
        for (const asset of f.assets.values()) assert.equal(asset.owner_id, A);
      });
    }
  }
  for (const index of [1, 2, 3, 4]) {
    await test(`Service: partial image ${index} failure resumes without reuploading earlier slots`, async () => {
      const f = fixture(), form = f.form('service'); let payload;
      form.globals.galleryUrls = ['file:///one.jpg', 'file:///two.jpg'];
      form.globals.createLiveServiceProfile = async value => { payload = value; return { id: 'created-a' }; };
      f.state.hook = async phase => { if (phase === 'decode' && f.count('decode') === index) throw new Error('offline'); };
      await form.save(); assert.equal(f.assets.size, index - 1); assert.equal(payload, undefined);
      f.state.hook = async () => {}; await form.save();
      assert.equal(f.objects.size, 4); assert.equal(f.count('file-before'), 4); assert.equal(f.count('metadata-before'), 4);
      assert.equal(f.assets.get(payload.profileMediaAssetId).storage_path.includes('composer-'), true);
      assert.notEqual(payload.profileMediaAssetId, payload.coverMediaAssetId);
      assert.equal(payload.galleryMediaAssetIds.length, 2);
      assert.deepEqual(Array.from(form.globals.galleryUrls), ['file:///one.jpg', 'file:///two.jpg']);
    });
  }
  await test('Service: submitted gallery keeps its original order and slot isolation across uncertain retries', async () => {
    const f = fixture(), form = f.form('service'); let payload;
    const uris = ['file:///shared.jpg', 'file:///two.jpg'];
    form.globals.profileImageUrl = uris[0]; form.globals.coverImageUrl = uris[0]; form.globals.galleryUrls = uris;
    form.globals.createLiveServiceProfile = async value => { payload = value; throw new Error('unknown publication'); };
    await form.save(); const original = Array.from(payload.galleryMediaAssetIds);
    assert.equal(new Set([payload.profileMediaAssetId, payload.coverMediaAssetId, ...original]).size, 4);
    assert.equal(payload.profileImageUrl, undefined); assert.equal(payload.coverImageUrl, undefined);
    assert.deepEqual(Array.from(payload.galleryImageUrls), ['', '']);
    form.globals.galleryUrls = [uris[1]]; await form.save(); assert.deepEqual(Array.from(payload.galleryMediaAssetIds), original);
    form.globals.galleryUrls = [uris[1], uris[0]]; await form.save(); assert.deepEqual(Array.from(payload.galleryMediaAssetIds), original);
    assert.equal(f.count('file-before'), 4); assert.equal(f.count('metadata-before'), 4);
    assert.equal(count(form, 'read'), 0); assert.equal(savedEffects(form).length, 0);
    assert.match(form.effects.find(x => x[0] === 'alert')[1][1], /Check your services before creating it again/);
  });
  await test('Event: payload references uploaded asset with no signed URL dependency', async () => {
    const f = fixture(), form = f.form('event'); let payload;
    form.globals.createLiveEvent = async value => { payload = value; return { id: 'created-a' }; };
    await form.save(); assert.equal(f.assets.has(payload.coverMediaAssetId), true); assert.ok(!payload.coverImageUrl);
    assert.equal(form.effects.filter(x => x[0] === 'navigate').length, 1);
  });
  for (const kind of ['event', 'service']) {
    await test(`${kind}: optional photos absent means no upload`, async () => {
      const f = fixture(), form = f.form(kind, { media: false }); await form.save();
      assert.equal(f.calls.length, 0); assert.equal(count(form, 'create'), 1);
    });
    for (const mode of ['local', 'legacy']) await test(`${kind}: ${mode} keeps original photo references and skips Supabase`, async () => {
      const f = fixture(), form = f.form(kind, { local: mode === 'local' });
      form.globals.isSupabaseAuthEnabled = () => false; let payload;
      form.globals.uploadImageReference = async uri => { assert.equal(uri, 'file:///cover.jpg'); return 'https://example.test/cover.jpg'; };
      if (kind === 'service') {
        form.globals[mode === 'local' ? 'prependLocalServiceProvider' : 'createLiveServiceProfile'] = async value => { payload = value; return { id: 'created-a' }; };
        form.globals.fetchLiveServiceProvider = async () => { throw new Error('Unexpected Supabase read'); };
      } else form.globals[mode === 'local' ? 'prependLocalEvent' : 'createLiveEvent'] = async value => { payload = value; return { id: 'created-a' }; };
      await form.save(); assert.equal(f.calls.length, 0); assert.equal(form.effects.filter(x => x[0] === 'navigate').length, 1);
      if (kind === 'service') assert.deepEqual(Array.from(payload[mode === 'local' ? 'gallery' : 'galleryImageUrls']), ['file:///gallery.jpg']);
      else assert.equal(payload[mode === 'local' ? 'cover' : 'coverImageUrl'], mode === 'local' ? 'file:///cover.jpg' : 'https://example.test/cover.jpg');
    });
  }
  await test('Service: excessive gallery count blocks both uploads and create', async () => {
    const f = fixture(), form = f.form('service'); form.globals.galleryUrls = Array.from({ length: 9 }, (_, i) => `file:///${i}.jpg`);
    await form.save(); assert.equal(f.calls.length, 0); assert.equal(count(form, 'create'), 0);
  });
  for (const platform of ['web', 'ios', 'android']) {
    await test(`Service ${platform}: only hydrated images enter cache after confirmed create`, async () => {
      const f = fixture(), form = f.form('service'); form.globals.Platform.OS = platform; const order = [];
      const hydrated = { id: 'created-a', profileImage: 'signed-logo', coverImage: 'signed-cover', gallery: ['signed-one', 'signed-two'] };
      form.globals.createLiveServiceProfile = async () => { order.push('create'); return { id: 'created-a', profileImage: '', gallery: [] }; };
      form.globals.fetchLiveServiceProvider = async id => { order.push('read'); assert.equal(id, hydrated.id); return hydrated; };
      await form.save(); assert.deepEqual(order, ['create', 'read']);
      const cache = form.effects.filter(x => x[0] === 'cache'); assert.equal(cache.length, 2);
      assert.equal(cache[0][1][1], hydrated); assert.equal(cache[1][1][1]([])[0], hydrated);
      assert.deepEqual(Object.keys(form.effects.find(x => x[0] === 'navigate')[1].params), ['providerId']);
    });
    await test(`Service ${platform}: failed display read after confirmed create opens ID without another write`, async () => {
      const f = fixture(), form = f.form('service', { read: async () => { throw new Error('secret signer error'); } }); form.globals.Platform.OS = platform;
      await form.save(); assert.equal(count(form, 'create'), 1); assert.equal(count(form, 'read'), 1);
      assert.equal(form.effects.filter(x => ['cache', 'alert'].includes(x[0])).length, 0);
      const route = form.effects.find(x => x[0] === 'navigate')[1]; assert.equal(route.pathname, '/service-profile');
      assert.deepEqual(Object.keys(route.params), ['providerId']); assert.equal(route.params.providerId, 'created-a');
    });
  }
  for (const failure of [false, true]) await test(`Service: late ${failure ? 'failed' : 'successful'} hydration after account departure is ignored`, async () => {
    const f = fixture(); let form, before;
    form = f.form('service', { read: async () => { before = form.effects.length; form.stale(); if (failure) throw new Error('offline'); } });
    await form.save(); assert.equal(count(form, 'create'), 1); assert.equal(form.effects.length, before); assert.equal(savedEffects(form).length, 0);
  });
  await test('Event/service wiring uses mounted attempts, slot references and existing API contracts', async () => {
    const root = 'rork-2026-main/expo/';
    for (const name of ['event', 'service-profile']) {
      const source = fs.readFileSync(root + `app/create-${name}.tsx`, 'utf8');
      assert.match(source, /uploadAttempts = useRef\(new Map<string, string>\(\)\)/);
      assert.doesNotMatch(source, /uploadSupabaseEventImage|uploadSupabaseServiceImage/);
      assert.ok(source.includes('Could not confirm photo upload. Try again with the same photos. Your draft is still here.'));
    }
    const eventApi = fs.readFileSync(root + 'lib/api/events.ts', 'utf8');
    assert.ok(eventApi.includes('cover_image_url: payload.coverMediaAssetId ? null : payload.coverImageUrl ?? null'));
    assert.ok(eventApi.includes('cover_media_asset_id: payload.coverMediaAssetId ?? null'));
    const serviceApi = fs.readFileSync(root + 'lib/api/services.ts', 'utf8');
    for (const field of ['profile', 'cover', 'gallery']) assert.ok(serviceApi.includes(`p_${field}_media_asset_id`));
  });
  const languageRoot = 'rork-2026-main/expo/lib/i18n/';
  const legacy = loadSource(languageRoot + 'soraniLegacy.generated.ts');
  const manual = loadSource(languageRoot + 'soraniManual.ts');
  const dynamic = loadSource(languageRoot + 'soraniDynamic.ts', { imports: { './soraniLegacy.generated': legacy, './soraniManual': manual } });
  const i18n = loadSource(languageRoot + 'index.ts', { imports: {
    './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
    '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual, '@/lib/i18n/soraniDynamic': dynamic,
    // These assertions cover translation; date/number formatting has its own runtime suite.
    '@/lib/i18n/formatters': {
      createAppDateFormatter() { throw Error('Unexpected date formatting in event translation'); },
      createAppNumberFormatter() { throw Error('Unexpected number formatting in event translation'); },
    },
  } });
  for (const count of [0, 1, 49]) await test(`Sorani event ${count} remaining places uses specific translation before generic counter`, async () => {
    const source = `${count} ${count === 1 ? 'spot' : 'spots'} left`;
    assert.equal(i18n.translateTextNode(source, 'ckb', true), `${count} \u0634\u0648\u06ce\u0646 \u0645\u0627\u0648\u06d5`);
    assert.equal(i18n.translateTextNode(source, 'en', true), source);
  });
  const failures = results.filter(x => x.status === 'FAIL');
  console.log(JSON.stringify({ check: 'event-service-upload-recovery', checks: results.length, passed: results.length - failures.length, failed: failures.length, results }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
