const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {readState,validateApplied,FILE}=require('./a06-activate-stage-identity-lock.cjs');
const PURPOSE='a06_rsvp_capacity_http',ORIGIN=`https://${STAGING_REF}.supabase.co`;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.deepEqual(args,['--disposable-fixtures','--confirm-cleanup']);}
function validateFixture(row,f,runId){assert.ok(row&&UUID.test(row.id)&&UUID.test(runId));assert.ok(!f.id||row.id===f.id);assert.equal(row.email,f.email);assert.equal(row.purpose,PURPOSE);assert.equal(row.run_id,runId);assert.ok(!row.role||row.role==='member','Never touch an administrator');}
function validateRequest(route,{method,token,body},s){
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  const ids=s.fixtures.map(f=>f.id).filter(Boolean);
  if(token===s.service){
    if(route==='/auth/v1/admin/users'&&method==='POST'){
      assert.ok(s.fixtures.some(f=>f.email===body.email));assert.match(body.email,new RegExp(`^a06-rsvp-(host|first|second)-${s.runId}@qa\\.invalid$`));
      assert.deepEqual(Object.keys(body).sort(),['email','email_confirm','password','user_metadata']);assert.equal(body.email_confirm,true);
      assert.deepEqual(body.user_metadata,{purpose:PURPOSE,run_id:s.runId,display_name:'RSVP fixture'});return;
    }
    const id=route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];assert.ok(method==='DELETE'&&UUID.test(id||'')&&s.fixtures.some(f=>f.id===id&&f.cleanupValidated));return;
  }
  if(route==='/auth/v1/token?grant_type=password'){assert.equal(method,'POST');assert.equal(token,s.anon);assert.ok(s.fixtures.some(f=>f.email===body.email));assert.deepEqual(Object.keys(body).sort(),['email','password']);return;}
  assert.ok(token===s.anon||s.fixtures.some(f=>f.token&&f.token===token));
  if(u.pathname.startsWith('/rest/v1/rpc/')){
    assert.equal(method,'POST');assert.equal(u.search,'');
    if(u.pathname==='/rest/v1/rpc/get_event_rsvp_summaries'){assert.deepEqual(body,{requested_event_ids:[s.event]});return;}
    if(u.pathname==='/rest/v1/rpc/beta_synthetic_activity_engagement'){assert.deepEqual(body,{activity_ids:[s.aiEvent]});return;}
    assert.equal(u.pathname,'/rest/v1/rpc/set_beta_synthetic_activity_interaction');assert.deepEqual(Object.keys(body).sort(),['activity_id_value','enabled_value','interaction_type_value']);
    assert.equal(body.activity_id_value,s.aiEvent);assert.equal(body.interaction_type_value,'rsvp');assert.equal(typeof body.enabled_value,'boolean');return;
  }
  assert.equal(u.pathname,'/rest/v1/event_rsvps');assert.ok(['GET','POST','PATCH','DELETE'].includes(method));
  assert.ok([...u.searchParams.keys()].every(k=>['select','on_conflict','event_id','user_id'].includes(k)));
  assert.deepEqual(u.searchParams.getAll('select'),['event_id,user_id,status']);
  if(method==='POST'){
    assert.deepEqual(u.searchParams.getAll('on_conflict'),['event_id,user_id']);assert.ok(!u.searchParams.has('event_id')&&!u.searchParams.has('user_id'));
    assert.deepEqual(Object.keys(body).sort(),['event_id','status','user_id']);assert.equal(body.event_id,s.event);assert.ok(ids.includes(body.user_id));assert.ok(['going','interested'].includes(body.status));
  }else{
    assert.deepEqual(u.searchParams.getAll('event_id'),['eq.'+s.event]);assert.equal(u.searchParams.getAll('user_id').length,1);assert.ok(ids.some(id=>u.searchParams.get('user_id')==='eq.'+id));assert.ok(!u.searchParams.has('on_conflict'));
    if(method==='PATCH')assert.deepEqual(body,{status:'going'});else assert.equal(body,undefined);
  }
}
async function snapshot(db){return {core:await readState(db),rsvpData:(await db.query("select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(r)::text,'|' order by event_id,user_id),'')) as digest from public.event_rsvps r")).rows,
  rsvpFunctions:(await db.query("select proname,pg_get_functiondef(p.oid) as definition,proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in ('guard_event_rsvp_capacity','guard_event_rsvp_visible_target','get_event_rsvp_summaries','guard_synthetic_event_rsvp_capacity') order by proname")).rows,
  rsvpTriggers:(await db.query("select tgrelid::regclass::text as table_name,tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t where tgrelid in ('public.event_rsvps'::regclass,'public.beta_synthetic_activity_interactions'::regclass) and not tgisinternal order by tgrelid::regclass::text,tgname")).rows};}
