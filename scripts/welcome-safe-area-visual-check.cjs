const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const { chromium } = createRequire(path.join(app, 'package.json'))('playwright');

async function main() {
  const outputArg = process.argv.indexOf('--output');
  const sourceArg = process.argv.indexOf('--source');
  assert.ok(outputArg === -1 || process.argv[outputArg + 1], '--output requires a workspace directory');
  assert.ok(sourceArg === -1 || process.argv[sourceArg + 1], '--source requires a workspace TSX file');
  const source = path.resolve(root, sourceArg === -1 ? 'rork-2026-main/expo/app/welcome.tsx' : process.argv[sourceArg + 1]);
  const output = path.resolve(root, outputArg === -1 ? `tmp/welcome-safe-area-${Date.now()}` : process.argv[outputArg + 1]);
  for (const target of [source, output]) {
    const relative = path.relative(root, target);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Keep fixtures and outputs inside the workspace');
  }
  assert.ok(!fs.existsSync(path.join(output, 'results.json')), 'Preserve previous evidence');
  const mocks = {
    '@/app/welcome': fs.readFileSync(source, 'utf8'),
    '@/contexts/ThemeContext': `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`,
    '@/contexts/LanguageContext': `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language),setLanguage:async()=>{throw Error('Unexpected language mutation')}});`,
    '@/contexts/MotionPreferenceContext': 'export const useReducedMotion=()=>true;',
    'react-native-safe-area-context': 'export const useSafeAreaInsets=()=>window.__state.insets;',
    '@/lib/supabase/client': 'export const isSupabaseAuthEnabled=()=>false;export const supabase=null;',
    '@/lib/ui/alerts': 'export const showAppAlert=()=>{throw Error("Unexpected alert")};',
    'expo-router': `import React from 'react';export const Stack={Screen:()=>null};export const router={push:()=>{throw Error('Unexpected account navigation')}};export const Link=({children,href})=>React.cloneElement(children,{href,onPress:e=>{e.preventDefault();throw Error('Unexpected external navigation')}});`,
    'expo-image': `import React from 'react';import {Image as RNImage} from 'react-native';export const Image=({source,contentFit,...props})=><RNImage {...props} source={typeof source==='string'?{uri:source}:source} resizeMode={contentFit}/>;`,
  };
  const bundle = await esbuild.build({
    stdin: { resolveDir: app, loader: 'tsx', contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import Welcome from '@/app/welcome';import {themes} from '@/constants/colors';
      const root=createRoot(document.getElementById('root'));
      window.__render=config=>{window.__state=config;document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';
        document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
        root.render(<QueryClientProvider client={new QueryClient()}><Welcome key={config.id}/></QueryClientProvider>);};
    ` },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl', '.png': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'welcome-isolated-providers', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'tsx', resolveDir: app, contents: mocks[args.path] }));
    } }],
  });
  fs.mkdirSync(output, { recursive: true });
  const font = name => fs.readFileSync(path.join(app, 'assets/fonts', name)).toString('base64');
  const browser = await chromium.launch({ headless: true });
  const results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<html><head><style>
      @font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font('Rudaw-Regular.ttf')})}
      @font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${font('NotoSansArabic-Bold.ttf')})}
      body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}#root{display:flex;height:100vh}
      </style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const [name, width, height, top, bottom, left, right] of [
      ['android', 360, 800, 24, 24, 0, 0], ['iphone', 390, 844, 59, 34, 0, 0],
      ['small', 320, 568, 24, 48, 0, 0], ['landscape-left', 844, 390, 0, 21, 59, 0],
      ['landscape-right', 844, 390, 0, 21, 0, 59], ['desktop-zero-insets', 1440, 1000, 0, 0, 0, 0],
    ]) for (const language of ['en', 'ckb']) {
      const id = name + '-' + language;
      const insets = { top, bottom, left, right };
      await page.setViewportSize({ width, height });
      await page.evaluate(config => window.__render(config), { id, language, insets, theme: language === 'ckb' ? 'midnight' : 'kurdlove' });
      const toggle = page.getByTestId('welcome-language-toggle');
      await toggle.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const checks = [];
      const check = (name, condition, detail) => checks.push({ name, status: condition ? 'PASS' : 'FAIL', detail });
      const support = page.getByTestId('welcome-document-support');
      await support.focus();
      const footer = await support.boundingBox();
      check('Footer control remains above the fixed bottom inset', footer.y >= top - 1 && footer.y + footer.height <= height - bottom + 1, footer);
      await page.screenshot({ path: path.join(output, id + '-footer.png') });
      // Browser Tab can traverse the browser chrome between the last and first control.
      for (let step = 0; step < 3 && !(await toggle.evaluate(el => el === document.activeElement)); step++) await page.keyboard.press('Tab');
      check('Keyboard wraps to the language control', await toggle.evaluate(el => el === document.activeElement));
      const header = await toggle.boundingBox();
      check('Focused header stays below the fixed top inset', header.y >= top - 1 && header.y + header.height <= height - bottom + 1, header);
      check('Focused header stays outside side cutouts', header.x >= left - 1 && header.x + header.width <= width - right + 1, header);
      const viewport = await page.getByTestId('welcome-screen').evaluate(el => {
        const scroll = [...el.children].find(child => ['auto', 'scroll'].includes(getComputedStyle(child).overflowY));
        if (!scroll) return null;
        const { x, y, width, height } = scroll.getBoundingClientRect();
        return { x, y, width, height };
      });
      check('The scroll viewport itself excludes all safe-area edges', viewport && Math.abs(viewport.y - top) < 1
        && Math.abs(viewport.x - left) < 1 && Math.abs(viewport.width - (width - left - right)) < 1
        && Math.abs(viewport.height - (height - top - bottom)) < 1, viewport);
      check('No horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      check('Hero asset loaded', await page.getByTestId('welcome-hero').locator('img').evaluateAll(images => images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0)));
      await page.screenshot({ path: path.join(output, id + '-header.png') });
      await page.getByTestId('welcome-read-more-welcome-dating').click();
      const modal = page.getByTestId('welcome-feature-modal');
      await modal.waitFor();
      const bounds = await modal.boundingBox();
      check('Modal retains its own safe-area bounds without doubling', bounds.y >= Math.max(14, top) - 1
        && bounds.y + bounds.height <= height - Math.max(14, bottom) + 1, bounds);
      await page.getByTestId('welcome-feature-close').click();
      await modal.waitFor({ state: 'hidden' });
      results.push({ id, width, height, insets, language, status: checks.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL', checks });
    }
    const report = { taskId: 'B01', source: path.relative(root, source).replaceAll('\\', '/'),
      status: results.every(r => r.status === 'PASS') && !errors.length && !requests.length ? 'PASS' : 'FAIL', results, errors, requests,
      limits: ['Actual Welcome, localized text, default content, brand and document-link components rendered through React Native Web.',
        'Insets, language/theme providers and reduced motion are isolated fixtures. Expo images use the RN Web image adapter with actual local image bytes.',
        'No authentication, external documents, live data, installed APK update, physical device or native focus-after-fix acceptance.'] };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ status: report.status, passed: results.filter(r => r.status === 'PASS').length, total: results.length, output, errors, requests }));
    if (report.status !== 'PASS') process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
