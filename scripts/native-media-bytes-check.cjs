const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/lib/media/';
const results = [];
const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0x00]).buffer;
const nativeBlob = { size: 4, type: 'image/jpeg' };
function fixture(mode = 'success') {
  const state = { reads: 0, aborts: 0, cleared: 0 };
  class Reader {
    constructor() { state.reader = this; }
    readAsArrayBuffer(blob) {
      assert.equal(blob, nativeBlob); state.reads++;
      if (mode === 'throw') throw Error('private native details');
      if (mode === 'pending') return;
      queueMicrotask(() => {
        if (mode === 'error') return this.onerror?.();
        if (mode === 'abort') return this.onabort?.();
        this.result = mode === 'string' ? 'data:image/jpeg;private' : mode === 'short' ? new ArrayBuffer(1) : bytes;
        this.onload?.();
      });
    }
    abort() { state.aborts++; this.onabort?.(); }
  }
  const api = loadSource(root + 'readBlobArrayBuffer.ts', { globals: {
    FileReader: Reader, ArrayBuffer,
    setTimeout(fn, ms) { assert.equal(ms, 10000); state.timeout = fn; return 1; },
    clearTimeout(id) { assert.equal(id, 1); state.cleared++; },
  } });
  const body = loadSource(root + 'storageUploadBody.native.ts', { imports: { './readBlobArrayBuffer': api } });
  return { api, body, state };
}
function storage(body) {
  return loadSource(root + 'storage.ts', { imports: {
    './storageUploadBody': body, '@/lib/supabase/client': { supabase: {} },
    '@/lib/media/mediaUploadRecovery': {}, '@/lib/media/mediaUploadTransaction': {},
    '@/lib/media/mediaUploadRecoveryQueue': {}, '@/lib/media/resumableMediaAsset': {},
  } });
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); }
}
async function main() {
  await test('Native Blob without arrayBuffer reads exact bytes through FileReader', async () => {
    const f = fixture(); assert.equal(await f.api.readBlobArrayBuffer(nativeBlob), bytes);
    assert.equal(f.state.reads, 1); assert.equal(f.state.cleared, 1);
    assert.equal(f.state.reader.onload, null); assert.equal(f.state.reader.onerror, null);
  });
  await test('Native storage body is ArrayBuffer, not Blob or FormData', async () => {
    const f = fixture(); assert.equal(await f.body.storageUploadBody(nativeBlob), bytes);
  });
  await test('Browser Blob byte method remains supported', async () => {
    const f = fixture(); const blob = new Blob([bytes]);
    assert.deepEqual(Buffer.from(await f.api.readBlobArrayBuffer(blob)), Buffer.from(bytes));
    assert.equal(f.state.reads, 0);
  });
  await test('Web upload preserves original Blob', async () => {
    assert.equal(await loadSource(root + 'storageUploadBody.ts').storageUploadBody(nativeBlob), nativeBlob);
  });
  for (const mode of ['error', 'abort', 'throw', 'string', 'short']) await test(`Native reader ${mode} fails closed without private details`, async () => {
    const f = fixture(mode);
    await assert.rejects(f.api.readBlobArrayBuffer(nativeBlob), /^Error: Could not read selected media$/);
    assert.equal(f.state.cleared, 1); assert.equal(f.state.reader.onload, null);
  });
  await test('Timeout aborts native read and ignores late result', async () => {
    const f = fixture('pending'); const request = f.api.readBlobArrayBuffer(nativeBlob);
    const late = f.state.reader.onload; f.state.timeout();
    await assert.rejects(request, /Could not read selected media/);
    f.state.reader.result = bytes; late(); assert.equal(f.state.aborts, 1); assert.equal(f.state.cleared, 1);
  });
  await test('Missing native reader is reported as a safe error', async () => {
    await assert.rejects(loadSource(root + 'readBlobArrayBuffer.ts').readBlobArrayBuffer(nativeBlob), /Could not read selected media/);
  });
  await test('Pinned storage client receives exact native bytes and original metadata', async () => {
    const f = fixture(); let calls = 0;
    const client = { storage: { from(bucket) { assert.equal(bucket, 'profile-photos'); return { async upload(path, body, options) {
      calls++; assert.equal(path, 'owner/photo.jpg'); assert.equal(body, bytes);
      assert.equal(options.contentType, 'image/jpeg'); assert.equal(options.upsert, false); return {};
    } }; } } };
    const result = await storage(f.body).uploadMediaObject({ bucket: 'profile-photos', path: 'owner/photo.jpg', blob: nativeBlob, client });
    assert.equal(calls, 1); assert.equal(result.byteSize, 4); assert.equal(result.mimeType, 'image/jpeg');
  });
  await test('Account changed during native read prevents upload', async () => {
    const f = fixture('pending'); let current = true, writes = 0;
    const pending = storage(f.body).uploadMediaObject({ bucket: 'profile-photos', path: 'owner/photo.jpg', blob: nativeBlob,
      client: { storage: { from() { writes++; throw Error('Must not upload'); } } },
      assertCurrent() { if (!current) throw Error('Account changed'); } });
    current = false; f.state.reader.result = bytes; f.state.reader.onload();
    await assert.rejects(pending, /Account changed/); assert.equal(writes, 0);
  });
  for (const changed of [false, true]) await test(`Resumable native upload ${changed ? 'rejects changed account' : 'keeps byte metadata'}`, async () => {
    const f = fixture('pending'); let current = true, uploads = 0;
    const query = { select() { return this; }, eq() { return this; }, is() { return this; },
      async maybeSingle() { return { data: null }; }, insert() { return this; }, async single() { return { data: { id: 'asset' } }; } };
    const client = { from() { return query; }, storage: { from() { return { async list() { return { data: [] }; }, async upload(path, body) {
      assert.equal(body, bytes); uploads++; return {};
    } }; } } };
    const api = loadSource(root + 'resumableMediaAsset.ts', { imports: { './storageUploadBody': f.body } });
    const pending = api.resumeMediaAssetUpload({ ownerId: 'owner', bucket: 'profile-photos', path: 'owner/photo.jpg', blob: nativeBlob, status: 'approved',
      resume: { assetId: 'asset', client, assertCurrent() { if (!current) throw Error('Account changed'); } } });
    await new Promise(resolve => setImmediate(resolve)); current = !changed;
    f.state.reader.result = bytes; f.state.reader.onload();
    if (changed) { await assert.rejects(pending, /Account changed/); assert.equal(uploads, 0); }
    else { const saved = await pending; assert.equal(saved.byteSize, 4); assert.equal(saved.mimeType, 'image/jpeg'); assert.equal(uploads, 1); }
  });
  console.log(JSON.stringify({ passed: results.filter(x => x.status === 'PASS').length, total: results.length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
