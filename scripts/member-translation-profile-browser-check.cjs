const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const esbuild=require('esbuild');
const {chromium,webkit,expect}=require('../rork-2026-main/expo/node_modules/@playwright/test');
const {loadSource,ts}=require('./lib/isolated-source-test.cjs');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo');
const eventRegression=process.argv.includes('--synthetic-events-regression');
const questionsRegression=process.argv.includes('--questions-regression');
const receiptName=questionsRegression?'questions-profile-regression':eventRegression?'synthetic-events-profile-regression':'profile';
const ports=path.join(__dirname,'fixtures/member-translation-lists-ports.tsx'),output=path.join(root,`tmp/b01-${questionsRegression||eventRegression?receiptName:'profile-previews'}-2026-10-18`);
const manual=loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations;
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function declarations(file,names){const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  return source.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name?.text)||ts.isVariableStatement(node)&&node.declarationList.declarations.some(d=>d.name.getText(source)==='styles')).map(node=>'export '+node.getText(source)).join('\n');}
const common=`import React,{useEffect,useState} from 'react';import {View,StyleSheet,Platform,Modal,ScrollView} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity,LocalizedActivityIndicator as ActivityIndicator} from '@/components/LocalizedText';
import {useTheme,useLanguage,router,Image} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {SyntheticEventTranslation} from '@/components/translation/SyntheticEventTranslation';
import {useMemberTranslation} from '@/contexts/MemberTranslationContext';
import {memberFieldInput} from '@/lib/translation/memberTranslationField';
import {isSupabaseAuthEnabled} from '@/lib/supabase/client';import {getApiBaseUrl} from '@/lib/api/client';
import {Bookmark,Calendar,ChevronRight,FileText,Heart,Languages,MapPin,Trash2,UserPlus,Users,X} from 'lucide-react-native';`;
const profileSource=common+'const GRID_GAP=2;\n'+declarations(path.join(app,'app/(tabs)/profile/index.tsx'),['ProfileGridPost','ProfileSavedRow','ProfileLikedRow']);
const eventSource=common+`import Avatar from ${JSON.stringify(ports)};\n`+declarations(path.join(app,'app/my-events.tsx'),['MyEventCard']);
const sources=['scripts/fixtures/member-translation-profile.tsx','scripts/fixtures/member-translation-lists-ports.tsx','scripts/fixtures/member-translation-previews-ports.tsx',
  'scripts/fixtures/member-translation-synthetic-events-ports.tsx','rork-2026-main/expo/components/translation/SyntheticEventTranslation.tsx','rork-2026-main/expo/lib/translation/syntheticEventTranslationSource.ts',
  'scripts/fixtures/member-translation-fields-ports.tsx','scripts/fixtures/member-translation-runtime-ports.tsx','rork-2026-main/expo/app/(tabs)/profile/index.tsx','rork-2026-main/expo/app/my-events.tsx',
  'rork-2026-main/expo/components/translation/MemberTranslationField.tsx','rork-2026-main/expo/components/translation/MemberTranslationControls.tsx',
  'rork-2026-main/expo/contexts/MemberTranslationContext.tsx','rork-2026-main/expo/lib/translation/memberTranslationField.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts','rork-2026-main/expo/lib/translation/memberTranslationSession.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationText.ts','rork-2026-main/expo/lib/translation/memberTranslationTransport.ts'];
async function bundle(enabled){return(await esbuild.build({entryPoints:[path.join(root,sources[0])],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',target:'es2022',
  loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
  alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),'@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),
    '@':app,'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,
    '@/contexts/AppAccessContext':ports,'@/lib/supabase/client':ports,'@/lib/api/client':ports,'@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports,
    '@/lib/api/publicationAccount':path.join(__dirname,'fixtures/member-translation-synthetic-events-ports.tsx')},
  define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key-not-a-credential'),
    'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false'},plugins:[{name:'actual-profile-components',setup(build){
    build.onResolve({filter:/^b01-(profile-previews|my-events)$/},args=>({path:args.path,namespace:'profile'}));
    build.onLoad({filter:/.*/,namespace:'profile'},args=>({contents:args.path==='b01-profile-previews'?profileSource:eventSource,loader:'tsx',resolveDir:app}));
    build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{let source=fs.readFileSync(args.path,'utf8');assert.match(source,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
      if(enabled)source=source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
      return{contents:source.replace('from "react-native";',`from ${JSON.stringify(ports)};`),loader:'tsx',resolveDir:path.dirname(args.path)};});
  }}]})).outputFiles[0].text;}
