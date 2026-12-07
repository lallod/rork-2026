const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
const app = 'rork-2026-main/expo/lib/i18n/';
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const native = { storage: new Map(), downloads: [], writes: [] };
function load(relative) {
  let file = path.resolve(root, relative); if (!file.startsWith(root + path.sep)) throw new Error('Unexpected module');
  if (!file.endsWith('.ts')) file += '.ts'; if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    if (name === '@react-native-async-storage/async-storage') return { getAllKeys: async () => [...native.storage.keys()],
      removeItem: async key => { native.storage.delete(key); }, getItem: async key => native.storage.get(key) ?? null,
      setItem: async (key, raw) => { native.writes.push(key); native.storage.set(key, raw); } };
    if (name === 'expo-crypto') return { CryptoDigestAlgorithm: { SHA256: 'fixture-sha256' }, digestStringAsync: async (algorithm, raw) => { assert.equal(algorithm, 'fixture-sha256'); return sha(raw); } };
    if (name === 'react-native') return { Platform: { OS: 'ios' } };
    if (name === 'expo/fetch') return { fetch: async (url, init) => { native.downloads.push({ url, init }); return response(native.raw, { url }); } };
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports); cache.set(file, module.exports); return module.exports;
}
const contract = load('packages/shared/src/languagePackContract.ts');
const loader = load(app + 'languagePackLoader.ts');
const transport = load(app + 'languagePackTransport.ts');
const device = load(app + 'languagePackDevice.ts');
const build = { scope: sha('isolated-staging'), sourceHash: sha('isolated-source'), appVersion: '1.2.3', locale: 'ckb-IQ',
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'RudawRegular+SoraniBold', publicOrigin: 'https://fixture.invalid',
  sources: ['Hello {{name}}', 'Continue', 'Same source', '__proto__', 'constructor'] };
function pack(version = 2, target = build, messages = [{ source: 'Hello {{name}}', value: '\u0633\u06b5\u0627\u0648 {{name}}' }]) {
  return { format: contract.LANGUAGE_PACK_FORMAT, sourceHash: target.sourceHash, appVersion: target.appVersion,
    templateVersion: 'kurdlove.named-interpolation.v1', locale: target.locale, direction: target.direction,
    fallbackLocale: target.fallbackLocale, fontId: target.fontId, version, messages };
}
const encoded = (value = pack()) => { const raw = JSON.stringify(value); return { raw, pin: { sha256: sha(raw), bytes: Buffer.byteLength(raw), version: value.version } }; };
const current = encoded(), previous = encoded(pack(1, build, [{ source: 'Hello {{name}}', value: 'Previous {{name}}' }]));
const policy = { scope: build.scope, active: current.pin, fallback: previous.pin };
const response = (raw, patch = {}) => ({ status: 200, redirected: false, url: 'https://fixture.invalid/pack.json',
  headers: new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(Buffer.byteLength(raw)) }),
  body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(raw)); c.close(); } }), ...patch });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let n = 0; n < 30; n++) await Promise.resolve(); };
