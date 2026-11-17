const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const file='apps/web/app/admin/moderationClient.ts';
const api=loadSource(file,{globals:{Error,URL,Response,AbortController,setTimeout,clearTimeout,crypto}});
const actor='00000000-0000-4000-8000-000000000001',target='00000000-0000-4000-8000-000000000002';
const command={targetType:'post',targetId:target,status:'hidden'};
const prepared={format:'kurdlove.moderation-preparation.v1',operation:'content',version:'a'.repeat(64),currentStatus:'approved',targetStatus:'approved'};
function storage(){const map=new Map();return {get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};}
function fixture(journal=storage(),options={}){
  const calls=[];let user=actor,mode='success';
  const transport={auth:{getSession:async()=>({data:{session:{user:{id:user},access_token:'isolated-token'}},error:null})},functions:{invoke:async(name,args)=>{
    calls.push({name,...args});const body=args.body;
    if(mode==='hang')return new Promise(()=>{});
    if(mode==='throw')throw new Error('network');
    if(mode==='malformed')return {data:{data:{operation:'wrong'}},error:null};
    if(mode.startsWith('C03_'))return {data:null,error:{context:Response.json({code:mode},{status:409})}};
    if(body.phase==='prepare')return {data:{data:prepared},error:null};
    return {data:{data:{format:'kurdlove.moderation-receipt.v1',operation:'content',requestId:body.requestId,expectedVersion:body.expectedVersion,result:{ok:true}}},error:null};
  }}};
  return {calls,journal,transport,client:api.createModerationClient(transport,options.actor??actor,journal,options.url??'https://fixture.invalid',options.timeout??1000),setMode:value=>{mode=value;},setUser:value=>{user=value;}};
}
const results=[];
async function test(name,fn){try{await fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',detail:e.message});}}
async function main(){
  await test('prepare has no saved intent; execute binds token and clears only matching receipt',async()=>{
    const f=fixture();const p=await f.client.prepare('content',command);assert.equal(f.journal.length,0);await f.client.execute('content',command,p);assert.equal(f.calls.length,2);assert.equal(f.journal.length,0);assert.equal(f.calls[1].headers.Authorization,'Bearer isolated-token');assert.match(f.calls[1].body.requestId,/^[a-f0-9-]{36}$/);f.client.close();
  });
  for(const failure of ['throw','hang','malformed','C03_DENIED','C03_REPLAY_CONFLICT'])await test(`${failure} retains ID across client reload and exact retry`,async()=>{
    const f=fixture(storage(),{timeout:20});f.setMode(failure);await assert.rejects(f.client.execute('content',command,prepared));
    const intent=f.client.pending()[0];assert.ok(intent);assert.ok(!JSON.stringify([...f.journal.map]).includes('isolated-token'));
    await assert.rejects(f.client.prepare('content',command),/C03_PENDING/);await assert.rejects(f.client.execute('content',command,prepared),/C03_PENDING/);
    f.client.close();const second=fixture(f.journal);assert.equal(second.client.pending()[0].requestId,intent.requestId);await second.client.retry(intent.requestId);assert.equal(second.journal.length,0);assert.equal(second.calls[0].body.requestId,intent.requestId);assert.equal(second.calls[0].body.expectedVersion,intent.expectedVersion);assert.equal(second.calls[0].body.phase,'execute');second.client.close();
  });
  for(const code of ['C03_STATE_CONFLICT','C03_NOT_FOUND','C03_INVALID'])await test(`${code} rejects, releases intent, and never retries automatically`,async()=>{
    const f=fixture();f.setMode(code);await assert.rejects(f.client.execute('content',command,prepared),new RegExp(code));assert.equal(f.calls.length,1);assert.equal(f.client.pending().length,0);f.client.close();
  });
  for(const mode of ['throw','hang','malformed','C03_DENIED'])await test(`prepare ${mode} never leaves a write intent`,async()=>{
    const f=fixture(storage(),{timeout:20});f.setMode(mode);await assert.rejects(f.client.prepare('content',command));assert.equal(f.journal.length,0);f.client.close();
  });
  await test('journal write/read failures block execution before transport',async()=>{
    for(const field of ['getItem','setItem']){const s=storage();s[field]=()=>{throw new Error('blocked');};const f=fixture(s);await assert.rejects(f.client.execute('content',command,prepared),/C03_STORAGE/);assert.equal(f.calls.length,0);f.client.close();}
  });
  await test('malformed saved journal fails closed, not silently dropped',async()=>{
    const f=fixture();f.setMode('throw');await assert.rejects(f.client.execute('content',command,prepared));f.journal.setItem(f.journal.key(0),'{}');await assert.rejects(f.client.prepare('content',command),/C03_STORAGE/);assert.equal(f.journal.length,1);f.client.close();
  });
  await test('other account/project cannot retry or remove original pending action',async()=>{
    const f=fixture();f.setMode('throw');await assert.rejects(f.client.execute('content',command,prepared));const original=f.client.pending()[0];
    for(const options of [{actor:target},{url:'https://another.invalid'}]){const other=fixture(f.journal,options);assert.equal(other.client.pending().length,0);await assert.rejects(other.client.retry(original.requestId),/C03_INVALID/);assert.equal(other.calls.length,0);other.client.close();}
    assert.equal(f.journal.length,1);f.client.close();
  });
  await test('account swap before sending is denied and leaves recoverable ID',async()=>{
    const f=fixture();f.setUser(target);await assert.rejects(f.client.execute('content',command,prepared),/C03_DENIED/);assert.equal(f.calls.length,0);assert.equal(f.journal.length,1);f.client.close();
  });
  await test('close during uncertain write rejects and keeps original ID',async()=>{
    const f=fixture();f.setMode('hang');const running=f.client.execute('content',command,prepared);await Promise.resolve();f.client.close();await assert.rejects(running,/C03_UNCONFIRMED/);assert.equal(f.journal.length,1);await assert.rejects(f.client.prepare('content',command));
  });
  await test('overlapping execution cannot allocate or send a second ID',async()=>{
    const f=fixture(storage(),{timeout:20});f.setMode('hang');const running=f.client.execute('content',command,prepared);await assert.rejects(f.client.execute('content',command,prepared),/C03_BUSY|C03_PENDING/);await assert.rejects(running);assert.equal(f.journal.length,1);assert.equal(f.calls.length,1);f.client.close();
  });
  await test('body mutation after dispatch cannot change the journaled retry',async()=>{
    const f=fixture();f.setMode('throw');const body={...command};const running=f.client.execute('content',body,prepared);body.status='approved';await assert.rejects(running);assert.equal(f.client.pending()[0].command.status,'hidden');f.client.close();
  });
  await test('receipt cleanup failure preserves action as unconfirmed',async()=>{
    const f=fixture();f.journal.removeItem=()=>{throw new Error('failed');};await assert.rejects(f.client.execute('content',command,prepared),/C03_UNCONFIRMED/);assert.equal(f.client.pending().length,1);f.client.close();
  });
  const output={scope:'Actual moderation transport/controller source with deterministic local SDK/storage fixtures; no live account or network',passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,sources:[{file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}],results};
  if(process.argv.includes('--record')){const dir='docs/verification/c03-moderation-protocol-2026-10-09';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'client.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify(output,null,2));if(output.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
