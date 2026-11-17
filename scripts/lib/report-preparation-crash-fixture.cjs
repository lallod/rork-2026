const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const { lockFixture } = require('./event-storage-lock-fixture.cjs');
const { A, B, id, payload, server } = require('./report-recovery-fixture.cjs');

const phases = ['before-first-photo', 'first-empty-scratch', 'first-written-scratch',
  'first-renamed-photo', 'second-written-scratch', 'third-renamed-photo',
  'before-journal-write', 'after-journal-write'];
const project = 'https://project.test', otherProject = 'https://other-project.test';
const prefix = 'kurdlove.report-publication.v1';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const namespace = (owner = A, origin = project) => hash(JSON.stringify([prefix, origin, owner]));

function checkedFolder(folder) {
  const base = path.resolve(__dirname, '../../tmp');
  const relative = path.relative(base, path.resolve(folder));
  assert.match(relative, /^report-preparation-crash-[^\\/]+[\\/](android|ios)-[a-z-]+$/);
  return path.resolve(folder);
}
function writeJson(file, value) {
  const temporary = file + '.next';
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, file);
}
function persistentMap(file) {
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return {
    get: key => data[key],
    set(key, value) { data[key] = value; writeJson(file, data); },
    delete(key) { delete data[key]; writeJson(file, data); },
    keys: () => Object.keys(data),
  };
}
function fixture(folder, platform, interruptedPhase = null) {
  folder = checkedFolder(folder);
  assert.ok(['android', 'ios'].includes(platform));
  assert.ok(interruptedPhase === null || phases.includes(interruptedPhase));
  fs.mkdirSync(folder, { recursive: true });
  const state = { project, armed: false, scratchCount: 0, renameCount: 0, conversions: 0, uploads: 0 };
  const disk = persistentMap(path.join(folder, 'journal.json'));
  const secrets = persistentMap(path.join(folder, 'test-keys.json'));
  const remote = persistentMap(path.join(folder, 'test-uploads.json'));
  const cache = path.join(folder, 'cache');
  fs.mkdirSync(cache, { recursive: true });
  function checkpoint(phase) {
    if (!state.armed || interruptedPhase !== phase) return;
    writeJson(path.join(folder, 'paused.json'), { phase, pid: process.pid, at: new Date().toISOString() });
    // The parent terminates this OS process. No rejected promise, catch or finally runs.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    throw Error('The crash checkpoint must never resume');
  }
  function resolveParts(parts) {
    const filenames = parts.map(part => {
      const value = typeof part === 'string' ? part : part.uri;
      return value.startsWith('file:') ? fileURLToPath(value) : value;
    });
    const filename = path.resolve(...filenames), relative = path.relative(cache, filename);
    assert.ok(relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative), 'Fixture path escapes cache');
    return filename;
  }
  class File {
    constructor(...parts) { this.filename = resolveParts(parts); this.uri = pathToFileURL(this.filename).href; this.name = path.basename(this.filename); }
    get exists() { return fs.existsSync(this.filename); }
    get size() { return fs.statSync(this.filename).size; }
    create() {
      fs.writeFileSync(this.filename, Buffer.alloc(0), { flag: 'wx' });
      if (state.armed && this.name.endsWith('.part')) {
        state.scratchCount++;
        if (state.scratchCount === 1) checkpoint('first-empty-scratch');
      }
    }
    write(bytes) {
      fs.writeFileSync(this.filename, bytes);
      if (state.scratchCount === 1) checkpoint('first-written-scratch');
      if (state.scratchCount === 2) checkpoint('second-written-scratch');
    }
    async move(target, options) {
      assert.equal(options.overwrite, false); assert.equal(target.exists, false);
      fs.renameSync(this.filename, target.filename);
      if (state.armed) {
        state.renameCount++;
        if (state.renameCount === 1) checkpoint('first-renamed-photo');
        if (state.renameCount === 3) checkpoint('third-renamed-photo');
      }
    }
    async bytes() { return new Uint8Array(fs.readFileSync(this.filename)); }
    delete() { fs.unlinkSync(this.filename); }
  }
  class Directory {
    constructor(...parts) { this.filename = resolveParts(parts); this.uri = pathToFileURL(this.filename).href; }
    get exists() { return fs.existsSync(this.filename); }
    create() { fs.mkdirSync(this.filename, { recursive: true }); }
    list() { return fs.readdirSync(this.filename, { withFileTypes: true }).map(entry => entry.isDirectory() ? new Directory(this, entry.name) : new File(this, entry.name)); }
  }
  const cryptoAdapter = {
    CryptoDigestAlgorithm: { SHA256: 'sha256' }, randomUUID: () => crypto.randomUUID(),
    digestStringAsync: async (_, value) => hash(value),
    digest: async (_, value) => crypto.createHash('sha256').update(value).digest(),
  };
  const photos = loadSource('rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts', { imports: {
    'expo-file-system': { File, Directory, Paths: { cache: pathToFileURL(cache).href } },
    'expo-crypto': cryptoAdapter, 'react-native': { Platform: { OS: platform } },
    '@/lib/media/readBlobArrayBuffer': { readBlobArrayBuffer: blob => blob.arrayBuffer() },
  }, globals: { Blob, fetch: async uri => {
    const file = new File(uri);
    return { ok: file.exists, blob: async () => new Blob([fs.readFileSync(file.filename)], { type: 'image/jpeg' }) };
  } } });
  const storage = {
    getItem: async key => disk.get(key) ?? null,
    getAllKeys: async () => disk.keys(),
    setItem: async (key, value) => {
      checkpoint('before-journal-write'); disk.set(key, value); checkpoint('after-journal-write');
    },
    removeItem: async key => { disk.delete(key); },
  };
  const encryption = draftEncryptionFixture(storage, platform, secrets);
  const env = {}; Object.defineProperty(env, 'EXPO_PUBLIC_SUPABASE_URL', { get: () => state.project });
  const api = loadSource('rork-2026-main/expo/lib/moderation/reportRecovery.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage }, 'expo-crypto': cryptoAdapter,
    'react-native': { Platform: { OS: platform } }, '@/lib/onboarding/draftEncryption': encryption.api,
    '@/lib/events/localEventStorageLock': lockFixture(platform).api, './reportRecoveryPhotos': photos,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async uri => {
      assert.match(uri, /^neutral-(one|two|three|replacement|other|project)$/);
      state.conversions++; if (state.conversions === 1) checkpoint('before-first-photo');
      // Already-sanitized byte fixtures exercise storage, not HEIC/JPEG decoding.
      return new Blob([Buffer.from([255, 216, 255]), Buffer.from(uri)], { type: 'image/jpeg' });
    } },
    '@/lib/api/publicationAccount': { withPublicationAccount: async (ownerId, run) => run({ client: {}, assertCurrent() { assert.equal(ownerId, A); } }) },
    '@/lib/media/storage': { uploadMediaAsset: async options => {
      options.resume.assertCurrent(); let stored = remote.get(options.resume.assetId);
      if (!stored) {
        const blob = await options.blob(); state.uploads++;
        stored = { path: options.path, byteSize: blob.size, mimeType: blob.type, sha256: hash(Buffer.from(await blob.arrayBuffer())) };
        remote.set(options.resume.assetId, stored);
      }
      options.resume.validateUploaded(stored); return stored;
    } },
  }, globals: { URL, process: { env } } });
  const ownerFolder = (owner = A, origin = project) => path.join(cache, 'kurdlove-report-recovery-v1', namespace(owner, origin));
  function files(owner = A, origin = project) {
    const base = ownerFolder(owner, origin);
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base, { withFileTypes: true }).map(entry => {
      const filename = path.join(base, entry.name);
      return { name: entry.name, directory: entry.isDirectory(), ...(entry.isFile() ? { bytes: fs.statSync(filename).size, sha256: hash(fs.readFileSync(filename)) } : {}) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  return { api, state, disk, remote, ownerFolder, files, folder };
}
async function seed(f) {
  const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['neutral-other'], () => true);
  f.state.project = otherProject;
  const elsewhere = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral-project'], () => true);
  f.state.project = project;
  const ownerFolder = f.ownerFolder(); fs.mkdirSync(ownerFolder, { recursive: true });
  fs.writeFileSync(path.join(ownerFolder, 'unrelated.txt'), 'Preserve this unrelated test file');
  fs.mkdirSync(path.join(ownerFolder, 'unrelated-directory'));
  fs.writeFileSync(path.join(ownerFolder, 'unrelated-directory', 'keep.txt'), 'Preserve the nested test file');
  const baseline = { other, elsewhere, otherFiles: f.files(B), projectFiles: f.files(A, otherProject), protectedFiles: f.files() };
  writeJson(path.join(f.folder, 'baseline.json'), baseline);
  f.state.conversions = 0;
  f.state.armed = true;
}

module.exports = { phases, checkedFolder, fixture, seed, writeJson, hash, namespace, project, otherProject, A, B, id, payload, server };
