const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const crypto=require('node:crypto');
const esbuild=require('esbuild');
const {chromium}=require(require.resolve('playwright',{paths:[path.resolve('rork-2026-main/expo')]}));
const root=path.resolve(__dirname,'..');
const out=path.join(root,'docs/verification/rea-admin-edit-2026-10-22/browser');
const hook=path.join(root,'apps/web/app/admin/useDataEdits').replaceAll('\\','/');
const entry=`
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{useDataEdits}from'${hook}';
const actor='00000000-0000-4000-8000-000000000001';window.fixture={mode:'normal',calls:[],refreshes:0,confirmed:0};
const transport={auth:{getSession:async()=>({data:{session:{user:{id:actor},access_token:'fixture'}},error:null})},functions:{invoke:async(name,{body})=>{
 window.fixture.calls.push({name,body});if(window.fixture.mode==='deny')return{data:null,error:{context:Response.json({code:'C03_EDIT_DENIED'},{status:403})}};
 const saved=JSON.parse(localStorage.getItem('fixture-receipts')||'{}');
 if(!saved[body.requestId])saved[body.requestId]={format:'kurdlove.data-edit-receipt.v1',operation:name.includes('upsert')?'master':name.includes('profile')?'profile':'content',requestId:body.requestId,outcome:body.phase==='execute'?'applied':'not_applied',result:body.phase==='execute'?{saved:true,id:actor}:null};
 localStorage.setItem('fixture-receipts',JSON.stringify(saved));
 if(window.fixture.mode==='slow')await new Promise(resolve=>window.fixture.release=resolve);
 if(window.fixture.mode==='lost')throw new Error('lost after commit');
 return{data:{data:saved[body.requestId]},error:null};
}}};
function App(){const[account,setAccount]=useState(actor);window.fixture.setAccount=setAccount;
 const{run,notice}=useDataEdits(account,transport,account,async()=>{window.fixture.refreshes++;if(window.fixture.mode==='refresh-error')throw Error('read failure');});
 const save=async()=>{if(await run('master',{table:'event_categories',id:null,values:{label:'Private edited value'}}))window.fixture.confirmed++;};
 return <main><h1>Editor fixture</h1><button onClick={save}>Save category</button><button onClick={()=>{save();save();}}>Double save</button>{notice}</main>;
}createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);`;
async function main(){
 assert.equal(fs.existsSync(path.join(out,'result.json')),false,'Preserve the recorded browser result');
 const build=await esbuild.build({stdin:{contents:entry,resolveDir:path.join(root,'apps/web'),loader:'tsx'},bundle:true,write:false,outdir:'out',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://fixture.invalid"'},loader:{'.css':'local-css'}});
 const files=new Map(build.outputFiles.map(f=>['/'+path.basename(f.path),f.contents]));
 const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/stdin.css"><style>body{margin:0;font:14px/1.5 system-ui;background:#f3f5f7;color:#19212b}main{padding:16px;max-width:920px;margin:auto}h1{font-size:22px}button{min-height:44px;margin:4px;font:inherit}html[data-admin-appearance=dark] body{background:#151920;color:#f2f4f8}</style></head><body><div id="root"></div><script src="/stdin.js"></script></body></html>';
 const server=http.createServer((req,res)=>{const body=req.url==='/'?html:files.get(req.url);res.writeHead(body?200:404,{'Content-Type':req.url==='/'?'text/html':req.url.endsWith('.css')?'text/css':'text/javascript','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'"});res.end(body||'Not found');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}`;
 const results=[],screens=[],errors=[];let browser;
 try{
  browser=await chromium.launch({headless:true});const context=await browser.newContext();const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const reset=async()=>{await page.goto(url);await page.evaluate(()=>localStorage.clear());await page.reload();await page.getByRole('button',{name:'Save category',exact:true}).waitFor();};
  const test=async(name,fn)=>{await reset();try{await fn();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.message});}console.log(results.at(-1).status+' '+name);};
  const save=()=>page.getByRole('button',{name:'Save category',exact:true}).click();
  const pending=()=>page.getByRole('button',{name:'Check save result',exact:true});
  await test('successful save is confirmed once',async()=>{await save();await page.waitForFunction(()=>window.fixture.confirmed===1);assert.equal(await pending().count(),0);assert.equal(await page.evaluate(()=>window.fixture.calls.length),1);});
  await test('lost response persists opaque ID across reload; no edited values retained',async()=>{
   await page.evaluate(()=>window.fixture.mode='lost');await save();await pending().waitFor();const rid=await page.evaluate(()=>window.fixture.calls[0].body.requestId);
   const entries=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('kurdlove.data-edit.')).map(k=>localStorage.getItem(k)));assert.equal(entries.length,1);assert.doesNotMatch(entries[0],/Private edited value|values|fixture-token/);
   await page.reload();await pending().waitFor();await save();assert.equal(await page.evaluate(()=>window.fixture.calls.length),0);
   await pending().click();await page.getByText('Save confirmed.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.fixture.calls[0].body.requestId),rid);assert.deepEqual(await page.evaluate(()=>Object.keys(window.fixture.calls[0].body).sort()),['phase','requestId']);assert.equal(await pending().count(),0);assert.equal(await page.evaluate(()=>window.fixture.refreshes),1);
  });
  await test('double click and slow response keep one save ID',async()=>{
   await page.evaluate(()=>window.fixture.mode='slow');await page.getByRole('button',{name:'Double save',exact:true}).click();await page.waitForFunction(()=>typeof window.fixture.release==='function');assert.equal(await page.evaluate(()=>window.fixture.calls.length),1);await page.evaluate(()=>window.fixture.release());await page.waitForFunction(()=>window.fixture.confirmed===1);
  });
  await test('access denial preserves pending receipt without false confirmation',async()=>{
   await page.evaluate(()=>window.fixture.mode='deny');await save();await page.getByText(/Administrator access could not/).waitFor();assert.equal(await pending().count(),1);assert.equal(await page.evaluate(()=>window.fixture.confirmed),0);
  });
  await test('pending receipt hidden from another account and restored for its owner',async()=>{
   await page.evaluate(()=>window.fixture.mode='lost');await save();await pending().waitFor();await page.evaluate(()=>window.fixture.setAccount('00000000-0000-4000-8000-000000000002'));await pending().waitFor({state:'detached'});
   await page.evaluate(()=>window.fixture.setAccount('00000000-0000-4000-8000-000000000001'));await pending().waitFor();assert.equal(await page.evaluate(()=>window.fixture.calls.length),1);
  });
  await test('refresh failure after confirmed result does not leave a duplicate retry',async()=>{
   await page.evaluate(()=>window.fixture.mode='lost');await save();await pending().waitFor();await page.evaluate(()=>window.fixture.mode='refresh-error');await pending().click();await page.getByText(/Save confirmed, but the view/).waitFor();assert.equal(await pending().count(),0);
  });
  fs.mkdirSync(out,{recursive:true});
  for(const [width,height,appearance]of [[320,780,'light'],[390,844,'dark'],[1440,1000,'light']])await test(`pending receipt layout ${width} ${appearance}`,async()=>{
   await page.setViewportSize({width,height});await page.evaluate(value=>{document.documentElement.dataset.adminAppearance=value;window.fixture.mode='lost';},appearance);await save();await pending().waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.ok(await pending().evaluate(node=>node.getBoundingClientRect().height>=44));await pending().focus();assert.equal(await pending().evaluate(node=>node===document.activeElement),true);
   const file=`${width}-${appearance}.png`;await page.screenshot({path:path.join(out,file),fullPage:true});screens.push(file);
  });
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
 const sourceFiles=['apps/web/app/admin/dataEditClient.ts','apps/web/app/admin/useDataEdits.tsx','apps/web/app/admin/ModerationConfirmation.module.css','apps/web/app/admin/page.tsx','scripts/admin-data-edit-browser-check.cjs'];
 const result={taskId:'C03',observedAt:new Date().toISOString(),passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results,screens,
  scope:'Actual React hook/client in isolated Chromium with deterministic synthetic transport and no external network. Three viewports; not full hosted admin or native mobile acceptance.',
  sources:sourceFiles.map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}))};
 if(process.argv.includes('--record'))fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({passed:result.passed,failed:result.failed}));if(result.failed)process.exitCode=1;
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