async function main(){
  const off=await bundle(false),on=await bundle(true),results=[],errors=[],external=[];fs.mkdirSync(output,{recursive:true});
  const assets={'/Rudaw-Regular.ttf':['font/ttf','assets/fonts/Rudaw-Regular.ttf'],'/NotoSansArabic-Bold.ttf':['font/ttf','assets/fonts/NotoSansArabic-Bold.ttf'],
    '/photo.png':['image/png','assets/images/welcome-user-love-mountain.png']};
  const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://local').pathname;res.setHeader('Cache-Control','no-store');
    if(pathname==='/off.js'||pathname==='/on.js'){res.setHeader('Content-Type','text/javascript');res.end(pathname==='/off.js'?off:on);return;}
    if(assets[pathname]){res.setHeader('Content-Type',assets[pathname][0]);fs.createReadStream(path.join(app,assets[pathname][1])).pipe(res);return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
      *{box-sizing:border-box}body{margin:0;background:${req.url.includes('theme=dark')?'#0f1813':'#f5f7f5'};font-family:Arial,sans-serif}</style></head>
      <body><div id="root"></div><script src="${pathname==='/off'?'/off.js':'/on.js'}"></script></body></html>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  try{for(const[engine,width,locale,theme]of[['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
    const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
    try{
      const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage();
      page.on('pageerror',error=>errors.push({name,message:error.message}));
      await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
      const suffix=`?locale=${locale}&theme=${theme}`,label=text=>locale==='ckb'?manual[text]||text:text;
      const button=(text,scope=page)=>scope.getByRole('button',{name:label(text),exact:true}),record=check=>results.push({name,check,status:'PASS'});
      const capture=async stage=>{await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+stage);
        await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});};
      const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,preview=()=>page.getByTestId('profile-post-preview-'+uid(10));
      const panel=page.getByTestId('profile-post-translation-preview-'+uid(10));
      const event=page.getByTestId('own-event'),savedPost=page.getByTestId('saved-post'),liked=page.getByTestId('liked-preview');
      await page.goto(origin+'/off'+suffix);await event.waitFor();await expect(page.getByTestId('member-translation-text')).toHaveCount(0);await expect(preview()).toHaveCount(0);
      assert.equal(await page.evaluate(()=>window.profileFixture.stats.reads),0);await expect(savedPost).toContainText('A shortened saved post');
      const offBox=await page.getByTestId('profile-post-'+uid(10)).boundingBox();await capture('disabled');record('Disabled shipping bundle preserves original previews and has no translation effects or grid overlay');
      await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.profileFixture.runtime?.session.getScope());
      await page.evaluate(()=>window.profileFixture.runtime.session.refresh());assert.deepEqual(await page.evaluate(()=>window.profileFixture.calls),[]);
      await page.evaluate(async locale=>{const session=window.profileFixture.runtime.session;session.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic test, not an approved privacy notice.']},locale);
        if(!await session.grant())throw Error('Synthetic grant failed');},locale);
      await expect(button('Translate text')).toHaveCount(7);assert.deepEqual(await page.evaluate(()=>window.profileFixture.calls),[]);
      const onBox=await page.getByTestId('profile-post-'+uid(10)).boundingBox();assert.equal(onBox.width,offBox.width);assert.equal(onBox.height,offBox.height);
      const previewBox=await preview().boundingBox();assert.ok(previewBox.width>=48&&previewBox.height>=48);record('Seven manual entry points retain square grid size; consent and opening the route send no translation request');
      for(const id of ['liked-preview','saved-post','saved-bio','saved-event','saved-service','own-event'])await button('Translate text',page.getByTestId(id)).click();
      await expect(button('Show original')).toHaveCount(6);
      await expect(page.getByTestId('saved-bio')).toContainText('Original Member');await expect(page.getByTestId('saved-service')).toContainText('EUR 25 · Stockholm');
      await expect(page.getByTestId('saved-business')).toContainText('Original Business');await expect(liked).toContainText('Original Author');
      await expect(event).toContainText('Stockholm');await expect(event).toContainText('18:00');await expect(event).toContainText('3/20');
      assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);assert.deepEqual(await page.evaluate(()=>window.profileFixture.navigation),[]);
      await capture('translated');record('Saved title/bio, liked caption and own-event title translate without altering name, price, location, attendance or navigation');
      for(const control of await button('Show original').all()){const box=await control.boundingBox();assert.ok(box.width>=47&&box.height>=47);}
      assert.ok(await page.getByTestId('profile-grid').locator('img').first().evaluate(img=>img.complete&&img.naturalWidth>0));
      assert.ok(await event.locator('img').first().evaluate(img=>img.complete&&img.naturalWidth>0));record('Narrow EN/Sorani controls retain 48px targets and actual image assets load');
      await preview().click();await expect(button('Translate text',panel)).toHaveCount(1);assert.equal(await page.evaluate(()=>window.profileFixture.calls.length),6);
      await button('Translate text',panel).click();await expect(button('Show original',panel)).toHaveCount(1);await capture('grid-preview');
      await expect(page.getByText(label('Automatic translation may contain mistakes.'),{exact:true}).last()).toBeVisible();
      const calls=await page.evaluate(()=>window.profileFixture.calls);assert.equal(calls.length,7);for(const call of calls)assert.deepEqual(Object.keys(call).sort(),['field','id','kind','target']);
      assert.deepEqual(calls.map(c=>[c.kind,c.field]),[['post','body'],['post','body'],['profile','bio'],['event','title'],['service','title'],['event','title'],['post','body']]);
      assert.equal(calls[4].id,uid(15));record('Grid opens a separate readable preview; all seven requests use exact source references, never truncated text or provider navigation ID');
      await button('Close').click();await expect(button('Show original')).toHaveCount(6);
      await page.getByTestId('profile-post-'+uid(10)).click();await liked.getByTestId('profile-liked-post-'+uid(11)).click();
      await page.getByTestId('saved-service').getByRole('button',{name:/^Open saved/}).click();await event.getByTestId('my-event-open-'+uid(17)).click();
      await event.getByTestId('my-event-remove-'+uid(17)).click();
      const routes=await page.evaluate(()=>window.profileFixture.navigation);assert.deepEqual(routes.map(r=>r.pathname),['/post-detail','/post-detail','/service-profile','/event-detail']);
      assert.equal(routes[0].params.postId,uid(10));assert.equal(routes[2].params.id,uid(16));assert.deepEqual(await page.evaluate(()=>window.profileFixture.removed),[uid(17)]);
      record('Grid, liked, saved service and event retain correct routes and independent removal action');
      while(await button('Show original').count())await button('Show original').first().click();
      await expect(savedPost).toContainText('A shortened saved post');record('Show original restores the display excerpt, not an expanded or modified saved row');
      await page.evaluate(()=>window.profileFixture.set({pending:true}));await expect(event.getByTestId('my-event-remove-'+uid(17))).toBeDisabled();await expect(button('Translate text',event)).toHaveCount(0);
      await page.evaluate(()=>window.profileFixture.set({pending:false}));await expect(button('Translate text',event)).toHaveCount(1);record('Pending removal disables only the owned event action and its translation');
      for(const change of ['tab-scope','source-text','close-preview','access','focus','background','removed']){
        await preview().click();await page.evaluate(()=>window.profileFixture.mode('hold'));await button('Translate text',panel).click();await expect(button('Cancel translation',panel)).toHaveCount(1);
        const before=await page.evaluate(()=>window.profileFixture.aborts);
        if(change==='close-preview')await button('Close').click();else await page.evaluate(change=>{const f=window.profileFixture;
          if(change==='tab-scope')f.set({scope:'second'});if(change==='source-text')f.set({original:'Changed original grid text.'});if(change==='access')f.set({accessible:false});
          if(change==='focus')f.focus(false);if(change==='background')f.appState('background');if(change==='removed')f.set({visible:false});},change);
        await page.waitForFunction(before=>window.profileFixture.aborts>before,before);await page.evaluate(()=>window.profileFixture.release());await expect(button('Show original')).toHaveCount(0);
        await page.evaluate(()=>window.profileFixture.set({visible:false}));await expect(panel).toHaveCount(0);
        await page.evaluate(()=>{const f=window.profileFixture;f.set({visible:true,accessible:true});f.focus(true);f.appState('active');f.mode('approved');});
        if(change==='background'){await page.waitForFunction(()=>window.profileFixture.runtime.getViewKey()!=='unavailable');await page.evaluate(()=>window.profileFixture.runtime.session.refresh());}
        await expect(preview()).toBeVisible();record(change+' aborts the old grid translation and rejects the late response');
      }
      await page.evaluate(()=>window.profileFixture.mode('review'));await button('Translate text',savedPost).click();await expect(savedPost).toContainText(label('Translation unavailable. Original text is shown.'));
      await expect(savedPost).toContainText('A shortened saved post');await capture('review-rejected');record('Review-only replies remain original and display a readable error');
      for(const patch of [{synthetic:true},{synthetic:false,live:false}]){await page.evaluate(patch=>window.profileFixture.set(patch),patch);await expect(button('Translate text')).toHaveCount(0);}
      await page.evaluate(()=>window.profileFixture.set({live:true,published:false}));await expect(button('Translate text',event)).toHaveCount(0);
      record('Local/synthetic content and unpublished owned events do not gain ordinary translation');
      await page.evaluate(()=>window.profileFixture.set({memberId:'00000000-0000-4000-8000-000000000099'}));
      await expect(page.getByTestId('member-translation-text')).toHaveCount(0);record('Runtime rejects an unmatched member even when a component is mistakenly marked eligible');
      await page.evaluate(()=>window.profileFixture.unmount());
    }finally{await browser.close();}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_PROFILE_COMPONENTS_PASS',passedChecks:results.length,variants:5,results,errors,externalRequests:external,
    activation:false,deployment:false,realMemberData:false,screenshots:fs.readdirSync(output).filter(f=>f.endsWith('.png')).map(file=>({path:path.relative(root,path.join(output,file)).replaceAll('\\','/'),sha256:hash(path.join(output,file))})),
    sourceFiles:sources.map(file=>({path:file,sha256:hash(path.join(root,file))})),testSha256:hash(__filename),
    limits:['Actual profile preview and MyEventCard components/styles with real translation runtime; synthetic Auth, consent, response and removal/navigation callbacks.',
      'Route access guards, saved mapper and paging are tested separately. Not full logged-in routes, native physical devices or hosted provider acceptance. Shipping switches remain false.']};
  fs.writeFileSync(path.join(root,`docs/verification/b01-cloudflare-pilot-2026-10-16/local-${receiptName}-components-2026-10-18.json`),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
