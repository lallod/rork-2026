const assert = require("node:assert/strict");
const { loadSource } = require("./lib/isolated-source-test.cjs");
const { imageManipulatorFixture } = require('./lib/image-manipulator-fixture.cjs');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const PDF = Buffer.from("%PDF-1.7");
const OUTPUT = 'file:///cache/ImageManipulator/12345678-1234-1234-1234-123456789abc.jpg';

function cleanupFixture({ deleteError = false, existsError = false, normalizedUri } = {}) {
  const files = new Set([OUTPUT]), deleted = [];
  class Directory {
    constructor(root, name) { this.uri = `${root.uri}/${name}`; }
  }
  class File {
    constructor(uri) { this.uri = normalizedUri ?? uri; }
    get exists() { if (existsError) throw Error('private disk error'); return files.has(this.uri); }
    delete() {
      if (deleteError) throw Error('private disk error');
      deleted.push(this.uri); files.delete(this.uri);
    }
  }
  const api = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.native.ts', {
    imports: { 'expo-file-system': { Directory, File, Paths: { cache: { uri: 'file:///cache' } } } },
    globals: { URL },
  });
  return { ...api, files, deleted };
}

function response(bytes, type = "") {
  return { ok: true, blob: async () => new Blob([bytes], { type }) };
}

function fixture({ raw = response(JPEG, "image/jpeg"), prepared = response(JPEG, "image/jpeg"), dimensions = { width: 1200, height: 800 }, cleanupOptions, manipulateError = false, reader } = {}) {
  const responses = [raw, prepared];
  const state = { manipulations: 0, requests: 0, cleanup: [] };
  const cleanup = cleanupFixture(cleanupOptions);
  const manipulator = imageManipulatorFixture(async () => {
    state.manipulations += 1;
    if (manipulateError) throw Error('Conversion failed');
    return { uri: OUTPUT, ...dimensions };
  });
  const media = loadSource("rork-2026-main/expo/lib/media/uploadMedia.ts", {
    imports: {
      './readBlobArrayBuffer': loadSource('rork-2026-main/expo/lib/media/readBlobArrayBuffer.ts', {
        globals: { FileReader: reader, ArrayBuffer, setTimeout, clearTimeout },
      }),
      "@/lib/api/client": { requestJson: async () => ({ media: { url: "https://fixture.invalid/upload.jpg" } }) },
      "@/lib/validation/urls": { isHttpUrl: () => false, isImageReference: () => true },
      './releaseSanitizedImage': { releaseSanitizedImage(uri, source) {
        state.cleanup.push([uri, source]); cleanup.releaseSanitizedImage(uri, source);
      } },
      "expo-image-manipulator": manipulator.expo,
      './manipulateImage': manipulator.api,
    },
    globals: {
      Blob,
      FileReader: reader,
      ArrayBuffer,
      fetch: async () => {
        state.requests += 1;
        const next = responses.shift();
        if (!next) throw new Error("Unexpected fetch");
        return next;
      },
    },
  });
  return { media, state, cleanup };
}

