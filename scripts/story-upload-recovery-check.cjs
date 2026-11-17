const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { hookFixture } = require('./direct-story-recovery-check.cjs');
const root = 'rork-2026-main/expo/';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(options = {}) {
  const local = new Map(), objects = new Map(), assets = new Map(), stories = new Map(), calls = [];
  const state = { owner: A, hook: async () => {}, decoded: new Blob(['jpeg-fixture'], { type: 'image/jpeg' }) };
  const step = async name => { calls.push(name); await state.hook(name); };
  const localStorage = {
    getAllKeys: async () => [...local.keys()], getItem: async key => local.get(key) ?? null,
    setItem: async (key, value) => { await step('journal-before'); local.set(key, value); await step('journal-ack'); },
    removeItem: async key => { await step('journal-remove'); local.delete(key); },
  };
  const protection = draftEncryptionFixture(localStorage, options.platform ?? 'web');
  function database(owner) {
    return { from(table) {
      const filters = {}, nulls = []; let pending;
      const rows = table === 'stories' ? stories : assets;
      const query = {
        select: () => query, eq: (key, value) => { filters[key] = value; return query; }, is: key => { nulls.push(key); return query; },
        insert: value => { pending = value; return query; },
        async maybeSingle() {
          await step(table === 'stories' ? 'story-read' : 'asset-read');
          const row = [...rows.values()].find(row => Object.entries(filters).every(([k,v]) => row[k] === v) && nulls.every(k => row[k] == null));
          return { data: row ?? null, error: null };
        },
        async single() {
          assert.equal(pending.author_id ?? pending.owner_id, owner);
          const phase = table === 'stories' ? 'story' : 'metadata'; await step(phase + '-before');
          if (rows.has(pending.id)) return { data: null, error: new Error('duplicate id') };
          const row = { ...pending, deleted_at: null };
          if (table === 'stories') row.expires_at = new Date(Date.now() + 86400000).toISOString();
          rows.set(row.id, row); await step(phase + '-ack'); return { data: { id: row.id }, error: null };
        },
      }; return query;
    }, storage: { from(bucket) { assert.equal(bucket, 'story-media'); return {
      async list(folder, options) {
        await step('file-list');
        return { error: null, data: [...objects].filter(([path]) => path.startsWith(folder + '/') && path.slice(folder.length + 1).includes(options.search))
          .slice(0, options.limit).map(([path, object]) => ({ name: path.slice(folder.length + 1), ...object })) };
      },
      async upload(path, blob, options) {
        assert.equal(options.upsert, false); assert.ok(path.startsWith(owner + '/')); await step('file-before');
        if (objects.has(path)) return { error: new Error('object exists') };
        objects.set(path, { id: randomUUID(), metadata: { size: blob.size, mimetype: blob.type } });
        await step('file-ack'); return { error: null };
      },
      async remove() { throw new Error('Recovery must never delete media'); },
      async createSignedUrl() { throw new Error('Publication must not request a signed URL'); },
    }; } } };
  }
  const client = () => {
    const journal = loadSource(root + 'lib/stories/storyPublicationJournal.ts', { globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://staging.example.test' } } }, imports: {
      '@/lib/onboarding/draftEncryption': protection.reload(),
      'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => createHash('sha256').update(value).digest('hex') },
      '@react-native-async-storage/async-storage': { default: localStorage },
    } });
    const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
      '@/lib/supabase/accountScope': { captureSupabaseAccount: async userId => {
        const assertCurrent = () => { if (state.owner !== userId) throw new Error('Not signed in'); }; assertCurrent();
        return { userId, accessToken: userId, assertCurrent, checkCurrent: async () => assertCurrent(), dispose: () => calls.push('dispose') };
      } },
      '@/lib/supabase/client': { createAccountSupabaseClient: owner => database(owner) },
    } });
    const resumable = loadSource(root + 'lib/media/resumableMediaAsset.ts', { imports: { './storageUploadBody': loadSource(root + 'lib/media/storageUploadBody.ts') } });
    const storage = loadSource(root + 'lib/media/storage.ts', { imports: {
      './storageUploadBody': loadSource(root + 'lib/media/storageUploadBody.ts'),
      '@/lib/supabase/client': { supabase: {} }, '@/lib/media/mediaUploadRecovery': {},
      '@/lib/media/mediaUploadTransaction': {}, '@/lib/media/mediaUploadRecoveryQueue': {},
      '@/lib/media/resumableMediaAsset': resumable,
    } });
    const upload = loadSource(root + 'lib/stories/storyUploadRecovery.ts', { imports: {
      '@/lib/api/publicationAccount': publication, '@/lib/media/storage': storage,
      '@/lib/media/uploadMedia': { imageReferenceToBlob: async () => { await step('decode'); return state.decoded; } },
      './storyPublicationJournal': journal,
    } });
    const recovery = loadSource(root + 'lib/stories/storyPublicationRecovery.ts', { imports: {
      '@/lib/api/publicationAccount': publication, './storyPublicationJournal': journal,
    } });
    const api = loadSource(root + 'lib/stories/directStory.ts', { imports: {
      'expo-crypto': { randomUUID }, 'expo-router': { router: { replace: value => { calls.push('navigate'); assert.deepEqual(Object.keys(value.params), ['storyId']); } } },
      '@/lib/api/social': {
        createLiveStory: payload => publication.withPublicationAccount(payload.userId, account => publication.confirmPublication({
          id: payload.clientActionId, account,
          insert: () => account.client.from('stories').insert({ id: payload.clientActionId, author_id: payload.userId, media_asset_id: payload.mediaAssetId, caption: payload.caption, status: 'approved' }).select('id').single(),
          findExisting: () => account.client.from('stories').select('id').eq('id', payload.clientActionId).eq('author_id', payload.userId).is('deleted_at', null).maybeSingle(),
        })).then(row => row.id),
        fetchLiveStory: async id => { await step('display'); return { id, userId: stories.get(id).author_id }; },
      },
      '@/lib/api/queryKeys': loadSource(root + 'lib/api/queryKeys.ts'), '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
      '@/lib/feed/localFeed': {}, '@/lib/media/uploadMedia': {}, '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
      './storyPublicationJournal': journal, './storyPublicationRecovery': recovery, './storyUploadRecovery': upload,
    } });
    return { api, journal, recovery, upload, fresh: () => api.createDirectStoryAttempt(A, 'live', 'file:///photo.jpg'),
      run: attempt => api.createDirectStoryFromUri({ attempt, uri: attempt.uri, liveCurrentUserId: A, dataSourceMode: 'live', currentUser: { id: A, name: 'A', avatar: '' },
        isCurrent: () => state.owner === A, queryClient: { setQueryData: () => calls.push('cache'), invalidateQueries: async () => {} } }) };
  };
  const seed = async () => { const c = client(), record = await c.journal.retainStoryPublication(A, randomUUID(), randomUUID(), 2); return { c, record, path: c.journal.storyUploadPath(record) }; };
  const count = name => calls.filter(x => x === name).length;
  return { state, local, objects, assets, stories, calls, count, client, seed, protection };
}
async function main() {
  await test('IDs are durable before file decoding, upload or metadata; publication needs no signed URL', async () => {
    const f = fixture(), c = f.client(), a = c.fresh();
    f.state.hook = async phase => { if (['decode', 'file-before', 'metadata-before'].includes(phase)) {
      const record = JSON.parse([...f.local.values()][0]); assert.equal(record.version, 2); assert.equal(record.requestId, a.requestId);
      assert.deepEqual(Object.keys(record).sort(), ['createdAt','mediaAssetId','requestId','userId','version']);
    } };
    await c.run(a); assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1); assert.equal(f.stories.size, 1); assert.equal(f.local.size, 0);
    assert.equal([...f.objects.keys()][0], c.journal.storyUploadPath(a.recovery)); assert.equal(f.count('navigate'), 1);
  });
  for (const phase of ['journal-before', 'journal-ack']) await test(`${phase} failure produces no remote write and retry preserves IDs`, async () => {
    const f = fixture(), c = f.client(), a = c.fresh(); f.state.hook = async name => { if (name === phase) throw new Error('disk'); };
    await assert.rejects(c.run(a), /disk/); const id = a.uploadAssetId;
    assert.equal(f.count('file-before'), 0); assert.equal(f.count('metadata-before'), 0);
    f.state.hook = async () => {}; await c.run(a); assert.equal(a.uploaded.id, id); assert.equal(f.objects.size, 1);
  });
  for (const phase of ['file-ack', 'metadata-ack', 'story-ack']) await test(`Lost ${phase} response reconciles in place without a second write`, async () => {
    const f = fixture(), c = f.client(); f.state.hook = async name => { if (name === phase) throw new Error('response lost'); };
    await c.run(c.fresh()); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('story-before'), 1); assert.equal(f.local.size, 0);
  });
  for (const phase of ['file-ack', 'metadata-ack', 'story-ack']) await test(`Restart after ${phase} and failed reconciliation resumes from stored data without the local photo`, async () => {
    const f = fixture(), first = f.client(); let offline = false;
    f.state.hook = async name => { if (name === phase) offline = true; if (offline && [phase, 'file-list', 'asset-read', 'story-read'].includes(name)) throw new Error('offline'); };
    await assert.rejects(first.run(first.fresh()), /offline/); assert.equal(f.local.size, 1);
    f.state.hook = async () => {}; const next = f.client(), [entry] = await next.journal.readStoryRecovery(A);
    await next.run(next.api.restoreDirectStoryAttempt(entry.record));
    assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('story-before'), 1); assert.equal(f.stories.size, 1);
  });
  for (const phase of ['decode', 'file-before']) await test(`${phase} failure keeps a usable in-memory retry but cannot invent a missing photo after restart`, async () => {
    const f = fixture(), first = f.client(), a = first.fresh(); f.state.hook = async name => { if (name === phase) throw new Error('offline'); };
    await assert.rejects(first.run(a), /offline/); assert.equal(f.objects.size, 0);
    f.state.hook = async () => {}; const next = f.client(), [entry] = await next.journal.readStoryRecovery(A);
    await assert.rejects(next.run(next.api.restoreDirectStoryAttempt(entry.record)), /chosen again/); assert.equal(f.assets.size, 0); assert.equal(f.stories.size, 0);
    await first.run(a); assert.equal(f.objects.size, 1); assert.equal(f.stories.size, 1);
  });
  for (const phase of ['journal-ack', 'story-read', 'asset-read', 'file-list', 'decode', 'file-ack', 'metadata-ack', 'story-ack', 'display']) await test(`Account departure during ${phase} cannot affect another account's UI or credentials`, async () => {
    const f = fixture(), c = f.client(); f.state.hook = async name => { if (name === phase) f.state.owner = B; };
    await assert.rejects(c.run(c.fresh()), /Not signed in/); assert.equal(f.count('navigate'), 0); assert.equal(f.count('cache'), 0);
    for (const row of f.assets.values()) assert.equal(row.owner_id, A); for (const row of f.stories.values()) assert.equal(row.author_id, A);
  });
  for (const [label, metadata] of [['video', { size: 10, mimetype: 'video/mp4' }], ['empty', { size: 0, mimetype: 'image/jpeg' }],
    ['oversized', { size: 6 * 1024 * 1024, mimetype: 'image/jpeg' }], ['fractional', { size: 1.5, mimetype: 'image/jpeg' }], ['missing MIME', { size: 10 }]]) {
    await test(`Stored object with ${label} metadata is not attached or replaced`, async () => {
      const f = fixture(), { c, record, path } = await f.seed(); f.objects.set(path, { id: randomUUID(), metadata });
      await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record))); assert.equal(f.count('metadata-before'), 0); assert.equal(f.count('file-before'), 0); assert.equal(f.objects.size, 1);
    });
  }
  await test('Unexpected decoded image type is rejected before storage upload', async () => {
    const f = fixture(), c = f.client(); f.state.decoded = new Blob(['bad'], { type: 'image/png' });
    await assert.rejects(c.run(c.fresh()), /Could not restore story/); assert.equal(f.count('file-before'), 0); assert.equal(f.assets.size, 0);
  });
  for (const field of ['status', 'deleted_at', 'storage_path']) await test(`Changed existing asset ${field} cannot be republished`, async () => {
    const f = fixture(), { c, record, path } = await f.seed();
    f.assets.set(record.mediaAssetId, { id: record.mediaAssetId, owner_id: A, bucket: 'story-media', status: 'approved', deleted_at: null, storage_path: path, mime_type: 'image/jpeg', byte_size: 10, [field]: 'changed' });
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record)), /Could not restore story/); assert.equal(f.count('metadata-before'), 0); assert.equal(f.count('file-before'), 0); assert.equal(f.stories.size, 0);
  });
  await test('Expired upload attempt keeps its object but cannot create metadata or a story', async () => {
    const f = fixture(), { c, record, path } = await f.seed(); record.createdAt -= 86400001; f.local.set([...f.local.keys()][0], JSON.stringify(record));
    f.objects.set(path, { id: randomUUID(), metadata: { size: 10, mimetype: 'image/jpeg' } });
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record)), /expired/); assert.equal(f.count('metadata-before'), 0); assert.equal(f.objects.size, 1);
  });
  await test('Local removal during preflight prevents any later upload', async () => {
    const f = fixture(), c = f.client(); f.state.hook = async phase => { if (phase === 'story-read') f.local.clear(); };
    await assert.rejects(c.run(c.fresh()), /Could not restore story/); assert.equal(f.count('file-before'), 0); assert.equal(f.count('metadata-before'), 0);
  });
  await test('Version-one completed-upload recovery remains readable without a planned upload path', async () => {
    const f = fixture(), c = f.client(), record = await c.journal.retainStoryPublication(A, randomUUID(), randomUUID());
    f.assets.set(record.mediaAssetId, { id: record.mediaAssetId, owner_id: A, bucket: 'story-media', status: 'approved', deleted_at: null, storage_path: A + '/old-random.png' });
    await c.run(c.api.restoreDirectStoryAttempt(record)); assert.equal(f.count('file-before'), 0); assert.equal(f.count('metadata-before'), 0); assert.equal(f.stories.size, 1);
  });
  await test('Version changes cannot reinterpret an existing recovery record', async () => {
    const f = fixture(), { c, record } = await f.seed();
    await assert.rejects(c.journal.retainStoryPublication(A, record.requestId, record.mediaAssetId, 1), /restore/);
    await assert.rejects(c.journal.requireStoryPublication({ ...record, version: 1 }), /restore/); assert.equal(f.local.size, 1);
  });
  await test('Failed signing/display after publication does not trigger another file or story write', async () => {
    const f = fixture(), c = f.client(), a = c.fresh(); f.state.hook = async phase => { if (phase === 'display') throw new Error('signer unavailable'); };
    await c.run(a); await c.run(a); assert.equal(f.count('file-before'), 1); assert.equal(f.count('story-before'), 1); assert.equal(f.count('navigate'), 2);
  });
  await test('Same-attempt concurrent submissions share the file, metadata and story', async () => {
    const f = fixture(), c = f.client(), a = c.fresh(); await Promise.all([c.run(a), c.run(a), c.run(a)]);
    assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('story-before'), 1); assert.equal(f.count('navigate'), 1);
  });
  await test('Separate requests keep separate files and records without queue overwrite', async () => {
    const f = fixture(), c = f.client(); await Promise.all([c.run(c.fresh()), c.run(c.fresh())]);
    assert.equal(f.objects.size, 2); assert.equal(f.assets.size, 2); assert.equal(f.stories.size, 2); assert.equal(f.local.size, 0);
  });
  await test('The picker keeps its planned attempt after an early upload failure', async () => {
    const f = hookFixture(); f.state.hook = async phase => { if (phase === 'upload') throw new Error('offline'); };
    f.open(); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.prompts.length, 1);
    f.state.hook = async () => {}; f.prompts[0][3](); await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.filter(x => x === 'picker').length, 1); assert.equal(f.created.size, 1);
  });
  await test('Continue after Not now preserves the original in-memory photo and request', async () => {
    const entries = [], uploads = [];
    const f = hookFixture({ entries,
      onRetain: record => entries.push({ key: 'owned-entry', record }),
      onUpload: (record, uri) => { assert.equal(uri, 'file:///photo.jpg'); uploads.push(record.requestId); },
    });
    f.state.hook = async phase => { if (phase === 'upload') throw new Error('offline'); };
    f.open(); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.prompts.length, 1);
    f.state.hook = async () => {}; f.render(); f.recovery().onResume();
    assert.equal(f.created.size, 0); f.prompts[1][3](); await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.created.size, 1); assert.deepEqual(uploads, [entries[0].record.requestId, entries[0].record.requestId]);
    assert.equal(f.calls.filter(x => x === 'picker').length, 1);
  });
  console.log(JSON.stringify({ check: 'story-upload-recovery', results, passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
