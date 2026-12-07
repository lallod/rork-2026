const test=require('node:test'),assert=require('node:assert/strict');
const {validateRun,validateFixture,validateRequest,PURPOSE,ORIGIN}=require('./a06-stage-report-moderation-check.cjs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const runId=id(1),fixture={id:id(2),email:`a06-moderation-sender-${runId}@qa.invalid`,token:'fixture-token'};
const state={runId,fixtures:[fixture],ids:new Set([id(2),id(3),id(4)]),anon:'anon-token',service:'service-token'};
const body={id:id(4),reporter_id:id(2),target_type:'profile',target_id:id(3),target_user_id:id(2),reason:'fixture'};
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
test('Only owned fixture identifiers accepted for report probes',()=>{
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
  validateRequest(route,{method:'PATCH',token:fixture.token,body:{resolution_note:'Test'}},state);
  for(const b of [{resolved_by:id(9)},{role:'admin'},{target_id:id(3)}])assert.throws(()=>validateRequest(route,{method:'PATCH',token:fixture.token,body:b},state));
  assert.throws(()=>validateRequest(route,{method:'DELETE',token:fixture.token},state));
});
