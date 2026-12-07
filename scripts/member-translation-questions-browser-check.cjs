const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const esbuild=require('esbuild'),{chromium,webkit,expect}=require('../rork-2026-main/expo/node_modules/@playwright/test');
const {ts}=require('./lib/isolated-source-test.cjs');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo'),ports=path.join(__dirname,'fixtures/member-translation-questions-ports.tsx');
const output=path.join(root,'tmp/b01-questions-2026-10-18'),hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const routes={
  'b01-questions':['app/questions.tsx',['QuestionCard','formatQuestionTime','formatReplyCount','styles']],
  'b01-question-detail':['app/question-detail.tsx',['AnswerCard','formatAnswerTime','styles']],
  'b01-question-search':['app/search.tsx',['SearchResultRow','normalizeTestIdValue','postPreview','RESULT_TYPE_LABELS','styles']],
  'b01-question-saved':['app/(tabs)/profile/index.tsx',['ProfileSavedRow','GRID_GAP','styles']],
};
const common=`import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {HelpCircle,MessageCircle,CheckCircle2,Trash2,Flag,User,Hash,MapPin,Sparkles,Calendar,ChevronRight,Bookmark,UserPlus} from 'lucide-react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,useLanguage} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {QuestionTextTranslation,QuestionContentTranslation,AnswerContentTranslation} from '@/components/translation/QuestionTextTranslation';
import {EventTranslationField,SyntheticEventTranslation} from '@/components/translation/SyntheticEventTranslation';
const router={push:value=>window.questionsFixture.opens.push(value)};
const LocalEventCoverPreview=()=>null;\n`;
const virtual=Object.fromEntries(Object.entries(routes).map(([name,[file,names]])=>{
  const ast=ts.createSourceFile(file,fs.readFileSync(path.join(app,file),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  return[name,common+ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)
    ||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>names.includes(d.name.getText(ast))))
    .map(n=>'export '+n.getText(ast)).join('\n')];
}));
const files=['scripts/fixtures/member-translation-questions.tsx','scripts/fixtures/member-translation-questions-ports.tsx',
  'scripts/fixtures/member-translation-service-secondary-ports.tsx','scripts/fixtures/member-translation-chat-context-ports.tsx',
  'scripts/fixtures/member-translation-chat-extras-ports.tsx','scripts/fixtures/member-translation-fields-ports.tsx','scripts/fixtures/member-translation-runtime-ports.tsx',
  ...Object.values(routes).map(([p])=>'rork-2026-main/expo/'+p),
  ...['lib/translation/questionTranslationSource.ts','components/translation/QuestionTextTranslation.tsx','lib/translation/useQuestionTranslationAccess.ts',
    'lib/settings/useSettingsAccount.ts','components/LocalizedText.tsx','components/translation/MemberTranslationField.tsx','components/translation/MemberTranslationControls.tsx',
    'contexts/MemberTranslationContext.tsx','lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts','lib/translation/memberTranslationRuntime.ts',
    'lib/translation/memberTranslationSession.ts','lib/translation/memberTranslationTransport.ts'].map(p=>'rork-2026-main/expo/'+p)];
async function bundle(enabled){return(await esbuild.build({entryPoints:[path.join(root,files[0])],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',target:'es2022',
  loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
  alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),'@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),
    '@':app,'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,'@/lib/api/publicationAccount':ports,
    '@/contexts/AppAccessContext':ports,'@/lib/supabase/client':ports,'@/lib/api/client':ports,'@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports},
  define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':'"synthetic-public-key-not-a-credential"',
    'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false'},plugins:[{name:'actual-questions',setup(build){
      build.onResolve({filter:/^b01-question/},args=>({path:args.path,namespace:'qa'}));
      build.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:virtual[args.path],loader:'tsx',resolveDir:app}));
      build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{let text=fs.readFileSync(args.path,'utf8');assert.match(text,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
        if(enabled)text=text.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
        return{contents:text.replace('from "react-native";',`from ${JSON.stringify(ports)};`),loader:'tsx',resolveDir:path.dirname(args.path)};});
    }}]})).outputFiles[0].text;}
