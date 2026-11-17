const assert = require('node:assert/strict'), fs = require('node:fs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const globals = { URL, Date, Error, AbortController, setTimeout, clearTimeout };
const base = loadSource('packages/shared/src/integrationAssurance.ts',{globals});
const contract = loadSource('packages/shared/src/integrationAccounts.ts',{globals,imports:{'./integrationAssurance':base}});
const api = loadSource('apps/web/app/admin/integrationAccountsEditor.ts',{globals,imports:{
  '../../../../packages/shared/src/integrationAssurance':base,'../../../../packages/shared/src/integrationAccounts':contract}});
const plain = value => JSON.parse(JSON.stringify(value));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const target={projectRef:'a'.repeat(20),environment:'staging'};
let sequence=10;
const checks=[];
async function test(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
function fixture() {
  let snapshot={schemaVersion:1,scope:target,revision:0,records:[],history:[],nextBeforeRevision:null};
  let mode='normal'; const commands=[],receipts=new Map(); let release;
  const rpc={rpc(name,args){return {abortSignal(signal){return new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
    const execute=()=>{
      if(mode==='absent')return resolve({error:{code:'PGRST202'},data:null});
      if(name==='admin_read_integration_accounts')return resolve({data:mode==='wrong' ? {...snapshot,scope:{...target,environment:'production'}} : snapshot,error:null});
      commands.push(plain(args.command));
      if(mode==='denied')return resolve({data:null,error:{message:'C01_DENIED'}});
      if(mode==='conflict')return resolve({data:null,error:{message:'C01_REVISION_CONFLICT'}});
      const command=args.command;
      if(!receipts.has(command.operationId)) {
        snapshot=plain(snapshot); snapshot.revision++;
        snapshot.records=snapshot.records.filter(row=>row.id!==command.record.id).concat([plain(command.record)]);
        snapshot.history.unshift({revision:snapshot.revision,record:plain(command.record),recordedAt:'2026-11-17T10:00:00.000Z',recordedBy:id(1)});
        receipts.set(command.operationId,{schemaVersion:1,scope:target,operationId:command.operationId,recordId:command.record.id,revision:snapshot.revision,recordedAt:'2026-11-17T10:00:00.000Z'});
      }
      resolve(mode==='lost'?{data:null,error:{message:'private diagnostic'}}:{data:receipts.get(command.operationId),error:null});
    };
    if(mode==='hold')release=execute;else if(mode!=='timeout')execute();
  });}};}};
  const client=api.createAccountClient(rpc,target,30), states=[];
  const editor=api.createAccountEditor(client,state=>states.push(plain(state)),()=>id(sequence++));
  return {client,editor,states,commands,mode:value=>mode=value,release:()=>release?.(),snapshot:()=>snapshot};
}
async function draft(f){await f.editor.load(); f.editor.select(null);f.editor.edit({...f.editor.getState().draft,name:'Fixture account',accountEmail:'fixture@example.invalid'});}
async function main(){
  await test('Missing install and mismatched scope fail closed',async()=>{
    for(const mode of ['absent','wrong']){const f=fixture();f.mode(mode);await f.editor.load();assert.equal(f.editor.getState().snapshot,null);assert.equal(f.editor.getState().needsReload,true);f.editor.select(null);assert.equal(f.editor.getState().draft,null);f.editor.close();}
  });
  await test('Invalid draft never calls backend; unsaved draft blocks record switch and reload',async()=>{
    const f=fixture();await draft(f);const draftId=f.editor.getState().draft.id;
    f.editor.select(null);assert.equal(f.editor.getState().draft.id,draftId);
    await f.editor.load();assert.equal(f.editor.getState().dirty,true);
    f.editor.edit({...f.editor.getState().draft,accountEmail:'not-an-email'});await f.editor.save();assert.equal(f.commands.length,0);
    await f.editor.load(true);assert.equal(f.editor.getState().draft,null);f.editor.close();
  });
  await test('Acknowledged save reloads persisted details and audit history',async()=>{
    const f=fixture();await draft(f);await f.editor.save();const state=f.editor.getState();
    assert.equal(state.snapshot.revision,1);assert.equal(state.draft.accountEmail,'fixture@example.invalid');assert.equal(state.dirty,false);assert.equal(state.needsReload,false);f.editor.close();
  });
  await test('Lost acknowledgement locks mutation and retries identical operation once',async()=>{
    const f=fixture();await draft(f);f.mode('lost');await f.editor.save();assert.equal(f.editor.getState().unconfirmed,true);
    const saved=plain(f.editor.getState().draft);f.editor.edit({...saved,name:'Wrong'});assert.deepEqual(plain(f.editor.getState().draft),saved);
    await f.editor.load(true);assert.equal(f.editor.getState().unconfirmed,true);
    f.mode('normal');await f.editor.retry();assert.deepEqual(f.commands[0],f.commands[1]);assert.equal(f.snapshot().revision,1);assert.equal(f.editor.getState().unconfirmed,false);f.editor.close();
  });
  await test('Denied saves retain draft; revision conflicts require explicit reload',async()=>{
    const f=fixture();await draft(f);f.mode('denied');await f.editor.save();assert.equal(f.editor.getState().dirty,true);
    f.mode('conflict');await f.editor.save();assert.equal(f.editor.getState().needsReload,true);assert.equal(f.editor.getState().draft.name,'Fixture account');
    const n=f.commands.length;await f.editor.save();assert.equal(f.commands.length,n);
    f.mode('normal');await f.editor.load(true);assert.equal(f.editor.getState().draft,null);f.editor.close();
  });
  await test('Closing a session prevents late response publication',async()=>{
    const f=fixture();await draft(f);f.mode('hold');const pending=f.editor.save();const n=f.states.length;f.editor.close();f.release();await pending;assert.equal(f.states.length,n);
  });
  await test('Timeout is unconfirmed for writes and never exposes backend error text',async()=>{
    const f=fixture();await draft(f);f.mode('timeout');await f.editor.save();assert.equal(f.editor.getState().unconfirmed,true);assert.ok(!f.editor.getState().error.includes('private diagnostic'));f.editor.close();
  });
  fs.mkdirSync('docs/verification/c01-account-register-2026-11-17',{recursive:true});
  fs.writeFileSync('docs/verification/c01-account-register-2026-11-17/local-editor.json',JSON.stringify({task:'C01',checks,localOnly:true,transport:'controlled RPC fixture',liveAccountsChanged:false},null,2)+'\n');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
