const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const appRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = appRequire('playwright');
async function main() {
  const output = path.join(root, '.tmp/local-event-storage'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {View} from 'react-native';
    import LocalEventFeedback from '@/components/LocalEventFeedback';import {themes} from '@/constants/colors';
    import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';
    import {fetchLocalEvents} from '@/lib/events/localEvents';
    function Fixture(){const query=useQuery({queryKey:['fixture'],queryFn:fetchLocalEvents,retry:false});
      window.__query={error:query.isError,fetching:query.isFetching,success:query.isSuccess};
      return <View style={{padding:16}}><LocalEventFeedback readError={query.isError} fetching={query.isFetching} onRetry={()=>{void query.refetch();}}/></View>;}
    const root=createRoot(document.getElementById('root'));window.__render=config=>{window.__state=config;window.__raw='{broken';window.__reads=0;
      document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
      root.render(<QueryClientProvider client={new QueryClient()}><Fixture key={config.caseId}/></QueryClientProvider>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'isolated-providers', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/(ThemeContext|LanguageContext)$|^@react-native-async-storage\/async-storage$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents:
        args.path.endsWith('ThemeContext') ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`
        : args.path.endsWith('LanguageContext') ? `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`
        : `export default {getItem:async()=>{window.__reads++;if(window.__hold)await new Promise(resolve=>window.__release=resolve);return window.__raw;},setItem:async()=>{throw Error('Unexpected storage write');}};` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', r => { requests.push(r.request().url()); return r.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`;
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(c => window.__render(c), { language, theme, caseId });
      const feedback = page.getByTestId('local-events-error'), retry = page.getByTestId('local-events-retry'); await feedback.waitFor(); await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => window.__raw), '{broken');
      if (language === 'ckb') assert.doesNotMatch(await feedback.textContent(), /[A-Za-z]/);
      const box = await retry.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, caseId + '-error.png') });
      await page.evaluate(() => { window.__hold = true; }); await retry.click(); await page.waitForFunction(() => window.__query.fetching);
      await page.waitForFunction(() => typeof window.__release === 'function');
      await page.evaluate(() => { window.__hold = false; window.__release(); }); await page.waitForFunction(() => !window.__query.fetching);
      assert.equal(await page.evaluate(() => window.__raw), '{broken'); assert.equal(await feedback.count(), 1);
      await page.evaluate(() => { window.__raw = '[]'; }); await retry.click(); await page.waitForFunction(() => window.__query.success);
      assert.equal(await feedback.count(), 0); assert.equal(await page.evaluate(() => window.__reads), 3);
      results.push({ caseId, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual local event store, feedback, QueryClient and localization; isolated storage/providers, not full routes or native acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
