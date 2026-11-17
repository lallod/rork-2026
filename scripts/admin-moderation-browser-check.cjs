const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const crypto=require('node:crypto');
const esbuild=require('esbuild');
const {chromium}=require(require.resolve('playwright',{paths:[path.resolve('rork-2026-main/expo')]}));
const root=path.resolve(__dirname,'..');
const output=path.join(root,'docs/verification/c03-moderation-protocol-2026-10-09');
const hook=path.join(root,'apps/web/app/admin/useModerationActions').replaceAll('\\','/');
const entry=`
import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{useModerationActions}from'${hook}';
const actor='00000000-0000-4000-8000-000000000001',target='00000000-0000-4000-8000-000000000010';
window.fixture={mode:'normal',calls:[],refreshes:0};
const transport={auth:{getSession:async()=>({data:{session:{user:{id:actor},access_token:'fixture'}},error:null})},functions:{invoke:async(name,{body})=>{
 window.fixture.calls.push({name,body:JSON.parse(JSON.stringify(body))});
 if(body.phase==='prepare'){
  if(window.fixture.mode==='slow-prepare')await new Promise(resolve=>{window.fixture.release=resolve});
  if(window.fixture.mode==='deny')return{error:{context:Response.json({code:'C03_DENIED'},{status:403})}};
  return{data:{data:{format:'kurdlove.moderation-preparation.v1',operation:'content',version:'a'.repeat(64),currentStatus:'approved',targetStatus:'approved'}},error:null};
 }
 if(window.fixture.mode==='conflict')return{error:{context:Response.json({code:'C03_STATE_CONFLICT'},{status:409})}};
 const saved=JSON.parse(localStorage.getItem('fixture-receipts')||'{}');
 if(!saved[body.requestId])saved[body.requestId]={format:'kurdlove.moderation-receipt.v1',operation:'content',requestId:body.requestId,expectedVersion:body.expectedVersion,result:{status:'hidden'}};
 localStorage.setItem('fixture-receipts',JSON.stringify(saved));
 if(window.fixture.mode==='slow-write')await new Promise(resolve=>{window.fixture.release=resolve});
 if(window.fixture.mode==='lost')throw new Error('reply lost after commit');
 return{data:{data:saved[body.requestId]},error:null};
}}};
function App(){const[scope,setScope]=useState('admin:content'),[account,setAccount]=useState(actor),[mounted,setMounted]=useState(true);window.fixture.setScope=setScope;window.fixture.setAccount=setAccount;window.fixture.setMounted=setMounted;
return <main><h1>Moderation review</h1>{mounted?<Panel scope={scope} account={account}/>:<p>Signed out</p>}</main>;}
function Panel({scope,account}){
 const{run,dialog,notice}=useModerationActions(scope,transport,account,async()=>{window.fixture.refreshes++;if(window.fixture.mode==='refresh-error')throw Error('read error')},()=>{window.fixture.needsReview=true});
 const act=(id=target)=>run('content',{targetType:'post',targetId:id,status:'hidden'},{title:'Review content action',target:'Type: post\\nID: '+id+'\\nNew status: hidden',consequence:"This changes the selected item's moderation status and may change its visibility in the app.",confirmLabel:'Change content status'});
 return <><button onClick={()=>act()}>Review post</button><button onClick={()=>{act();act('00000000-0000-4000-8000-000000000011')}}>Two clicks</button>{notice}{dialog}</>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);`;
