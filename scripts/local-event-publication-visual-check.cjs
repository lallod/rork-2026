const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const appRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = appRequire('playwright');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const categorySource = variableInitializer('rork-2026-main/expo/lib/api/events.ts', 'DEFAULT_EVENT_CATEGORIES');
const categories = evaluate('module.exports = ' + categorySource.node.getText(categorySource.source), 'event-categories.ts');
async function main(options = {}) {
  const output = path.join(root, '.tmp', options.output ?? 'local-event-publication'); fs.mkdirSync(output, { recursive: true });
  const mocks = {
    '@/contexts/ThemeContext': `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`,
    '@/contexts/LanguageContext': `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`,
    '@/contexts/MobileLayoutContext': `export const useMobileLayout=()=>({topInset:0,bottomInset:0,bottomNavHeight:0});`,
    '@/contexts/AppAccessContext': `export const useAppAccess=()=>({authUserId:'fixture-owner',dataSourceMode:'local'});`,
    '@/contexts/AppDataContext': `export const useAppData=()=>({currentUser:{id:'fixture-owner',name:'Host',avatar:''},usingLiveData:false,isCurrentUserLoading:false,isCurrentUserError:false});`,
    'expo-router': `export const Stack={Screen:()=>null};export const router={replace:value=>window.__navigations.push(value)};`,
    'expo-crypto': `export const randomUUID=()=>String(++window.__ids);`,
    'expo-image': `export const Image=()=>null;`,
    '@/lib/api/events': `export const getDefaultEventCategoryLabels=()=>${JSON.stringify(categories)};export const fetchLiveEventCategories=async()=>[];export const createLiveEvent=()=>{throw Error('Unexpected live write');};`,
    '@/lib/supabase/client': `export const isSupabaseAuthEnabled=()=>false;`,
    '@/lib/media/imagePicker': `export const pickImageUris=async()=>{throw Error('Unexpected picker');};`,
    '@/lib/media/uploadMedia': `export const uploadImageReference=async()=>{throw Error('Unexpected upload');};export const imageReferenceToBlob=async()=>{throw Error('Unexpected image conversion');};`,
    '@/lib/media/composerImageUpload': `export const uploadComposerImage=async()=>{throw Error('Unexpected upload');};`,
    '@/lib/ui/alerts': `export const showAppAlert=(...args)=>window.__alerts.push(args);`,
    '@/lib/routing/navigation': `export const goBackOrReplace=()=>{};`,
    '@/lib/ui/useUnsavedChanges': `export const useUnsavedChanges=dirty=>{window.__dirty=dirty;return {allowSavedExit:()=>{window.__exitAllowed=true;},requestLeave:()=>{}};};`,
    '@/components/KeyboardAvoidingFrame': `import React from 'react';import {View} from 'react-native';export default props=><View {...props}/>;`,
    '@/components/AppBottomNav': `export default ()=>null;`,
    '@/components/AppBrandBadge': `export default ()=>null;`,
    '@/components/LiveCurrentUserState': `export default ()=>null;`,
    '@/components/LocalEventRecoveryGate': `export const EventRecoveryGate=props=>props.children(null);export default EventRecoveryGate;`,
    '@/lib/events/liveEventRecovery': `export class InvalidLiveEventRecoveryError extends Error{};export const readLiveEventRecovery=async()=>null;export const retainLiveEventRecovery=async()=>{throw Error('Unexpected live draft');};export const requireLiveEventRecovery=retainLiveEventRecovery;export const clearLiveEventRecovery=retainLiveEventRecovery;`,
    '@/lib/events/localEventRecovery': `export const retainLocalEventRecovery=async()=>{};export const clearLocalEventRecovery=async()=>{};`,
    '@react-native-async-storage/async-storage': `export default {getItem:async()=>{if(window.__failRead){window.__failRead=false;throw Error('read unavailable');}return window.__raw;},setItem:async(key,value)=>{window.__writes.push(value);if(window.__failure==='before')throw Error('disk full');window.__raw=value;if(window.__failure==='after'){window.__failRead=true;throw Error('lost acknowledgement');}}};`,
  };
  for (const key of options.realModules ?? []) delete mocks[key];
  Object.assign(mocks, options.mocks ?? {});
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: options.entry ?? `
    import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import CreateEvent from '@/app/create-event';import {themes} from '@/constants/colors';
    const root=createRoot(document.getElementById('root'));window.__render=config=>{window.__state=config;window.__raw=null;window.__writes=[];window.__alerts=[];window.__navigations=[];window.__ids=0;window.__failure=config.failure;window.__failRead=false;window.__exitAllowed=false;
      document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
      root.render(<QueryClientProvider client={new QueryClient()}><CreateEvent key={config.caseId}/></QueryClientProvider>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'isolated-providers', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'tsx', resolveDir: app, contents: mocks[args.path] }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const boldFont = fs.readFileSync(path.join(app, 'assets/fonts/NotoSansArabic-Bold.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}@font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${boldFont})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}#root{display:flex;height:100vh}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    if (options.run) {
      await options.run({ page, output, errors, requests });
      assert.deepEqual(errors, []); assert.deepEqual(requests, []);
      return;
    }
    const fields = ['title', 'description', 'city', 'date', 'time', 'capacity', 'cover'];
    const future = new Date(); future.setDate(future.getDate() + 30); const date = future.toISOString().slice(0, 10);
    async function fillForm() {
      await page.getByTestId('create-event-title').fill('Community gathering');
      await page.getByTestId('create-event-description').fill('An unsent draft to preserve.');
      await page.getByTestId('create-event-city').fill('Erbil');
      await page.getByTestId('create-event-date').fill(date); await page.getByTestId('create-event-time').fill('18:00');
    }
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`;
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(config => window.__render(config), { language, theme, caseId, failure: 'after' });
      await fillForm(); const submit = page.getByTestId('create-event-submit'); await submit.click(); await page.getByTestId('create-event-pending').waitFor();
      for (const field of fields) assert.equal(await page.getByTestId('create-event-' + field).isDisabled(), true, field);
      assert.equal(await page.getByTestId('create-event-description').inputValue(), 'An unsent draft to preserve.');
      assert.equal(await submit.getAttribute('aria-disabled'), null); assert.equal(await page.evaluate(() => window.__dirty), true);
      if (language === 'ckb') {
        assert.doesNotMatch(await page.getByTestId('create-event-pending').textContent(), /[A-Za-z]/);
        assert.doesNotMatch(await submit.textContent(), /[A-Za-z]/);
        for (const category of categories) assert.doesNotMatch(await page.getByTestId('create-event-category-' + category.toLowerCase()).textContent(), /[A-Za-z]/);
      }
      await submit.scrollIntoViewIfNeeded();
      const box = await submit.boundingBox(); assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(output, caseId + '-pending.png') });
      const originalId = await page.evaluate(() => JSON.parse(window.__raw)[0].id);
      await submit.click(); await page.waitForFunction(() => window.__navigations.length === 1);
      assert.equal(await page.evaluate(() => window.__writes.length), 1);
      assert.equal(await page.evaluate(() => window.__navigations[0].params.eventId), originalId);
      await page.evaluate(config => window.__render(config), { language, theme, caseId: caseId + '-absent', failure: 'before' });
      await fillForm(); await submit.click(); await page.getByTestId('create-event-pending').waitFor();
      const attemptedId = await page.evaluate(() => JSON.parse(window.__writes[0])[0].id);
      await submit.click(); await page.waitForFunction(() => !document.querySelector('[data-testid="create-event-title"]').disabled);
      assert.equal(await page.evaluate(() => window.__writes.length), 1); assert.equal(await page.getByTestId('create-event-pending').count(), 0);
      await page.getByTestId('create-event-description').fill('Reviewed draft'); await page.evaluate(() => { window.__failure = null; });
      await submit.click(); await page.waitForFunction(() => window.__navigations.length === 1);
      assert.equal(await page.evaluate(() => JSON.parse(window.__raw)[0].id), attemptedId); assert.equal(await page.evaluate(() => JSON.parse(window.__raw).length), 1);
      results.push({ caseId, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual Create Event screen, storage and localization with isolated navigation/account/media providers; no real data or native acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
module.exports = { main };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
