const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(bucket = 'post-media') {
  const attempts = new Map(), assets = new Map(), objects = new Map(), calls = [];
  const state = { owner: A, mounted: true, hook: async () => {}, decoded: new Blob(['jpeg'], { type: 'image/jpeg' }) };
  const step = async phase => { calls.push(phase); await state.hook(phase); };
  const database = owner => ({ async rpc(name,args) {
    assert.equal(name,'inspect_restricted_post_upload'); await step('private-receipt');
    const object=objects.get(`post-media:${owner}/restricted-posts/${args.post_id_value}/${args.asset_id_value}.jpg`);
    return {data:object?[{mime_type:object.metadata.mimetype,byte_size:object.metadata.size}]:[],error:null};
  }, from(table) {
    assert.equal(table, 'media_assets'); const filters = {}, nulls = []; let pending;
    const q = { select: () => q, eq: (k, v) => { filters[k] = v; return q; }, is: k => { nulls.push(k); return q; },
      insert: row => { pending = row; return q; },
      async maybeSingle() {
        await step('asset-read');
        return { data: [...assets.values()].find(row => Object.entries(filters).every(([k,v]) => row[k] === v) && nulls.every(k => row[k] == null)) ?? null, error: null };
      },
      async single() {
        assert.equal(pending.owner_id, owner); await step('metadata-before');
        if (assets.has(pending.id)) return { data: null, error: new Error('duplicate ID') };
        assets.set(pending.id, { ...pending, deleted_at: null }); await step('metadata-ack');
        return { data: { id: pending.id }, error: null };
      },
    }; return q;
  }, storage: { from(target) {
    assert.ok(['post-media', 'story-media', 'event-media', 'service-media', 'message-media'].includes(target)); const prefix = target + ':';
    return {
      async list(folder, options) {
        assert.ok(!folder.includes('/restricted-posts/'),'Restricted uploads cannot list or sign storage objects');
        await step('file-list');
        return { error: null, data: [...objects].filter(([path]) => path.startsWith(prefix + folder + '/') && path.includes(options.search))
          .slice(0, options.limit).map(([path, row]) => ({ name: path.slice((prefix + folder + '/').length), ...row })) };
      },
      async upload(path, blob, options) {
        assert.equal(options.upsert, false); assert.ok(path.startsWith(owner + '/')); await step('file-before');
        if (objects.has(prefix + path)) return { error: new Error('object exists') };
        objects.set(prefix + path, { id: randomUUID(), metadata: { size: blob.size, mimetype: blob.type } });
        await step('file-ack'); return { error: null };
      },
      async remove() { throw new Error('Unexpected rollback deletion'); },
      async createSignedUrl() { throw new Error('Unexpected signed URL'); },
      getPublicUrl() { throw new Error('Unexpected public URL'); },
    };
  } } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/accountScope': { captureSupabaseAccount: async userId => {
      await step('capture'); const assertCurrent = () => { if (state.owner !== userId) throw new Error('Not signed in'); }; assertCurrent();
      return { userId, accessToken: userId, assertCurrent, checkCurrent: async () => assertCurrent(), dispose: () => calls.push('dispose') };
    } }, '@/lib/supabase/client': { createAccountSupabaseClient: owner => database(owner) },
  } });
  const uploader = loadSource(root + 'lib/media/composerImageUpload.ts', { imports: {
    '@/lib/api/publicationAttempt': loadSource(root + 'lib/api/publicationAttempt.ts', { imports: { 'expo-crypto': { randomUUID } } }),
    '@/lib/api/publicationAccount': publication,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async () => { await step('decode'); return state.decoded; } },
    '@/lib/media/storage': loadSource(root + 'lib/media/storage.ts', { imports: {
      './storageUploadBody': loadSource(root + 'lib/media/storageUploadBody.ts'),
      '@/lib/supabase/client': { supabase: {} }, '@/lib/media/mediaUploadRecovery': {}, '@/lib/media/mediaUploadTransaction': {},
      '@/lib/media/mediaUploadRecoveryQueue': {}, '@/lib/media/resumableMediaAsset': loadSource(root + 'lib/media/resumableMediaAsset.ts', { imports: { './storageUploadBody': loadSource(root + 'lib/media/storageUploadBody.ts') } }),
    } }),
  } }).uploadComposerImage;
  const run = (overrides = {}) => uploader({ attempts, ownerId: A, uri: 'file:///photo.jpg', bucket, isCurrent: () => state.mounted && state.owner === A, ...overrides });
  const form = (kind, options = {}) => {
    const f = formFixture(kind, { media: true, ...options });
    f.globals.liveCurrentUserId = A; f.globals.uploadComposerImage = uploader;
    f.globals.uploadAttempts.current = attempts;
    f.globals.publicationAttemptId = loadSource(root + 'lib/api/publicationAttempt.ts', { imports: { 'expo-crypto': { randomUUID } } }).publicationAttemptId;
    return f;
  };
  return { attempts, assets, objects, state, calls, run, form, publication, step, count: phase => calls.filter(x => x === phase).length };
}
async function main() {
  for (const phase of ['file-ack','metadata-ack']) await test(`Restricted upload ${phase} loss reconciles owner-bound receipt without object reads`, async () => {
    const f=fixture();let once=true;f.state.hook=async value=>{if(value===phase&&once){once=false;throw Error('lost response');}};
    const postId='11800000-0000-4000-8000-000000000010';
    const first=await f.run({restrictedPostId:postId}),second=await f.run({restrictedPostId:postId});
    assert.equal(first.id,second.id);assert.equal(first.path,`${A}/restricted-posts/${postId}/${first.id}.jpg`);
    assert.equal(f.objects.size,1);assert.equal(f.assets.size,1);assert.equal(f.count('file-list'),0);
    assert.ok(f.count('private-receipt')>0);
  });
  for (const bucket of ['post-media', 'story-media']) {
    await test(`${bucket}: stable identity precedes async work; no URL needed`, async () => {
      const f = fixture(bucket); f.state.hook = async phase => { if (['capture', 'decode', 'file-before', 'metadata-before'].includes(phase)) assert.equal(f.attempts.size, 1); };
      const first = await f.run(), second = await f.run();
      assert.equal(first.id, second.id); assert.equal(first.url, ''); assert.equal(first.path, `${A}/composer-${first.id}.jpg`);
      assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
    });
    for (const phase of ['file-ack', 'metadata-ack']) await test(`${bucket}: lost ${phase} reconciles without a second write`, async () => {
      const f = fixture(bucket); f.state.hook = async name => { if (name === phase) throw new Error('lost response'); };
      await f.run(); assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
      assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
    });
    for (const phase of ['file-ack', 'metadata-ack']) await test(`${bucket}: offline reconciliation after ${phase} retains identity for warm retry`, async () => {
      const f = fixture(bucket); let offline = false;
      f.state.hook = async name => { if (name === phase) offline = true; if (offline) throw new Error('offline'); };
      await assert.rejects(f.run(), /offline/); const id = [...f.attempts.values()][0];
      f.state.hook = async () => {}; const recovered = await f.run();
      assert.equal(recovered.id, id); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('decode'), 1);
    });
  }
  for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-before', 'metadata-before']) await test(`${phase} failure preserves planned identity and can retry`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) throw new Error('offline'); };
    await assert.rejects(f.run(), /offline/); const id = [...f.attempts.values()][0];
    f.state.hook = async () => {}; assert.equal((await f.run()).id, id); assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
  });
  for (const mode of ['account', 'unmount']) for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-ack', 'metadata-ack']) await test(`${mode} departure during ${phase} stops subsequent work`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) { if (mode === 'account') f.state.owner = B; else f.state.mounted = false; } };
    await assert.rejects(f.run(), /Not signed in/);
    if (['capture', 'asset-read', 'file-list', 'decode'].includes(phase)) assert.equal(f.count('file-before'), 0);
    if (phase === 'file-ack') assert.equal(f.count('metadata-before'), 0);
    for (const row of f.assets.values()) assert.equal(row.owner_id, A);
  });
  for (const field of ['status', 'deleted_at', 'storage_path', 'bucket']) await test(`Changed asset ${field} is rejected, not overwritten`, async () => {
    const f = fixture(), uploaded = await f.run(); f.assets.get(uploaded.id)[field] = 'changed';
    await assert.rejects(f.run(), /Could not upload media/); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  for (const [name, metadata] of [['video', { size: 10, mimetype: 'video/mp4' }], ['empty', { size: 0, mimetype: 'image/jpeg' }],
    ['oversized', { size: 6 * 1024 * 1024, mimetype: 'image/jpeg' }], ['fractional', { size: 1.5, mimetype: 'image/jpeg' }]]) await test(`Existing ${name} object cannot become a published asset`, async () => {
    const f = fixture(); f.state.hook = async phase => { if (phase === 'metadata-before') throw new Error('offline'); };
    await assert.rejects(f.run()); const object = [...f.objects.values()][0]; object.metadata = metadata;
    f.state.hook = async () => {}; await assert.rejects(f.run()); assert.equal(f.assets.size, 0); assert.equal(f.count('file-before'), 1);
  });
  await test('Invalid decoded MIME is rejected before upload', async () => {
    const f = fixture(); f.state.decoded = new Blob(['bad'], { type: 'image/png' }); await assert.rejects(f.run()); assert.equal(f.count('file-before'), 0);
  });
  await test('Failed final ownership/status read retries without decoding or uploading again', async () => {
    const f = fixture(); f.state.hook = async phase => { if (phase === 'asset-read' && f.assets.size) throw new Error('offline'); };
    await assert.rejects(f.run(), /offline/); f.state.hook = async () => {}; await f.run();
    assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  await test('URI, owner and bucket have isolated planned IDs', async () => {
    const f = fixture(); const one = await f.run(), two = await f.run({ uri: 'file:///other.jpg' }), three = await f.run({ bucket: 'story-media' });
    f.state.owner = B; const four = await f.run({ ownerId: B, isCurrent: () => true });
    assert.equal(new Set([one.id, two.id, three.id, four.id]).size, 4);
  });
  await test('Invalid owner and stale form are rejected without allocating or uploading', async () => {
    const f = fixture(); await assert.rejects(f.run({ ownerId: '../invalid' })); await assert.rejects(f.run({ isCurrent: () => false }));
    assert.equal(f.attempts.size, 0); assert.equal(f.calls.length, 0);
  });
  await test('A new mounted form does not claim durable recovery of a discarded draft', async () => {
    const f = fixture(), one = await f.run(), two = await f.run({ attempts: new Map() }); assert.notEqual(one.id, two.id);
  });
  for (const kind of ['post', 'story']) for (const visibility of ['Private', 'Followers']) await test(`${kind}: ${visibility} blocked before uploading or publishing`, async () => {
    const f = fixture(), form = f.form(kind); form.globals.visibility = visibility; await form.save();
    assert.equal(f.calls.length, 0); assert.equal(form.calls.includes('create'), false);
    assert.match(form.effects.find(x => x[0] === 'alert')[1][1], /not been published/);
  });
  for (const kind of ['post', 'story']) await test(`${kind}: uncertain upload retries through the actual submit handler`, async () => {
    const f = fixture(), form = f.form(kind); let offline = false;
    f.state.hook = async phase => { if (phase === 'file-ack') offline = true; if (offline) throw new Error('secret token=DO_NOT_SHOW'); };
    await form.save(); assert.equal(form.calls.includes('create'), false); assert.equal(form.globals.uploadedImages.current.size, 0);
    assert.doesNotMatch(JSON.stringify(form.effects), /DO_NOT_SHOW/); assert.equal(form.globals.submitPending.current, false);
    f.state.hook = async () => {}; await form.save(); assert.equal(form.calls.filter(x => x === 'create').length, 1);
    assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.assets.size, 1);
  });
  await test('Partial post batch and reordered/removed/readded photos preserve asset IDs and current payload order', async () => {
    const f = fixture(), form = f.form('post'); const uris = ['file:///one.jpg', 'file:///two.jpg']; let payload;
    form.globals.mediaAttachments = uris;
    form.globals.createLivePost = async value => { payload = value; throw new Error('offline publication'); };
    f.state.hook = async phase => { if (phase === 'decode' && f.count('decode') === 2) throw new Error('offline image two'); };
    await form.save(); assert.equal(f.assets.size, 1); assert.equal(payload, undefined);
    f.state.hook = async () => {}; await form.save(); const original = [...payload.mediaAssetIds];
    assert.deepEqual(Array.from(payload.media), ['', '']); assert.equal(original.length, 2); assert.equal(f.objects.size, 2);
    form.globals.mediaAttachments = [uris[1]]; await form.save(); assert.deepEqual(Array.from(payload.mediaAssetIds), [original[1]]);
    form.globals.mediaAttachments = [uris[1], uris[0]]; await form.save(); assert.deepEqual(Array.from(payload.mediaAssetIds), original.reverse());
    assert.equal(f.count('file-before'), 2); assert.equal(f.count('metadata-before'), 2);
  });
  for (const platform of ['web', 'ios', 'android']) for (const readError of [false, true]) await test(`${platform}: story navigation is ID-only after ${readError ? 'failed' : 'successful'} display read`, async () => {
    const f = fixture(), form = f.form('story', { read: async () => { if (readError) throw new Error('signed URL failed'); } }); let payload;
    form.globals.Platform.OS = platform;
    form.globals.createLiveStory = async value => { payload = value; return 'created-a'; };
    await form.save(); assert.equal(payload.mediaUrl, ''); assert.equal(f.assets.has(payload.mediaAssetId), true);
    const navigation = form.effects.find(x => x[0] === 'navigate')[1];
    assert.equal(navigation.pathname, '/story-viewer'); assert.deepEqual(Object.keys(navigation.params), ['storyId']); assert.equal(navigation.params.storyId, 'created-a');
  });
  await test('Composer wiring contains no signed profile query parameters or window replacement', async () => {
    const source = fs.readFileSync(root + 'app/create-post.tsx', 'utf8');
    assert.doesNotMatch(source, /window\.location\.replace|uploadSupabasePostImageAsset|uploadSupabaseStoryImage|params: storyParams/);
    assert.match(source, /uploadAttempts = useRef\(new Map<string, string>\(\)\)/);
    const translations = fs.readFileSync(root + 'lib/i18n/soraniManual.ts', 'utf8');
    for (const message of ['Story visibility unavailable', 'Could not confirm photo upload. Try again with the same photos. Your draft is still here.', 'Private and followers-only stories are not available yet. Your draft has not been published.']) assert.ok(translations.includes('"' + message + '":'));
  });
  console.log(JSON.stringify({ check: 'composer-image-upload-recovery', checks: results.length, results, passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { fixture, A, B };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
