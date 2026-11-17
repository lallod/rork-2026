const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const { fixture: recoveryFixture } = require('./local-event-recovery-check.cjs');
const { lockFixture, sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const results = [], jpeg = new Uint8Array([255, 216, 255, 1, 2, 3]);
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(options = {}) {
  const files = options.files ?? new Map(), calls = [], timers = new Map(), backupCalls = [];
  let current = true, serial = 0;
  const env = { EXPO_PUBLIC_SUPABASE_URL: 'https://one.example.test', ...options.env };
  const uri = parts => parts.map(part => (typeof part === 'string' ? part : part.uri).replace(/\/+$/, '')).join('/');
  class Directory {
    constructor(...parts) { this.uri = uri(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get exists() { return options.noDirectory !== true && [...files.keys()].some(key => key.startsWith(this.uri + '/')); }
    list() {
      calls.push(['list', this.uri]); if (options.listError) throw Error('directory unavailable');
      if (options.list) return options.list(this.uri, { File, Directory });
      return [...new Set([...files.keys()].filter(key => key.startsWith(this.uri + '/'))
        .map(key => key.slice(this.uri.length + 1).split('/')[0]))]
        .map(name => files.has(this.uri + '/' + name) ? new File(this, name) : new Directory(this, name));
    }
    create(value) { calls.push(['directory', this.uri]); assert.equal(value.intermediates, true); assert.equal(value.idempotent, true); if (options.directoryError) throw Error('disk denied'); }
  }
  class File {
    constructor(...parts) { this.uri = uri(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get creationTime() { return options.metadata?.get(this.uri)?.created ?? null; }
    get lastModified() { return options.metadata?.get(this.uri)?.modified ?? null; }
    get exists() { if (options.existsError?.(this.uri)) throw Error('metadata unavailable'); return files.has(this.uri); }
    info() { return options.info ? options.info(this.uri, files) : { uri: this.uri, exists: this.exists }; }
    get size() { return files.get(this.uri)?.length ?? 0; }
    async bytes() { calls.push(['read', this.uri]); if (options.read) return options.read(this.uri, files); return files.get(this.uri)?.slice() ?? Promise.reject(Error('missing')); }
    create() {
      calls.push(['create', this.uri]);
      options.onCreate?.(this.uri, files);
      if (options.createError) { files.set(this.uri, jpeg.slice()); throw Error('collision'); }
      if (this.exists) throw Error('exists');
      files.set(this.uri, new Uint8Array());
    }
    write(bytes) { calls.push(['write', this.uri]); files.set(this.uri, bytes.slice()); if (options.writeError) throw Error('disk full/private path'); }
    async move(target, value) {
      calls.push(['move', this.uri, target.uri]); assert.equal(value.overwrite, false);
      if (options.beforeMove) await options.beforeMove(target.uri, files);
      if (options.moveError) throw Error('move failed');
      if (target.exists) throw Error('destination exists');
      files.set(target.uri, files.get(this.uri)); files.delete(this.uri); this.uri = target.uri;
      if (options.corruptMove) files.set(target.uri, new Uint8Array(jpeg.length));
      if (options.lostAck) throw Error('lost ack');
    }
    delete() { calls.push(['delete', this.uri]); if (options.deleteError || options.failDelete?.(this.uri)) throw Error('busy'); files.delete(this.uri); options.afterDelete?.(this.uri); }
  }
  const imports = {
    './localEvents': { fetchLocalEventCoverReferences: async () => { calls.push(['references']); return options.references ? options.references() : []; } },
    './localEventRecovery': { readLocalEventRecovery: async owner => { calls.push(['journal', owner]); return options.journal ? options.journal(owner) : null; } },
    'expo-file-system': { Directory, File, Paths: { document: { uri: 'file:///documents/' } } },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      digestStringAsync: async (_, value) => crypto.createHash('sha256').update(value).digest('hex'),
      digest: async (_, bytes) => { const hash = crypto.createHash('sha256').update(bytes).digest(); return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength); },
      randomUUID: crypto.randomUUID,
    },
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async source => {
      calls.push(['decode', source]); if (options.decode) return options.decode(source);
      if (options.decodeError) throw Error('private path');
      if (options.nativeBlob) return { type: options.type ?? 'image/jpeg', size: options.size ?? jpeg.length };
      return { type: options.type ?? 'image/jpeg', size: options.size ?? jpeg.length,
        arrayBuffer: async () => (options.bytes ?? jpeg).slice().buffer };
    } },
  };
  class Reader {
    readAsArrayBuffer(blob) {
      calls.push(['read-native-blob', blob.size]);
      queueMicrotask(() => {
        if (options.readerError) { this.onerror?.(); return; }
        this.result = (options.readerBytes ?? jpeg).slice().buffer;
        this.onload?.();
      });
    }
    abort() { this.onabort?.(); }
  }
  imports['@/lib/media/readBlobArrayBuffer'] = loadSource('rork-2026-main/expo/lib/media/readBlobArrayBuffer.ts', {
    globals: { FileReader: Reader, ArrayBuffer, setTimeout, clearTimeout },
  });
  const backup = loadSource(`rork-2026-main/expo/lib/events/privateEventCoverBackup${options.platform === 'android' ? '' : '.ios'}.ts`, {
    imports: {
      'expo-file-system': imports['expo-file-system'],
      expo: { requireOptionalNativeModule: name => {
        assert.equal(name, 'KurdLovePrivateDeviceBackup');
        if ('backupModule' in options) return options.backupModule;
        return { policyVersion: 1,
          prepareDirectory: owner => {
            backupCalls.push(['directory', owner, files.size]);
            return options.backup ? options.backup('directory', owner, undefined, files) : true;
          },
          protectFile: (owner, name) => {
            const reference = `file:///documents/kurdlove-event-covers-v1/${owner}/${name}`;
            assert.ok(files.has(reference), 'Only existing files can be protected');
            backupCalls.push(['file', owner, name, files.get(reference).length]);
            return options.backup ? options.backup('file', owner, name, files) : true;
          },
        };
      } },
    },
  });
  imports['./privateEventCoverBackup'] = backup;
  const locks = options.locks ?? sharedLocks();
  const ownership = loadSource('rork-2026-main/expo/lib/events/localEventCoverOwnership.native.ts', { imports: {
    ...imports, './localEventStorageLock': lockFixture('ios', locks).api,
  } });
  imports['./localEventCoverOwnership.native'] = ownership;
  const storage = loadSource('rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts', { imports: {
    'expo-crypto': imports['expo-crypto'], './localEventCoverOwnership.native': ownership,
    './localEventCoverReferences': loadSource('rork-2026-main/expo/lib/events/localEventCoverReferences.ts'),
  } });
  const api = loadSource('rork-2026-main/expo/lib/events/localEventCover.native.ts', { imports,
    globals: { URL, process: { env }, Uint8Array, setTimeout(fn, delay) { assert.equal(delay, 30000); timers.set(++serial, fn); return serial; }, clearTimeout(id) { timers.delete(id); } } });
  const scope = { ownerId: options.owner ?? 'owner-a', isCurrent: () => current };
  return { ...api, backup, backupCalls, ownership, storage, locks, files, calls, scope, env, timers, stale() { current = false; }, expire() { for (const fn of timers.values()) fn(); } };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  for (const platform of ['android', 'ios']) await test(`${platform} Blob without arrayBuffer uses the mobile reader and survives restart`, async () => {
    const f = fixture({ platform, nativeBlob: true });
    const saved = await f.prepareLocalEventCover('file:///cache/native.jpg', f.scope);
    assert.deepEqual(f.files.get(saved), jpeg);
    assert.equal(f.calls.filter(row => row[0] === 'read-native-blob').length, 1);
    const restarted = fixture({ platform, files: f.files, decodeError: true });
    assert.equal(await restarted.prepareLocalEventCover(saved, restarted.scope), saved);
    assert.equal(restarted.calls.some(row => row[0] === 'decode'), false);
  });
  for (const fault of [{ readerError: true }, { readerBytes: new Uint8Array(1) }]) await test(`Native Blob reader failure writes no file: ${JSON.stringify(fault)}`, async () => {
    const f = fixture({ platform: 'android', nativeBlob: true, ...fault });
    await assert.rejects(() => f.prepareLocalEventCover('file:///cache/native.jpg', f.scope), /^Error: Could not save cover$/);
    assert.equal(f.files.size, 0);
  });
  for (const source of ['file:///cache/picker.jpg', 'content://media/selected/1', 'data:image/jpeg;base64,/9j/']) {
    await test(`Durable sanitized bytes replace ${source.split(':')[0]} reference`, async () => {
      const f = fixture(), saved = await f.prepareLocalEventCover(source, f.scope);
      assert.match(saved, /^file:\/\/\/documents\/kurdlove-event-covers-v1\/[a-f0-9]{64}\/[a-f0-9]{64}\.jpg$/);
      assert.deepEqual(f.files.get(saved), jpeg); assert.equal(f.files.size, 1); assert.equal(f.timers.size, 0);
      assert.equal(f.calls.filter(row => row[0] === 'decode').length, 1);
      assert.ok(!f.calls.some(row => row[0] === 'delete' && (row[1] === source || row[1] === saved)));
    });
  }
  for (const source of ['', 'https://example.test/cover.jpg', 'http://example.test/cover.jpg']) await test(`Unchanged empty/remote cover: ${source}`, async () => {
    const f = fixture(); assert.equal(await f.prepareLocalEventCover(source), source); assert.deepEqual(f.calls, []);
  });
  for (const scope of [undefined, { ownerId: '' }, { ownerId: '../owner' }, { ownerId: 'a/b' }]) await test(`Invalid owner rejected: ${scope?.ownerId}`, async () => {
    const f = fixture(); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', scope), /^Error: Could not save cover$/); assert.equal(f.files.size, 0);
  });
  await test('Invalid project fails without disk writes', async () => {
    const f = fixture({ env: { EXPO_PUBLIC_SUPABASE_URL: 'bad url' } });
    await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope)); assert.equal(f.files.size, 0);
  });
  await test('Same project origin reuses bytes; owner and project differ', async () => {
    const f = fixture(), a = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    const again = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope); assert.equal(again, a); assert.equal(f.files.size, 1);
    const b = await f.prepareLocalEventCover('file:///cache/a.jpg', { ...f.scope, ownerId: 'owner-b' }); assert.notEqual(a, b);
    f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://one.example.test/path'; assert.equal(await f.prepareLocalEventCover(a, f.scope), a);
    f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://two.example.test'; const c = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope); assert.notEqual(a, c);
    assert.equal(f.files.size, 3);
  });
  await test('Managed image survives a new runtime without the picker source', async () => {
    const f = fixture(), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    const reloaded = fixture({ files: f.files, decodeError: true });
    assert.equal(await reloaded.prepareLocalEventCover(saved, reloaded.scope), saved);
    assert.equal(reloaded.calls.some(row => row[0] === 'decode'), false);
  });
  await test('Other owner/project managed images and path traversal are rejected without decoding', async () => {
    const f = fixture(), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    const attempts = [fixture({ files: f.files, owner: 'b' }), fixture({ files: f.files, env: { EXPO_PUBLIC_SUPABASE_URL: 'https://two.example.test' } })];
    for (const other of attempts) { await assert.rejects(() => other.prepareLocalEventCover(saved, other.scope)); assert.deepEqual(other.calls, []); }
    await assert.rejects(() => f.prepareLocalEventCover(saved.replace(/[^/]+$/, '../anything.jpg'), f.scope)); assert.equal(f.files.size, 1);
  });
  for (const mutation of ['missing', 'empty', 'corrupt']) await test(`Managed ${mutation} image fails without silently replacing it`, async () => {
    const f = fixture(), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    if (mutation === 'missing') f.files.delete(saved); else f.files.set(saved, mutation === 'empty' ? new Uint8Array() : new Uint8Array([255, 216, 255, 99]));
    const writes = f.calls.filter(row => row[0] === 'write').length;
    await assert.rejects(() => f.prepareLocalEventCover(saved, f.scope)); assert.equal(f.calls.filter(row => row[0] === 'write').length, writes);
  });
  for (const options of [{ decodeError: true }, { type: 'image/png' }, { size: 0 }, { size: 5242881 }, { size: 5 }, { bytes: new Uint8Array(6) }, { directoryError: true }]) {
    await test(`Invalid conversion/directory failure: ${JSON.stringify(options)}`, async () => {
      const f = fixture(options); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope), /^Error: Could not save cover$/); assert.equal(f.files.size, 0); assert.equal(f.timers.size, 0);
    });
  }
  for (const options of [{ writeError: true }, { moveError: true }]) await test(`Partial scratch file cleaned: ${JSON.stringify(options)}`, async () => {
    const f = fixture(options); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope)); assert.equal(f.files.size, 0);
    assert.ok(f.calls.some(row => row[0] === 'delete' && row[1].endsWith('.part')));
  });
  await test('Failed create never deletes a file it did not create', async () => {
    const f = fixture({ createError: true }); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope));
    assert.equal(f.files.size, 1); assert.equal(f.calls.some(row => row[0] === 'delete'), false);
  });
  await test('Cleanup failure does not widen deletion or expose private errors', async () => {
    const f = fixture({ writeError: true, deleteError: true }); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope), /^Error: Could not save cover$/);
    assert.equal(f.files.size, 3); assert.ok([...f.files.keys()].every(key => /\.(part|active|released)$/.test(key)));
  });
  await test('Lost move acknowledgement is reconciled without deleting the final image', async () => {
    const f = fixture({ lostAck: true }), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    assert.deepEqual(f.files.get(saved), jpeg); assert.equal(f.files.size, 1);
  });
  await test('Corrupt final bytes are never returned or automatically deleted', async () => {
    const f = fixture({ corruptMove: true }); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope));
    assert.equal(f.files.size, 1); assert.ok([...f.files.keys()][0].endsWith('.jpg'));
  });
  await test('Concurrent identical saves converge on one verified image', async () => {
    let release; const gate = new Promise(done => { release = done; });
    const f = fixture({ beforeMove: () => gate });
    const one = f.prepareLocalEventCover('file:///cache/a.jpg', f.scope), two = f.prepareLocalEventCover('file:///cache/b.jpg', f.scope);
    await tick(); release(); const a = await one, b = await two;
    assert.equal(a, b); assert.equal(f.files.size, 1); assert.deepEqual(f.files.get(a), jpeg);
  });
  await test('Stale account before preparation makes no calls', async () => {
    const f = fixture(); f.stale(); await assert.rejects(() => f.prepareLocalEventCover('file:///cache/a.jpg', f.scope)); assert.deepEqual(f.calls, []);
  });
  for (const exit of ['account', 'timeout']) await test(`Late decoder after ${exit} cannot write files`, async () => {
    let release; const f = fixture({ decode: () => new Promise(done => { release = done; }) });
    const pending = f.prepareLocalEventCover('file:///cache/a.jpg', f.scope); await tick();
    if (exit === 'timeout') { f.expire(); await assert.rejects(pending); } else f.stale();
    release({ type: 'image/jpeg', size: jpeg.length, arrayBuffer: async () => jpeg.buffer });
    await assert.rejects(pending); await tick(); assert.equal(f.files.size, 0); assert.equal(f.timers.size, 0);
  });
  for (const exit of ['account', 'timeout']) await test(`Late move after ${exit} retains final bytes but never confirms`, async () => {
    let release; const f = fixture({ beforeMove: () => new Promise(done => { release = done; }) });
    const pending = f.prepareLocalEventCover('file:///cache/a.jpg', f.scope); await tick();
    if (exit === 'timeout') { f.expire(); await assert.rejects(pending); } else f.stale();
    release(); await assert.rejects(pending); await tick(); assert.equal(f.files.size, 1); assert.ok([...f.files.keys()][0].endsWith('.jpg'));
  });
  await test('Form passes initiating account; same native cover survives journal recovery and journal removal', async () => {
    const form = formFixture('event', { local: true, media: true }), native = fixture(), store = recoveryFixture();
    form.globals.coverImageUrl = 'file:///cache/a.jpg';
    form.globals.prepareLocalEventCover = async (uri, scope) => {
      assert.equal(scope.ownerId, 'a'); assert.equal(scope.isCurrent, form.globals.account.isCurrent);
      return native.prepareLocalEventCover(uri, scope);
    };
    form.globals.retainLocalEventRecovery = store.api.retainLocalEventRecovery;
    form.globals.prependLocalEvent = async event => { await store.events.prependLocalEvent(event); throw Error('lost ack'); };
    await form.save(); store.reload(); const journal = await store.api.readLocalEventRecovery('a');
    assert.ok(native.files.has(journal.event.cover)); assert.equal(journal.event.cover, form.globals.localEventAttempt.current.cover);
    await store.api.clearLocalEventRecovery('a', journal.event);
    assert.equal((await store.events.fetchLocalEvent(journal.event.id)).cover, journal.event.cover); assert.ok(native.files.has(journal.event.cover));
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { fixture, jpeg };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
