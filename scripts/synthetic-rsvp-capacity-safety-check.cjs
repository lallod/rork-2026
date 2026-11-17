const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,validateRun,validateCandidate}=require('./a06-rsvp-capacity-candidate-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
test('Exact candidate and staging rollback invocation required',()=>{
  assert.equal(hash(fs.readFileSync(FILE)),SOURCE_SHA);
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--candidate-rollback']);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
});
test('Only the exact new private trigger and function are accepted',()=>{
  const before={data:[1],rsvpFunctions:[],rsvpTriggers:[]},after=structuredClone(before);
  after.rsvpFunctions.push({proname:'guard_synthetic_event_rsvp_capacity',acl:'{postgres=X/postgres}'});
  after.rsvpTriggers.push({tgname:'synthetic_event_rsvps_capacity_guard',definition:'CREATE TRIGGER synthetic_event_rsvps_capacity_guard BEFORE INSERT OR UPDATE ON public.beta_synthetic_activity_interactions FOR EACH ROW EXECUTE FUNCTION guard_synthetic_event_rsvp_capacity()'});
  validateCandidate(before,after);
  for(const change of [x=>x.data.push(2),x=>x.rsvpFunctions[0].acl='public',x=>x.rsvpTriggers.pop(),x=>x.rsvpTriggers[0].definition='other']){const copy=structuredClone(after);change(copy);assert.throws(()=>validateCandidate(before,copy));}
});
test('Candidate probe never commits and requires independent clean readback',()=>{
  const source=fs.readFileSync(require.resolve('./a06-rsvp-capacity-candidate-check.cjs'),'utf8');
  assert.doesNotMatch(source,/query\(['"]commit['"]\)/i);
  for(const part of ['snapshot(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(result.residue).every(n=>n===0)','assert.equal(hash(sql),SOURCE_SHA)','validateCandidate(before,candidate)'])assert.ok(source.includes(part));
});
test('Actual RPC and capacity trigger preserve the advertised RSVP contract',async t=>{
  const db=new PGlite(),a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',event='00000000-0000-4000-8000-000000000003';
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
      create function public.require_real_active_profile(uuid,text) returns void language plpgsql as $$begin return;end;$$;
      create table public.beta_synthetic_activities(id uuid primary key,activity_type text,payload jsonb,visible boolean default true);
      create function public.is_visible_beta_synthetic_activity(uuid,text[]) returns boolean language sql as $$select auth.uid() is not null and exists(select 1 from public.beta_synthetic_activities where id=$1 and visible)$$;
      create table public.beta_synthetic_activity_interactions(activity_id uuid references public.beta_synthetic_activities(id),user_id uuid,interaction_type text,reaction text,updated_at timestamptz,primary key(activity_id,user_id,interaction_type));
      alter default privileges grant execute on functions to anon,authenticated,service_role;`);
    const rpcSql=fs.readFileSync('supabase/migrations/202609290009_reaction_value_contracts.sql','utf8').split('CREATE OR REPLACE FUNCTION public.set_beta_synthetic_activity_interaction')[1];assert.ok(rpcSql);
    await db.exec('CREATE OR REPLACE FUNCTION public.set_beta_synthetic_activity_interaction'+rpcSql);await db.exec(fs.readFileSync(FILE,'utf8'));
    const reset=async payload=>{await db.exec('delete from public.beta_synthetic_activity_interactions');await db.query("insert into public.beta_synthetic_activities values($1,'event',$2,true) on conflict(id) do update set payload=$2,visible=true,activity_type='event'",[event,JSON.stringify(payload)]);};
    const rpc=async(user,enabled=true,type='rsvp')=>{await db.query("select set_config('test.user',$1,false)",[user]);return (await db.query('select public.set_beta_synthetic_activity_interaction($1,$2,$3,null) as receipt',[event,type,enabled])).rows[0].receipt;};
    await t.test('Advertised last seat includes seeded attendees',async()=>{await reset({attendees:4,maxAttendees:5});assert.equal((await rpc(a)).count,1);await assert.rejects(()=>rpc(b),e=>e.code==='P0001');});
    await t.test('Own retries are idempotent when full',async()=>{for(let i=0;i<3;i++)assert.equal((await rpc(a)).count,1);});
    await t.test('Save is unrelated to capacity',async()=>{assert.equal((await rpc(b,true,'save')).enabled,true);});
    await t.test('Cancellation frees last seat without deleting other interactions',async()=>{assert.equal((await rpc(a,false)).count,0);assert.equal((await rpc(b)).count,1);assert.equal((await db.query("select count(*)::int as n from public.beta_synthetic_activity_interactions where interaction_type='save'")).rows[0].n,1);});
    await t.test('Former attendee cannot rejoin a now-full event',async()=>{await assert.rejects(()=>rpc(a),e=>e.code==='P0001');});
    for(const payload of [{},{attendees:10},{attendees:null,maxAttendees:null},{attendees:4,maxAttendees:0}])await t.test('Unlimited default '+JSON.stringify(payload),async()=>{await reset(payload);assert.equal((await rpc(a)).count,1);assert.equal((await rpc(b)).count,2);});
    for(const count of [5,6])await t.test('Full/overfull seed attendance '+count,async()=>{await reset({attendees:count,maxAttendees:5});await assert.rejects(()=>rpc(a),e=>e.code==='P0001');});
    for(const [field,value]of [['attendees',-1],['maxAttendees',-1],['attendees',1.5],['maxAttendees',1.5],['attendees','4'],['maxAttendees','5'],['attendees',true],['maxAttendees',{}],['attendees',9007199254740992],['maxAttendees',9007199254740992]])await t.test('Malformed payload '+field+'/'+JSON.stringify(value),async()=>{await reset({attendees:4,maxAttendees:5,[field]:value});await assert.rejects(()=>rpc(a),e=>e.code==='22023');});
    await t.test('Cancellation is possible after capacity metadata becomes invalid',async()=>{await reset({maxAttendees:1});await rpc(a);await db.query('update public.beta_synthetic_activities set payload=$2 where id=$1',[event,JSON.stringify({maxAttendees:'bad'})]);assert.equal((await rpc(a,false)).count,0);});
    await t.test('Direct update into RSVP cannot bypass capacity',async()=>{await reset({attendees:4,maxAttendees:5});await rpc(a);await rpc(b,true,'save');await assert.rejects(()=>db.query("update public.beta_synthetic_activity_interactions set interaction_type='rsvp' where user_id=$1 and interaction_type='save'",[b]),e=>e.code==='P0001');});
    await t.test('Hidden event and wrong activity kind remain unavailable',async()=>{await reset({maxAttendees:1});await db.exec('update public.beta_synthetic_activities set visible=false');await assert.rejects(()=>rpc(a),e=>e.code==='22023');await db.exec("update public.beta_synthetic_activities set visible=true,activity_type='post'");await assert.rejects(()=>rpc(a),e=>e.code==='22023');});
    await t.test('No direct execute grant despite permissive defaults',async()=>{for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,'public.guard_synthetic_event_rsvp_capacity()','EXECUTE') as allowed",[role])).rows[0].allowed,false);});
  }finally{await db.close();}
});
