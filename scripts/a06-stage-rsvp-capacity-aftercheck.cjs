const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-rsvp-capacity.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:baseValidateRequest,ordinary}=require('./a06-stage-rsvp-capacity-check.cjs');

function validateRequest(route,request,s){
  // This aftercheck has no ordinary-event writes; use only Auth and the two AI RPCs.
  const u=new URL(route,ORIGIN);
  assert.ok(u.pathname.startsWith('/auth/v1/')||['/rest/v1/rpc/set_beta_synthetic_activity_interaction','/rest/v1/rpc/beta_synthetic_activity_engagement'].includes(u.pathname));
  baseValidateRequest(route,request,s);
}
async function race({options,observer,event,first,second,mode,check}){
  assert.ok(['winner-commit','winner-rollback','same-actor'].includes(mode));
  const {Client}=require('pg'),a=new Client(options),b=new Client(options);let pending;
  const query="select public.set_beta_synthetic_activity_interaction($1,'rsvp',true,null) as receipt";
  try{
    await a.connect();await b.connect();const pidA=await ordinary(a,first),pidB=await ordinary(b,mode==='same-actor'?first:second);
    check(mode+': independent ordinary database sessions',pidA!==pidB);
    const ack=(await a.query(query,[event])).rows[0].receipt;
    check(mode+': first transaction takes one real seat',ack.enabled===true&&ack.count===1);
    pending=b.query(query,[event]).then(value=>({value}),error=>({error}));
    let waiting=false;
    for(let i=0;i<60;i++){
      const blockers=(await observer.query('select pg_blocking_pids($1) as blockers',[pidB])).rows[0].blockers;
      if(blockers.includes(pidA)){waiting=true;break;}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    check(mode+': second request is blocked by the first transaction',waiting);
    await a.query(mode==='winner-rollback'?'rollback':'commit');const reply=await pending;
    if(mode==='winner-commit'){
      check(mode+': no overbooking after first commit',reply.error?.code==='P0001');await b.query('rollback');
    }else{
      assert.ifError(reply.error);const receipt=reply.value.rows[0].receipt;
      check(mode+': waiting request succeeds with exactly one real attendee',receipt.enabled===true&&receipt.count===1);await b.query('commit');
    }
    const rows=(await observer.query("select user_id from public.beta_synthetic_activity_interactions where activity_id=$1 and interaction_type='rsvp'",[event])).rows;
    check(mode+': exactly one committed real RSVP',rows.length===1);
    check(mode+': correct member owns last advertised seat',rows[0]?.user_id===(mode==='winner-rollback'?second:first));
  }finally{
    await a.query('rollback').catch(()=>undefined);if(pending)await pending;
    await b.query('rollback').catch(()=>undefined);await a.end();await b.end();
  }
}
async function main(){
  validateRun(process.env,process.argv.slice(2));const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const secret=k=>{const value=new Entry(k,STAGING_REF).getPassword();assert.ok(value);return value;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),fixtures:[],aiEvent:crypto.randomUUID(),aiActor:crypto.randomUUID(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const directory=path.join('tmp/a06-rsvp-capacity-http',s.runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId:s.runId,projectRef:STAGING_REF,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),migration:{version:VERSION,sha256:SOURCE_SHA},checks:[],cleanup:[],limits:[
    'Controlled overlapping PostgreSQL transactions use authenticated member roles; separate HTTP checks use real Auth JWTs.',
    'Two simultaneous HTTP requests are dispatched together; proven transaction overlap is established by the controlled database tests.',
    'No native UI, app save wrapper, expired-event acceptance or concurrent administrative capacity edits claimed.',
    'Disposable ordinary accounts/AI content only; no existing admin/MFA, production, flags, schedules or schema changed by aftercheck.'
  ]};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});save();assert.ok(pass,name);};
  const request=async(route,{method='GET',token=s.anon,body}={})=>{
    validateRequest(route,{method,token,body},s);
    const response=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{apikey:token===s.service?s.service:s.anon,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    let data;try{data=await response.json();}catch{data=null;}return {status:response.status,data};
  };
  const must=r=>{assert.ok([200,201,204].includes(r.status),`HTTP ${r.status}: ${r.data?.code??r.data?.error??'unknown'}`);return r.data;};
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const ai=(f,enabled)=>request('/rest/v1/rpc/set_beta_synthetic_activity_interaction',{method:'POST',token:f?.token,body:{activity_id_value:s.aiEvent,interaction_type_value:'rsvp',enabled_value:enabled}});
  const engagement=async f=>{
    const rows=must(await request('/rest/v1/rpc/beta_synthetic_activity_engagement',{method:'POST',token:f.token,body:{activity_ids:[s.aiEvent]}}));
    assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0].activity_id===s.aiEvent);return rows[0];
  };
  const reset=async payload=>{
    const target=(await observer.query('select seed_key,actor_profile_id from public.beta_synthetic_activities where id=$1',[s.aiEvent])).rows[0];
    assert.deepEqual(target,{seed_key:'a06-rsvp-'+s.runId,actor_profile_id:s.aiActor});
    await db.query("delete from public.beta_synthetic_activity_interactions where activity_id=$1 and user_id=any($2::uuid[]) and interaction_type='rsvp'",[s.aiEvent,s.fixtures.map(f=>f.id)]);
    const updated=await db.query('update public.beta_synthetic_activities set payload=$2 where id=$1 and seed_key=$3',[s.aiEvent,JSON.stringify(payload),'a06-rsvp-'+s.runId]);assert.equal(updated.rowCount,1);
  };
  let before,phase='preflight';save();
  try{
    await db.connect();await observer.connect();before=await readState(observer);validateApplied(before,fs.readFileSync(FILE,'utf8'));
    result.beforeFingerprint=hash(JSON.stringify(before));fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    const scan=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
      if(key==='function_definition'&&typeof value==='string')assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value));else if(value&&typeof value==='object')scan(value);
    }};scan(before);
    phase='fixtures';
    for(const label of ['first','second','host']){
      const f={label,email:`a06-rsvp-${label}-${s.runId}@qa.invalid`};s.fixtures.push(f);const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'RSVP fixture'}}})).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId);result.fixtures=s.fixtures.map(({id,label})=>({id,label}));save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));assert.equal(session.user.id,f.id);f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));check(label+': ordinary authenticated JWT',claims.role==='authenticated'&&claims.sub===f.id);
    }
    const [first,second]=s.fixtures;result.contentFixtures={aiEvent:s.aiEvent,aiActor:s.aiActor};save();
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[s.aiActor,'a06-rsvp-'+s.runId]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'event','{\"attendees\":4,\"maxAttendees\":5}',true,'available',now())",[s.aiEvent,'a06-rsvp-'+s.runId,s.aiActor]);
    phase='controlled-concurrency';
    for(const mode of ['winner-commit','winner-rollback','same-actor']){
      await reset({attendees:4,maxAttendees:5});
      await race({options,observer,event:s.aiEvent,first:first.id,second:second.id,mode,check});
      for(const f of [first,second]){
        const state=await engagement(f);check(mode+': HTTP count/member state '+f.label,Number(state.rsvp_count)===1&&state.rsvp===(f.id===(mode==='winner-rollback'?second.id:first.id)));
      }
    }
    phase='actual-http';await reset({attendees:4,maxAttendees:5});
    const replies=await Promise.all([ai(first,true),ai(second,true)]);
    check('Concurrent HTTP dispatch: exactly one winner',replies.filter(r=>r.status===200&&r.data?.enabled===true&&r.data?.count===1).length===1);
    check('Concurrent HTTP dispatch: other request rejected as full',replies.filter(r=>r.status===400&&r.data?.code==='P0001').length===1);
    const winner=replies[0].status===200?first:second,loser=winner===first?second:first;
    check('Advertised capacity is not exceeded',4+Number((await engagement(winner)).rsvp_count)===5);
    check('Losing member has no RSVP',(await engagement(loser)).rsvp===false);
    for(let i=0;i<3;i++)check('Winner repeat '+i+' stays singular',must(await ai(winner,true)).count===1);
    const full=await ai(loser,true);check('Later HTTP join still rejected at capacity',full.status===400&&full.data?.code==='P0001');
    const anonymous=await ai(null,true);check('Anonymous RSVP denied',[401,403].includes(anonymous.status));
    check('Nonmember cancellation does not remove winner',must(await ai(loser,false)).count===1&&(await engagement(winner)).rsvp===true);
    check('Winner cancellation frees last seat',must(await ai(winner,false)).count===0);
    check('Losing member can take freed seat',must(await ai(loser,true)).count===1&&(await engagement(loser)).rsvp===true);
    const again=await ai(winner,true);check('Former winner cannot overbook replacement',again.status===400&&again.data?.code==='P0001');
    phase='capacity-variants';
    for(const payload of [{},{attendees:4,maxAttendees:0},{attendees:null,maxAttendees:null}]){
      await reset(payload);let n=0;
      for(const f of s.fixtures)check('Unlimited '+JSON.stringify(payload)+': member '+f.label,must(await ai(f,true)).count===++n);
      check('Unlimited aggregate is exactly three',Number((await engagement(first)).rsvp_count)===3);
    }
    await reset({maxAttendees:1});check('Missing seeded count defaults to zero',must(await ai(first,true)).count===1);
    const one=await ai(second,true);check('Real-only one-seat event enforced',one.status===400&&one.data?.code==='P0001');
    for(const attendees of [5,6]){
      await reset({attendees,maxAttendees:5});const r=await ai(first,true);check('Seed occupancy '+attendees+' denies extra RSVP',r.status===400&&r.data?.code==='P0001');
    }
    for(const payload of [{attendees:4,maxAttendees:'5'},{attendees:-1,maxAttendees:5},{attendees:4,maxAttendees:1.5}]){
      await reset(payload);const r=await ai(first,true);check('Invalid capacity fails closed '+JSON.stringify(payload),r.status===400&&r.data?.code==='22023');
      check('Invalid capacity stores no RSVP',Number((await engagement(first)).rsvp_count)===0);
    }
    await reset({maxAttendees:1});must(await ai(first,true));
    await db.query("update public.beta_synthetic_activities set payload='{\"maxAttendees\":\"bad\"}' where id=$1 and seed_key=$2",[s.aiEvent,'a06-rsvp-'+s.runId]);
    check('Cancellation works after invalid capacity metadata',must(await ai(first,false)).count===0);
  }catch(error){result.failure={phase,message:error.message};}
  finally{
    try{
      for(const f of s.fixtures){const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(rows.length){validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;}}
      await db.query('delete from public.beta_synthetic_activities where id=$1 and actor_profile_id=$2 and seed_key=$3',[s.aiEvent,s.aiActor,'a06-rsvp-'+s.runId]);
      await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[s.aiActor,'a06-rsvp-'+s.runId]);
      for(const f of s.fixtures){
        if(!f.cleanupValidated){result.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.beta_synthetic_activity_interactions where user_id=$1 or activity_id=$2) as rsvps,
          (select count(*)::int from public.beta_synthetic_activities where id=$2) as activity,(select count(*)::int from public.beta_synthetic_profiles where id=$3) as actor`,[f.id,s.aiEvent,s.aiActor])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residues remain');result.cleanup.push({label:f.label,status:'PASS',residue});save();
      }
    }catch(error){result.cleanup.push({status:'FAIL',message:error.message});}
    if(before)try{
      const after=await readState(observer);validateApplied(after,fs.readFileSync(FILE,'utf8'));result.afterFingerprint=hash(JSON.stringify(after));
      check('Independent readback: existing data/schema/grants/flags/MFA/ledger unchanged',result.beforeFingerprint===result.afterFingerprint);
      fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');
    }catch(error){result.afterFailure=error.message;}
    await db.end();await observer.end();result.finishedAt=new Date().toISOString();
    result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest,race};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
