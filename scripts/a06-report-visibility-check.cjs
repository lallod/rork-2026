const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:APPLIED}=require('./a06-activate-stage-report-moderation.cjs');
const EXTRA=['post_comments','stories','questions','answers','services','service_reviews'];
const BASELINE='032cf0d1ff1073d77b4bea1ed871ad8b8bf2c4db13eb98b382daa8369854c78f';
const FILE='supabase/migrations/202609290007_report_synthetic_parent_guards.sql';
const SOURCE_SHA='43f4f79b79fada26e88b3503b14aebd846086ebd108c6eb5cfe5e2bb0fb681b1';
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.ok(args.length===1&&['--rollback-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
function validateCandidate(before,after){
  const clean=structuredClone(after);let count=0;
  const walk=value=>{if(!value||typeof value!=='object'||Array.isArray(value))return;
    for(const [key,child]of Object.entries(value)){
      if(key==='triggers')value[key]=child.filter(row=>{
        if(row.tgname!=='reports_synthetic_parent_guard')return true;
        assert.equal(row.relname,'reports');assert.match(row.definition,/guard_report_synthetic_parent/);count++;return false;
      });else walk(child);
    }
  };walk(clean);assert.equal(count,2);assert.deepEqual(clean,before,'Only the new report trigger may change captured state');
}
async function snapshot(db){
  const core=await readState(db),extra={};
  for(const table of EXTRA)extra[table]=(await db.query(`select count(*)::int as count,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by id),'')) as fingerprint from public.${table} t`)).rows[0];
  return {core,extra};
}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;
  if(candidate)assert.equal(hash(sql),SOURCE_SHA);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids={reporter:crypto.randomUUID(),owner:crypto.randomUUID(),contributor:crypto.randomUUID()};
  const allIds=new Set(Object.values(ids)),fresh=()=>{const id=crypto.randomUUID();allIds.add(id);return id;};
  const directory=path.join('tmp/a06-report-visibility',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,mode:'rollback-only',candidate,candidateSourceSha256:sql?hash(sql):null,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),checks:[],observations:[],
    limits:['Real staging PostgreSQL roles/claims; not Auth HTTP or native/admin UI.','All test rows and changes are transaction-local and rolled back. No existing account or feature setting changed.']};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n');
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const report=async(type,id)=>{
    try{return {accepted:true,row:(await ordinary(db,ids.reporter,()=>db.query(`insert into public.reports(reporter_id,target_type,target_id,reason,category,severity)
      values($1,$2,$3,'A06 visibility fixture','other','medium') returning id`,[ids.reporter,type,id]))).rows[0]};}
    catch(error){return {accepted:false,code:error.code,message:error.message};}
  };
  const expect=async(name,type,id,allowed)=>{
    const r=await report(type,id);
    if(r.accepted!==allowed||(!allowed&&!['P0001','42501'].includes(r.code)))result.unexpected={name,...r};
    check(name,r.accepted===allowed&&(allowed||['P0001','42501'].includes(r.code)));return r;
  };
  const variant=async(work)=>{await db.query('savepoint state_variant');try{await work();}finally{await db.query('rollback to savepoint state_variant');await db.query('release savepoint state_variant');}};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(APPLIED,'utf8'));
    assert.equal(hash(JSON.stringify(before.core)),BASELINE);save('before.json',before);
    result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive test lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under probe lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){
      await db.query(sql);const state=await snapshot(db);validateCandidate(before,state);save('candidate.json',state);
      result.candidateFingerprint=hash(JSON.stringify(state));check('Only candidate report guard added',true);
      result.helper=(await db.query("select pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_report_synthetic_parent'")).rows;
      for(const role of ['anon','authenticated','service_role'])check(role+': helper RPC unavailable',!(await db.query("select has_function_privilege($1,'public.guard_report_synthetic_parent()','EXECUTE') as allowed",[role])).rows[0].allowed);
    }
    for(const [label,id]of Object.entries(ids)){
      const email=`a06-visibility-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_report_visibility_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 visibility fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
      check(label+': real ordinary active fixture',(await db.query('select public.is_real_active_profile($1) as active',[id])).rows[0].active);
    }
    const post=fresh(),comment=fresh(),question=fresh(),answer=fresh(),story=fresh(),event=fresh(),provider=fresh(),service=fresh(),review=fresh();
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 fixture','approved','public')",[post,ids.owner]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[comment,post,ids.contributor]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[question,ids.owner]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[answer,question,ids.contributor]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 fixture','approved')",[story,ids.owner]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility) values($1,$2,'A06 fixture',now()+interval '1 day','approved','public')",[event,ids.owner]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[provider,ids.owner]);
    await db.query("insert into public.services(id,provider_id,title,status) values($1,$2,'A06 fixture','approved')",[service,provider]);
    await db.query("insert into public.service_reviews(id,service_id,reviewer_id,rating,body,status) values($1,$2,$3,5,'A06 fixture','approved')",[review,service,ids.contributor]);
    const real=[['post',post,'posts'],['comment',comment,'post_comments'],['post_comment',comment,'post_comments'],['question',question,'questions'],['answer',answer,'answers'],['story',story,'stories'],['event',event,'events'],['service',provider,'service_providers'],['service',service,'services'],['service_review',review,'service_reviews']];
    for(const [type,id,table]of real){
      await expect(table+': approved target accepted',type,id,true);
      for(const state of ['pending','rejected'])await variant(async()=>{
        await db.query(`update public.${table} set status=$1 where id=$2`,[state,id]);
        await expect(table+': '+state+' target denied',type,id,false);
      });
      await variant(async()=>{await db.query(`update public.${table} set deleted_at=now() where id=$1`,[id]);await expect(table+': deleted target denied',type,id,false);});
    }
    for(const [type,id,table,parent]of [['comment',comment,'posts',post],['answer',answer,'questions',question],['service',service,'service_providers',provider],['service_review',review,'services',service],['service_review',review,'service_providers',provider]]){
      for(const field of ['status','deleted_at'])await variant(async()=>{
        await db.query(`update public.${table} set ${field}=${field==='status'?"'rejected'":"now()"} where id=$1`,[parent]);
        await expect(type+': unavailable '+table+' '+field+' denies child',type,id,false);
      });
    }
    for(const owner of [ids.owner,ids.contributor])await variant(async()=>{
      await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)");
      await db.query("update public.profiles set status='hidden' where user_id=$1",[owner]);
      for(const [type,id,table]of real.filter(x=>owner===ids.owner||['comment','post_comment','answer','service_review'].includes(x[0])))await expect(table+': hidden '+(owner===ids.owner?'owner':'contributor')+' denied',type,id,false);
    });
    const actor=fresh();
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).*
      from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[actor,'a06-'+runId]);
    const ai=new Map();
    for(const type of ['post','question','service','story','event','post_comment','answer','service_review']){
      const id=fresh(),parentType={post_comment:'post',answer:'question',service_review:'service'}[type];ai.set(type,id);
      await db.query(`insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at)
        values($1,$2,$3,$4,$5,'{}',true,'available',now())`,[id,`a06-${runId}-${type}`,actor,type,parentType?ai.get(parentType):null]);
      const reportType=type==='post_comment'?'comment':type;
      await expect('AI '+type+': available accepted',reportType,id,true);
      for(const field of ['status','visible_to_users'])await variant(async()=>{
        await db.query(`update public.beta_synthetic_activities set ${field}=${field==='status'?"'paused'":'false'} where id=$1`,[id]);
        await expect('AI '+type+': '+field+' denies report',reportType,id,false);
      });
    }
    await variant(async()=>{
      await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[actor]);
      for(const [type,id]of ai)await expect('AI '+type+': paused actor denied',type==='post_comment'?'comment':type,id,false);
    });
    for(const [child,parent]of [['post_comment','post'],['answer','question'],['service_review','service']])for(const field of ['status','visible_to_users'])await variant(async()=>{
      await db.query(`update public.beta_synthetic_activities set ${field}=${field==='status'?"'paused'":'false'} where id=$1`,[ai.get(parent)]);
      const response=await report(child==='post_comment'?'comment':child,ai.get(child));
      result.observations.push({type:child,parentState:field,accepted:response.accepted,code:response.code});
      check('AI '+child+': parent '+field+(candidate?' rejected':' diagnostic reproduced'),candidate?!response.accepted&&response.code==='42501':response.accepted);
    });
    if(candidate){
      for(const [child,parent]of [['post_comment','post'],['answer','question'],['service_review','service']]){
        const type=child==='post_comment'?'comment':child;
        for(const replacement of [null,ai.get('story')])await variant(async()=>{
          await db.query('update public.beta_synthetic_activities set parent_activity_id=$1 where id=$2',[replacement,ai.get(child)]);
          await expect('AI '+child+': '+(replacement?'wrong parent type':'absent parent')+' denied',type,ai.get(child),false);
        });
        const existing=await expect('AI '+child+': new case before parent disappears',type,ai.get(child),true);
        await variant(async()=>{
          await db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ai.get(parent)]);
          await db.query("update public.reports set target_id=target_id,resolution_note='Fixture review' where id=$1",[existing.row.id]);
          check('AI '+child+': existing case remains reviewable',(await db.query('select resolution_note from public.reports where id=$1',[existing.row.id])).rows[0].resolution_note==='Fixture review');
        });
      }
    }
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(error){result.cleanupFailure=error.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);
      result.afterFingerprint=hash(JSON.stringify(after));check('Independent readback: existing schema and all tracked data unchanged',result.beforeFingerprint===result.afterFingerprint);
      result.residue=(await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports,
        (select count(*)::int from public.beta_synthetic_profiles where id=any($1::uuid[])) as ai_profiles,
        (select count(*)::int from public.beta_synthetic_activities where id=any($1::uuid[])) as ai_activities`,[[...allIds]])).rows[0];
      check('No test residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
      check('No candidate helper left behind',(await observer.query("select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_report_synthetic_parent'")).rows[0].n===0);
    }catch(error){result.cleanupFailure=error.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?'PASS':'FAIL';save('results.json',result);
    console.log(JSON.stringify({...result,evidence:directory},null,2));if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={BASELINE,EXTRA,FILE,SOURCE_SHA,validateRun,validateCandidate,snapshot};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
