const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname,'..'), app=path.join(root,'rork-2026-main/expo');
const ports=path.join(__dirname,'fixtures/member-translation-fields-ports.tsx');
const manual=loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations;
const previewRegression=process.argv.includes('--preview-regression');
const output=path.join(root,previewRegression?'tmp/b01-preview-field-regression-2026-10-18':'tmp/b01-service-fields-2026-10-18');
const fieldCount=10;
const serviceRoute='rork-2026-main/expo/app/service-profile.tsx';
const styleNode=variableInitializer(serviceRoute,'styles');
const serviceStyles=evaluate('export const styles = '+styleNode.node.getText(styleNode.source)+';',serviceRoute,
  {globals:{StyleSheet:{create:value=>value,hairlineWidth:1},Platform:{OS:'web'}}}).styles;
const sources=['scripts/fixtures/member-translation-fields.tsx','scripts/fixtures/member-translation-fields-ports.tsx',
  'scripts/fixtures/member-translation-runtime-ports.tsx','rork-2026-main/expo/components/translation/MemberTranslationField.tsx',
  'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx','rork-2026-main/expo/contexts/MemberTranslationContext.tsx',
  'rork-2026-main/expo/lib/translation/memberTranslationField.ts','rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationTransport.ts','rork-2026-main/expo/lib/translation/memberTranslationSession.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationText.ts','rork-2026-main/expo/components/LocalizedText.tsx',serviceRoute];
