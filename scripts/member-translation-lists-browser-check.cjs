const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const esbuild=require('esbuild');
const {chromium,webkit,expect}=require('../rork-2026-main/expo/node_modules/@playwright/test');
const {loadSource,ts}=require('./lib/isolated-source-test.cjs');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo');
const ports=path.join(__dirname,'fixtures/member-translation-lists-ports.tsx');
const eventRegression=process.argv.includes('--synthetic-events-regression');
const output=path.join(root,`tmp/b01-${eventRegression?'synthetic-events-list-regression':'lists'}-2026-10-18`);
const manual=loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations;
function declarations(file,functions){
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  return source.statements.filter(node=>ts.isFunctionDeclaration(node)&&functions.includes(node.name?.text)
    ||ts.isVariableStatement(node)&&node.declarationList.declarations.some(declaration=>declaration.name.getText(source)==='styles'))
    .map(node=>'export '+node.getText(source)).join('\n');
}
const common=`import React from 'react';import {View,StyleSheet,Platform,Image} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,router} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {EventTranslationField} from '@/components/translation/SyntheticEventTranslation';
import {BadgeCheck,Calendar,Check,ChevronRight,Clock,FileText,Heart,MapPin,Star,Ticket,Users} from 'lucide-react-native';`;
const eventSource=common+`
import Avatar from ${JSON.stringify(ports)};
import LocalRsvpFeedback from '@/components/LocalRsvpFeedback';
import {LinearGradient} from 'expo-linear-gradient';
`+declarations(path.join(app,'app/events.tsx'),['EventCard','FeaturedEventCard']);
const postSource=common+`import {formatAppDate} from '@/lib/i18n';
`+declarations(path.join(app,'app/social-list.tsx'),['PostRow']);
const sources=['scripts/fixtures/member-translation-lists.tsx','scripts/fixtures/member-translation-lists-ports.tsx',
  'scripts/fixtures/member-translation-synthetic-events-ports.tsx','rork-2026-main/expo/components/translation/SyntheticEventTranslation.tsx','rork-2026-main/expo/lib/translation/syntheticEventTranslationSource.ts',
  'scripts/fixtures/member-translation-previews-ports.tsx','scripts/fixtures/member-translation-fields-ports.tsx','scripts/fixtures/member-translation-runtime-ports.tsx',
  'rork-2026-main/expo/app/events.tsx','rork-2026-main/expo/app/social-list.tsx',
  'rork-2026-main/expo/components/translation/MemberTranslationField.tsx','rork-2026-main/expo/components/translation/MemberTranslationControls.tsx',
  'rork-2026-main/expo/contexts/MemberTranslationContext.tsx','rork-2026-main/expo/lib/translation/memberTranslationField.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts','rork-2026-main/expo/lib/translation/memberTranslationSession.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationText.ts','rork-2026-main/expo/lib/translation/memberTranslationTransport.ts'];