async function main() {
  {
    const nativeBlob = { size: JPEG.length, type: 'image/jpeg' };
    class NativeReader {
      readAsArrayBuffer(blob) {
        assert.equal(blob, nativeBlob);
        this.result = Uint8Array.from(JPEG).buffer;
        queueMicrotask(() => this.onload?.());
      }
      abort() { this.onabort?.(); }
    }
    const { media } = fixture({ raw: { ok: true, blob: async () => nativeBlob },
      prepared: { ok: true, blob: async () => nativeBlob }, reader: NativeReader });
    assert.equal(await media.imageReferenceToBlob('file:///picker-native.jpg'), nativeBlob);
  }
  {
    const { media, state, cleanup } = fixture();
    const result = await media.imageReferenceToBlob("fixture://photo");
    assert.equal(result.type, "image/jpeg");
    assert.equal(state.manipulations, 1);
    assert.equal(state.requests, 2);
    assert.deepEqual(state.cleanup, [[OUTPUT, 'fixture://photo']]);
    assert.deepEqual(cleanup.deleted, [OUTPUT]);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), JPEG, 'Returned bytes survive file deletion');
  }
  {
    const { media, state } = fixture({ raw: response(PDF, "image/jpeg") });
    await assert.rejects(() => media.imageReferenceToBlob("fixture://spoofed"), /supported image/);
    assert.equal(state.manipulations, 0);
    assert.deepEqual(state.cleanup, []);
  }
  {
    const { media } = fixture({ raw: response(PNG, "image/jpeg") });
    await assert.rejects(() => media.imageReferenceToBlob("fixture://mismatch"), /supported image/);
  }
  {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    JPEG.copy(oversized, 0);
    const { media, state } = fixture({ raw: response(oversized, "image/jpeg") });
    await assert.rejects(() => media.imageReferenceToBlob("fixture://oversized"), /too large/);
    assert.equal(state.manipulations, 0);
  }
  {
    const { media, state } = fixture({ dimensions: { width: 9000, height: 1000 } });
    await assert.rejects(() => media.imageReferenceToBlob("fixture://dimensions"), /dimensions are too large/);
    assert.equal(state.requests, 1);
  }
  {
    const { media } = fixture({ raw: response(JPEG), prepared: response(JPEG) });
    const result = await media.imageReferenceToBlob("fixture://missing-mime");
    assert.equal(result.type, "image/jpeg");
  }

  let added = 0;
  {
    let finishRead;
    const bytes = new Promise(resolve => { finishRead = resolve; });
    const { media, state, cleanup } = fixture({ prepared: { ok: true, blob: async () => ({
      size: JPEG.length, type: 'image/jpeg', arrayBuffer: () => bytes,
    }) } });
    const pending = media.imageReferenceToBlob('file:///picker.jpg');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.requests, 2); assert.deepEqual(cleanup.deleted, []);
    finishRead(JPEG); await pending;
    assert.deepEqual(cleanup.deleted, [OUTPUT]); added++;
  }
  for (const dimension of [0, -1, NaN, Infinity, 1.5, '1200', undefined]) {
    for (const axis of ['width', 'height']) {
      const { media, state, cleanup } = fixture({ dimensions: { width: 1200, height: 800, [axis]: dimension } });
      await assert.rejects(() => media.imageReferenceToBlob('file:///picker.jpg'), /dimensions are too large/);
      assert.equal(state.requests, 1); assert.deepEqual(cleanup.deleted, [OUTPUT]); added++;
    }
  }
  for (const prepared of [response(PDF, 'image/jpeg'), response(PNG, 'image/png'), { ok: false },
    { ok: true, blob: async () => { throw Error('Read failed'); } }, response(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/jpeg')]) {
    const { media, cleanup } = fixture({ prepared });
    await assert.rejects(() => media.imageReferenceToBlob('file:///picker.jpg'));
    assert.deepEqual(cleanup.deleted, [OUTPUT]); added++;
  }
  for (const cleanupOptions of [{ deleteError: true }, { existsError: true }]) {
    const good = fixture({ cleanupOptions });
    assert.equal((await good.media.imageReferenceToBlob('file:///picker.jpg')).type, 'image/jpeg');
    assert.equal(good.cleanup.files.has(OUTPUT), true);
    const bad = fixture({ cleanupOptions, dimensions: { width: -1, height: 1 } });
    await assert.rejects(() => bad.media.imageReferenceToBlob('file:///picker.jpg'), /dimensions are too large/); added++;
  }
  {
    const { media, state } = fixture({ manipulateError: true });
    await assert.rejects(() => media.imageReferenceToBlob('file:///picker.jpg'), /Conversion failed/);
    assert.deepEqual(state.cleanup, []); added++;
  }
  for (const source of [OUTPUT, OUTPUT.replace('/ImageManipulator/', '/x/../ImageManipulator/'),
    OUTPUT.replace('12345678', '%312345678'), OUTPUT.replace('/ImageManipulator/', '/%49mageManipulator/'),
    OUTPUT + '?original=1', OUTPUT + '#original', 'file://localhost/cache/original.jpg', 'invalid source']) {
    const f = cleanupFixture(); f.releaseSanitizedImage(OUTPUT, source);
    assert.deepEqual(f.deleted, []); assert.equal(f.files.has(OUTPUT), true); added++;
  }
  for (const output of ['file:///documents/cover.jpg', OUTPUT.replace('/cache/', '/other-cache/'),
    OUTPUT.replace('/ImageManipulator/', '/ImageManipulator/sub/'), OUTPUT + '?x=1', OUTPUT + '#x',
    OUTPUT.replace('.jpg', '.png'), OUTPUT.replace('12345678', 'not-a-uuid'),
    OUTPUT.replace('/ImageManipulator/', '/ImageManipulator/../'), 'blob:owned', 'data:image/jpeg;base64,/9j/', 'https://example.test/image.jpg']) {
    const f = cleanupFixture(); f.files.add(output); f.releaseSanitizedImage(output, 'file:///picker.jpg');
    assert.deepEqual(f.deleted, []); assert.equal(f.files.has(output), true); added++;
  }
  {
    const f = cleanupFixture({ normalizedUri: 'file:///documents/source.jpg' });
    f.releaseSanitizedImage(OUTPUT, 'file:///picker.jpg'); assert.deepEqual(f.deleted, []); added++;
  }
  {
    const f = cleanupFixture(); f.files.clear(); f.releaseSanitizedImage(OUTPUT, 'file:///picker.jpg');
    assert.deepEqual(f.deleted, []); added++;
  }
  {
    const f = cleanupFixture(); const second = OUTPUT.replace('12345678', 'abcdef12'); f.files.add(second);
    f.releaseSanitizedImage(OUTPUT, 'file:///picker.jpg');
    assert.equal(f.files.has(second), true); assert.deepEqual(f.deleted, [OUTPUT]); added++;
  }
  {
    const web = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.ts', {
      globals: { URL: { revokeObjectURL() { throw Error('Unexpected revoke'); } } },
    });
    assert.equal(web.releaseSanitizedImage(OUTPUT, 'file:///picker.jpg'), undefined); added++;
  }
  {
    const revoked = [];
    const web = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.ts', {
      globals: { URL: { revokeObjectURL(uri) { revoked.push(uri); } } },
    });
    const output = 'blob:https://example.test/12345678-1234-1234-1234-123456789abc';
    web.releaseSanitizedImage(output, 'blob:https://example.test/picker');
    assert.deepEqual(revoked, [output]); added++;
    for (const source of [output, output + '#preview', output + '?preview=1', output.replace('12345678', '%312345678')]) {
      web.releaseSanitizedImage(output, source); assert.equal(revoked.length, 1); added++;
    }
    for (const unknown of [output + '#unknown', output + '?unknown', output.replace('12345678', '%312345678'), 'data:image/jpeg;base64,/9j/']) {
      web.releaseSanitizedImage(unknown, 'blob:https://example.test/picker'); assert.equal(revoked.length, 1); added++;
    }
    const broken = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.ts', {
      globals: { URL: { revokeObjectURL() { throw Error('Browser denied cleanup'); } } },
    });
    assert.equal(broken.releaseSanitizedImage(output, 'blob:picker'), undefined); added++;
  }
  {
    const web = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.ts', { globals: { URL } });
    const source = URL.createObjectURL(new Blob([PNG], { type: 'image/png' }));
    const output = URL.createObjectURL(new Blob([JPEG], { type: 'image/jpeg' }));
    try {
      const saved = await (await fetch(output)).blob();
      web.releaseSanitizedImage(output, source);
      await assert.rejects(() => fetch(output));
      assert.deepEqual(Buffer.from(await saved.arrayBuffer()), JPEG);
      assert.equal((await fetch(source)).ok, true);
      added++;
    } finally { URL.revokeObjectURL(source); URL.revokeObjectURL(output); }
  }

  console.log(`Media image safety behavior check passed: 7 existing/native and ${added} additional cases; signatures, limits, dimensions, JPEG encoding and private temporary-output cleanup.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
