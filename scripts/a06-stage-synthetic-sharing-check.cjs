const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, SOURCE_SHA, readState, validateApplied } = require('./a06-activate-stage-synthetic-sharing.cjs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const PURPOSE = 'a06_synthetic_sharing_http';
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKETS = ['profile-photos','event-media','message-media'];
const SEND = ['send_beta_synthetic_profile_message_v2','send_beta_synthetic_profile_message'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const denied = reply => [400,401,403,404,409,422].includes(reply.status);

function historyMatchesReceipt(row,receipt) {
  if(!receipt || !Object.hasOwn(receipt,'clientMessageId') || !Object.hasOwn(receipt,'sourceActivityId'))return false;
  const {clientMessageId,sourceActivityId,...history}=receipt;
  return isDeepStrictEqual(row,history);
}

function validateRun(env,args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.deepEqual(args,['--disposable-fixtures','--confirm-cleanup']);
}
function validateFixture(row,fixture,runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId));
  assert.ok(!fixture.id || row.id===fixture.id); assert.equal(row.email,fixture.email);
  assert.equal(row.purpose,PURPOSE); assert.equal(row.run_id,runId);
  assert.ok(!row.role || row.role==='member','Never alter an administrator');
}
function validateObject(bucket,name,scope) {
  assert.ok(BUCKETS.includes(bucket)); assert.ok(UUID.test(scope.runId));
  const fixture=scope.fixtures.find(item=>item.files.some(file=>file.bucket===bucket&&file.name===name));
  assert.ok(fixture&&UUID.test(fixture.id));
  assert.match(name,new RegExp(`^${fixture.id}/a06-share-${scope.runId}/[a-z0-9-]+\\.png$`));
  return fixture;
}
function validateRequest(route,{method,token,body},scope) {
  const url=new URL(route,ORIGIN); assert.equal(url.origin,ORIGIN); assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(token===scope.service) {
    if(route==='/auth/v1/admin/users'&&method==='POST') {
      assert.ok(scope.fixtures.some(item=>item.email===body.email)); assert.equal(body.email_confirm,true);
      assert.match(body.email,new RegExp(`^a06-share-(sender|actor)-${scope.runId}@qa\\.invalid$`));
      assert.deepEqual(body.user_metadata,{purpose:PURPOSE,run_id:scope.runId,display_name:'A06 sharing fixture'});
      assert.equal(body.app_metadata,undefined); return;
    }
    const bucket=route.match(/^\/storage\/v1\/object\/(profile-photos|event-media|message-media)$/)?.[1];
    if(bucket&&method==='DELETE') {
      assert.ok(Array.isArray(body?.prefixes)&&body.prefixes.length);
      for(const name of body.prefixes) assert.ok(validateObject(bucket,name,scope).cleanupValidated); return;
    }
    const id=route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method==='DELETE'&&UUID.test(id||'')&&scope.fixtures.some(item=>item.id===id&&item.cleanupValidated));return;
  }
  if(route==='/auth/v1/token?grant_type=password') {
    assert.equal(method,'POST');assert.equal(token,scope.anon);assert.ok(scope.fixtures.some(item=>item.email===body.email));return;
  }
  assert.ok(token===scope.anon||scope.fixtures.some(item=>item.token===token));
  const storage=url.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?(profile-photos|event-media|message-media)\/(.+)$/);
  if(storage) {
    const fixture=validateObject(storage[2],decodeURIComponent(storage[3]),scope);
    if(!storage[1]) {assert.equal(method,'POST');assert.equal(token,fixture.token);}
    else if(storage[1]==='sign') assert.ok(['GET','POST'].includes(method));else assert.equal(method,'GET');return;
  }
  const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/)?.[1];
  if(rpc) {
    assert.equal(method,'POST');
    if(rpc==='beta_message_shared_entities') {
      if(Array.isArray(body.entities)) for(const ref of body.entities) if(ref?.id && UUID.test(ref.id)) assert.ok(scope.ids.has(ref.id));
      return;
    }
    if(rpc==='resolve_beta_message_share') {assert.ok(scope.ids.has(body.entity_id));return;}
    assert.ok([...SEND,'beta_synthetic_profile_message_page'].includes(rpc));assert.equal(body.profile_id_value,scope.target);
    if(SEND.includes(rpc)) {
      assert.ok(scope.ids.has(body.client_message_id_value));
      for(const key of ['shared_entity_id_value','media_asset_id_value']) if(body[key]) assert.ok(scope.ids.has(body[key]));
      assert.ok(!body.source_activity_id_value);
    } else if(body.message_id_value) assert.ok(scope.ids.has(body.message_id_value));return;
  }
  assert.ok(['/rest/v1/media_assets','/rest/v1/beta_synthetic_profile_messages'].includes(url.pathname));
  assert.ok(['GET','POST'].includes(method));
  if(method==='POST') {
    assert.ok(scope.ids.has(body.id)); assert.ok(scope.fixtures.some(item=>item.id===(body.owner_id??body.sender_id)));
    if(url.pathname==='/rest/v1/media_assets') validateObject(body.bucket,body.storage_path,scope);
    if(body.profile_id)assert.equal(body.profile_id,scope.target);return;
  }
  const filter=url.searchParams.get('id')||'';
  const ids=filter.startsWith('eq.')?[filter.slice(3)]:/^in\.\([0-9a-f,-]+\)$/i.test(filter)?filter.slice(4,-1).split(','):[];
  assert.ok(ids.length>0&&ids.every(id=>scope.ids.has(id)),'Only exact registered IDs');
}

