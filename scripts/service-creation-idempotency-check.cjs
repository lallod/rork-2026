const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { fixture } = require('./creation-draft-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const fs = require('node:fs');
const source = ts.createSourceFile('services.ts', fs.readFileSync(root + 'lib/api/services.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const declaration = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createLiveServiceProfile');
assert(declaration);
const { confirmPublication } = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
  '@/lib/supabase/accountScope': {}, '@/lib/supabase/client': {},
} });
const results = [];
async function test(name, run) { try { await run(); results.push({name,status:'PASS'}); } catch(e) { results.push({name,status:'FAIL',detail:e.stack}); } }
function api(options = {}) {
  const id = randomUUID(), user = randomUUID(), records = new Map(), calls = [], reads = [];
  let current = true;
  const account = { userId:user, assertCurrent() { if(!current)throw Error('Account changed'); }, client: {
    async rpc(name, values) {
      calls.push({name,values});
      if(options.switchAccount)current=false;
      if(options.unavailable)return {data:null,error:Error('Function unavailable')};
      if(!records.has(values.p_client_action_id))records.set(values.p_client_action_id, {id:values.p_client_action_id,owner_id:user,deleted_at:null,values});
      if(options.throwTransport)throw Error('Lost acknowledgement');
      if(options.lost)return {data:null,error:Error('Lost acknowledgement')};
      if(options.empty)return {data:[],error:null};
      return {data:[{provider_id:options.wrongId ? randomUUID() : values.p_client_action_id}],error:null};
    },
    from(table) {
      assert.equal(table,'service_providers'); const filters={}; let selected;
      const query={select(columns){assert(['id','id,owner_id,deleted_at'].includes(columns));selected=columns;return query;},eq(key,value){filters[key]=value;return query;},is(key,value){filters[key]=value;return query;},async maybeSingle(){
        reads.push(filters);
        if(options.readError)return {data:null,error:Error('Offline')};
        const row=records.get(filters.id);
        return {data:row && row.owner_id===filters.owner_id && (!Object.hasOwn(filters,'deleted_at') || row.deleted_at===filters.deleted_at) ? selected==='id'?{id:row.id}:{id:row.id,owner_id:row.owner_id,deleted_at:row.deleted_at}:null,error:null};
      }};return query;
    },
  }};
  const create = evaluate(declaration.getText(source) + '\nmodule.exports=createLiveServiceProfile;', 'service-create.ts', {globals:{
    isSupabaseAuthEnabled:()=>true, confirmPublication, withPublicationAccount:async(owner,run)=>{assert.equal(owner,user);return run(account);},
  }});
  const payload={userId:user,clientActionId:id,businessName:'Neutral QA',bio:'Neutral description',category:'food',subcategories:['Catering'],location:'Oslo, Norway',priceIndication:'Contact provider',listingPeriod:'week',servicesOffered:[{name:'Neutral service',price:'Contact provider'}]};
  const retryDeclaration=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='retryLiveServiceProfile');
  const retry=evaluate(retryDeclaration.getText(source)+'\nmodule.exports=retryLiveServiceProfile;', 'service-retry.ts', {globals:{
    isSupabaseAuthEnabled:()=>true,withPublicationAccount:async(owner,run)=>{assert.equal(owner,user);account.assertCurrent();return run(account);},
    createLiveServiceProfile:create,fetchLiveServiceProvider:async requested=>{assert.equal(requested,id);return{id,ownerId:user,...payload};},
  }});
  return {id,user,records,calls,reads,payload,create,retry,account};
}
async function main(){
  await test('One mounted form keeps the same attempt across lost acknowledgements and draft edits',async()=>{
    const f=fixture('service'),payloads=[];f.globals.createLiveServiceProfile=async p=>{payloads.push(p);throw Error('Offline');};
    await f.save();await f.save();f.globals.businessName='Edited after uncertainty';await f.save();
    assert(payloads[0].clientActionId);assert.equal(new Set(payloads.map(p=>p.clientActionId)).size,1);
    assert.equal(f.effects.some(e=>e[0]==='navigate'),false);
  });
  await test('A separate form owns a separate attempt and local mode does not send one',async()=>{
    const a=fixture('service'),b=fixture('service'),ids=[];
    const realAttempt=loadSource(root+'lib/api/publicationAttempt.ts',{imports:{'expo-crypto':{randomUUID}}}).publicationAttemptId;
    for(const f of [a,b]){f.globals.publicationAttemptId=realAttempt;f.globals.createLiveServiceProfile=async p=>{ids.push(p.clientActionId);return {id:p.clientActionId};};await f.save();}
    assert.notEqual(ids[0],ids[1]);
    assert.notEqual(a.globals.publicationAttempts.current,b.globals.publicationAttempts.current);
    const local=fixture('service',{local:true});await local.save();assert.equal(local.globals.publicationAttempts.current.size,0);
  });
  await test('RPC always carries the stable attempt and never falls back to legacy creation',async()=>{
    const f=api();const result=await f.create(f.payload);assert.equal(result.id,f.id);
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,'create_service_profile_with_offerings');assert.equal(f.calls[0].values.p_client_action_id,f.id);
  });
  for(const kind of ['lost','throwTransport','empty','wrongId'])await test(kind+': one owner-bound read confirms the committed provider',async()=>{
    const f=api({[kind]:true});const result=await f.create(f.payload);assert.equal(result.id,f.id);
    assert.equal(f.calls.length,1);assert.deepEqual(f.reads,[{id:f.id,owner_id:f.user,deleted_at:null}]);
  });
  await test('Offline readback leaves uncertainty; explicit retry still uses exactly the original ID',async()=>{
    const f=api({lost:true,readError:true});await assert.rejects(f.create(f.payload));await assert.rejects(f.create(f.payload));
    assert.equal(f.records.size,1);assert.equal(new Set(f.calls.map(c=>c.values.p_client_action_id)).size,1);
  });
  await test('Missing server overload fails closed without an unsafe legacy call',async()=>{
    const f=api({unavailable:true});await assert.rejects(f.create(f.payload));assert.equal(f.calls.length,1);assert.equal(f.records.size,0);
  });
  await test('Missing or malformed attempt cannot write',async()=>{
    const f=api();for(const id of [undefined,'',randomUUID().replace(/-/g,''),'not-an-id'])await assert.rejects(f.create({...f.payload,clientActionId:id}));assert.equal(f.calls.length,0);
  });
  await test('Account switch cannot confirm or expose a late provider',async()=>{
    const f=api({switchAccount:true});await assert.rejects(f.create(f.payload),/Account changed/);assert.equal(f.reads.length,0);
  });
  const failed=results.filter(r=>r.status==='FAIL');console.log(JSON.stringify({taskId:'B01',status:failed.length?'FAIL':'PASS',checks:results.length,results},null,2));if(failed.length)process.exitCode=1;
}
module.exports = { api };
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
