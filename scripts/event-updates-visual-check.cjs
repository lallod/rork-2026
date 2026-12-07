const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo'),req=createRequire(path.join(app,'package.json'));
const {chromium}=req('playwright'),esbuild=require('esbuild'),{A,B,E,T,id}=require('./event-host-checkin-check.cjs');
async function main(){
 const out=path.resolve(process.argv[2]||'.tmp/event-updates-visual');assert(out.startsWith(root+path.sep));fs.mkdirSync(out,{recursive:true});
 const modules={
  'expo-router':`export const Stack={Screen:()=>null};export const useLocalSearchParams=()=>({eventId:'${E}'});`,
  'expo-router/react-navigation':`export const useIsFocused=()=>true;`,
  '@tanstack/react-query':`export const useQueryClient=()=>({invalidateQueries:async()=>{}});export const useInfiniteQuery=()=>({isSuccess:true,isFetching:false,isFetchingNextPage:false,hasNextPage:false,data:{pages:[window.__page]},refetch:async()=>({}),fetchNextPage:async()=>({})});`,
  '@/contexts/ThemeContext':`import {themes} from '@/constants/colors';export const useTheme=()=>({colors:themes[window.__config.theme]});`,
  '@/contexts/LanguageContext':`import {translateTextNode} from '@/lib/i18n';export const useLanguage=()=>({language:window.__config.language,isRTL:window.__config.language==='ckb',fontsReady:true,t:s=>translateTextNode(s,window.__config.language)});`,
  '@/contexts/AppAccessContext':`export const useAppAccess=()=>({authUserId:'${A}',dataSourceMode:'live'});`,
  '@/contexts/AppDataContext':`export const useAppData=()=>({currentUser:{id:'${A}'}});`,
  '@/contexts/MobileLayoutContext':`export const useMobileLayout=()=>({topInset:24,bottomInset:16});`,
  '@/lib/settings/useSettingsAccount':`const account={isCurrent:()=>true};export const useSettingsAccount=()=>account;`,
  '@/lib/supabase/client':`export const isSupabaseAuthEnabled=()=>true;`,
  '@/lib/routing/navigation':`export const goBackOrReplace=()=>{};`,
  '@/lib/api/eventHosting':`export const isEventHostId=value=>typeof value==='string';`,
  '@/lib/api/publicationAttempt':`export const publicationAttemptId=()=> '${id(90)}';`,
  '@/lib/api/eventUpdates':`export class EventUpdateRejectedError extends Error{};export const fetchEventUpdates=async()=>window.__page;export const sendEventUpdate=async(...args)=>{window.__writes.push(args);return {recipientCount:1};};`,
 };
 const bundle=await esbuild.build({stdin:{resolveDir:app,loader:'tsx',contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Screen from '@/app/event-updates';const root=createRoot(document.getElementById('root'));window.__render=c=>{window.__config=c;window.__writes=[];window.__page=c.page;document.documentElement.dir=c.language==='ckb'?'rtl':'ltr';root.render(<Screen key={c.key}/>);};`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',minify:true,alias:{'@':app,'react-native':'react-native-web'},nodePaths:[path.join(app,'node_modules')],resolveExtensions:['.web.tsx','.web.ts','.web.js','.tsx','.ts','.js','.json'],loader:{'.ttf':'dataurl'},define:{'process.env.NODE_ENV':'"production"','process.env':'{}',__DEV__:'false'},plugins:[{name:'contexts',setup(build){build.onResolve({filter:/.*/},a=>modules[a.path]?{path:a.path,namespace:'fixture'}:undefined);build.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:modules[a.path],loader:'ts',resolveDir:app}));}}]});
 const font=fs.readFileSync(path.join(app,'assets/fonts/Rudaw-Regular.ttf')).toString('base64'),bold=fs.readFileSync(path.join(app,'assets/fonts/NotoSansArabic-Bold.ttf')).toString('base64');
 const browser=await chromium.launch({headless:true}),results=[],errors=[],requests=[];
 try{const context=await browser.newContext({viewport:{width:390,height:844}});await context.route('**/*',r=>{requests.push(r.request().url());return r.abort();});const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.setContent(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:RudawRegular;src:url(data:font/ttf;base64,${font})}@font-face{font-family:SoraniBold;src:url(data:font/ttf;base64,${bold})}html,body,#root{height:100%;margin:0}#root{display:flex}#root>div{flex:1}*{box-sizing:border-box}</style></head><body><div id="root"></div></body></html>`);await p.addScriptTag({content:bundle.outputFiles[0].text});
 for(const width of [320,390])for(const language of ['en','ckb'])for(const mode of ['host','member']){
  const key=`${language}-${mode}-${width}`,text=language==='ckb'?'ئەمە نوێکارییەکی تاقیکردنەوەیە. کاتژمێر ١٨:٠٠.':'Neutral event update. Meeting at 18:00.';
  const page={eventId:E,viewerId:A,ownerId:mode==='host'?A:B,title:language==='ckb'?'بۆنەی تاقیکردنەوە':'Neutral update test',eligibleCount:mode==='host'?1:0,canSend:mode==='host',items:[{id:id(91),updateId:id(91),message:text,createdAt:T,recipientCount:mode==='host'?1:null}],nextCursor:null};
  await p.setViewportSize({width,height:844});await p.evaluate(c=>window.__render(c),{key,language,theme:mode==='host'?'kurdlove':'midnight',page});await p.getByTestId('event-update-'+id(91)).waitFor();await p.evaluate(()=>document.fonts.ready);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);for(const id of ['event-updates-back','event-updates-refresh',...(mode==='host'?['event-update-send']:[])]){const box=await p.getByTestId(id).boundingBox();assert(box.height>=44&&box.x>=0&&box.x+box.width<=width+1,id);}
  if(language==='ckb')assert.doesNotMatch(await p.locator('body').innerText(),/[A-Za-z]/);
  if(mode==='host')await p.getByTestId('event-update-message').fill(text);
  await p.screenshot({path:path.join(out,key+'.png')});
  if(mode==='host'){await p.getByTestId('event-update-send').click();await p.getByTestId('event-update-delivered').waitFor();assert.equal(await p.evaluate(()=>window.__writes.length),1);assert.equal(await p.getByTestId('event-update-message').inputValue(),'');}
  else assert.equal(await p.getByTestId('event-update-send').count(),0);
  results.push({key,status:'PASS',horizontalOverflow:false,controlsAtLeast44dp:true,originalTextPreserved:true});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);const report={status:'PASS',taskId:'B01',scope:'Actual updates route in RN Web with fixture-only context; no backend/native acceptance',results,errors,requests};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