async function main(){
 const build=await esbuild.build({stdin:{contents:entry,resolveDir:path.join(root,'apps/web'),loader:'tsx'},bundle:true,write:false,outdir:'out',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://fixture.invalid"'},loader:{'.css':'local-css'}});
 const files=new Map(build.outputFiles.map(f=>['/'+path.basename(f.path),f.contents]));
 const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/stdin.css"><style>body{margin:0;font:14px/1.5 system-ui;background:#f3f5f7;color:#19212b}main{padding:16px;max-width:1000px;margin:auto}h1{font-size:22px}button{min-height:44px;margin:4px;font:inherit}html[data-admin-appearance=dark] body{background:#151920;color:#f2f4f8}</style></head><body><div id="root"></div><script src="/stdin.js"></script></body></html>';
 const server=http.createServer((req,res)=>{const body=req.url==='/'?html:files.get(req.url);res.writeHead(body?200:404,{'Content-Type':req.url==='/'?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'"});res.end(body||'Not found')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port;
 let browser;const results=[],screens=[],errors=[];
 try{
  browser=await chromium.launch({headless:true});const context=await browser.newContext();const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const reset=async()=>{await page.goto(url);await page.evaluate(()=>localStorage.clear());await page.reload();await page.getByRole('button',{name:'Review post',exact:true}).waitFor();};
  const counts=()=>page.evaluate(()=>({prepare:window.fixture.calls.filter(x=>x.body.phase==='prepare').length,execute:window.fixture.calls.filter(x=>x.body.phase==='execute').length,receipts:Object.keys(JSON.parse(localStorage.getItem('fixture-receipts')||'{}')).length}));
  const test=async(name,fn)=>{await reset();try{await fn();results.push({name,status:'PASS'})}catch(e){results.push({name,status:'FAIL',detail:e.message})}console.log(results.at(-1).status+' '+name)};
  const open=()=>page.getByRole('button',{name:'Review post',exact:true}).click();
  const confirm=()=>page.getByRole('button',{name:'Change content status',exact:true}).click();
  await test('fresh state is shown before confirmation; Cancel keeps zero writes and restores focus',async()=>{
   await open();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/Current status: approved/);assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Cancel');assert.equal((await counts()).execute,0);await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal((await counts()).execute,0);assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Review post');
  });
  await test('confirmation writes once and Escape cancels',async()=>{await open();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');assert.equal((await counts()).execute,0);await open();await confirm();await page.getByText('Action confirmed.',{exact:true}).waitFor();assert.equal((await counts()).receipts,1);});
  await test('overlapping clicks cannot replace the first reviewed target',async()=>{await page.getByRole('button',{name:'Two clicks',exact:true}).click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/000000000010/);assert.doesNotMatch(await page.getByRole('dialog').innerText(),/000000000011/);assert.equal((await counts()).prepare,1);await confirm();assert.equal((await counts()).execute,1);});
  await test('lost reply survives reload; retry Cancel sends nothing; explicit retry uses original ID',async()=>{
   await page.evaluate(()=>window.fixture.mode='lost');await open();await confirm();await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();const original=await page.evaluate(()=>window.fixture.calls.find(x=>x.body.phase==='execute').body.requestId);await page.reload();await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();assert.equal((await counts()).execute,0);
   await page.getByRole('button',{name:'Retry same action',exact:true}).click();await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal((await counts()).execute,0);
   await page.getByRole('button',{name:'Retry same action',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Retry same action',exact:true}).click();await page.getByText('Action confirmed.',{exact:true}).waitFor();assert.equal((await counts()).receipts,1);assert.equal(await page.evaluate(()=>window.fixture.calls[0].body.requestId),original);assert.equal(await page.getByRole('button',{name:'Retry same action',exact:true}).count(),0);
  });
  await test('stale review stops; another click fetches a new review without automatic write',async()=>{await page.evaluate(()=>window.fixture.mode='conflict');await open();await confirm();await page.getByText(/item changed after review/).waitFor();assert.equal((await counts()).receipts,0);assert.equal(await page.getByRole('button',{name:'Retry same action',exact:true}).count(),0);await open();await page.getByRole('dialog').waitFor();assert.equal((await counts()).prepare,2);assert.equal((await counts()).execute,1);});
  for(const phase of ['prepare','dialog','write'])await test(`context change during ${phase} cancels old scope and preserves uncertain write`,async()=>{
   if(phase!=='dialog')await page.evaluate(p=>window.fixture.mode='slow-'+p,phase);await open();
   if(phase!=='prepare')await page.getByRole('dialog').waitFor();if(phase==='write')await confirm();
   await page.evaluate(()=>window.fixture.setScope('admin:another-section'));await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
   if(phase!=='dialog')await page.evaluate(()=>window.fixture.release?.());
   if(phase==='write'){await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();assert.equal((await counts()).receipts,1);}else assert.equal((await counts()).execute,0);
  });
  await test('pending action is hidden from another account and returns for its owner',async()=>{await page.evaluate(()=>window.fixture.mode='lost');await open();await confirm();await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();await page.evaluate(()=>{window.fixture.setAccount('another-account');window.fixture.setScope('another-account:content')});await page.waitForFunction(()=>!document.body.textContent.includes('Pending content action'));await page.evaluate(()=>{window.fixture.setAccount('00000000-0000-4000-8000-000000000001');window.fixture.setScope('owner:content')});await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();assert.equal((await counts()).execute,1);});
  await test('read denial never opens confirmation or sends a write',async()=>{await page.evaluate(()=>window.fixture.mode='deny');await open();await page.getByText(/Administrator access could not/).waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.equal((await counts()).execute,0);});
  fs.mkdirSync(output,{recursive:true});
  for(const [width,height,appearance]of [[320,780,'light'],[390,844,'dark'],[1440,1000,'light']])await test(`layout ${width} ${appearance}: dialog/pending controls fit and meet 44px`,async()=>{
   await page.setViewportSize({width,height});await page.evaluate(value=>document.documentElement.dataset.adminAppearance=value,appearance);await open();await page.getByRole('dialog').waitFor();
   const fits=await page.getByRole('dialog').evaluate(node=>({width:node.getBoundingClientRect().width,scroll:node.scrollWidth,client:node.clientWidth,buttons:[...node.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height)}));assert.ok(fits.scroll<=fits.client+1);assert.ok(fits.width<=width);assert.ok(fits.buttons.every(n=>n>=44));
   for(const state of ['review','pending']){if(state==='pending'){await page.evaluate(()=>window.fixture.mode='lost');await confirm();await page.getByRole('button',{name:'Retry same action',exact:true}).waitFor();assert.ok(await page.getByRole('button',{name:'Retry same action',exact:true}).evaluate(b=>b.getBoundingClientRect().height>=44));}const filename=`${width}-${appearance}-${state}.png`;await page.screenshot({path:path.join(output,filename),fullPage:true});screens.push(filename);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
  });
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
 const sources=['apps/web/app/admin/moderationClient.ts','apps/web/app/admin/useModerationActions.tsx','apps/web/app/admin/ModerationConfirmation.tsx','apps/web/app/admin/ModerationConfirmation.module.css'];
 const result={scope:'Actual React hook, confirmation and client in isolated browser; local deterministic SDK, no Supabase accounts or network. Not full hosted admin or physical-device acceptance.',passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,results,screens,sources:sources.map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}))};
 if(process.argv.includes('--record'))fs.writeFileSync(path.join(output,'browser.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));if(result.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
