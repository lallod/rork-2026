const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { fixture: mediaFixture, A, B } = require('./composer-image-upload-recovery-check.cjs');
const { transport } = require('./chat-image-account-safety-check.cjs');
const { voice } = require('./chat-voice-text-safety-check.cjs');
const root = process.env.MESSAGE_VOICE_SOURCE_ROOT || 'rork-2026-main/expo/';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function callback(name, globals) {
  const { node, source } = variableInitializer(root + 'app/(tabs)/messages/chat.tsx', name);
  return evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'voice-screen.ts', { globals });
}
function screen(options = {}) {
  const f = voice({ recording: true, ...options });
  return { ...f, run: callback('handleVoiceAttachment', f.globals) };
}
function fixture(uri = 'file:///voice.m4a', mimeType = 'audio/mp4') {
  const f = mediaFixture('message-media');
  f.state.decoded = new Blob(['silent-test-audio'], { type: mimeType });
  const body = loadSource('rork-2026-main/expo/lib/media/storageUploadBody.ts');
  const media = loadSource(root + 'lib/supabase/messageMedia.ts', { imports: {
    'expo-crypto': { randomUUID }, '@/lib/api/publicationAccount': f.publication,
    '@/lib/media/uploadMedia': { audioReferenceToBlob: async () => { await f.step('decode'); return f.state.decoded; } },
    '@/lib/supabase/mediaUrls': { createSignedSupabaseMediaUrl: async (bucket, path, account) => {
      account.assertCurrent(); assert.equal(bucket, 'message-media'); await f.step('sign'); return 'https://fixture.invalid/signed-voice';
    } },
    '@/lib/media/storage': loadSource('rork-2026-main/expo/lib/media/storage.ts', { imports: {
      './storageUploadBody': body, '@/lib/supabase/client': { supabase: {} },
      '@/lib/media/mediaUploadRecovery': {}, '@/lib/media/mediaUploadTransaction': {}, '@/lib/media/mediaUploadRecoveryQueue': {},
      '@/lib/media/resumableMediaAsset': loadSource('rork-2026-main/expo/lib/media/resumableMediaAsset.ts', { imports: { './storageUploadBody': body } }),
    } }),
  } });
  const attempt = media.createPendingMessageAudio(A, uri);
  return { ...f, media, attempt, run: (override = {}) => media.uploadSupabaseMessageAudio(A, uri, () => f.state.mounted, { ...attempt, ...override }) };
}
async function main() {
  await test('Voice row reserves text width inside shrink-wrapped chat bubbles', () => {
    const { node, source } = variableInitializer(root + 'app/(tabs)/messages/chat.tsx', 'styles');
    const style = name => {
      const property = node.arguments[0].properties.find(item => item.name?.getText(source) === name);
      assert(property);
      return evaluate(`module.exports = ${property.initializer.getText(source)}`, 'voice-style.ts');
    };
    const row = style('voiceAttachment'), label = style('voiceLabel');
    assert.equal(row.width, 240); assert.equal(row.maxWidth, '100%'); assert.equal(row.minWidth, 0);
    assert.ok(row.minHeight >= 44); assert.equal(row.flexShrink, 1); assert.equal(row.height, undefined);
    assert.equal(label.flex, 1); assert.equal(label.minWidth, 0);
  });
  await test('Voice attempt is saved before any network upload', async () => {
    const f = screen(); await f.run();
    assert.ok(f.state.calls.indexOf('prepare') >= 0);
    assert.ok(f.state.calls.indexOf('prepare') < f.state.calls.indexOf('audio-upload'));
    assert.equal(f.state.notices.at(-1), 'Voice message sent');
  });
  await test('Upload failure leaves a retryable voice attempt and no success notice', async () => {
    const f = screen({ voiceStep: async phase => { if (phase === 'audio-upload') throw Error('offline'); } });
    await f.run(); assert.ok(f.state.calls.includes('prepare'));
    assert.equal(f.state.calls.includes('clear'), false); assert.equal(f.state.calls.includes('send'), false);
    assert.notEqual(f.state.notices.at(-1), 'Voice message sent');
  });
  await test('Failure to save the encrypted attempt prevents upload', async () => {
    const f = screen({ step: async phase => { if (phase === 'prepare') throw Error('local storage unavailable'); } });
    await f.run(); assert.equal(f.state.calls.includes('audio-upload'), false);
    assert.equal(f.state.calls.includes('send'), false);
  });
  await test('Foreground recovery cannot race the pending voice send', async () => {
    let reads = 0;
    const f = screen({ voiceStep: async phase => { if (phase === 'stop') await retry(); } });
    f.globals.loadPendingLiveMessages = async () => { reads++; return []; };
    const retry = callback('retryPendingLiveMessage', f.globals);
    await f.run(); assert.equal(reads, 0); assert.ok(f.state.calls.includes('send'));
  });
  for (const guard of ['sendPending', 'retryingOutboxRef', 'imagePending']) await test(`${guard} prevents a competing recorder operation`, async () => {
    const f = screen(); f.globals[guard].current = true;
    await f.run(); assert.equal(f.state.calls.length, 0);
  });
  await test('Voice cleanup releases its guard before resuming interrupted work', async () => {
    const f = screen(); let checked = false;
    f.globals.resumeInterruptedMessages = () => { assert.equal(f.globals.voicePending.current, false); checked = true; };
    await callback('handleVoiceAttachment', f.globals)(); assert.equal(checked, true);
  });
  for (const [uri, mime, extension] of [
    ['file:///voice.m4a', 'audio/mp4', 'm4a'], ['file:///voice.MP4?ignored=1', 'audio/mp4', 'm4a'],
    ['blob:https://fixture.invalid/uuid', 'audio/webm;codecs=opus', 'audio'],
    ['blob:https://fixture.invalid/uuid', 'audio/mp4', 'audio'],
    ['file:///voice.wav', 'audio/wav', 'wav'], ['file:///voice.mp3', 'audio/mpeg', 'mp3'], ['file:///voice.aac', 'audio/aac', 'aac'],
  ]) await test(`Stable private identity supports ${uri}`, async () => {
    const f = fixture(uri, mime); assert.equal(f.attempt.path, `${A}/outbox-voice-${f.attempt.id}.${extension}`);
    assert.equal(f.calls.length, 0); const result = await f.run(); assert.equal(result.id, f.attempt.id);
  });
  await test('A generic browser filename does not permit non-audio content', async () => {
    const f = fixture('blob:https://fixture.invalid/uuid', 'video/mp4');
    await assert.rejects(f.run()); assert.equal(f.count('file-before'), 0); assert.equal(f.assets.size, 0);
  });
  await test('Invalid owner and absent recording are rejected synchronously', () => {
    const f = fixture();
    assert.throws(() => f.media.createPendingMessageAudio('../owner', 'file:///voice.m4a'));
    assert.throws(() => f.media.createPendingMessageAudio(A, ''));
    assert.equal(f.calls.length, 0);
  });
  for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-before', 'metadata-before', 'sign']) await test(`Failure at ${phase} retries the same voice identity`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) throw Error('offline'); };
    await assert.rejects(f.run()); f.state.hook = async () => {}; const result = await f.run();
    assert.equal(result.id, f.attempt.id); assert.equal(result.path, f.attempt.path);
    assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
  });
  for (const phase of ['file-ack', 'metadata-ack']) await test(`Lost ${phase} reuses the committed file without reopening local audio`, async () => {
    const f = fixture(); let offline = false;
    f.state.hook = async name => { if (name === phase) offline = true; if (offline) throw Error('offline'); };
    await assert.rejects(f.run()); const saved = JSON.parse(JSON.stringify(f.attempt));
    f.state.hook = async name => { if (name === 'decode') throw Error('Recording cache no longer exists'); };
    const result = await f.run(saved); assert.equal(result.id, saved.id);
    assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1);
    assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('decode'), 1);
  });
  for (const mode of ['owner', 'screen']) for (const phase of ['capture', 'asset-read', 'file-list', 'decode', 'file-ack', 'metadata-ack', 'sign']) await test(`${mode} change at ${phase} stops further writes`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === phase) { if (mode === 'owner') f.state.owner = B; else f.state.mounted = false; } };
    await assert.rejects(f.run());
    if (['capture', 'asset-read', 'file-list', 'decode'].includes(phase)) assert.equal(f.count('file-before'), 0);
    if (phase === 'file-ack') assert.equal(f.count('metadata-before'), 0);
    assert.ok([...f.assets.values()].every(row => row.owner_id === A));
  });
  for (const field of ['owner_id', 'bucket', 'storage_path', 'status', 'deleted_at']) await test(`Changed ${field} cannot be reused, overwritten or deleted`, async () => {
    const f = fixture(); await f.run(); f.assets.get(f.attempt.id)[field] = 'changed';
    await assert.rejects(f.run()); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  for (const override of [{ id: '../invalid' }, { path: `${B}/voice.m4a` }, { path: `${A}/../voice.m4a` }, { path: `${A}/outbox-voice-other.m4a` }]) await test(`Malformed attempt ${JSON.stringify(override)} stops before storage`, async () => {
    const f = fixture(); await assert.rejects(f.run(override)); assert.equal(f.count('asset-read'), 0); assert.equal(f.objects.size, 0);
  });
  for (const metadata of [{ size: 0, mimetype: 'audio/mp4' }, { size: 6 * 1024 * 1024, mimetype: 'audio/mp4' },
    { size: 30, mimetype: 'video/mp4' }, { size: 30, mimetype: 'audio/webm' }]) await test(`Invalid stored audio ${JSON.stringify(metadata)} cannot be linked`, async () => {
    const f = fixture(); f.state.hook = async name => { if (name === 'metadata-before') throw Error('offline'); };
    await assert.rejects(f.run()); [...f.objects.values()][0].metadata = metadata; f.state.hook = async () => {};
    await assert.rejects(f.run()); assert.equal(f.assets.size, 0); assert.equal(f.objects.size, 1);
  });
  await test('Repeated successful retry retains one original private voice asset', async () => {
    const f = fixture(), first = await f.run(), second = await f.run();
    assert.equal(first.id, second.id); assert.equal(f.count('decode'), 1); assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1);
  });
  for (const synthetic of [false, true]) await test(`Voice dispatch sends only the saved private reference; synthetic=${synthetic}`, async () => {
    const f = transport(); let calls = 0;
    f.media.uploadSupabaseMessageAudio = async (owner, uri, current, attempt) => {
      calls++; assert.equal(owner, 'owner'); assert.equal(uri, 'file:///voice.m4a'); assert.equal(current(), true);
      assert.equal(attempt.id, 'asset'); return { ...attempt, url: 'https://fixture.invalid/signed' };
    };
    const payload = { recipientId: 'peer', recipientIsSynthetic: synthetic, text: 'Voice message - 0:01', type: 'voice', clientMessageId: 'fixed-id',
      mediaUri: 'file:///voice.m4a', mediaAssetId: 'asset', mediaStoragePath: 'owner/outbox-voice-asset.m4a' };
    const result = await f.send(payload, 'owner'); assert.equal(calls, 1); assert.equal(result.mediaUri, 'https://fixture.invalid/signed');
    const args = f.state.calls.find(x => x.name === 'rpc').data.args;
    assert.equal(synthetic ? args.media_uri_value : args.message_media_uri, null);
    assert.equal(synthetic ? args.media_asset_id_value : args.message_media_asset_id, 'asset');
    assert.equal(payload.mediaUri, 'file:///voice.m4a');
  });
  for (const phase of ['failure', 'background', 'owner-roundtrip']) await test(`Voice upload ${phase} prevents message dispatch`, async () => {
    const f = transport(); let foreground = true;
    f.media.uploadSupabaseMessageAudio = async () => {
      if (phase === 'failure') throw Error('offline');
      if (phase === 'background') foreground = false;
      if (phase === 'owner-roundtrip') { f.change('other'); f.change('owner'); }
      return { url: 'https://fixture.invalid/signed' };
    };
    await assert.rejects(f.send({ recipientId: 'peer', text: 'Voice message - 0:01', type: 'voice', mediaUri: 'file:///voice.m4a',
      mediaAssetId: 'asset', mediaStoragePath: 'owner/outbox-voice-asset.m4a' }, 'owner', () => true, () => foreground));
    assert.equal(f.state.calls.some(x => x.name === 'rpc'), false);
  });
  await test('Recorder handler performs no direct Supabase upload before outbox save', () => {
    const source = fs.readFileSync(root + 'app/(tabs)/messages/chat.tsx', 'utf8');
    const handler = source.slice(source.indexOf('const handleVoiceAttachment'), source.indexOf('const renderMessage'));
    assert.ok(handler.includes('createPendingMessageAudio(liveCurrentUserId, recordedUri)'));
    assert.equal(handler.includes('uploadSupabaseMessageAudio('), false);
  });
  console.log(JSON.stringify({ check: 'message-voice-upload-recovery', checks: results.length, passed: results.filter(x => x.status === 'PASS').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
