const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild'), { chromium, expect } = expoRequire('@playwright/test');
const file = 'rork-2026-main/expo/app/story-viewer.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let reply;
function visit(node) {
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'View'
    && node.openingElement.attributes.properties.some(p => p.getText(source) === 'style={styles.replyRow}')) reply = node.getText(source);
  ts.forEachChild(node, visit);
} visit(source); assert(reply);
const keyboardFrame = [];
function findKeyboardFrame(node) {
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'KeyboardAvoidingView') keyboardFrame.push(node);
  ts.forEachChild(node, findKeyboardFrame);
} findKeyboardFrame(source);
assert.equal(keyboardFrame.length, 1);
assert(keyboardFrame[0].getText(source).includes(reply));
assert(keyboardFrame[0].getText(source).includes('style={styles.composerSpace} pointerEvents="box-none"'));
assert(keyboardFrame[0].openingElement.getText(source).includes('behavior={Platform.OS === "web" ? undefined : "padding"}'));
assert(keyboardFrame[0].openingElement.getText(source).includes('style={styles.composerFrame} pointerEvents="box-none"'));
const styles = variableInitializer(file, 'styles').node.getText(source);
const placeholder = variableInitializer(file, 'replyPlaceholder').node.getText(source);
async function main() {
  const output = path.join(root, '.tmp/story-reply-layout'); fs.mkdirSync(output, { recursive: true });
  const result = await esbuild.build({
    stdin: { resolveDir: app, loader: 'tsx', contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';
      import {View,StyleSheet,Animated,Platform} from 'react-native';
      import {LocalizedText as Text,LocalizedTextInput as TextInput,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
      import {Heart,Send} from 'lucide-react-native';import {WEB_TEXT_INPUT_RESET} from '@/lib/ui/webInput';
      const baseStyles=${styles};
      function Panel({state}){
        const styles=Object.fromEntries(Object.entries(baseStyles).map(([key,value])=>[key,{...value,
          ...(value.fontSize?{fontSize:value.fontSize*state.fontScale}:{}),...(value.lineHeight?{lineHeight:value.lineHeight*state.fontScale}:{})}]));
        const hasReplyRecipient=state.recipient,currentStory={userName:'A long original member name'},isSyntheticStory=state.synthetic;
        const replyPlaceholder=${placeholder},replyDraft={ready:state.ready},replyInputRef=React.useRef(null);
        const [replyText,setReplyText]=React.useState(state.text||'');const isSendingReply=state.sending,isReplyReady=state.ready;
        const colors={isDark:true,primary:'#71dfad'},heartScale=React.useRef(new Animated.Value(1)).current;
        const isLiking=false,storyLikeReadBlocked=false,storyLikeQuery={isFetching:false},liked=false;
        const setIsReplyInputFocused=value=>window.__calls.focus=value,handleLike=()=>window.__calls.likes++,handleReply=()=>window.__calls.sends++;
        return <View testID="reply-fixture" style={{padding:12,backgroundColor:'#16271e'}}>${reply}</View>;
      }
      const root=createRoot(document.getElementById('root'));window.__render=state=>{window.__state=state;window.__calls={likes:0,sends:0,focus:false};
        document.documentElement.dir=state.language==='ckb'?'rtl':'ltr';root.render(<Panel key={JSON.stringify(state)} state={state}/>);};` },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    loader: { '.ttf': 'dataurl' },
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'language-fixture', setup(build) {
      build.onResolve({ filter: /^@\/contexts\/LanguageContext$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ loader: 'ts', resolveDir: app,
        contents: `import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__state.language,isRTL:window.__state.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__state.language)});` }));
    } }],
  });
  const font = fs.readFileSync(path.join(app, 'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
  const browser = await chromium.launch({ headless: true }), results = [], errors = [], requests = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 500 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}body{margin:0;background:#16271e}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: result.outputFiles[0].text });
    for (const width of [320, 390, 412]) for (const language of ['en', 'ckb']) for (const fontScale of [1, 1.3, 2]) for (const mode of ['own', 'member', 'synthetic']) {
      const state = { language, fontScale, recipient: mode !== 'own', synthetic: mode === 'synthetic', ready: true, sending: false };
      await page.setViewportSize({ width, height: 500 }); await page.evaluate(state => window.__render(state), state);
      await page.getByTestId('reply-fixture').waitFor(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(30);
      const input = page.getByTestId('story-reply-input'), unavailable = page.getByTestId('story-reply-unavailable'), send = page.getByTestId('story-send-reply');
      if (mode === 'own') {
        await expect(input).toHaveCount(0); await expect(unavailable).toBeVisible();
        const metrics = await unavailable.evaluate(node => ({ text:node.textContent,clipped:node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1 }));
        assert.equal(metrics.clipped, false); assert(metrics.text.length > 10); await expect(send).toBeDisabled();
      } else {
        await expect(unavailable).toHaveCount(0); await expect(input).toBeEnabled();
        const metrics = await input.evaluate(node => {const s=getComputedStyle(node),c=document.createElement('canvas').getContext('2d');c.font=s.font;
          return {placeholder:node.placeholder,required:c.measureText(node.placeholder).width,available:node.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)};});
        assert(metrics.required <= metrics.available + 1, JSON.stringify({width,language,fontScale,metrics}));
        assert.equal(metrics.placeholder, language === 'en' ? 'Reply' : 'وەڵامدانەوە');
        await expect(send).toBeDisabled(); await input.fill('QA reply 123'); await expect(input).toHaveValue('QA reply 123'); await expect(send).toBeEnabled();
        await send.click(); assert.equal(await page.evaluate(() => window.__calls.sends), 1);
        await input.fill(''); await expect(send).toBeDisabled();
      }
      const likeBox = await page.getByTestId('story-like-button').boundingBox(), sendBox = await send.boundingBox();
      for (const box of [likeBox, sendBox]) assert(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1);
      assert(likeBox.x + likeBox.width <= sendBox.x + 1 || sendBox.x + sendBox.width <= likeBox.x + 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      if (width === 320 && fontScale === 1.3) await page.screenshot({ path: path.join(output, `${language}-${mode}-320-130.png`) });
      results.push({ width, language, fontScale, mode, status: 'PASS' });
    }
    for (const state of [{ ready: false, sending: false }, { ready: true, sending: true }]) {
      await page.evaluate(state => window.__render({language:'ckb',fontScale:1.3,recipient:true,synthetic:true,text:'Pending text',...state}), state);
      await expect(page.getByTestId('story-send-reply')).toBeDisabled();
      if (!state.ready) await expect(page.getByTestId('story-reply-input')).toBeDisabled();
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const receipt = { status: 'PASS', results, checks: results.length, errors, externalRequests: requests, nativeKeyboardAvoidanceWiredToActualComposer: true,
      scope: 'Actual story reply JSX/styles/localized controls. Font scaling is simulated for the isolated browser fixture; native screenshots are separate evidence. Sending/storage callbacks are fixtures, not backend acceptance.' };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(receipt, null, 2) + '\n'); console.log(JSON.stringify(receipt));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
