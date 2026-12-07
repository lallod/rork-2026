const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { readState, VERSION, SHA256 } = require('./a06-activate-stage-synthetic-media.cjs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const PURPOSE = 'a06_synthetic_media_http';
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const ACTIVATED = '99926294d7a2ee4f88cda468417b88b7394fcf00b0fdf0114912b4f4710a5153';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKETS = ['message-media','reports-media'];
const SEND = ['send_beta_synthetic_profile_message_v2','send_beta_synthetic_profile_message'];
const READ = ['beta_synthetic_profile_message_page','beta_synthetic_profile_messages'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
function wav() {
  const bytes = Buffer.alloc(1644); bytes.write('RIFF',0); bytes.writeUInt32LE(bytes.length-8,4); bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(8000,24);
  bytes.writeUInt32LE(16000,28); bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34); bytes.write('data',36); bytes.writeUInt32LE(1600,40);
  return bytes;
}
const WAV = wav();
const denied = reply => [400,401,403,404,409,422].includes(reply.status);
const invisible = reply => denied(reply) || reply.status===200 && Array.isArray(reply.data) && reply.data.length===0;
function validateRun(env,args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.deepEqual(args,['--disposable-fixtures','--confirm-cleanup']);
}
function validatePreflight(state) {
  assert.equal(hash(JSON.stringify(state.core)),ACTIVATED,'Activated schema differs from approved package');
  assert.equal(state.core.attachments.versions.length,174);
  assert.equal(state.ledger.length,1); assert.equal(state.ledger[0].version,VERSION);
  assert.equal(state.ledger[0].statements.length,1); assert.equal(hash(state.ledger[0].statements[0]),SHA256);
  assert.ok(state.core.attachments.buckets.every(bucket=>!bucket.public));
}
function validateFixture(row,fixture,runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId));
  assert.equal(row.id,fixture.id); assert.equal(row.email,fixture.email);
  assert.equal(row.purpose,PURPOSE); assert.equal(row.run_id,runId);
  assert.ok(!row.role || row.role==='member','Never alter an administrator');
}
function validateObject(bucket,name,scope) {
  assert.ok(BUCKETS.includes(bucket)); assert.ok(UUID.test(scope.runId));
  const fixture=scope.fixtures.find(item=>item.files.some(file=>file.bucket===bucket&&file.name===name));
  assert.ok(fixture&&UUID.test(fixture.id));
  assert.match(name,new RegExp(`^${fixture.id}/a06-${scope.runId}/[a-z0-9-]+\\.(png|wav)$`));
  return fixture;
}
function validateRequest(route,{method,token,body},scope) {
  const url=new URL(route,ORIGIN); assert.equal(url.origin,ORIGIN); assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(token===scope.service) {
    if(route==='/auth/v1/admin/users'&&method==='POST') {
      assert.ok(scope.fixtures.some(item=>item.email===body.email)); assert.equal(body.email_confirm,true);
      assert.match(body.email,new RegExp(`^a06-ai-media-(sender|outsider)-${scope.runId}@qa\\.invalid$`));
      assert.deepEqual(body.user_metadata,{purpose:PURPOSE,run_id:scope.runId});assert.equal(body.app_metadata,undefined);return;
    }
    const bucket=route.match(/^\/storage\/v1\/object\/(message-media|reports-media)$/)?.[1];
    if(bucket&&method==='DELETE') {
      assert.ok(Array.isArray(body?.prefixes)&&body.prefixes.length);
      for(const name of body.prefixes)assert.ok(validateObject(bucket,name,scope).cleanupValidated);return;
    }
    const id=route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method==='DELETE'&&UUID.test(id||'')&&scope.fixtures.some(item=>item.id===id&&item.cleanupValidated));return;
  }
  if(route==='/auth/v1/token?grant_type=password') {
    assert.equal(method,'POST');assert.equal(token,scope.anon);assert.ok(scope.fixtures.some(item=>item.email===body.email));return;
  }
  assert.ok(token===scope.anon||scope.fixtures.some(item=>item.token===token));
  const storage=url.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?(message-media|reports-media)\/(.+)$/);
  if(storage) {
    const fixture=validateObject(storage[2],decodeURIComponent(storage[3]),scope);
    if(!storage[1]){assert.equal(method,'POST');assert.equal(token,fixture.token);}
    else if(storage[1]==='sign')assert.ok(['GET','POST'].includes(method));else assert.equal(method,'GET');return;
  }
  const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/)?.[1];
  if(rpc) {
    assert.equal(method,'POST');assert.ok([...SEND,...READ].includes(rpc));assert.equal(body.profile_id_value,scope.target);
    if(SEND.includes(rpc)) {
      assert.ok(scope.ids.has(body.client_message_id_value));
      if(body.media_asset_id_value)assert.ok(scope.ids.has(body.media_asset_id_value));
    } else if(body.message_id_value)assert.ok(scope.ids.has(body.message_id_value));
    return;
  }
  assert.ok(['/rest/v1/media_assets','/rest/v1/beta_synthetic_profile_messages'].includes(url.pathname));
  assert.ok(['GET','POST','PATCH'].includes(method));
  if(method==='POST') {
    assert.ok(scope.ids.has(body.id));assert.ok(scope.fixtures.some(item=>item.id===(body.owner_id??body.sender_id)));
    if(url.pathname==='/rest/v1/media_assets')validateObject(body.bucket,body.storage_path,scope);
    if(body.profile_id)assert.equal(body.profile_id,scope.target);return;
  }
  const filter=url.searchParams.get('id')||'';
  const ids=filter.startsWith('eq.')?[filter.slice(3)]:/^in\.\([0-9a-f,-]+\)$/i.test(filter)?filter.slice(4,-1).split(','):[];
  assert.ok(ids.length>0&&ids.every(id=>scope.ids.has(id)),'Only exact registered fixture records');
}

