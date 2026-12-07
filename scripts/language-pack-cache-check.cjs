const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, sha } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const app = 'rork-2026-main/expo/lib/i18n/';
const { createLanguagePackCache, createPlatformLanguagePackCache, isLanguagePackCacheKey, LANGUAGE_CACHE_LIMITS: limits } = load(app + 'languagePackCache.ts');
const { languagePackCacheKey: key, LANGUAGE_PACK_LIMITS } = load('packages/shared/src/languagePackContract.ts');
const { createLanguagePackLoader } = load(app + 'languagePackLoader.ts');
const { createAppLanguagePackRuntime } = load(app + 'languagePackRuntime.ts');
const build = { scope: sha('scope'), sourceHash: sha('source'), locale: 'ckb-IQ', direction: 'rtl',
  appVersion: '1.2.3', fallbackLocale: 'en-US', fontId: 'RudawRegular', publicOrigin: 'https://fixture.invalid', sources: ['Continue'] };
function pack(version, target = build, text = '\u0626\u06d5\u200c\u06cc') {
  const raw = JSON.stringify({ format: 'kurdlove.language-pack.v1', sourceHash: target.sourceHash, appVersion: target.appVersion,
    templateVersion: 'kurdlove.named-interpolation.v1', locale: target.locale, direction: target.direction,
    fallbackLocale: target.fallbackLocale, fontId: target.fontId, version, messages: [{ source: 'Continue', value: text }] });
  return { raw, pin: { sha256: sha(raw), bytes: Buffer.byteLength(raw), version } };
}
const active = pack(3), fallback = pack(2), old = pack(1), policy = { scope: build.scope, active: active.pin, fallback: fallback.pin };
const checks = [];
const check = async (name, work) => { try { await work(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } };
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function fixture(overrides = {}) {
  const rows = new Map(), reads = [], writes = [], removed = [];
  const storage = { getAllKeys: async () => [...rows.keys()], getItem: async k => { reads.push(k); return rows.get(k) ?? null; },
    setItem: async (k, raw) => { writes.push(k); rows.set(k, raw); },
    removeItem: async k => { removed.push(k); rows.delete(k); }, ...overrides };
  const cache = createLanguagePackCache(storage);
  return { rows, reads, writes, removed, storage, cache, view: cache.open(build, policy),
    seed(p, b = build) { rows.set(key(b, p.pin), p.raw); },
    loader(release = policy) { return createLanguagePackLoader(build, release, { storage: cache.open(build, release),
      sha256: async raw => sha(raw), download: async () => active.raw }); } };
}
async function main() {
  await check('Only exact owned v1 keys with canonical locale can be removed', () => {
    assert.equal(isLanguagePackCacheKey(key(build, active.pin)), true);
    for (const value of ['auth', 'kurdlove.language-pack.v2.' + 'x'.repeat(200), key(build, active.pin) + '\n',
      key(build, active.pin) + '.extra', key(build, active.pin).replace('ckb-IQ', 'CKB-iq'), key(build, active.pin).replace(build.scope, '../private')])
      assert.equal(isLanguagePackCacheKey(value), false);
  });
  await check('Opening or rejecting a policy performs no storage work', () => {
    const f = fixture(); assert.equal(f.reads.length + f.writes.length + f.removed.length, 0);
    assert.throws(() => f.cache.open(build, { ...policy, scope: sha('other') }));
    const c = new AbortController(); c.abort(); assert.throws(() => f.cache.open(build, policy, c.signal));
  });
  await check('Current and fallback survive; stale own packs are removed without reading private data', async () => {
    const f = fixture(); f.seed(active); f.seed(fallback); f.seed(old);
    f.rows.set('user.credentials', 'PRIVATE'); f.rows.set(key(build, old.pin) + '.unknown', 'UNKNOWN');
    assert.equal(await f.view.getItem(key(build, active.pin)), active.raw);
    assert.equal(f.rows.get(key(build, fallback.pin)), fallback.raw); assert.deepEqual(f.removed, [key(build, old.pin)]);
    assert.equal(f.rows.get('user.credentials'), 'PRIVATE'); assert.equal(f.reads.includes('user.credentials'), false);
    assert.equal(f.rows.get(key(build, old.pin) + '.unknown'), 'UNKNOWN');
  });
  await check('Old build, source and language cache entries are disposable, not user data', async () => {
    const f = fixture(); const other = { ...build, scope: sha('old build'), sourceHash: sha('old source'), locale: 'en-US', direction: 'ltr' };
    f.seed(pack(1, other), other); await f.view.prune(); assert.equal(f.rows.size, 0);
  });
  await check('Verified cache supports offline active and explicit fallback without downloading', async () => {
    const f = fixture(); f.seed(active); f.seed(fallback);
    assert.equal((await f.loader().load({ offline: true })).origin, 'cache'); f.rows.delete(key(build, active.pin));
    assert.equal((await f.loader().load({ offline: true })).origin, 'fallback-cache');
  });
  await check('UTF-8 limits allow only two bounded slots and reject oversized writes before mutation', async () => {
    const f = fixture(); await f.view.setItem(key(build, active.pin), active.raw); await f.view.setItem(key(build, fallback.pin), fallback.raw);
    assert.equal(limits.entries, 2); assert.equal(limits.bytes, 4 * 1024 * 1024);
    assert.ok([...f.rows.values()].reduce((n, raw) => n + Buffer.byteLength(raw), 0) <= limits.bytes);
    const count = f.writes.length;
    await assert.rejects(() => f.view.setItem(key(build, active.pin), 'x'.repeat(LANGUAGE_PACK_LIMITS.bytes + 1)));
    assert.equal(f.writes.length, count);
  });
  await check('Arbitrary keys and an unapproved third slot cannot be read or written', async () => {
    const f = fixture();
    for (const k of ['user.credentials', key(build, old.pin)]) {
      await assert.rejects(() => f.view.getItem(k), /CACHE_KEY_DENIED/);
      await assert.rejects(() => f.view.setItem(k, old.raw), /CACHE_KEY_DENIED/);
    }
    assert.equal(f.rows.size, 0);
  });
  await check('Corrupt or oversized retained slots are removed before any new write', async () => {
    const f = fixture(); f.rows.set(key(build, fallback.pin), 'x'.repeat(LANGUAGE_PACK_LIMITS.bytes + 1));
    await f.view.setItem(key(build, active.pin), active.raw);
    assert.equal(f.rows.size, 1); assert.equal(f.rows.get(key(build, active.pin)), active.raw);
  });
  await check('Warm reads also reconcile a malformed fallback slot', async () => {
    const f = fixture(); f.seed(active); f.rows.set(key(build, fallback.pin), 'broken');
    assert.equal(await f.view.getItem(key(build, active.pin)), active.raw); assert.equal(f.rows.size, 1);
  });
  await check('Same-format hash corruption never becomes trusted cache content', async () => {
    const f = fixture(); const altered = active.raw.replace('\u0626', '\u0628');
    assert.equal(Buffer.byteLength(altered), active.pin.bytes); assert.notEqual(sha(altered), active.pin.sha256);
    f.rows.set(key(build, active.pin), altered);
    assert.equal((await f.loader().load()).origin, 'download'); assert.equal(f.rows.get(key(build, active.pin)), active.raw);
  });
  await check('Explicit bundled withdrawal clears only managed cache and invalidates old handles', async () => {
    const f = fixture(); f.seed(active); f.seed(fallback); f.rows.set('private.draft', 'KEEP');
    await f.cache.open(build, { scope: build.scope, active: null, fallback: null }).prune();
    assert.deepEqual([...f.rows], [['private.draft', 'KEEP']]);
    await assert.rejects(() => f.view.setItem(key(build, active.pin), active.raw), /CACHE_CANCELLED/);
  });
  await check('Changing releases preserves the newly approved rollback pair only', async () => {
    const f = fixture(); f.seed(active); f.seed(fallback); const next = pack(4);
    const view = f.cache.open(build, { scope: build.scope, active: next.pin, fallback: active.pin });
    await view.setItem(key(build, next.pin), next.raw);
    assert.deepEqual([...f.rows.keys()].sort(), [key(build, active.pin), key(build, next.pin)].sort());
  });
  await check('Deletion failure blocks writes but does not block downloaded translations', async () => {
    const f = fixture({ removeItem: async () => { throw Error('storage error'); } }); f.seed(old);
    const result = await f.loader().load(); assert.equal(result.origin, 'download'); assert.equal(result.persisted, false);
    assert.equal(f.writes.length, 0); assert.equal(f.rows.get(key(build, old.pin)), old.raw);
  });
  await check('Unconfirmed native deletion cannot open quota for new writes', async () => {
    const f = fixture({ removeItem: async () => {} }); f.seed(old);
    await assert.rejects(() => f.view.setItem(key(build, active.pin), active.raw), /CACHE_CLEANUP_INCOMPLETE/); assert.equal(f.writes.length, 0);
  });
  await check('Failed corrupt-slot deletion cannot bypass the byte cap', async () => {
    const f = fixture({ removeItem: async () => {} }); f.rows.set(key(build, fallback.pin), 'broken');
    await assert.rejects(() => f.view.setItem(key(build, active.pin), active.raw), /CACHE_CLEANUP_INCOMPLETE/); assert.equal(f.writes.length, 0);
  });
  await check('Cleanup is batched and resumable after interruption without a mutable index', async () => {
    const f = fixture(); for (let i = 10; i < 10 + limits.removals + 2; i++) f.seed(pack(i));
    await assert.rejects(() => f.view.prune(), /CACHE_CLEANUP_INCOMPLETE/); assert.equal(f.removed.length, limits.removals);
    const restarted = createLanguagePackCache(f.storage).open(build, policy); await restarted.prune(); assert.equal(f.rows.size, 0);
  });
  await check('Excessive or invalid inventories fail closed before deletion or writes', async () => {
    for (const all of [Array.from({ length: limits.inventory + 1 }, (_, i) => 'private.' + i), [key(build, old.pin), key(build, old.pin)], [null]]) {
      const f = fixture({ getAllKeys: async () => all }); f.seed(old);
      await assert.rejects(() => f.view.setItem(key(build, active.pin), active.raw), /CACHE_INVENTORY_UNAVAILABLE/);
      assert.equal(f.writes.length + f.removed.length, 0);
    }
  });
  await check('Inventory failures leave unrelated and existing cache data unchanged', async () => {
    const f = fixture({ getAllKeys: async () => { throw Error('unavailable'); } }); f.seed(old);
    await assert.rejects(() => f.view.prune()); assert.equal(f.rows.get(key(build, old.pin)), old.raw);
  });
  await check('Single-runtime serialization prevents a late old write from escaping later withdrawal', async () => {
    const gate = deferred(), f = fixture(); const set = f.storage.setItem;
    f.storage.setItem = async (k, raw) => { await gate.promise; return set(k, raw); };
    const writing = f.view.setItem(key(build, active.pin), active.raw); await flush();
    const withdrawn = f.cache.open(build, { scope: build.scope, active: null, fallback: null }).prune();
    const rejected = assert.rejects(writing, /CACHE_CANCELLED/); gate.resolve(); await rejected; await withdrawn;
    assert.equal(f.rows.size, 0);
  });
  await check('Cancellation during inventory starts no further destructive or write work', async () => {
    const gate = deferred(), f = fixture({ getAllKeys: () => gate.promise }); f.seed(old);
    const c = new AbortController(), view = f.cache.open(build, policy, c.signal);
    const work = view.prune(); await flush(); c.abort(); gate.resolve([...f.rows.keys()]);
    await assert.rejects(work, /CACHE_CANCELLED/); assert.equal(f.writes.length + f.removed.length, 0);
  });
  await check('Pending work is bounded even when the native storage call does not settle', async () => {
    const gate = deferred(), f = fixture({ getAllKeys: () => gate.promise }); const jobs = [];
    for (let i = 0; i < limits.pending; i++) jobs.push(f.view.prune());
    await assert.rejects(() => f.view.prune(), /CACHE_BUSY/); gate.resolve([]); await Promise.all(jobs);
  });
  await check('Concurrent writes share two retained slots without evicting the approved fallback', async () => {
    const f = fixture(); f.seed(old);
    await Promise.all([f.view.setItem(key(build, active.pin), active.raw), f.view.setItem(key(build, fallback.pin), fallback.raw)]);
    assert.equal(f.rows.size, 2); assert.equal(f.rows.get(key(build, fallback.pin)), fallback.raw);
  });
  await check('Independent browser coordinators use one origin-wide lock and cannot exceed two retained slots', async () => {
    const f = fixture(); let tail = Promise.resolve(), held = 0, maximum = 0;
    const locks = { request: (name, work) => { assert.equal(name, 'kurdlove.language-pack.v1');
      const result = tail.then(async () => { held++; maximum = Math.max(maximum, held); try { return await work(); } finally { held--; } });
      tail = result.catch(() => {}); return result; } };
    const next = pack(4), a = createPlatformLanguagePackCache(f.storage, 'web', locks).open(build, policy);
    const b = createPlatformLanguagePackCache(f.storage, 'web', locks).open(build, { scope: build.scope, active: next.pin, fallback: active.pin });
    await Promise.all([a.setItem(key(build, fallback.pin), fallback.raw), b.setItem(key(build, next.pin), next.raw), a.setItem(key(build, active.pin), active.raw)]);
    assert.equal(maximum, 1); assert.ok(f.rows.size <= 2);
  });
  await check('Browsers without shared-lock support never write or delete persistent cache', async () => {
    const f = fixture(); f.seed(old); const view = createPlatformLanguagePackCache(f.storage, 'web').open(build, policy);
    await assert.rejects(() => view.setItem(key(build, active.pin), active.raw), /CACHE_COORDINATION_UNAVAILABLE/);
    await assert.rejects(() => view.prune(), /CACHE_COORDINATION_UNAVAILABLE/);
    assert.equal(f.writes.length + f.reads.length + f.removed.length, 0); assert.equal(f.rows.size, 1);
  });
  await check('A failed shared lock cannot fall back to unsafe unlocked persistence', async () => {
    const f = fixture(); const view = createPlatformLanguagePackCache(f.storage, 'web', { request: async () => { throw Error('lock unavailable'); } }).open(build, policy);
    await assert.rejects(() => view.setItem(key(build, active.pin), active.raw)); assert.equal(f.writes.length + f.removed.length, 0);
  });
  await check('Partial successful write with lost acknowledgement remains disposable and validated on restart', async () => {
    const f = fixture(); f.storage.setItem = async (k, raw) => { f.rows.set(k, raw); throw Error('lost acknowledgement'); };
    assert.equal((await f.loader().load()).persisted, false);
    const restarted = createLanguagePackCache(f.storage).open(build, policy);
    assert.equal(await restarted.getItem(key(build, active.pin)), active.raw);
  });
  await check('Fresh authority withdrawal requests cleanup without delaying bundled text; default-off does nothing', async () => {
    const identity = { schemaVersion: 1, sourceHash: build.sourceHash, appVersion: build.appVersion, sources: build.sources,
      languages: [{ code: 'ckb', locale: build.locale, direction: build.direction, fallbackLocale: build.fallbackLocale, fontId: build.fontId }] };
    let cleanups = 0;
    const dependencies = { sha256: async () => build.scope, createLoader: async () => { throw Error('unexpected'); },
      readAuthority: async () => ({ sequence: 1, expiresAt: Date.now() + 60000, release: { scope: build.scope, active: null, fallback: null } }),
      reconcileCache: async (_, release, signal) => { assert.equal(signal.aborted, false); assert.equal(release.active, null); cleanups++; throw Error('cleanup unavailable'); } };
    const config = { environment: 'staging', projectOrigin: 'https://db.fixture.invalid', publicOrigin: build.publicOrigin,
      sourceHash: build.sourceHash, appVersion: build.appVersion, authority: true, releases: {} };
    const runtime = createAppLanguagePackRuntime(identity, config, { name: 'staging', projectOrigin: config.projectOrigin }, dependencies);
    const stop = runtime.start('ckb'); try { await flush(); assert.equal(cleanups, 1); assert.equal(runtime.lookup(build.locale, 'Continue'), undefined); } finally { stop(); }
    const disabled = createAppLanguagePackRuntime(identity, null, {}, dependencies); const close = disabled.start('ckb');
    await flush(); close(); assert.equal(cleanups, 1);
  });
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks,
    limits, sources: Object.fromEntries(['languagePackCache.ts', 'languagePackDevice.ts', 'languagePackRuntime.ts', 'appLanguagePacks.ts']
      .map(file => [app + file, sha(fs.readFileSync(app + file))])), liveAccess: false, activation: false,
    boundaries: ['Memory AsyncStorage adapter and one app runtime; no physical device or independent browser-process storage race acceptance.',
      'Quota covers exact managed v1 cache keys, not unknown namespaces or other user data. Existing native rows are read as whole strings.',
      'Native operations already issued cannot be cancelled; later queued reconciliation removes stale writes. Broken storage remains fail-closed.'] };
  if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'cache-results.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify({ ok: report.ok, groups: checks.length, failures: checks.filter(row => row.status !== 'PASS') }));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
