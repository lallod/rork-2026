const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = expoRequire('playwright');

async function main() {
  // Render the actual screen function/styles with fixture query state, never a live account.
  const { node: styleNode, source } = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'styles');
  let render;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'renderVerificationControls') render = node.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(render);
  const output = path.join(root, '.tmp/verification-recovery-ui');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
      import {View,StyleSheet} from 'react-native';
      import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity,LocalizedImage as Image} from '@/components/LocalizedText';
      import {Camera,Upload,Shield,ShieldCheck,RefreshCw,HelpCircle} from 'lucide-react-native';
      import {themes} from '@/constants/colors';
      const styles=${styleNode.getText(source)};
      function Controls(){
        const state=window.__state,colors=themes[state.theme],currentUser={verified:false};
        const settingsAccount={isCurrent:()=>window.__current};
        const router={push:r=>window.__calls.push(r.params.section)};
        const isLiveMode=true,verificationSelfieUri=null,pendingActionLabels=new Set();
        const verificationQuery={data:null,refetch:()=>window.__calls.push('status')};
        const verificationResumeQuery={data:{needsHelp:state.help,helpReason:state.reason,canResume:false},isFetching:state.busy,refetch:()=>window.__calls.push('resume')};
        const verificationMutation={isPending:false};
        const isPickingVerificationSelfie=false;
        const pickVerificationSelfie=()=>window.__calls.push('pick'),submitVerificationSelfie=()=>window.__calls.push('submit');
        ${render}
        return renderVerificationControls();
      }
      const root=createRoot(document.getElementById('root'));
      window.__render=state=>{window.__state=state;window.__current=true;window.__calls=[];
        document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';
        document.body.style.background=themes[state.theme].background;
        root.render(<Controls key={JSON.stringify(state)}/>);};`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    plugins: [{ name: 'fixture-language', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/LanguageContext$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ loader: 'ts', resolveDir: app,
        contents: `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true });
  const results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<html><head><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0;padding:16px}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const reason of [undefined, 'unreadable']) for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(state => window.__render(state), { language, theme, reason, help: true, busy: false });
      const help = page.getByTestId('settings-detail-verification-help');
      const retry = page.getByTestId('settings-detail-retry-verification-status');
      await help.waitFor(); await page.evaluate(() => document.fonts.ready);
      if (language === 'en') await page.getByText(reason === 'unreadable'
        ? 'We could not safely read your saved verification attempt. Your saved information is unchanged. Contact support before sending another selfie.'
        : 'We could not safely reconnect an older verification attempt. Your saved information is unchanged. Contact support before sending another selfie.', { exact: true }).waitFor();
      for (const button of [help, retry]) {
        const box = await button.boundingBox();
        assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width);
        if (language === 'ckb') assert.doesNotMatch(await button.textContent(), /[A-Za-z]/);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      for (const id of ['settings-detail-pick-verification-selfie', 'settings-detail-submit-verification-selfie']) {
        assert.equal(await page.getByTestId(id).getAttribute('aria-disabled'), 'true');
      }
      await help.click(); await retry.click();
      assert.deepEqual(await page.evaluate(() => window.__calls), ['help', 'status', 'resume']);
      await page.evaluate(() => { window.__current = false; });
      await help.click(); await retry.click();
      assert.deepEqual(await page.evaluate(() => window.__calls), ['help', 'status', 'resume']);
      await page.screenshot({ path: path.join(output, `${language}-${theme}-${width}-${reason ?? 'legacy'}.png`), fullPage: true });
      results.push({ width, language, theme, reason: reason ?? 'legacy', status: 'PASS' });
    }
    await page.evaluate(() => window.__render({ language: 'en', theme: 'kurdlove', help: true, busy: true }));
    assert.equal(await page.getByTestId('settings-detail-retry-verification-status').getAttribute('aria-disabled'), 'true');
    await page.evaluate(() => window.__render({ language: 'en', theme: 'kurdlove', help: false, busy: false }));
    await page.getByTestId('settings-detail-verification-help').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual render function, styles, localized controls; query/router fixtures. Not authenticated route or physical-device acceptance.', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