async function ordinary(db,id){
  await db.query('begin read write');await db.query("set local statement_timeout='15s'");await db.query("set local idle_in_transaction_session_timeout='20s'");
  await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role','authenticated',true)",[JSON.stringify({role:'authenticated',sub:id}),id]);
  await db.query('set local role authenticated');const row=(await db.query('select current_user as role,auth.uid() as id,public.is_admin() as admin,pg_backend_pid() as pid')).rows[0];
  assert.equal(row.role,'authenticated');assert.equal(row.id,id);assert.equal(row.admin,false);return row.pid;
}
async function race({options,observer,event,first,second,mode,check}){
  const {Client}=require('pg'),a=new Client(options),b=new Client(options);let pending;
  const query="insert into public.event_rsvps(event_id,user_id,status) values($1,$2,'going') on conflict(event_id,user_id) do update set status='going' returning user_id";
  try{
    await a.connect();await b.connect();const pidA=await ordinary(a,first),pidB=await ordinary(b,mode==='same-actor'?first:second);
    check(mode+': independent ordinary database sessions',pidA!==pidB);
    await a.query(query,[event,first]);pending=b.query(query,[event,mode==='same-actor'?first:second]).then(value=>({value}),error=>({error}));
    let waiting=false;for(let i=0;i<60;i++){const blockers=(await observer.query('select pg_blocking_pids($1) as blockers',[pidB])).rows[0].blockers;if(blockers.includes(pidA)){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,50));}
    check(mode+': second transaction actually blocked by first',waiting);await a.query(mode==='winner-rollback'?'rollback':'commit');
    const reply=await pending;
    if(mode==='winner-commit'){check(mode+': second last-slot request rejected',reply.error?.code==='P0001');await b.query('rollback');}
    else{assert.ifError(reply.error);check(mode+': second request accepted after lock release',reply.value.rows.length===1);await b.query('commit');}
    const rows=(await observer.query("select user_id from public.event_rsvps where event_id=$1 and status='going' order by user_id",[event])).rows;
    check(mode+': exactly two occupied seats',rows.length===2);check(mode+': correct final contender owns last seat',rows.some(r=>r.user_id===(mode==='winner-rollback'?second:first)));
  }finally{await a.query('rollback').catch(()=>undefined);if(pending)await pending;await b.query('rollback').catch(()=>undefined);await a.end();await b.end();}
}
async function main(){
  validateRun(process.env,process.argv.slice(2));const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const secret=k=>{const v=new Entry(k,STAGING_REF).getPassword();assert.ok(v);return v;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),fixtures:[],event:crypto.randomUUID(),aiEvent:crypto.randomUUID(),aiActor:crypto.randomUUID(),photo:crypto.randomUUID(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const directory=path.join('tmp/a06-rsvp-capacity',s.runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId:s.runId,projectRef:STAGING_REF,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),checks:[],diagnostics:[],cleanup:[],limits:['Ordinary RSVP: controlled overlapping authenticated PostgreSQL transactions plus actual Auth/HTTP checks.','AI RSVP: actual Auth/HTTP capacity diagnostic, not a passing capacity acceptance test if overselling is observed.','Only disposable member/content fixtures; no admin/MFA, production, flags, schedules or schema changed.']};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});save();assert.ok(pass,name);};
  const request=async(route,{method='GET',token=s.anon,body}={})=>{
    validateRequest(route,{method,token,body},s);const response=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{apikey:token===s.service?s.service:s.anon,Authorization:`Bearer ${token}`,'Content-Type':'application/json',Prefer:'return=representation,resolution=merge-duplicates'},body:body?JSON.stringify(body):undefined});let data;try{data=await response.json();}catch{data=null;}return {status:response.status,data};
  };
  const must=r=>{assert.ok([200,201,204].includes(r.status),`HTTP ${r.status}: ${r.data?.code??r.data?.error??'unknown'}`);return r.data;};
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const route=f=>`/rest/v1/event_rsvps?event_id=eq.${s.event}&user_id=eq.${f.id}&select=event_id,user_id,status`;
  const join=(f,status='going',as=f)=>request('/rest/v1/event_rsvps?on_conflict=event_id,user_id&select=event_id,user_id,status',{method:'POST',token:as?.token,body:{event_id:s.event,user_id:f.id,status}});
  const leave=f=>request(route(f),{method:'DELETE',token:f.token});
  const summary=async f=>must(await request('/rest/v1/rpc/get_event_rsvp_summaries',{method:'POST',token:f.token,body:{requested_event_ids:[s.event]}}));
  const ai=(f,enabled)=>request('/rest/v1/rpc/set_beta_synthetic_activity_interaction',{method:'POST',token:f.token,body:{activity_id_value:s.aiEvent,interaction_type_value:'rsvp',enabled_value:enabled}});
  let before,phase='preflight';save();
  try{
    await db.connect();await observer.connect();before=await snapshot(observer);validateApplied(before.core,fs.readFileSync(FILE,'utf8'));result.beforeFingerprint=hash(JSON.stringify(before));fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    const scan=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){if(key==='function_definition'&&typeof value==='string')assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value));else if(value&&typeof value==='object')scan(value);}};scan(before);
    phase='fixtures';
    for(const label of ['host','first','second']){
      const f={label,email:`a06-rsvp-${label}-${s.runId}@qa.invalid`};s.fixtures.push(f);const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'RSVP fixture'}}})).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId);result.fixtures=s.fixtures.map(({id,label})=>({id,label}));save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));assert.equal(session.user.id,f.id);f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));check(label+': ordinary authenticated JWT',claims.role==='authenticated'&&claims.sub===f.id);
    }
    const [host,first,second]=s.fixtures;result.contentFixtures={event:s.event,aiEvent:s.aiEvent,aiActor:s.aiActor,photo:s.photo};save();
    await db.query("update public.profiles set birthday='1997-04-12',gender='female',bio='Disposable RSVP fixture',about='Disposable RSVP capacity test account.',profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1",[host.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_rsvp_http')",[host.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_rsvp_http','{"fixture":true}'::jsonb from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[host.id]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[s.photo,host.id,`${host.id}/a06-rsvp.png`]);
    check('Fixture host is publicly launch ready',(await db.query('select public.is_public_dating_profile($1) as ok',[host.id])).rows[0].ok);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,capacity,status,visibility) values($1,$2,'Disposable RSVP capacity fixture',now()+interval '7 days',2,'approved','public')",[s.event,host.id]);
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[s.aiActor,'a06-rsvp-'+s.runId]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'event',jsonb_build_object('attendees',4,'maxAttendees',5,'startsAt',now()+interval '7 days'),true,'available',now())",[s.aiEvent,'a06-rsvp-'+s.runId,s.aiActor]);
    phase='controlled-concurrency';
    for(const mode of ['winner-commit','winner-rollback','same-actor']){
      await db.query('delete from public.event_rsvps where event_id=$1',[s.event]);must(await join(host));
      await race({options,observer,event:s.event,first:first.id,second:second.id,mode,check});
      const counts=await summary(first);check(mode+': HTTP aggregate confirms full capacity',counts.length===1&&Number(counts[0].going_count)===2);
    }
    phase='ordinary-http';
    must(await join(first));check('Repeated own RSVP is idempotent',Number((await summary(first))[0].going_count)===2);
    const full=await join(second);check('HTTP last slot rejects third attendee',full.status===400&&full.data?.code==='P0001');
    must(await join(second,'interested'));const promote=await request(route(second),{method:'PATCH',token:second.token,body:{status:'going'}});
    check('Interested-to-going cannot bypass capacity',promote.status===400&&promote.data?.code==='P0001');
    must(await leave(first));check('Cancellation releases one place',Number((await summary(second))[0].going_count)===1);
    const forged=await join(first,'going',second);check('Cannot RSVP as another attendee',forged.status===403&&forged.data?.code==='42501');
    const anonymous=await join(first,'going',null);check('Anonymous RSVP denied',[401,403].includes(anonymous.status));
    must(await join(second));check('Waiting attendee can take released place',Number((await summary(second))[0].going_count)===2);
    const otherDelete=await request(route(second),{method:'DELETE',token:first.token});check('Cannot cancel another attendee',otherDelete.status===200&&Array.isArray(otherDelete.data)&&otherDelete.data.length===0);
    check('Other attendee remains going',(await summary(second))[0].current_status==='going');
    phase='ai-capacity-diagnostic';
    const a=must(await ai(first,true)),b=await ai(second,true);check('AI first real attendee takes last advertised place',a.enabled===true&&a.count===1);
    const rows=must(await request('/rest/v1/rpc/beta_synthetic_activity_engagement',{method:'POST',token:first.token,body:{activity_ids:[s.aiEvent]}}));
    const oversold=b.status===200&&b.data?.enabled===true&&Number(rows[0]?.rsvp_count)===2;
    result.diagnostics.push({name:'AI advertised capacity',seededAttendees:4,maxAttendees:5,realRsvps:Number(rows[0]?.rsvp_count),secondStatus:b.status,oversold});save();
    check('AI diagnostic is conclusive',oversold||b.status===400&&b.data?.code==='P0001'&&Number(rows[0]?.rsvp_count)===1);
    if(oversold)result.defects=['AI RSVP accepts another attendee after its advertised last place is taken (4 seeded + 2 real > 5).'];
    must(await ai(first,false));must(await ai(second,false));check('AI fixture cancellations remove real RSVPs',(await db.query("select count(*)::int as count from public.beta_synthetic_activity_interactions where activity_id=$1 and interaction_type='rsvp'",[s.aiEvent])).rows[0].count===0);
  }catch(error){result.failure={phase,message:error.message};}
  finally{
    try{
      for(const f of s.fixtures){const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(rows.length){validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;}}
      await db.query('delete from public.beta_synthetic_activities where id=$1 and actor_profile_id=$2 and seed_key=$3',[s.aiEvent,s.aiActor,'a06-rsvp-'+s.runId]);
      await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[s.aiActor,'a06-rsvp-'+s.runId]);
      for(const f of [...s.fixtures].reverse()){
        if(!f.cleanupValidated){result.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
        await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_rsvp_http' and evidence='{\"fixture\":true}'::jsonb",[f.id]);
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,(select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.profiles where user_id=$1) as profiles,(select count(*)::int from public.event_rsvps where user_id=$1) as rsvps,
          (select count(*)::int from public.events where organizer_id=$1) as events,(select count(*)::int from public.notifications where user_id=$1) as notifications,
          (select count(*)::int from public.beta_synthetic_activity_interactions where user_id=$1 or activity_id=$2) as ai_rsvps,
          (select count(*)::int from public.beta_synthetic_activities where id=$2) as ai_event,(select count(*)::int from public.beta_synthetic_profiles where id=$3) as ai_actor`,[f.id,s.aiEvent,s.aiActor])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residues remain');result.cleanup.push({label:f.label,status:'PASS',residue});save();
      }
    }catch(error){result.cleanup.push({status:'FAIL',message:error.message});}
    if(before)try{const after=await snapshot(observer);validateApplied(after.core,fs.readFileSync(FILE,'utf8'));result.afterFingerprint=hash(JSON.stringify(after));check('Independent readback: existing data/schema/grants/flags/MFA unchanged',result.beforeFingerprint===result.afterFingerprint);fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');}catch(error){result.afterFailure=error.message;}
    await db.end();await observer.end();result.finishedAt=new Date().toISOString();result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')?'FAIL':result.defects?.length?'DIAGNOSTIC_COMPLETE':'PASS';save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,defects:result.defects,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest,snapshot,ordinary,race};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
