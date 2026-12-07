const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const esbuild=require('esbuild'),{chromium,webkit,expect}=require('../rork-2026-main/expo/node_modules/@playwright/test');
const {ts}=require('./lib/isolated-source-test.cjs');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo'),ports=path.join(__dirname,'fixtures/member-translation-synthetic-events-ports.tsx');
const output=path.join(root,'tmp/b01-synthetic-events-2026-10-18'),hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function parsed(file){return ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);}
function declarations(file,names){const source=parsed(file);return source.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)
  ||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)==='styles')).map(n=>'export '+n.getText(source)).join('\n');}
function detailFields(){const source=parsed(path.join(app,'app/event-detail.tsx')),nodes=[];
  function walk(n){if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(source)==='EventTranslationField')nodes.push(n.getText(source));ts.forEachChild(n,walk);}walk(source);
  assert.equal(nodes.length,2);return `export function EventDetailText({event,eventTranslation,isSyntheticEvent}) {const {colors}=useTheme();return <View style={{gap:16}}>
    <View style={{backgroundColor:'#17231c',padding:12}}>${nodes[0]}</View>${nodes[1]}</View>;}`;}
const common=`import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,router} from ${JSON.stringify(ports)};import Avatar from ${JSON.stringify(ports)};import LocalEventCoverPreview from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {EventTranslationField,SyntheticEventTranslation} from '@/components/translation/SyntheticEventTranslation';
import {SharedMemberTranslation} from '@/components/translation/SharedMemberTranslation';
import {BadgeCheck,Bookmark,Calendar,Check,ChevronRight,Clock,FileText,Hash,Heart,HelpCircle,MapPin,Sparkles,Star,Ticket,User,UserPlus,Users} from 'lucide-react-native';
import {LinearGradient} from 'expo-linear-gradient';import LocalRsvpFeedback from '@/components/LocalRsvpFeedback';const GRID_GAP=2;`;
const modules={
  'b01-events-list':common+declarations(path.join(app,'app/events.tsx'),['EventCard','FeaturedEventCard']),
  'b01-events-detail':common+declarations(path.join(app,'app/event-detail.tsx'),[])+detailFields(),
  'b01-events-search':common+`const RESULT_TYPE_LABELS={event:'Event'};`+declarations(path.join(app,'app/search.tsx'),['SearchResultRow','eventToResult','normalizeTestIdValue','postPreview','stripHashtags']),
  'b01-events-saved':common+declarations(path.join(app,'app/(tabs)/profile/index.tsx'),['ProfileSavedRow']),
  'b01-events-chat':common+declarations(path.join(app,'app/(tabs)/messages/chat.tsx'),['ChatSharedPreview','SharedContextBanner']),
};
const sources=['scripts/fixtures/member-translation-synthetic-events.tsx','scripts/fixtures/member-translation-synthetic-events-ports.tsx',
  'scripts/fixtures/member-translation-lists-ports.tsx','scripts/fixtures/member-translation-previews-ports.tsx','scripts/fixtures/member-translation-fields-ports.tsx',
  'scripts/fixtures/member-translation-runtime-ports.tsx',...['app/events.tsx','app/event-detail.tsx','app/search.tsx','app/(tabs)/profile/index.tsx','app/(tabs)/messages/chat.tsx',
    'components/translation/SyntheticEventTranslation.tsx','lib/translation/syntheticEventTranslationSource.ts','components/translation/SharedMemberTranslation.tsx',
    'components/translation/MemberTranslationField.tsx','components/translation/MemberTranslationControls.tsx','contexts/MemberTranslationContext.tsx',
    'lib/translation/memberTranslationField.ts','lib/translation/memberTranslationRuntime.ts','lib/translation/memberTranslationSession.ts',
    'lib/translation/memberTranslationText.ts','lib/translation/memberTranslationTransport.ts'].map(p=>'rork-2026-main/expo/'+p)];
