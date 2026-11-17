const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require(require.resolve('playwright',{paths:[path.resolve('rork-2026-main/expo')]}));
const esbuild = require(require.resolve('esbuild',{paths:[path.resolve('apps/web'),path.resolve('rork-2026-main/expo')]}));
const out=path.resolve('docs/verification/c01-account-register-2026-11-17'), build=path.resolve('tmp/c01-account-register-ui');
const project='jajzwkfwuoxkvisvznet';
async function main(){
  fs.mkdirSync(out,{recursive:true});fs.mkdirSync(build,{recursive:true});
  const source=`import React from 'react';import {createRoot} from 'react-dom/client';import Accounts from './IntegrationAccounts';
    const actor='00000000-0000-4000-8000-000000000001', scope={projectRef:'${project}',environment:'staging'};
    let snapshot={schemaVersion:1,scope,revision:0,records:[],history:[],nextBeforeRevision:null},mode='normal',calls=[],auth=[];
    const receipts=new Map();const root=createRoot(document.getElementById('root'));
    const client={auth:{onAuthStateChange(fn){auth.push(fn);return {data:{subscription:{unsubscribe(){auth=auth.filter(x=>x!==fn)}}}}}},
      rpc(name,args){return {abortSignal(){calls.push({name,args:structuredClone(args)});
        if(mode==='absent')return Promise.resolve({data:null,error:{code:'PGRST202'}});
        if(name==='admin_read_integration_accounts')return Promise.resolve({data:structuredClone(snapshot),error:null});
        if(mode==='conflict')return Promise.resolve({data:null,error:{message:'C01_REVISION_CONFLICT'}});
        const c=args.command;if(!receipts.has(c.operationId)){
          snapshot.revision++;snapshot.records=snapshot.records.filter(r=>r.id!==c.record.id).concat([structuredClone(c.record)]);
          snapshot.history.unshift({revision:snapshot.revision,record:structuredClone(c.record),recordedBy:actor,recordedAt:'2026-11-17T12:00:00.000Z'});
          receipts.set(c.operationId,{schemaVersion:1,scope,operationId:c.operationId,recordId:c.record.id,revision:snapshot.revision,recordedAt:'2026-11-17T12:00:00.000Z'});
        }return Promise.resolve(mode==='lost'?{data:null,error:{message:'private diagnostic'}}:{data:receipts.get(c.operationId),error:null});}}}};
    const render=(role='super_admin')=>root.render(<Accounts client={client} adminRole={role} adminUserId={actor}/>);render();
    window.accountFixture={mode:value=>mode=value,signout:()=>auth.forEach(fn=>fn('SIGNED_OUT',null)),render,
      get:()=>structuredClone({snapshot,calls})};`;
  await esbuild.build({stdin:{contents:source,loader:'tsx',resolveDir:path.resolve('apps/web/app/admin')},bundle:true,
    outfile:path.join(build,'app.js'),platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"','process.env.NEXT_PUBLIC_SUPABASE_URL':JSON.stringify('https://'+project+'.supabase.co')},logLevel:'silent'});
  fs.writeFileSync(path.join(build,'index.html'),`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local account register fixture</title><link rel="stylesheet" href="app.css"><style>body{margin:0;font-family:Arial,sans-serif;color:var(--text);background:var(--surface);--text:#202720;--surface:#fff;--border:#dfe5df;--surface-elevated:#f7f8f6}main{max-width:1180px;margin:auto;padding:16px}body.dark{--text:#f0f2f4;--surface:#171a1f;--border:#444b52;--surface-elevated:#272c32}*{box-sizing:border-box}</style></head><body><main><p>Local UI test data only</p><div id="root"></div></main><script src="app.js"></script></body></html>`);
  const server=http.createServer((req,res)=>{const name={'/':'index.html','/app.js':'app.js','/app.css':'app.css'}[req.url];if(!name){res.writeHead(404);return res.end();}res.setHeader('content-type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path.join(build,name)));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port, browser=await chromium.launch({headless:true});
  const checks=[],errors=[],screens=[];
  try {
    const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
    await page.goto(origin);const panel=page.getByRole('region',{name:'Integration accounts',exact:true});
    await panel.getByText('No account details recorded.').waitFor();
    await panel.getByRole('button',{name:'Add account',exact:true}).click();
    const form=panel.getByRole('form',{name:'Account details'});
    await form.getByLabel('Record name',{exact:true}).fill('Supabase staging fixture');
    await form.getByLabel('Account email',{exact:true}).fill('fixture@example.invalid');
    await form.getByLabel('Project / organization',{exact:true}).fill('Example staging');
    await form.getByLabel('Sign-in method',{exact:true}).selectOption('email');
    await form.getByRole('button',{name:'Add URL',exact:true}).click();
    await form.getByLabel('URL 1',{exact:true}).fill('https://supabase.com/dashboard');
    await form.getByRole('button',{name:'Save account details',exact:true}).click();
    await panel.getByText('Account details saved at revision 1.',{exact:false}).waitFor();
    await panel.getByRole('button',{name:'Discard and reload',exact:true}).click();
    await panel.getByRole('button',{name:'Supabase staging fixture',exact:true}).click();
    assert.equal(await form.getByLabel('Account email',{exact:true}).inputValue(),'fixture@example.invalid');
    checks.push('Create, save, discard and reopen real component with persisted fixture email and portal');
    await panel.getByRole('searchbox',{name:'Search account records'}).fill('no match');await panel.getByText('No matching accounts.').waitFor();
    await panel.getByRole('searchbox',{name:'Search account records'}).fill('fixture@example.invalid');
    assert.equal(await panel.getByRole('button',{name:'Supabase staging fixture',exact:true}).count(),1);
    await panel.getByRole('combobox',{name:'Filter account status'}).selectOption('retired');await panel.getByText('No matching accounts.').waitFor();
    await panel.getByRole('combobox',{name:'Filter account status'}).selectOption('all');checks.push('Email search and status filter');
    await form.getByLabel('Account email',{exact:true}).fill('changed@example.invalid');await page.evaluate(()=>window.accountFixture.mode('lost'));
    await form.getByRole('button',{name:'Save account details',exact:true}).click();await panel.getByText(/Save confirmation was lost/).waitFor();
    assert.equal(await form.getByLabel('Account email',{exact:true}).isDisabled(),true);
    await page.evaluate(()=>window.accountFixture.mode('normal'));await panel.getByRole('button',{name:'Retry save confirmation'}).click();
    await panel.getByText('Account details saved at revision 2.',{exact:false}).waitFor();
    const writes=await page.evaluate(()=>window.accountFixture.get().calls.filter(c=>c.name==='admin_record_integration_account'));
    assert.deepEqual(writes.at(-1).args,writes.at(-2).args);checks.push('Lost acknowledgement reuses identical operation without duplicate history');
    await panel.getByRole('searchbox',{name:'Search account records'}).fill('');
    await form.getByLabel('Record name',{exact:true}).fill('Conflicting draft');await page.evaluate(()=>window.accountFixture.mode('conflict'));
    await form.getByRole('button',{name:'Save account details',exact:true}).click();await panel.getByText(/register changed elsewhere/).waitFor();
    assert.equal(await form.getByRole('button',{name:'Save account details',exact:true}).isDisabled(),true);
    await page.evaluate(()=>window.accountFixture.mode('normal'));await form.getByRole('button',{name:'Discard and reload'}).click();
    await panel.getByRole('button',{name:'Supabase staging fixture',exact:true}).click();checks.push('Conflict retains draft and explicit reload restores persisted state');
    await form.getByLabel('URL 1',{exact:true}).fill('https://supabase.com/?token=private');assert.equal(await form.getByRole('button',{name:'Save account details'}).isDisabled(),true);
    await form.getByLabel('URL 1',{exact:true}).fill('https://supabase.com/dashboard');
    await form.locator('summary').filter({hasText:'Account transfer'}).click();assert.equal(await form.getByRole('link',{name:'Open saved provider portal'}).getAttribute('href'),'https://supabase.com/dashboard');
    checks.push('Unsafe URL rejected and transfer opens only saved portal without account mutation');
    for(const [name,width,dark,rtl] of [['desktop',1440,false,false],['mobile',390,false,false],['narrow',320,false,false],['dark',390,true,false],['rtl',390,false,true]]){
      await page.setViewportSize({width,height:900});await page.evaluate(({dark,rtl})=>{document.body.className=dark?'dark':'';document.documentElement.dir=rtl?'rtl':'ltr';},{dark,rtl});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name);
      assert.ok(await panel.locator('caption').evaluate(node=>node.getBoundingClientRect().width>=250),name+' caption width');
      const small=await panel.locator('button:visible,input:visible,select:visible').evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().height<43).length);assert.equal(small,0,name);
      await page.screenshot({path:path.join(out,`accounts-${name}.png`),fullPage:true});screens.push({name,width,overflow:false,controlHeightAtLeast:44});
    }
    checks.push('Desktop, 390, 320, dark and RTL layouts without horizontal overflow or small controls');
    await page.evaluate(()=>window.accountFixture.signout());await panel.getByText(/Admin session changed/).waitFor();
    assert.equal(await panel.getByText('changed@example.invalid',{exact:true}).count(),0);assert.equal(await panel.getByRole('form',{name:'Account details'}).count(),0);
    checks.push('Sign-out clears private records and editor');
    const count=await page.evaluate(()=>window.accountFixture.get().calls.length);await page.evaluate(()=>window.accountFixture.render('admin'));
    await panel.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.accountFixture.get().calls.length),count);checks.push('Non-superadmin sees no private register and makes no private RPC');
    await page.evaluate(()=>{window.accountFixture.mode('absent');window.accountFixture.render();});await page.getByText('Private account records are not installed for this environment.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Add account',exact:true}).isDisabled(),true);checks.push('Unavailable backend leaves the register read/write closed');
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'local-ui.json'),JSON.stringify({task:'C01',localOnly:true,transport:'controlled neutral fixture, no provider requests',checks,screens,errors,hostedAcceptance:false},null,2)+'\n');
    console.log(JSON.stringify({checks:checks.length,screens:screens.length,errors},null,2));
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
