const assert = require('node:assert/strict');
const { loadLocalFeedStore } = require('./lib/draft-encryption-fixture.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { fixture: creationFixture, expression } = require('./creation-draft-safety-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function fixture(kind = 'post', options = {}) {
  const f = creationFixture(kind, options), g = f.globals;
  g.currentUser.premium = false;
  g.mediaAttachments = [];
  g.setMediaAttachments = update => { g.mediaAttachments = typeof update === 'function' ? Array.from(update(g.mediaAttachments)) : update; };
  const pick = async (config, camera) => {
    f.calls.push('pick');
    const uris = options.uris ?? [camera ? 'blob:camera' : 'blob:photo'];
    config.lease?.adopt(uris, ['blob:original']);
    await options.pick?.();
    return options.cancel ? (camera ? null : []) : camera ? uris[0] : uris;
  };
  g.pickImageUris = config => pick(config, false);
  g.takeImageUri = config => pick(config, true);
  return { ...f, pick: (camera = false) => expression(kind, camera ? 'takePhoto' : 'pickMedia', g, true)(),
    commit: () => g.composerImages.reconcile(g.mediaAttachments, g.composerImages.version),
    remove: () => { g.mediaAttachments = []; g.composerImages.reconcile([], g.composerImages.version); },
  };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

async function main() {
  for (const camera of [false, true]) await test(`${camera ? 'Camera' : 'Library'}: abandoned composer releases its private result`, async () => {
    const f = fixture(); await f.pick(camera); f.commit(); assert.deepEqual(f.releasedImages, []);
    f.stale(); assert.deepEqual(f.releasedImages, [camera ? 'blob:camera' : 'blob:photo']);
  });
  for (const kind of ['post', 'story']) {
    for (const camera of [false, true]) {
      await test(`${kind}/${camera ? 'camera' : 'library'}: late selection after account departure is released`, async () => {
        const gate = deferred(), f = fixture(kind, { pick: () => gate.promise });
        const pending = f.pick(camera); await tick(); f.stale(); gate.resolve(); await pending;
        assert.deepEqual(f.globals.mediaAttachments, []);
        assert.deepEqual(f.releasedImages, [camera ? 'blob:camera' : 'blob:photo']);
      });
      await test(`${kind}/${camera ? 'camera' : 'library'}: cancellation releases unused results`, async () => {
        const f = fixture(kind, { cancel: true }); await f.pick(camera); f.commit();
        assert.deepEqual(f.globals.mediaAttachments, []);
        assert.deepEqual(f.releasedImages, [camera ? 'blob:camera' : 'blob:photo']);
      });
    }
    await test(`${kind}: committed removal releases the preview exactly once`, async () => {
      const f = fixture(kind); await f.pick(); f.commit();
      f.globals.mediaAttachments = []; assert.deepEqual(f.releasedImages, []);
      f.commit(); f.stale(); assert.deepEqual(f.releasedImages, ['blob:photo']);
    });
    await test(`${kind}: over-limit returned images are released without touching visible images`, async () => {
      const uris = Array.from({ length: 9 }, (_, i) => `blob:photo-${i}`), f = fixture(kind, { uris });
      await f.pick(); f.commit(); const limit = kind === 'story' ? 1 : 6;
      assert.deepEqual(f.globals.mediaAttachments, uris.slice(0, limit)); assert.deepEqual(f.releasedImages, uris.slice(limit));
      f.stale(); assert.equal(new Set(f.releasedImages).size, 9);
    });
    for (const phase of ['upload', 'create', 'read']) await test(`${kind}: departure during ${phase} keeps a reader until settlement`, async () => {
      const gate = deferred(), f = fixture(kind, { [phase]: () => gate.promise }); await f.pick(); f.commit();
      const pending = f.save(); await tick(); assert.ok(f.calls.includes(phase)); f.stale();
      assert.deepEqual(f.releasedImages, []); gate.resolve(); await pending;
      assert.deepEqual(f.releasedImages, ['blob:photo']);
      assert.equal(f.effects.some(([name]) => name === 'navigate'), false);
    });
    for (const phase of ['upload', 'create']) await test(`${kind}: failed ${phase} retains images for retry`, async () => {
      let failed = true;
      const f = fixture(kind, { [phase]: () => { if (failed) throw Error('lost response'); } }); await f.pick(); f.commit();
      await f.save(); assert.deepEqual(f.releasedImages, []); assert.deepEqual(f.globals.mediaAttachments, ['blob:photo']);
      failed = false; await f.save(); assert.ok(f.effects.some(([name]) => name === 'navigate'));
      f.stale(); assert.deepEqual(f.releasedImages, ['blob:photo']);
      if (phase === 'create') assert.equal(f.calls.filter(name => name === 'upload').length, 1);
    });
    for (const lostResponse of [false, true]) await test(`${kind}: actual local storage ${lostResponse ? 'lost response' : 'success'} preserves its exact saved reference`, async () => {
      const f = fixture(kind, { local: true }), stored = new Map();
      const local = loadLocalFeedStore('rork-2026-main/expo/lib/feed/localFeed.ts', { imports: {
        '@react-native-async-storage/async-storage': { default: { getItem: async key => stored.get(key) ?? null,
          setItem: async (key, value) => { stored.set(key, value); if (lostResponse) throw Error('write acknowledgement lost'); } } },
        '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b }, '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
      } });
      Object.assign(f.globals, local); await f.pick(); f.commit(); await f.save(); f.stale();
      assert.deepEqual(f.releasedImages, []);
      const rows = await (kind === 'story' ? local.fetchLocalStories() : local.fetchLocalFeedPosts());
      assert.equal(rows.length, 1); assert.equal(rows[0][kind === 'story' ? 'imageUrl' : 'media'], 'blob:photo');
      assert.equal(f.effects.some(([name]) => name === 'navigate'), !lostResponse);
    });
    await test(`${kind}: local preservation is already effective at the write boundary`, async () => {
      const gate = deferred(), f = fixture(kind, { local: true, create: () => gate.promise });
      await f.pick(); const pending = f.save(); await tick(); assert.ok(f.calls.includes('create'));
      f.stale(); gate.resolve(); await pending; assert.deepEqual(f.releasedImages, []);
    });
    await test(`${kind}: legacy API remote result releases scratch, echoed local reference is preserved`, async () => {
      for (const echo of [false, true]) {
        const f = fixture(kind); f.globals.isSupabaseAuthEnabled = () => false;
        f.globals.uploadImageReferences = async uris => echo ? uris : ['https://example.test/uploaded.jpg'];
        await f.pick(); await f.save(); f.stale(); assert.deepEqual(f.releasedImages, echo ? [] : ['blob:photo']);
      }
    });
    await test(`${kind}: preflight rejection does not leak readers or publish`, async () => {
      const f = fixture(kind); await f.pick(); f.globals.visibility = 'Private';
      await f.save(); assert.equal(f.calls.includes('upload'), false); assert.equal(f.calls.includes('create'), false);
      f.stale(); assert.deepEqual(f.releasedImages, ['blob:photo']);
    });
  }
  await test('Local post retains all six persisted images and releases only the over-limit selection', async () => {
    const uris = Array.from({ length: 7 }, (_, index) => `blob:photo-${index}`);
    const f = fixture('post', { local: true, uris }), stored = new Map();
    const local = loadLocalFeedStore('rork-2026-main/expo/lib/feed/localFeed.ts', { imports: {
      '@react-native-async-storage/async-storage': { default: {
        getItem: async key => stored.get(key) ?? null,
        setItem: async (key, value) => { stored.set(key, value); },
      } },
      '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
      '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    } });
    Object.assign(f.globals, local);
    await f.pick(); f.commit(); await f.save(); f.stale();
    assert.deepEqual(f.releasedImages, [uris[6]]);
    const rows = await local.fetchLocalFeedPosts();
    assert.equal(rows.length, 1); assert.equal(rows[0].media, uris[0]);
    assert.deepEqual(Array.from(rows[0].mediaUrls), uris.slice(0, 6));
    assert.equal(f.effects.filter(([name]) => name === 'navigate').length, 1);
  });
  await test('A source/original returned by the picker is never deleted', async () => {
    const f = fixture('post', { uris: ['blob:original'] }); await f.pick(); f.stale(); assert.deepEqual(f.releasedImages, []);
  });
  await test('Restored unknown files are never adopted or deleted', async () => {
    const f = fixture(); f.globals.mediaAttachments = ['file:///old-draft.jpg']; await f.save(); f.stale(); assert.deepEqual(f.releasedImages, []);
  });
  await test('Leaving a form rejects late handoff even if the account remains signed in', async () => {
    const gate = deferred(), f = fixture('post', { pick: () => gate.promise }); const pending = f.pick(); await tick();
    f.globals.composerImages.release(); gate.resolve(); await pending;
    assert.deepEqual(f.globals.mediaAttachments, []); assert.deepEqual(f.releasedImages, ['blob:photo']);
  });
  await test('A retained reader can preserve a durable reference after its preview owner leaves', () => {
    const f = fixture(), root = f.globals.createPickedImageLease(), draft = f.globals.composerImages;
    root.adopt(['blob:a', 'blob:b'], ['blob:original']); draft.hold(root, ['blob:a', 'blob:b']); root.release();
    const reader = draft.retain(['blob:a', 'blob:b']); draft.release();
    reader.preserve(['blob:a', 'blob:a', 'blob:unowned']); reader.release(); reader.release();
    assert.deepEqual(f.releasedImages, ['blob:b']);
  });
  const result = { check: 'composer-image-ownership', checks: results.length,
    passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length, results };
  if (process.argv.includes('--baseline')) {
    const target = path.resolve('docs/verification/composer-image-ownership-baseline-2026-09-28.json');
    fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
  }
  if (process.argv.includes('--evidence')) fs.writeFileSync('docs/verification/composer-image-ownership-2026-09-28.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
