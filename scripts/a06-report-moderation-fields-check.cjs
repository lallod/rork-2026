const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:APPLIED}=require('./a06-activate-stage-report-binding.cjs');
const FILE='supabase/migrations/202609290006_report_moderation_field_guards.sql';
const SOURCE_SHA='074178e5501a6664e935303a94d67b27345a0dd5238d914c94ed6bac2fe22e2b';
const BASELINE='748e3eb3ac6810be44c6f97430f18f4a6a0d98881282ea4ed51bb64f4d23367e';
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.ok(args.length===1&&['--baseline-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
function validateCandidate(before,after){
  const clean=structuredClone(after);let count=0;
  const walk=value=>{if(!value||typeof value!=='object'||Array.isArray(value))return;
    for(const [key,child]of Object.entries(value)){
      if(key==='triggers')value[key]=child.filter(row=>{
        if(row.tgname!=='reports_moderation_fields_guard')return true;
        assert.equal(row.relname,'reports');assert.match(row.definition,/guard_report_moderation_fields/);count++;return false;
      });else walk(child);
    }
  };walk(clean);assert.equal(count,2);assert.deepEqual(clean,before,'Existing schema, ledger and data must not change');
}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;
  if(candidate)assert.equal(hash(sql),SOURCE_SHA);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids={reporter:crypto.randomUUID(),target:crypto.randomUUID()};
  const directory=path.join('tmp/a06-report-moderation-fields',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,mode:'rollback-only',candidate,sourceFile:sql?FILE:null,sourceSha256:sql?hash(sql):null,startedAt:new Date().toISOString(),
    probeSha256:hash(fs.readFileSync(__filename)),checks:[],findings:[],
    limits:['Real staging PostgreSQL roles and claims, not Auth HTTP or native/admin UI.',
      'Only fresh ordinary transaction-local accounts and report metadata. No existing admin or production.']};
  const save=(file,data)=>fs.writeFileSync(path.join(directory,file),JSON.stringify(data,null,2)+'\n');
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const insert=patch=>ordinary(db,ids.reporter,()=>db.query(`insert into public.reports
    (reporter_id,target_type,target_id,reason,category,severity,resolution_note,resolved_at,target_snapshot)
    values($1,'profile',$2,'A06 metadata fixture','other','medium',$3,$4,$5::jsonb)
    returning id,resolution_note,resolved_at,target_snapshot`,[ids.reporter,ids.target,patch.resolution_note??null,patch.resolved_at??null,JSON.stringify(patch.target_snapshot??{})]));
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await readState(db);validateApplied(before,fs.readFileSync(APPLIED,'utf8'));
    save('before.json',before);result.beforeFingerprint=hash(JSON.stringify(before));
    assert.equal(result.beforeFingerprint,BASELINE);
    assert.equal((await db.query("select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_report_moderation_fields'")).rows[0].n,0);
    await db.query('begin read write');transaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='15s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive test lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Fresh baseline unchanged',hash(JSON.stringify(await readState(db)))===result.beforeFingerprint);
    if(candidate){
      await db.query(sql);const after=await readState(db);save('candidate.json',after);result.candidateFingerprint=hash(JSON.stringify(after));
      validateCandidate(before,after);check('Only new report guard added',true);
      result.helper=(await db.query("select pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_report_moderation_fields'")).rows;
      assert.equal(result.helper.length,1);
      for(const role of ['anon','authenticated','service_role'])check(role+': no helper RPC grant',!(await db.query("select has_function_privilege($1,'public.guard_report_moderation_fields()','EXECUTE') as allowed",[role])).rows[0].allowed);
    }
    for(const [label,id]of Object.entries(ids)){
      const email=`a06-report-metadata-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_report_metadata_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 metadata fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set
        role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
      check(label+': ordinary active fixture',(await db.query('select public.is_real_active_profile($1) as active',[id])).rows[0].active);
    }
    check('Normal report accepted',(await insert({})).rows.length===1);
    for(const [field,value]of Object.entries({resolution_note:'Forged reviewer decision',resolved_at:'2026-01-01T00:00:00.000Z',target_snapshot:{body:'Forged target content',display_name:'Forged name'}})){
      if(candidate){let error;try{await insert({[field]:value});}catch(e){error=e;}
        check(field+': reporter injection denied',error?.code==='42501'&&/moderation fields/.test(error.message));
      }else{
        const row=(await insert({[field]:value})).rows[0];
        check(field+': ordinary account injection reproduced',row[field]!=null);
        result.findings.push({field,reportId:row.id,issue:'Reporter can supply internal moderation metadata'});
      }
    }
    if(candidate){
      const row=(await insert({})).rows[0];
      await db.query("update public.reports set resolution_note='Fixture review',resolved_at=now(),target_snapshot='{\"body\":\"Server fixture snapshot\"}'::jsonb where id=$1",[row.id]);
      const reviewed=(await db.query('select resolution_note,resolved_at,target_snapshot from public.reports where id=$1',[row.id])).rows[0];
      check('Privileged reviewer path preserved',reviewed.resolution_note==='Fixture review'&&reviewed.resolved_at!=null&&reviewed.target_snapshot.body==='Server fixture snapshot');
      check('Normal reporting still works after review',(await insert({})).rows.length===1);
    }
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(error){result.cleanupFailure=error.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await readState(observer);save('after.json',after);
      check('Independent readback: existing schema, data, reports and MFA unchanged',JSON.stringify(before)===JSON.stringify(after));
      result.residue=(await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports`,[Object.values(ids)])).rows[0];
      check('No test residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
      check('No candidate helper left behind',(await observer.query("select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_report_moderation_fields'")).rows[0].n===0);
    }catch(error){result.cleanupFailure=error.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?'PASS':'FAIL';save('results.json',result);
    console.log(JSON.stringify({...result,evidence:directory},null,2));if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,BASELINE,validateRun,validateCandidate};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
