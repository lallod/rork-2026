const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: mediaFixture, A, B } = require('./composer-image-upload-recovery-check.cjs');
const { screen, transport, callback } = require('./chat-image-account-safety-check.cjs');
const root = process.env.MESSAGE_IMAGE_SOURCE_ROOT || 'rork-2026-main/expo/';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); }
catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture() {
  const f = mediaFixture('message-media');
  const body = loadSource('rork-2026-main/expo/lib/media/storageUploadBody.ts');
  const media = loadSource(root + 'lib/supabase/messageMedia.ts', { imports: {
    'expo-crypto': { randomUUID }, '@/lib/api/publicationAccount': f.publication,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async () => { await f.step('decode'); return f.state.decoded; } },
    '@/lib/supabase/mediaUrls': { createSignedSupabaseMediaUrl: async (bucket, path, account) => {
      account.assertCurrent(); assert.equal(bucket, 'message-media'); await f.step('sign'); return 'https://fixture.invalid/signed-image';
    } },
    '@/lib/media/storage': loadSource('rork-2026-main/expo/lib/media/storage.ts', { imports: {
      './storageUploadBody': body, '@/lib/supabase/client': { supabase: {} },
      '@/lib/media/mediaUploadRecovery': {}, '@/lib/media/mediaUploadTransaction': {}, '@/lib/media/mediaUploadRecoveryQueue': {},
      '@/lib/media/resumableMediaAsset': loadSource('rork-2026-main/expo/lib/media/resumableMediaAsset.ts', { imports: { './storageUploadBody': body } }),
    } }),
  } });
  const attempt = media.createPendingMessageImage(A);
  return { ...f, media, attempt, run: (override = {}) => media.uploadSupabaseMessageImage(A, 'file:///selected.jpg', () => f.state.mounted, { ...attempt, ...override }) };
}
async function main() {
  await test('Picker return cannot lose the new image to concurrent empty-outbox recovery', async () => {
    let retry, release;
    const f = screen({ step: async phase => {
      if (phase === 'pick') { retry = retryOnReturn(); await Promise.resolve(); }
    } });
    f.globals.loadPendingLiveMessages = async () => new Promise(resolve => { release = () => resolve([]); });
    const retryOnReturn = callback('retryPendingLiveMessage', f.globals);
    await f.run(); release?.(); await retry;
    assert.ok(f.state.calls.includes('prepare'));
    assert.ok(f.state.calls.includes('send'));
    assert.equal(f.state.notices.at(-1), 'Image attached to conversation');
  });
  for (const guard of ['sendPending', 'retryingOutboxRef']) await test(`Existing ${guard} prevents a competing picker`, async () => {
    const f = screen(); f.globals[guard].current = true;
    await f.run(); assert.equal(f.state.calls.includes('pick'), false);
  });
  await test('Picker cleanup rechecks foreground recovery after cancellation', async () => {
    const f = screen({ cancel: true }); let checked = false;
    f.globals.resumeInterruptedMessages = () => { assert.equal(f.globals.imagePending.current, false); checked = true; };
    await callback('handleImageAttachment', f.globals)(); assert.equal(checked, true);
  });
  await test('Image identity is synchronous and retained in the encrypted outbox before upload', async () => {
    const f = screen(); await f.run();
    assert.ok(f.state.calls.indexOf('prepare') < f.state.calls.indexOf('upload'));
    assert.deepEqual(f.state.preservedImages, ['file:///selected.jpg']);
    assert.deepEqual(f.state.releasedImages, []);
  });
  await test('Upload failure keeps the pending local image, not an unlinked discarded picker file', async () => {
    const f = screen({ step: async phase => { if (phase === 'upload') throw Error('offline'); } });
    await f.run(); assert.ok(f.state.calls.includes('prepare'));
    assert.equal(f.state.calls.includes('clear'), false); assert.equal(f.state.calls.includes('send'), false);
    assert.deepEqual(f.state.preservedImages, ['file:///selected.jpg']); assert.deepEqual(f.state.releasedImages, []);
  });
  for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-before', 'metadata-before', 'sign']) await test(`Failure at ${phase} retries the same saved identity`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) throw Error('offline'); };
    await assert.rejects(f.run()); f.state.hook = async () => {}; const recovered = await f.run();
    assert.equal(recovered.id, f.attempt.id); assert.equal(recovered.path, f.attempt.path);
    assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
  });
  for (const phase of ['file-ack', 'metadata-ack']) await test(`Offline after ${phase}: stored file and metadata are reused without decoding again`, async () => {
    const f = fixture(); let offline = false;
    f.state.hook = async name => { if (name === phase) offline = true; if (offline) throw Error('offline'); };
    await assert.rejects(f.run()); const saved = JSON.parse(JSON.stringify(f.attempt));
    f.state.hook = async name => { if (name === 'decode') throw Error('Picker cache no longer exists'); };
    const recovered = await f.run(saved);
    assert.equal(recovered.id, saved.id); assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
    assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('decode'), 1);
  });
  for (const mode of ['owner', 'screen']) for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-ack', 'metadata-ack', 'sign']) await test(`${mode} change at ${phase} stops subsequent writes`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) { if (mode === 'owner') f.state.owner = B; else f.state.mounted = false; } };
    await assert.rejects(f.run());
    if (['capture', 'asset-read', 'file-list', 'decode'].includes(phase)) assert.equal(f.count('file-before'), 0);
    if (phase === 'file-ack') assert.equal(f.count('metadata-before'), 0);
    assert.ok([...f.assets.values()].every(row => row.owner_id === A));
  });
  for (const field of ['owner_id', 'bucket', 'storage_path', 'status', 'deleted_at']) await test(`Changed ${field} is rejected, never replaced or deleted`, async () => {
    const f = fixture(); await f.run(); f.assets.get(f.attempt.id)[field] = 'changed';
    await assert.rejects(f.run()); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  for (const override of [{ id: '../invalid' }, { path: `${B}/image.jpg` }, { path: `${A}/../image.jpg` }]) await test(`Malformed attempt ${JSON.stringify(override)} is rejected before storage`, async () => {
    const f = fixture(); await assert.rejects(f.run(override)); assert.equal(f.count('asset-read'), 0); assert.equal(f.objects.size, 0);
  });
  for (const metadata of [{ size: 0, mimetype: 'image/jpeg' }, { size: 6 * 1024 * 1024, mimetype: 'image/jpeg' }, { size: 30, mimetype: 'video/mp4' }]) await test(`Invalid existing object ${JSON.stringify(metadata)} cannot be linked`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === 'metadata-before') throw Error('offline'); };
    await assert.rejects(f.run()); [...f.objects.values()][0].metadata = metadata; f.state.hook = async () => {};
    await assert.rejects(f.run()); assert.equal(f.assets.size, 0); assert.equal(f.objects.size, 1);
  });
  await test('Retry is idempotent after success and preserves the original private asset', async () => {
    const f = fixture(), first = await f.run(), second = await f.run();
    assert.equal(first.id, second.id); assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  for (const synthetic of [false, true]) await test(`Image dispatch uses the saved identity, never sends a local file URI; synthetic=${synthetic}`, async () => {
    const f = transport(); let calls = 0;
    f.media.uploadSupabaseMessageImage = async (owner, uri, current, attempt) => {
      calls++; assert.equal(owner, 'owner'); assert.equal(uri, 'file:///saved.jpg'); assert.equal(current(), true);
      assert.equal(attempt.id, 'asset'); return { ...attempt, url: 'https://fixture.invalid/signed' };
    };
    const payload = { recipientId: 'peer', recipientIsSynthetic: synthetic, text: 'Shared an image', type: 'image', clientMessageId: 'fixed-id',
      mediaUri: 'file:///saved.jpg', mediaAssetId: 'asset', mediaStoragePath: 'owner/outbox-image-asset.jpg' };
    const result = await f.send(payload, 'owner'); assert.equal(calls, 1); assert.equal(result.mediaUri, 'https://fixture.invalid/signed');
    const args = f.state.calls.find(x => x.name === 'rpc').data.args;
    assert.equal(synthetic ? args.media_uri_value : args.message_media_uri, null);
    assert.equal(synthetic ? args.media_asset_id_value : args.message_media_asset_id, 'asset');
    assert.equal(payload.mediaUri, 'file:///saved.jpg');
  });
  for (const phase of ['failure', 'background', 'owner-roundtrip']) await test(`Upload ${phase} prevents the message RPC`, async () => {
    const f = transport(); let foreground = true;
    f.media.uploadSupabaseMessageImage = async () => {
      if (phase === 'failure') throw Error('offline');
      if (phase === 'background') foreground = false;
      if (phase === 'owner-roundtrip') { f.change('other'); f.change('owner'); }
      return { url: 'https://fixture.invalid/signed' };
    };
    await assert.rejects(f.send({ recipientId: 'peer', text: 'Shared an image', type: 'image', mediaUri: 'file:///image',
      mediaAssetId: 'asset', mediaStoragePath: 'owner/outbox-image-asset.jpg' }, 'owner', () => true, () => foreground));
    assert.equal(f.state.calls.some(x => x.name === 'rpc'), false);
  });
  const source = fs.readFileSync(root + 'app/(tabs)/messages/chat.tsx', 'utf8');
  await test('No image upload can precede outbox preparation in the picker handler', () => {
    const handler = source.slice(source.indexOf('const handleImageAttachment'), source.indexOf('const handleVoiceAttachment'));
    assert.ok(handler.includes('createPendingMessageImage(liveCurrentUserId)'));
    assert.equal(handler.includes('uploadSupabaseMessageImage('), false);
  });
  console.log(JSON.stringify({ check: 'message-image-upload-recovery', checks: results.length, passed: results.filter(x => x.status === 'PASS').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