async function main(){
  const off=await bundle(false),on=await bundle(true),results=[],errors=[],external=[];fs.mkdirSync(output,{recursive:true});
  const fonts={'/Rudaw-Regular.ttf':'Rudaw-Regular.ttf','/NotoSansArabic-Bold.ttf':'NotoSansArabic-Bold.ttf'};
  const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://local');res.setHeader('Cache-Control','no-store');
    if(url.pathname.endsWith('.js')){res.setHeader('Content-Type','text/javascript');res.end(url.pathname==='/off.js'?off:on);return;}
    if(fonts[url.pathname]){res.setHeader('Content-Type','font/ttf');fs.createReadStream(path.join(app,'assets/fonts',fonts[url.pathname])).pipe(res);return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
      *{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="root"></div><script src="${url.pathname==='/off'?'/off.js':'/on.js'}"></script></body></html>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    for(const [engine,width,locale,theme]of [['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
      const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
      try{
        const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage();
        page.on('pageerror',e=>errors.push({name,message:e.message}));
        await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
        const suffix=`?locale=${locale}&theme=${theme}`,record=check=>results.push({name,check,status:'PASS'});
        const button=async(label,scope=page)=>scope.getByRole('button',{name:await page.evaluate(s=>window.questionsFixture.uiText(s),label),exact:true});
        const shot=async stage=>{await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow');
          await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});};
        const settle=async()=>page.waitForFunction(()=>window.questionsFixture.queryClient.isFetching()===0);
        const reset=async()=>{
          await page.evaluate(()=>{const f=window.questionsFixture;f.set({visible:false});f.mode('approved');f.sourceDenied=false;f.sourceHidden=false;
            f.holdSource=false;f.sourcePending.splice(0).forEach(done=>done());f.focus(true);f.appState('active');});
          await expect(page.getByTestId('ordinary-question')).toHaveCount(0);
          await page.evaluate(()=>window.questionsFixture.set({visible:true,accessible:true,eligible:true,memberId:'00000000-0000-4000-8000-000000000001',
            questionId:'00000000-0000-4000-8000-000000000060',ownerId:'00000000-0000-4000-8000-000000000002',answerOwnerId:'00000000-0000-4000-8000-000000000003',
            title:'Original community question?',status:'published',blockedOwner:''}));
          await page.waitForFunction(()=>window.questionsFixture.runtime.getViewKey()!=='unavailable');await page.evaluate(()=>window.questionsFixture.runtime.session.refresh());
          await expect(await button('Translate text')).toHaveCount(15);
        };
        await page.goto(origin+'/off'+suffix);await page.getByTestId('ordinary-question').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);assert.equal(await page.evaluate(()=>window.questionsFixture.sourceReads.length),0);
        assert.equal(await page.evaluate(()=>window.questionsFixture.stats.reads),0);await shot('disabled');record('Shipping off preserves original Q&A and has no policy/source/provider reads');
        await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.questionsFixture.runtime?.session.getScope());
        await page.evaluate(()=>window.questionsFixture.runtime.session.refresh());assert.equal(await page.evaluate(()=>window.questionsFixture.sourceReads.length),0);
        record('No source reads before consent');
        await page.evaluate(async locale=>{const s=window.questionsFixture.runtime.session;
          s.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic fixture copy, not an approved privacy notice.']},locale);
          if(!await s.grant())throw Error('Fixture grant failed');},locale);
        await expect(await button('Translate text')).toHaveCount(15);record('Fifteen list/detail/answer/search/saved controls require current sources and consent');
        for(let i=0;i<15;i++){await(await button('Translate text')).first().click();await expect(await button('Show original')).toHaveCount(i+1);}
        const calls=await page.evaluate(()=>window.questionsFixture.calls);for(const c of calls)assert.deepEqual(Object.keys(c).sort(),['field','id','kind','target']);
        for(const kind of ['question','answer','synthetic-question','synthetic-answer','ai-question-member-answer'])assert.ok(calls.some(c=>c.kind===kind));
        assert.equal(await page.evaluate(()=>window.questionsFixture.opens.length),0);record('Only references are sent; translating never navigates or submits an answer');
        const aiLabel=await page.evaluate(()=>window.questionsFixture.uiText('AI test'));
        await expect(page.getByTestId('generated-answer')).toContainText(aiLabel);await expect(page.getByTestId('member-answer')).not.toContainText(aiLabel);
        await expect(page.getByTestId('ordinary-question')).toContainText('Original Author');await expect(page.getByTestId('anonymous-question')).not.toContainText('Original Author');
        record('Generated-only AI label and original or anonymous author identity are preserved');
        assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        for(const control of await(await button('Show original')).all()){const box=await control.boundingBox();assert.ok(box.height>=44&&box.width>=44);}
        await shot('translated');record('Mobile EN/Sorani light/dark layouts fit with independent 44/48px controls');
        await page.getByTestId('question-card-00000000-0000-4000-8000-000000000060').click();
        await page.getByTestId('profile-saved-item-question-00000000-0000-4000-8000-000000000060').click();
        assert.equal(await page.evaluate(()=>window.questionsFixture.opens.length),2);record('Question and saved navigation still use original IDs after translation');
        await(await button('Show original',page.getByTestId('generated-answer'))).click();
        await expect(page.getByTestId('generated-answer')).toContainText('AI test \u00b7 Original generated answer.');
        await(await button('Show original',page.getByTestId('saved-question'))).last().click();
        await expect(page.getByTestId('saved-question')).toContainText(await page.evaluate(()=>window.questionsFixture.questions[0].body.slice(0,80)));
        record('Restore original returns exact generated labels and saved preview, not the full source');await reset();
        for(const status of ['pending','hidden']){
          await page.evaluate(status=>window.questionsFixture.set({status}),status);
          for(const zone of ['ordinary-question','anonymous-question','generated-question','ordinary-answer','member-answer','generated-answer'])await expect(page.getByTestId(zone).getByTestId('member-translation-text')).toHaveCount(0);
        }record('Pending and hidden parent/answer content cannot translate');await reset();
        for(const mode of ['review','wrong-original']){
          await page.evaluate(mode=>window.questionsFixture.mode(mode),mode);await(await button('Translate text',page.getByTestId('member-answer'))).click();
          await expect(await button('Cancel translation',page.getByTestId('member-answer'))).toHaveCount(0);
          await expect(await button('Show original',page.getByTestId('member-answer'))).toHaveCount(0);
          await expect(page.getByTestId('member-answer')).toContainText('Original real answer on AI question.');await expect(page.getByText('SHOULD NEVER DISPLAY')).toHaveCount(0);
          record(mode+' output cannot replace real member text');await reset();
        }
        for(const change of ['text','access','background','focus','account','question','owner','answer-author','block','unmount']){
          const zone=page.getByTestId(change==='answer-author'?'ordinary-answer':'ordinary-question');
          await page.evaluate(()=>window.questionsFixture.mode('hold'));await(await button('Translate text',zone)).first().click();
          await expect(await button('Cancel translation',zone)).toHaveCount(1);const before=await page.evaluate(()=>window.questionsFixture.aborts);
          await page.evaluate(change=>{const f=window.questionsFixture;
            if(change==='text')f.set({title:'Changed question title'});if(change==='access')f.set({accessible:false});
            if(change==='background')f.appState('background');if(change==='focus')f.focus(false);
            if(change==='account')f.set({memberId:'00000000-0000-4000-8000-000000000099'});
            if(change==='question')f.set({questionId:'00000000-0000-4000-8000-000000000099'});
            if(change==='owner')f.set({ownerId:'00000000-0000-4000-8000-000000000099'});
            if(change==='answer-author')f.set({answerOwnerId:'00000000-0000-4000-8000-000000000099'});
            if(change==='block')f.set({blockedOwner:'00000000-0000-4000-8000-000000000002'});
            if(change==='unmount')f.set({visible:false});},change);
          await page.waitForFunction(before=>window.questionsFixture.aborts>before,before);await page.evaluate(()=>window.questionsFixture.release());
          await expect(await button('Show original')).toHaveCount(0);record(change+' cancels in-flight translation');await reset();
        }
        for(const fault of ['sourceDenied','sourceHidden']){
          await page.evaluate(fault=>{const f=window.questionsFixture;f[fault]=true;f.set({visible:false});},fault);
          await expect(page.getByTestId('ordinary-question')).toHaveCount(0);const before=await page.evaluate(()=>window.questionsFixture.sourceReads.length);
          await page.evaluate(()=>window.questionsFixture.set({visible:true}));await page.waitForFunction(before=>window.questionsFixture.sourceReads.length>before,before);await settle();
          await expect(await button('Translate text',page.getByTestId('generated-answer'))).toHaveCount(0);
          if(fault==='sourceDenied')await expect(await button('Translate text')).toHaveCount(0);
          record(fault+' refuses canonical source controls');await reset();
        }
        await page.evaluate(()=>window.questionsFixture.set({title:'Stale title'}));await settle();
        await expect(await button('Translate text',page.getByTestId('search-question'))).toHaveCount(0);
        await expect(await button('Translate text',page.getByTestId('ordinary-question'))).toHaveCount(1);
        record('Stale title previews cannot authorize a newer canonical title');await reset();
        await page.evaluate(()=>{const f=window.questionsFixture;f.set({visible:false});f.holdSource=true;});await expect(page.getByTestId('ordinary-question')).toHaveCount(0);
        await page.evaluate(()=>window.questionsFixture.set({visible:true}));await page.waitForFunction(()=>window.questionsFixture.sourcePending.length>0);
        const sourceAborts=await page.evaluate(()=>window.questionsFixture.sourceAborts);await page.evaluate(()=>window.questionsFixture.set({visible:false}));
        await page.waitForFunction(before=>window.questionsFixture.sourceAborts>before,sourceAborts);
        await page.evaluate(()=>{const f=window.questionsFixture;f.holdSource=false;f.sourcePending.splice(0).forEach(done=>done());});
        await expect(await button('Translate text')).toHaveCount(0);record('Late source replies cannot attach after unmount');await reset();
        await page.evaluate(()=>window.questionsFixture.runtime.session.revoke());await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        await shot('revoked');record('Revocation removes every Q&A control and restores originals');await page.evaluate(()=>window.questionsFixture.unmount());
      }catch(error){console.error(JSON.stringify({name,errors,external}));throw error;}finally{await browser.close();}
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_QUESTIONS_COMPONENTS_PASS',passedChecks:results.length,variants:5,results,errors,externalRequests:external,
      activation:false,deployment:false,realMemberData:false,sources:files.map(p=>({path:p,sha256:hash(path.join(root,p))})),testSha256:hash(__filename),
      screenshots:fs.readdirSync(output).filter(f=>f.endsWith('.png')).map(f=>({path:path.relative(root,path.join(output,f)).replaceAll('\\','/'),sha256:hash(path.join(output,f))})),
      limits:['Actual list/answer/search/saved components and detail field markup/styles with synthetic identity, consent and source ports. Not full logged-in routes, hosted or native acceptance.',
        'Shipping flag remains off. Synthetic translations do not establish provider or language-quality approval.']};
    fs.writeFileSync(path.join(root,'docs/verification/b01-cloudflare-pilot-2026-10-16/local-questions-components-2026-10-18.json'),JSON.stringify(receipt,null,2)+'\n');
    console.log(JSON.stringify({status:receipt.status,passedChecks:results.length,screenshots:receipt.screenshots.length,errors,externalRequests:external}));
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
