const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = expoRequire('playwright');
const listFile = 'rork-2026-main/expo/app/events.tsx', detailFile = 'rork-2026-main/expo/app/event-detail.tsx';
function initializer(file, name) { const { node, source } = variableInitializer(file, name); return node.getText(source); }
const listSource = ts.createSourceFile(listFile, fs.readFileSync(listFile, 'utf8'), ts.ScriptTarget.Latest, true);
const card = listSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'EventCard').getText(listSource);
const detailSource = ts.createSourceFile(detailFile, fs.readFileSync(detailFile, 'utf8'), ts.ScriptTarget.Latest, true);
let button;
function visit(node) { if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText(detailSource) === 'testID' && p.initializer?.text === 'event-rsvp')) button = node.getText(detailSource); ts.forEachChild(node, visit); }
visit(detailSource); assert.ok(button);

async function main() {
  const output = path.join(root, process.argv.includes('--list-regression') ? 'tmp/b01-lists-rsvp-2026-10-18' : '.tmp/live-event-ui'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React,{useMemo} from 'react'; import {createRoot} from 'react-dom/client';
    import {View,StyleSheet,Platform} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
    import {Check,ChevronRight,Clock,MapPin,Users} from 'lucide-react-native';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {useLiveEventRsvps} from '@/lib/events/useLiveEventRsvps';
    import {useTheme} from '@/contexts/ThemeContext';
    import {themes} from '@/constants/colors';
    import Avatar from '@/components/Avatar'; import LocalRsvpFeedback from '@/components/LocalRsvpFeedback';
    import {WEB_TEXT_INPUT_RESET} from '@/lib/ui/webInput';
    const router={push(){}};
    const MemberTranslationField=({children,original})=>children(original);
    const styles=${initializer(listFile, 'styles')};
    const detailStyles=${initializer(detailFile, 'styles')};
    ${card}
    function Fixture({user}) {
      const {colors}=useTheme();
      const source=useMemo(()=>({id:'fixture-event',title:'Community evening',description:'Music and conversation.',date:'Sep 30, 2026',time:'18:00',city:'Oslo',isRsvp:false,attendees:3,maxAttendees:20,cover:window.__cover}),[user]);
      const state=useLiveEventRsvps(user,true,'fixture-event');const event=state.apply(source);
      const canRsvp=true,isGoing=event.isRsvp,rsvpBusy=state.isPending(event.id),rsvpDisabled=state.blocked||rsvpBusy,rsvpError=state.hasError(event.id);
      const handleRsvp=()=>state.toggle(source);
      window.__visible={going:isGoing,busy:rsvpBusy,error:state.hasError(event.id)};
      return <View style={{padding:12,gap:16}}>
        <EventCard item={event} isRsvpPending={rsvpBusy} rsvpDisabled={rsvpDisabled} rsvpError={state.hasError(event.id)} onToggleRsvp={handleRsvp}/>
        <View style={{flexDirection:'row'}}>${button.replaceAll('styles.', 'detailStyles.')}</View>
        <LocalRsvpFeedback readError={false} writeError={state.hasError(event.id)} fetching={false} onRetry={()=>undefined}/>
      </View>;
    }
    const root=createRoot(document.getElementById('root'));let client;
    window.__render=(config,fresh=true)=>{window.__state=config;if(fresh){client=new QueryClient({defaultOptions:{queries:{retry:false}}});window.__calls=[];}
      document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;
      document.body.style.background=themes[config.theme].background;
      root.render(<QueryClientProvider client={client}><Fixture key={config.caseId} user={config.user}/></QueryClientProvider>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'fixture-only', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/(ThemeContext|LanguageContext)$|^@\/lib\/api\/events$|^\.\/publicationAccount$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents:
        args.path.endsWith('ThemeContext') ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`
        : args.path.endsWith('LanguageContext') ? `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`
        : args.path.endsWith('publicationAccount') ? `export const withPublicationAccount=()=>{throw Error('Network forbidden')};`
        : `export const rsvpLiveEvent=(id,desired,user)=>new Promise((resolve,reject)=>{window.__calls.push({id,desired,user});window.__settle=ok=>ok?resolve({id,isRsvp:desired,attendees:desired?4:3}):reject(Error('Fixture lost response'));});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const boldFont = fs.readFileSync(path.join(app, 'assets/fonts/NotoSansArabic-Bold.ttf')).toString('base64');
  const cover = 'data:image/png;base64,' + fs.readFileSync(path.join(app, 'assets/images/welcome-event-card.png')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}@font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${boldFont})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.evaluate(cover => { window.__cover = cover; }, cover); await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 360, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`, config = { language, theme, caseId, user: 'owner' };
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(c => window.__render(c), config);
      const list = page.getByTestId('event-rsvp-fixture-event'), detail = page.getByTestId('event-rsvp'); await list.waitFor();
      await page.waitForFunction(() => window.__visible && !window.__visible.going && !window.__visible.busy); await page.evaluate(() => document.fonts.ready);
      const before = await list.textContent(); await list.click(); await page.waitForFunction(() => window.__visible.busy);
      assert.equal(await detail.getAttribute('aria-disabled'), 'true'); assert.equal(await detail.getAttribute('aria-busy'), 'true');
      assert.equal(await page.evaluate(() => window.__visible.going), false);
      const box = await list.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); assert.equal(await page.evaluate(() => window.__calls.length), 1);
      await page.screenshot({ path: path.join(output, caseId + '-pending.png') });
      await page.evaluate(() => window.__settle(false)); await page.waitForFunction(() => window.__visible.error && !window.__visible.busy); assert.notEqual(await list.textContent(), before); assert.equal(await page.evaluate(() => window.__visible.going), false);
      if (language === 'ckb') { assert.doesNotMatch(await detail.textContent(), /[A-Za-z]/); for (const error of await page.getByTestId('local-rsvp-error').all()) assert.doesNotMatch(await error.textContent(), /[A-Za-z]/); }
      await page.screenshot({ path: path.join(output, caseId + '-error.png') });
      await detail.click(); await page.waitForFunction(() => window.__calls.length === 2); await page.evaluate(() => window.__settle(true));
      await page.waitForFunction(() => window.__visible.going && !window.__visible.busy && !window.__visible.error);
      assert.deepEqual(await page.evaluate(() => window.__calls.map(c => c.desired)), [true, true]);
      for (const control of [list, detail]) { const b = await control.boundingBox(); assert.ok(b.height >= 44 && b.x >= 0 && b.x + b.width <= width); }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, caseId + '-confirmed.png') });
      await detail.click(); await page.waitForFunction(() => window.__calls.length === 3); await page.evaluate(c => window.__render({ ...c, user: 'other' }, false), config);
      await page.waitForFunction(() => !window.__visible.going && !window.__visible.busy); await page.evaluate(() => window.__settle(true));
      await page.waitForTimeout(40); assert.equal(await page.evaluate(() => window.__visible.going), false);
      results.push({ caseId, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual extracted EventCard/detail button, controller, RN Web and localization; fixture account/API, no full route or backend acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
