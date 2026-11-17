const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-ordinary-sharing.cjs');
const {evaluate,loadSource,ts}=require('./lib/isolated-source-test.cjs');
const PURPOSE='a06_ordinary_sharing_http',ORIGIN=`https://${STAGING_REF}.supabase.co`;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKETS=['profile-photos','event-media','message-media'];
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const denied=r=>[400,401,403,404,409,422].includes(r.status);
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.deepEqual(args,['--disposable-fixtures','--confirm-cleanup']);}
function validateFixture(row,f,runId){
  assert.ok(row&&UUID.test(row.id)&&UUID.test(runId));assert.ok(!f.id||f.id===row.id);assert.equal(row.email,f.email);
  assert.equal(row.purpose,PURPOSE);assert.equal(row.run_id,runId);assert.ok(!row.role||row.role==='member','Never alter an administrator');
}
function validateObject(bucket,name,s){
  assert.ok(BUCKETS.includes(bucket)&&UUID.test(s.runId));const f=s.fixtures.find(f=>f.files.some(x=>x.bucket===bucket&&x.name===name));
  assert.ok(f&&UUID.test(f.id));assert.match(name,new RegExp(`^${f.id}/a06-ordinary-${s.runId}/[a-z0-9-]+\\.png$`));return f;
}
function validateRequest(route,{method,token,body},s){
  const url=new URL(route,ORIGIN);assert.equal(url.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(token===s.service){
    if(route==='/auth/v1/admin/users'&&method==='POST'){
      assert.ok(s.fixtures.some(f=>f.email===body.email));assert.match(body.email,new RegExp(`^a06-ordinary-(sender|recipient|actor)-${s.runId}@qa\\.invalid$`));
      assert.equal(body.email_confirm,true);assert.deepEqual(body.user_metadata,{purpose:PURPOSE,run_id:s.runId,display_name:'A06 sharing fixture'});assert.equal(body.app_metadata,undefined);return;
    }
    const bucket=route.match(/^\/storage\/v1\/object\/(profile-photos|event-media|message-media)$/)?.[1];
    if(bucket&&method==='DELETE'){assert.ok(body?.prefixes?.length);for(const name of body.prefixes)assert.ok(validateObject(bucket,name,s).cleanupValidated);return;}
    const id=route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method==='DELETE'&&UUID.test(id||'')&&s.fixtures.some(f=>f.id===id&&f.cleanupValidated));return;
  }
  if(route==='/auth/v1/token?grant_type=password'){assert.equal(method,'POST');assert.equal(token,s.anon);assert.ok(s.fixtures.some(f=>f.email===body.email));return;}
  assert.ok(token===s.anon||s.fixtures.some(f=>f.token===token));
  const storage=url.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?(profile-photos|event-media|message-media)\/(.+)$/);
  if(storage){const f=validateObject(storage[2],decodeURIComponent(storage[3]),s);
    if(!storage[1]){assert.equal(method,'POST');assert.equal(token,f.token);}else if(storage[1]==='sign')assert.ok(['GET','POST'].includes(method));else assert.equal(method,'GET');return;}
  const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/)?.[1];
  if(rpc){assert.equal(method,'POST');
    if(rpc==='beta_message_shared_entities'){if(Array.isArray(body.entities))for(const ref of body.entities)if(UUID.test(ref?.id||''))assert.ok(s.ids.has(ref.id));return;}
    assert.equal(rpc,'send_message_idempotent');assert.ok(s.fixtures.some(f=>f.id===body.target_user_id));assert.ok(s.ids.has(body.message_client_id));
    for(const key of ['shared_entity_id_value','message_media_asset_id'])if(body[key])assert.ok(s.ids.has(body[key]));return;
  }
  if(url.pathname==='/rest/v1/conversation_members'){assert.equal(method,'GET');assert.ok(s.conversations.has(url.searchParams.get('conversation_id')?.replace(/^eq\./,'')));return;}
  assert.ok(['/rest/v1/messages','/rest/v1/media_assets'].includes(url.pathname));assert.ok(['GET','POST','PATCH'].includes(method));
  if(method==='POST'){
    assert.ok(s.ids.has(body.id));assert.ok(s.fixtures.some(f=>f.id===(body.owner_id??body.sender_id)));
    if(url.pathname.endsWith('/media_assets'))validateObject(body.bucket,body.storage_path,s);else assert.ok(s.conversations.has(body.conversation_id));return;
  }
  const filter=url.searchParams.get('id')||'';const ids=filter.startsWith('eq.')?[filter.slice(3)]:/^in\.\([0-9a-f,-]+\)$/i.test(filter)?filter.slice(4,-1).split(','):[];
  assert.ok(ids.length&&ids.every(id=>s.ids.has(id)),'Only exact registered IDs');
  if(method==='PATCH')assert.ok(url.pathname.endsWith('/messages')&&Object.keys(body).every(k=>['shared_entity_title','shared_entity_image','shared_entity_meta'].includes(k)));
}
function functions(file,names){const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes=source.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text));assert.equal(nodes.length,names.length);return nodes.map(n=>n.getText(source)).join('\n');}
function appSharing(client,userId,recipientId){
  const root='rork-2026-main/expo/lib/',file=root+'api/social.ts';
  const media=loadSource(root+'supabase/mediaUrls.ts',{imports:{'@/lib/supabase/client':{supabase:client}},globals:{setTimeout}});
  const ack=loadSource(root+'messages/messageAcknowledgement.ts'),userIds=loadSource(root+'api/userIds.ts');
  const code=functions(file,['isUuid','getSharedEntity','publicSupabaseMediaUrl','fetchSupabaseMediaAssetMap','fetchSupabaseMessageMediaAssetMap',
    'fetchSupabaseSyntheticShareMap','mapSupabaseMessage','sendLiveMessage']);
  const aliases=functions(root+'api/syntheticActivity.ts',['isSyntheticActivityId','rawSyntheticActivityId']);
  const account={userId,client,assertCurrent(){}};
  const api=evaluate(`const MESSAGE_HISTORY_LIMIT=200;const SYNTHETIC_ACTIVITY_PREFIX='ai:';\n${aliases}\n${code}\nmodule.exports={sendLiveMessage,fetchSupabaseSyntheticShareMap,fetchSupabaseMessageMediaAssetMap,mapSupabaseMessage};`,file,
    {globals:{...media,...ack,...userIds,URL,Crypto:crypto,withMessageAccount:async(expected,isCurrent,work)=>{assert.equal(expected,userId);assert.ok(isCurrent());return work(account);}}});
  return {send:p=>api.sendLiveMessage(p,userId),read:async rows=>{
    const shares=await api.fetchSupabaseSyntheticShareMap(rows.map(r=>({sharedEntityType:r.shared_entity_type,sharedEntityId:r.shared_entity_id})),account);
    const assets=await api.fetchSupabaseMessageMediaAssetMap(rows,account);return rows.map(r=>api.mapSupabaseMessage(r,recipientId,assets,new Set(),shares));
  }};
}
async function main(){
  validateRun(process.env,process.argv.slice(2));const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const {createClient}=createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret=k=>{const v=new Entry(k,STAGING_REF).getPassword();assert.ok(v);return v;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),fixtures:[],ids:new Set(),conversations:new Set(),receipts:new Map(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const dir=path.join('tmp/a06-ordinary-sharing-http',s.runId);fs.mkdirSync(dir,{recursive:true});
  const report={task:'A06',projectRef:STAGING_REF,runId:s.runId,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),
    migration:{version:VERSION,sha256:SOURCE_SHA},checks:[],cleanup:[],limits:['Real JWT, HTTP and Storage with actual extracted app send/preview/media/mapping functions; harness account wrapper, not native UI.',
      'Three disposable ordinary accounts; existing AI content read only. Simulated service payment metadata, no provider.',
      'No production/admin/MFA/flags/workers/schedules changes. Previously issued signed URLs retain normal expiry.']};
  const save=()=>fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  const check=(name,pass)=>{report.checks.push({name,status:pass?'PASS':'FAIL'});save();};
  const fresh=()=>{const id=crypto.randomUUID();s.ids.add(id);return id;};
  const record=data=>{const row=Array.isArray(data)?data[0]:data;if(row?.id&&row?.conversation_id){s.ids.add(row.id);s.conversations.add(row.conversation_id);s.receipts.set(row.client_message_id,row);}};
  const request=async(route,{method='GET',token=s.anon,body,raw}={})=>{
    validateRequest(route,{method,token,body},s);
    const r=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{apikey:token===s.service?s.service:s.anon,
      Authorization:`Bearer ${token}`,...(body||raw?{'Content-Type':raw?'image/png':'application/json'}:{}),...(raw?{'x-upsert':'false'}:{Prefer:'return=representation'})},
      body:raw??(body?JSON.stringify(body):undefined)});
    const bytes=Buffer.from(await r.arrayBuffer());let data;try{data=JSON.parse(bytes.toString());}catch{data=null;}
    if(r.ok&&route==='/rest/v1/rpc/send_message_idempotent')record(data);return {status:r.status,data,bytes};
  };
  const must=r=>{assert.ok([200,201,204].includes(r.status),`HTTP ${r.status}: ${r.data?.code??r.data?.error??'unknown'}`);return r.data;};
  const guardedFetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url),headers=new Headers(init.headers);assert.equal(url.origin,ORIGIN);
    validateRequest(url.pathname+url.search,{method:init.method??'GET',token:headers.get('Authorization')?.replace(/^Bearer /,''),body:typeof init.body==='string'?JSON.parse(init.body):undefined},s);
    const r=await fetch(input,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(r.ok&&url.pathname==='/rest/v1/rpc/send_message_idempotent')record(await r.clone().json());return r;
  };
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const history=(who,id)=>request(`/rest/v1/messages?id=eq.${id}&select=*`,{token:who.token}).then(must);
  const rpc=(name,body,who)=>request(`/rest/v1/rpc/${name}`,{method:'POST',token:who?.token,body});
  let before,phase='connect';save();
  try{
    await db.connect();await observer.connect();before=await readState(observer);validateApplied(before,fs.readFileSync(FILE,'utf8'));
    report.beforeFingerprint=hash(JSON.stringify(before.core));fs.writeFileSync(path.join(dir,'before.json'),JSON.stringify(before,null,2)+'\n');
    assert.ok(![...before.core.triggers,...before.core.sharing.triggers].some(r=>/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(r.function_definition)));
    phase='fixtures';
    for(const label of ['sender','recipient','actor']){
      const f={label,email:`a06-ordinary-${label}-${s.runId}@qa.invalid`,files:[]};s.fixtures.push(f);const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 sharing fixture'}}})).id;
      assert.ok(UUID.test(f.id));s.ids.add(f.id);report.fixtures=s.fixtures.map(({id,label})=>({id,label}));save();validateFixture((await identity(f.email)).rows[0],f,s.runId);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));assert.equal(session.user.id,f.id);f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));assert.equal(claims.role,'authenticated');assert.equal(claims.sub,f.id);check(`${label}: ordinary authenticated JWT`,true);
      f.client=createClient(ORIGIN,s.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${f.token}`},fetch:guardedFetch}});
    }
    const [sender,recipient,actor]=s.fixtures;
    for(const f of s.fixtures)f.app=appSharing(f.client,f.id,f===sender?recipient.id:sender.id);
    const upload=async(f,bucket,label)=>{
      const file={bucket,name:`${f.id}/a06-ordinary-${s.runId}/${label}.png`,assetId:fresh()};f.files.push(file);report.files=s.fixtures.flatMap(x=>x.files);save();
      must(await request(`/storage/v1/object/${bucket}/${file.name}`,{method:'POST',token:f.token,raw:PNG}));
      must(await request('/rest/v1/media_assets',{method:'POST',token:f.token,body:{id:file.assetId,owner_id:f.id,bucket,storage_path:file.name,mime_type:'image/png',byte_size:PNG.length,status:'approved'}}));return file;
    };
    for(const f of s.fixtures){
      f.photo=await upload(f,'profile-photos','profile');
      await db.query("insert into public.profile_photos(user_id,media_asset_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[f.id,f.photo.assetId,f.photo.name]);
      await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'visible') on conflict(user_id) do update set visibility_mode='visible'",[f.id]);
      await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 sharing fixture profile',about='A06 isolated sharing fixture.',profile_visibility='everyone',
        interests=(select array_agg(label) from(select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[f.id]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_ordinary_http')",[f.id]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_ordinary_http','{"fixture":true}'::jsonb
        from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[f.id]);
      assert.equal((await db.query('select public.is_public_dating_profile($1) as ok',[f.id])).rows[0].ok,true);
    }
    await db.query('insert into public.matches(user_a_id,user_b_id) values(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))',[sender.id,recipient.id]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[sender.id]);
    const ai=(await db.query('select id from public.beta_synthetic_profiles where public.is_visible_beta_synthetic_profile(id) order by id limit 1')).rows[0]?.id;assert.ok(UUID.test(ai||''));s.ids.add(ai);
    const synthetic=(await db.query("select distinct on(activity_type) id,activity_type from public.beta_synthetic_activities where activity_type=any($1) and public.is_visible_beta_synthetic_activity(id,array[activity_type]) order by activity_type,id",[['event','post','service']])).rows;
    assert.equal(synthetic.length,3);for(const row of synthetic)s.ids.add(row.id);
    const ids=Object.fromEntries(['event','post','service','listing','payment','missing'].map(k=>[k,fresh()]));
    const cover=await upload(actor,'event-media','event'),privateImage=await upload(sender,'message-media','private');
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility,cover_media_asset_id,cover_image_url) values($1,$2,'A06 event',now()+interval '10 days','approved','public',$3,'https://untrusted.invalid/legacy')",[ids.event,actor.id,cover.assetId]);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 post','approved','public')",[ids.post,actor.id]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 provider','A06 service','approved')",[ids.service,actor.id]);
    await db.query("insert into public.payment_transactions(id,user_id,provider,purpose,status,amount_cents,currency,metadata) values($1,$2,'a06_http_fixture','service_listing','succeeded',0,'NOK',$3)",[ids.payment,actor.id,JSON.stringify({fixture:true,runId:s.runId})]);
    await db.query("insert into public.service_listings(id,provider_id,status,payment_transaction_id) values($1,$2,'active',$3)",[ids.listing,ids.service,ids.payment]);
    const refs=[{type:'event',id:ids.event},{type:'post',id:ids.post},{type:'service',id:ids.service},{type:'profile',id:actor.id},...synthetic.map(r=>({type:r.activity_type,id:r.id,synthetic:true})),{type:'profile',id:ai,synthetic:true}];
    const body=(patch={})=>({target_user_id:recipient.id,message_client_id:fresh(),message_body:'A06 ordinary share',message_kind_value:'text',message_media_asset_id:null,message_media_uri:null,
      shared_entity_type_value:null,shared_entity_id_value:null,shared_entity_title_value:null,shared_entity_image_value:null,shared_entity_meta_value:{},attachment_storage_path:null,attachment_media_url:null,attachment_media_type:'image',...patch});
    const send=(b,who=sender)=>rpc('send_message_idempotent',b,who);const sent=[];
    phase='actual-app-sharing';
    for(const ref of refs){
      const p='shared'+ref.type[0].toUpperCase()+ref.type.slice(1),route=ref.synthetic&&ref.type!=='profile'?`ai:${ref.id}`:ref.id;
      const b=body({shared_entity_type_value:ref.type,shared_entity_id_value:ref.id,shared_entity_title_value:'Snapshot'});
      const ui=await sender.app.send({recipientId:recipient.id,text:b.message_body,clientMessageId:b.message_client_id,[p+'Id']:route,[p+'Name']:'Snapshot',[p+'Image']:'https://untrusted.invalid/tracking'});
      const saved=s.receipts.get(b.message_client_id);assert.ok(saved);sent.push({ref,b,saved,p});
      check(`${ref.synthetic?'AI':'Real'} ${ref.type}: app send canonical card`,ui[p+'Id']===route&&ui[p+'Name']&&ui[p+'Name']!=='Snapshot');
      check(`${ref.type}: saved reference without raw image`,saved.shared_entity_id===ref.id&&saved.shared_entity_image===null);
      check(`${ref.type}: exact retry receipt`,isDeepStrictEqual(must(await send(b)),saved));
      const retry=await send({...b,shared_entity_title_value:'Changed'});check(`${ref.type}: conflicting retry rejected`,retry.status===400&&retry.data?.code==='22023');
      for(const f of [sender,recipient]){
        const rows=await history(f,saved.id);check(`${ref.type}: ${f.label} reads exact stored message`,isDeepStrictEqual(rows[0],saved));
        const [view]=await f.app.read(rows);check(`${ref.type}: ${f.label} reopens canonical card`,view[p+'Id']===route&&view[p+'Name']===ui[p+'Name']);
        if(!ref.synthetic&&['event','profile'].includes(ref.type)){
          const url=new URL(view[p+'Image']);assert.equal(url.origin,ORIGIN);const r=await request(url.pathname+url.search);check(`${ref.type}: ${f.label} preview PNG bytes`,r.status===200&&r.bytes.equals(PNG));
        }
      }
    }
    phase='invalid-and-membership';
    for(const [i,patch] of [{shared_entity_type_value:'event',shared_entity_id_value:ids.missing},{shared_entity_type_value:'event',shared_entity_id_value:ids.post},
      {shared_entity_type_value:'event'},{shared_entity_id_value:ids.event},{shared_entity_type_value:'story',shared_entity_id_value:ids.event},{shared_entity_title_value:'Orphan'},
      {shared_entity_image_value:'https://untrusted.invalid/image'},{shared_entity_meta_value:{url:'bad'}},{shared_entity_meta_value:[]},
      {shared_entity_type_value:'event',shared_entity_id_value:ids.event,shared_entity_title_value:'x'.repeat(301)}].entries()){
      const r=await send(body(patch));check(`Invalid share ${i} refused`,r.status===400&&r.data?.code==='22023');
    }
    const example=sent[0];
    check('Outsider cannot read message',(await history(actor,example.saved.id)).length===0);
    const anonymousRead=await request(`/rest/v1/messages?id=eq.${example.saved.id}&select=*`);
    check('Anonymous cannot read message',([401,403].includes(anonymousRead.status)&&anonymousRead.data?.code==='42501')
      ||(anonymousRead.status===200&&Array.isArray(anonymousRead.data)&&anonymousRead.data.length===0));
    check('Anonymous send denied',denied(await send(body(),null)));
    const direct=(patch={},who=sender)=>request('/rest/v1/messages',{method:'POST',token:who.token,body:{id:fresh(),conversation_id:example.saved.conversation_id,sender_id:who.id,
      body:'Direct',message_type:'text',shared_entity_type:'event',shared_entity_id:ids.event,...patch}});
    check('Direct invalid preview cannot bypass trigger',denied(await direct({shared_entity_image:'https://untrusted.invalid/image'})));
    check('Soft-deleted insert cannot bypass trigger',denied(await direct({shared_entity_image:'https://untrusted.invalid/image',deleted_at:new Date().toISOString()})));
    check('Outsider cannot directly insert',denied(await direct({},actor)));
    check('Sender impersonation refused',denied(await direct({sender_id:actor.id})));
    const valid=must(await direct());check('Direct valid share allowed',valid[0]?.shared_entity_id===ids.event);
    const edit=await request(`/rest/v1/messages?id=eq.${example.saved.id}`,{method:'PATCH',token:sender.token,body:{shared_entity_title:'Changed'}});
    check('RLS updates no member share rows',edit.status===200&&Array.isArray(edit.data)&&edit.data.length===0&&isDeepStrictEqual((await history(sender,example.saved.id))[0],example.saved));
    phase='visibility';
    for(const [label,index,change,restore,params]of [
      ['private event',0,"update public.events set visibility='private' where id=$1","update public.events set visibility='public' where id=$1",[ids.event]],
      ['hidden event',0,"update public.events set status='hidden' where id=$1","update public.events set status='approved' where id=$1",[ids.event]],
      ['deleted event',0,'update public.events set deleted_at=now() where id=$1','update public.events set deleted_at=null where id=$1',[ids.event]],
      ['private post',1,"update public.posts set visibility='private' where id=$1","update public.posts set visibility='public' where id=$1",[ids.post]],
      ['expired service',2,"update public.service_listings set status='expired' where id=$1","update public.service_listings set status='active' where id=$1",[ids.listing]],
      ['private profile',3,"update public.profiles set profile_visibility='none' where user_id=$1","update public.profiles set profile_visibility='everyone' where user_id=$1",[actor.id]]]){
      await db.query(change,params);const item=sent[index];
      for(const f of [sender,recipient]){const [view]=await f.app.read(await history(f,item.saved.id));check(`${label}: ${f.label} retains text without stale card`,view?.text===item.saved.body&&!view[item.p+'Id']&&!view[item.p+'Image']);}
      const retry=await send(item.b);check(`${label}: old retry denied`,retry.status===400&&retry.data?.code==='22023');
      check(`${label}: fresh send denied`,denied(await send({...item.b,message_client_id:fresh()})));
      await db.query(restore,params);check(`${label}: restored exact receipt`,isDeepStrictEqual(must(await send(item.b)),item.saved));
    }
    await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[recipient.id,actor.id]);
    check('Recipient block suppresses its card',!(await recipient.app.read(await history(recipient,example.saved.id)))[0].sharedEventId);
    check('Sender retains its separately authorized card',(await sender.app.read(await history(sender,example.saved.id)))[0].sharedEventId===ids.event);
    await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2',[recipient.id,actor.id]);
    for(const mode of ['blur_until_match','blur_until_approved']){
      await db.query('update public.profile_photo_privacy_settings set visibility_mode=$1 where user_id=$2',[mode,actor.id]);
      const [view]=await recipient.app.read(await history(recipient,sent[3].saved.id));check(`${mode}: profile card without private photo`,view.sharedProfileId===actor.id&&!view.sharedProfileImage);
      check(`${mode}: direct signing denied`,denied(await request(`/storage/v1/object/sign/profile-photos/${actor.photo.name}`,{method:'POST',token:recipient.token,body:{expiresIn:60}})));
    }
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1",[actor.id]);
    await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[sender.id,recipient.id]);
    check('Blocked conversation send denied',denied(await send(body())));check('Blocked conversation history hidden',(await history(recipient,example.saved.id)).length===0);
    await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2',[sender.id,recipient.id]);
    phase='attachment';
    const imageBody=body({message_kind_value:'image',message_media_asset_id:privateImage.assetId,attachment_storage_path:privateImage.name,shared_entity_type_value:'event',shared_entity_id_value:ids.event});
    const image=must(await send(imageBody));check('Shared attachment exact retry',isDeepStrictEqual(must(await send(imageBody)),image));
    const [view]=await recipient.app.read(await history(recipient,image.id));const url=new URL(view.mediaUri);const bytes=await request(url.pathname+url.search);
    check('Recipient shared attachment returns exact PNG bytes',bytes.status===200&&bytes.bytes.equals(PNG));
    check('Public cover cannot be private attachment',denied(await send({...imageBody,message_client_id:fresh(),message_media_asset_id:cover.assetId,attachment_storage_path:cover.name})));
    const plain=must(await send(body()));check('Plain text still sendable',plain.message_type==='text'&&plain.shared_entity_id===null);
  }catch(error){report.failure={phase,message:error.message};}
  finally{
    try{
      for(const f of s.fixtures){const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(rows.length){validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;}}
      const users=s.fixtures.filter(f=>f.cleanupValidated).map(f=>f.id);
      if(users.length){
        const found=(await observer.query('select distinct conversation_id from public.conversation_members where user_id=any($1)',[users])).rows;for(const row of found)s.conversations.add(row.conversation_id);
        for(const id of s.conversations){const members=(await observer.query('select user_id from public.conversation_members where conversation_id=$1',[id])).rows;
          assert.ok(members.length&&members.every(row=>users.includes(row.user_id)));await db.query('delete from public.conversations where id=$1',[id]);}
      }
      for(const f of s.fixtures){
        if(!f.cleanupValidated){report.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
        await db.query('delete from public.service_providers where owner_id=$1',[f.id]);
        await db.query("delete from public.payment_transactions where user_id=$1 and provider='a06_http_fixture' and metadata->>'runId'=$2",[f.id,s.runId]);
        await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_ordinary_http' and evidence='{\"fixture\":true}'::jsonb",[f.id]);
        for(const bucket of BUCKETS){const prefixes=f.files.filter(x=>x.bucket===bucket).map(x=>x.name);if(prefixes.length)must(await request(`/storage/v1/object/${bucket}`,{method:'DELETE',token:s.service,body:{prefixes}}));}
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,(select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.profiles where user_id=$1) as profiles,(select count(*)::int from public.messages where sender_id=$1) as messages,
          (select count(*)::int from public.conversations where id=any($2::uuid[])) as conversations,(select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents,
          (select count(*)::int from storage.objects where bucket_id=any($3) and name=any($4)) as files`,[f.id,[...s.conversations],BUCKETS,f.files.map(x=>x.name)])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residue remains');report.cleanup.push({label:f.label,status:'PASS',residue});save();
      }
    }catch(error){report.cleanup.push({status:'FAIL',message:error.message});}
    if(before)try{const after=await readState(observer);report.afterFingerprint=hash(JSON.stringify(after.core));
      check('Schema, permissions, flags and ledger unchanged by tests',report.afterFingerprint===report.beforeFingerprint);
      check('Existing identities, MFA, content, messages and queues unchanged after cleanup',isDeepStrictEqual(after.data,before.data));
      fs.writeFileSync(path.join(dir,'after.json'),JSON.stringify(after,null,2)+'\n');}catch(error){report.afterFailure=error.message;}
    await db.end();await observer.end();report.finishedAt=new Date().toISOString();
    report.status=report.failure||report.afterFailure||report.cleanup.some(x=>x.status==='FAIL')||report.checks.some(x=>x.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({status:report.status,runId:s.runId,checks:report.checks.length,failed:report.checks.filter(x=>x.status==='FAIL'),failure:report.failure,cleanup:report.cleanup,evidence:path.join(dir,'results.json')},null,2));
    if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={PURPOSE,ORIGIN,validateRun,validateFixture,validateObject,validateRequest,appSharing};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
