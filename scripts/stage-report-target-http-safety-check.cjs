const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const {PURPOSE,validateRun,validateFixture,validateRequest,appReporter}=require('./a06-stage-report-targets-check.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
const runId=crypto.randomUUID(),id=crypto.randomUUID(),target=crypto.randomUUID(),record=crypto.randomUUID();
const f={id,label:'sender',email:`a06-report-sender-${runId}@qa.invalid`,token:'ordinary'};
const s={runId,fixtures:[f],ids:new Set([id,target,record]),anon:'anon',service:'service'};
test('Only explicit staging and cleanup invocation accepted',()=>{
  validateRun(env,['--disposable-fixtures','--confirm-cleanup']);
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])
    assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
  for(const args of [[],['--apply'],['--disposable-fixtures']])assert.throws(()=>validateRun(env,args));
});
test('Service key only creates scoped ordinary accounts or deletes validated fixtures',()=>{
  const body={email:f.email,password:'test-only',email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId,display_name:'A06 report fixture'}};
  validateRequest('/auth/v1/admin/users',{method:'POST',token:s.service,body},s);
  for(const patch of [{email:'existing@example.com'},{app_metadata:{role:'admin'}},{user_metadata:{...body.user_metadata,role:'admin'}}])
    assert.throws(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:s.service,body:{...body,...patch}},s));
  for(const route of ['/rest/v1/reports','/functions/v1/process-media-deletions',`/auth/v1/admin/users/${id}`])
    assert.throws(()=>validateRequest(route,{method:'DELETE',token:s.service},s));
  validateRequest(`/auth/v1/admin/users/${id}`,{method:'DELETE',token:s.service},{...s,fixtures:[{...f,cleanupValidated:true}]});
});
test('Fixture deletion rejects changed identity, purpose, run and admin',()=>{
  const row={id,email:f.email,purpose:PURPOSE,run_id:runId,role:'member'};validateFixture(row,f,runId);
  for(const patch of [{id:target},{email:'other'},{purpose:'other'},{run_id:target},{role:'super_admin'}])
    assert.throws(()=>validateFixture({...row,...patch},f,runId));
});
test('Queries limited to registered private targets and exact rows',()=>{
  const body={reporter_id:id,target_type:'message',target_id:target};
  validateRequest('/rest/v1/reports?select=id',{method:'POST',token:f.token,body},s);
  for(const patch of [{target_id:crypto.randomUUID()},{reporter_id:crypto.randomUUID()},{target_type:'profile'},{evidence_media_asset_ids:[target]},{resolved_by:id}])
    assert.throws(()=>validateRequest('/rest/v1/reports',{method:'POST',token:f.token,body:{...body,...patch}},s));
  validateRequest(`/rest/v1/reports?id=eq.${record}&select=id`,{method:'GET',token:f.token},s);
  for(const route of ['/rest/v1/reports','/rest/v1/reports?id=neq.'+record,'https://elsewhere.invalid/', '/rest/v1/rpc/send_message_idempotent'])
    assert.throws(()=>validateRequest(route,{method:'GET',token:f.token},s));
  assert.throws(()=>validateRequest(`/rest/v1/reports?id=eq.${record}`,{method:'PATCH',token:f.token,body:{resolved_by:id}},s));
});
test('Actual app report function binds authenticated reporter and normalizes alias',async()=>{
  let saved,authToken;
  const client={auth:{async getUser(token){authToken=token;return {data:{user:{id}},error:null};}},from(name){assert.equal(name,'reports');
    const query={insert(body){saved=body;return query;},select(){return query;},async single(){return {data:{id:record},error:null};}};return query;}};
  const run=appReporter(client,f);
  assert.equal(await run({entityType:'message',entityId:`ai:${target}`,reason:'Spam',reporterId:target},id),record);
  assert.equal(authToken,f.token);assert.equal(saved.reporter_id,id);assert.equal(saved.target_id,target);assert.equal(saved.target_type,'message');
  await assert.rejects(()=>run({entityType:'message',entityId:target,reason:'Spam'},target),/Not signed in/);
});
test('App does not turn server membership denial into success',async()=>{
  const client={auth:{async getUser(){return {data:{user:{id}},error:null};}},from(){const q={insert(){return q;},select(){return q;},async single(){return {data:null,error:{message:'Report target is not available to this reporter.'}};}};return q;}};
  await assert.rejects(()=>appReporter(client,f)({entityType:'message',entityId:target,reason:'Spam'},id),/Report target is not available/);
});
test('HTTP verifier has no schema, flag or worker changes and independently checks cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-report-targets-check.cjs'),'utf8');
  assert.doesNotMatch(source,/(?:create|alter|drop) (?:function|policy|table|trigger)|update public\.feature_flags|\/functions\/v1\//i);
  assert.match(source,/members\.every\(row=>users\.includes\(row\.user_id\)\)/);
  assert.match(source,/Object\.values\(residue\)\.every\(n=>n===0\)/);
  assert.match(source,/isDeepStrictEqual\(after,before\)/);
});
