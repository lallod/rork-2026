const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const {PURPOSE,validateRun,validateFixture,validateObject,validateRequest,appSharing}=require('./a06-stage-ordinary-sharing-check.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
const runId=crypto.randomUUID(),id=crypto.randomUUID(),asset=crypto.randomUUID(),target=crypto.randomUUID(),conversation=crypto.randomUUID();
const file={bucket:'profile-photos',name:`${id}/a06-ordinary-${runId}/profile.png`};
const fixture={id,email:`a06-ordinary-sender-${runId}@qa.invalid`,token:'ordinary',files:[file]};
const scope={runId,fixtures:[fixture,{id:target,token:'recipient',files:[]}],ids:new Set([id,asset,target]),conversations:new Set([conversation]),anon:'anon',service:'service'};
test('Only confirmed staging with explicit cleanup allowed',()=>{
  validateRun(env,['--disposable-fixtures','--confirm-cleanup']);
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])
    assert.throws(()=>validateRun({...env,...patch},['--disposable-fixtures','--confirm-cleanup']));
  for(const args of [[],['--apply'],['--disposable-fixtures']])assert.throws(()=>validateRun(env,args));
});
test('Service token restricted to ordinary fixture creation and validated cleanup',()=>{
  for(const route of ['/rest/v1/messages','/rest/v1/rpc/send_message_idempotent','/functions/v1/process-media-deletions',`/storage/v1/object/profile-photos/${file.name}`])
    assert.throws(()=>validateRequest(route,{method:'POST',token:'service',body:{}},scope));
  const body={email:fixture.email,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId,display_name:'A06 sharing fixture'}};
  validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body},scope);
  for(const patch of [{email:'existing@example.com'},{app_metadata:{role:'admin'}},{user_metadata:{...body.user_metadata,role:'admin'}}])
    assert.throws(()=>validateRequest('/auth/v1/admin/users',{method:'POST',token:'service',body:{...body,...patch}},scope));
});
test('Cleanup rejects mismatched identities and administrators',()=>{
  const row={id,email:fixture.email,purpose:PURPOSE,run_id:runId,role:'member'};validateFixture(row,fixture,runId);
  for(const patch of [{id:target},{email:'other'},{purpose:'other'},{run_id:target},{role:'super_admin'}])assert.throws(()=>validateFixture({...row,...patch},fixture,runId));
});
test('No broad file prefix or cross-run file cleanup',()=>{
  assert.equal(validateObject(file.bucket,file.name,scope),fixture);
  const options={method:'DELETE',token:'service',body:{prefixes:[file.name]}};
  assert.throws(()=>validateRequest('/storage/v1/object/profile-photos',options,scope));
  const valid={...scope,fixtures:[{...fixture,cleanupValidated:true}]};validateRequest('/storage/v1/object/profile-photos',options,valid);
  for(const name of [`${id}/`,file.name.replace('profile.png','../profile.png'),file.name.replace(runId,target)])
    assert.throws(()=>validateRequest('/storage/v1/object/profile-photos',{...options,body:{prefixes:[name]}},valid));
  assert.throws(()=>validateRequest(`/auth/v1/admin/users/${target}`,options,valid));
});
test('Requests confined to registered recipients, attempts, records and conversations',()=>{
  const body={target_user_id:target,message_client_id:asset,shared_entity_id_value:id};validateRequest('/rest/v1/rpc/send_message_idempotent',{method:'POST',token:'ordinary',body},scope);
  for(const key of ['target_user_id','message_client_id','shared_entity_id_value'])assert.throws(()=>validateRequest('/rest/v1/rpc/send_message_idempotent',{method:'POST',token:'ordinary',body:{...body,[key]:crypto.randomUUID()}},scope));
  validateRequest(`/rest/v1/conversation_members?conversation_id=eq.${conversation}`,{method:'GET',token:'ordinary'},scope);
  for(const route of ['https://example.com/','/rest/v1/messages?select=*',`/rest/v1/conversation_members?conversation_id=eq.${target}`])assert.throws(()=>validateRequest(route,{method:'GET',token:'ordinary'},scope));
  assert.throws(()=>validateRequest(`/rest/v1/messages?id=eq.${asset}`,{method:'PATCH',token:'ordinary',body:{sender_id:target}},scope));
});
test('Bounded SDK lookup and owner-specific upload/signing accepted',()=>{
  validateRequest(`/rest/v1/media_assets?id=in.(${asset})`,{method:'GET',token:'ordinary'},scope);
  validateRequest(`/storage/v1/object/sign/profile-photos/${file.name}`,{method:'POST',token:'recipient',body:{expiresIn:60}},scope);
  assert.throws(()=>validateRequest(`/storage/v1/object/profile-photos/${file.name}`,{method:'POST',token:'recipient'},scope));
});
test('Actual ordinary app send and reopen use current preview, exact receipt and members',async()=>{
  const attempt=crypto.randomUUID(),message=crypto.randomUUID(),calls=[];let receipt;
  const preview={type:'event',id:asset,routeId:`ai:${asset}`,title:'AI test: Event',isSynthetic:true,image:null,mediaAssetId:null,profilePath:null};
  const client={async rpc(name,args){calls.push({name,args});if(name==='beta_message_shared_entities')return {data:[preview],error:null};
    receipt={id:message,conversation_id:conversation,client_message_id:attempt,sender_id:id,body:'See this',created_at:new Date().toISOString(),read_at:null,message_type:'text',media_asset_id:null,media_uri:null,
      shared_entity_type:'event',shared_entity_id:asset,shared_entity_title:'Snapshot',shared_entity_image:null,shared_entity_meta:{}};return {data:receipt,error:null};},
    from(name){assert.equal(name,'conversation_members');const q={select(){return q;},eq(){return q;},async limit(){return {data:[{conversation_id:conversation,user_id:id},{conversation_id:conversation,user_id:target}],error:null};}};return q;}};
  const app=appSharing(client,id,target),sent=await app.send({recipientId:target,text:'See this',clientMessageId:attempt,sharedEventId:`ai:${asset}`,sharedEventName:'Snapshot',sharedEventImage:'https://untrusted.invalid/image'});
  assert.equal(sent.sharedEventId,preview.routeId);assert.equal(sent.sharedEventName,preview.title);assert.equal(calls.find(c=>c.name==='send_message_idempotent').args.shared_entity_image_value,null);
  const [loaded]=await app.read([receipt]);assert.equal(loaded.sharedEventName,preview.title);assert.equal(loaded.sharedEventId,preview.routeId);
});
test('HTTP probe has no schema/flag/worker mutations and checks independent cleanup',()=>{
  const src=fs.readFileSync(require.resolve('./a06-stage-ordinary-sharing-check.cjs'),'utf8');
  assert.doesNotMatch(src,/(?:create|alter|drop) (?:policy|function|table|trigger)|update public\.feature_flags|\/functions\/v1\//i);
  assert.match(src,/members\.every\(row=>users\.includes\(row\.user_id\)\)/);assert.match(src,/Object\.values\(residue\)\.every\(n=>n===0\)/);
  assert.match(src,/isDeepStrictEqual\(after\.data,before\.data\)/);assert.match(src,/report\.afterFingerprint===report\.beforeFingerprint/);
});