async function bundle(enabled){return(await esbuild.build({entryPoints:[path.join(root,sources[0])],bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',target:'es2022',
  loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
  alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),'@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),
    '@':app,'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,'@/contexts/AppAccessContext':ports,
    '@/lib/supabase/client':ports,'@/lib/api/client':ports,'@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports,'@/lib/api/publicationAccount':ports},
  define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key-not-a-credential'),
    'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false'},plugins:[{name:'actual-event-consumers',setup(build){
    build.onResolve({filter:/^b01-events-/},args=>({path:args.path,namespace:'events'}));
    build.onLoad({filter:/.*/,namespace:'events'},args=>({contents:modules[args.path],loader:'tsx',resolveDir:app}));
    build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{let source=fs.readFileSync(args.path,'utf8');assert.match(source,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
      if(enabled)source=source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
      return{contents:source.replace('from "react-native";',`from ${JSON.stringify(ports)};`),loader:'tsx',resolveDir:path.dirname(args.path)};});
  }}]})).outputFiles[0].text;}
async function main(){
  const off=await bundle(false),on=await bundle(true),results=[],errors=[],external=[];fs.mkdirSync(output,{recursive:true});
  const assets={'/photo.png':['image/png','assets/images/welcome-user-love-mountain.png'],'/Rudaw-Regular.ttf':['font/ttf','assets/fonts/Rudaw-Regular.ttf'],
    '/NotoSansArabic-Bold.ttf':['font/ttf','assets/fonts/NotoSansArabic-Bold.ttf']};
  const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://local').pathname;res.setHeader('Cache-Control','no-store');
    if(pathname==='/off.js'||pathname==='/on.js'){res.setHeader('Content-Type','text/javascript');res.end(pathname==='/off.js'?off:on);return;}
    if(assets[pathname]){res.setHeader('Content-Type',assets[pathname][0]);fs.createReadStream(path.join(app,assets[pathname][1])).pipe(res);return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
    *{box-sizing:border-box}body{margin:0;background:${req.url.includes('theme=dark')?'#0f1813':'#f5f7f5'};font-family:Arial,sans-serif}</style></head>
    <body><div id="root"></div><script src="${pathname==='/off'?'/off.js':'/on.js'}"></script></body></html>`);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    for(const [engine,width,locale,theme]of [['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
      const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
      try{
        const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage();
        page.on('pageerror',e=>errors.push({name,message:e.message}));await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
        const suffix=`?locale=${locale}&theme=${theme}`,record=check=>results.push({name,check,status:'PASS'});
        const button=async(label,scope=page)=>scope.getByRole('button',{name:await page.evaluate(v=>window.eventsFixture.uiText(v),label),exact:true});
        const regular=page.getByTestId('regular-event'),saved=page.getByTestId('saved-event'),shared=page.getByTestId('shared-event');
        const capture=async stage=>{await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+stage);
          await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});};
        const ready=async()=>{await page.waitForFunction(()=>window.eventsFixture.sourceFetching()===0);await expect(await button('Translate text')).toHaveCount(10);};
        const grant=async()=>{await page.waitForFunction(()=>window.eventsFixture.runtime?.session.getScope());await page.evaluate(async locale=>{const s=window.eventsFixture.runtime.session;
          await s.refresh();s.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic fixture only.']},locale);if(!await s.grant())throw Error('Grant failed');},locale);await ready();};
        const load=async()=>{await page.goto(origin+'/on'+suffix);await grant();};
        await page.goto(origin+'/off'+suffix);await regular.waitFor();await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(()=>window.eventsFixture.stats.reads),0);assert.deepEqual(await page.evaluate(()=>window.eventsFixture.sourceReads),[]);
        await capture('shipping-off');record('Shipping bundle starts no auth, canonical source or translation calls');
        await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.eventsFixture.runtime?.session.getScope());await page.evaluate(()=>window.eventsFixture.runtime.session.refresh());
        await expect(await button('Translate text')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.eventsFixture.sourceReads),[]);
        record('No consent means no private source resolution or translation controls');await grant();
        assert.deepEqual(await page.evaluate(()=>window.eventsFixture.calls),[]);record('Consent resolves ten exact fields across seven surfaces without sending translation text');
        while(await(await button('Translate text')).count())await(await button('Translate text')).first().click();await expect(await button('Show original')).toHaveCount(10);
        const calls=await page.evaluate(()=>window.eventsFixture.calls);assert.ok(calls.length>=2);
        for(const row of calls){assert.equal(row.kind,'synthetic-event');assert.ok(['title','description'].includes(row.field));assert.deepEqual(Object.keys(row).sort(),['field','id','kind','target']);assert.equal(row.id,'00000000-0000-4000-8000-000000000044');}
        record('All consumers use raw UUID and title/description references only, with no content or metadata in requests');
        for(const id of ['regular-event','featured-event','detail-event','search-event','saved-event','shared-event','banner-event'])
          await expect(page.getByTestId(id)).toContainText(await page.evaluate(()=>window.eventsFixture.uiText('AI test')));
        await expect(regular).toContainText('Stockholm');await expect(regular).toContainText('18:00');await expect(regular).toContainText('3/20');
        await expect(page.getByTestId('featured-event')).toContainText('EUR 25');await expect(page.getByTestId('featured-event')).toContainText('Original Organizer');
        await expect(saved).toContainText('Stockholm');assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        for(const control of await(await button('Show original')).all()){const box=await control.boundingBox();assert.ok(box.width>=47&&box.height>=47);}
        for(const img of await page.locator('img').all())assert.ok(await img.evaluate(i=>i.complete&&i.naturalWidth>0));
        await capture('translated');record('AI disclosure, location/time/price/organizer, media and nonnested 48px controls survive EN/Sorani layouts');
        const routeId='ai:00000000-0000-4000-8000-000000000044';await regular.getByTestId('event-rsvp-'+routeId).click();
        assert.deepEqual(await page.evaluate(()=>window.eventsFixture.rsvpCalls),[routeId]);await expect(await button('Show original')).toHaveCount(10);
        for(const id of ['event-open-'+routeId,'search-result-event-ai-00000000-0000-4000-8000-000000000044','profile-saved-item-event-'+routeId,
          'chat-message-shared-event-00000000-0000-4000-8000-000000000055','event-banner-open'])await page.getByTestId(id).click();
        assert.ok((await page.evaluate(()=>window.eventsFixture.navigation)).every(row=>row.pathname==='/event-detail'&&row.params.eventId===routeId));
        record('RSVP remains independent and original ai-prefixed IDs survive all open actions');
        while(await(await button('Show original')).count())await(await button('Show original')).first().click();
        await expect(regular).toContainText('Original community evening');await expect(saved).toContainText('Original community evening');await expect(shared).toContainText('AI test: Original community evening');
        await capture('restored');record('Original display, saved and shared projections restore without replacing stored data');
        for(const change of ['access','owner','focus','background','scope','unmount','title','account']){
          await load();await page.evaluate(()=>window.eventsFixture.mode('hold'));await(await button('Translate text',regular)).first().click();await expect(await button('Cancel translation',regular)).toHaveCount(1);
          const before=await page.evaluate(()=>window.eventsFixture.aborts);
          await page.evaluate(change=>{const f=window.eventsFixture;
            if(change==='access')f.set({accessible:false});if(change==='owner')f.set({ownerAllowed:false});if(change==='focus')f.focus(false);
            if(change==='background')f.appState('background');if(change==='scope')f.set({scope:'next'});if(change==='unmount')f.set({visible:false});
            if(change==='title')f.set({title:'Changed visible title'});if(change==='account'){f.account(9);f.set({memberId:'00000000-0000-4000-8000-000000000009'});}
          },change);
          await page.waitForFunction(n=>window.eventsFixture.aborts>n,before);await page.evaluate(()=>window.eventsFixture.release());
          await expect(await button('Show original')).toHaveCount(0);record('Late provider response discarded after '+change);
        }
        for(const change of ['sourceDenied','sourceHidden','shareMismatch']){
          await load();await page.evaluate(change=>{const f=window.eventsFixture;f[change]=true;f.set({scope:'recheck'});},change);
          await page.waitForFunction(()=>window.eventsFixture.sourceFetching()===0);
          await expect(await button('Translate text')).toHaveCount(change==='shareMismatch'?9:0);
          assert.deepEqual(await page.evaluate(()=>window.eventsFixture.calls),[]);record(change+' fails closed without provider dispatch');
        }
        await load();await page.evaluate(()=>window.eventsFixture.set({stalePreview:true}));await page.waitForFunction(()=>window.eventsFixture.sourceFetching()===0);
        await expect(await button('Translate text',saved)).toHaveCount(0);await expect(await button('Translate text',shared)).toHaveCount(0);
        await expect(saved).toContainText('Old preview title');record('Outdated saved/shared projections keep their original text without translating a different title');
        await load();await page.evaluate(()=>{const f=window.eventsFixture;f.holdSource=true;f.set({scope:'held-source'});});
        await page.waitForFunction(()=>window.eventsFixture.sourcePending.length>0);await page.evaluate(()=>window.eventsFixture.set({accessible:false}));
        await page.waitForFunction(()=>window.eventsFixture.sourceAborts>0);await page.evaluate(()=>window.eventsFixture.releaseSource());
        await expect(await button('Translate text')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.eventsFixture.calls),[]);
        record('Late canonical source responses cannot restore a closed access scope');
        await load();await page.evaluate(()=>window.eventsFixture.mode('review'));await(await button('Translate text',regular)).first().click();
        await expect(await button('Show original')).toHaveCount(0);await expect(regular).toContainText('Original community evening');
        record('Unapproved translation output never replaces an original field');
        await load();await(await button('Translate text',regular)).first().click();await expect(await button('Show original',regular)).toHaveCount(1);
        await page.evaluate(()=>window.eventsFixture.runtime.session.revoke());await expect(await button('Show original')).toHaveCount(0);await expect(await button('Translate text')).toHaveCount(0);
        await expect(regular).toContainText('Original community evening');await capture('revoked');record('Revocation removes translated output and source controls immediately');
        await page.evaluate(()=>window.eventsFixture.unmount());await page.waitForFunction(()=>window.eventsFixture.listeners()===0);
        assert.equal(await page.evaluate(()=>window.eventsFixture.stats.authSubscriptions-window.eventsFixture.stats.authCleanups),0);
        record('Unmount releases lifecycle and auth listeners');await context.close();
      }finally{await browser.close();}
    }
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  const screenshots=fs.readdirSync(output).filter(p=>p.endsWith('.png')).map(p=>({path:path.relative(root,path.join(output,p)).replaceAll('\\','/'),sha256:hash(path.join(output,p))}));
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_SYNTHETIC_EVENTS_COMPONENTS_PASS',passedChecks:results.length,results,
    sourceFiles:sources.map(p=>({path:p,sha256:hash(path.join(root,p))})),testSha256:hash(__filename),screenshots,externalRequests:external,pageErrors:errors,
    activation:false,deployment:false,realMemberData:false,serverClosed:!server.listening,
    limits:['Seven actual component renderers and styles, including extracted detail fields, in five synthetic React Native Web Chromium/WebKit viewports.',
      'API/account/provider ports are synthetic; not full authenticated routes, physical devices or hosted/native acceptance. Shipping flags stay false.']};
  fs.writeFileSync(path.join(root,'docs/verification/b01-cloudflare-pilot-2026-10-16/local-synthetic-events-components-2026-10-18.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({status:receipt.status,passedChecks:results.length,screenshots:screenshots.length}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
