const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { syncBuildIdentity, createBuildIdentity } = require('./language-pack-build.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/lib/i18n/';
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const thirdParty = {};
function modules(overrides = {}) {
  const cache = new Map();
  function load(relative) {
    let file = path.resolve(root, relative);
    if (!file.endsWith('.ts') && !file.endsWith('.json')) file += '.ts';
    assert.ok(file.startsWith(root + path.sep));
    const key = path.relative(root, file).split(path.sep).join('/');
    if (Object.hasOwn(overrides, key)) return overrides[key];
    if (cache.has(file)) return cache.get(file);
    if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
    const module = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
    new Function('require', 'module', 'exports', code)(name => {
      if (Object.hasOwn(thirdParty, name)) return thirdParty[name];
      if (name.startsWith('@/')) return load('rork-2026-main/expo/' + name.slice(2));
      assert.ok(name.startsWith('.'), `Unexpected native dependency: ${name}`);
      return load(path.resolve(path.dirname(file), name));
    }, module, module.exports);
    cache.set(file, module.exports); return module.exports;
  }
  return load;
}
const load = modules(), runtime = load(app + 'languagePackRuntime.ts'), loader = load(app + 'languagePackLoader.ts');
const generated = syncBuildIdentity(true);
const identity = { ...generated, sources: ['Continue', 'Hello {name}', '__proto__'] };
const environment = { name: 'staging', projectOrigin: 'https://project.fixture.invalid' };
const template = { environment: 'staging', projectOrigin: environment.projectOrigin, publicOrigin: 'https://packs.fixture.invalid',
  sourceHash: identity.sourceHash, appVersion: identity.appVersion, releases: {} };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); };
