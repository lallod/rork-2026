const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest}=require('./a06-stage-reaction-values-check.cjs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function state(){return {runId:id(1),anon:'anon',service:'service',ids:{aiPost:id(4)},targets:{posts:id(5),post_reactions:id(5)},fixtures:[{id:id(2),email:`a06-reaction-actor-${id(1)}@qa.invalid`,token:'actor'}]};}
test('HTTP probe requires exact staging/TLS and explicit disposable cleanup',()=>{
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--disposable-fixtures','--confirm-cleanup']);
  for(const args of [[],['--apply'],['--disposable-fixtures']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
});
test('Service credential can only create tagged ordinary fixtures or delete validated fixtures',()=>{
  const s=state(),body={email:s.fixtures[0].email,password:'test',email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 reaction fixture'}};
  const create=body=>validateRequest('/auth/v1/admin/users',{method:'POST',token:s.service,body},s);
  create(body);
  for(const patch of [{email:'existing@example.com'},{app_metadata:{role:'admin'}},{user_metadata:{...body.user_metadata,purpose:'wrong'}},{phone:'123'}])assert.throws(()=>create({...body,...patch}));
  assert.throws(()=>validateRequest('/rest/v1/post_reactions',{method:'POST',token:s.service,body:{}},s));
  const route='/auth/v1/admin/users/'+s.fixtures[0].id;
  assert.throws(()=>validateRequest(route,{method:'DELETE',token:s.service},s));
  s.fixtures[0].cleanupValidated=true;validateRequest(route,{method:'DELETE',token:s.service},s);
  assert.throws(()=>validateRequest('/auth/v1/admin/users/'+id(99),{method:'DELETE',token:s.service},s));
});
test('Cleanup checks identity, purpose, run and non-admin role',()=>{
  const s=state(),f=s.fixtures[0],row={id:f.id,email:f.email,purpose:PURPOSE,run_id:s.runId,role:'member'};
  validateFixture(row,f,s.runId);
  for(const patch of [{id:id(99)},{email:'another@example.com'},{purpose:'wrong'},{run_id:id(99)},{role:'admin'},{role:'super_admin'}])assert.throws(()=>validateFixture({...row,...patch},f,s.runId));
});
test('Table requests are confined to registered targets and users without broad filters',()=>{
  const s=state(),route=`/rest/v1/post_reactions?post_id=eq.${id(5)}&user_id=eq.${id(2)}&select=post_id,user_id,reaction`;
  for(const method of ['GET','DELETE','PATCH'])validateRequest(route,{method,token:'actor',body:method==='PATCH'?{reaction:'like'}:undefined},s);
  validateRequest('/rest/v1/post_reactions?on_conflict=post_id,user_id',{method:'POST',token:'actor',body:{post_id:id(5),user_id:id(2),reaction:'invalid'}},s);
  for(const bad of [route.replace(id(5),id(99)),route.replace(id(2),id(99)),route.replace('eq.','neq.'),route+'&or=(user_id.not.is.null)',route+'&post_id=eq.'+id(99),'/rest/v1/profiles?select=*'])assert.throws(()=>validateRequest(bad,{method:'GET',token:'actor'},s));
  assert.throws(()=>validateRequest(route,{method:'PATCH',token:'actor',body:{reaction:'like',user_id:id(2)}},s));
  assert.throws(()=>validateRequest('/rest/v1/posts?id=eq.'+id(5),{method:'DELETE',token:'actor'},s));
});
test('RPC calls accept only the registered AI target and tested parameters',()=>{
  const s=state(),route='/rest/v1/rpc/set_beta_synthetic_activity_interaction';
  const body={activity_id_value:id(4),interaction_type_value:'like',enabled_value:true,reaction_value:'fire'};
  validateRequest(route,{method:'POST',token:'actor',body},s);
  for(const patch of [{activity_id_value:id(99)},{interaction_type_value:'delete'},{enabled_value:'true'},{profile_id_value:id(4)},{user_id:id(99)}])assert.throws(()=>validateRequest(route,{method:'POST',token:'actor',body:{...body,...patch}},s));
  const read='/rest/v1/rpc/beta_synthetic_activity_engagement';
  validateRequest(read,{method:'POST',token:'actor',body:{activity_ids:[id(4)]}},s);
  assert.throws(()=>validateRequest(read,{method:'POST',token:'actor',body:{activity_ids:[id(4),id(99)]}},s));
});
test('Origin and token checks reject production, unknown accounts and privileged mutations',()=>{
  const s=state();
  for(const route of ['https://example.com/rest/v1/posts','//example.com/rest/v1/posts',ORIGIN+'/rest/v1/posts'])assert.throws(()=>validateRequest(route,{method:'GET',token:'actor'},s));
  assert.throws(()=>validateRequest('/auth/v1/user',{method:'GET',token:'unknown'},s));
  assert.throws(()=>validateRequest('/auth/v1/user',{method:'PATCH',token:'actor',body:{}},s));
});
test('Aftertest uses actual source and independent unchanged-state readback',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-reaction-values-check.cjs'),'utf8');
  for(const fragment of ["loadSource(root+'postReactions.ts'","loadSource(root+'syntheticInteractions.ts'",'readState(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(residue).every(n=>n===0)',"redirect:'error'","role='member'"])assert.ok(source.includes(fragment),fragment);
  assert.doesNotMatch(source,/role='(?:admin|super_admin)'/);
  assert.doesNotMatch(source,/update public\.(feature_flags|beta_synthetic_activity_settings|beta_synthetic_pool_settings)/);
});
