const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const { chromium } = expoRequire('playwright'), esbuild = require('esbuild');
const file = path.join(app, 'app/event-detail.tsx'), source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
function initializer(name) { const found = variableInitializer(path.relative(root, file), name); return found.node.getText(found.source); }
let tools;
function visit(node) {
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText(ast) === 'testID' && p.initializer?.text === 'event-host-tools')) {
    let outer = node.parent;
    while (outer && !ts.isConditionalExpression(outer)) outer = outer.parent;
    assert(outer && outer.condition.getText(ast) === 'isOwnOrganizer'); tools = outer.getText(ast);
  }
  ts.forEachChild(node, visit);
}
visit(ast); assert(tools);

async function main() {
  const output = path.resolve(root, process.argv[2] || '.tmp/event-host-integrity');
  assert(output.startsWith(root + path.sep)); fs.mkdirSync(output, { recursive: true });
  assert.doesNotMatch(source, /setCheckedInCount|setWaitlistCount|hostCheckedInCount|handleHostCheckIn|handleHostWaitlist|Check-in list updated|Waitlist note added/);
  assert.doesNotMatch(source, /Math\.floor\(attendeeCount\s*\*/);
  assert.match(initializer('hostOpenSpotCount'), /event\.maxAttendees - attendeeCount/);
  const update = initializer('handleHostUpdate'); assert.match(update, /"\/event-updates"/); assert.doesNotMatch(update, /openChat|draftMessage|fetch\(|\.insert\(|\.rpc\(/);
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client'; import {View,StyleSheet} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
    import {Check,ClipboardCheck,UserPlus,MessageCircle} from 'lucide-react-native';
    import {useTheme} from '@/contexts/ThemeContext'; import {useLanguage} from '@/contexts/LanguageContext';
    const styles=${initializer('styles')};
    function Fixture() {
      const {colors}=useTheme(),{t}=useLanguage(),config=window.__config;
      const event={id:'fixture-event',title:'QA event',date:'Nov 1, 2026',time:'13:00',location:'Oslo',cover:'',attendees:config.attendees,maxAttendees:50};
      const isOwnOrganizer=config.owner,attendeeCount=event.attendees,hostOpenSpotCount=${initializer('hostOpenSpotCount')};
      const usingLiveEvents=true,eventUsesLiveApi=true,isSyntheticEvent=config.synthetic??false,router={push:value=>window.__routes.push(value)};
      const canOpenWaitlist=${initializer('canOpenWaitlist')};
      const canOpenUpdates=${initializer('canOpenUpdates')};
      const shareTarget=config.target?{id:'fixture-match',name:'QA recipient'}:null;
      const openChat=value=>window.__drafts.push(value);
      const handleHostUpdate=${update};
      return <View style={{padding:12}}>{${tools}}</View>;
    }
    const root=createRoot(document.getElementById('root'));
    window.__render=config=>{window.__config=config;window.__drafts=[];window.__routes=[];document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';root.render(<Fixture key={config.caseId}/>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx','.web.ts','.web.js','.tsx','.ts','.js','.json'], loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'fixture-context', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/(ThemeContext|LanguageContext)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'ts', resolveDir: app, contents: args.path.endsWith('ThemeContext')
        ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__config.theme]});`
        : `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__config.language,isRTL:window.__config.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__config.language)});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app,'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const bold = fs.readFileSync(path.join(app,'assets/fonts/NotoSansArabic-Bold.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}@font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${bold})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320,390]) for (const language of ['en','ckb']) for (const theme of ['kurdlove','midnight']) {
      const caseId = `${language}-${theme}-${width}`, config = { caseId, language, theme, owner: true, target: true, attendees: 20 };
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(c => window.__render(c), config);
      const host = page.getByTestId('event-host-tools'); await host.waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.getByTestId('event-host-check-in-count').count(),0);
      await page.getByTestId('event-host-check-in').click();
      assert.deepEqual(await page.evaluate(()=>window.__routes),[{pathname:'/event-attendance',params:{eventId:'fixture-event'}}]);
      for (const id of ['event-host-waitlist']) {
        const control = page.getByTestId(id);
        assert.equal(await control.isDisabled(), false); const box = await control.boundingBox();
        assert(box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
      assert.deepEqual(await page.evaluate(()=>window.__routes),[{pathname:'/event-attendance',params:{eventId:'fixture-event'}},{pathname:'/event-waitlist',params:{eventId:'fixture-event'}}]);
      assert.equal(await page.evaluate(() => window.__drafts.length), 0);
      assert.doesNotMatch(await host.textContent(), /Check-in list updated|Waitlist note added/);
      if (language === 'ckb') assert.doesNotMatch(await host.textContent(), /[A-Za-z]/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, caseId + '.png') });
      await page.getByTestId('event-host-send-update').click();
      assert.equal(await page.evaluate(() => window.__drafts.length), 0);
      assert.deepEqual((await page.evaluate(() => window.__routes)).at(-1), {pathname:'/event-updates',params:{eventId:'fixture-event'}});
      await page.evaluate(c => window.__render({ ...c, caseId:c.caseId+'-empty', target:false, attendees:0 }), config);
      await page.waitForFunction(()=>{const control=document.querySelector('[data-testid="event-host-send-update"]');return control&&control.getAttribute('aria-disabled')!=='true';});
      assert.equal(await page.getByTestId('event-host-send-update').isDisabled(), false);
      await page.getByTestId('event-host-send-update').click();
      assert.deepEqual(await page.evaluate(()=>window.__routes),[{pathname:'/event-updates',params:{eventId:'fixture-event'}}]);
      await page.evaluate(c => window.__render({ ...c, caseId:c.caseId+'-synthetic', synthetic:true }), config);
      await page.waitForFunction(()=>document.querySelector('[data-testid="event-host-send-update"]')?.getAttribute('aria-disabled')==='true');
      assert.equal(await page.getByTestId('event-host-send-update').isDisabled(), true);
      await page.evaluate(c => window.__render({ ...c, caseId:c.caseId+'-nonowner', owner:false }), config);
      await host.waitFor({ state: 'detached' }); assert.equal(await page.evaluate(() => window.__drafts.length), 0);
      results.push({ caseId, status: 'PASS', attendanceRoute: true, noInventedCount: true, waitlistRoute: true, ownedOnly: true, updatesRoute: true, updatesIndependentOfMatches: true, syntheticBroadcastDenied: true });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', taskId: 'B01', screenId: 'S14',
      scope: 'Actual extracted owner conditional, host JSX, styles and update handler with RN Web/localization. Fixture account/event, no full-route, native or hosted-write acceptance.',
      results, errors, requests, sourceRules: ['No invented checked-in count', 'No unpersisted check-in/waitlist mutations or success notices', 'Existing RSVP-derived going/open-spots values retained; organizer updates no longer open an unrelated match chat'],
      doesNotCover: ['Attendance page and backend are tested separately', 'Persistent waitlist', 'Attendee broadcast'] };
    fs.writeFileSync(path.join(output,'results.json'), JSON.stringify(summary,null,2)+'\n'); console.log(JSON.stringify(summary,null,2));
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
