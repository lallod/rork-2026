const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture: creationFixture, expression } = require('./creation-draft-safety-check.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { loadPrivateLocalStore } = require('./lib/draft-encryption-fixture.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function fixture(kind = 'event', options = {}) {
  const f = creationFixture(kind, options), g = f.globals;
  const owner = kind === 'event' ? g.eventImages : g.serviceImages;
  for (const name of ['CoverImageUrl', 'ProfileImageUrl', 'GalleryUrls']) {
    const key = name[0].toLowerCase() + name.slice(1);
    g['set' + name] = value => {
      g[key] = typeof value === 'function' ? value(g[key]) : value;
      f.effects.push([name, g[key]]);
    };
  }
  g.pickImageUris = async config => {
    f.calls.push('pick'); const uris = options.uris ?? ['blob:new-image'];
    config.lease?.adopt(uris, ['blob:original']); await options.pick?.();
    return options.cancel === true ? [] : uris;
  };
  const visible = () => kind === 'event' ? [g.coverImageUrl.trim()] : [g.profileImageUrl.trim(), g.coverImageUrl.trim(), ...g.galleryUrls];
  return { ...f, owner, visible,
    pick: (target = 'cover') => expression(kind, kind === 'event' ? 'pickCoverImage' : 'pickProviderImage', g, true)(target),
    commit: () => owner.reconcile(visible(), owner.version),
  };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const [kind, target] of [['event', 'cover'], ['service', 'profile'], ['service', 'cover'], ['service', 'gallery']]) {
    await test(`${kind}/${target}: abandoned new image releases its private result`, async () => {
      const f = fixture(kind); await f.pick(target); f.commit(); assert.deepEqual(f.releasedImages, []);
      f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: late picker result after departure has no UI effects`, async () => {
      const gate = deferred(), f = fixture(kind, { pick: () => gate.promise });
      const pending = f.pick(target); await tick(); f.stale(); const before = f.effects.length;
      gate.resolve(); await pending; assert.equal(f.effects.length, before);
      assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: inactive preview owner rejects results even with a current account`, async () => {
      const gate = deferred(), f = fixture(kind, { pick: () => gate.promise });
      const pending = f.pick(target); await tick(); f.owner.release(); gate.resolve(); await pending;
      assert.equal(f.visible().includes('blob:new-image'), false); assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: cancelled picker keeps existing selections`, async () => {
      const f = fixture(kind, { media: true, cancel: true }), before = f.visible();
      await f.pick(target); f.commit(); assert.deepEqual(f.visible(), before);
      f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: thrown picker releases adopted scratch and restores lock`, async () => {
      const f = fixture(kind, { pick: () => { throw Error('picker interrupted'); } });
      await assert.rejects(f.pick(target), /interrupted/); assert.equal(f.globals.pickerPending.current, false);
      f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: over-limit results release only unused images`, async () => {
      const uris = Array.from({ length: 10 }, (_, i) => `blob:photo-${i}`), f = fixture(kind, { uris });
      await f.pick(target); f.commit(); const limit = target === 'gallery' ? 8 : 1;
      assert.deepEqual(f.visible().filter(Boolean), uris.slice(0, limit));
      assert.deepEqual(f.releasedImages, uris.slice(limit)); f.stale();
      assert.equal(f.releasedImages.length, 10); assert.equal(new Set(f.releasedImages).size, 10);
    });
    await test(`${kind}/${target}: committed removal cleans once and never deletes an old URL`, async () => {
      const f = fixture(kind); await f.pick(target); f.commit();
      if (kind === 'event') expression(kind, 'clearCoverImage', f.globals, true)();
      else if (target === 'gallery') f.globals.setGalleryUrls([]);
      else f.globals[target === 'profile' ? 'setProfileImageUrl' : 'setCoverImageUrl']('https://example.test/existing.jpg');
      assert.deepEqual(f.releasedImages, []); f.commit(); f.stale();
      assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: pending picker blocks same-render double selection and submit`, async () => {
      const gate = deferred(), f = fixture(kind, { pick: () => gate.promise });
      const pending = f.pick(target); await f.pick(target); await f.save();
      assert.deepEqual(f.calls, ['pick']); gate.resolve(); await pending; f.stale();
      assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}/${target}: returned original is not owned for deletion`, async () => {
      const f = fixture(kind, { uris: ['blob:original'] }); await f.pick(target); f.commit(); f.stale();
      assert.deepEqual(f.releasedImages, []);
    });
  }
  for (const kind of ['event', 'service']) {
    const upload = kind === 'event' ? 'upload' : 'upload-cover';
    for (const phase of [upload, 'create', kind === 'event' ? 'cancel' : 'read']) {
      await test(`${kind}: departure during ${phase} keeps source until the operation settles`, async () => {
        const gate = deferred(), f = fixture(kind, { [phase]: () => gate.promise }); await f.pick(); f.commit();
        const pending = f.save(); await tick(); assert.ok(f.calls.includes(phase)); f.stale();
        assert.deepEqual(f.releasedImages, []); const before = f.effects.length; gate.resolve(); await pending;
        assert.equal(f.effects.length, before); assert.deepEqual(f.releasedImages, ['blob:new-image']);
      });
    }
    for (const phase of [upload, 'create']) {
      await test(`${kind}: failed ${phase} keeps preview and cached uploads for retry`, async () => {
        let failed = true;
        const f = fixture(kind, { [phase]: () => { if (failed) throw Error('lost response'); } });
        await f.pick(); f.commit(); await f.save(); assert.deepEqual(f.releasedImages, []);
        assert.equal(f.effects.some(([name]) => name === 'navigate'), false);
        failed = false; await f.save(); assert.ok(f.effects.some(([name]) => name === 'navigate'));
        if (phase === 'create') assert.equal(f.calls.filter(name => name === upload).length, 1);
        f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
      });
    }
    await test(`${kind}: failed validation starts no reader or upload`, async () => {
      const f = fixture(kind); await f.pick(); f.globals[kind === 'event' ? 'title' : 'businessName'] = '';
      await f.save(); assert.deepEqual(f.calls, ['pick']); f.stale();
      assert.deepEqual(f.releasedImages, ['blob:new-image']);
    });
    await test(`${kind}: current hook wiring observes every image slot and the account`, () => {
      const file = `rork-2026-main/expo/app/create-${kind === 'event' ? 'event' : 'service-profile'}.tsx`;
      const { node, source } = variableInitializer(file, `${kind}Images`);
      assert.equal(node.expression.getText(source), 'usePickedImageDraft');
      assert.equal(node.arguments[1].getText(source), 'account');
      const uris = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'selection.ts', { globals: {
        coverImageUrl: ' blob:cover ', profileImageUrl: ' blob:logo ', galleryUrls: ['blob:one', 'blob:two'],
      } });
      assert.deepEqual(Array.from(uris), kind === 'event' ? ['blob:cover'] : ['blob:logo', 'blob:cover', 'blob:one', 'blob:two']);
    });
  }
  await test('Service: all queued image slots retain readers when leaving during the first upload', async () => {
    const gate = deferred(), options = { 'upload-logo': () => gate.promise }, f = fixture('service', options);
    for (const slot of ['profile', 'cover', 'gallery']) { options.uris = [`blob:${slot}`]; await f.pick(slot); }
    f.commit(); const pending = f.save(); await tick(); f.stale(); assert.deepEqual(f.releasedImages, []);
    gate.resolve(); await pending; assert.deepEqual(f.releasedImages.sort(), ['blob:cover', 'blob:gallery', 'blob:profile']);
    assert.equal(f.calls.includes('upload-cover'), false); assert.equal(f.calls.includes('create'), false);
  });
  await test('Service: one selected image shared across slots survives until its last visible reference', async () => {
    const f = fixture('service'); await f.pick('profile');
    f.globals.coverImageUrl = f.globals.profileImageUrl; f.globals.galleryUrls = [f.globals.profileImageUrl]; f.commit();
    f.globals.profileImageUrl = ''; f.commit(); f.globals.coverImageUrl = ''; f.commit(); assert.deepEqual(f.releasedImages, []);
    f.globals.galleryUrls = []; f.commit(); f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
  });
  await test('Service: two independent picker roots claiming the same path are conservatively preserved', async () => {
    const f = fixture('service'); await f.pick('profile'); await f.pick('cover'); f.commit(); f.stale();
    assert.deepEqual(f.releasedImages, []);
  });
  for (const kind of ['event', 'service']) await test(`${kind}: replacing a selected cover releases only the previous scratch`, async () => {
    const options = {}, f = fixture(kind, options); await f.pick(); f.commit();
    options.uris = ['blob:replacement']; await f.pick(); assert.deepEqual(f.releasedImages, []); f.commit();
    assert.deepEqual(f.releasedImages, ['blob:new-image']); f.stale();
    assert.deepEqual(f.releasedImages, ['blob:new-image', 'blob:replacement']);
  });
  for (const failure of [false, true]) await test(`Service: actual local ${failure ? 'lost acknowledgement' : 'save'} preserves all persisted image slots`, async () => {
    const options = { local: true }, f = fixture('service', options), records = new Map();
    const local = loadPrivateLocalStore('rork-2026-main/expo/lib/services/localServices.ts', { imports: {
      '@react-native-async-storage/async-storage': { default: { getItem: async key => records.get(key) ?? null,
        setItem: async (key, value) => { records.set(key, value); if (failure) throw Error('lost acknowledgement'); } } },
      '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
      '@/constants/serviceCategories': { serviceCategories: [{ id: 'wellness' }] },
      '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    } });
    f.globals.prependLocalServiceProvider = local.prependLocalServiceProvider;
    f.globals.fetchLocalServiceProviders = local.fetchLocalServiceProviders;
    for (const slot of ['profile', 'cover', 'gallery']) { options.uris = [`blob:${slot}`]; await f.pick(slot); }
    await f.save(); f.stale(); assert.deepEqual(f.releasedImages, []);
    const [saved] = await local.fetchLocalServiceProviders();
    assert.equal(saved.profileImage, 'blob:profile'); assert.equal(saved.coverImage, 'blob:cover');
    assert.deepEqual(Array.from(saved.gallery), ['blob:gallery']);
    assert.equal(f.effects.some(([name]) => name === 'navigate'), !failure);
  });
  for (const kind of ['event', 'service']) await test(`${kind}: legacy publication preserves any original local references before awaiting the write`, async () => {
    const gate = deferred(), f = fixture(kind, { create: () => gate.promise }); f.globals.isSupabaseAuthEnabled = () => false;
    f.globals.uploadImageReference = async uri => uri; await f.pick(); const pending = f.save(); await tick();
    assert.ok(f.calls.includes('create')); f.stale(); gate.resolve(); await pending; assert.deepEqual(f.releasedImages, []);
  });
  for (const stage of ['prepare', 'journal', 'create']) await test(`Event: local ${stage} departure protects the read or possibly persisted reference`, async () => {
    const gate = deferred(), f = fixture('event', { local: true }); await f.pick(); f.commit();
    f.globals.prepareLocalEventCover = async uri => { if (stage === 'prepare') await gate.promise; return uri; };
    f.globals.retainLocalEventRecovery = async () => { f.calls.push('journal'); if (stage === 'journal') await gate.promise; };
    f.globals.prependLocalEvent = async () => { f.calls.push('create'); if (stage === 'create') await gate.promise; };
    const pending = f.save(); await tick(); f.stale(); assert.deepEqual(f.releasedImages, []);
    gate.resolve(); await pending;
    assert.deepEqual(f.releasedImages, stage === 'prepare' ? ['blob:new-image'] : []);
  });
  await test('Event: failed local cover preparation keeps preview for another attempt', async () => {
    const f = fixture('event', { local: true }); await f.pick();
    f.globals.prepareLocalEventCover = async () => { throw Error('conversion failed'); }; await f.save();
    assert.deepEqual(f.releasedImages, []); assert.equal(f.globals.localEventAttempt.current, undefined);
    assert.equal(f.calls.includes('create'), false); f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
  });
  for (const platform of ['web', 'ios']) await test(`Event ${platform}: durable cover and actual recovery survive picker scratch release`, async () => {
    const f = fixture('event', { local: true }), store = require('./local-event-recovery-check.cjs').fixture(platform);
    const native = require('./native-event-cover-check.cjs').fixture();
    const cover = 'data:image/jpeg;base64,/9j/AQID';
    f.globals.prepareLocalEventCover = platform === 'ios' ? native.prepareLocalEventCover : async () => cover;
    f.globals.retainLocalEventRecovery = store.api.retainLocalEventRecovery;
    f.globals.prependLocalEvent = async event => { await store.events.prependLocalEvent(event); throw Error('lost acknowledgement'); };
    await f.pick(); await f.save(); f.commit(); f.stale(); assert.deepEqual(f.releasedImages, ['blob:new-image']);
    store.reload(); const restored = await store.api.readLocalEventRecovery('a'); assert.ok(restored);
    if (platform === 'ios') assert.ok(native.files.has(restored.event.cover)); else assert.equal(restored.event.cover, cover);
    await store.api.clearLocalEventRecovery('a', restored.event);
    assert.equal((await store.events.fetchLocalEvent(restored.event.id)).cover, restored.event.cover);
    if (platform === 'ios') assert.ok(native.files.has(restored.event.cover));
  });
  await test('Event: restored unknown cover is not adopted for cleanup or republished during status check', async () => {
    const f = fixture('event', { local: true });
    f.globals.localEventAttempt.current = { id: 'saved-event', organizerId: 'a', cover: 'file:///documents/saved.jpg' };
    f.globals.coverImageUrl = 'file:///documents/saved.jpg'; await f.save(); f.stale();
    assert.deepEqual(f.releasedImages, []); assert.equal(f.calls.includes('create'), false);
    assert.ok(f.effects.some(([name]) => name === 'navigate'));
  });
  const result = { check: 'event-service-image-ownership', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  if (process.argv.includes('--baseline')) fs.writeFileSync('docs/verification/event-service-image-baseline-2026-09-28.json', JSON.stringify(result, null, 2) + '\n');
  if (process.argv.includes('--evidence')) fs.writeFileSync('docs/verification/event-service-image-ownership-2026-09-28.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.total !== result.passed) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
