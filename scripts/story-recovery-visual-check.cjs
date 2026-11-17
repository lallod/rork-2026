const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = expoRequire('playwright');

// Real notice, translations, fonts and RN Web controls; provider state is fixture-only.
// No live account, Supabase call, publication, deletion or app route is used here.
async function main() {
  const output = path.join(root, '.tmp/story-recovery-ui');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      import Notice from '@/components/StoryRecoveryNotice';
      import {themes} from '@/constants/colors';
      const root=createRoot(document.getElementById('root'));
      window.__render=(state)=>{window.__state=state;window.__calls={resume:0,remove:0,help:0};
        document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';document.documentElement.lang=state.language;
        document.body.style.background=themes[state.theme].background;
        root.render(<Notice key={JSON.stringify(state)} visible={state.visible} error={state.error} busy={state.busy}
          canRemove={state.canRemove} needsHelp={state.needsHelp} onHelp={()=>window.__calls.help++}
          onResume={()=>window.__calls.resume++} onRemove={()=>window.__calls.remove++}/>);};`,
      resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'fixture-providers', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/(LanguageContext|ThemeContext)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app,
        contents: args.path.endsWith('ThemeContext')
          ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`
          : `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:(s)=>translateTextNode(s,window.__state.language)});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true });
  const results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 320 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font}) format('truetype')}
      body{margin:0;padding-top:24px}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 360, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      await page.setViewportSize({ width, height: 320 });
      for (const mode of ['pending', 'error', 'help']) {
        const error = mode !== 'pending', needsHelp = mode === 'help';
        const state = { language, theme, visible: true, canRemove: true, busy: false, error, needsHelp };
        await page.evaluate(state => window.__render(state), state);
        const notice = page.getByTestId('story-recovery-notice'), resume = page.getByTestId('story-recovery-resume'),
          secondary = page.getByTestId(needsHelp ? 'story-recovery-help' : 'story-recovery-remove');
        await resume.waitFor(); await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(50);
        const boxes = await Promise.all([resume.boundingBox(), secondary.boundingBox()]);
        for (const box of boxes) assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width, `Invalid target ${JSON.stringify({state,width,box})}`);
        assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x || boxes[1].x + boxes[1].width <= boxes[0].x
          || boxes[0].y + boxes[0].height <= boxes[1].y || boxes[1].y + boxes[1].height <= boxes[0].y, 'Buttons overlap');
        const metrics = await notice.evaluate(node => ({ overflow: document.documentElement.scrollWidth > innerWidth,
          clipped: [...node.querySelectorAll('*')].filter(x => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0).map(x => x.textContent),
          text: node.textContent, labels: [...node.querySelectorAll('[role="button"]')].map(x => x.getAttribute('aria-label')) }));
        assert.equal(metrics.overflow, false); assert.deepEqual(metrics.clipped, []);
        if (language === 'ckb') { assert.doesNotMatch(metrics.text, /[A-Za-z]/); for (const label of metrics.labels) assert.doesNotMatch(label, /[A-Za-z]/); }
        for (const icon of await notice.locator('svg').all()) assert.ok(await icon.locator('path,line,polyline').count() > 0, 'Missing icon');
        if (needsHelp) {
          assert.equal(await page.getByTestId('story-recovery-remove').count(), 0);
          assert.equal(await page.getByTestId('story-recovery-help-description').count(), 1);
          await resume.focus(); await page.keyboard.press('Tab');
          assert.equal(await secondary.evaluate(node => node === document.activeElement), true);
          await page.keyboard.press('Enter');
        } else await secondary.click();
        await resume.click(); assert.deepEqual(await page.evaluate(() => window.__calls), { resume: 1, remove: needsHelp ? 0 : 1, help: needsHelp ? 1 : 0 });
        await page.waitForFunction(() => [...document.querySelectorAll('[role="button"]')].every(node => Number(getComputedStyle(node).opacity) >= 0.99));
        await page.screenshot({ path: path.join(output, `${language}-${theme}-${width}-${mode}.png`) });
        results.push({ width, language, theme, mode, status: 'PASS' });
      }
    }
    await page.evaluate(() => window.__render({ language: 'en', theme: 'kurdlove', visible: true, canRemove: true, busy: true, error: false }));
    await page.waitForTimeout(50);
    for (const id of ['story-recovery-resume', 'story-recovery-remove']) {
      const button = page.getByTestId(id); assert.equal(await button.getAttribute('aria-disabled'), 'true');
      const box = await button.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    assert.deepEqual(await page.evaluate(() => window.__calls), { resume: 0, remove: 0, help: 0 });
    await page.evaluate(() => window.__render({ language: 'ckb', theme: 'midnight', visible: true, canRemove: false, needsHelp: true, busy: true, error: true }));
    await page.getByTestId('story-recovery-help').waitFor();
    for (const id of ['story-recovery-resume', 'story-recovery-help']) {
      const button = page.getByTestId(id); assert.equal(await button.getAttribute('aria-disabled'), 'true');
      const box = await button.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    assert.deepEqual(await page.evaluate(() => window.__calls), { resume: 0, remove: 0, help: 0 });
    await page.evaluate(() => window.__render({ language: 'en', theme: 'kurdlove', visible: true, canRemove: false, busy: false, error: true }));
    await page.getByTestId('story-recovery-remove').waitFor({ state: 'detached' });
    await page.evaluate(() => window.__render({ language: 'en', theme: 'kurdlove', visible: false, canRemove: false, busy: false, error: false }));
    await page.getByTestId('story-recovery-notice').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', fixture: 'actual recovery notice; provider state mocked; no backend', results,
      extraChecks: ['busy controls do not invoke callbacks', 'busy help is inert', 'help has keyboard access and hides removal', 'storage read error has no remove button', 'hidden notice absent'], errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