async function bundle(enabled) {
  return (await esbuild.build({entryPoints:[path.join(root,sources[0])],bundle:true,write:false,platform:'browser',format:'iife',
    jsx:'automatic',target:'es2022',loader:{'.ttf':'dataurl'},nodePaths:[path.join(app,'node_modules')],
    resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.jsx','.js','.json'],
    alias:{react:path.join(app,'node_modules/react'),'react-dom':path.join(app,'node_modules/react-dom'),
      '@tanstack/react-query':path.join(app,'node_modules/@tanstack/react-query'),'@':app,
      'react-native':path.join(app,'node_modules/react-native-web'),'expo-router/react-navigation':ports,
      '@/contexts/AppAccessContext':ports,'@/lib/supabase/client':ports,'@/lib/api/client':ports,
      '@/contexts/ThemeContext':ports,'@/contexts/LanguageContext':ports},
    define:{'process.env.EXPO_PUBLIC_SUPABASE_URL':JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),
      'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('synthetic-public-key-not-a-credential'),
      'process.env.NODE_ENV':'"development"','process.env':'{}',__DEV__:'false',__SERVICE_ROUTE_STYLES__:JSON.stringify(serviceStyles)},
    plugins:[{name:'in-memory-only-runtime-test',setup(build){build.onLoad({filter:/MemberTranslationContext\.tsx$/},args=>{
      let source=fs.readFileSync(args.path,'utf8');
      assert.match(source,/export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
      if(enabled) source=source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;','MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
      source=source.replace('from "react-native";',`from ${JSON.stringify(ports)};`);
      return {contents:source,loader:'tsx',resolveDir:path.dirname(args.path)};
    });}}]})).outputFiles[0].text;
}
async function main(){
  const off=await bundle(false),on=await bundle(true),results=[],errors=[],external=[];
  fs.mkdirSync(output,{recursive:true});
  const fonts={'/Rudaw-Regular.ttf':path.join(app,'assets/fonts/Rudaw-Regular.ttf'),'/NotoSansArabic-Bold.ttf':path.join(app,'assets/fonts/NotoSansArabic-Bold.ttf')};
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.url==='/off.js'||req.url==='/on.js'){res.setHeader('Content-Type','text/javascript');res.end(req.url==='/off.js'?off:on);return;}
    if(fonts[req.url]){res.setHeader('Content-Type','font/ttf');fs.createReadStream(fonts[req.url]).pipe(res);return;}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
      *{box-sizing:border-box}body{margin:0;background:${req.url.includes('theme=dark')?'#0f1813':'#ffffff'};font-family:Arial,sans-serif}</style></head>
      <body><div id="root"></div><script src="${req.url.startsWith('/off')?'/off.js':'/on.js'}"></script></body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve)); const origin=`http://127.0.0.1:${server.address().port}`;
  try{
    for(const [engine,width,locale,theme] of [['chromium',320,'en','light'],['chromium',320,'ckb','dark'],['chromium',412,'ckb','dark'],['webkit',390,'en','light'],['webkit',390,'ckb','dark']]){
      const name=`${engine}-${width}-${locale}-${theme}`,browser=await(engine==='webkit'?webkit:chromium).launch({headless:true});
      let page;
      try{
        const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
        page=await context.newPage();page.on('pageerror',error=>errors.push({name,message:error.message}));
        await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
        const suffix=`?locale=${locale}&theme=${theme}`;
        const text=label=>locale==='ckb'?manual[label]||label:label;
        const button=(label,scope=page)=>scope.getByRole('button',{name:text(label),exact:true});
        const record=check=>results.push({name,check,status:'PASS'});
        const capture=async stage=>{
          await page.evaluate(()=>document.fonts.ready);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' overflow '+stage);
          await page.screenshot({path:path.join(output,`${name}-${stage}.png`),fullPage:true});
        };
        await page.goto(origin+'/off'+suffix); await page.getByTestId('original-post').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        await expect(page.getByTestId('member-translation-consent')).toHaveCount(0);
        assert.equal(await page.evaluate(()=>window.fieldsFixture.stats.reads),0);
        assert.equal(await page.getByTestId('original-post').evaluate(node=>node.parentElement.dataset.testid),'field-0');
        await page.getByTestId('original-post').click();assert.equal(await page.evaluate(()=>window.fieldsFixture.open),1);
        await capture('disabled');record('Shipping-disabled field returns unchanged original markup and action, no consent or Auth effects');
        await page.goto(origin+'/on'+suffix);await page.waitForFunction(()=>window.fieldsFixture.runtime?.session.getScope());
        await page.evaluate(()=>window.fieldsFixture.runtime.session.refresh());
        await expect(button('Allow translation')).toHaveCount(0);await expect(button('Review translation consent')).toHaveCount(0);
        await expect(button('Translate text')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.fieldsFixture.calls),[]);
        record('Settings has no grant path without approved disclosure; original fields never translate automatically');
        await page.evaluate(async locale=>{
          const session=window.fieldsFixture.runtime.session;
          session.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic fixture disclosure, not a privacy notice.']},locale);
          if(!await session.grant())throw new Error('Synthetic test grant failed');
        },locale);
        await expect(button('Translate text')).toHaveCount(fieldCount);
        for(let i=0;i<fieldCount;i++){
          const field=page.getByTestId('field-'+i);await button('Translate text',field).click();
          await expect(button('Show original',field)).toBeVisible();
        }
        await capture('translated');
        assert.equal(await page.evaluate(()=>window.fieldsFixture.open),0);
        assert.equal(await page.evaluate(()=>window.fieldsFixture.ask),0);
        assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        const references=await page.evaluate(()=>window.fieldsFixture.calls);
        assert.equal(references.length,fieldCount);for(const row of references)assert.deepEqual(Object.keys(row).sort(),['field','id','kind','target']);
        assert.deepEqual(references.slice(7).map(row=>[row.kind,row.field]),[['service-provider','bio'],['service-offering','name'],['service','title']]);
        const sizes=await button('Show original').evaluateAll(nodes=>nodes.map(node=>({w:node.getBoundingClientRect().width,h:node.getBoundingClientRect().height})));
        assert.ok(sizes.every(size=>size.h>=47&&size.w>=44));
        record('Ten exact reference-only manual requests include provider bio, offering name and service title; controls do not nest or invoke original actions');
        for(const i of [8,9]){
          const info=await page.getByTestId('service-info-'+i).boundingBox(),actions=await page.getByTestId('service-actions-'+i).boundingBox();
          assert.ok(info.x+info.width<=actions.x+1||actions.x+actions.width<=info.x+1,name+' service columns overlap');
          const buttonBox=await button('Show original',page.getByTestId('field-'+i)).boundingBox();
          assert.ok(buttonBox.x>=info.x-1&&buttonBox.x+buttonBox.width<=info.x+info.width+1,name+' service control escapes text column');
          await expect(page.getByTestId('service-actions-'+i)).toContainText('EUR 25');
        }
        await page.getByRole('button',{name:'Ask about original service',exact:true}).first().click();
        assert.equal(await page.evaluate(()=>window.fieldsFixture.ask),1);
        record('Actual service-row styles keep text/actions separated on mobile; prices and Ask remain unchanged');
        for(let i=0;i<fieldCount;i++)await button('Show original',page.getByTestId('field-'+i)).click();
        await expect(page.getByTestId('original-post')).not.toContainText('#community');
        await expect(page.getByTestId('original-comment')).toContainText('#community');
        record('Show original restores the route display transform while stored source stays intact');
        await page.getByTestId('original-comment').scrollIntoViewIfNeeded();
        const commentBox=await page.getByTestId('original-comment').boundingBox();
        await page.mouse.move(commentBox.x+commentBox.width/2,commentBox.y+commentBox.height/2);await page.mouse.down();
        await page.waitForFunction(()=>window.fieldsFixture.longPress===1);await page.mouse.up();
        record('Original comment long-press handler remains separate from the translation action');
        await page.evaluate(()=>window.fieldsFixture.mode('review'));
        await button('Translate text',page.getByTestId('field-0')).click();
        await expect(page.getByTestId('field-0')).toContainText(text('Translation unavailable. Original text is shown.'));
        record('Review-only provider response never appears as translated member content');
        for(const change of ['edit','access','delete','focus']){
          await page.evaluate(()=>window.fieldsFixture.mode('hold'));
          const field=page.getByTestId('field-0');await button('Translate text',field).click();await expect(button('Cancel translation',field)).toBeVisible();
          const before=await page.evaluate(()=>window.fieldsFixture.aborts);
          await page.evaluate(change=>{const f=window.fieldsFixture;if(change==='edit')f.set({edit:'A new current synthetic original.'});if(change==='access')f.set({accessible:false});if(change==='delete')f.set({deleted:true});if(change==='focus')f.focus(false);},change);
          await page.waitForFunction(before=>window.fieldsFixture.aborts>before,before);
          await page.evaluate(()=>window.fieldsFixture.release());
          await expect(button('Show original',page.getByTestId('field-0'))).toHaveCount(0);
          await page.evaluate(()=>{const f=window.fieldsFixture;f.set({edit:'',accessible:true,deleted:false});f.focus(true);f.mode('approved');});
          await expect(button('Translate text')).toHaveCount(fieldCount);
          record(`${change} cancels the old field request; late bound reply cannot replace current original`);
        }
        await page.evaluate(()=>window.fieldsFixture.mode('hold'));
        await button('Translate text',page.getByTestId('field-8')).click();
        await expect(button('Cancel translation',page.getByTestId('field-8'))).toBeVisible();
        const parentAborts=await page.evaluate(()=>window.fieldsFixture.aborts);
        await page.evaluate(()=>window.fieldsFixture.set({serviceParent:'00000000-0000-4000-8000-000000000099'}));
        await page.waitForFunction(before=>window.fieldsFixture.aborts>before,parentAborts);
        await page.evaluate(()=>{window.fieldsFixture.release();window.fieldsFixture.mode('approved');});
        await expect(button('Show original',page.getByTestId('field-8'))).toHaveCount(0);
        await expect(button('Translate text')).toHaveCount(fieldCount);
        record('Service parent changes cancel the old field and reject the late reply despite unchanged text and row ID');
        await page.evaluate(()=>window.fieldsFixture.set({eligible:false}));await expect(button('Translate text')).toHaveCount(0);
        await page.evaluate(()=>window.fieldsFixture.set({eligible:true}));await expect(button('Translate text')).toHaveCount(fieldCount);
        record('Local or synthetic eligibility changes remove all translation controls');
        await button('Translate text',page.getByTestId('field-2')).click();await expect(button('Show original',page.getByTestId('field-2'))).toBeVisible();
        const otherLocale=locale==='ckb'?'en':'ckb';
        await page.evaluate(value=>window.fieldsFixture.locale(value),otherLocale);
        const otherLabel=otherLocale==='ckb'?manual['Translate text']:'Translate text';
        await expect(page.getByRole('button',{name:otherLabel,exact:true})).toHaveCount(fieldCount);
        await page.getByTestId('field-2').getByRole('button',{name:otherLabel,exact:true}).click();
        await page.waitForFunction(target=>window.fieldsFixture.calls.at(-1).target===target,otherLocale);
        await page.evaluate(value=>window.fieldsFixture.locale(value),locale);await expect(button('Translate text')).toHaveCount(fieldCount);
        record('Language changes replace displayed translations and bind the next manual request to the current target');
        await page.evaluate(()=>window.fieldsFixture.account(2));await page.waitForFunction(()=>window.fieldsFixture.runtime.session.getScope()?.memberId.endsWith('000002'));
        await page.evaluate(()=>window.fieldsFixture.runtime.session.refresh());await expect(button('Translate text')).toHaveCount(0);
        await page.evaluate(async locale=>{const s=window.fieldsFixture.runtime.session;s.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Second synthetic fixture only.']},locale);await s.grant();},locale);
        await expect(button('Translate text')).toHaveCount(0);
        record('Even a separately granted new account cannot translate stale previous-account route fields');
        await page.evaluate(()=>window.fieldsFixture.set({memberId:'00000000-0000-4000-8000-000000000002'}));
        await expect(button('Translate text')).toHaveCount(fieldCount);
        await button('Withdraw translation consent').click();await expect(button('Translate text')).toHaveCount(0);
        await expect(button('Allow translation')).toHaveCount(0);await capture('withdrawn');
        record('Settings withdrawal uses the same runtime as every field, without an unapproved re-grant');
        await page.evaluate(()=>window.fieldsFixture.unmount());
        assert.equal(await page.evaluate(()=>window.fieldsFixture.listeners()),0);
        assert.equal(await page.evaluate(()=>window.fieldsFixture.stats.authSubscriptions-window.fieldsFixture.stats.authCleanups),0);
        record('Unmount clears actual runtime listeners');
        await page.goto(origin+'/on'+suffix+'&api=1');await page.waitForFunction(()=>window.fieldsFixture.runtime?.session.getScope());
        await page.evaluate(async locale=>{const s=window.fieldsFixture.runtime.session;await s.refresh();s.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic fixture only.']},locale);await s.grant();},locale);
        await expect(button('Translate text')).toHaveCount(0);assert.deepEqual(await page.evaluate(()=>window.fieldsFixture.calls),[]);
        assert.equal(await page.getByTestId('original-post').evaluate(node=>node.parentElement.dataset.testid),'field-0');
        await page.evaluate(()=>window.fieldsFixture.unmount());
        record('Custom API data cannot be routed into the Supabase translation transport');
      }catch(error){
        console.error(JSON.stringify({name,errors,body:page?await page.locator('body').innerText():null}));
        if(page)await page.screenshot({path:path.join(output,name+'-failure.png'),fullPage:true});
        throw error;
      }finally{await browser.close();}
    }
  }finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_FIELD_COMPONENTS_PASS',results,passedChecks:results.length,
    pageErrors:errors,externalRequests:external,snapshotsDirectory:path.relative(root,output).replaceAll('\\','/'),
    sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),
    testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),serverClosed:true,activation:false,deployment:false,realMemberData:false,
    limits:['Actual RN-web field/settings/controls and runtime plus extracted service-row styles, mobile Chromium/WebKit, synthetic Auth/AppState/navigation/server ports. Not full mounted routes or physical devices.',
      'The fixture grants a clearly synthetic notice outside Settings and supplies a hypothetical approved envelope. The actual gateway still returns no translated member text.',
      'No product flag change, provider request, real account/data, final privacy notice, hosted acceptance or activation.']};
  fs.writeFileSync(`docs/verification/b01-cloudflare-pilot-2026-10-16/${previewRegression?'local-preview-field-regression-2026-10-18':'local-service-components-2026-10-18'}.json`,JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
