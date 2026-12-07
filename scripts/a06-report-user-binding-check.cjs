const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:APPLIED}=require('./a06-activate-stage-report-targets.cjs');
const FILE='supabase/migrations/202609290005_report_user_binding.sql';
const SOURCE_SHA='c3ac7b24e783efecfc02586780eebdf6aac97299f9714a34a2a88e68f063f2f4';
const BASELINE='9772b57eda7551cf4c965213ba914858c3e20b12577740785b03f56c6fa5967d';
function validateCandidate(before,after){
  const clean=structuredClone(after);
  assert.equal(clean.helper.length,1);
  assert.equal(clean.helper[0].signature,'guard_report_user_binding()');
  clean.helper=[];
  for(const owner of [clean.previous.core,clean.previous.core.previous.core.sharing.media.attachments]){
    const added=owner.triggers.filter(row=>row.tgname==='reports_user_binding_guard');
    assert.equal(added.length,1);assert.equal(added[0].relname,'reports');
    assert.match(added[0].definition,/guard_report_user_binding/);
    owner.triggers=owner.triggers.filter(row=>row.tgname!=='reports_user_binding_guard');
  }
  assert.deepEqual(clean,before,'Only the reviewed helper and report trigger may change');
}
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.ok(args.length===1&&['--baseline-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
async function snapshot(db){return {previous:await readState(db),helper:(await db.query(`select p.oid::regprocedure::text as signature,
  pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='guard_report_user_binding' order by 1`)).rows};}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;
  if(candidate)assert.equal(hash(sql),SOURCE_SHA,'Exact reviewed candidate required');
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['reporter','target','other','post','missing'].map(k=>[k,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-report-user-binding',runId);fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06',runId,projectRef:STAGING_REF,mode:'rollback-only',candidate,sourceFile:sql?FILE:null,sourceSha256:sql?hash(sql):null,
    probeSha256:hash(fs.readFileSync(__filename)),startedAt:new Date().toISOString(),checks:[],findings:[],
    limits:['Actual staging roles and claims; not Auth HTTP, live admin UI or native devices.',
      'Only fresh transaction-local ordinary profiles, post and reports; no files or permanent activation.',
      'User association only, not all content visibility or report snapshot contracts.']};
  const save=(name,data)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(data,null,2)+'\n');
  const check=(name,pass)=>{report.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const query=(user,text,args,role='authenticated')=>ordinary(db,user,()=>db.query(text,args),role);
  const insert=(type,target,user,reporter=ids.reporter)=>query(reporter,
    `insert into public.reports(reporter_id,target_type,target_id,target_user_id,reason,category,severity)
    values($1,$2,$3,$4,'A06 binding fixture','other','medium') returning id,target_user_id`,[reporter,type,target,user]);
  const deny=async(name,work,codes=['42501'])=>{let error;try{await work();}catch(e){error=e;}
    if(!codes.includes(error?.code))report.unexpected={name,code:error?.code,message:error?.message};check(name,codes.includes(error?.code));};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);
    validateApplied(before.previous,fs.readFileSync(APPLIED,'utf8'));assert.deepEqual(before.helper,[]);
    report.beforeFingerprint=hash(JSON.stringify(before));save('before.json',before);
    assert.equal(report.beforeFingerprint,BASELINE,'Exact observed baseline required');
    report.existingAssociationCounts=(await db.query(`select
      count(*) filter(where target_user_id is not null and (target_type not in ('profile','person','user') or target_user_id is distinct from target_id))::int as incompatible,
      count(*) filter(where target_user_id is not null)::int as linked from public.reports`)).rows[0];
    await db.query('begin read write');transaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='15s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive contract test lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Fresh baseline unchanged',hash(JSON.stringify(await snapshot(db)))===report.beforeFingerprint);
    if(candidate){await db.query(sql);const after=await snapshot(db);save('candidate.json',after);report.candidateFingerprint=hash(JSON.stringify(after));
      validateCandidate(before,after);check('Only exact helper and trigger added',true);
      for(const role of ['anon','authenticated','service_role'])check(`${role}: helper not callable`,
        !(await db.query("select has_function_privilege($1,'public.guard_report_user_binding()','EXECUTE') as allowed",[role])).rows[0].allowed);
    }
    for(const label of ['reporter','target','other']){
      const id=ids[label],email=`a06-binding-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_report_binding_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 binding fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set
        role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
      check(`${label}: ordinary active fixture`,(await db.query('select public.is_real_active_profile($1) as active',[id])).rows[0].active);
    }
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 binding fixture','approved','public')",[ids.post,ids.target]);
    for(const type of ['profile','person','user']){
      check(`${type}: exact user association accepted`,(await insert(type,ids.target,ids.target)).rows[0].target_user_id===ids.target);
      check(`${type}: omitted optional association preserved`,(await insert(type,ids.target,null)).rows[0].target_user_id===null);
      if(candidate)await deny(`${type}: unrelated user association rejected`,()=>insert(type,ids.target,ids.other));
      else {const row=(await insert(type,ids.target,ids.other)).rows[0];check(`${type}: wrong association reproduced`,row.target_user_id===ids.other);report.findings.push({type,issue:'Exact target and linked user disagree',reportId:row.id});}
    }
    check('Content report without user link accepted',(await insert('post',ids.post,null)).rows[0].target_user_id===null);
    if(candidate)await deny('Content cannot attach arbitrary user association',()=>insert('post',ids.post,ids.other));
    else {const row=(await insert('post',ids.post,ids.other)).rows[0];check('Content wrong association reproduced',row.target_user_id===ids.other);report.findings.push({type:'post',issue:'Content report attaches unrelated user',reportId:row.id});}
    if(candidate){
      const row=(await insert('profile',ids.target,ids.target)).rows[0];
      await deny('Privileged direct update cannot reassign existing user link',async()=>{
        await db.query('savepoint binding_update');try{await db.query('update public.reports set target_user_id=$1 where id=$2',[ids.other,row.id]);}
        catch(e){await db.query('rollback to savepoint binding_update');throw e;}finally{await db.query('release savepoint binding_update');}
      });
      await db.query('update public.reports set target_user_id=null where id=$1',[row.id]);
      check('Optional association may be cleared without retargeting',(await db.query('select target_id,target_user_id from public.reports where id=$1',[row.id])).rows[0].target_id===ids.target);
      await db.query('update public.reports set target_user_id=$1 where id=$2',[ids.target,row.id]);
      check('Correct association can be restored',(await db.query('select target_user_id from public.reports where id=$1',[row.id])).rows[0].target_user_id===ids.target);
    }
  }catch(error){report.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');report.rollbackConfirmed=true;}catch(error){report.cleanupFailure=error.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);
      check('Independent readback: schema, reports, identities and existing data unchanged',JSON.stringify(after)===JSON.stringify(before));
      report.residue=(await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports,
        (select count(*)::int from public.posts where id=$2) as posts`,[[ids.reporter,ids.target,ids.other],ids.post])).rows[0];
      check('No test residue remains',Object.values(report.residue).every(n=>n===0));await observer.query('rollback');report.independentReadback=true;
    }catch(error){report.cleanupFailure=error.message;}
    await observer.end().catch(()=>undefined);report.finishedAt=new Date().toISOString();
    report.status=!report.failure&&!report.cleanupFailure&&report.rollbackConfirmed&&report.independentReadback?'PASS':'FAIL';save('results.json',report);
    console.log(JSON.stringify({...report,evidence:directory},null,2));if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,BASELINE,validateRun,validateCandidate,snapshot};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
