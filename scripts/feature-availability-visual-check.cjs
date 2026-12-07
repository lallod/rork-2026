const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const { chromium } = expoRequire('playwright');
const esbuild = require('esbuild');
const settingsFile = 'rork-2026-main/expo/app/settings-detail.tsx';
const premiumFile = 'rork-2026-main/expo/app/premium.tsx';
const filtersFile = 'rork-2026-main/expo/app/swipe-filters.tsx';
const swipeFile = 'rork-2026-main/expo/app/(tabs)/swipe/index.tsx';
const chatFile = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const releaseScope = process.argv[2] === '--release-scope';
const membershipOnly = process.argv[2] === '--membership' || releaseScope;
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && membershipOnly));
function declaration(file, name) {
  const { source } = variableInitializer(file, 'styles');
  let found;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(found, name); return found;
}
function initializer(file, name) {
  const { node, source } = variableInitializer(file, name);
  return node.getText(source);
}
function section(file, id) {
  const { source } = variableInitializer(file, 'styles');
  let found;
  function visit(node) {
    if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attr =>
      ts.isJsxAttribute(attr) && attr.name.getText(source) === 'testID' && attr.initializer?.text === id)) found = node.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(found, id); return found;
}
async function main() {
  const output = path.join(root, releaseScope ? 'docs/verification/a01-release-scope-2026-10-19/surfaces' : membershipOnly ? 'docs/verification/h07-benefit-claims-2026-10-19/surfaces' : 'docs/verification/b01-availability-2026-09-30');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React,{useRef,useCallback} from 'react';import {createRoot} from 'react-dom/client';
      import {View,StyleSheet,Platform,Animated} from 'react-native';
      import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
      import {Heart,Star,Zap,Eye,RotateCcw,Shield,Check,X,SlidersHorizontal,ImagePlus,Smile} from 'lucide-react-native';
      import {useReducedMotion} from '@/contexts/MotionPreferenceContext';
      import {themes} from '@/constants/colors';import {APP_LANGUAGES} from '@/lib/i18n';
      import {platformShadow} from '@/lib/ui/shadows';import ModalScreen from '@/app/modal';
      import {DAILY_DATING_LIMITS_BY_PLAN} from '@/lib/social/datingLimits';
      const settingsStyles=${initializer(settingsFile, 'styles')};
      const premiumStyles=${initializer(premiumFile, 'styles')};
      const filterStyles=${initializer(filtersFile, 'styles')};
      const swipeStyles=${initializer(swipeFile, 'styles')};
      const chatStyles=${initializer(chatFile, 'styles')};
      const styles=swipeStyles,USE_NATIVE_DRIVER=false;
      const Haptics={impactAsync:()=>{},ImpactFeedbackStyle:{Medium:'medium'}};
      ${declaration(swipeFile, 'AnimatedActionButton')}
      function SwipeActions(){
        const colors=themes[window.__state.theme],styles=swipeStyles;
        const isSwiping=false,swipeHistory=[{}],superlikeLimitReached=false,likeLimitReached=false;
        const handleAction=action=>window.__calls.push(['swipe',action]);
        return ${section(swipeFile, 'swipe-action-bar')};
      }
      function ChatTools(){
        const colors=themes[window.__state.theme],styles=chatStyles;
        const isRTL=window.__state.language==='ckb',isBlocked=false,isImageUploading=false;
        const localEventShareBlocked=false,useNarrowComposer=window.innerWidth<480;
        const setShowComposerTools=value=>window.__calls.push(['tools',value]);
        const handleImageAttachment=()=>window.__calls.push(['image']);
        const setInputText=update=>window.__calls.push(['draft',update('Draft')]);
        const smileButton=${initializer(chatFile, 'smileButton')};
        return ${initializer(chatFile, 'composerTools')};
      }
      const FEATURES=${initializer(premiumFile, 'FEATURES')};
      const COMMUNITY_LANGUAGE_TOOLS_AVAILABLE=${initializer(settingsFile, 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE')};
      function Language(){
        const state=window.__state,colors=themes[state.theme],styles=settingsStyles;
        const pendingPreferenceKeys=new Set(state.pending?['app-language-ckb']:[]);
        const isSavingPreferences=Boolean(state.pending);
        const canSelectPremiumVisibility=false,interfaceLanguage=state.language;
        const kurdishVariant='Sorani',contentLanguage='English',autoTranslate=state.savedAuto;
        const toSafeTestId=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-');
        const savePreference=(...args)=>window.__calls.push(['save',...args]);
        const setInterfaceLanguage=(...args)=>window.__calls.push(['language',...args]);
        const saveLanguageExtras=(...args)=>window.__calls.push(['extras',...args]);
        const setKurdishVariant=(...args)=>window.__calls.push(['variant',...args]);
        const setContentLanguage=(...args)=>window.__calls.push(['content',...args]);
        const setAutoTranslate=(...args)=>window.__calls.push(['translation',...args]);
        ${declaration(settingsFile, 'renderLanguageExtraOptionSet')}
        ${declaration(settingsFile, 'renderLanguageControls')}
        return renderLanguageControls();
      }
      function Benefits(){
        const colors=themes[window.__state.theme],styles=premiumStyles;
        const perkCardWidth=(Math.min(window.innerWidth,430)-42)/2;
        const PERKS=${initializer(premiumFile, 'PERKS')};
        return <>${section(premiumFile, 'premium-benefits')}${section(premiumFile, 'premium-feature-comparison')}</>;
      }
      function Filters(){
        const colors=themes[window.__state.theme],styles=filterStyles;
        return ${section(filtersFile, 'swipe-filters-advanced-unavailable')};
      }
      const root=createRoot(document.getElementById('root'));
      window.__render=state=>{window.__state=state;window.__calls=[];
        document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';
        document.body.style.background=themes[state.theme].background;
        root.render(<div key={JSON.stringify(state)} style={{padding:state.page==='language'?12:0,minHeight:'100vh',display:'flex',flexDirection:'column'}}>
          {state.page==='language'?<Language/>:state.page==='premium'?<Benefits/>:state.page==='filters'?<Filters/>:state.page==='swipe'?<SwipeActions/>:state.page==='chat-tools'?<ChatTools/>:<ModalScreen/>}
        </div>);};`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    plugins: [{ name: 'local-fixture', setup(build) {
      const mocks = {
        './appLanguagePacks': 'export const appLanguagePacks={lookup:()=>undefined};',
        '@/contexts/LanguageContext': `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`,
        '@/contexts/ThemeContext': `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`,
        '@/contexts/MotionPreferenceContext': 'export const useReducedMotion=()=>true;',
        '@/lib/routing/navigation': 'export const goBackOrReplace=()=>window.__calls.push(["back"]);',
        'expo-router': 'export const router={push:()=>window.__calls.push(["navigate"])};',
        'expo-status-bar': 'export const StatusBar=()=>null;',
      };
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents: mocks[args.path] }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true });
  const errors = [], requests = [], results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<html><head><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    assert.equal(await page.evaluate(() => typeof window.__render), 'function', errors.join('\n') || 'Fixture bootstrap failed');
    for (const width of [320, 390, 412, 430]) for (const language of ['en', 'ckb']) for (const screen of releaseScope ? ['premium', 'modal', 'filters', 'swipe', 'chat-tools'] : membershipOnly ? ['premium', 'modal', 'filters'] : ['language', 'premium', 'modal']) {
      const theme = width === 390 || width === 430 ? 'midnight' : 'kurdlove';
      const height = membershipOnly ? ({ 320: 568, 390: 844, 412: 915, 430: 932 })[width] : 844;
      await page.setViewportSize({ width, height });
      await page.evaluate(state => window.__render(state), { page: screen, language, theme, savedAuto: true });
      const anchor = page.getByTestId(({language:'settings-detail-language-pack',premium:'premium-feature-comparison',filters:'swipe-filters-advanced-unavailable',swipe:'swipe-action-bar','chat-tools':'chat-composer-tools',modal:'premium-modal-open-plans'})[screen]);
      await anchor.waitFor(); await page.evaluate(() => document.fonts.ready);
      const unavailable = language === 'en' ? 'Not available yet' : 'هێشتا بەردەست نییە';
      if (screen === 'language') {
        const toggle = page.getByTestId('settings-detail-toggle-auto-translate');
        assert.equal(await toggle.getAttribute('aria-disabled'), 'true');
        assert.equal(await toggle.getAttribute('aria-checked'), 'false');
        for (const radio of await page.locator('[data-testid^="settings-detail-option-"]').all()) assert.equal(await radio.getAttribute('aria-disabled'), 'true');
        await toggle.click({ force: true });
        assert.deepEqual(await page.evaluate(() => window.__calls), []);
        await page.getByTestId(`settings-detail-app-language-${language === 'en' ? 'ckb' : 'en'}`).click();
        const calls = await page.evaluate(() => window.__calls);
        assert.equal(calls.length, 2); assert.equal(calls[0][0], 'language'); assert.equal(calls[1][0], 'save');
        assert.deepEqual(Object.keys(calls[1][1]), ['language']);
      } else if (screen === 'premium') {
        for (const id of ['priority-boosts', 'incognito-mode', 'priority-discovery']) {
          assert.equal(await page.getByTestId('premium-unavailable-' + id).count(), 0);
          assert.equal(await page.getByTestId('premium-feature-' + id).count(), 0);
        }
        for (const id of ['see-who-likes-you', 'advanced-filters']) {
          const row = page.getByTestId('premium-unavailable-' + id);
          assert.ok((await row.textContent()).includes(unavailable));
          assert.equal(await row.locator('svg').count(), 0);
        }
      } else if (screen === 'filters') {
        assert.ok((await anchor.textContent()).includes(unavailable));
        assert.equal(await anchor.getByRole('button').count(), 0);
      } else if (screen === 'swipe' || screen === 'chat-tools') {
        const isSwipe=screen==='swipe';
        assert.equal(await page.getByTestId(isSwipe?'swipe-action-boost':'chat-insert-gift').count(),0);
        const ids=isSwipe?['swipe-action-rewind','swipe-action-nope','swipe-action-superlike','swipe-action-like']:['chat-attach-image','chat-insert-smile'];
        assert.equal(await anchor.getByRole('button').count(),ids.length);
        for(const id of ids){
          const target=page.getByTestId(id),box=await target.boundingBox();
          assert.ok(box&&box.width>=(isSwipe?44:48)&&box.height>=(isSwipe?44:48),id);
          assert.ok(box.x>=0&&box.x+box.width<=width,id+' leaves viewport');
          assert.ok(await target.getAttribute('aria-label'),id+' has no accessible label');
          await target.click();
        }
        assert.deepEqual(await page.evaluate(()=>window.__calls),isSwipe?
          [['swipe','rewind'],['swipe','nope'],['swipe','superlike'],['swipe','like']]:
          [['tools',false],['image'],['draft','Draft :)'],['tools',false]]);
      } else {
        assert.equal(await page.getByText(unavailable, { exact: true }).count(), 1);
        const box = await page.getByTestId('premium-modal-content').boundingBox();
        assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
        const closeBox = await page.getByTestId('premium-modal-close').boundingBox();
        assert.ok(closeBox && closeBox.width >= 44 && closeBox.height >= 44);
        await page.getByTestId('premium-modal-open-plans').click();
        await page.waitForFunction(() => window.__calls.some(call => call[0] === 'navigate'));
        assert.deepEqual(await page.evaluate(() => window.__calls.map(call => call[0])), ['back', 'navigate']);
        const scrollBox = await page.getByTestId('premium-modal-scroll').boundingBox();
        assert.ok(scrollBox && scrollBox.y >= closeBox.y + closeBox.height, 'Close control must not cover scrolled content');
        await page.getByTestId('premium-modal-close').click();
        assert.deepEqual(await page.evaluate(() => window.__calls.map(call => call[0])), ['back', 'navigate', 'back']);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('[dir="auto"]')].filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent));
      assert.deepEqual(clipped, []);
      const name = `${screen}-${width}-${language}-${theme}.png`;
      await page.screenshot({ path: path.join(output, name), fullPage: true });
      results.push({ screen, width, height, language, theme, status: 'PASS', screenshot: name });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ task: releaseScope ? 'A01/B01' : membershipOnly ? 'H07' : 'B01', status: 'PASS', results, errors, requests,
      limits: [membershipOnly ? 'Extracted actual Premium sections and filter availability notice, complete modal, isolated state.' : 'Extracted actual language controls and Premium sections, complete modal, isolated state.', 'No live account, purchases, provider or native device test. Unavailable features remain unimplemented.'] }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'PASS', cases: results.length, output, errors, requests }));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
