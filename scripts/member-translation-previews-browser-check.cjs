const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const {chromium,webkit,expect}=require('../rork-2026-main/expo/node_modules/@playwright/test');
const {loadSource,ts}=require('./lib/isolated-source-test.cjs');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo');
const ports=path.join(__dirname,'fixtures/member-translation-previews-ports.tsx');
const eventRegression=process.argv.includes('--synthetic-events-regression');
const questionsRegression=process.argv.includes('--questions-regression');
const receiptName=questionsRegression?'questions-preview-regression':eventRegression?'synthetic-events-preview-regression':'preview';
const output=path.join(root,`tmp/b01-${questionsRegression||eventRegression?receiptName:'previews'}-2026-10-18`);
const manual=loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations;
const searchFile=path.join(app,'app/search.tsx');
const search=ts.createSourceFile(searchFile,fs.readFileSync(searchFile,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const functions=['extractHashtags','stripHashtags','postPreview','livePostToResult','eventToResult','normalizeTestIdValue','SearchResultRow'];
const declarations=search.statements.filter(node=>ts.isFunctionDeclaration(node)&&functions.includes(node.name?.text)
  ||ts.isVariableStatement(node)&&node.declarationList.declarations.some(declaration=>['styles','RESULT_TYPE_LABELS'].includes(declaration.name.getText(search))))
  .map(node=>'export '+node.getText(search)).join('\n');
const extracted=`import React from 'react';
import {View,StyleSheet} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,router} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {EventTranslationField} from '@/components/translation/SyntheticEventTranslation';
import LocalEventCoverPreview from ${JSON.stringify(ports)};
import {User,Hash,MapPin,HelpCircle,Sparkles,Calendar,ChevronRight} from 'lucide-react-native';
${declarations}`;
const sources=['scripts/fixtures/member-translation-previews.tsx','scripts/fixtures/member-translation-previews-ports.tsx',
  'scripts/fixtures/member-translation-synthetic-events-ports.tsx','rork-2026-main/expo/components/translation/SyntheticEventTranslation.tsx','rork-2026-main/expo/lib/translation/syntheticEventTranslationSource.ts',
  'scripts/fixtures/member-translation-fields-ports.tsx','scripts/fixtures/member-translation-runtime-ports.tsx',
  'rork-2026-main/expo/app/search.tsx','rork-2026-main/expo/components/SwipeCard.tsx',
  'rork-2026-main/expo/components/translation/MemberTranslationField.tsx','rork-2026-main/expo/components/translation/MemberTranslationControls.tsx',
  'rork-2026-main/expo/contexts/MemberTranslationContext.tsx','rork-2026-main/expo/lib/translation/memberTranslationField.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts','rork-2026-main/expo/lib/translation/memberTranslationSession.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationText.ts','rork-2026-main/expo/lib/translation/memberTranslationTransport.ts'];
async function bundle(enabled){return (await esbuild.build({entryPoints:[path.join(root,sources[0])],bundle:true,write:false,platform:'browser',format:'iife',
  jsx:'automatic',target:'es2022',loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],
  resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
  alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),'@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),
    '@':app,'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,
    '@/contexts/AppAccessContext':ports,'@/lib/supabase/client':ports,'@/lib/api/client':ports,'@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports,
    '@/components/Avatar':ports,'expo-router':ports,'@/lib/ui/haptics':ports,
    '@/lib/api/publicationAccount':path.join(__dirname,'fixtures/member-translation-synthetic-events-ports.tsx')},
  define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),
    'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key-not-a-credential'),
    'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false'},
  plugins:[{name:'actual-preview-components-test-ports',setup(build){
    build.onResolve({filter:/^b01-search-preview$/},()=>({path:'search-preview',namespace:'preview'}));
    build.onLoad({filter:/.*/,namespace:'preview'},()=>({contents:extracted,loader:'tsx',resolveDir:app}));
    build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{
      let source=fs.readFileSync(args.path,'utf8');assert.match(source,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
      if(enabled)source=source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
      source=source.replace('from "react-native";',`from ${JSON.stringify(ports)};`);
      return {contents:source,loader:'tsx',resolveDir:path.dirname(args.path)};
    });
  }}]})).outputFiles[0].text;}
