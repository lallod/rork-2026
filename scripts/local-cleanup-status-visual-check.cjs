const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const { chromium } = expoRequire('playwright');
const esbuild = require('esbuild');
async function main() {
  const output = path.join(root, '.tmp/local-cleanup-status-ui'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
      import Notice from '@/components/LocalCleanupNotice';import {themes} from '@/constants/colors';
      import {observeLocalRecoveryCleanup,checkLocalRecoveryCleanup} from '@/lib/privacy/localCleanupStatus';
      const root=createRoot(document.getElementById('root'));
      window.__calls=0;
      window.__retry=()=>{window.__calls++;return checkLocalRecoveryCleanup(()=>new Promise(resolve=>window.__finish=resolve));};
      window.__fail=()=>observeLocalRecoveryCleanup([Promise.reject(new Error('private token/account/path'))]);
      window.__begin=()=>observeLocalRecoveryCleanup([new Promise(resolve=>window.__finish=resolve)]);
      window.__clear=()=>checkLocalRecoveryCleanup(async()=>true);
      window.__render=state=>{window.__state=state;
        document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';
        document.body.style.background=themes[state.theme].background;
        root.render(<Notice key={state.language+state.theme}/>);};`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    plugins: [{ name: 'fixture-providers', setup(build) {
      build.onResolve({ filter: /^(@\/contexts\/(LanguageContext|ThemeContext|AppAccessContext)|@\/lib\/privacy\/deviceRecoveryCleanup|react-native-safe-area-context)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents:
        args.path.endsWith('ThemeContext') ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`
        : args.path.endsWith('LanguageContext') ? `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`
        : args.path.endsWith('AppAccessContext') ? `export const useAppAccess=()=>window.__state.access;`
        : args.path.endsWith('deviceRecoveryCleanup') ? `export const retryDeviceRecoveryCleanup=()=>window.__retry();`
        : `export const useSafeAreaInsets=()=>({bottom:34,top:0,left:0,right:0});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }); const results = [], errors = [], requests = [];
  const access = { hasLoadedStoredAccess: true, hasLiveAuthSession: false, authUserId: null, hasSessionRestoreError: false };
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.setContent(`<html><head><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0}#root{min-height:100vh;display:flex;flex-direction:column;justify-content:flex-end}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const notice = page.getByTestId('local-cleanup-notice'), retry = page.getByTestId('local-cleanup-retry');
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const state = { access, language, theme }; await page.setViewportSize({ width, height: 640 });
      await page.evaluate(state => window.__render(state), state);
      await page.evaluate(() => window.__fail()); await notice.waitFor(); await page.evaluate(() => document.fonts.ready);
      const box = await retry.boundingBox(); assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width);
      assert.ok(box.y + box.height <= 640 - 34);
      const text = await notice.textContent(); assert.doesNotMatch(text, /private token|account\/path/);
      if (language === 'ckb') { assert.doesNotMatch(text, /[A-Za-z]/); assert.doesNotMatch(await retry.getAttribute('aria-label'), /[A-Za-z]/); }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, `${language}-${theme}-${width}.png`) });
      const before = await page.evaluate(() => window.__calls); await retry.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="local-cleanup-retry"]')?.getAttribute('aria-disabled') === 'true');
      if (language === 'ckb') assert.doesNotMatch(await notice.textContent(), /[A-Za-z]/);
      assert.equal(await page.evaluate(() => window.__calls), before + 1);
      await page.evaluate(() => window.__finish(true)); await notice.waitFor({ state: 'detached' });
      results.push({ width, language, theme, status: 'PASS' });
    }
    await page.evaluate(() => window.__fail());
    for (const patch of [{ hasLoadedStoredAccess: false }, { hasLiveAuthSession: true }, { authUserId: 'another-account' }, { hasSessionRestoreError: true }]) {
      await page.evaluate(state => window.__render(state), { language: 'en', theme: 'kurdlove', access: { ...access, ...patch } });
      await notice.waitFor({ state: 'detached' });
    }
    await page.evaluate(state => window.__render(state), { language: 'en', theme: 'kurdlove', access });
    await notice.waitFor(); await page.evaluate(() => window.__clear()); await notice.waitFor({ state: 'detached' });
    await page.evaluate(() => { void window.__begin(); });
    await page.waitForTimeout(100); assert.equal(await notice.count(), 0);
    await notice.waitFor({ state: 'visible', timeout: 7000 });
    assert.match(await notice.textContent(), /taking longer/); assert.equal(await retry.getAttribute('aria-disabled'), 'true');
    await page.evaluate(() => window.__finish()); await notice.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', results, extraChecks: ['session restore hidden', 'signed in hidden', 'other account hidden', 'restore error hidden', 'delayed busy notice', 'confirmed cleanup hides notice'], errors, requests,
      scope: 'Actual notice/status module and localization. Mocked access, safe area and retry transport; not full app or physical device.' };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