function functions(file,names) {
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes=source.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name?.text));
  assert.equal(nodes.length,names.length);return nodes.map(node=>node.getText(source)).join('\n');
}
function appSharing(client,userId) {
  const root='rork-2026-main/expo/lib/';
  const media=loadSource(root+'supabase/mediaUrls.ts',{imports:{'@/lib/supabase/client':{supabase:client}},globals:{setTimeout}});
  const ack=loadSource(root+'messages/messageAcknowledgement.ts'),userIds=loadSource(root+'api/userIds.ts');
  const aliases=functions(root+'api/syntheticActivity.ts',['isSyntheticActivityId','rawSyntheticActivityId']);
  const file=root+'api/social.ts';
  const code=functions(file,['isUuid','getSharedEntity','publicSupabaseMediaUrl','fetchSupabaseMediaAssetMap',
    'fetchSupabaseSyntheticMessageMediaMap','fetchSupabaseSyntheticShareMap','mapSyntheticMessage','sendLiveMessage']);
  const account={userId,client,assertCurrent(){}};
  const api=evaluate(`const MESSAGE_HISTORY_LIMIT=200; const SYNTHETIC_ACTIVITY_PREFIX='ai:';\n${aliases}\n${code}\nmodule.exports={fetchSupabaseSyntheticShareMap,fetchSupabaseSyntheticMessageMediaMap,mapSyntheticMessage,sendLiveMessage};`,file,
    {globals:{...media,...ack,...userIds,URL,Crypto:crypto,withMessageAccount:async(expected,isCurrent,work)=>{
      assert.equal(expected,userId);assert.ok(isCurrent());return work(account);
    }}});
  return {
    send:payload=>api.sendLiveMessage(payload,userId),
    read:async rows=>{
      const shares=await api.fetchSupabaseSyntheticShareMap(rows,account),assets=await api.fetchSupabaseSyntheticMessageMediaMap(rows,account);
      return rows.map(row=>api.mapSyntheticMessage(row,assets,shares));
    },
  };
}

