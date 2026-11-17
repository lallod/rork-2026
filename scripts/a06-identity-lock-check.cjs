const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:ACTIVE}=require('./a06-activate-stage-reaction-values.cjs');
const FILE='supabase/migrations/202609290010_persistent_member_identity_lock.sql';
const SOURCE_SHA='3ba8c8033af76c81882fb00f775aaee37789c9d0b24931dfbcbc9a327e8a732b';
function validateCandidate(before,after){
  const clean=structuredClone(after);let triggers=0,functions=0;
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(Array.isArray(value)){node[key]=value.filter(row=>{
      if(row?.tgname==='profiles_identity_completion_guard'){assert.equal(row.definition,'CREATE TRIGGER profiles_identity_completion_guard BEFORE UPDATE OF status, profile_completed_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION guard_member_identity_completion()');triggers++;return false;}
      if(row?.proname==='guard_member_identity_completion'){assert.equal(row.acl,'{postgres=X/postgres}');functions++;return false;}return true;
    });walk(node[key]);}else if(value&&typeof value==='object')walk(value);
  }};walk(clean);assert.ok(triggers>=1);assert.equal(functions,1);assert.deepEqual(clean,before,'Only identity completion function/trigger may change');
}
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.ok(args.length===1&&['--rollback-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
async function snapshot(db){return {core:await readState(db),identityFunctions:(await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('guard_member_display_name_change','guard_member_birthday_change','guard_member_gender_change','guard_member_identity_completion') order by p.proname")).rows,profileTriggers:(await db.query("select t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t where t.tgrelid='public.profiles'::regclass and not t.tgisinternal order by t.tgname")).rows};}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID(),user=crypto.randomUUID();
  const directory=path.join('tmp/a06-identity-lock',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,candidate,mode:'rollback-only',startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),checks:[],diagnostics:[],limits:['Real PostgreSQL authenticated role and claims, not actual Auth/HTTP or native UI.','Only disposable ordinary identity fixture; no existing admin/MFA, production, flags or schedules modified.']};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n');
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const read=async()=> (await db.query('select display_name,birthday::text,gender,status,profile_completed_at::text,bio from public.profiles where user_id=$1',[user])).rows[0];
  const update=async patch=>{try{const keys=Object.keys(patch);const response=await ordinary(db,user,()=>db.query('update public.profiles set '+keys.map((k,i)=>k+'=$'+(i+2)).join(',')+' where user_id=$1 returning user_id',[user,...Object.values(patch)]));return {accepted:true,count:response.rows.length};}catch(e){return {accepted:false,code:e.code,message:e.message};}};
  const reset=async(status,completed)=>{await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)");assert.equal((await db.query('select auth.role() as role')).rows[0].role,'service_role');await db.query("update public.profiles set display_name='Identity fixture',birthday='1997-04-12',gender='female',status=$2,profile_completed_at=$3,completion_score=100,profile_visibility='none' where user_id=$1",[user,status,completed]);};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));save('before.json',before);result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Probe lock held',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){const sql=fs.readFileSync(FILE,'utf8');assert.equal(hash(sql),SOURCE_SHA);result.candidateSourceSha256=hash(sql);await db.query(sql);const after=await snapshot(db);validateCandidate(before,after);save('candidate.json',after);result.candidateFingerprint=hash(JSON.stringify(after));check('Only exact identity completion guard changed',true);}
    await db.query("insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values($1,'authenticated','authenticated',$2,'','{\"provider\":\"email\",\"providers\":[\"email\"]}',jsonb_build_object('purpose','a06_identity_rollback','run_id',$3::text),now(),now())",[user,'a06-identity-'+runId+'@qa.invalid',runId]);
    await db.query("insert into public.profiles(user_id,display_name,role,status,profile_visibility) values($1,'Identity fixture','member','incomplete','none') on conflict(user_id) do nothing",[user]);
    for(const [status,stamp] of [['active','2026-09-01T00:00:00Z'],['active',null],['incomplete','2026-09-01T00:00:00Z']]){
      await reset(status,stamp);const initial=await read();
      for(const patch of [{display_name:'Changed name'},{display_name:''},{birthday:'1991-03-15'},{birthday:null},{gender:'male'},{gender:null}]){
        const response=await update(patch);check(status+'/'+stamp+': locked '+Object.keys(patch)[0]+'/'+Object.values(patch)[0],!response.accepted&&response.code==='42501');
      }
      check(status+'/'+stamp+': identity no-op succeeds',(await update({display_name:initial.display_name,birthday:initial.birthday,gender:initial.gender})).accepted);
      check(status+'/'+stamp+': editable biography succeeds',(await update({bio:'A06 editable biography'})).accepted);
      const combined=await update({birthday:'1991-03-15',gender:'male',status:'incomplete',profile_completed_at:null});check(status+'/'+stamp+': combined bypass denied',!combined.accepted&&combined.code==='42501');
      const clear=await update({status:'incomplete',profile_completed_at:null});check(status+'/'+stamp+': incomplete draft update allowed',clear.accepted);
      const cleared=await read();result.diagnostics.push({status,stamp,operation:'reset-completion',retained:cleared.profile_completed_at!==null});
      check(status+'/'+stamp+': completion state '+(candidate?'retained':'baseline reset reproduced'),candidate?cleared.profile_completed_at!==null:cleared.profile_completed_at===null);
      if(candidate&&stamp)check(status+': original completion date retained',cleared.profile_completed_at===initial.profile_completed_at);
      for(const patch of [{birthday:'1991-03-15'},{gender:'male'}]){
        const response=await update(patch);result.diagnostics.push({status,stamp,operation:'change-after-reset',field:Object.keys(patch)[0],...response});
        check(status+'/'+stamp+': '+Object.keys(patch)[0]+(candidate?' stays locked':' baseline bypass reproduced'),candidate?!response.accepted&&response.code==='42501':response.accepted);
      }
    }
    await reset('incomplete',null);
    for(const patch of [{birthday:'1998-05-16'},{gender:'male'}])check('First onboarding may set '+Object.keys(patch)[0],(await update(patch)).accepted);
    check('Name stays locked even before completion',!(await update({display_name:'Changed name'})).accepted);
    check('First completion succeeds',(await update({status:'active',profile_completed_at:'2026-09-02T00:00:00Z'})).accepted);
    check('Birthday locked after first completion',!(await update({birthday:'1990-01-01'})).accepted);
    check('Gender locked after first completion',!(await update({gender:'female'})).accepted);
  }catch(e){result.failure={code:e.code,message:e.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(e){result.cleanupFailure=e.message;}
    await db.end().catch(()=>undefined);
    if(before)try{await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);result.afterFingerprint=hash(JSON.stringify(after));check('Independent readback unchanged',result.afterFingerprint===result.beforeFingerprint);result.residue=(await observer.query('select (select count(*)::int from auth.users where id=$1) as auth,(select count(*)::int from public.profiles where user_id=$1) as profiles',[user])).rows[0];check('No fixture residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;}catch(e){result.cleanupFailure=e.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?(candidate?'PASS':'DIAGNOSTIC_COMPLETE'):'FAIL';save('results.json',result);console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,snapshot,validateRun,validateCandidate};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
