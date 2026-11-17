const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium, webkit } = expoRequire('playwright');

// Render the actual request screen/controls/fonts. Surrounding providers and transport are fixtures.
// All external requests are blocked; this does not sign in or alter a real account.
async function main() {
  const output = path.join(root, '.tmp/message-request-recovery-ui'); fs.mkdirSync(output, { recursive: true });
  const mocks = {
    '@/contexts/ThemeContext': `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__state.theme]});`,
    '@/contexts/LanguageContext': `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});`,
    '@/contexts/AppAccessContext': `export const useAppAccess=()=>({dataSourceMode:'live',authUserId:'owner'});`,
    '@/contexts/AppDataContext': `export const useAppData=()=>({currentUser:{id:'owner'},profiles:[],isCurrentUserLoading:false,isCurrentUserError:false});`,
    'expo-router': `export const Stack={Screen:()=>null};`,
    '@tanstack/react-query': `export const useQuery=({queryKey})=>({data:queryKey[0]==='requests'?window.__state.rows:queryKey[0]==='preferences'?{hiddenProfileIds:[],blockedProfileIds:[]}:[],isLoading:false,isError:queryKey[0]==='requests'&&window.__state.error,isFetching:false,refetch:async()=>{window.__calls.push('retry')}});
      export const useQueryClient=()=>({setQueryData:()=>window.__calls.push('cache'),invalidateQueries:async()=>window.__calls.push('invalidate')});`,
    '@/lib/api/social': `export const fetchLiveMessageRequests=async()=>[];export const updateLiveMessageRequest=async(id,action)=>{window.__calls.push(action);return {id,userId:'peer',name:'ئاڤین'}};`,
    '@/lib/api/queryKeys': `export const queryKeys={messages:{requests:id=>['requests',id],localRequests:id=>['localRequests',id],conversations:id=>['conversations',id],thread:(...id)=>['thread',...id]},settings:{preferences:(...id)=>['preferences',...id]}};`,
    '@/lib/routing/chat': `export const openChat=()=>window.__calls.push('navigate');`,
    '@/lib/messages/localRequests': `export class LocalMessageRequestError extends Error{};export const fetchLocalMessageRequests=async()=>[];export const resolveLocalMessageRequest=async()=>[];`,
    '@/lib/api/settings': `export const fetchLiveUserPreferences=async()=>({});`,
    '@/lib/settings/localPreferences': `export const fetchLocalUserPreferences=async()=>({});`,
    '@/lib/messages/useMessageAction': `export const useMessageAction=()=>({busy:window.__state.busy,begin:()=>window.__state.busy?null:{isCurrent:()=>true,finish:()=>{}}});`,
    '@/components/AppBottomNav': `export default ()=>null;`,
    '@/components/HeaderBackButton': `export default ()=>null;`,
    '@/components/LiveCurrentUserState': `export default ()=>null;`,
    'expo-image': `export const Image=()=>null;`,
  };
  const bundle = await esbuild.build({
    stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import Screen from '@/app/message-requests';
      import {themes} from '@/constants/colors';const root=createRoot(document.getElementById('root'));
      window.__render=state=>{window.__state=state;window.__calls=[];document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';
      document.documentElement.lang=state.language;document.body.style.background=themes[state.theme].background;
      root.render(<Screen key={JSON.stringify(state)}/>)};`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    loader: { '.ttf': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    plugins: [{ name: 'fixture-providers', setup(build) {
      build.onResolve({ filter: /.*/ }, args => mocks[args.path] === undefined ? undefined : { path: args.path, namespace: 'fixture' });
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path], loader: 'tsx', resolveDir: app }));
    } }],
  });
  const font = name => fs.readFileSync(path.join(app, 'assets/fonts', name)).toString('base64');
  const results = [], errors = [], requests = [];
  for (const engine of ['chromium', 'webkit']) {
    const browser = await ({ chromium, webkit }[engine]).launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 700 }, reducedMotion: 'reduce' });
      await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
        @font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font('Rudaw-Regular.ttf')})}
        @font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${font('NotoSansArabic-Bold.ttf')})}
        body{margin:0;padding-top:24px}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const row = { id: 'request', userId: 'peer', recipientId: 'owner', name: 'ئاڤین', avatar: '',
        message: 'Wants to start a conversation with you.', status: 'accepted', createdAt: new Date().toISOString() };
      for (const width of [320, 360, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
        const state = { language, theme, error: false, busy: false, rows: [row] };
        await page.setViewportSize({ width, height: 700 }); await page.evaluate(s => window.__render(s), state);
        const card = page.getByTestId('message-request-card-request'), accept = page.getByTestId('message-request-accept-request'), decline = page.getByTestId('message-request-decline-request');
        await accept.waitFor(); await page.evaluate(() => document.fonts.ready);
        assert.equal(await decline.getAttribute('aria-disabled'), 'true');
        assert.notEqual(await accept.getAttribute('aria-disabled'), 'true');
        const boxes = await Promise.all([accept.boundingBox(), decline.boundingBox()]);
        for (const box of boxes) assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width, `${engine} ${language} ${width}: ${JSON.stringify(box)}`);
        assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x || boxes[1].x + boxes[1].width <= boxes[0].x);
        const metrics = await card.evaluate(node => ({ overflow: document.documentElement.scrollWidth > innerWidth,
          clipped: [...node.querySelectorAll('*')].filter(x => (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1) && x.clientWidth > 0).map(x => x.textContent), text: node.textContent }));
        assert.equal(metrics.overflow, false); assert.deepEqual(metrics.clipped, [], JSON.stringify({engine,width,language,metrics}));
        if (language === 'ckb') assert.doesNotMatch(metrics.text, /[A-Za-z]/);
        else assert.match(metrics.text, /Request accepted\. Finish opening your conversation\./);
        const declineBox = boxes[1]; await page.mouse.click(declineBox.x + declineBox.width / 2, declineBox.y + declineBox.height / 2);
        assert.deepEqual(await page.evaluate(() => window.__calls), []);
        await accept.click(); assert.deepEqual(await page.evaluate(() => window.__calls), ['accept','cache','invalidate','invalidate','navigate']);
        await page.waitForFunction(() => document.querySelector('[data-testid="message-request-accept-request"]').textContent.includes('Finish accepting') || document.documentElement.lang === 'ckb');
        await page.screenshot({ path: path.join(output, `${engine}-${language}-${theme}-${width}.png`) });
        await page.evaluate(s => window.__render({ ...s, error: true }), state);
        await page.getByTestId('message-requests-read-error').waitFor(); assert.equal(await card.count(), 0);
        await page.getByTestId('message-requests-retry').click(); assert.deepEqual(await page.evaluate(() => window.__calls), ['retry']);
        await page.evaluate(s => window.__render({ ...s, busy: true }), state); await accept.waitFor();
        assert.equal(await accept.getAttribute('aria-disabled'), 'true');
        results.push({ engine, width, language, theme, recovery: 'PASS', readError: 'PASS', busy: 'PASS' });
      }
      await context.close();
    } finally { await browser.close(); }
  }
  assert.deepEqual(errors, []); assert.deepEqual(requests, []);
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status: 'PASS', total: results.length, results, errors, requests }, null, 2));
  console.log(JSON.stringify({ status: 'PASS', total: results.length, output }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
