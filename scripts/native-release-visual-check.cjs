const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const { chromium } = createRequire(path.join(app, 'package.json'))('playwright');

async function main() {
  const mocks = {
    '@/contexts/ThemeContext': `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`,
    '@/contexts/LanguageContext': `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`,
    '@/contexts/MotionPreferenceContext': 'export const useReducedMotion=()=>true;',
    '@/contexts/AppAccessContext': 'export const useAppAccess=()=>window.__state.access;',
    'react-native-safe-area-context': 'export const useSafeAreaInsets=()=>({top:window.__state.top,bottom:window.__state.bottom,left:0,right:0});',
    'expo-router': `export const usePathname=()=>window.__state.pathname;export const router={push:path=>{window.__routes.push(path);window.__state.pathname=path;window.__draw();}};`,
    '@/lib/release/nativeReleaseDevice': `export function createDeviceNativeReleaseMonitor(onChange){
      if(window.__state.disabled)return null;let stopped=false;
      return {setActive(active){if(active)queueMicrotask(()=>{if(!stopped)onChange({decision:{status:window.__state.status,revision:5,target:{version:'1.0.0',build:'5'},updateUrl:'https://release.example.test/install'},issuedAtMs:0,expiresAtMs:Date.now()+10000})})},
      stop(){stopped=true},refresh(){window.__retries++},dismiss(){window.__dismisses++;onChange(null)},
      async openUpdate(){window.__opens++;return !window.__state.linkFails}};}`,
  };
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import NativeReleaseNotice from '@/components/NativeReleaseNotice';
    const root=createRoot(document.getElementById('root'));let key=0;
    window.__draw=()=>root.render(<><input data-testid="preserved-draft" defaultValue="Unsent fixture draft"/><NativeReleaseNotice key={key}/></>);
    window.__updateAccess=access=>{window.__state.access={...window.__state.access,...access};window.__draw()};
    window.__render=state=>{window.__state=state;window.__opens=0;window.__retries=0;window.__dismisses=0;window.__routes=[];
      document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';key++;window.__draw()};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env': '{}', 'process.env.NODE_ENV': '"production"', __DEV__: 'false' }, plugins: [{ name: 'native-release-fixtures', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : null);
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents: mocks[args.path] }));
    } }],
  });
  const outputIndex = process.argv.indexOf('--output');
  assert.ok(outputIndex === -1 || process.argv[outputIndex + 1], '--output requires a directory');
  const output = path.resolve(root, outputIndex === -1 ? `tmp/native-release-visual-${Date.now()}` : process.argv[outputIndex + 1]);
  const relativeOutput = path.relative(root, output);
  assert.ok(relativeOutput && !relativeOutput.startsWith('..') && !path.isAbsolute(relativeOutput), 'Output must remain in the workspace');
  assert.ok(!fs.existsSync(path.join(output, 'visual.json')), 'Preserve previous evidence; choose a new output directory');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
    await page.setContent(`<html><head><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    assert.equal(await page.evaluate(() => typeof window.__render), 'function', JSON.stringify(errors));
    const baseAccess = { dataSourceMode: 'live', hasLoadedStoredAccess: true, hasLiveAuthSession: true, requiresLegalConsent: false, hasSessionRestoreError: false };
    const base = { theme: 'kurdlove', language: 'en', pathname: '/', top: 47, bottom: 34, status: 'update-required', linkFails: false, access: baseAccess };
    async function render(state) {
      await page.evaluate(state => window.__render(state), { ...base, ...state, access: { ...baseAccess, ...state.access } });
      if (!state.disabled && !['/auth', '/welcome', '/legal-consent', '/profile/settings', '/settings-detail', '/report', '/safety'].includes(state.pathname)) {
        await page.getByTestId('native-release-notice').waitFor();
      } else await page.getByTestId('native-release-notice').waitFor({ state: 'hidden' });
      await page.evaluate(() => document.fonts.ready);
    }
    for (const [width, height] of [[320, 568], [390, 844], [412, 915], [844, 390]]) {
      for (const language of ['en', 'ckb']) for (const status of ['update-required', 'update-available']) for (const scale of [1, 1.6]) {
        await page.setViewportSize({ width, height });
        await render({ language, status, theme: width === 412 ? 'midnight' : 'kurdlove', top: height < 500 ? 0 : 47, bottom: height < 500 ? 21 : 34 });
        if (scale > 1) await page.evaluate(scale => {
          for (const text of document.querySelectorAll('[data-testid="native-release-notice"] [dir="auto"]')) {
            const style = getComputedStyle(text); text.style.fontSize = `${parseFloat(style.fontSize) * scale}px`;
            text.style.lineHeight = `${parseFloat(style.lineHeight) * scale}px`;
          }
        }, scale);
        const notice = page.getByTestId('native-release-notice'); const body = await notice.textContent();
        if (language === 'ckb') { assert.match(body, /[\u0600-\u06ff]/); assert.ok(!body.includes('Update required') && !body.includes('Update available')); }
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-testid="native-release-notice"] [dir="auto"]')]
          .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.textContent)), []);
        const box = await notice.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width + 1); assert.ok(box.y >= 0 && box.y + box.height <= height + 1);
        for (const button of await notice.getByRole('button').all()) {
          await button.scrollIntoViewIfNeeded(); const b = await button.boundingBox(); assert.ok(b.height >= 44 && b.width >= 44);
          assert.ok(b.y >= 0 && b.y + b.height <= height + 1);
        }
        await page.getByTestId('native-release-open').scrollIntoViewIfNeeded();
        const screenshot = `${width}x${height}-${language}-${status}-${scale}.png`;
        await page.screenshot({ path: path.join(output, screenshot) });
        results.push({ width, height, language, status, textScale: scale, screenshot, result: 'PASS' });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await render({ status: 'update-available' });
    await page.getByTestId('native-release-dismiss').click(); await page.getByTestId('native-release-notice').waitFor({ state: 'hidden' });
    assert.equal(await page.getByTestId('preserved-draft').inputValue(), 'Unsent fixture draft');
    await render({ status: 'update-required', linkFails: true });
    assert.equal(await page.getByTestId('native-release-dismiss').count(), 0);
    await page.getByTestId('native-release-open').click(); await page.getByTestId('native-release-dismiss').waitFor();
    assert.match(await page.getByTestId('native-release-notice').textContent(), /Could not open the update/);
    await page.getByTestId('native-release-dismiss').click(); await page.getByTestId('native-release-notice').waitFor({ state: 'hidden' });
    await render({ status: 'update-required' }); await page.getByTestId('native-release-retry').click();
    assert.equal(await page.evaluate(() => window.__retries), 1);
    await page.getByTestId('native-release-settings').click(); await page.getByTestId('native-release-notice').waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.__routes), ['/profile/settings']);
    assert.equal(await page.getByTestId('preserved-draft').inputValue(), 'Unsent fixture draft');
    const accountNavigation = [];
    for (const test of [
      { name: 'guest', access: { hasLiveAuthSession: false }, expected: '/auth' },
      { name: 'session restoring', access: { hasLoadedStoredAccess: false, hasLiveAuthSession: false }, expected: '/auth' },
      { name: 'unverified stored session', access: { hasLoadedStoredAccess: false }, expected: '/auth' },
      { name: 'failed restore without session', access: { hasLiveAuthSession: false, hasSessionRestoreError: true }, expected: '/auth' },
      { name: 'local data is not a live session', access: { dataSourceMode: 'local' }, expected: '/auth' },
      { name: 'consent required', access: { requiresLegalConsent: true }, expected: '/legal-consent' },
      { name: 'authenticated account', access: {}, expected: '/profile/settings' },
      { name: 'session ends while notice mounted', access: {}, change: { hasLiveAuthSession: false }, expected: '/auth' },
      { name: 'consent changes while notice mounted', access: {}, change: { requiresLegalConsent: true }, expected: '/legal-consent' },
    ]) {
      await render({ access: test.access });
      if (test.change) {
        await page.evaluate(access => window.__updateAccess(access), test.change);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      await page.getByTestId('native-release-settings').click();
      await page.getByTestId('native-release-notice').waitFor({ state: 'hidden' });
      const actual = await page.evaluate(() => window.__routes);
      const draft = await page.getByTestId('preserved-draft').inputValue();
      accountNavigation.push({ name: test.name, expected: test.expected, actual, draftRetained: draft === 'Unsent fixture draft',
        status: actual.length === 1 && actual[0] === test.expected && draft === 'Unsent fixture draft' ? 'PASS' : 'FAIL' });
    }
    for (const pathname of ['/welcome', '/auth', '/legal-consent', '/settings-detail', '/report', '/safety']) await render({ pathname });
    await render({ disabled: true }); assert.equal(await page.evaluate(() => window.__opens), 0);
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const accountFailures = accountNavigation.filter(test => test.status === 'FAIL');
    const report = { status: accountFailures.length ? 'FAIL' : 'PASS', cases: results.length, results, accountNavigation, interactions: ['optional dismissal', 'required update link failure escape', 'retry', 'account settings route',
      'welcome/auth/consent/account/report/safety exclusions', 'sibling draft DOM retained', 'disabled configuration invisible'], errors, requests,
      limits: ['Actual React Native notice via RN Web with fixture device monitor; core runtime tested separately.',
        'Text scale is a DOM font-size/line-height simulation, not native Dynamic Type.', 'Account access and routing are isolated fixtures, not actual Auth, AppDataProvider or SettingsScreen acceptance.',
        'No real device, native modal, store handler, full app navigation or hosted policy acceptance.'] };
    fs.writeFileSync(path.join(output, 'visual.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ status: report.status, cases: results.length, accountNavigationPassed: accountNavigation.length - accountFailures.length,
      accountNavigationTotal: accountNavigation.length, output }));
    if (accountFailures.length) process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