function appMediaReader(client,userId) {
  const root='rork-2026-main/expo/lib/';
  const media=loadSource(root+'supabase/mediaUrls.ts',{imports:{'@/lib/supabase/client':{supabase:client}}});
  const file=root+'api/social.ts',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const names=['fetchSupabaseSyntheticMessageMediaMap','mapSyntheticMessage'];
  const code=source.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name?.text)).map(node=>node.getText(source)).join('\n');
  const api=evaluate(code+'\nmodule.exports={fetchSupabaseSyntheticMessageMediaMap,mapSyntheticMessage};',file,{globals:media});
  return async rows=>{
    const map=await api.fetchSupabaseSyntheticMessageMediaMap(rows,{userId,client,assertCurrent(){}});
    return rows.map(row=>api.mapSyntheticMessage(row,map));
  };
}

async function main() {
  validateRun(process.env,process.argv.slice(2));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const {createClient}=createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret=key=>{const value=new Entry(key,STAGING_REF).getPassword();assert.ok(value);return value;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const scope={runId:crypto.randomUUID(),fixtures:[],ids:new Set(),target:null,anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const directory=path.join('tmp/a06-synthetic-media-http',scope.runId);fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06',projectRef:STAGING_REF,runId:scope.runId,startedAt:new Date().toISOString(),
    sourceSha256:hash(fs.readFileSync(__filename)),migration:{version:VERSION,sha256:SHA256},checks:[],cleanup:[],
    limits:['Ordinary real JWTs, HTTP/Storage and actual client media resolver. Not browser/native UI or physical audio playback.',
      'Two disposable hidden member accounts; exact-file cleanup. No production, existing admin/MFA, flags or schedules changed.',
      'Already issued signed URLs remain valid until expiry. Shared previews are a separate A06 remainder.']};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  const check=(name,pass,detail)=>{report.checks.push({name,status:pass?'PASS':'FAIL',...(detail?{detail}:{})});save();};
  const freshId=()=>{const id=crypto.randomUUID();scope.ids.add(id);return id;};
  const request=async(route,{method='GET',token=scope.anon,body,raw,mime}={})=>{
    validateRequest(route,{method,token,body},scope);
    const response=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{apikey:token===scope.service?scope.service:scope.anon,Authorization:`Bearer ${token}`,
        ...(body||raw?{'Content-Type':mime??'application/json'}:{}),'Cache-Control':'no-cache, no-store',
        ...(raw?{'x-upsert':'false'}:{Prefer:'return=representation'})},body:raw??(body?JSON.stringify(body):undefined)});
    const bytes=Buffer.from(await response.arrayBuffer());let data;try{data=JSON.parse(bytes.toString());}catch{data=null;}
    return {status:response.status,data,bytes};
  };
  const must=reply=>{assert.ok([200,201,204].includes(reply.status),`HTTP ${reply.status}, code ${reply.data?.code??reply.data?.error??'unknown'}`);return reply.data;};
  const guardedFetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url),headers=new Headers(init.headers),method=init.method??'GET';
    assert.equal(url.origin,ORIGIN);const token=headers.get('Authorization')?.replace(/^Bearer /,'');
    const body=typeof init.body==='string'?JSON.parse(init.body):undefined;
    validateRequest(url.pathname+url.search,{method,token,body},scope);
    return fetch(input,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  };
  const read=(who,table,id)=>request(`/rest/v1/${table}?id=eq.${id}&select=*`,{token:who?.token});
  const sign=(who,file)=>request(`/storage/v1/object/sign/${file.bucket}/${file.name}`,{method:'POST',token:who?.token,body:{expiresIn:60}});
  const download=(who,file)=>request(`/storage/v1/object/authenticated/${file.bucket}/${file.name}?probe=${crypto.randomUUID()}`,{token:who?.token});
  const history=(who,id)=>request('/rest/v1/rpc/beta_synthetic_profile_message_page',{method:'POST',token:who?.token,
    body:{profile_id_value:scope.target,result_limit:200,before_created_at_value:null,before_message_id_value:null,message_id_value:id??null}});
  let before,phase='connect';save();await db.connect();await observer.connect();
  try {
    phase='preflight';before=await readState(observer);validatePreflight(before);report.beforeFingerprint=hash(JSON.stringify(before.core));
    fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    scope.target=(await observer.query(`select profile.id from public.beta_synthetic_profiles profile
      join public.beta_synthetic_pool_settings settings on settings.singleton=true and settings.enabled=true
      where profile.status='available' and exists (select 1 from public.synthetic_photo_pool photo where photo.identity_key=profile.photo_identity_key
        and photo.image_slot between 0 and 3 and photo.status='available' and photo.deleted_at is null and nullif(trim(photo.external_url),'') is not null
        group by photo.identity_key having count(*)=4 and count(distinct photo.image_slot)=4) order by profile.id limit 1`)).rows[0]?.id;
    assert.ok(UUID.test(scope.target||''));report.targetId=scope.target;
    phase='fixtures';
    for(const label of ['sender','outsider']) {
      const fixture={label,email:`a06-ai-media-${label}-${scope.runId}@qa.invalid`,files:[]};scope.fixtures.push(fixture);
      const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      const created=must(await request('/auth/v1/admin/users',{method:'POST',token:scope.service,
        body:{email:fixture.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:scope.runId}}}));
      fixture.id=created.id;assert.ok(UUID.test(fixture.id));scope.ids.add(fixture.id);
      report.fixtures=scope.fixtures.map(({id,label})=>({id,label}));save();
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 AI media HTTP','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[fixture.id,fixture.email]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:fixture.email,password}}));
      assert.equal(session.user?.id,fixture.id);fixture.token=session.access_token;
      const claims=JSON.parse(Buffer.from(fixture.token.split('.')[1],'base64url').toString());
      assert.equal(claims.role,'authenticated');assert.equal(claims.sub,fixture.id);
      const identity=(await observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a join public.profiles p on p.user_id=a.id where a.id=$1",[fixture.id])).rows[0];
      validateFixture(identity,fixture,scope.runId);check(`${label}: real ordinary JWT and member identity`,true);
      fixture.client=createClient(ORIGIN,scope.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${fixture.token}`},fetch:guardedFetch}});
    }
    const [sender,outsider]=scope.fixtures;
    const upload=async(who,bucket,label,type='image',status='approved')=>{
      const bytes=type==='voice'?WAV:PNG,mime=type==='voice'?'audio/wav':'image/png';
      const file={bucket,name:`${who.id}/a06-${scope.runId}/${label}.${type==='voice'?'wav':'png'}`,assetId:freshId(),owner:who.id,type};
      who.files.push(file);report.files=scope.fixtures.flatMap(item=>item.files);save();
      must(await request(`/storage/v1/object/${bucket}/${file.name}`,{method:'POST',token:who.token,raw:bytes,mime}));
      must(await request('/rest/v1/media_assets',{method:'POST',token:who.token,body:{id:file.assetId,owner_id:who.id,bucket,storage_path:file.name,mime_type:mime,byte_size:bytes.length,status}}));
      check(`${label}: real ${mime} upload and metadata`,true);return file;
    };
    const image=await upload(sender,'message-media','image');
    const voice=await upload(sender,'message-media','voice','voice');
    const pending=await upload(sender,'message-media','pending','image','pending');
    const foreign=await upload(outsider,'message-media','foreign');
    const evidence=await upload(sender,'reports-media','report');
    const makeBody=(overrides={})=>({profile_id_value:scope.target,body_value:'A06 AI media HTTP',message_type_value:'image',
      media_asset_id_value:image.assetId,media_uri_value:null,client_message_id_value:freshId(),...overrides});
    const send=(body,who=sender,name=SEND[0])=>request(`/rest/v1/rpc/${name}`,{method:'POST',token:who?.token,body});
    const resolve=appMediaReader(sender.client,sender.id);
    phase='positive-media';
    const sent=[];
    for(const file of [image,voice,pending]) {
      const body=makeBody({media_asset_id_value:file.assetId,message_type_value:file.type});
      const receipt=must(await send(body));scope.ids.add(receipt.id);sent.push({file,body,receipt});
      check(`${file.type}/${file===pending?'pending':'approved'}: saved exact asset with no raw URL`,receipt.mediaAssetId===file.assetId&&receipt.mediaUri===null&&receipt.senderId===sender.id);
      const retry=must(await send(body));check(`${file.type}/${file===pending?'pending':'approved'}: same attempt keeps exact receipt`,JSON.stringify(retry)===JSON.stringify(receipt));
      const page=must(await history(sender,receipt.id));check(`${file.type}: reopened history contains exact private asset`,page.messages.length===1&&page.messages[0].mediaAssetId===file.assetId);
      const mapped=await resolve(page.messages);check(`${file.type}: actual app resolver obtains private signed URL`,typeof mapped[0].mediaUri==='string'&&new URL(mapped[0].mediaUri).origin===ORIGIN);
      const url=new URL(mapped[0].mediaUri);const bytes=await request(url.pathname+url.search);
      check(`${file.type}: app-resolved URL returns exact file bytes`,bytes.status===200&&bytes.bytes.equals(file.type==='voice'?WAV:PNG));
    }
    const text=must(await send(makeBody({message_type_value:'text',media_asset_id_value:null,body_value:'A06 text unchanged'})));
    scope.ids.add(text.id);check('Text remains sendable without media',text.type==='text'&&text.mediaAssetId===null);
    const legacy=must(await request('/rest/v1/rpc/beta_synthetic_profile_messages',{method:'POST',token:sender.token,body:{profile_id_value:scope.target,result_limit:200}}));
    const legacyRows=legacy.map(row=>row.message);
    const legacyMapped=await resolve(legacyRows.filter(row=>row.id===sent[0].receipt.id));
    check('Legacy complete history also resolves owned image',legacyMapped.length===1&&Boolean(legacyMapped[0].mediaUri));
    phase='account-boundaries';
    const privateId=sent[0].receipt.id;
    check('Other account cannot read exact AI message',must(await history(outsider,privateId)).messages.length===0);
    check('Other account has empty AI conversation history',must(await history(outsider)).messages.length===0);
    check('Anonymous cannot read AI history',denied(await history(null,privateId)));
    for(const file of [image,voice])for(const who of [outsider,null]) {
      check(`${who?.label??'anonymous'}: cannot read ${file.type} metadata`,invisible(await read(who,'media_assets',file.assetId)));
      check(`${who?.label??'anonymous'}: cannot sign ${file.type}`,denied(await sign(who,file)));
      check(`${who?.label??'anonymous'}: cannot download ${file.type}`,denied(await download(who,file)));
    }
    check('Private image has no public URL',denied(await request(`/storage/v1/object/public/message-media/${image.name}`)));
    const outsiderResolve=appMediaReader(outsider.client,outsider.id);
    check('Client resolver cannot reuse another account asset',!(await outsiderResolve([sent[0].receipt]))[0].mediaUri);
    phase='invalid-references';
    const invalid=[['foreign asset',{media_asset_id_value:foreign.assetId}],['report evidence',{media_asset_id_value:evidence.assetId}],
      ['raw external URL',{media_asset_id_value:null,media_uri_value:'https://untrusted.invalid/private.png'}],
      ['raw override',{media_uri_value:'https://untrusted.invalid/override.png'}]];
    for(const [label,overrides]of invalid)for(const name of SEND) {
      const reply=await send(makeBody(overrides),sender,name);
      check(`${name===SEND[0]?'V2':'legacy'} denies ${label}`,reply.status===400&&reply.data?.code==='22023');
    }
    const aliasId=freshId();
    const alias=await request('/rest/v1/media_assets',{method:'POST',token:sender.token,body:{id:aliasId,owner_id:sender.id,bucket:'message-media',storage_path:foreign.name,status:'approved'}});
    check('Foreign owner folder cannot be aliased by own media ID',denied(alias));
    const direct=await request('/rest/v1/beta_synthetic_profile_messages',{method:'POST',token:sender.token,
      body:{id:freshId(),profile_id:scope.target,sender_id:sender.id,body:'A06 bypass',media_uri:'https://untrusted.invalid/direct.png'}});
    check('Direct table write cannot bypass media RPC checks',[401,403].includes(direct.status)&&direct.data?.code==='42501');
    phase='state-transitions';
    for(const [label,status,deleted]of [['hidden','hidden',false],['rejected','rejected',false],['deleted','approved',true]]) {
      await db.query('update public.media_assets set status=$2,deleted_at=case when $3::boolean then now() else null end where id=$1 and owner_id=$4',[image.assetId,status,deleted,sender.id]);
      const reply=await send(makeBody());check(`${label}: new send denied`,reply.status===400&&reply.data?.code==='22023');
      const retry=await send(sent[0].body);check(`${label}: saved-attempt retry denied`,retry.status===400&&retry.data?.code==='22023');
      const page=must(await history(sender,privateId));const mapped=await resolve(page.messages);
      check(`${label}: app history omits unavailable media but retains text`,mapped.length===1&&!mapped[0].mediaUri&&mapped[0].text===sent[0].receipt.text);
    }
    await db.query("update public.media_assets set status='approved',deleted_at=null where id=$1 and owner_id=$2",[image.assetId,sender.id]);
    check('Restored image keeps original saved receipt',JSON.stringify(must(await send(sent[0].body)))===JSON.stringify(sent[0].receipt));
    const restored=await resolve(must(await history(sender,privateId)).messages);
    check('Restored image resolves in app again',Boolean(restored[0].mediaUri));
    check('No raw URI was persisted by denied attempts',(await observer.query('select count(*)::int as count from public.beta_synthetic_profile_messages where sender_id=$1 and media_uri is not null',[sender.id])).rows[0].count===0);
  }catch(error){report.failure={phase,message:error.message};}
  finally {
    try {
      for(const fixture of scope.fixtures.filter(item=>item.id)) {
        const row=(await observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.id=$1",[fixture.id])).rows[0];
        validateFixture(row,fixture,scope.runId);fixture.cleanupValidated=true;
      }
      for(const fixture of scope.fixtures.filter(item=>item.cleanupValidated)) {
        await db.query('delete from public.beta_synthetic_profile_messages where sender_id=$1',[fixture.id]);
        for(const bucket of BUCKETS) {
          const prefixes=fixture.files.filter(file=>file.bucket===bucket).map(file=>file.name);
          if(prefixes.length)must(await request(`/storage/v1/object/${bucket}`,{method:'DELETE',token:scope.service,body:{prefixes}}));
        }
        must(await request(`/auth/v1/admin/users/${fixture.id}`,{method:'DELETE',token:scope.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=$1) as messages,
          (select count(*)::int from public.beta_synthetic_profile_interactions where user_id=$1) as interactions,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents,
          (select count(*)::int from storage.objects where bucket_id=any($2) and name=any($3)) as files`,[fixture.id,BUCKETS,fixture.files.map(file=>file.name)])).rows[0];
        assert.ok(Object.values(residue).every(value=>value===0));report.cleanup.push({label:fixture.label,status:'PASS',residue});save();
      }
    }catch(error){report.cleanup.push({status:'FAIL',message:error.message});}
    if(before) {
      const after=await readState(observer);report.afterFingerprint=hash(JSON.stringify(after.core));
      check('Policies, functions, grants, flags, buckets and migration ledger unchanged by tests',report.afterFingerprint===report.beforeFingerprint);
      check('Existing AI targets, media, messages, accounts and MFA unchanged after cleanup',JSON.stringify(after.data)===JSON.stringify(before.data));
    }
    await db.end();await observer.end();report.finishedAt=new Date().toISOString();
    report.status=report.failure||report.cleanup.some(row=>row.status==='FAIL')||report.checks.some(row=>row.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({status:report.status,runId:scope.runId,checks:report.checks.length,failed:report.checks.filter(row=>row.status==='FAIL'),
      failure:report.failure,cleanup:report.cleanup,evidence:path.join(directory,'results.json')},null,2));
    if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={PURPOSE,ORIGIN,ACTIVATED,validateRun,validatePreflight,validateFixture,validateObject,validateRequest,appMediaReader};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
