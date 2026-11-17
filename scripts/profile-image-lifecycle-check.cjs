const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { imageManipulatorFixture } = require('./lib/image-manipulator-fixture.cjs');

const ROOT = 'rork-2026-main/expo/lib/';
const SOURCE = 'file:///photos/original.jpg';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const state = { current: true, files: new Map([[SOURCE, { width: 1600, height: 1200 }]]),
    calls: [], alerts: [], conversions: 0, reads: 0, digests: 0, disposed: 0, sets: [] };
  async function step(name, value) { state.calls.push([name, value]); await options.step?.(name, value, state); }
  class Directory { constructor(root, name) { this.uri = root.uri + '/' + name; } }
  class File {
    constructor(uri) { this.uri = uri; }
    get exists() { return state.files.has(this.uri); }
    delete() {
      state.calls.push(['delete', this.uri]);
      if (options.deleteError) throw Error('Cache unavailable');
      state.files.delete(this.uri);
    }
  }
  const cleanup = loadSource(ROOT + 'media/releaseSanitizedImage.native.ts', {
    imports: { 'expo-file-system': { Directory, File, Paths: { cache: { uri: 'file:///cache' } } } }, globals: { URL },
  });
  const leases = loadSource(ROOT + 'media/pickedImageLease.ts', { globals: { URL }, imports: { './releaseSanitizedImage': cleanup } });
  const manipulator = imageManipulatorFixture(async (source, actions, settings) => {
    const index = ++state.conversions;
    await step('convert', { index, source, actions, settings });
    if (options.failConversion === index) throw Error('Conversion failed');
    const original = state.files.get(source) ?? { width: 1600, height: 1200 };
    let { width, height } = original;
    const resize = actions[0]?.resize;
    if (resize?.width) { height = Math.max(1, Math.round(height * resize.width / width)); width = resize.width; }
    if (resize?.height) { width = Math.max(1, Math.round(width * resize.height / height)); height = resize.height; }
    const uri = options.aliasAt === index ? source : `file:///cache/ImageManipulator/12345678-1234-1234-1234-${String(index).padStart(12, '0')}.jpg`;
    const result = { uri, width, height, ...options.dimensions?.[index] };
    state.files.set(uri, result);
    await step('converted', { index, ...result });
    return result;
  });
  const picker = loadSource(ROOT + 'media/imagePicker.ts', { imports: {
    'expo-image-picker': {
      requestMediaLibraryPermissionsAsync: async () => { await step('permission'); return { granted: options.permission !== false }; },
      requestCameraPermissionsAsync: async () => { await step('permission'); return { granted: options.permission !== false }; },
      launchImageLibraryAsync: async () => { await step('picker'); return { canceled: !!options.cancel, assets: options.assets ?? [{ uri: SOURCE, width: 1600, height: 1200 }] }; },
      launchCameraAsync: async () => { await step('picker'); return { canceled: !!options.cancel, assets: options.assets ?? [{ uri: SOURCE, width: 1600, height: 1200 }] }; },
    },
    'expo-image-manipulator': manipulator.expo,
    './manipulateImage': manipulator.api,
    '@/lib/ui/alerts': { showAppAlert: (...args) => state.alerts.push(args) },
    './releaseSanitizedImage': cleanup,
    './mediaActivity': require('./lib/media-activity-fixture.cjs').mediaActivityFixture().api,
  } });
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    async rpc(name, payload) { await step('rpc', { name, payload }); return { data: [{ profile_photo_id: 'saved' }] }; },
  };
  function assertCurrent() { if (!state.current) throw Error('Account changed'); }
  const profile = loadSource(ROOT + 'supabase/profilePhotos.ts', { imports: {
    '@/lib/media/readBlobArrayBuffer': loadSource(ROOT + 'media/readBlobArrayBuffer.ts'),
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, randomUUID: () => 'upload-id',
      digest: async () => { await step('digest', ++state.digests); return new Uint8Array([1, 2, 3]).buffer; } },
    'expo-image-manipulator': manipulator.expo,
    '@/lib/media/manipulateImage': manipulator.api,
    '@/lib/supabase/client': { supabase: client, createAccountSupabaseClient: () => client },
    '@/lib/supabase/accountScope': { captureSupabaseAccount: async () => ({ accessToken: 'fixture', assertCurrent,
      dispose() { state.disposed++; } }) },
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async uri => {
      const index = ++state.reads;
      await step('read', { index, uri });
      assert.ok(state.files.has(uri), 'Source removed before byte read');
      const size = options.sizes?.[index - 1] ?? 32;
      return { size, type: 'image/jpeg', arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    } },
    '@/lib/media/releaseSanitizedImage': cleanup,
    '@/lib/media/imagePicker': picker,
    '@/lib/media/mediaPipelineFlags': { isMediaPipelineFeatureEnabled: async () => true },
    '@/lib/media/storage': { uploadMediaAsset() { throw Error('Unexpected legacy upload'); },
      uploadMediaObjectSet: async request => {
        state.sets.push(request); await step('upload', request);
        const value = await request.persist(); await step('uploaded', request); return value;
      } },
    '@/lib/supabase/mediaUrls': { createSignedSupabaseMediaUrl: async () => { await step('sign'); return 'https://example.test/signed.jpg'; },
      extractSupabaseStoragePathFromSignedUrl: () => null },
  }, globals: { Blob } });
  return { ...picker, ...profile, ...leases, state, resources: manipulator.resources };
}
function retainedOnlySource(f) { assert.deepEqual([...f.state.files.keys()], [SOURCE]); }
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Successful picker transfers previews without deleting sources', async () => {
    const f = fixture({ assets: [{ uri: SOURCE, width: 1600, height: 1200 }, { uri: 'file:///photos/second.jpg', width: 1600, height: 1200 }] });
    const images = await f.pickImageUris({ allowsMultipleSelection: true });
    assert.equal(images.length, 2); assert.ok(images.every(uri => f.state.files.has(uri)));
    assert.ok(f.state.files.has(SOURCE)); assert.equal(f.state.calls.some(([name]) => name === 'delete'), false);
    assert.ok(f.resources.every(({ context, image }) => context.releases === 1 && image.releases === 1));
  });
  for (const method of ['pickImageUris', 'takeImageUri']) {
    await test(`${method}: obsolete caller cannot request permissions`, async () => {
      const f = fixture(); f.state.current = false;
      await f[method]({ isCurrent: () => f.state.current });
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.alerts.length, 0);
    });
    for (const stage of ['permission', 'picker', 'convert', 'converted']) await test(`${method}: departure during ${stage} blocks handoff and releases private images`, async () => {
      const f = fixture({ step: async (name, value, state) => { if (name === stage) state.current = false; } });
      const value = await f[method]({ isCurrent: () => f.state.current });
      assert.ok(value === null || value.length === 0); retainedOnlySource(f);
      assert.equal(f.state.alerts.length, 0);
      assert.equal(f.state.conversions, ['convert', 'converted'].includes(stage) ? 1 : 0);
      if (stage === 'permission') assert.equal(f.state.calls.some(([name]) => name === 'picker'), false);
    });
    await test(`${method}: obsolete denied permission is silent`, async () => {
      const f = fixture({ permission: false, step: async (name, value, state) => { if (name === 'permission') state.current = false; } });
      await f[method]({ isCurrent: () => f.state.current });
      assert.equal(f.state.alerts.length, 0); retainedOnlySource(f);
    });
    await test(`${method}: obsolete conversion error is silent`, async () => {
      const f = fixture({ failConversion: 1, step: async (name, value, state) => { if (name === 'convert') state.current = false; } });
      await f[method]({ isCurrent: () => f.state.current });
      assert.equal(f.state.alerts.length, 0); retainedOnlySource(f);
    });
    await test(`${method}: current guarded caller keeps usable preview`, async () => {
      const f = fixture(); const value = await f[method]({ isCurrent: () => f.state.current });
      const uri = typeof value === 'string' ? value : value[0];
      assert.ok(f.state.files.has(uri)); assert.equal(f.state.alerts.length, 0);
    });
    await test(`${method}: final handoff rechecks ownership after preparation resolves`, async () => {
      let converted = false, checks = 0;
      const f = fixture({ step: name => { if (name === 'converted') converted = true; } });
      const value = await f[method]({ isCurrent: () => !converted || ++checks < 3 });
      assert.ok(value === null || value.length === 0); retainedOnlySource(f);
      assert.equal(f.state.conversions, 1); assert.equal(f.state.alerts.length, 0);
    });
    for (const options of [{ permission: false }, { cancel: true }]) await test(`${method}: ${JSON.stringify(options)} allocates no image`, async () => {
      const f = fixture(options); await f[method](); assert.equal(f.state.conversions, 0); retainedOnlySource(f);
    });
    await test(`${method}: invalid generated dimensions release only the result`, async () => {
      const f = fixture({ dimensions: { 1: { width: NaN } } });
      const result = await f[method](); assert.ok(result === null || result.length === 0);
      retainedOnlySource(f); assert.equal(f.state.alerts.length, 1);
    });
  }
  await test('Camera hands off a usable preview', async () => {
    const f = fixture(); const uri = await f.takeImageUri(); assert.ok(f.state.files.has(uri));
    assert.equal(f.state.calls.some(([name]) => name === 'delete'), false);
  });
  await test('Account departure in second selected image releases both results and skips third', async () => {
    const f = fixture({ assets: [1, 2, 3].map(() => ({ uri: SOURCE, width: 1600, height: 1200 })),
      step: async (name, value, state) => { if (name === 'converted' && value.index === 2) state.current = false; } });
    assert.equal((await f.pickImageUris({ isCurrent: () => f.state.current })).length, 0);
    retainedOnlySource(f); assert.equal(f.state.conversions, 2); assert.equal(f.state.alerts.length, 0);
  });
  await test('Stale result aliased to original is never deleted', async () => {
    const f = fixture({ aliasAt: 1, step: async (name, value, state) => { if (name === 'converted') state.current = false; } });
    assert.equal((await f.pickImageUris({ isCurrent: () => f.state.current })).length, 0);
    retainedOnlySource(f); assert.equal(f.state.calls.some(([name]) => name === 'delete'), false);
  });
  for (const failure of [1, 2, 3]) await test(`Picker failure at image ${failure} releases previous private previews`, async () => {
    const f = fixture({ failConversion: failure, assets: [1, 2, 3].map(() => ({ uri: SOURCE, width: 1600, height: 1200 })) });
    assert.equal((await f.pickImageUris()).length, 0); retainedOnlySource(f);
    assert.equal(f.state.conversions, failure); assert.equal(f.state.alerts.length, 1);
  });
  await test('Picker does not reclaim a successful output that is another selected source', async () => {
    const first = 'file:///cache/ImageManipulator/12345678-1234-1234-1234-000000000001.jpg';
    const f = fixture({ failConversion: 2, assets: [{ uri: SOURCE, width: 1600, height: 1200 }, { uri: first, width: 1600, height: 1200 }] });
    await f.pickImageUris(); assert.ok(f.state.files.has(first));
  });
  await test('Successful variants release probe and transfer four bounded images in order', async () => {
    const f = fixture(); const variants = await f.prepareProfilePhotoVariants(SOURCE);
    assert.equal(variants.map(v => v.kind).join(','), 'full,card,avatar,blur');
    assert.deepEqual(Array.from(variants, v => Math.max(v.width, v.height)), [1440, 720, 256, 48]);
    assert.equal(f.state.files.size, 5); assert.ok(variants.every(v => f.state.files.has(v.uri)));
    assert.equal(f.state.calls.filter(([name]) => name === 'delete').length, 1);
  });
  for (const width of [0, -1, NaN, Infinity, 1.5, '500', 9000, 319]) await test(`Invalid/small probe: ${String(width)}`, async () => {
    const f = fixture({ dimensions: { 1: { width, height: 100 } } });
    await assert.rejects(() => f.prepareProfilePhotoVariants(SOURCE)); retainedOnlySource(f);
    assert.equal(f.state.conversions, 1);
  });
  for (const index of [1, 2, 3, 4, 5]) await test(`Variant conversion failure at ${index} releases completed artifacts`, async () => {
    const f = fixture({ failConversion: index });
    await assert.rejects(() => f.prepareProfilePhotoVariants(SOURCE), /Conversion failed/);
    retainedOnlySource(f); assert.equal(f.state.conversions, index);
  });
  for (const index of [2, 3, 4, 5]) await test(`Invalid variant ${index} releases itself, earlier variants and probe`, async () => {
    const f = fixture({ dimensions: { [index]: { height: -1 } } });
    await assert.rejects(() => f.prepareProfilePhotoVariants(SOURCE), /dimensions/); retainedOnlySource(f);
  });
  await test('Probe alias never deletes original photo', async () => {
    const f = fixture({ aliasAt: 1, failConversion: 3 });
    await assert.rejects(() => f.prepareProfilePhotoVariants(SOURCE)); retainedOnlySource(f);
    assert.equal(f.state.calls.some(([name, uri]) => name === 'delete' && uri === SOURCE), false);
  });
  await test('No early cleanup while the current variant conversion is pending', async () => {
    let release;
    const f = fixture({ step: async (name, value) => {
      if (name === 'convert' && value.index === 3) await new Promise(resolve => { release = resolve; });
    }, failConversion: 3 });
    const pending = f.prepareProfilePhotoVariants(SOURCE);
    await tick(); assert.equal(f.state.conversions, 3); assert.equal(f.state.files.size, 3);
    assert.equal(f.state.calls.some(([name]) => name === 'delete'), false);
    release(); await assert.rejects(pending); retainedOnlySource(f);
  });
  await test('V2 upload releases private variants after finalization and preserves byte payloads', async () => {
    const f = fixture(); assert.match(await f.uploadSupabaseProfilePhoto('owner', SOURCE), /^https:/);
    retainedOnlySource(f); assert.equal(f.state.disposed, 1);
    assert.equal(f.state.sets[0].objects.length, 4); assert.equal(f.state.sets[0].canRollback(), false);
    for (const object of f.state.sets[0].objects) assert.equal((await object.blob.arrayBuffer()).byteLength, 3);
  });
  for (const failure of ['upload', 'rpc', 'sign', 'digest']) await test(`Upload ${failure} failure releases local artifacts, not remote objects`, async () => {
    const f = fixture({ step: async name => { if (name === failure) throw Error('Injected ' + failure); } });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE), /Injected/);
    retainedOnlySource(f); assert.equal(f.state.disposed, 1);
    if (f.state.sets.length) assert.equal(f.state.sets[0].canRollback(), failure === 'upload');
  });
  for (const index of [1, 2, 3, 4]) await test(`Variant byte read ${index} failure still releases all prepared images`, async () => {
    const f = fixture({ step: async (name, value) => { if (name === 'read' && value.index === index) throw Error('Read failed'); } });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE), /Read failed/);
    retainedOnlySource(f); assert.equal(f.state.sets.length, 0);
  });
  for (const stage of ['converted', 'read', 'digest']) await test(`Account departure during ${stage} preserves source and blocks upload`, async () => {
    const f = fixture({ step: async (name, value, state) => {
      if (name === stage && (stage !== 'converted' || value.index === 5)) state.current = false;
    } });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE), /Account changed/);
    retainedOnlySource(f); assert.equal(f.state.sets.length, 0); assert.equal(f.state.disposed, 1);
  });
  await test('Compression intermediates and variants are released without reclaiming picker source', async () => {
    const f = fixture({ sizes: [2_000_000, 1_500_000, 500_000] });
    await f.uploadSupabaseProfilePhoto('owner', SOURCE); retainedOnlySource(f);
    assert.equal(f.state.conversions, 7); assert.equal(f.state.sets[0].objects[0].blob.size, 500_000);
  });
  for (const index of [6, 7]) await test(`Compression conversion failure ${index} releases all known intermediates`, async () => {
    const f = fixture({ sizes: [2_000_000, 1_500_000], failConversion: index });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE)); retainedOnlySource(f);
  });
  await test('Failed compressed-image read releases the newly generated file', async () => {
    const f = fixture({ sizes: [2_000_000], step: async (name, value) => {
      if (name === 'read' && value.index === 2) throw Error('Compressed read failed');
    } });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE), /Compressed read failed/); retainedOnlySource(f);
  });
  await test('Exhausted compression budget leaves original source intact', async () => {
    const f = fixture({ sizes: Array(6).fill(2_000_000) });
    await assert.rejects(() => f.uploadSupabaseProfilePhoto('owner', SOURCE), /safe upload size/);
    retainedOnlySource(f); assert.equal(f.state.sets.length, 0);
  });
  await test('Cache deletion failure does not turn confirmed upload into failure', async () => {
    const f = fixture({ deleteError: true });
    assert.match(await f.uploadSupabaseProfilePhoto('owner', SOURCE), /^https:/);
    assert.equal(f.state.files.size, 6); assert.equal(f.state.disposed, 1);
  });
  console.log(JSON.stringify({ checks: results.length, passed: results.filter(r => r.status === 'PASS').length,
    failures: results.filter(r => r.status !== 'PASS') }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