async function main() {
  validateRun(process.env,process.argv.slice(2));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const {createClient}=createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret=key=>{const value=new Entry(key,STAGING_REF).getPassword();assert.ok(value);return value;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const scope={runId:crypto.randomUUID(),fixtures:[],ids:new Set(),receipts:new Map(),target:null,anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const directory=path.join('tmp/a06-synthetic-sharing-http',scope.runId);fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06',projectRef:STAGING_REF,runId:scope.runId,startedAt:new Date().toISOString(),
    sourceSha256:hash(fs.readFileSync(__filename)),migration:{version:VERSION,sha256:SOURCE_SHA},checks:[],cleanup:[],
    limits:['Real ordinary JWTs and HTTP/Storage, actual extracted app send/preview/media code; account wrapper supplied by harness, not UI/native testing.',
      'Two disposable ordinary accounts; only fixture-owned data changed and exact uploaded files removed. Existing AI targets are read only.',
      'One simulated zero-value service payment fixture, no payment provider or purchase feature activation.',
      'No production/admin/MFA/flags/workers/schedules change. Issued signed URLs remain valid until expiry.']};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  const check=(name,pass,detail)=>{report.checks.push({name,status:pass?'PASS':'FAIL',...(detail?{detail}:{})});save();};
  const freshId=()=>{const id=crypto.randomUUID();scope.ids.add(id);return id;};
  const request=async(route,{method='GET',token=scope.anon,body,raw}={})=>{
    validateRequest(route,{method,token,body},scope);
    const response=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{apikey:token===scope.service?scope.service:scope.anon,Authorization:`Bearer ${token}`,
        ...(body||raw?{'Content-Type':raw?'image/png':'application/json'}:{}),'Cache-Control':'no-cache, no-store',
        ...(raw?{'x-upsert':'false'}:{Prefer:'return=representation'})},body:raw??(body?JSON.stringify(body):undefined)});
    const bytes=Buffer.from(await response.arrayBuffer());let data;try{data=JSON.parse(bytes.toString());}catch{data=null;}
    return {status:response.status,data,bytes};
  };
  const must=reply=>{assert.ok([200,201,204].includes(reply.status),`HTTP ${reply.status}, code ${reply.data?.code??reply.data?.error??'unknown'}`);return reply.data;};
  const guardedFetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url),headers=new Headers(init.headers);
    assert.equal(url.origin,ORIGIN);
    validateRequest(url.pathname+url.search,{method:init.method??'GET',token:headers.get('Authorization')?.replace(/^Bearer /,''),
      body:typeof init.body==='string'?JSON.parse(init.body):undefined},scope);
    const response=await fetch(input,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(response.ok&&SEND.some(name=>url.pathname===`/rest/v1/rpc/${name}`)) {
      const receipt=await response.clone().json();scope.receipts.set(receipt.clientMessageId,receipt);
    }
    return response;
  };
  const rpc=(name,body,who)=>request(`/rest/v1/rpc/${name}`,{method:'POST',token:who?.token,body});
  const history=(who,id)=>rpc('beta_synthetic_profile_message_page',{profile_id_value:scope.target,result_limit:200,
    before_created_at_value:null,before_message_id_value:null,message_id_value:id??null},who);
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  let before,phase='connect';save();
  try {
    await db.connect();await observer.connect();phase='preflight';
    before=await readState(observer);validateApplied(before,fs.readFileSync(FILE,'utf8'));report.beforeFingerprint=hash(JSON.stringify(before.core));
    fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    assert.ok(!before.core.triggers.some(row=>/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)),'External trigger effects need review');
    phase='fixtures';
    for(const label of ['sender','actor']) {
      const fixture={label,email:`a06-share-${label}-${scope.runId}@qa.invalid`,files:[]};scope.fixtures.push(fixture);
      const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      const created=must(await request('/auth/v1/admin/users',{method:'POST',token:scope.service,
        body:{email:fixture.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:scope.runId,display_name:'A06 sharing fixture'}}}));
      fixture.id=created.id;assert.ok(UUID.test(fixture.id));scope.ids.add(fixture.id);
      report.fixtures=scope.fixtures.map(({id,label})=>({id,label}));save();
      validateFixture((await identity(fixture.email)).rows[0],fixture,scope.runId);
      await db.query(`update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,
        profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'`,[fixture.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:fixture.email,password}}));
      assert.equal(session.user?.id,fixture.id);fixture.token=session.access_token;
      const claims=JSON.parse(Buffer.from(fixture.token.split('.')[1],'base64url').toString());assert.equal(claims.role,'authenticated');assert.equal(claims.sub,fixture.id);
      check(`${label}: real ordinary JWT and non-admin identity`,true);
      fixture.client=createClient(ORIGIN,scope.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${fixture.token}`},fetch:guardedFetch}});
      fixture.app=appSharing(fixture.client,fixture.id);
    }
    const [sender,actor]=scope.fixtures;
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[sender.id]);
    scope.target=(await db.query('select id from public.beta_synthetic_profiles where public.is_visible_beta_synthetic_profile(id) order by id limit 1')).rows[0]?.id;
    assert.ok(UUID.test(scope.target||''));scope.ids.add(scope.target);report.targetId=scope.target;
    const synthetic=(await db.query(`select distinct on(activity_type) id,activity_type from public.beta_synthetic_activities
      where activity_type=any($1) and public.is_visible_beta_synthetic_activity(id,array[activity_type]) order by activity_type,id`,[['post','event','service']])).rows;
    assert.equal(synthetic.length,3);for(const row of synthetic)scope.ids.add(row.id);
    const upload=async(who,bucket,label)=>{
      const file={bucket,name:`${who.id}/a06-share-${scope.runId}/${label}.png`,assetId:freshId()};who.files.push(file);
      report.files=scope.fixtures.flatMap(item=>item.files);save();
      must(await request(`/storage/v1/object/${bucket}/${file.name}`,{method:'POST',token:who.token,raw:PNG}));
      must(await request('/rest/v1/media_assets',{method:'POST',token:who.token,body:{id:file.assetId,owner_id:who.id,bucket,storage_path:file.name,mime_type:'image/png',byte_size:PNG.length,status:'approved'}}));
      check(`${label}: real PNG uploaded with owner metadata`,true);return file;
    };
    const photo=await upload(actor,'profile-photos','profile'),cover=await upload(actor,'event-media','event'),privateImage=await upload(sender,'message-media','private');
    const ids=Object.fromEntries(['event','post','service','listing','payment','photo','missing'].map(key=>[key,freshId()]));
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 sharing fixture profile',
      about='A06 isolated sharing test fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[actor.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_share_http')",[actor.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_share_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[actor.id]);
    await db.query("insert into public.profile_photos(id,user_id,media_asset_id,storage_path,sort_order,is_primary,status) values($1,$2,$3,$4,0,true,'approved')",[ids.photo,actor.id,photo.assetId,photo.name]);
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'visible') on conflict(user_id) do update set visibility_mode='visible'",[actor.id]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility,cover_media_asset_id,cover_image_url) values($1,$2,'A06 event',now()+interval '10 days','approved','public',$3,'https://untrusted.invalid/fallback.png')",[ids.event,actor.id,cover.assetId]);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 post','approved','public')",[ids.post,actor.id]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 provider','A06 service','approved')",[ids.service,actor.id]);
    await db.query("insert into public.payment_transactions(id,user_id,provider,purpose,status,amount_cents,currency,metadata) values($1,$2,'a06_http_fixture','service_listing','succeeded',0,'NOK',$3)",[ids.payment,actor.id,JSON.stringify({fixture:true,runId:scope.runId})]);
    await db.query("insert into public.service_listings(id,provider_id,status,payment_transaction_id) values($1,$2,'active',$3)",[ids.listing,ids.service,ids.payment]);
    const refs=[{type:'event',id:ids.event,title:'A06 event'},{type:'post',id:ids.post,title:'A06 post'},
      {type:'service',id:ids.service,title:'A06 service'},{type:'profile',id:actor.id,title:'A06 sharing fixture'},
      ...synthetic.map(row=>({type:row.activity_type,id:row.id,synthetic:true})),{type:'profile',id:scope.target,synthetic:true}];
    const makeBody=(patch={})=>({profile_id_value:scope.target,body_value:'A06 shared message',message_type_value:'text',media_asset_id_value:null,
      media_uri_value:null,source_activity_id_value:null,shared_entity_type_value:null,shared_entity_id_value:null,shared_entity_title_value:null,
      shared_entity_image_value:null,shared_entity_meta_value:'Disclosed AI test content',client_message_id_value:freshId(),...patch});
    const send=(body,who=sender,name=SEND[0])=>rpc(name,body,who);
    const resolve=(entities,who=sender)=>rpc('beta_message_shared_entities',{entities},who);
    const prefix=ref=>'shared'+ref.type[0].toUpperCase()+ref.type.slice(1);
    const sent=[];phase='actual-app-sharing';
    for(const ref of refs) {
      const p=prefix(ref),route=ref.synthetic&&ref.type!=='profile'?`ai:${ref.id}`:ref.id;
      const body=makeBody({shared_entity_type_value:ref.type,shared_entity_id_value:ref.id,shared_entity_title_value:'Untrusted snapshot'});
      const payload={recipientId:scope.target,recipientIsSynthetic:true,text:body.body_value,clientMessageId:body.client_message_id_value,
        [p+'Id']:route,[p+'Name']:'Untrusted snapshot',[p+'Image']:'https://untrusted.invalid/tracking.png'};
      const ui=await sender.app.send(payload);scope.ids.add(ui.id);
      check(`${ref.synthetic?'AI':'Real'} ${ref.type}: app send restores canonical card`,ui[p+'Id']===route&&ui[p+'Name']!=='Untrusted snapshot'&&(ref.title?ui[p+'Name']===ref.title:ui[p+'Name']?.startsWith('AI test: ')));
      const row=must(await history(sender,ui.id)).messages[0];assert.ok(row);
      const receipt=scope.receipts.get(body.client_message_id_value);assert.ok(receipt);sent.push({ref,body,row,p,receipt});
      check(`${ref.type}: no supplied preview URL saved`,row.sharedEntityImage===null&&row.sharedEntityId===ref.id);
      check(`${ref.type}: history matches saved receipt projection`,historyMatchesReceipt(row,receipt));
      check(`${ref.type}: exact V2 retry`,isDeepStrictEqual(must(await send(body)),receipt));
      check(`${ref.type}: exact legacy retry`,isDeepStrictEqual(must(await send(body,sender,SEND[1])),receipt));
      const [reopened]=await sender.app.read([row]);
      check(`${ref.type}: actual app history restores card`,reopened[p+'Id']===route&&reopened[p+'Name']===ui[p+'Name']);
      if(!ref.synthetic&&['event','profile'].includes(ref.type)) {
        const url=new URL(reopened[p+'Image']);assert.equal(url.origin,ORIGIN);
        const result=await request(url.pathname+url.search);
        check(`${ref.type}: app preview returns exact PNG bytes`,result.status===200&&result.bytes.equals(PNG));
      }
    }
    phase='invalid-references';
    const invalid=[{shared_entity_type_value:'event',shared_entity_id_value:ids.missing},
      {shared_entity_type_value:'event',shared_entity_id_value:ids.post},{shared_entity_type_value:'event'},
      {shared_entity_id_value:ids.event},{shared_entity_type_value:'story',shared_entity_id_value:ids.event},
      {shared_entity_title_value:'Orphan'},{shared_entity_type_value:'event',shared_entity_id_value:ids.event,shared_entity_image_value:'https://untrusted.invalid/image'}];
    for(const [i,patch]of invalid.entries())for(const name of SEND){const reply=await send(makeBody(patch),sender,name);check(`${name}: invalid share ${i} denied`,reply.status===400&&reply.data?.code==='22023');}
    for(const values of [null,{},Array(201).fill(refs[0]),[{type:'event',id:'ai:'+ids.event}],[{type:'unknown',id:ids.event}]]){
      const reply=await resolve(values);check('Reader rejects invalid inputs',reply.status===400&&reply.data?.code==='22023');
    }
    check('Anonymous reader denied',denied(await resolve([refs[0]],null)));
    check('Internal resolver denied to member',denied(await rpc('resolve_beta_message_share',{kind:'event',entity_id:ids.event},sender)));
    const direct=await request('/rest/v1/beta_synthetic_profile_messages',{method:'POST',token:sender.token,body:{id:freshId(),sender_id:sender.id,profile_id:scope.target,body:'bypass',shared_entity_type:'event',shared_entity_id:ids.missing}});
    check('Direct table cannot bypass share checks',[401,403].includes(direct.status)&&direct.data?.code==='42501');
    check('Other account cannot read sender share history',must(await history(actor,sent[0].row.id)).messages.length===0);
    phase='visibility';
    for(const [label,index,change,restore,params]of [
      ['private event',0,"update public.events set visibility='private' where id=$1","update public.events set visibility='public' where id=$1",[ids.event]],
      ['hidden event',0,"update public.events set status='hidden' where id=$1","update public.events set status='approved' where id=$1",[ids.event]],
      ['deleted event',0,'update public.events set deleted_at=now() where id=$1','update public.events set deleted_at=null where id=$1',[ids.event]],
      ['private post',1,"update public.posts set visibility='private' where id=$1","update public.posts set visibility='public' where id=$1",[ids.post]],
      ['expired service',2,"update public.service_listings set status='expired' where id=$1","update public.service_listings set status='active' where id=$1",[ids.listing]],
      ['private profile',3,"update public.profiles set profile_visibility='none' where user_id=$1","update public.profiles set profile_visibility='everyone' where user_id=$1",[actor.id]],
    ]) {
      await db.query(change,params);const item=sent[index];
      const [ui]=await sender.app.read(must(await history(sender,item.row.id)).messages);
      check(`${label}: history retains text without stale share`,ui.text===item.row.text&&!ui[item.p+'Id']&&!ui[item.p+'Image']);
      const retry=await send(item.body);check(`${label}: old retry denied`,retry.status===400&&retry.data?.code==='22023');
      const fresh=await send({...item.body,client_message_id_value:freshId()});check(`${label}: new attempt denied`,fresh.status===400&&fresh.data?.code==='22023');
      await db.query(restore,params);check(`${label}: restored exact receipt`,isDeepStrictEqual(must(await send(item.body)),item.receipt));
    }
    for(const mode of ['blur_until_match','blur_until_approved']) {
      await db.query('update public.profile_photo_privacy_settings set visibility_mode=$1 where user_id=$2',[mode,actor.id]);
      const [ui]=await sender.app.read([sent[3].row]);check(`${mode}: app profile preview has no photo`,ui.sharedProfileId===actor.id&&!ui.sharedProfileImage);
      const sign=await request(`/storage/v1/object/sign/profile-photos/${photo.name}`,{method:'POST',token:sender.token,body:{expiresIn:60}});
      check(`${mode}: sender cannot bypass photo privacy by signing`,denied(sign));
    }
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1",[actor.id]);
    for(const [file,index]of [[cover,0],[photo,3]]) {
      await db.query("update public.media_assets set status='hidden' where id=$1",[file.assetId]);
      const [ui]=await sender.app.read([sent[index].row]);check('Hidden preview asset has no raw URL fallback',!ui[sent[index].p+'Image']);
      await db.query("update public.media_assets set status='approved' where id=$1",[file.assetId]);
    }
    await db.query("insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,'block')",[scope.target,sender.id]);
    check('Blocked AI profile is omitted from previews',must(await resolve([{type:'profile',id:scope.target}])).length===0);
    check('Blocked AI recipient refuses message',denied(await send(makeBody())));
    await db.query("delete from public.beta_synthetic_profile_interactions where profile_id=$1 and user_id=$2 and interaction_type='block'",[scope.target,sender.id]);
    phase='preserved-media';
    const attached=must(await send(makeBody({message_type_value:'image',media_asset_id_value:privateImage.assetId})));scope.ids.add(attached.id);
    const [ui]=await sender.app.read(must(await history(sender,attached.id)).messages);const url=new URL(ui.mediaUri);
    const bytes=await request(url.pathname+url.search);check('Private message attachment still resolves to exact bytes',bytes.status===200&&bytes.bytes.equals(PNG));
    check('Public event asset cannot be a private attachment',denied(await send(makeBody({message_type_value:'image',media_asset_id_value:cover.assetId}))));
    const text=must(await send(makeBody()));scope.ids.add(text.id);check('Plain text remains sendable',text.type==='text'&&text.mediaAssetId===null);
    check('No raw share image persisted',(await observer.query('select count(*)::int as count from public.beta_synthetic_profile_messages where sender_id=$1 and shared_entity_image is not null',[sender.id])).rows[0].count===0);
  } catch(error) {report.failure={phase,message:error.message};}
  finally {
    for(const fixture of scope.fixtures) {
      try {
        const rows=(await identity(fixture.email)).rows;assert.ok(rows.length<=1);
        if(rows.length) {
          validateFixture(rows[0],fixture,scope.runId);fixture.id=rows[0].id;fixture.cleanupValidated=true;
          await db.query('delete from public.beta_synthetic_profile_messages where sender_id=$1',[fixture.id]);
          await db.query('delete from public.service_providers where owner_id=$1',[fixture.id]);
          await db.query("delete from public.payment_transactions where user_id=$1 and provider='a06_http_fixture' and metadata->>'runId'=$2",[fixture.id,scope.runId]);
          await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_share_http'",[fixture.id]);
          for(const bucket of BUCKETS) {
            const prefixes=fixture.files.filter(file=>file.bucket===bucket).map(file=>file.name);
            if(prefixes.length)must(await request(`/storage/v1/object/${bucket}`,{method:'DELETE',token:scope.service,body:{prefixes}}));
          }
          must(await request(`/auth/v1/admin/users/${fixture.id}`,{method:'DELETE',token:scope.service}));
        }
        if(!fixture.id){report.cleanup.push({label:fixture.label,status:'NOT_CREATED'});continue;}
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=$1) as messages,
          (select count(*)::int from public.beta_synthetic_profile_interactions where user_id=$1) as interactions,
          (select count(*)::int from public.events where organizer_id=$1) as events,(select count(*)::int from public.posts where author_id=$1) as posts,
          (select count(*)::int from public.service_providers where owner_id=$1) as providers,(select count(*)::int from public.payment_transactions where user_id=$1) as payments,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents,
          (select count(*)::int from storage.objects where bucket_id=any($2) and name=any($3)) as files`,[fixture.id,BUCKETS,fixture.files.map(file=>file.name)])).rows[0];
        assert.ok(Object.values(residue).every(value=>value===0),'Fixture residue remains');report.cleanup.push({label:fixture.label,status:'PASS',residue});
      } catch(error){report.cleanup.push({label:fixture.label,status:'FAIL',message:error.message});}
      save();
    }
    if(before) {
      try {
        const after=await readState(observer);report.afterFingerprint=hash(JSON.stringify(after.core));
        check('Schema, grants, flags and ledger unchanged by tests',report.afterFingerprint===report.beforeFingerprint);
        check('Existing data, AI targets, accounts and MFA unchanged after cleanup',JSON.stringify(after.data)===JSON.stringify(before.data));
        fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');
      } catch(error){report.afterFailure=error.message;}
    }
    await db.end();await observer.end();report.finishedAt=new Date().toISOString();
    report.status=report.failure||report.afterFailure||report.cleanup.some(row=>row.status==='FAIL')||report.checks.some(row=>row.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({status:report.status,runId:scope.runId,checks:report.checks.length,failed:report.checks.filter(row=>row.status==='FAIL'),
      failure:report.failure,cleanup:report.cleanup,evidence:path.join(directory,'results.json')},null,2));
    if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={PURPOSE,ORIGIN,validateRun,validateFixture,validateObject,validateRequest,appSharing,historyMatchesReceipt};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
