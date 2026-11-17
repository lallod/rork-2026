const test=require('node:test'),assert=require('node:assert/strict');
const {validateRun,validateFixture,validateRequest,PURPOSE,ORIGIN,TYPES,appReporter}=require('./a06-stage-report-parent-check.cjs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const runId=id(1),fixture={id:id(2),email:`a06-parent-report-sender-${runId}@qa.invalid`,token:'fixture-token'};
const state={runId,fixtures:[fixture],ids:new Set([id(2),id(4)]),targets:new Set([id(3)]),anon:'anon-token',service:'service-token'};
const body={id:id(4),reporter_id:id(2),target_type:'comment',target_id:id(3),target_user_id:id(2),reason:'fixture'};
const post=b=>validateRequest('/rest/v1/reports',{method:'POST',token:fixture.token,body:b},state);
test('Only verified staging and explicit disposable cleanup invocation accepted',()=>{
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--disposable-fixtures','--confirm-cleanup']);
  for(const args of [[],['--disposable-fixtures'],['--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'}])assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
});
test('Own ordinary identity and run markers required for cleanup',()=>{
  const row={...fixture,purpose:PURPOSE,run_id:runId,role:'member'};validateFixture(row,fixture,runId);
  for(const patch of [{id:id(9)},{email:'existing@example.com'},{purpose:'other'},{run_id:id(9)},{role:'admin'}])assert.throws(()=>validateFixture({...row,...patch},fixture,runId));
});
test('Service privilege limited to exact fixture creation and validated deletion',()=>{
  const b={email:fixture.email,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId,display_name:'A06 report fixture'}};
  validateRequest('/auth/v1/admin/users',{method:'POST',token:state.service,body:b},state);
  assert.throws(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:state.service,body:{...b,app_metadata:{role:'admin'}}},state));
  assert.throws(()=>validateRequest('/auth/v1/admin/users/'+fixture.id,{method:'DELETE',token:state.service},state));
  validateRequest('/auth/v1/admin/users/'+fixture.id,{method:'DELETE',token:state.service},{...state,fixtures:[{...fixture,cleanupValidated:true}]});
  assert.throws(()=>validateRequest('/rest/v1/reports',{method:'POST',token:state.service,body},state));
});
test('Only registered AI targets and owned report identifiers accepted',()=>{
  post(body);post({...body,target_user_id:null});post({...body,target_id:'ai:'+id(3)});
  for(const patch of [{target_user_id:id(9)},{target_id:id(9)},{reporter_id:id(9)},{id:id(9)},{target_type:'message'},{evidence_media_asset_ids:[id(9)]},{unexpected:true},{resolved_by:id(9)}])assert.throws(()=>post({...body,...patch}));
});
test('Foreign origins, tables, tokens and bulk reads are denied',()=>{
  for(const route of ['https://example.com/rest/v1/reports','//example.com/rest/v1/reports','/rest/v1/profiles','/rest/v1/reports','/rest/v1/reports?id=eq.'+id(9)])assert.throws(()=>validateRequest(route,{method:'GET',token:fixture.token},state));
  assert.throws(()=>validateRequest('/rest/v1/reports?id=eq.'+id(4),{method:'GET',token:'unknown'},state));
  validateRequest('/rest/v1/reports?id=eq.'+id(4)+'&select=id',{method:'GET',token:fixture.token},state);
  assert.equal(ORIGIN,`https://${STAGING_REF}.supabase.co`);
});
test('PATCH scope cannot alter roles, delete reports or link existing users',()=>{
  const route='/rest/v1/reports?id=eq.'+id(4);
  assert.throws(()=>validateRequest(route,{method:'PATCH',token:fixture.token,body:{resolution_note:'Test'}},state));
  for(const b of [{resolved_by:id(9)},{role:'admin'},{target_id:id(3)}])assert.throws(()=>validateRequest(route,{method:'PATCH',token:fixture.token,body:b},state));
  assert.throws(()=>validateRequest(route,{method:'DELETE',token:fixture.token},state));
});


test('Actual app report function preserves every raw/AI target and does not link AI to real auth users',async()=>{
  for(const type of TYPES)for(const prefix of ['', 'ai:']){
    let saved;
    const client={auth:{async getUser(){return {data:{user:{id:fixture.id}},error:null};}},from(name){
      assert.equal(name,'reports');const q={insert(row){saved=row;return q;},select(){return q;},async single(){return {data:{id:id(4)},error:null};}};return q;
    }};
    const result=await appReporter(client,fixture)({entityType:type,entityId:prefix+id(3),isSyntheticTarget:true,reason:'Spam'},fixture.id);
    assert.equal(result,id(4));assert.equal(saved.target_type,type);assert.equal(saved.target_id,id(3));assert.equal(saved.target_user_id,null);assert.equal(saved.reporter_id,fixture.id);
  }
});
test('Synthetic cleanup requires own run identity and checks all generated IDs',()=>{
  const source=require('node:fs').readFileSync(require.resolve('./a06-stage-report-parent-check.cjs'),'utf8');
  assert.match(source,/Only own synthetic fixture may be removed/);
  assert.match(source,/delete from public\.beta_synthetic_profiles where id=\$1 and identity_key=\$2/);
  assert.match(source,/Object\.values\(aiResidue\)\.every\(n=>n===0\)/);
  assert.match(source,/isDeepStrictEqual\(after,before\)/);
  assert.doesNotMatch(source,/update public\.(feature_flags|beta_synthetic_activity_settings|beta_synthetic_pool_settings)/i);
});
