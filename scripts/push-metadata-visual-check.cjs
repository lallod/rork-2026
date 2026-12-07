const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { fixture, OWNER, key, removalKey, registered, installation } = require('./push-registration-account-check.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const { chromium } = createRequire(path.join(app, 'package.json'))('playwright');
const esbuild = require('esbuild');
const { source, node: styles } = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'styles');
let section;
function visit(node) {
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(source) === 'testID' && a.initializer?.text === 'settings-push-status')) section = node.getText(source);
  ts.forEachChild(node, visit);
}
visit(source); assert.ok(section);
async function main() {
  const states = {};
  for (const kind of ['corrupt', 'legacy', 'pending']) {
    const f = fixture();
    if (kind === 'corrupt') f.state.storage.set(key(OWNER), 'broken');
    if (kind === 'legacy') f.state.storage.set(`kurdlove_push_registration:${OWNER}`, JSON.stringify(registered));
    if (kind === 'pending') f.state.storage.set(removalKey(OWNER), installation(9));
    states[kind] = await f.native.fetchStoredPushRegistration(OWNER);
  }
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {View,StyleSheet,Platform} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
    import {themes} from '@/constants/colors';import {platformShadow} from '@/lib/ui/shadows';
    const styles=${styles.getText(source)};const root=createRoot(document.getElementById('root'));
    function Status(){const colors=themes[window.__state.theme],pushRegistration=window.__state.registration;
      const isSendingPushTest=false,settingsAccount={isCurrent:()=>true},liveCurrentUserId='fixture',isLiveMode=true;
      const getPushTokenPreview=()=>{throw Error('Unexpected token exposure')};
      const setIsSendingPushTest=()=>{},setPushRegistration=()=>{},setSaveNotice=()=>{};
      const sendLocalPushTest=async()=>{window.__previews++;return pushRegistration};
      return <View style={{padding:12}}>${section}</View>;
    }
    window.__render=state=>{window.__state=state;window.__previews=0;document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';root.render(<Status key={JSON.stringify(state)}/>)};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    plugins: [{ name: 'fixture-language', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/LanguageContext$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ loader: 'ts', resolveDir: app,
        contents: `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});` }));
    } }],
  });
  const output = path.join(root, 'docs/verification/b04-metadata-2026-09-30'); fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true }); const results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext(); await context.route('**/*', r => { requests.push(r.request().url()); return r.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
    await page.setContent(`<html><head><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 390, 412]) for (const language of ['en', 'ckb']) for (const [kind, registration] of Object.entries(states)) {
      await page.setViewportSize({ width, height: 460 });
      await page.evaluate(state => window.__render(state), { registration, language, theme: width === 390 ? 'midnight' : 'kurdlove' });
      await page.getByTestId('settings-push-status').waitFor(); await page.evaluate(() => document.fonts.ready);
      const text = await page.getByTestId('settings-push-status').textContent();
      if (language === 'en') assert.ok(text.includes(registration.message));
      else { assert.equal(text.includes(registration.message), false); assert.match(text, /[\u0600-\u06ff]/); }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[dir="auto"]')].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)), []);
      const screenshot = `status-${kind}-${width}-${language}.png`; await page.screenshot({ path: path.join(output, screenshot) });
      results.push({ kind, width, language, screenshot, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    fs.writeFileSync(path.join(output, 'visual.json'), JSON.stringify({ status: 'PASS', results, errors, requests, limits: ['Actual extracted push status card with actual metadata states; isolated RN Web, not native or full settings navigation.'] }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'PASS', cases: results.length, output }));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
