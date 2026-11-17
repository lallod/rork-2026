const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const appRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = appRequire('playwright');
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const source = variableInitializer(file, 'localEventShareBlocked').source;
function initializer(name) { const { node, source } = variableInitializer(file, name); return node.getText(source); }
function fragment(testId, kind) {
  const matches = [];
  function visit(node) { if (kind(node) && node.getText(source).includes(testId)) matches.push(node); ts.forEachChild(node, visit); }
  visit(source); matches.sort((a, b) => a.getWidth(source) - b.getWidth(source));
  if (!matches.length) throw Error('Missing source fragment: ' + testId);
  return matches[0].getText(source);
}
const banner = fragment('chat-remove-shared-event', node => ts.isJsxExpression(node) && node.expression && ts.isConditionalExpression(node.expression));
const send = fragment('chat-send-message', ts.isJsxElement);
const styleSource = variableInitializer(file, 'styles').node.arguments[0];
const selectedStyles = styleSource.properties.filter(property => ['blockedBanner', 'blockedBannerText', 'composerIcon', 'sendButton', 'disabledControl'].includes(property.name?.getText(source)));
async function main() {
  const output = path.join(root, '.tmp/local-event-visibility'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React,{useState,useMemo} from 'react';import {createRoot} from 'react-dom/client';import {View,StyleSheet} from 'react-native';
    import {X,Send} from 'lucide-react-native';import {LocalizedText as Text,LocalizedTextInput as TextInput,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
    import LocalEventFeedback from '@/components/LocalEventFeedback';import {themes} from '@/constants/colors';
    import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';import {fetchLocalEventVisibilityState} from '@/lib/events/localEventVisibilityState';
    import {getPublicEvents} from '@/lib/events/publicEventVisibility';
    const styles=StyleSheet.create({${selectedStyles.map(node => node.getText(source)).join(',')}});
    function Fixture(){const [dismissedEventContext,setDismissedEventContext]=useState();const [draft,setDraft]=useState('Unsent draft');
      const localEventVisibilityStateQuery=useQuery({queryKey:['visibility'],queryFn:fetchLocalEventVisibilityState,retry:false});
      const sharedEventsQuery={isSuccess:true,isError:false,data:[{id:'one',title:'Stored event',cover:'stored.jpg',status:'published'}]};
      const dataSourceMode='local',sharedEventId='one',sharedEventName='Untrusted URL title',sharedEventImage='old.jpg',hasConsumedComposerContext=false;
      const localEventReadBlocked=${initializer('localEventReadBlocked')};const localEventReadError=${initializer('localEventReadError')};
      const sharedEventSource=${initializer('sharedEventSource')};const sharedEvent=${initializer('sharedEvent')};
      const eventContextKey=${initializer('eventContextKey')};const eventContextDismissed=${initializer('eventContextDismissed')};
      const canShowSharedEvent=${initializer('canShowSharedEvent')};const resolvedSharedEventName=${initializer('resolvedSharedEventName')};
      const localEventShareBlocked=${initializer('localEventShareBlocked')};
      const colors=themes[window.__state.theme],isBlocked=false,isSendingMessage=false,handleSend=()=>{window.__sent++;};
      window.__query={error:localEventVisibilityStateQuery.isError,fetching:localEventVisibilityStateQuery.isFetching,success:localEventVisibilityStateQuery.isSuccess};
      window.__refresh=()=>localEventVisibilityStateQuery.refetch();
      return <View style={{padding:16}}>
        <LocalEventFeedback readError={localEventReadError} fetching={localEventVisibilityStateQuery.isFetching} onRetry={()=>void localEventVisibilityStateQuery.refetch()}/>
        ${banner}
        {resolvedSharedEventName?<Text testID="visible-event" style={{color:colors.foreground}}>{resolvedSharedEventName}</Text>:null}
        <TextInput testID="draft" value={draft} onChangeText={setDraft} style={{color:colors.foreground,height:48}}/>
        ${send}
      </View>;}
    const root=createRoot(document.getElementById('root'));window.__render=config=>{window.__state=config;window.__raw='{}';window.__sent=0;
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
        : `export default {getItem:async()=>window.__raw,setItem:async()=>{throw Error('Unexpected write');}};` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`;
      await page.setViewportSize({ width, height: 844 }); await page.evaluate(config => window.__render(config), { language, theme, caseId });
      await page.getByTestId('visible-event').waitFor(); assert.equal(await page.getByTestId('visible-event').textContent(), 'Stored event');
      await page.evaluate(async () => { window.__raw='{broken';await window.__refresh(); }); await page.getByTestId('local-events-error').waitFor();
      assert.equal(await page.getByTestId('visible-event').count(), 0); assert.equal(await page.getByTestId('chat-send-message').getAttribute('aria-disabled'), 'true');
      assert.equal(await page.getByTestId('draft').inputValue(), 'Unsent draft');
      if (language === 'ckb') assert.doesNotMatch(await page.getByRole('alert').allTextContents().then(values => values.join('')), /[A-Za-z]/);
      for (const id of ['local-events-retry', 'chat-remove-shared-event']) { const box = await page.getByTestId(id).boundingBox(); assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width); }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(output, caseId + '-error.png') });
      await page.evaluate(() => { window.__raw='{"one":{"status":"hidden"}}'; }); await page.getByTestId('local-events-retry').click(); await page.waitForFunction(() => window.__query.success);
      assert.equal(await page.getByTestId('visible-event').count(), 0); assert.equal(await page.getByTestId('chat-send-message').getAttribute('aria-disabled'), 'true');
      await page.getByTestId('chat-remove-shared-event').click(); assert.equal(await page.getByTestId('draft').inputValue(), 'Unsent draft');
      await page.getByTestId('chat-send-message').click(); assert.equal(await page.evaluate(() => window.__sent), 1);
      assert.equal(await page.getByTestId('visible-event').count(), 0); results.push({ caseId, status: 'PASS' });
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Actual chat JSX/state expressions, visibility store, feedback and localization; isolated providers, not full authenticated routes or native acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
