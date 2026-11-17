const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { imageManipulatorFixture } = require('./lib/image-manipulator-fixture.cjs');
const { mediaActivityFixture } = require('./lib/media-activity-fixture.cjs');

function fixture({ permission = true, cancel = false, nativeError = false } = {}) {
  const calls = [], alerts = [], released = [];
  const manipulator = imageManipulatorFixture(async () => ({ uri: 'file:///cache/prepared.jpg', width: 900, height: 506 }));
  const api = loadSource('rork-2026-main/expo/lib/media/imagePicker.ts', { imports: {
    'expo-image-picker': {
      requestMediaLibraryPermissionsAsync: async () => { calls.push(['permission']); return { granted: permission }; },
      launchImageLibraryAsync: async options => {
        calls.push(['library', options]);
        // Android's non-null Int field accepts omission (SDK default), not undefined.
        if (Object.hasOwn(options, 'selectionLimit') && !Number.isInteger(options.selectionLimit)) throw Error('Invalid native selectionLimit');
        if (nativeError) throw Error('Picker unavailable');
        return { canceled: cancel, assets: [{ uri: 'file:///photos/source.jpg', width: 900, height: 506 }] };
      },
    },
    'expo-image-manipulator': manipulator.expo,
    './manipulateImage': manipulator.api,
    '@/lib/ui/alerts': { showAppAlert: (...args) => alerts.push(args) },
    './releaseSanitizedImage': { releaseSanitizedImage: (...args) => released.push(args) },
    './mediaActivity': mediaActivityFixture().api,
  } });
  return { ...api, calls, alerts, released };
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  for (const [name, options] of [
    ['default single image', {}],
    ['event cover crop', { allowsEditing: true, aspect: [16, 9] }],
    ['explicit undefined limit', { selectionLimit: undefined }],
    ['multiple with SDK default', { allowsMultipleSelection: true }],
  ]) await test(name, async () => {
    const f = fixture(); const images = await f.pickImageUris(options);
    assert.equal(images.length, 1); assert.deepEqual(f.alerts, []);
    const native = f.calls.find(([kind]) => kind === 'library')[1];
    assert.equal(Object.hasOwn(native, 'selectionLimit'), false);
    assert.deepEqual([...native.mediaTypes], ['images']);
    if (options.aspect) assert.deepEqual([...native.aspect], options.aspect);
    assert.equal(native.allowsEditing, options.allowsEditing ?? false);
  });
  for (const limit of [0, 1, 4]) await test('explicit selection limit ' + limit, async () => {
    const f = fixture(); assert.equal((await f.pickImageUris({ selectionLimit: limit, allowsMultipleSelection: true, allowsEditing: true })).length, 1);
    const native = f.calls.find(([kind]) => kind === 'library')[1];
    assert.equal(native.selectionLimit, limit); assert.equal(native.allowsEditing, false); assert.deepEqual(f.alerts, []);
  });
  await test('cancel keeps draft ownership untouched', async () => {
    const f = fixture({ cancel: true }); assert.equal((await f.pickImageUris()).length, 0);
    assert.deepEqual(f.alerts, []); assert.deepEqual(f.released, []);
  });
  await test('denied permission never launches picker', async () => {
    const f = fixture({ permission: false }); assert.equal((await f.pickImageUris()).length, 0);
    assert.equal(f.calls.length, 1); assert.equal(f.alerts[0][0], 'Photo access needed');
  });
  await test('stale account never requests permission', async () => {
    const f = fixture(); assert.equal((await f.pickImageUris({ isCurrent: () => false })).length, 0);
    assert.deepEqual(f.calls, []); assert.deepEqual(f.alerts, []);
  });
  await test('native errors retain configured safe alert', async () => {
    const f = fixture({ nativeError: true }); assert.equal((await f.pickImageUris({ errorTitle: 'Could not choose cover', errorMessage: 'Try again.' })).length, 0);
    assert.deepEqual(f.alerts, [['Could not choose cover', 'Try again.']]);
  });
  console.log(JSON.stringify({ suite: 'native-image-picker-options', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
