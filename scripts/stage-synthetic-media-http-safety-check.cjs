const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const {PURPOSE,validateRun,validatePreflight,validateFixture,validateObject,validateRequest}=require('./a06-stage-synthetic-media-check.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
const runId=crypto.randomUUID(),id=crypto.randomUUID(),asset=crypto.randomUUID(),target=crypto.randomUUID();
const file={bucket:'message-media',name:`${id}/a06-${runId}/image.png`};
const fixture={id,label:'sender',email:`a06-ai-media-sender-${runId}@qa.invalid`,token:'ordinary',files:[file]};
const scope={runId,fixtures:[fixture],ids:new Set([id,asset]),target,anon:'anon',service:'service'};
test('only confirmed staging with explicit disposable cleanup is permitted',()=>{
  assert.doesNotThrow(()=>validateRun(env,['--disposable-fixtures','--confirm-cleanup']));
  for(const args of [[],['--apply'],['--disposable-fixtures']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'}])
    assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
});
test('preflight requires exact activated state and unchanged ledger SQL',()=>{
  const core=structuredClone(require('../docs/verification/a06-synthetic-media-2026-09-29/candidate-state.json'));
  const {FILE,VERSION,NAME}=require('./a06-activate-stage-synthetic-media.cjs');
  core.attachments.versions.push({version:VERSION});
  const state={core,ledger:[{version:VERSION,name:NAME,statements:[fs.readFileSync(FILE,'utf8')]}]};
  assert.doesNotThrow(()=>validatePreflight(state));
  assert.throws(()=>validatePreflight({...state,ledger:[]}));
  assert.throws(()=>validatePreflight({...state,ledger:[{version:VERSION,statements:['changed']}]}));
  core.attachments.flags=[];assert.throws(()=>validatePreflight(state));
});
test('service role cannot read app data, send messages, upload or run workers',()=>{
  for(const route of ['/rest/v1/media_assets','/rest/v1/rpc/send_beta_synthetic_profile_message_v2','/functions/v1/process-media-deletions',`/storage/v1/object/message-media/${file.name}`])
    assert.throws(()=>validateRequest(route,{method:'POST',token:'service',body:{}},scope));
});
test('creation is exact-run ordinary fixture only, never a new administrator',()=>{
  const body={email:fixture.email,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId}};
  assert.doesNotThrow(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body},scope));
  for(const patch of [{email:'existing@example.com'},{app_metadata:{role:'admin'}},{user_metadata:{...body.user_metadata,role:'admin'}}])
    assert.throws(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body:{...body,...patch}},scope));
});
test('cleanup validates exact identity, provenance and non-admin role',()=>{
  const row={id,email:fixture.email,purpose:PURPOSE,run_id:runId,role:'member'};
  assert.doesNotThrow(()=>validateFixture(row,fixture,runId));
  for(const patch of [{id:crypto.randomUUID()},{email:'other@example.com'},{purpose:'other'},{run_id:crypto.randomUUID()},{role:'super_admin'}])
    assert.throws(()=>validateFixture({...row,...patch},fixture,runId));
});
test('file cleanup rejects prefixes, traversals, other runs and unchecked fixtures',()=>{
  assert.equal(validateObject(file.bucket,file.name,scope),fixture);
  const options={method:'DELETE',token:'service',body:{prefixes:[file.name]}};
  assert.throws(()=>validateRequest('/storage/v1/object/message-media',options,scope));
  const valid={...scope,fixtures:[{...fixture,cleanupValidated:true}]};
  assert.doesNotThrow(()=>validateRequest('/storage/v1/object/message-media',options,valid));
  for(const name of [`${id}/`,file.name.replace('image','../image'),file.name.replace(runId,crypto.randomUUID())])
    assert.throws(()=>validateRequest('/storage/v1/object/message-media',{...options,body:{prefixes:[name]}},valid));
  assert.throws(()=>validateRequest(`/auth/v1/admin/users/${crypto.randomUUID()}`,options,valid));
});
test('ordinary calls cannot escape exact registered IDs, AI target or Storage object',()=>{
  const body={profile_id_value:target,client_message_id_value:asset,media_asset_id_value:asset};
  assert.doesNotThrow(()=>validateRequest('/rest/v1/rpc/send_beta_synthetic_profile_message_v2',{method:'POST',token:'ordinary',body},scope));
  for(const patch of [{profile_id_value:crypto.randomUUID()},{media_asset_id_value:crypto.randomUUID()},{client_message_id_value:crypto.randomUUID()}])
    assert.throws(()=>validateRequest('/rest/v1/rpc/send_beta_synthetic_profile_message_v2',{method:'POST',token:'ordinary',body:{...body,...patch}},scope));
  assert.throws(()=>validateRequest(`/rest/v1/media_assets?id=eq.${crypto.randomUUID()}`,{method:'GET',token:'ordinary'},scope));
  assert.throws(()=>validateRequest('https://example.com/',{method:'GET',token:'ordinary'},scope));
  assert.throws(()=>validateRequest(`/storage/v1/object/message-media/${file.name}`,{method:'POST',token:'anon'},scope));
});
test('SDK exact bounded media query and signing paths are accepted without service access',()=>{
  assert.doesNotThrow(()=>validateRequest(`/rest/v1/media_assets?id=in.(${asset})&owner_id=eq.${id}`,{method:'GET',token:'ordinary'},scope));
  assert.doesNotThrow(()=>validateRequest(`/storage/v1/object/sign/message-media/${file.name}`,{method:'POST',token:'ordinary',body:{expiresIn:60}},scope));
  assert.throws(()=>validateRequest('/rest/v1/media_assets?select=*',{method:'GET',token:'ordinary'},scope));
});
test('probe has no schema/flag/worker changes and independently verifies cleanup and unchanged existing data',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-synthetic-media-check.cjs'),'utf8');
  assert.doesNotMatch(source,/(?:create|alter|drop) (?:policy|function|table|trigger)|update public\.feature_flags|\/functions\/v1\//i);
  assert.match(source,/Object\.values\(residue\)\.every\(value=>value===0\)/);
  assert.match(source,/JSON\.stringify\(after\.data\)===JSON\.stringify\(before\.data\)/);
  assert.match(source,/report\.afterFingerprint===report\.beforeFingerprint/);
  assert.match(source,/appMediaReader\(sender\.client,sender\.id\)/);
});
