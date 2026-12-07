const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const results = [], fixtures = [];
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let lookupCatalog;
function lookupFixture() {
  if (!lookupCatalog) {
    const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts');
    const manual = loadSource(app + 'lib/i18n/soraniManual.ts');
    lookupCatalog = { legacy, manual, entries: Object.entries({ ...legacy.soraniLegacyTranslations, ...manual.soraniManualTranslations }) };
  }
  const calls = { lowerCase: 0 }, packed = new Map();
  const filename = path.join(__dirname, '..', app, 'lib/i18n/index.ts');
  // Instrument only this VM's string prototype; the application source is unchanged.
  const instrument = `const originalLowerCase = String.prototype.toLocaleLowerCase;
    String.prototype.toLocaleLowerCase = function (...args) {
      lookupCalls.lowerCase++; return originalLowerCase.apply(this, args);
    };\n`;
  const dynamicFile = path.join(__dirname, '..', app, 'lib/i18n/soraniDynamic.ts');
  const dynamic = evaluate(instrument + fs.readFileSync(dynamicFile, 'utf8')
    + '\nexports.lookupKnownLabelForTest = known; exports.knownLabelsForTest = knownSoraniLabels;\n', dynamicFile, {
    imports: { './soraniLegacy.generated': lookupCatalog.legacy, './soraniManual': lookupCatalog.manual },
    globals: { lookupCalls: calls },
  });
  const api = evaluate(instrument + fs.readFileSync(filename, 'utf8'), filename, { imports: {
    '@/lib/i18n/soraniLegacy.generated': lookupCatalog.legacy,
    '@/lib/i18n/soraniManual': lookupCatalog.manual,
    '@/lib/i18n/soraniDynamic': dynamic,
    '@/lib/i18n/formatters': {},
    './appLanguagePacks': { appLanguagePacks: { lookup: (locale, source) => packed.get(locale + ':' + source) } },
  }, globals: { lookupCalls: calls } });
  return { api, calls, packed, dynamic, entries: lookupCatalog.entries };
}
function loadJsx(relative, options) {
  const filename = path.join(__dirname, '..', app, relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
    jsx: ts.JsxEmit.React, esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  return evaluate(compiled, filename, options);
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  finally { for (const f of fixtures.splice(0)) f.unmount(); }
}
function fixture(platform = 'web', fontMode = 'loaded') {
  const slots = [], reads = [], writes = [], alerts = [], timers = new Map(), packStarts = [], packStops = [], packListeners = new Set();
  let packRevision = 0;
  let index = 0, effects = [], dirty = false, mounted = true, fontReady = false, fontError = null, active = 'en', nextTimer = 0;
  const fontLoads = [], document = { documentElement: { lang: '', dir: '' }, body: { dir: '' }, fonts: { load: name => {
    fontLoads.push(name); if (fontMode === 'throws') throw Error('Font API failed');
    if (fontMode === 'held') return new Promise(resolve => fontLoads.push(resolve));
    return fontMode === 'failed' ? Promise.reject(Error('Font download failed')) : Promise.resolve(fontMode === 'empty' ? [] : [{}]);
  } } }, native = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    createContext: () => ({ Provider: 'provider' }), createElement: (type, props, ...children) => ({ type, props, children }),
    useRef(value) { const i = index++; return slots[i] ??= { current: value }; },
    useState(value) { const i = index++; slots[i] ??= { value: typeof value === 'function' ? value() : value }; return [slots[i].value, next => {
      assert.ok(mounted, 'No updates after unmount'); const value = typeof next === 'function' ? next(slots[i].value) : next;
      if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
    }]; },
    useMemo(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(setup, deps) { const i = index++, old = slots[i]; if (!same(old?.deps, deps)) {
      slots[i] = { deps, setup }; effects.push(() => { old?.cleanup?.(); slots[i].cleanup = setup(); });
    } },
  };
  const i18n = { APP_LANGUAGE_STORAGE_KEY: 'app_language', normalizeAppLanguage: value => ['ckb', 'sorani'].includes(value) ? 'ckb' : 'en',
    setActiveLanguage: value => { active = value; }, translate: (value, params, language) => `${language}:${value}`,
    isRtlLanguage: value => value === 'ckb', getAppLanguageDefinition: value => ({ htmlLanguage: value, direction: value === 'ckb' ? 'rtl' : 'ltr' }) };
  const fontHook = loadSource(app + 'lib/i18n/useSoraniFonts.ts', { imports: {
    react, 'react-native': { Platform: { OS: platform } }, 'expo-font': { useFonts: () => [fontReady, fontError] },
    './typography': { SORANI_FONTS: { RudawRegular: 'regular', SoraniBold: 'bold' } },
  }, globals: { document } });
  const source = loadJsx('contexts/LanguageContext.tsx', { imports: {
    react, 'react-native': { Platform: { OS: platform }, I18nManager: { allowRTL: value => native.push(['allow', value]), swapLeftAndRightInRTL: value => native.push(['swap', value]) } },
    '@/lib/i18n/useSoraniFonts': fontHook, '@/lib/i18n': i18n,
    '@/lib/i18n/appLanguagePacks': { appLanguagePacks: { getRevision: () => packRevision,
      subscribe: listener => { packListeners.add(listener); return () => packListeners.delete(listener); },
      start: language => { packStarts.push(language); return () => packStops.push(language); } } },
    '@/lib/ui/alerts': { showAppAlert: (...args) => alerts.push(args) },
    '@react-native-async-storage/async-storage': { getItem: key => { assert.equal(key, 'app_language'); const d = deferred(); reads.push(d); return d.promise; },
      setItem: (key, value) => { assert.equal(key, 'app_language'); const d = deferred(); writes.push({ value, ...d }); return d.promise; } },
  }, globals: { document, setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; }, clearTimeout: id => timers.delete(id) } });
  const f = { reads, writes, alerts, timers, document, native, fontLoads, packStarts, packStops, packListeners,
    packageChanged() { packRevision++; for (const listener of packListeners) listener(); return f.render(); },
    render() { let result, n = 0; do { assert.ok(n++ < 15, 'No render loop'); dirty = false; index = 0; result = source.LanguageProvider({ children: 'app' });
      for (const effect of effects.splice(0)) effect(); } while (dirty); return result.props.value; },
    async fonts(ready, error = null) { fontReady = ready; fontError = error; f.render(); await flush(); return f.render(); },
    async restore(value) { reads.at(-1).resolve(value); await flush(); return f.render(); },
    tick(ms) { for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.fn(); } return f.render(); },
    replay() { for (const slot of slots) if (slot.setup) { slot.cleanup?.(); slot.cleanup = slot.setup(); } },
    unmount() { if (!mounted) return; for (const slot of slots) slot.cleanup?.(); mounted = false; },
    get active() { return active; },
  };
  fixtures.push(f); return f;
}
async function main() {
  await test('Import and English lookups do not normalize the Sorani catalogue', () => {
    const f = lookupFixture(); assert.equal(f.calls.lowerCase, 0, 'No bulk normalization during module import');
    for (const [source] of f.entries) assert.equal(f.api.translate(source, undefined, 'en'), source);
    assert.equal(f.api.translate('Hello {name}', { name: 'test' }, 'en'), 'Hello test');
    assert.equal(f.calls.lowerCase, 0);
  });
  await test('Every exact Sorani catalogue entry bypasses the normalized index', () => {
    const f = lookupFixture();
    for (const [source, translation] of f.entries) {
      assert.equal(f.api.translate(source, undefined, 'ckb'), translation, source);
      assert.equal(f.api.translateStatic(source, undefined, 'ckb'), translation, source);
    }
    assert.equal(f.calls.lowerCase, 0, 'Exact translations must not build the fallback index');
  });
  await test('Normalized Sorani lookup preserves catalogue collision order and builds once', () => {
    const f = lookupFixture();
    const normalize = value => value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('en')
      .replace(/[\u2019\u2018]/g, "'").replace(/\.{3}|\u2026/g, '').replace(/[^\p{L}\p{N}{}]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const expected = new Map(f.entries.map(([source, value]) => [normalize(source), value]));
    for (const [source] of f.entries) {
      const variant = '\t  ' + source + '  \n';
      assert.equal(f.api.translateStatic(variant, undefined, 'ckb'), expected.get(normalize(source)), source);
    }
    assert.equal(f.calls.lowerCase, f.entries.length * 2, 'One catalogue build and one normalization per nonexact lookup');
    const before = f.calls.lowerCase;
    assert.equal(f.api.translateStatic('  ' + f.entries[0][0] + '  ', undefined, 'ckb'), expected.get(normalize(f.entries[0][0])));
    assert.equal(f.calls.lowerCase, before + 1, 'Reuse the existing fallback index');
  });
  await test('Hosted pack precedence and language switching do not force normalization', () => {
    const f = lookupFixture();
    f.packed.set('ckb-IQ:Hosted {name}', 'Pack {name}');
    f.packed.set('en-US:Hosted {name}', 'English pack {name}');
    f.api.setActiveLanguage('ckb');
    assert.equal(f.api.translate('Hosted {name}', { name: 'test' }), 'Pack test');
    assert.equal(f.api.translateStatic('Hosted {name}', { name: 'test' }), 'Pack test');
    f.api.setActiveLanguage('en');
    assert.equal(f.api.translate('Hosted {name}', { name: 'test' }), 'English pack test');
    assert.equal(f.calls.lowerCase, 0);
  });
  await test('Exact dynamic labels do not build the broader catalogue index', () => {
    const f = lookupFixture();
    for (const [label, translation] of Object.entries(f.dynamic.knownLabelsForTest)) {
      assert.equal(f.dynamic.lookupKnownLabelForTest(label), translation);
    }
    assert.equal(f.calls.lowerCase, 0);
  });
  await test('Dynamic label fallback preserves all catalogue values and collision order', () => {
    const f = lookupFixture();
    const normalize = value => value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('en');
    const entries = Object.entries({ ...Object.fromEntries(f.entries), ...f.dynamic.knownLabelsForTest });
    const expected = new Map(entries.map(([label, translation]) => [normalize(label), translation]));
    for (const [label] of entries) {
      const variant = '\t  ' + label + '  \n';
      assert.equal(f.dynamic.lookupKnownLabelForTest(variant), expected.get(normalize(label)), label);
    }
    assert.equal(f.calls.lowerCase, entries.length * 2);
    const before = f.calls.lowerCase;
    const unknown = 'Unlisted synthetic label 124-125';
    assert.equal(f.dynamic.lookupKnownLabelForTest(unknown), unknown);
    assert.equal(f.calls.lowerCase, before + 1, 'Fallback index remains cached');
  });
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: stored Sorani waits for fonts and establishes direction`, async () => {
      const f = fixture(platform); assert.equal(f.render().isReady, false);
      const state = await f.restore('ckb'); assert.equal(state.language, 'ckb'); assert.equal(state.isRTL, true); assert.equal(state.isReady, false);
      assert.equal((await f.fonts(true)).isReady, true); assert.equal(f.active, 'ckb');
      if (platform === 'web') assert.equal(f.document.body.dir, 'rtl'); else assert.ok(f.native.some(([name, value]) => name === 'allow' && value));
      assert.equal(f.writes.length, 0); assert.equal(f.timers.size, 0);
    });
    await test(`${platform}: English does not wait for unrelated font download`, async () => {
      const f = fixture(platform); f.render(); assert.equal((await f.restore('en')).isReady, true); assert.equal(f.timers.size, 0);
    });
    await test(`${platform}: missing or invalid preference uses English without rewriting storage`, async () => {
      for (const value of [null, 'invalid']) { const f = fixture(platform); f.render(); const state = await f.restore(value); assert.equal(state.language, 'en'); assert.equal(state.isReady, true); assert.equal(f.writes.length, 0); }
    });
  }
  await test('Failed storage read is handled without an unhandled rejection', async () => {
    const unhandled = []; const listener = error => unhandled.push(error.message); process.on('unhandledRejection', listener);
    try { const f = fixture(); f.render(); f.reads[0].reject(Error('Storage unavailable')); await new Promise(resolve => setImmediate(resolve));
      assert.equal(f.render().isReady, true); assert.equal(f.render().language, 'en'); assert.deepEqual(unhandled, []); assert.equal(f.writes.length, 0);
    } finally { process.removeListener('unhandledRejection', listener); }
  });
  await test('Hung language restore is bounded and late data cannot replace the fallback', async () => {
    const f = fixture(); f.render(); assert.ok([...f.timers.values()].some(timer => timer.ms === 3000));
    assert.equal(f.tick(3000).isReady, true); assert.equal((await f.restore('ckb')).language, 'en');
  });
  await test('Late restore cannot overwrite a new choice', async () => {
    const f = fixture(); f.render(); const pending = f.render().setLanguage('ckb'); await flush();
    assert.equal((await f.restore('en')).language, 'ckb'); assert.equal(f.active, 'ckb'); f.writes[0].resolve(); await pending;
  });
  await test('Font failure uses the system fallback without blocking startup', async () => {
    const f = fixture(); f.render(); await f.restore('ckb'); assert.equal((await f.fonts(false, Error('Font unavailable'))).isReady, true); assert.equal(f.render().fontsReady, false);
  });
  await test('Slow font fallback is bounded and later success does not remount the app', async () => {
    const f = fixture(); f.render(); await f.restore('ckb'); assert.ok([...f.timers.values()].some(timer => timer.ms === 2000));
    assert.equal(f.tick(2000).isReady, true); assert.equal((await f.fonts(true)).isReady, true); assert.equal(f.render().fontsReady, true);
  });
  await test('Language changes after startup never close the ready gate', async () => {
    const f = fixture(); f.render(); await f.restore('en'); const p = f.render().setLanguage('ckb'); await flush();
    assert.equal(f.render().isReady, true); f.writes[0].resolve(); await p;
  });
  await test('Queued language writes retain the latest choice in invocation order', async () => {
    const f = fixture(); f.render(); await f.restore('en'); const a = f.render().setLanguage('ckb'), b = f.render().setLanguage('en'); await flush();
    assert.equal(f.writes.length, 1); assert.equal(f.writes[0].value, 'ckb'); f.writes[0].resolve(); await flush();
    assert.equal(f.writes[1].value, 'en'); f.writes[1].resolve(); await Promise.all([a, b]); assert.equal(f.render().language, 'en');
  });
  await test('Failed write retains current session choice and reports device-only persistence failure', async () => {
    const f = fixture(); f.render(); await f.restore('en'); const p = f.render().setLanguage('ckb'); await flush();
    f.writes[0].reject(Error('Quota exceeded')); await p; assert.equal(f.render().language, 'ckb'); assert.equal(f.alerts.length, 1);
    assert.match(f.alerts[0][1], /this device/);
    const retry = f.render().setLanguage('ckb'); await flush(); f.writes[1].resolve(); await retry;
  });
  await test('Older failed write cannot surface an alert for a newer language choice', async () => {
    const f = fixture(); f.render(); await f.restore('en'); const a = f.render().setLanguage('ckb'), b = f.render().setLanguage('en'); await flush();
    f.writes[0].reject(Error('Quota exceeded')); await flush(); f.writes[1].resolve(); await Promise.all([a, b]); assert.equal(f.alerts.length, 0);
  });
  await test('Strict effect replay invalidates the first restore and cleans up timers', async () => {
    const f = fixture(); f.render(); f.replay(); f.reads[0].resolve('ckb'); await flush(); assert.equal(f.render().language, 'en');
    await f.restore('en'); f.unmount(); assert.equal(f.timers.size, 0);
  });
  await test('Unmount ignores late reads and clears all startup timers', async () => {
    const f = fixture(); f.render(); f.unmount(); f.reads[0].resolve('ckb'); await flush(); assert.equal(f.active, 'en'); assert.equal(f.timers.size, 0);
  });
  await test('App navigation is behind the language startup gate and early splash hide is removed', () => {
    const layout = fs.readFileSync(path.join(__dirname, '..', app, 'app/_layout.tsx'), 'utf8');
    assert.ok(/<LanguageStartupGate>[\s\S]*<QueryClientProvider/.test(layout), 'Navigation must wait for language startup');
    assert.ok(!/SplashScreen\.hideAsync/.test(layout), 'Root must not hide splash before language readiness');
    assert.ok(/<LanguageStartupGate>\s*<AppErrorBoundary>/.test(layout), 'Error fallback remains inside the ready layout');
  });
  await test('Splash hides only after the ready layout, even if hiding rejects', async () => {
    let ready = false, hides = 0;
    const Gate = loadJsx('components/LanguageStartupGate.tsx', { imports: {
      react: { useCallback: fn => fn, createElement: (type, props, ...children) => ({ type, props, children }) },
      'react-native': { View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } },
      '@/components/LocalizedText': { LocalizedText: 'Text', LocalizedActivityIndicator: 'Spinner' },
      'expo-splash-screen': { hideAsync: () => { hides++; return Promise.reject(Error('No native splash')); } },
      '@/contexts/LanguageContext': { useLanguage: () => ({ isReady: ready, t: value => value }) }, '@/constants/brand': { KurdLoveBrand: {} },
    } }).default;
    const loading = Gate({ children: 'app' }); assert.equal(loading.props.onLayout, undefined); assert.notEqual(loading.children[0], 'app'); assert.equal(hides, 0);
    ready = true; const visible = Gate({ children: 'app' }); assert.equal(visible.children[0], 'app'); assert.notEqual(loading.props.key, visible.props.key);
    assert.equal(hides, 0); visible.props.onLayout(); await flush(); assert.equal(hides, 1);
    assert.equal(Gate({ children: 'app' }).props.key, visible.props.key);
  });
  await test('Unmount stops queued language writes and suppresses late failure notices', async () => {
    const f = fixture(); f.render(); await f.restore('en'); const a = f.render().setLanguage('ckb'), b = f.render().setLanguage('en'); await flush();
    f.unmount(); f.writes[0].reject(Error('Storage failed')); await Promise.all([a, b]); assert.equal(f.writes.length, 1); assert.equal(f.alerts.length, 0); assert.equal(f.timers.size, 0);
  });
  await test('Safari registration alone does not mark the actual web fonts ready', async () => {
    const f = fixture('web', 'held'); f.render(); await f.restore('ckb'); const state = await f.fonts(true);
    assert.equal(state.isReady, false); assert.equal(state.fontsReady, false);
    assert.deepEqual(f.fontLoads.filter(v => typeof v === 'string'), ['16px "RudawRegular"', '16px "SoraniBold"']);
    for (const resolve of f.fontLoads.filter(v => typeof v === 'function')) resolve([{}]); await flush(); assert.equal(f.render().fontsReady, true); assert.equal(f.render().isReady, true);
  });
  for (const mode of ['failed', 'empty', 'throws']) await test('Web font ' + mode + ' opens the system fallback', async () => {
    const f = fixture('web', mode); f.render(); await f.restore('ckb'); const state = await f.fonts(true);
    assert.equal(state.isReady, true); assert.equal(state.fontsReady, false);
  });
  for (const platform of ['ios', 'android']) await test(platform + ' uses native font readiness without accessing document fonts', async () => {
    const f = fixture(platform, 'throws'); f.render(); await f.restore('ckb'); assert.equal((await f.fonts(true)).fontsReady, true); assert.equal(f.fontLoads.length, 0);
  });
  await test('Late web font completion cannot update an unmounted provider', async () => {
    const f = fixture('web', 'held'); f.render(); await f.restore('ckb'); await f.fonts(true); f.unmount();
    for (const resolve of f.fontLoads.filter(v => typeof v === 'function')) resolve([{}]); await flush();
  });
  await test('Package lifecycle starts after restoration, stops on language change and cleans up on unmount', async () => {
    const f = fixture(); f.render(); assert.deepEqual(f.packStarts, []);
    await f.restore('en'); assert.deepEqual(f.packStarts, ['en']);
    const before = f.render(), after = f.packageChanged(); assert.equal(after.isReady, true); assert.notEqual(before, after);
    const pending = after.setLanguage('ckb'); await flush(); f.render();
    assert.deepEqual(f.packStarts, ['en', 'ckb']); assert.deepEqual(f.packStops, ['en']);
    f.writes[0].resolve(); await pending; f.unmount();
    assert.deepEqual(f.packStops, ['en', 'ckb']); assert.equal(f.packListeners.size, 0);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results }, null, 2));
  process.exitCode = results.every(r => r.status === 'PASS') ? 0 : 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