function fixture(options = {}) {
  const store = new Map(), writes = [], reads = [], downloads = [], digests = [];
  const dependencies = { storage: { getItem: async key => { reads.push(key); return store.get(key) ?? null; },
    setItem: async (key, raw) => { writes.push(key); store.set(key, raw); } },
    sha256: async raw => { digests.push(raw); return sha(raw); }, download: async (url, bytes, signal) => {
      downloads.push({ url, bytes, signal }); return current.raw;
    }, ...options.dependencies };
  return { store, writes, reads, downloads, digests, dependencies,
    controller: loader.createLanguagePackLoader(options.build || build, options.policy === undefined ? policy : options.policy, dependencies) };
}
const checks = [];
let catalogCoverage = null;
async function check(name, fn) { try { await fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } }
async function main() {
  await check('Canonical Sorani pack retains exact shaping, interpolation and metadata', () => {
    const value = encoded(pack(2, build, [{ source: 'Hello {{name}}', value: '\u0626\u06d5\u200c\u06cc {{name}}' }]));
    assert.deepEqual(contract.decodeLanguagePack(value.raw, build, value.pin), JSON.parse(value.raw));
  });
  await check('Every compatibility field rejects a wrong app/source/language/direction/font/grammar/version', () => {
    for (const [key, value] of Object.entries({ format: 'other', sourceHash: sha('other'), appVersion: '1.2.4', templateVersion: 'ICU', locale: 'en-US', direction: 'ltr', fallbackLocale: 'ar', fontId: 'OtherFont', version: 99 })) {
      const raw = JSON.stringify({ ...pack(), [key]: value });
      assert.throws(() => contract.decodeLanguagePack(raw, build, { ...current.pin, bytes: Buffer.byteLength(raw) }), error => error.code === 'INCOMPATIBLE_PACK');
    }
  });
  await check('Duplicate JSON keys, extra authority/URL fields and noncanonical bytes are rejected', () => {
    for (const raw of [current.raw.replace('"format":', '"version":2,"format":'), current.raw + '\n', JSON.stringify({ ...pack(), approved: true }), JSON.stringify({ ...pack(), scriptUrl: 'https://evil.invalid' })]) {
      assert.throws(() => contract.decodeLanguagePack(raw, build, { ...current.pin, bytes: Buffer.byteLength(raw) }));
    }
  });
  await check('Unknown/duplicate/unsorted messages and empty/oversized/invalid-Unicode values cannot load', () => {
    for (const messages of [[], [{ source: 'Unknown', value: 'x' }], [{ source: 'Continue', value: '' }], [{ source: 'Continue', value: 'x'.repeat(32768) }],
      [{ source: 'Continue', value: '\ud800' }], [{ source: 'Continue', value: '\u0000' }], [{ source: 'Continue', value: 'x' }, { source: 'Continue', value: 'y' }],
      [{ source: 'Hello {{name}}', value: 'Hello {{name}}' }, { source: 'Continue', value: 'x' }]]) {
      const { raw, pin } = encoded(pack(2, build, messages)); assert.throws(() => contract.decodeLanguagePack(raw, build, pin));
    }
  });
  await check('Malformed/plural/executable expressions and changed parameter occurrence counts fail closed', () => {
    for (const value of ['Hello {name}', 'Hello {{other}}', 'Hello {{name}} {{name}}', '{count, plural, one{one}}', '{{eval(x)}}', 'Hello']) {
      const entry = encoded(pack(2, build, [{ source: 'Hello {{name}}', value }])); assert.throws(() => contract.decodeLanguagePack(entry.raw, build, entry.pin));
    }
  });
  await check('Raw package and exact UTF-8 byte budgets reject truncated or inflated content', () => {
    assert.equal(contract.languagePackByteLength('\u0626\ud83d\udc9a'), Buffer.byteLength('\u0626\ud83d\udc9a'));
    assert.throws(() => contract.decodeLanguagePack(current.raw, build, { ...current.pin, bytes: current.pin.bytes - 1 }));
    assert.throws(() => contract.decodeLanguagePack('x'.repeat(contract.LANGUAGE_PACK_LIMITS.bytes + 1), build, current.pin), error => error.code === 'PACK_TOO_LARGE');
  });
  await check('Release policy rejects missing trust fields, wrong scope and malformed/doubled pins', () => {
    for (const release of [{ ...policy, scope: sha('production') }, { ...policy, verified: true }, { ...policy, active: null }, { ...policy, fallback: current.pin },
      { ...policy, active: { ...current.pin, sha256: current.pin.sha256 + '\n' } }, { ...policy, active: { ...current.pin, bytes: 0 } },
      { ...policy, active: { ...current.pin, version: 0 } }, { ...policy, active: { ...current.pin, bytes: contract.LANGUAGE_PACK_LIMITS.bytes + 1 } }]) assert.throws(() => loader.createLanguagePackLoader(build, release, {}));
    for (const publicOrigin of ['http://fixture.invalid', 'https://a:b@fixture.invalid', 'https://fixture.invalid/', 'https://fixture.invalid?token=secret']) assert.throws(() => loader.createLanguagePackLoader({ ...build, publicOrigin }, policy, {}));
  });
  await check('No approved release or explicit bundled rollback performs no storage, digest or network work', async () => {
    for (const p of [null, { scope: build.scope, active: null, fallback: null }]) {
      const f = fixture({ policy: p }); const result = await f.controller.load();
      assert.equal(result.kind, 'bundled'); assert.equal(f.reads.length + f.writes.length + f.downloads.length + f.digests.length, 0);
    }
  });
  await check('Build version and font identifiers reject trailing line terminators', () => {
    for (const ending of ['\n', '\r', '\r\n', '\u2028', '\u2029']) {
      for (const key of ['appVersion', 'fontId']) {
        assert.throws(() => contract.validateLanguagePackBuild({ ...build, [key]: build[key] + ending }), error => error.code === 'INVALID_RELEASE');
      }
    }
  });
  await check('New valid download is verified, written in one value and independently read back', async () => {
    const f = fixture(), result = await f.controller.load(); assert.equal(result.kind, 'package'); assert.equal(result.origin, 'download'); assert.equal(result.persisted, true);
    assert.equal(f.downloads[0].url, contract.languagePackUrl(build, current.pin)); assert.equal(f.writes.length, 1); assert.equal(f.reads.length, 2);
    assert.equal(f.store.get(f.writes[0]), current.raw); assert.equal(result.messages['Hello {{name}}'], pack().messages[0].value);
    assert.ok(Object.isFrozen(result.messages));
  });
  await check('Cold offline load validates persisted bytes against the trusted pin, without downloading', async () => {
    const f = fixture(); await f.controller.load(); const restarted = loader.createLanguagePackLoader(build, policy, f.dependencies);
    const result = await restarted.load({ offline: true }); assert.equal(result.origin, 'cache'); assert.equal(f.downloads.length, 1); assert.equal(f.digests.length, 2);
  });
  await check('Corrupt download/cache falls back only to an explicitly pinned previous cache', async () => {
    const f = fixture({ dependencies: { download: async () => current.raw.replace('ckb-IQ', 'en-US') } });
    f.store.set(contract.languagePackCacheKey(build, current.pin), current.raw + 'bad'); f.store.set(contract.languagePackCacheKey(build, previous.pin), previous.raw);
    const result = await f.controller.load(); assert.equal(result.origin, 'fallback-cache'); assert.equal(result.version, 1); assert.equal(f.writes.length, 0);
    assert.equal(f.store.get(contract.languagePackCacheKey(build, previous.pin)), previous.raw);
  });
  await check('A correct-shaped package with the wrong hash is never stored or accepted', async () => {
    const changed = encoded(pack(2, build, [{ source: 'Hello {{name}}', value: 'Changed {{name}}' }]));
    const f = fixture({ policy: { scope: build.scope, active: { ...current.pin, bytes: changed.pin.bytes }, fallback: null }, dependencies: { download: async () => changed.raw } });
    const result = await f.controller.load(); assert.equal(result.kind, 'bundled'); assert.ok(result.issues.includes('HASH_MISMATCH')); assert.equal(f.writes.length, 0);
  });
  await check('Absent or malformed fallback uses the original bundled translation, not cached arbitrary versions', async () => {
    const f = fixture(); f.store.set(contract.languagePackCacheKey(build, previous.pin), 'broken');
    const result = await f.controller.load({ offline: true }); assert.equal(result.kind, 'bundled');
    assert.equal(loader.resolveLanguagePackText(result, 'Continue', source => `bundled:${source}`), 'bundled:Continue');
    assert.equal(f.downloads.length, 0);
  });
  await check('Storage rejection still permits valid session text but never claims offline persistence', async () => {
    const f = fixture({ dependencies: { storage: { getItem: async () => null, setItem: async () => { throw Error('Quota'); } } } });
    const result = await f.controller.load(); assert.equal(result.kind, 'package'); assert.equal(result.persisted, false); assert.ok(result.issues.includes('CACHE_WRITE_FAILED'));
  });
  await check('A partial write/readback mismatch is not confirmed and preserves the previous immutable cache', async () => {
    const store = new Map([[contract.languagePackCacheKey(build, previous.pin), previous.raw]]);
    const f = fixture({ dependencies: { storage: { getItem: async key => store.get(key) ?? null, setItem: async (key, raw) => store.set(key, raw.slice(0, 40)) } } });
    const result = await f.controller.load(); assert.equal(result.persisted, false); assert.ok(result.issues.includes('CACHE_WRITE_UNCONFIRMED'));
    const offline = await f.controller.load({ offline: true }); assert.equal(offline.origin, 'fallback-cache'); assert.equal(store.get(contract.languagePackCacheKey(build, previous.pin)), previous.raw);
  });
  await check('Explicit rollback selects the authorized older pack, not the cache with the largest version', async () => {
    const f = fixture({ policy: { scope: build.scope, active: previous.pin, fallback: null } });
    f.store.set(contract.languagePackCacheKey(build, current.pin), current.raw); f.store.set(contract.languagePackCacheKey(build, previous.pin), previous.raw);
    const result = await f.controller.load({ offline: true }); assert.equal(result.version, 1); assert.equal(result.sha256, previous.pin.sha256); assert.equal(f.downloads.length, 0);
  });
  await check('Revoked/omitted versions cannot be rediscovered through user-controlled cache pointers', async () => {
    const f = fixture({ policy: { scope: build.scope, active: current.pin, fallback: null } });
    f.store.set(contract.languagePackCacheKey(build, previous.pin), previous.raw); f.store.set('active-language-pack', previous.raw);
    assert.equal((await f.controller.load({ offline: true })).kind, 'bundled'); assert.equal(f.reads.length, 1);
  });
  await check('Project/environment, source and locale cache boundaries do not overlap', () => {
    const key = contract.languagePackCacheKey(build, current.pin);
    for (const patch of [{ scope: sha('production') }, { sourceHash: sha('new-source') }, { locale: 'en-US' }]) assert.notEqual(contract.languagePackCacheKey({ ...build, ...patch }, current.pin), key);
  });
  await check('Captured build and release cannot mutate underneath an in-flight operation', async () => {
    const b = structuredClone(build), p = structuredClone(policy), f = fixture({ build: b, policy: p });
    b.sources.length = 0; b.publicOrigin = 'https://evil.invalid'; p.active.sha256 = sha('other');
    const result = await f.controller.load(); assert.equal(result.kind, 'package'); assert.ok(f.downloads[0].url.startsWith(build.publicOrigin));
  });
  await check('Cancellation ignores a late download and prevents a cache write', async () => {
    const delayed = deferred(), f = fixture({ dependencies: { download: () => delayed.promise } });
    const pending = f.controller.load(); await flush(); f.controller.cancel(); assert.equal((await pending).kind, 'cancelled');
    delayed.resolve(current.raw); await flush(); assert.equal(f.writes.length, 0);
  });
  await check('New load supersedes an earlier one without old errors/results winning', async () => {
    const delayed = deferred(); let count = 0;
    const f = fixture({ dependencies: { download: async () => ++count === 1 ? delayed.promise : current.raw } });
    const first = f.controller.load(); await flush(); const second = f.controller.load();
    assert.equal((await second).kind, 'package'); assert.equal((await first).kind, 'cancelled'); delayed.reject(Error('late failure')); await flush(); assert.equal(f.writes.length, 1);
  });
  await check('Hung storage/digest/download operations are bounded and late completions cannot continue work', async () => {
    const original = global.setTimeout; global.setTimeout = (fn, ms, ...args) => original(fn, ms === 10000 ? 15 : ms, ...args);
    try {
      for (const step of ['read', 'digest', 'download']) {
        const held = deferred(); const dependencies = step === 'read' ? { storage: { getItem: () => held.promise, setItem: async () => assert.fail('late write') } }
          : step === 'digest' ? { sha256: () => held.promise } : { download: () => held.promise };
        const f = fixture({ dependencies }); const result = await f.controller.load(); assert.equal(result.kind, 'bundled'); assert.ok(result.issues.includes('LOAD_TIMEOUT'));
        held.resolve(step === 'digest' ? current.pin.sha256 : current.raw); await flush(); assert.equal(f.writes.length, 0);
      }
    } finally { global.setTimeout = original; }
  });
  await check('Concurrent controllers write only the same immutable bytes with no shared active pointer', async () => {
    const f = fixture(), other = loader.createLanguagePackLoader(build, policy, f.dependencies);
    const results = await Promise.all([f.controller.load(), other.load()]); assert.ok(results.every(result => result.kind === 'package'));
    assert.equal(f.store.size, 1); assert.deepEqual([...new Set(f.writes)], [contract.languagePackCacheKey(build, current.pin)]);
  });
  await check('An already-started storage write can finish after cancellation but cannot activate or revive a revoked pack', async () => {
    const delayed = deferred(), store = new Map(); let started = false;
    const storage = { getItem: async key => store.get(key) ?? null, setItem: async (key, raw) => {
      started = true; await delayed.promise; store.set(key, raw);
    } };
    const f = fixture({ dependencies: { storage } }); const pending = f.controller.load(); await flush();
    assert.equal(started, true); f.controller.cancel(); assert.equal((await pending).kind, 'cancelled');
    delayed.resolve(); await flush(); assert.equal(store.size, 1);
    assert.equal(store.get(contract.languagePackCacheKey(build, current.pin)), current.raw);
    const revoked = loader.createLanguagePackLoader(build, { scope: build.scope, active: null, fallback: null }, f.dependencies);
    assert.equal((await revoked.load({ offline: true })).kind, 'bundled'); assert.equal(f.downloads.length, 1);
  });
  await check('Exact source overrides preserve bundled fallback and cannot pollute object prototypes', async () => {
    const value = encoded(pack(2, build, [{ source: '__proto__', value: 'safe' }, { source: 'constructor', value: 'also safe' }]));
    const f = fixture({ policy: { scope: build.scope, active: value.pin, fallback: null }, dependencies: { download: async () => value.raw } });
    const result = await f.controller.load(); assert.equal(Object.getPrototypeOf(result.messages), null);
    assert.equal(loader.resolveLanguagePackText(result, '__proto__', () => 'fallback'), 'safe'); assert.equal(loader.resolveLanguagePackText(result, 'Continue', () => 'bundled'), 'bundled');
    assert.equal(Object.prototype.polluted, undefined);
  });
  await check('A future LTR locale and future RTL locale use explicit build metadata without enabling them in the app', async () => {
    for (const [locale, direction, fontId] of [['fr-FR', 'ltr', 'System'], ['ar', 'rtl', 'ArabicFont']]) {
      const target = { ...build, locale, direction, fontId }; const value = encoded(pack(1, target, [{ source: 'Continue', value: 'fixture value' }]));
      const f = fixture({ build: target, policy: { scope: target.scope, active: value.pin, fallback: null }, dependencies: { download: async () => value.raw } });
      assert.equal((await f.controller.load()).kind, 'package');
    }
  });
  await check('Compatible real catalog entries form a bounded package and excluded templates stay explicit', () => {
    const snapshot = require('./admin-language-snapshot.cjs').syncSnapshot(true);
    const template = load('packages/shared/src/languageTemplateRules.ts');
    const entries = snapshot.rows.filter(row => !template.languageTemplateIssue(row.source, row.translation));
    const target = { ...build, sourceHash: snapshot.sourceHash, sources: snapshot.rows.map(row => row.source) };
    const value = encoded(pack(1, target, entries.map(row => ({ source: row.source, value: row.translation })).sort((a, b) => a.source < b.source ? -1 : 1)));
    assert.ok(value.pin.bytes < contract.LANGUAGE_PACK_LIMITS.bytes); assert.ok(contract.decodeLanguagePack(value.raw, target, value.pin).messages.length > 4000);
    catalogCoverage = { sourceHash: snapshot.sourceHash, totalEntries: snapshot.rows.length, compatibleEntries: entries.length,
      packageBytes: value.pin.bytes, excluded: snapshot.rows.filter(row => template.languageTemplateIssue(row.source, row.translation)).map(row => ({ id: row.id,
        reason: template.languageTemplateIssue(row.source, row.translation) })) };
  });
  await check('Streamed transport handles UTF-8 split within Sorani characters and sends no credentials', async () => {
    const bytes = new TextEncoder().encode(current.raw); let position = 0;
    const body = new ReadableStream({ pull(c) { if (position < bytes.length) c.enqueue(bytes.slice(position, ++position)); else c.close(); } });
    const result = await transport.downloadLanguagePack(async (url, init) => { assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error'); assert.deepEqual(init.headers, { Accept: 'application/json' });
      return response(current.raw, { body, url }); }, 'https://fixture.invalid/pack.json', current.pin.bytes, new AbortController().signal);
    assert.equal(result, current.raw);
  });
  await check('HTTP errors, redirects, wrong final URL/MIME/length and absent streams are rejected', async () => {
    for (const patch of [{ status: 403 }, { redirected: true }, { url: 'https://evil.invalid' }, { headers: new Headers({ 'Content-Type': 'text/html' }) },
      { headers: new Headers({ 'Content-Type': 'application/json', 'Content-Length': '1' }) }, { body: null }]) {
      await assert.rejects(() => transport.downloadLanguagePack(async () => response(current.raw, patch), 'https://fixture.invalid/pack.json', current.pin.bytes, new AbortController().signal));
    }
  });
  await check('Missing length headers cannot hide oversized, truncated or invalid UTF-8 streams', async () => {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    for (const raw of [current.raw + 'x', current.raw.slice(0, -1)]) await assert.rejects(() => transport.downloadLanguagePack(async () => response(raw, { headers }), 'https://fixture.invalid/pack.json', current.pin.bytes, new AbortController().signal));
    const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([0xff, 0xff])); c.close(); } });
    await assert.rejects(() => transport.downloadLanguagePack(async () => response('xx', { headers, body }), 'https://fixture.invalid/pack.json', 2, new AbortController().signal));
  });
  await check('Abort cancels an in-progress stream and rejects partial content', async () => {
    const control = new AbortController(); let cancelled = false;
    const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('part')); }, cancel() { cancelled = true; } });
    const task = transport.downloadLanguagePack(async () => response(current.raw, { body }), 'https://fixture.invalid/pack.json', current.pin.bytes, control.signal);
    await flush(); control.abort(); await assert.rejects(task); assert.equal(cancelled, true);
  });
  await check('Actual device adapter wires installed Expo fetch/crypto and AsyncStorage contracts without auth', async () => {
    native.raw = current.raw; const active = device.createDeviceLanguagePackLoader(build, policy);
    const result = await active.load(); assert.equal(result.origin, 'download'); assert.equal(result.persisted, true);
    assert.equal(native.downloads[0].init.credentials, 'omit'); assert.equal(native.writes.length, 1);
    assert.equal((await device.createDeviceLanguagePackLoader(build, policy).load({ offline: true })).origin, 'cache');
  });
  await check('Installed Expo UTF-8 decoder preserves split Sorani/emoji bytes and rejects malformed or BOM-prefixed packs', async () => {
    const original = global.TextDecoder;
    global.TextDecoder = load('rork-2026-main/expo/node_modules/expo/src/winter/TextDecoder.ts').TextDecoder;
    assert.equal(typeof global.TextDecoder, 'function');
    try {
      const value = encoded(pack(2, build, [{ source: 'Hello {{name}}', value: '\u0626\u06d5\u200c\u06cc \ud83d\udc9a {{name}}' }]));
      const bytes = new TextEncoder().encode(value.raw); let position = 0;
      const body = new ReadableStream({ pull(c) { if (position < bytes.length) c.enqueue(bytes.slice(position, ++position)); else c.close(); } });
      const raw = await transport.downloadLanguagePack(async url => response(value.raw, { body, url }), 'https://fixture.invalid/pack.json', value.pin.bytes, new AbortController().signal);
      assert.equal(raw, value.raw); assert.deepEqual(contract.decodeLanguagePack(raw, build, value.pin), JSON.parse(raw));
      for (const badBytes of [new Uint8Array([0xff]), new Uint8Array([0xd8]), new Uint8Array([0xed, 0xa0, 0x80])]) {
        const badBody = new ReadableStream({ start(c) { c.enqueue(badBytes); c.close(); } });
        await assert.rejects(() => transport.downloadLanguagePack(async url => response('x', { url, body: badBody, headers: new Headers({ 'Content-Type': 'application/json' }) }), 'https://fixture.invalid/pack.json', badBytes.length, new AbortController().signal));
      }
      const withBom = '\ufeff' + value.raw;
      const bomRaw = await transport.downloadLanguagePack(async url => response(withBom, { url }), 'https://fixture.invalid/pack.json', Buffer.byteLength(withBom), new AbortController().signal);
      assert.equal(bomRaw, withBom);
      assert.throws(() => contract.decodeLanguagePack(bomRaw, build, { ...value.pin, bytes: Buffer.byteLength(withBom) }));
    } finally { global.TextDecoder = original; }
  });
  await check('Current application startup/resolver use the package bridge with no approved release and only two languages', () => {
    const index = fs.readFileSync(app + 'index.ts', 'utf8'), context = fs.readFileSync('rork-2026-main/expo/contexts/LanguageContext.tsx', 'utf8');
    assert.match(index, /appLanguagePacks\.lookup/); assert.match(context, /appLanguagePacks\.start\(language\)/);
    assert.match(fs.readFileSync(app + 'languagePackRelease.ts', 'utf8'), /PINNED_LANGUAGE_RELEASE: PinnedAppLanguageRelease \| null = null/);
    assert.equal(require('./admin-language-snapshot.cjs').syncSnapshot(true).languages.length, 2);
    const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'language_pack_compatibility');
    assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/language-pack-check.cjs');
  });
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'),
    scope: 'Isolated app loader, bounded transport and device adapter with memory storage and mocked Expo network/crypto/storage primitives; the installed Expo pure-JavaScript UTF-8 decoder is executed separately. Startup behavior has a separate integration suite. No live pack, admin activation, new locale, physical device, credential or network request.',
    catalogCoverage, sourceSha256: Object.fromEntries(['packages/shared/src/languagePackContract.ts',
      ...['languagePackLoader.ts', 'languagePackTransport.ts', 'languagePackDevice.ts'].map(file => app + file),
      'scripts/language-pack-check.cjs', 'rork-2026-main/expo/node_modules/expo/src/winter/TextDecoder.ts'].map(file => [file, sha(fs.readFileSync(path.resolve(root, file)))])), checks };
  if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'pack-results.json'), JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
