const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const appRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = appRequire('playwright');
const file = 'rork-2026-main/expo/app/my-events.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const card = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'MyEventCard').getText(source);
const { node, source: styleSource } = variableInitializer(file, 'styles');
async function main() {
  const output = path.join(root, process.argv.includes('--profile-regression') ? 'tmp/b01-profile-removal-2026-10-18' : '.tmp/event-removal'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {View,StyleSheet} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity,LocalizedActivityIndicator as ActivityIndicator} from '@/components/LocalizedText';
    import {ChevronRight,MapPin,Users,Trash2} from 'lucide-react-native';import Avatar from '@/components/Avatar';
    import AppAlertHost from '@/components/AppAlertHost';import {useTheme} from '@/contexts/ThemeContext';import {themes} from '@/constants/colors';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {useEventRemoval} from '@/lib/events/useEventRemoval';
    const MemberTranslationField=({children,original})=>children(original);
    const router={push(){}};const styles=${node.getText(styleSource)};${card}
    function Fixture({user}){const state=useEventRemoval(user,true,true,'list');const event={id:'e1',organizerId:user,title:'Community evening',category:'Culture',date:'Sep 30, 2026',time:'18:00',city:'Oslo',attendees:3,maxAttendees:20,cover:window.__cover};
      window.__visible={pending:state.isPending('e1'),removed:state.isRemoved('e1')};
      return <><View style={{padding:16}}>{!state.isRemoved('e1')&&<MyEventCard event={event} canRemove={!state.isPending('e1')} pending={state.isPending('e1')} onRemove={e=>state.request(e,()=>window.__done++)}/>}</View><AppAlertHost/></>;}
    const root=createRoot(document.getElementById('root'));let client;window.__render=(config,fresh=true)=>{window.__state=config;if(fresh){client=new QueryClient();window.__calls=[];window.__done=0;}
      document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
      root.render(<QueryClientProvider client={client}><Fixture key={config.caseId} user={config.user}/></QueryClientProvider>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'isolated-providers', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/(ThemeContext|LanguageContext)$|^@\/lib\/api\/(events|userIds)$|^@\/lib\/events\/localEvents$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents:
        args.path.endsWith('ThemeContext') ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`
        : args.path.endsWith('LanguageContext') ? `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`
        : args.path.endsWith('userIds') ? `export const isSameLiveUserId=(a,b)=>a===b;`
        : args.path.endsWith('localEvents') ? `export const removeLocalEvent=()=>{throw Error('Unexpected local write')};`
        : `export const deleteLiveEvent=(id,user)=>new Promise((resolve,reject)=>{window.__calls.push({id,user});window.__settle=ok=>ok?resolve():reject(Error('Fixture lost response'));});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const bold = fs.readFileSync(path.join(app, 'assets/fonts/NotoSansArabic-Bold.ttf')).toString('base64');
  const cover = 'data:image/png;base64,' + fs.readFileSync(path.join(app, 'assets/images/welcome-event-card.png')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', r => { requests.push(r.request().url()); return r.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}@font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${bold})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.evaluate(x => window.__cover = x, cover); await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`, config = { language, theme, caseId, user: 'owner' };
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(c => window.__render(c), config);
      const remove = page.getByTestId('my-event-remove-e1'), confirm = page.getByTestId('app-alert-confirm'); await remove.waitFor(); await page.evaluate(() => document.fonts.ready);
      await remove.click(); await confirm.waitFor(); assert.equal(await page.evaluate(() => window.__calls.length), 0);
      for (const c of [confirm, page.getByTestId('app-alert-cancel')]) { const b = await c.boundingBox(); assert.ok(b.height >= 44 && b.x >= 0 && b.x + b.width <= width); }
      if (language === 'ckb') assert.doesNotMatch(await page.getByTestId('app-alert-dialog').textContent(), /[A-Za-z]/);
      await page.screenshot({ path: path.join(output, caseId + '-confirm.png') });
      await page.getByTestId('app-alert-cancel').click(); assert.equal(await page.evaluate(() => window.__calls.length), 0);
      await remove.click(); await confirm.click(); await page.waitForFunction(() => window.__visible.pending);
      assert.equal(await remove.getAttribute('aria-disabled'), 'true'); assert.equal(await remove.getAttribute('aria-busy'), 'true');
      await page.screenshot({ path: path.join(output, caseId + '-pending.png') });
      await page.evaluate(() => window.__settle(false)); await confirm.waitFor(); assert.equal(await page.getByTestId('my-event-card-e1').count(), 1);
      await confirm.click(); await remove.click(); await confirm.click(); await page.waitForFunction(() => window.__calls.length === 2);
      await page.evaluate(() => window.__settle(true)); await page.waitForFunction(() => window.__visible.removed); assert.equal(await page.getByTestId('my-event-card-e1').count(), 0); assert.equal(await page.evaluate(() => window.__done), 1);
      await page.evaluate(c => window.__render({ ...c, caseId: c.caseId + '-stale' }), config); await remove.waitFor(); await remove.click(); await confirm.waitFor();
      await page.evaluate(c => window.__render({ ...c, caseId: c.caseId + '-stale', user: 'other' }, false), config); await confirm.click(); assert.equal(await page.evaluate(() => window.__calls.length), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); results.push({ caseId, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual MyEventCard, AppAlertHost, removal hook and localization; isolated providers, not full route/native acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
