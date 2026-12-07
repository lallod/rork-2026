const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const id = '00000000-0000-4000-8000-000000000030', namespace = 'a'.repeat(64);
const bytes = Buffer.from([255, 216, 255, 1, 2, 3]), blob = () => new Blob([bytes], { type: 'image/jpeg' });
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const photo = () => ({ id, path: 'owner/report-100-0-test.jpg', sha256: sha(bytes), byteSize: bytes.length, mimeType: 'image/jpeg' });
function fixture(platform = 'android') {
  const files = new Map(), dirs = new Set(), state = { hook: async () => {} };
  const uri = (...parts) => parts.map(p => typeof p === 'string' ? p.replace(/\/$/, '') : p.uri.replace(/\/$/, '')).join('/');
  class File {
    constructor(...parts) { this.uri = uri(...parts); this.name = this.uri.split('/').pop(); }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    create() { if (this.exists) throw Error('Exists'); files.set(this.uri, Buffer.alloc(0)); }
    write(value) { files.set(this.uri, Buffer.from(value)); }
    async bytes() { await state.hook('read'); return new Uint8Array(files.get(this.uri)); }
    async move(target, options) { assert.equal(options.overwrite, false); if (target.exists) throw Error('Exists'); files.set(target.uri, files.get(this.uri)); files.delete(this.uri); await state.hook('moved'); }
    delete() { files.delete(this.uri); }
  }
  class Directory {
    constructor(...parts) { this.uri = uri(...parts); }
    get exists() { return dirs.has(this.uri); }
    create() { dirs.add(this.uri); }
    list() { return [...files.keys()].filter(key => key.startsWith(this.uri + '/') && !key.slice(this.uri.length + 1).includes('/')).map(key => new File(key)); }
  }
  const api = loadSource('rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts', { imports: {
    'expo-file-system': { File, Directory, Paths: { cache: 'file:///private/cache' } },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digest: async (_, value) => { await state.hook('digest'); return crypto.createHash('sha256').update(value).digest(); } },
    'react-native': { Platform: { OS: platform } },
    '@/lib/media/readBlobArrayBuffer': { readBlobArrayBuffer: value => value.arrayBuffer() },
  }, globals: { Blob, fetch: async path => ({ ok: files.has(path), blob: async () => new Blob([files.get(path)], { type: 'image/jpeg' }) }) } });
  return { api, files, dirs, state, target: `file:///private/cache/kurdlove-report-recovery-v1/${namespace}/${id}.jpg` };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
(async () => {
  for (const platform of ['android', 'ios']) {
    await test(`${platform}: copied JPEG survives module lifetime and verifies bytes before upload`, async () => {
      const f = fixture(platform); await f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true);
      assert.deepEqual(f.files.get(f.target), bytes); const restored = await f.api.readReportRecoveryPhoto(namespace, photo(), 0, () => true);
      assert.equal(sha(Buffer.from(await restored.arrayBuffer())), photo().sha256); assert.equal(f.files.size, 1);
      await f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true); assert.equal(f.files.size, 1);
    });
    await test(`${platform}: cache eviction asks for the missing image index and never guesses bytes`, async () => {
      const f = fixture(platform); await assert.rejects(() => f.api.readReportRecoveryPhoto(namespace, photo(), 2, () => true), e => e instanceof f.api.ReportRecoveryPhotoMissingError && e.index === 2);
    });
    await test(`${platform}: wrong replacement and changed cached bytes are rejected`, async () => {
      const f = fixture(platform); await f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true);
      const wrong = new Blob([Buffer.from([255, 216, 255, 9, 2, 3])], { type: 'image/jpeg' });
      await assert.rejects(() => f.api.saveReportRecoveryPhoto(namespace, photo(), wrong, () => true));
      assert.deepEqual(f.files.get(f.target), bytes); f.files.set(f.target, Buffer.from([255, 216, 255, 9, 2, 3]));
      await assert.rejects(() => f.api.readReportRecoveryPhoto(namespace, photo(), 0, () => true));
    });
    await test(`${platform}: namespace/ID path traversal, stale account and non-JPEG are rejected`, async () => {
      for (const args of [['../other', photo(), blob(), () => true], [namespace, { ...photo(), id: '../other' }, blob(), () => true], [namespace, photo(), blob(), () => false], [namespace, photo(), new Blob(['text'], { type: 'image/jpeg' }), () => true], [namespace, photo(), new Blob([bytes], { type: 'image/png' }), () => true]]) {
        const f = fixture(platform); await assert.rejects(() => f.api.saveReportRecoveryPhoto(...args)); assert.equal(f.files.size, 0);
      }
    });
    await test(`${platform}: late account switch during hashing cannot save a file`, async () => {
      const f = fixture(platform); let current = true; f.state.hook = async phase => { if (phase === 'digest') current = false; };
      await assert.rejects(() => f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => current)); assert.equal(f.files.size, 0);
    });
    await test(`${platform}: lost rename acknowledgement retains exact bytes for reconciliation`, async () => {
      const f = fixture(platform); f.state.hook = async phase => { if (phase === 'moved') throw Error('Lost acknowledgement'); };
      await assert.rejects(() => f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true)); assert.deepEqual(f.files.get(f.target), bytes);
      f.state.hook = async () => {}; await f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true); assert.equal(f.files.size, 1);
    });
    await test(`${platform}: scoped cleanup preserves other owners, other photo IDs and unknown files`, async () => {
      const f = fixture(platform); await f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true);
      await f.api.saveReportRecoveryPhoto('b'.repeat(64), photo(), blob(), () => true);
      f.files.set(f.target.replace('.jpg', '.unknown'), bytes); f.files.set(f.target.replace(id, id.replace(/30$/, '31')), bytes);
      f.api.removeReportRecoveryPhotos(namespace, [id]); assert.equal(f.files.size, 3);
      f.api.removeReportRecoveryPhotos(namespace); assert.equal(f.files.size, 2);
    });
  }
  await test('Web never creates a sensitive native cache', async () => {
    const f = fixture('web'); await assert.rejects(() => f.api.saveReportRecoveryPhoto(namespace, photo(), blob(), () => true)); assert.equal(f.files.size, 0);
  });
  const result = { status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  console.log(JSON.stringify(result, null, 2)); if (result.status !== 'PASS') process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
