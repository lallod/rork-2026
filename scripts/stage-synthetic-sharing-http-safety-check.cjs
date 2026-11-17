const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const {PURPOSE,validateRun,validateFixture,validateObject,validateRequest,appSharing,historyMatchesReceipt}=require('./a06-stage-synthetic-sharing-check.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
const runId=crypto.randomUUID(),id=crypto.randomUUID(),asset=crypto.randomUUID(),target=crypto.randomUUID();
const file={bucket:'profile-photos',name:`${id}/a06-share-${runId}/profile.png`};
const fixture={id,label:'sender',email:`a06-share-sender-${runId}@qa.invalid`,token:'ordinary',files:[file]};
const scope={runId,fixtures:[fixture],ids:new Set([id,asset,target]),target,anon:'anon',service:'service'};
test('confirmed staging and disposable cleanup are mandatory',()=>{
  assert.doesNotThrow(()=>validateRun(env,['--disposable-fixtures','--confirm-cleanup']));
  for(const args of [[],['--apply'],['--disposable-fixtures']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])
    assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
});
test('service role cannot read app data, send, upload or call workers',()=>{
  for(const route of ['/rest/v1/media_assets','/rest/v1/rpc/beta_message_shared_entities','/functions/v1/process-media-deletions',`/storage/v1/object/profile-photos/${file.name}`])
    assert.throws(()=>validateRequest(route,{method:'POST',token:'service',body:{}},scope));
});
test('only new exact-run ordinary Auth fixtures may be created',()=>{
  const body={email:fixture.email,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId,display_name:'A06 sharing fixture'}};
  assert.doesNotThrow(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body},scope));
  for(const patch of [{email:'existing@example.com'},{app_metadata:{role:'admin'}},{user_metadata:{...body.user_metadata,role:'admin'}}])
    assert.throws(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body:{...body,...patch}},scope));
});
test('cleanup requires exact provenance and non-admin identity',()=>{
  const row={id,email:fixture.email,purpose:PURPOSE,run_id:runId,role:'member'};
  assert.doesNotThrow(()=>validateFixture(row,fixture,runId));
  for(const patch of [{id:crypto.randomUUID()},{email:'other@example.com'},{purpose:'other'},{run_id:crypto.randomUUID()},{role:'super_admin'}])
    assert.throws(()=>validateFixture({...row,...patch},fixture,runId));
});
test('only exact recorded files can be removed; no prefixes or traversal',()=>{
  assert.equal(validateObject(file.bucket,file.name,scope),fixture);
  const options={method:'DELETE',token:'service',body:{prefixes:[file.name]}};
  assert.throws(()=>validateRequest('/storage/v1/object/profile-photos',options,scope));
  const valid={...scope,fixtures:[{...fixture,cleanupValidated:true}]};
  assert.doesNotThrow(()=>validateRequest('/storage/v1/object/profile-photos',options,valid));
  for(const name of [`${id}/`,file.name.replace('profile.png','../profile.png'),file.name.replace(runId,crypto.randomUUID())])
    assert.throws(()=>validateRequest('/storage/v1/object/profile-photos',{...options,body:{prefixes:[name]}},valid));
  assert.throws(()=>validateRequest(`/auth/v1/admin/users/${crypto.randomUUID()}`,options,valid));
});
test('only registered shared references, recipient, attempts and files accepted',()=>{
  const body={profile_id_value:target,client_message_id_value:asset,shared_entity_id_value:id};
  assert.doesNotThrow(()=>validateRequest('/rest/v1/rpc/send_beta_synthetic_profile_message_v2',{method:'POST',token:'ordinary',body},scope));
  for(const patch of [{profile_id_value:crypto.randomUUID()},{shared_entity_id_value:crypto.randomUUID()},{client_message_id_value:crypto.randomUUID()}])
    assert.throws(()=>validateRequest('/rest/v1/rpc/send_beta_synthetic_profile_message_v2',{method:'POST',token:'ordinary',body:{...body,...patch}},scope));
  assert.throws(()=>validateRequest('/rest/v1/rpc/beta_message_shared_entities',{method:'POST',token:'ordinary',body:{entities:[{type:'profile',id:crypto.randomUUID()}]}},scope));
  assert.throws(()=>validateRequest('https://example.com/',{method:'GET',token:'ordinary'},scope));
  assert.throws(()=>validateRequest('/rest/v1/media_assets?select=*',{method:'GET',token:'ordinary'},scope));
  assert.throws(()=>validateRequest(`/storage/v1/object/profile-photos/${file.name}`,{method:'POST',token:'anon'},scope));
});
test('bounded SDK lookup and signing permitted with ordinary tokens',()=>{
  assert.doesNotThrow(()=>validateRequest(`/rest/v1/media_assets?id=in.(${asset})`,{method:'GET',token:'ordinary'},scope));
  assert.doesNotThrow(()=>validateRequest(`/storage/v1/object/sign/profile-photos/${file.name}`,{method:'POST',token:'ordinary',body:{expiresIn:60}},scope));
});
test('extracted actual app sender/reader work with complete canonical fixture',async()=>{
  const attempt=crypto.randomUUID(),messageId=crypto.randomUUID(),calls=[];
  const preview={type:'event',id:asset,routeId:`ai:${asset}`,title:'AI test: Event',isSynthetic:true,image:null,mediaAssetId:null,profilePath:null};
  let receipt;
  const client={async rpc(name,args){calls.push({name,args});
    if(name==='beta_message_shared_entities')return {data:[preview],error:null};
    receipt={id:messageId,clientMessageId:attempt,sourceActivityId:null,conversationId:`ai-chat:${target}`,senderId:id,recipientId:target,
      text:'See this',createdAt:new Date().toISOString(),read:true,type:'text',mediaUri:null,mediaAssetId:null,
      sharedEntityType:'event',sharedEntityId:asset,sharedEntityTitle:'Wrong snapshot',sharedEntityImage:null,sharedEntityMeta:'Disclosed AI test content'};
    return {data:receipt,error:null};
  }};
  const app=appSharing(client,id),sent=await app.send({recipientId:target,recipientIsSynthetic:true,text:'See this',clientMessageId:attempt,
    sharedEventId:`ai:${asset}`,sharedEventName:'Wrong snapshot',sharedEventImage:'https://untrusted.invalid/image'});
  assert.equal(sent.sharedEventName,preview.title);assert.equal(sent.sharedEventId,preview.routeId);
  assert.equal(calls.find(row=>row.name.startsWith('send_')).args.shared_entity_image_value,null);
  const [loaded]=await app.read([receipt]);assert.equal(loaded.sharedEventName,preview.title);
});
test('probe cannot change schema/flags or call worker, and verifies independent cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-synthetic-sharing-check.cjs'),'utf8');
  assert.doesNotMatch(source,/(?:create|alter|drop) (?:policy|function|table|trigger)|update public\.feature_flags|\/functions\/v1\//i);
  assert.match(source,/Object\.values\(residue\)\.every\(value=>value===0\)/);
  assert.match(source,/JSON\.stringify\(after\.data\)===JSON\.stringify\(before\.data\)/);
  assert.match(source,/report\.afterFingerprint===report\.beforeFingerprint/);
});
test('history projection excludes only the two send-only fields; receipts retain them',()=>{
  const row={id:asset,text:'saved',createdAt:'2026-09-29T00:00:00Z',sharedEntityImage:null};
  const receipt={...row,clientMessageId:id,sourceActivityId:null};
  assert.ok(historyMatchesReceipt(row,receipt));
  assert.ok(!historyMatchesReceipt(receipt,receipt));
  assert.ok(!historyMatchesReceipt(row,row));
  for(const patch of [{id:target},{text:'changed'},{sharedEntityImage:'https://untrusted.invalid/image'},{extra:true}])
    assert.ok(!historyMatchesReceipt({...row,...patch},receipt));
});
