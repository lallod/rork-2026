const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { screen } = require('./chat-image-account-safety-check.cjs');
const { fixture: pickerFixture } = require('./profile-image-lifecycle-check.cjs');
const ROOT = 'rork-2026-main/expo/lib/media/';
const SOURCE = 'file:///photos/original.jpg';
const FIRST = 'file:///cache/ImageManipulator/11111111-1111-1111-1111-111111111111.jpg';
const SECOND = 'file:///cache/ImageManipulator/22222222-2222-2222-2222-222222222222.jpg';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const files = new Set([SOURCE, FIRST, SECOND]), deleted = [];
  class Directory { constructor(root, name) { this.uri = root.uri + '/' + name; } }
  class File {
    constructor(uri) { this.uri = uri; }
    get exists() { return files.has(this.uri); }
    delete() { if (options.failDelete) throw Error('Disk unavailable'); files.delete(this.uri); deleted.push(this.uri); }
  }
  const cleanup = loadSource(ROOT + 'releaseSanitizedImage.native.ts', { imports: {
    'expo-file-system': { Directory, File, Paths: { cache: { uri: 'file:///cache' } } },
  }, globals: { URL } });
  const api = loadSource(ROOT + 'pickedImageLease.ts', { globals: { URL }, imports: { './releaseSanitizedImage': cleanup } });
  const lease = api.createPickedImageLease();
  return { ...api, lease, files, deleted };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  {
    await test('Original stays intact while the last prepared-image owner can release its file', () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE]); f.lease.release();
      assert.deepEqual(f.deleted, [FIRST]); assert.ok(f.files.has(SOURCE));
    });
    for (const order of ['parent-first', 'child-first']) await test(`Shared image released only after both owners: ${order}`, () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE]); const child = f.lease.retain();
      const leases = order === 'parent-first' ? [f.lease, child] : [child, f.lease];
      leases[0].release(); assert.deepEqual(f.deleted, []); leases[1].release(); assert.deepEqual(f.deleted, [FIRST]);
      for (const lease of leases) lease.release(); assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('A second consumer can keep one image without pinning unrelated previews', () => {
      const f = fixture(); f.lease.adopt([FIRST, SECOND], [SOURCE]); const child = f.lease.retain([SECOND]);
      f.lease.release(); assert.deepEqual(f.deleted, [FIRST]); child.release(); assert.deepEqual(f.deleted, [FIRST, SECOND]);
    });
    await test('Preservation by one consumer protects a possibly committed image from every other owner', () => {
      const f = fixture(); f.lease.adopt([FIRST, SECOND], [SOURCE]); const child = f.lease.retain([FIRST]);
      child.preserve(FIRST); child.release(); f.lease.release(); assert.deepEqual(f.deleted, [SECOND]); assert.ok(f.files.has(FIRST));
    });
    await test('Duplicate results and duplicate cleanup do not over-release', () => {
      const f = fixture(); f.lease.adopt([FIRST, FIRST], [SOURCE]); f.lease.adopt([FIRST], [SOURCE]);
      const child = f.lease.retain([FIRST, FIRST]); f.lease.release(); f.lease.release(); assert.deepEqual(f.deleted, []);
      child.release(); child.release(); assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('Late handoff into a closed owner releases only new scratch files', () => {
      const f = fixture(); f.lease.release(); assert.equal(f.lease.adopt([FIRST, SOURCE], [SOURCE]), false);
      assert.deepEqual(f.deleted, [FIRST]); assert.ok(f.files.has(SOURCE));
    });
    await test('Late handoff cannot delete a file still borrowed by another consumer', () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE]); const child = f.lease.retain(); f.lease.release();
      f.lease.adopt([FIRST], [SOURCE]); assert.deepEqual(f.deleted, []); child.release(); assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('Repeated late handoff cannot re-delete an already released file', () => {
      const f = fixture(); f.lease.release(); f.lease.adopt([FIRST], [SOURCE]); f.lease.adopt([FIRST], [SOURCE]);
      assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('Invalid, external and original references never authorize a native file removal', () => {
      const f = fixture(); f.lease.adopt([SOURCE, 'https://example.test/photo.jpg', 'file:///documents/saved.jpg'], [SOURCE]);
      f.lease.release(); assert.deepEqual(f.deleted, []);
    });
    for (const source of [FIRST, FIRST + '?source', FIRST + '#source', 'file:///photos/my%20photo.jpg', 'file:///photos\\original.jpg', '']) await test(`Ambiguous or aliased picker source retained: ${source}`, () => {
      const f = fixture(); f.lease.adopt([FIRST], [source]); f.lease.release(); assert.deepEqual(f.deleted, []);
    });
    await test('Every picker source is protected, not only the first asset', () => {
      const f = fixture(); f.lease.adopt([FIRST, SECOND], [SOURCE, SECOND]); f.lease.release(); assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('A canonical alias of any selected source stays protected', () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE, FIRST.replace('ImageManipulator/', 'ImageManipulator/subdir/../')]);
      f.lease.release(); assert.deepEqual(f.deleted, []);
    });
    await test('A repeated handoff cannot hide that the result was also an original', () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE]); f.lease.adopt([FIRST], [FIRST]);
      f.lease.release(); assert.deepEqual(f.deleted, []);
    });
    await test('A retained borrower can finish an asynchronous read after the picker owner leaves', async () => {
      const f = fixture(); f.lease.adopt([FIRST], [SOURCE]); const reader = f.lease.retain([FIRST]);
      f.lease.release(); await tick(); assert.ok(f.files.has(FIRST)); reader.release(); assert.deepEqual(f.deleted, [FIRST]);
    });
    await test('One picker operation does not clear another operation', () => {
      const f = fixture(); const other = f.createPickedImageLease();
      f.lease.adopt([FIRST], [SOURCE]); other.adopt([SECOND], [SOURCE]); f.lease.release();
      assert.deepEqual(f.deleted, [FIRST]); assert.ok(f.files.has(SECOND)); other.release(); assert.deepEqual(f.deleted, [FIRST, SECOND]);
    });
    await test('Failed filesystem cleanup stays best-effort and never widens to a directory', () => {
      const f = fixture({ failDelete: true }); f.lease.adopt([FIRST], [SOURCE]); f.lease.release();
      assert.equal(f.lease.released, true); assert.deepEqual(f.deleted, []); assert.ok(f.files.has(FIRST));
    });
    for (const method of ['pickImageUris', 'takeImageUri']) {
      await test(`${method}: real picker transfers ownership and retains the original`, async () => {
        const f = pickerFixture(), lease = f.createPickedImageLease();
        const value = await f[method]({ lease }), uri = typeof value === 'string' ? value : value[0];
        assert.ok(f.state.files.has(uri)); const reader = lease.retain([uri]);
        lease.release(); assert.ok(f.state.files.has(uri)); reader.release();
        assert.deepEqual([...f.state.files.keys()], [SOURCE]);
      });
      await test(`${method}: closed caller never opens an OS picker`, async () => {
        const f = pickerFixture(), lease = f.createPickedImageLease(); lease.release();
        const value = await f[method]({ lease }); assert.ok(value === null || value.length === 0); assert.deepEqual(f.state.calls, []);
      });
      for (const phase of ['permission', 'picker', 'convert', 'converted']) await test(`${method}: closing owner during ${phase} cannot hand off a deleted image`, async () => {
        let lease; const f = pickerFixture({ step: name => { if (name === phase) lease.release(); } });
        lease = f.createPickedImageLease(); const value = await f[method]({ lease });
        assert.ok(value === null || value.length === 0); assert.deepEqual([...f.state.files.keys()], [SOURCE]); assert.deepEqual(f.state.alerts, []);
      });
      await test(`${method}: an aliased original is borrowed, never owned for cleanup`, async () => {
        const f = pickerFixture({ aliasAt: 1 }), lease = f.createPickedImageLease();
        await f[method]({ lease }); lease.release(); assert.ok(f.state.files.has(SOURCE));
        assert.equal(f.state.calls.some(([name]) => name === 'delete'), false);
      });
    }
  }
  for (const options of [{}, { supabase: false }]) {
    await test(`Live chat transfers its preview to the durable outbox or releases an uploaded preview ${JSON.stringify(options)}`, async () => {
      const f = screen(options); await f.run();
      assert.deepEqual(f.state.releasedImages, options.supabase === false ? ['file:///selected.jpg'] : []);
      assert.deepEqual(f.state.preservedImages, options.supabase === false ? [] : ['file:///selected.jpg']);
      assert.equal(f.state.notices.at(-1), 'Image attached to conversation');
    });
    for (const stage of ['pick', 'upload', 'prepare', 'send', 'clear']) {
      await test(`Live chat account departure at ${stage} respects durable preview ownership ${JSON.stringify(options)}`, async () => {
        const f = screen({ ...options, step: (name, state) => { if (name === stage) state.current = false; } });
        await f.run(); const durable = options.supabase !== false && stage !== 'pick';
        assert.deepEqual(f.state.releasedImages, durable ? [] : ['file:///selected.jpg']);
        assert.deepEqual(f.state.preservedImages, durable ? ['file:///selected.jpg'] : []);
      });
      await test(`Live chat failure at ${stage} respects durable preview ownership ${JSON.stringify(options)}`, async () => {
        const f = screen({ ...options, step: name => { if (name === stage) throw Error('Failure'); } });
        await f.run(); const durable = options.supabase !== false && stage !== 'pick';
        assert.deepEqual(f.state.releasedImages, durable ? [] : ['file:///selected.jpg']);
        assert.deepEqual(f.state.preservedImages, durable ? ['file:///selected.jpg'] : []);
      });
    }
  }
  for (const phase of ['success', 'local', 'after-local']) await test(`Local history retains its image when outcome is ${phase}`, async () => {
    const f = screen({ live: false, step: (name, state) => {
      if (name === 'local' && phase === 'local') throw Error('Write response lost');
      if (name === 'local' && phase === 'after-local') state.current = false;
    } });
    await f.run(); assert.deepEqual(f.state.releasedImages, []); assert.deepEqual(f.state.preservedImages, ['file:///selected.jpg']);
  });
  await test('Local departure before any storage handoff can release the unused preview', async () => {
    const f = screen({ live: false, step: (name, state) => { if (name === 'pick') state.current = false; } });
    await f.run(); assert.deepEqual(f.state.releasedImages, ['file:///selected.jpg']); assert.deepEqual(f.state.preservedImages, []);
  });
  await test('Cancelled selection never schedules cleanup of a made-up file', async () => {
    const f = screen({ cancel: true }); await f.run(); assert.deepEqual(f.state.releasedImages, []);
  });
  console.log(JSON.stringify({ suite: 'picked-image-ownership', mode: 'application', total: results.length,
    passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