async function main(){
  const off=await bundle(false),on=await bundle(true),results=[],errors=[],external=[];fs.mkdirSync(output,{recursive:true});
  const assets={'/Rudaw-Regular.ttf':['font/ttf','assets/fonts/Rudaw-Regular.ttf'],
    '/NotoSansArabic-Bold.ttf':['font/ttf','assets/fonts/NotoSansArabic-Bold.ttf'],
    '/photo.png':['image/png','assets/images/welcome-user-love-mountain.png']};
  const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,'http://local').pathname;res.setHeader('Cache-Control','no-store');
    if(pathname==='/off.js'||pathname==='/on.js'){res.setHeader('Content-Type','text/javascript');res.end(pathname==='/off.js'?off:on);return;}
    if(assets[pathname]){res.setHeader('Content-Type',assets[pathname][0]);fs.createReadStream(path.join(app,assets[pathname][1])).pipe(res);return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
      *{box-sizing:border-box}body{margin:0;background:${req.url.includes('theme=dark')?'#0f1813':'#f5f7f5'};font-family:Arial,sans-serif}</style></head>
      <body><div id="root"></div><script src="${pathname==='/off'?'/off.js':'/on.js'}"></script></body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    for(const [engine,width,locale,theme] of [['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
      const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
      try{
        const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
        const page=await context.newPage();page.on('pageerror',error=>errors.push({name,message:error.message}));
        await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
        const suffix=`?locale=${locale}&theme=${theme}`,text=label=>locale==='ckb'?manual[label]||label:label;
        const button=(label,scope=page)=>scope.getByRole('button',{name:text(label),exact:true});
        const record=check=>results.push({name,check,status:'PASS'});
        const capture=async stage=>{
          await page.evaluate(()=>document.fonts.ready);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+stage);
          await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});
        };
        const swipe=page.getByTestId('swipe-stage'),post=page.getByTestId('search-post'),event=page.getByTestId('search-event');
        await page.goto(origin+'/off'+suffix);await swipe.waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(()=>window.previewsFixture.stats.reads),0);
        await post.getByRole('button').click();assert.equal(await page.evaluate(()=>window.previewsFixture.navigation.length),1);
        await capture('disabled');record('Shipping-disabled actual previews retain original markup/navigation and start no Auth/translation effects');
        await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.previewsFixture.runtime?.session.getScope());
        await page.evaluate(()=>window.previewsFixture.runtime.session.refresh());
        await expect(button('Translate text')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.previewsFixture.calls),[]);
        await page.evaluate(async locale=>{
          const session=window.previewsFixture.runtime.session;
          session.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic local test, not a privacy notice.']},locale);
          if(!await session.grant())throw new Error('Synthetic test grant failed');
        },locale);
        await expect(button('Translate text')).toHaveCount(3);record('Consent is fixture-only; no automatic requests before or after grant');
        for(const field of [post,event,swipe]){await button('Translate text',field).click();await expect(button('Show original',field)).toBeVisible();}
        const calls=await page.evaluate(()=>window.previewsFixture.calls);
        assert.deepEqual(calls.map(row=>[row.kind,row.field]),[['post','body'],['event','title'],['profile','bio']]);
        for(const row of calls)assert.deepEqual(Object.keys(row).sort(),['field','id','kind','target']);
        assert.equal(await page.evaluate(()=>window.previewsFixture.navigation.length),0);
        assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        await expect(post).toContainText('Original Name');await expect(post).toContainText('#community - Stockholm, Sweden -');
        await expect(event).toContainText('Berlin - Oct 18 - EUR 25');
        await expect(swipe).toContainText('Test Profile, 28');await expect(swipe).toContainText(text('Automatic translation may contain mistakes.'));
        await capture('translated');record('Three exact manual references replace only member text; metadata and navigation remain separate');
        const action=await button('Show original',swipe).boundingBox(),card=await swipe.locator('[data-testid^="swipe-card-"]').first().boundingBox();
        assert.ok(action.width>=47&&action.height>=47);assert.ok(action.x>=card.x&&action.x+action.width<=card.x+card.width+1);
        assert.ok(action.y>=card.y+card.height*0.55,name+' translation overlaps photo navigation');
        assert.equal(await swipe.locator('img').first().evaluate(img=>img.complete&&img.naturalWidth>0),true);
        await swipe.getByTestId('swipe-card-view-profile').click();
        assert.equal(await page.evaluate(()=>window.previewsFixture.navigation.at(-1).params.source),'swipe');
        await swipe.getByTestId('swipe-card-00000000-0000-4000-8000-000000000020-next-photo').click();
        await expect(swipe.locator('img').first()).toHaveAttribute('src',/second/);
        record('Swipe compact action is 48px, inside the card and outside photo zones; bitmap, photo navigation and full profile work');
        for(const field of [post,event,swipe])await button('Show original',field).click();
        await expect(post).toContainText('A complete original caption');await expect(event).toContainText('Original community event');
        await expect(swipe).toContainText('A short original biography');record('Original text restores without changing record identity or metadata');
        for(const change of ['search-scope','owner','next-profile','access','focus','background']){
          const field=change==='next-profile'?swipe:post;
          await page.evaluate(()=>window.previewsFixture.mode('hold'));await button('Translate text',field).click();
          await expect(button('Cancel translation',field)).toBeVisible();const before=await page.evaluate(()=>window.previewsFixture.aborts);
          await page.evaluate(change=>{const f=window.previewsFixture;
            if(change==='search-scope')f.set({scope:'second'});if(change==='owner')f.set({owner:'00000000-0000-4000-8000-000000000099'});
            if(change==='next-profile')f.set({index:1});if(change==='access')f.set({accessible:false});
            if(change==='focus')f.focus(false);if(change==='background')f.appState('background');
          },change);
          await page.waitForFunction(before=>window.previewsFixture.aborts>before,before);
          await page.evaluate(()=>window.previewsFixture.release());await expect(button('Show original',field)).toHaveCount(0);
          await page.evaluate(()=>{const f=window.previewsFixture;f.set({accessible:true,index:0});f.focus(true);f.appState('active');f.mode('approved');});
          if(change==='background'){
            await page.waitForFunction(()=>window.previewsFixture.runtime.getViewKey()!=='unavailable');
            const count=await page.evaluate(()=>window.previewsFixture.calls.length);
            await page.evaluate(()=>window.previewsFixture.runtime.session.refresh());
            assert.equal(await page.evaluate(()=>window.previewsFixture.calls.length),count);
          }
          await expect(button('Translate text'),name+' '+change).toHaveCount(3);record(change+' cancels pending text and refuses late replies');
        }
        await page.evaluate(()=>window.previewsFixture.mode('review'));await button('Translate text',swipe).click();
        await expect(swipe).toContainText(text('Translation unavailable. Original text is shown.'));
        await expect(button('Show original',swipe)).toHaveCount(0);record('Review-only reply stays original, including compact swipe controls');
        await page.evaluate(()=>{window.previewsFixture.mode('approved');window.previewsFixture.set({height:440});});
        await button('Translate text',swipe).click();await expect(button('Show original',swipe)).toBeVisible();
        const smallAction=await button('Show original',swipe).boundingBox(),smallCard=await swipe.locator('[data-testid^="swipe-card-"]').first().boundingBox();
        assert.ok(smallAction.y>=smallCard.y+smallCard.height*0.55,name+' compact threshold photo overlap');
        await capture('minimum-bio-height');
        await page.evaluate(()=>window.previewsFixture.set({height:420}));await expect(button('Translate text',swipe)).toHaveCount(0);
        await expect(button('Show original',swipe)).toHaveCount(0);await expect(swipe).not.toContainText('A short original biography');
        await expect(swipe.getByTestId('swipe-card-view-profile')).toBeVisible();record('440px card remains usable; existing short-card layout omits bio and translation together');
        await page.evaluate(()=>window.previewsFixture.set({height:560,synthetic:true}));await expect(button('Translate text',swipe)).toHaveCount(0);
        await expect(swipe.getByTestId('swipe-card-synthetic-badge')).toBeVisible();
        await page.evaluate(()=>window.previewsFixture.set({synthetic:false,top:false}));await expect(button('Translate text',swipe)).toHaveCount(0);
        record('Synthetic and behind-deck cards cannot initiate ordinary member translation');
        await page.evaluate(()=>window.previewsFixture.set({top:true}));await expect(button('Translate text',swipe)).toBeVisible();
        await page.evaluate(()=>window.previewsFixture.set({memberId:'00000000-0000-4000-8000-000000000099'}));
        await expect(button('Translate text')).toHaveCount(0);record('Mismatched current member removes preview translation controls');
        await page.evaluate(()=>window.previewsFixture.unmount());await expect(page.getByTestId('swipe-stage')).toHaveCount(0);
      }finally{await browser.close();}
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_PREVIEW_COMPONENTS_PASS',passedChecks:results.length,variants:5,
      results,errors,externalRequests:external,activation:false,deployment:false,realMemberData:false,
      screenshots:fs.readdirSync(output).filter(file=>file.endsWith('.png')).map(file=>({path:path.relative(root,path.join(output,file)).replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(output,file))).digest('hex')})),
      sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),
      testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
      limits:['Actual SearchResultRow/helpers/styles extracted by TypeScript AST and actual SwipeCard with real translation components/runtime.',
        'Synthetic auth/network, consent and media ports; not full logged-in routes or native PanResponder/physical acceptance.',
        'Flags overridden only in test bundles; no approved disclosure or member-visible provider response is implemented by this test.']};
    fs.writeFileSync(path.join(root,`docs/verification/b01-cloudflare-pilot-2026-10-16/local-${receiptName}-components-2026-10-18.json`),JSON.stringify(receipt,null,2)+'\n');
    console.log(JSON.stringify(receipt,null,2));
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