const stops = [], results = [];
function fixture(options = {}) {
  const target = options.identity || structuredClone(identity), config = structuredClone(template), raws = new Map();
  const store = new Map(), downloads = [], creates = [], digests = [], events = [];
  for (const language of target.languages) {
    const raw = JSON.stringify({ format: 'kurdlove.language-pack.v1', sourceHash: target.sourceHash, appVersion: target.appVersion,
      templateVersion: 'kurdlove.named-interpolation.v1', locale: language.locale, direction: language.direction,
      fallbackLocale: language.fallbackLocale, fontId: language.fontId, version: 1,
      messages: [{ source: 'Continue', value: `${language.code} packaged` }, { source: 'Hello {name}', value: `${language.code} {name}` }] });
    const pin = { sha256: sha(raw), bytes: Buffer.byteLength(raw), version: 1 };
    config.releases[language.locale] = { scope: sha(runtime.languagePackScopeText(target, config, language.locale)), active: pin, fallback: null };
    raws.set(pin.sha256, raw);
  }
  const dependencies = { sha256: async raw => { digests.push(raw); return sha(raw); },
    createLoader: async (build, release) => {
      creates.push({ build, release }); return loader.createLanguagePackLoader(build, release, {
        storage: { getItem: async key => store.get(key) ?? null, setItem: async (key, raw) => store.set(key, raw) }, sha256: async raw => sha(raw),
        download: async url => { downloads.push(url); if (options.offline) throw Error('Offline'); return raws.get(url.split('/').pop().slice(0, -5)); },
      });
    }, ...options.dependencies };
  const configured = options.config === null ? null : { ...config, ...options.config };
  const instance = runtime.createAppLanguagePackRuntime(target, configured, options.environment || environment, dependencies);
  const unsubscribe = instance.subscribe(() => events.push(instance.getRevision()));
  stops.push(unsubscribe);
  return { instance, store, downloads, creates, digests, events, configured, target, raws, dependencies,
    async start(code) { const stop = instance.start(code); stops.push(stop); await flush(); return stop; } };
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  finally { for (const stop of stops.splice(0)) stop(); }
}
async function main() {
  for (const name of ['intl-datetimeformat', 'intl-numberformat']) {
    thirdParty[`@formatjs/${name}`] = await import(pathToFileURL(path.join(root, `rork-2026-main/expo/node_modules/@formatjs/${name}/index.js`)));
  }
  await check('Generated build identity is current and includes exactly the existing languages and every source', () => {
    const catalog = require('./admin-language-snapshot.cjs').syncSnapshot(true);
    assert.equal(generated.sourceHash, catalog.sourceHash); assert.equal(generated.appVersion, catalog.sourceAppVersion);
    assert.deepEqual(generated.sources, catalog.rows.map(row => row.source).sort());
    assert.equal(generated.sources.length, catalog.rows.length); assert.ok(generated.sources.length >= 4340);
    assert.deepEqual(generated.languages.map(row => row.code), ['en', 'ckb']);
    assert.equal(generated.languages[1].direction, 'rtl'); assert.match(generated.languages[1].fontId, /^fonts-[a-f0-9]{64}$/);
  });
  await check('A changed bundled font changes compatibility even if the catalog labels stay the same', () => {
    const catalog = require('./admin-language-snapshot.cjs').syncSnapshot(true);
    assert.notEqual(createBuildIdentity(catalog, [{ sha256: sha('font-a') }]).languages[1].fontId,
      createBuildIdentity(catalog, [{ sha256: sha('font-b') }]).languages[1].fontId);
  });
  await check('Standalone Expo contract copies are generated from the shared authority and contain no outside imports', () => {
    syncBuildIdentity(true);
    for (const file of ['languagePackContract.ts', 'languageTemplateRules.ts']) {
      const copy = fs.readFileSync(path.join(root, app, 'pack-contract.generated', file), 'utf8').replace(/\r\n?/g, '\n');
      const original = fs.readFileSync(path.join(root, 'packages/shared/src', file), 'utf8').replace(/\r\n?/g, '\n');
      assert.equal(copy.slice(copy.indexOf('\n') + 1), original);
      assert.doesNotMatch(copy, /from ["']\.\.\//);
    }
    for (const file of ['languagePackRuntime.ts', 'languagePackLoader.ts', 'languagePackTransport.ts', 'languagePackDevice.ts']) {
      assert.doesNotMatch(fs.readFileSync(path.join(root, app, file), 'utf8'), /from ["']\.\.\/\.\.\//);
    }
  });
  await check('The actual singleton has no pinned release and imports no native/network dependency when started', async () => {
    const actual = modules()(app + 'appLanguagePacks.ts').appLanguagePacks;
    const stop = actual.start('ckb'); await flush(); assert.equal(actual.getRevision(), 0);
    assert.equal(actual.lookup('ckb-IQ', 'Continue'), undefined); stop();
    assert.equal(load(app + 'languagePackRelease.ts').PINNED_LANGUAGE_RELEASE, null);
  });
  await check('No approved release performs zero digest, storage or download operations', async () => {
    const f = fixture({ config: null }); await f.start('ckb');
    assert.equal(f.creates.length + f.downloads.length + f.digests.length + f.store.size, 0); assert.equal(f.events.length, 0);
  });
  await check('Missing/wrong environment and project cannot use a release from a different app environment', async () => {
    for (const env of [{}, { ...environment, name: 'production' }, { ...environment, projectOrigin: 'https://other.fixture.invalid' },
      { ...environment, projectOrigin: environment.projectOrigin + '/' }]) {
      const f = fixture({ environment: env }); await f.start('ckb'); assert.equal(f.creates.length + f.digests.length, 0);
    }
  });
  await check('Wrong source/app version and malformed release metadata remain bundled', async () => {
    for (const config of [{ sourceHash: sha('older') }, { appVersion: '999.0.0' }, { projectOrigin: 'http://project.fixture.invalid' }, { releases: null }]) {
      const f = fixture({ config }); await f.start('ckb'); assert.equal(f.creates.length, 0); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), undefined);
    }
  });
  await check('Digest scope binds project, environment, source, version, locale, direction, font and public host', () => {
    const expected = runtime.languagePackScopeText(identity, template, 'ckb-IQ');
    for (const key of ['projectOrigin', 'environment', 'publicOrigin']) assert.notEqual(runtime.languagePackScopeText(identity, { ...template, [key]: 'changed' }, 'ckb-IQ'), expected);
    for (const key of ['sourceHash', 'appVersion']) assert.notEqual(runtime.languagePackScopeText({ ...identity, [key]: 'changed' }, template, 'ckb-IQ'), expected);
    for (const key of ['direction', 'fontId', 'fallbackLocale']) {
      const changed = structuredClone(identity); changed.languages[1][key] = 'changed';
      assert.notEqual(runtime.languagePackScopeText(changed, template, 'ckb-IQ'), expected);
    }
    assert.notEqual(runtime.languagePackScopeText(identity, template, 'en-US'), expected);
  });
  await check('Wrong trusted scope cannot instantiate the device loader', async () => {
    const f = fixture({ config: { releases: { 'ckb-IQ': { scope: sha('wrong'), active: { sha256: sha('x'), bytes: 1, version: 1 }, fallback: null } } } });
    await f.start('ckb'); assert.equal(f.creates.length, 0);
  });
  await check('Unsupported locale and explicit bundled rollback never create a device loader', async () => {
    const f = fixture(); await f.start('ar'); assert.equal(f.creates.length, 0);
    const disabled = { scope: sha(runtime.languagePackScopeText(identity, template, 'ckb-IQ')), active: null, fallback: null };
    const g = fixture({ config: { releases: { 'ckb-IQ': disabled } } }); await g.start('ckb'); assert.equal(g.creates.length, 0);
  });
  await check('Verified data reaches the current locale only, triggers one change and clears on stop', async () => {
    const f = fixture(), stop = await f.start('ckb'); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), 'ckb packaged');
    assert.equal(f.instance.lookup('en-US', 'Continue'), undefined); assert.equal(f.events.length, 1);
    stop(); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), undefined); assert.equal(f.events.length, 2);
  });
  await check('Real downloaded and offline-cached packs pass through the same startup bridge', async () => {
    const f = fixture(); await f.start('ckb'); assert.equal(f.downloads.length, 1); assert.equal(f.store.size, 1);
    const restarted = runtime.createAppLanguagePackRuntime(identity, f.configured, environment, {
      ...f.dependencies, createLoader: async (build, release) => loader.createLanguagePackLoader(build, release, {
        storage: { getItem: async key => f.store.get(key) ?? null, setItem: async () => assert.fail('Offline write') },
        sha256: async raw => sha(raw), download: async () => assert.fail('Cached startup must not download'),
      }),
    });
    stops.push(restarted.start('ckb')); await flush(); assert.equal(restarted.lookup('ckb-IQ', 'Continue'), 'ckb packaged');
  });
  await check('Offline first launch, corrupt content and a failed native adapter preserve bundled text', async () => {
    for (const options of [{ offline: true }, { dependencies: { createLoader: async () => { throw Error('Native unavailable'); } } }]) {
      const f = fixture(options); await f.start('ckb'); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), undefined);
    }
    const f = fixture(); for (const key of f.raws.keys()) f.raws.set(key, 'broken'); await f.start('ckb'); assert.equal(f.events.length, 0);
  });
  await check('A language switch ignores late verified results from the previous selection', async () => {
    const delayed = deferred(); let cancelled = 0;
    const f = fixture({ dependencies: { createLoader: async () => ({ load: () => delayed.promise, cancel: () => { cancelled++; } }) } });
    await f.start('ckb'); await f.start('ar'); delayed.resolve({ kind: 'package', messages: { Continue: 'late' } }); await flush();
    assert.equal(cancelled, 1); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), undefined); assert.equal(f.events.length, 0);
  });
  await check('Unmount during digest does not create a loader or emit a late translation', async () => {
    const delayed = deferred(), f = fixture({ dependencies: { sha256: () => delayed.promise } });
    const stop = await f.start('ckb'); stop(); delayed.resolve(sha(runtime.languagePackScopeText(identity, template, 'ckb-IQ'))); await flush();
    assert.equal(f.creates.length, 0); assert.equal(f.events.length, 0);
  });
  await check('A delayed native loader is cancelled if its owner was already disposed', async () => {
    const delayed = deferred(); let cancelled = 0, loads = 0;
    const f = fixture({ dependencies: { createLoader: () => delayed.promise } }); const stop = await f.start('ckb'); stop();
    delayed.resolve({ cancel: () => { cancelled++; }, load: async () => { loads++; } }); await flush();
    assert.equal(cancelled, 1); assert.equal(loads, 0);
  });
  await check('Old cleanup cannot erase the newer selected language package', async () => {
    const f = fixture(), older = await f.start('ckb'); await f.start('en'); older();
    assert.equal(f.instance.lookup('en-US', 'Continue'), 'en packaged'); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), undefined);
  });
  await check('Effect replay cancels the first load and leaves only the latest package owner', async () => {
    const f = fixture(), first = f.instance.start('ckb'); first(); stops.push(f.instance.start('ckb')); await flush();
    assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), 'ckb packaged'); assert.equal(f.events.length, 1);
  });
  await check('Hung compatibility digest and native loading are bounded independently of navigation readiness', async () => {
    const original = global.setTimeout; global.setTimeout = (fn, ms, ...args) => original(fn, ms === 10000 ? 10 : ms, ...args);
    try {
      for (const step of ['digest', 'loader']) {
        const delayed = deferred(), f = fixture({ dependencies: step === 'digest' ? { sha256: () => delayed.promise } : { createLoader: () => delayed.promise } });
        await f.start('ckb'); await new Promise(resolve => original(resolve, 20));
        let cancelled = 0;
        delayed.resolve(step === 'digest' ? sha(runtime.languagePackScopeText(identity, template, 'ckb-IQ')) : { cancel: () => { cancelled++; }, load: () => assert.fail('Late loading') });
        await flush(); assert.equal(f.events.length, 0); if (step === 'loader') assert.equal(cancelled, 1);
      }
    } finally { global.setTimeout = original; }
  });
  await check('Build and release values are captured before asynchronous work', async () => {
    const f = fixture(); f.target.sources.length = 0; f.configured.sourceHash = sha('changed');
    await f.start('ckb'); assert.equal(f.instance.lookup('ckb-IQ', 'Continue'), 'ckb packaged');
  });
  await check('Actual app translation, static lookup, whitespace and interpolation use verified packs then bundled fallback', async () => {
    const f = fixture(), index = modules({ [app + 'appLanguagePacks.ts']: { appLanguagePacks: f.instance } })(app + 'index.ts');
    const original = index.translate('Continue', undefined, 'ckb'); const stop = await f.start('ckb');
    assert.equal(index.translate('Continue', undefined, 'ckb'), 'ckb packaged'); assert.equal(index.translateStatic('Continue', undefined, 'ckb'), 'ckb packaged');
    assert.equal(index.translate('Hello {name}', { name: 'A' }, 'ckb'), 'ckb A');
    assert.equal(index.translateTextNode('  Continue\n', 'ckb'), '  ckb packaged\n');
    assert.equal(index.translate('Continue', undefined, 'en'), 'Continue');
    assert.equal(index.translate('Unknown value', undefined, 'ckb'), 'Unknown value');
    stop(); assert.equal(index.translate('Continue', undefined, 'ckb'), original);
    await f.start('en'); assert.equal(index.translateTextNode(' Continue ', 'en'), ' en packaged ');
  });
  await check('Default-off bridge preserves every existing exact translation and formatting result', () => {
    const index = modules()(app + 'index.ts'), catalog = require('./admin-language-snapshot.cjs').syncSnapshot(true);
    for (const row of catalog.rows) { assert.equal(index.translate(row.source, undefined, 'ckb'), row.translation); assert.equal(index.translate(row.source, undefined, 'en'), row.source); }
    assert.equal(index.translateTextNode('   ', 'en'), '   '); assert.equal(index.translateTextNode('\nContinue  ', 'en'), '\nContinue  ');
    assert.equal(index.getAppLanguageLocale('ckb'), 'ckb-IQ'); assert.equal(index.isRtlLanguage('ckb'), true);
  });
  const report = { checkedAt: new Date().toISOString(), ok: results.every(row => row.status === 'PASS'),
    scope: 'Local default-off build identity and actual resolver/runtime integration, real loader with memory storage and injected crypto/transport; no login, live release, network, native hardware or activation.',
    sourceHash: generated.sourceHash, checks: results,
    sourceSha256: Object.fromEntries([app + 'languagePackRuntime.ts', app + 'appLanguagePacks.ts', app + 'languagePackRelease.ts', app + 'index.ts',
      app + 'language-pack-build.generated.json', app + 'pack-contract.generated/languagePackContract.ts', app + 'pack-contract.generated/languageTemplateRules.ts',
      'rork-2026-main/expo/contexts/LanguageContext.tsx', 'scripts/language-pack-build.cjs', 'scripts/language-pack-startup-check.cjs'].map(file => [file, sha(fs.readFileSync(path.join(root, file)))])) };
  if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'startup-results.json'), JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
