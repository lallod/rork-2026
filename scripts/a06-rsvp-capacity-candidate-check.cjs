const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {snapshot}=require('./a06-stage-rsvp-capacity-check.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {validateApplied,FILE:ACTIVE}=require('./a06-activate-stage-identity-lock.cjs');
const FILE='supabase/migrations/202609290011_synthetic_event_rsvp_capacity.sql';
const SOURCE_SHA='8c17ee2adf4a1ab0dcba6a90edc2d2e4a3a8022ac76465290202b3c186240aaa';
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.deepEqual(args,['--candidate-rollback']);}
function validateCandidate(before,after){
  const clean=structuredClone(after);let triggers=0,functions=0;
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(Array.isArray(value)){node[key]=value.filter(row=>{
      if(row?.tgname==='synthetic_event_rsvps_capacity_guard'){assert.equal(row.definition,'CREATE TRIGGER synthetic_event_rsvps_capacity_guard BEFORE INSERT OR UPDATE ON public.beta_synthetic_activity_interactions FOR EACH ROW EXECUTE FUNCTION guard_synthetic_event_rsvp_capacity()');triggers++;return false;}
      if(row?.proname==='guard_synthetic_event_rsvp_capacity'){assert.equal(row.acl,'{postgres=X/postgres}');functions++;return false;}return true;
    });walk(node[key]);}else if(value&&typeof value==='object')walk(value);
  }};walk(clean);assert.ok(triggers>=1);assert.equal(functions,1);assert.deepEqual(clean,before,'Only one private capacity function/trigger may change');
}
async function main(){
  validateRun(process.env,process.argv.slice(2));const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID(),users=[crypto.randomUUID(),crypto.randomUUID()],actor=crypto.randomUUID(),event=crypto.randomUUID();
  const directory=path.join('tmp/a06-rsvp-capacity-candidate',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,mode:'candidate-rollback',startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),candidateSha256:SOURCE_SHA,checks:[],limits:['Actual PostgreSQL roles/RPC in a single rolled-back transaction, not committed Auth/HTTP or overlapping candidate transactions.','Only new private trigger/function; no existing data, flags, schedules, admin/MFA or production changes.']};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n');
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const rpc=async(user,enabled=true,interaction='rsvp')=>{try{return {receipt:(await ordinary(db,user,()=>db.query('select public.set_beta_synthetic_activity_interaction($1,$2,$3,null) as receipt',[event,interaction,enabled]))).rows[0].receipt};}catch(error){return {code:error.code};}};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));result.beforeFingerprint=hash(JSON.stringify(before));save('before.json',before);
    await db.query('begin read write');transaction=true;await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive probe advisory lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    const sql=fs.readFileSync(FILE,'utf8');assert.equal(hash(sql),SOURCE_SHA);await db.query(sql);const candidate=await snapshot(db);validateCandidate(before,candidate);result.candidateFingerprint=hash(JSON.stringify(candidate));save('candidate.json',candidate);check('Only exact new private capacity guard added',true);
    for(const user of users){await db.query("insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values($1,'authenticated','authenticated',$2,'','{\"provider\":\"email\",\"providers\":[\"email\"]}',jsonb_build_object('purpose','a06_rsvp_capacity_rollback','run_id',$3::text),now(),now())",[user,'a06-rsvp-'+user+'@qa.invalid',runId]);await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[user]);}
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[actor,'a06-rsvp-'+runId]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'event','{\"attendees\":4,\"maxAttendees\":5}',true,'available',now())",[event,'a06-rsvp-'+runId,actor]);
    check('First real attendee accepted',(await rpc(users[0])).receipt?.count===1);
    check('Second real attendee rejected at advertised capacity',(await rpc(users[1])).code==='P0001');
    check('Repeated own RSVP stays at one',(await rpc(users[0])).receipt?.count===1);
    check('Save interaction unaffected while full',(await rpc(users[1],true,'save')).receipt?.enabled===true);
    check('Cancellation releases real seat',(await rpc(users[0],false)).receipt?.count===0);
    check('Second user takes released seat',(await rpc(users[1])).receipt?.count===1);
    check('Former attendee cannot take full seat',(await rpc(users[0])).code==='P0001');
    check('Aggregate count excludes seed but matches client addition',(await ordinary(db,users[1],()=>db.query('select rsvp_count from public.beta_synthetic_activity_engagement(array[$1::uuid])',[event]))).rows[0].rsvp_count==='1');
    await rpc(users[1],false);
    for(const capacity of [0,null]){await db.query("update public.beta_synthetic_activities set payload=jsonb_build_object('attendees',4,'maxAttendees',$2::int) where id=$1",[event,capacity]);check('Unlimited capacity '+capacity+': first accepted',!!(await rpc(users[0])).receipt);check('Unlimited capacity '+capacity+': second accepted',!!(await rpc(users[1])).receipt);await rpc(users[0],false);await rpc(users[1],false);}
    for(const payload of [{attendees:5,maxAttendees:5},{attendees:6,maxAttendees:5}]){await db.query('update public.beta_synthetic_activities set payload=$2 where id=$1',[event,JSON.stringify(payload)]);check('Seeded occupancy '+payload.attendees+' rejects new RSVP',(await rpc(users[0])).code==='P0001');}
    for(const payload of [{attendees:4,maxAttendees:'5'},{attendees:-1,maxAttendees:5},{attendees:4,maxAttendees:1.5}]){await db.query('update public.beta_synthetic_activities set payload=$2 where id=$1',[event,JSON.stringify(payload)]);check('Invalid capacity fails closed '+JSON.stringify(payload),(await rpc(users[0])).code==='22023');}
    await db.query("update public.beta_synthetic_activities set payload='{\"attendees\":4,\"maxAttendees\":5}' where id=$1",[event]);await rpc(users[0]);await db.query("update public.beta_synthetic_activities set payload='{\"maxAttendees\":\"bad\"}' where id=$1",[event]);check('Cancellation still works with malformed capacity',(await rpc(users[0],false)).receipt?.count===0);
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(error){result.cleanupFailure=error.message;}
    await db.end().catch(()=>undefined);
    if(before)try{const after=await snapshot(observer);save('after.json',after);result.afterFingerprint=hash(JSON.stringify(after));check('Independent full snapshot unchanged',result.afterFingerprint===result.beforeFingerprint);result.residue=(await observer.query('select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,(select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,(select count(*)::int from public.beta_synthetic_activities where id=$2) as activity,(select count(*)::int from public.beta_synthetic_profiles where id=$3) as actor',[users,event,actor])).rows[0];check('No fixture residue',Object.values(result.residue).every(n=>n===0));result.independentReadback=true;}catch(error){result.cleanupFailure=error.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?'PASS':'FAIL';save('results.json',result);console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,validateRun,validateCandidate};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
