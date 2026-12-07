const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx', source = fs.readFileSync(path.join(root, file), 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const id = node => ts.isJsxElement(node) && node.openingElement.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === 'testID')?.initializer?.text;
const context = nodes.find(n => id(n) === 'chat-context-panel'), composer = nodes.find(n => id(n) === 'chat-composer');
const frame = nodes.find(n => ts.isJsxElement(n) && n.openingElement.tagName.getText(ast) === 'KeyboardAvoidingFrame');
assert(context && composer && frame);
const inside = (child, parent) => child.pos > parent.pos && child.end < parent.end;
assert(inside(context, frame) && inside(composer, frame) && !inside(composer, context));
assert.match(context.getText(ast), /chat-ai-test-disclosure/);
assert.match(context.getText(ast), /chat-shared-event-open/);
assert.match(context.getText(ast), /Never share personal info early/);
assert.match(context.openingElement.getText(ast), /keyboardVisible \|\| windowHeight < 500/);
assert.match(source, /const \{ keyboardVisible \} = useMobileLayout\(\)/);
const banner = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'SharedContextBanner').getText(ast);
const styles = variableInitializer(file, 'styles').node.getText(ast);
const expoRequire = createRequire(path.join(app, 'package.json'));
async function main() {
  const output = path.resolve(root, process.argv[2] || '.tmp/chat-event-context-keyboard');
  assert(output.startsWith(root + path.sep)); fs.mkdirSync(output, { recursive: true });
  const bundle = await require('esbuild').build({ stdin: { resolveDir: app, loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {View,ScrollView,StyleSheet,Platform,TouchableOpacity as NativeTouchableOpacity} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity,LocalizedTextInput as TextInput} from '@/components/LocalizedText';
    import {Sparkles,MapPin,ChevronRight,Calendar,Send} from 'lucide-react-native';
    import {useTheme} from '@/contexts/ThemeContext'; import {useLanguage} from '@/contexts/LanguageContext';
    const styles=${styles};
    const LocalEventCoverPreview=props=><View style={props.style}/>;
    const SharedMemberTranslation=({children,original})=>children(original);
    ${banner}
    const root=createRoot(document.getElementById('root'));
    function Fixture(){const config=window.__config,{colors}=useTheme(),{t,isRTL}=useLanguage();
      const keyboardVisible=config.keyboard,windowHeight=config.height;
      return <View testID={'frame-'+config.id} style={[styles.chatArea,{height:config.keyboard?config.height-310:config.height-120,flexGrow:0,flexShrink:0,flexBasis:'auto',backgroundColor:colors.background}]}>
        <ScrollView testID="chat-context-panel" style={[styles.chatContext,(keyboardVisible||windowHeight<500)&&styles.chatContextCompact]} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <View style={[styles.safetyBanner,{backgroundColor:colors.secondary}]}><Text style={{color:colors.info}}>Never share personal info early. Report anything suspicious.</Text></View>
          <SharedContextBanner name={config.title} label="Shared event" meta="Tap to view event details" icon={Calendar} testID="chat-shared-event-open" onOpen={()=>window.__opened++}/>
          <View testID="chat-ai-test-disclosure" style={styles.syntheticChatBanner}><Text style={[styles.syntheticChatBannerText,{color:colors.textSecondary}]}>AI test chat. Your messages and attachments are saved for testing; no real person receives or replies to them.</Text></View>
        </ScrollView>
        <View testID="history" style={styles.historyViewport}/>
        <View testID="chat-composer" style={styles.composerContainer}><View style={[styles.composerRow,{direction:isRTL?'rtl':'ltr'}]}>
          <View style={styles.inputWrapper}><TextInput testID="chat-message-input" accessibilityLabel="Message text" style={[styles.textInput,{color:colors.foreground}]} multiline defaultValue={t('Want to go to '+config.title+' together?')}/></View>
          <TouchableOpacity testID="chat-send-message" accessibilityLabel="Send message" style={[styles.sendButton,{backgroundColor:colors.primary}]}><Send size={17} color={colors.primaryButtonText}/></TouchableOpacity>
        </View></View>
      </View>;
    }
    window.__render=config=>{window.__config=config;window.__opened=0;root.render(<Fixture key={config.id}/>);};
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx','.web.ts','.web.js','.tsx','.ts','.js','.json'],
    loader: { '.ttf': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    plugins: [{ name: 'fixture-contexts', setup(build) {
      build.onResolve({filter:/^@\/contexts\/(ThemeContext|LanguageContext)$/},args=>({path:args.path,namespace:'fixture'}));
      build.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'ts',resolveDir:app,contents:args.path.endsWith('ThemeContext')
        ? `import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__config.theme]});`
        : `import {translate} from '@/lib/i18n';export const useLanguage=()=>({language:window.__config.language,isRTL:window.__config.language==='ckb',fontsReady:true,t:(s,p)=>translate(s,p,window.__config.language)});`}));
    } }],
  });
  const browser=await expoRequire('playwright').chromium.launch({headless:true}), results=[], errors=[], requests=[];
  try {
    const context=await browser.newContext({viewport:{width:390,height:844}});await context.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    const font=fs.readFileSync(path.join(app,'assets/fonts/Rudaw-Regular.ttf')).toString('base64');
    await page.setContent('<style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,'+font+')}body{margin:0}*{box-sizing:border-box}</style><div id="root"></div>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    for(const width of [320,390])for(const language of ['en','ckb'])for(const keyboard of [false,true])for(const theme of ['kurdlove','midnight'])for(const title of ['Flexible - Kurdish Culture Evening · AI test','AI test · Kurdish Culture Evening · AI test']){
      const config={id:results.length,width,height:744,language,keyboard,theme,title};
      await page.setViewportSize({width,height:744});await page.evaluate(c=>window.__render(c),config);
      await page.getByTestId('frame-'+config.id).waitFor();await page.getByTestId('chat-message-input').waitFor();await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>{for(const e of document.querySelectorAll('[dir="auto"],textarea')){const s=getComputedStyle(e);e.style.fontSize=parseFloat(s.fontSize)*1.3+'px';if(s.lineHeight!=='normal')e.style.lineHeight=parseFloat(s.lineHeight)*1.3+'px';}});
      const card=page.getByTestId('chat-shared-event-open'), label=await card.getAttribute('aria-label');
      assert(label.startsWith(config.title+'. '),label);if(language==='ckb')assert(!label.includes('Open ')&&label.includes('بکەرەوە'));else assert(label.endsWith('Open Shared event'));
      const input=await page.getByTestId('chat-message-input').boundingBox(), send=await page.getByTestId('chat-send-message').boundingBox(), frame=await page.getByTestId('frame-'+config.id).boundingBox();
      assert(input.height>=48&&send.height>=48&&send.width>=48);assert(input.y+input.height<=frame.y+frame.height+1&&send.y+send.height<=frame.y+frame.height+1);
      const panel=await page.getByTestId('chat-context-panel').boundingBox();assert(panel.height<=frame.height*(keyboard?.35:.60)+1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await card.click();assert.equal(await page.evaluate(()=>window.__opened),1);
      if(keyboard&&language==='ckb')await page.screenshot({path:path.join(output,`${config.id}-${width}-${theme}-ckb-keyboard.png`)});
      results.push({width,language,keyboard,theme,title,fontScale:1.3,status:'PASS'});
    }
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    const result={status:'PASS',checks:results.length,passed:results.length,results,structuralChecks:7,errors,requests,
      limits:'Actual shared-context component/styles in a bounded RN Web fixture; keyboard height simulated. Actual Android IME is verified separately. No iOS/TalkBack acceptance.'};
    fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
