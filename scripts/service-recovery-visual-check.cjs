const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {main}=require('./local-event-publication-visual-check.cjs');
main({output:'service-recovery',realModules:['@/components/LocalEventRecoveryGate'],mocks:{
 'expo-crypto':`export const CryptoDigestAlgorithm={SHA256:'SHA-256'};export const digestStringAsync=async()=>{throw Error('Unexpected digest');};export const randomUUID=()=>crypto.randomUUID();`,
 '@/lib/events/localEventRecovery':`export class InvalidLocalEventRecoveryError extends Error{};export class LocalEventRecoveryAccessError extends Error{};export const readLocalEventRecovery=async()=>null;export const clearLocalEventRecovery=async()=>{};`,
 '@/lib/events/localEventCover':`export const cleanupLocalEventCovers=async()=>{};`,
 '@/lib/ui/alerts':`export const showAppAlert=(...args)=>window.__alerts.push(args);export const confirmAppAction=(...args)=>{window.__confirmations.push(args.slice(0,3));window.__confirm=args[3];};`,
 '@/lib/routing/navigation':`export const goBackOrReplace=path=>window.__back.push(path);`,
},entry:`
 import React from 'react';import {createRoot} from 'react-dom/client';import {EventRecoveryGate} from '@/components/LocalEventRecoveryGate';import {themes} from '@/constants/colors';
 const root=createRoot(document.getElementById('root'));let revision=0;
 const record={name:'Neutral service fixture'};
 const store={kind:'service',namespace:'live-service-recovery',title:r=>r.name,read:async()=>{window.__reads++;if(window.__mode==='error')throw Error('Private test detail');if(window.__mode==='help')throw Object.assign(Error('Private test detail'),{help:true});return record;},clear:async()=>{window.__clears++;if(window.__clearFails)throw Error('Private test detail');},needsHelp:e=>e.help===true};
 window.__render=config=>{window.__state=config;window.__mode=config.mode;window.__reads=0;window.__clears=0;window.__alerts=[];window.__confirmations=[];window.__back=[];window.__clearFails=false;window.__confirm=null;
 document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
 root.render(<React.StrictMode><EventRecoveryGate key={++revision} ownerId='fixture-owner' store={store}>{r=><div data-testid='recovered-form'>{r?.name??'New draft'}</div>}</EventRecoveryGate></React.StrictMode>);};
 `,run:async({page,output})=>{
 const cases=[];
 for(const width of [320,390])for(const language of ['en','ckb'])for(const theme of ['kurdlove','midnight']){
  const config={width,language,theme,mode:'choice'},id=`${language}-${theme}-${width}`;await page.setViewportSize({width,height:844});await page.evaluate(c=>window.__render(c),config);await page.getByTestId('recovered-form').waitFor({state:'detached'});await page.getByTestId('event-recovery-resume').waitFor();
  assert.equal(await page.getByTestId('service-recovery-gate').count(),1);assert.equal(await page.getByTestId('recovered-form').count(),0);assert.equal(await page.evaluate(()=>window.__clears),0);
  const geometry=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('[role=button]')].map(e=>({height:e.getBoundingClientRect().height,width:e.getBoundingClientRect().width}))}));
  assert(geometry.scroll<=geometry.width);assert(geometry.buttons.every(b=>b.height>=44));const text=await page.locator('body').innerText();assert(text.includes('Neutral service fixture'));if(language==='ckb'){assert(!text.includes('Unfinished service'));assert(/[\u0600-\u06ff]/.test(text));}
  await page.screenshot({path:path.join(output,id+'.png'),fullPage:true});await page.getByTestId('event-recovery-resume').click();assert.equal(await page.getByTestId('recovered-form').innerText(),'Neutral service fixture');assert.equal(await page.evaluate(()=>window.__clears),0);
  cases.push({id,status:'PASS',geometry});
 }
 for(const mode of ['error','help']){await page.evaluate(mode=>window.__render({language:'en',theme:'kurdlove',mode}),mode);await page.getByTestId('event-recovery-resume').waitFor();assert.equal(await page.getByTestId('event-recovery-discard').count(),0);assert(!(await page.locator('body').innerText()).includes('Private test detail'));await page.evaluate(()=>window.__mode='choice');await page.getByTestId('event-recovery-resume').click();await page.getByTestId('event-recovery-discard').waitFor();}
 await page.getByTestId('event-recovery-discard').click();assert.equal(await page.evaluate(()=>window.__clears),0);assert.match(await page.evaluate(()=>window.__confirmations[0][1]),/already created will not be deleted/);
 await page.evaluate(()=>{window.__clearFails=true;window.__confirm();});await page.waitForFunction(()=>window.__alerts.length===1);assert.equal(await page.getByTestId('service-recovery-gate').count(),1);
 await page.evaluate(()=>window.__clearFails=false);await page.getByTestId('event-recovery-discard').click();await page.evaluate(()=>window.__confirm());await page.getByTestId('recovered-form').waitFor();assert.equal(await page.getByTestId('recovered-form').innerText(),'New draft');
 await page.evaluate(()=>window.__render({language:'en',theme:'kurdlove',mode:'choice'}));await page.getByTestId('event-recovery-back').click();assert.deepEqual(await page.evaluate(()=>window.__back),['/my-services']);
 const report={at:new Date().toISOString(),taskId:'B01',status:'PASS',cases,readOnlyResume:true,discardRequiresConfirmation:true,errorDoesNotExposePrivateDetail:true,localBrowserOnly:true};fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,cases:cases.length}));
}}).catch(e=>{console.error(e);process.exitCode=1;});