async function bundle(enabled){return(await esbuild.build({entryPoints:[path.join(root,sources[0])],bundle:true,write:false,platform:'browser',format:'iife',
  jsx:'automatic',target:'es2022',loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],
  resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
  alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),'@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),
    '@':app,'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,
    '@/contexts/AppAccessContext':ports,'@/lib/supabase/client':ports,'@/lib/api/client':ports,'@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports,
    '@/lib/api/publicationAccount':path.join(__dirname,'fixtures/member-translation-synthetic-events-ports.tsx')},
  define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),
    'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key-not-a-credential'),
    'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false'},
  plugins:[{name:'actual-list-components-test-ports',setup(build){
    build.onResolve({filter:/^b01-(event-lists|social-list)$/},args=>({path:args.path,namespace:'lists'}));
    build.onLoad({filter:/.*/,namespace:'lists'},args=>({contents:args.path==='b01-event-lists'?eventSource:postSource,loader:'tsx',resolveDir:app}));
    build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{
      let source=fs.readFileSync(args.path,'utf8');assert.match(source,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
      if(enabled)source=source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
      source=source.replace('from "react-native";',`from ${JSON.stringify(ports)};`);
      return{contents:source,loader:'tsx',resolveDir:path.dirname(args.path)};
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
    for(const[engine,width,locale,theme]of[['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
      const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
      try{
        const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
        const page=await context.newPage();page.on('pageerror',error=>errors.push({name,message:error.message}));
        await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
        const suffix=`?locale=${locale}&theme=${theme}`,text=label=>locale==='ckb'?manual[label]||label:label;
        const button=(label,scope=page)=>scope.getByRole('button',{name:text(label),exact:true});
        const record=check=>results.push({name,check,status:'PASS'});
        const capture=async stage=>{
          await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+stage);
          await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});
        };
        const regular=page.getByTestId('regular-event'),featured=page.getByTestId('featured-event'),post=page.getByTestId('profile-post');
        const firstId='00000000-0000-4000-8000-000000000010',featuredId='00000000-0000-4000-8000-000000000012';
        await page.goto(origin+'/off'+suffix);await regular.waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(()=>window.listsFixture.stats.reads),0);
        await expect(regular).toContainText('Original community event');await expect(featured).toContainText('Original Organizer');
        await expect(post).toContainText('A full original caption');
        for(const field of [regular,featured])for(const link of await field.getByRole('button',{name:/^Open event (details|description) for/}).all()){
          const box=await link.boundingBox();assert.ok(box.height>=44,name+' short event text target');
        }
        await capture('disabled');record('Disabled shipping bundle preserves original card text and starts no Auth/translation effects');
        await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.listsFixture.runtime?.session.getScope());
        const labels=await page.evaluate(()=>['Going','Retry'].map(value=>window.listsFixture.uiText(value)));
        await page.evaluate(()=>window.listsFixture.runtime.session.refresh());await expect(button('Translate text')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(()=>window.listsFixture.calls),[]);
        await page.evaluate(async locale=>{
          const session=window.listsFixture.runtime.session;
          session.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic local test, not a privacy notice.']},locale);
          if(!await session.grant())throw Error('Synthetic grant failed');
        },locale);
        await expect(button('Translate text')).toHaveCount(5);assert.deepEqual(await page.evaluate(()=>window.listsFixture.calls),[]);
        record('Five fields stay manual; synthetic consent alone sends no member-translation request');
        for(const field of [regular,featured,post])while(await button('Translate text',field).count())await button('Translate text',field).first().click();
        await expect(button('Show original')).toHaveCount(5);
        const calls=await page.evaluate(()=>window.listsFixture.calls);
        assert.deepEqual(calls.map(row=>[row.kind,row.field]),[['event','title'],['event','description'],['event','title'],['event','description'],['post','body']]);
        for(const row of calls)assert.deepEqual(Object.keys(row).sort(),['field','id','kind','target']);
        assert.equal(await page.evaluate(()=>window.listsFixture.navigation.length),0);assert.deepEqual(await page.evaluate(()=>window.listsFixture.rsvpCalls),[]);
        assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        await expect(regular).toContainText('Stockholm');await expect(regular).toContainText('18:00');await expect(regular).toContainText('3/20');
        await expect(featured).toContainText('EUR 25');await expect(featured).toContainText('Original Organizer');
        await expect(post).toContainText('7');await expect(post).toContainText('2 '+text('comments'));
        await capture('translated');record('Exact reference-only title/description/body calls change no city, date, organizer, price or engagement metadata');
        for(const field of [regular,featured]){
          const box=await field.boundingBox();
          for(const control of await button('Show original',field).all()){
            const action=await control.boundingBox();assert.ok(action.width>=47&&action.height>=47);
            assert.ok(action.x>=box.x&&action.x+action.width<=box.x+box.width+1);
          }
          for(const link of await field.getByRole('button',{name:/^Open event (details|description) for/}).all()){
            const box=await link.boundingBox();assert.ok(box.height>=44,name+' translated event text target');
          }
          assert.ok(await field.locator('img').first().evaluate(img=>img.complete&&img.naturalWidth>0));
        }
        record('Compact event controls retain 48px targets, text links retain 44px and bitmaps load at narrow EN/Sorani widths');
        await regular.getByTestId(`event-rsvp-${firstId}`).click();await expect(regular.getByTestId(`event-rsvp-${firstId}`)).toContainText(labels[0]);
        await expect(button('Show original')).toHaveCount(5);
        await featured.getByTestId(`event-featured-rsvp-${featuredId}`).click();
        assert.deepEqual(await page.evaluate(()=>window.listsFixture.rsvpCalls),[firstId,featuredId]);
        await regular.getByTestId(`event-open-${firstId}`).click();
        await featured.getByTestId(`event-featured-open-${featuredId}`).click({position:{x:10,y:8}});
        await post.getByTestId('social-post-00000000-0000-4000-8000-000000000011').click();
        const routes=await page.evaluate(()=>window.listsFixture.navigation);
        assert.deepEqual(routes.map(route=>route.pathname),['/event-detail','/event-detail','/post-detail']);
        assert.equal(routes[0].params.eventId,firstId);assert.equal(routes[1].params.eventId,featuredId);
        record('RSVP remains independent of translation, retains translations through count clones and opens correct record routes');
        while(await button('Show original').count())await button('Show original').first().click();
        await expect(regular).toContainText('Music and conversation');await expect(post).toContainText('A full original caption');
        record('Original title, description and caption restore without new provider calls');
        await page.evaluate(()=>window.listsFixture.set({busy:true}));
        await expect(regular.getByTestId(`event-rsvp-${firstId}`)).toBeDisabled();await expect(featured.getByTestId(`event-featured-rsvp-${featuredId}`)).toBeDisabled();
        await page.evaluate(()=>window.listsFixture.set({busy:false,error:true}));
        await expect(regular.getByTestId(`event-rsvp-${firstId}`)).toContainText(labels[1]);
        await expect(featured.getByTestId(`event-featured-rsvp-${featuredId}`)).toContainText(labels[1]);
        await page.evaluate(()=>window.listsFixture.set({error:false}));record('Both RSVP pending and failed/retry states survive the component extraction');
        for(const change of ['filter-scope','owner','caption','access','focus','background','removed']){
          const field=change==='caption'?post:change==='owner'?featured:regular;
          await page.evaluate(()=>window.listsFixture.mode('hold'));await button('Translate text',field).first().click();
          await expect(button('Cancel translation',field)).toHaveCount(1);const before=await page.evaluate(()=>window.listsFixture.aborts);
          await page.evaluate(change=>{const f=window.listsFixture;
            if(change==='filter-scope')f.set({scope:'second'});if(change==='owner')f.set({owner:'00000000-0000-4000-8000-000000000099'});
            if(change==='caption')f.set({caption:'Changed original caption.'});if(change==='access')f.set({accessible:false});
            if(change==='focus')f.focus(false);if(change==='background')f.appState('background');if(change==='removed')f.set({visible:false});
          },change);
          await page.waitForFunction(before=>window.listsFixture.aborts>before,before);
          await page.evaluate(()=>window.listsFixture.release());await expect(button('Show original')).toHaveCount(0);
          await page.evaluate(()=>{const f=window.listsFixture;f.set({accessible:true,visible:true});f.focus(true);f.appState('active');f.mode('approved');});
          if(change==='background'){
            await page.waitForFunction(()=>window.listsFixture.runtime.getViewKey()!=='unavailable');const before=await page.evaluate(()=>window.listsFixture.calls.length);
            await page.evaluate(()=>window.listsFixture.runtime.session.refresh());assert.equal(await page.evaluate(()=>window.listsFixture.calls.length),before);
          }
          await expect(button('Translate text')).toHaveCount(5);record(change+' aborts obsolete text and refuses the late reply');
        }
        await page.evaluate(()=>window.listsFixture.mode('review'));await button('Translate text',featured).first().click();
        await expect(featured).toContainText(text('Translation unavailable. Original text is shown.'));
        await expect(button('Show original')).toHaveCount(0);await capture('review-rejected');record('Review-only provider results stay original with a visible compact error');
        for(const patch of [{synthetic:true},{synthetic:false,live:false},{live:true,published:false}]){
          await page.evaluate(patch=>window.listsFixture.set(patch),patch);await expect(button('Translate text')).toHaveCount(0);
        }
        record('Synthetic, local and unpublished fixtures cannot initiate ordinary member translation');
        await page.evaluate(()=>window.listsFixture.set({published:true,memberId:'00000000-0000-4000-8000-000000000099'}));
        await expect(button('Translate text')).toHaveCount(0);record('Wrong active member removes all translation controls');
        await page.evaluate(()=>window.listsFixture.unmount());await expect(regular).toHaveCount(0);
      }finally{await browser.close();}
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_LIST_COMPONENTS_PASS',passedChecks:results.length,variants:5,results,
      errors,externalRequests:external,activation:false,deployment:false,realMemberData:false,
      screenshots:fs.readdirSync(output).filter(file=>file.endsWith('.png')).map(file=>({path:path.relative(root,path.join(output,file)).replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(output,file))).digest('hex')})),
      sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),
      testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
      limits:['Actual EventCard, FeaturedEventCard and PostRow/styles extracted by TypeScript AST; real translation components/runtime and gradient.',
        'Synthetic auth/network, consent, media and RSVP callback ports; route source guards checked separately, not full logged-in routes or native physical acceptance.',
        'Flags overridden only in test bundles; no approved privacy notice or hosted member-visible provider response is implemented by this test.']};
    fs.writeFileSync(path.join(root,`docs/verification/b01-cloudflare-pilot-2026-10-16/local-${eventRegression?'synthetic-events-list-regression':'list'}-components-2026-10-18.json`),JSON.stringify(receipt,null,2)+'\n');
    console.log(JSON.stringify(receipt,null,2));
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
