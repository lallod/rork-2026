const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: ACTIVE } = require('./a06-activate-stage-content-audience.cjs');
const TABLES = ['post_reactions','post_comment_reactions','story_reactions','answer_reactions','beta_synthetic_activity_interactions','beta_synthetic_post_comment_reactions'];
const REACTIONS = ['like','love','fire','haha','wow','sad','applause','thoughtful'];
const OLD = "'like', 'love', 'laugh', 'wow', 'sad', 'angry'";
const NEW = "'like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful', 'laugh', 'angry'";
const FILE = 'supabase/migrations/202609290009_reaction_value_contracts.sql';
const SOURCE_SHA = 'f5be054eb83a5bf4ecd636d88ccbf537989a0fa0c50057c77784a6c2b795abd3';
function validateRun(env,args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.ok(args.length===1 && ['--rollback-only','--candidate-rollback'].includes(args[0])); return args[0]==='--candidate-rollback';
}
async function snapshot(db) {
  const core=await readState(db),data={};
  for(const table of TABLES)data[table]=(await db.query(`select count(*)::int as count,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by row_to_json(t)::text),'')) as fingerprint from public.${table} t`)).rows[0];
  const constraints=(await db.query(`select c.relname,con.conname,con.convalidated,pg_get_constraintdef(con.oid) as definition from pg_constraint con join pg_class c on c.oid=con.conrelid
    join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=any($1) order by c.relname,con.conname`,[TABLES])).rows;
  const rpc=(await db.query("select pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='set_beta_synthetic_activity_interaction'")).rows;
  return {core,data,constraints,rpc};
}
function validateCandidate(before,after) {
  const clean=structuredClone(after),added=[];
  clean.constraints=clean.constraints.filter(c=>{if(!c.conname.endsWith('_reaction_value_check'))return true;
    assert.ok(TABLES.slice(0,5).includes(c.relname)); assert.equal(c.convalidated,true); added.push(c.relname); return false;});
  assert.deepEqual(added.sort(),TABLES.slice(0,5).slice().sort());
  let replaced=0;
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(typeof value==='string'&&value.includes('FUNCTION public.set_beta_synthetic_activity_interaction(')&&value.includes(NEW)){
      node[key]=value.replace(NEW,OLD);replaced++;
    }else if(value&&typeof value==='object')walk(value);
  }};walk(clean);assert.ok(replaced>=1);assert.deepEqual(clean,before,'Only five checks and the existing RPC reaction list may change');
}
async function main() {
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;
  if(candidate)assert.equal(hash(sql),SOURCE_SHA,'Only the pinned reaction candidate may run');
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['owner','actor','other','post','comment','story','question','answer','aiActor','aiPost'].map(k=>[k,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-reaction-values',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,candidate,mode:'rollback-only',startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),
    candidateSourceSha256:sql?hash(sql):null,checks:[],diagnostics:[],limits:['Real PostgreSQL roles and claims, not actual Auth/HTTP or native UI.',
      'Only reaction values, own-row replacement/removal and actor isolation. Target visibility, counters and concurrency are not fully accepted here.',
      'All fixtures and candidate changes roll back; existing admin, production, flags and schedules remain unchanged.']};
  const save=(name,v)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(v,null,2)+'\n');
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const probe=async(work)=>{try{return {accepted:true,rows:(await ordinary(db,ids.actor,work)).rows};}catch(e){return {accepted:false,code:e.code,message:e.message};}};
  const variant=async(work)=>{await db.query('savepoint value_variant');try{await work();}finally{await db.query('rollback to savepoint value_variant');await db.query('release savepoint value_variant');}};
  let before,transaction=false;
  try {
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));save('before.json',before);
    result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive probe lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){await db.query(sql);const state=await snapshot(db);validateCandidate(before,state);save('candidate.json',state);result.candidateFingerprint=hash(JSON.stringify(state));check('Only tested value constraints/RPC list changed',true);}
    for(const label of ['owner','actor','other']) {
      const id=ids[label],email=`a06-reaction-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_reaction_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 reaction fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,
        is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
    }
    await db.query("insert into public.posts(id,author_id,body,status) values($1,$2,'A06 fixture','approved')",[ids.post,ids.owner]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.comment,ids.post,ids.owner]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 fixture','approved')",[ids.story,ids.owner]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[ids.question,ids.owner]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.answer,ids.question,ids.owner]);
    for(const [table,column,target]of [['post_reactions','post_id',ids.post],['post_comment_reactions','comment_id',ids.comment],['story_reactions','story_id',ids.story],['answer_reactions','answer_id',ids.answer]]) {
      const write=(reaction,user=ids.actor)=>probe(()=>db.query(`insert into public.${table}(${column},user_id,reaction) values($1,$2,$3) on conflict(${column},user_id) do update set reaction=excluded.reaction returning reaction`,[target,user,reaction]));
      for(const reaction of table==='post_reactions'?REACTIONS:['like']) {
        const response=await write(reaction);check(table+': accepts '+reaction,response.accepted&&response.rows[0].reaction===reaction);
      }
      for(const value of ['', 'invalid', ' LIKE ', ...(table==='post_reactions'?[]:['love'])])await variant(async()=>{
        const response=await write(value);result.diagnostics.push({table,operation:'upsert',value,...response});
        check(table+': '+JSON.stringify(value)+(candidate?' denied':' baseline invalid value reproduced'),candidate?!response.accepted&&response.code==='23514':response.accepted);
        await db.query(`delete from public.${table} where ${column}=$1 and user_id=$2`,[target,ids.actor]);
        const inserted=await write(value);check(table+': invalid insert '+JSON.stringify(value),candidate?!inserted.accepted&&inserted.code==='23514':inserted.accepted);
      });
      const nil=await write(null);check(table+': null denied',!nil.accepted&&nil.code==='23502');
      const forged=await write('like',ids.other);check(table+': impersonated insert denied',!forged.accepted&&forged.code==='42501');
      await db.query(`insert into public.${table}(${column},user_id,reaction) values($1,$2,'like')`,[target,ids.other]);
      const edited=await probe(()=>db.query(`update public.${table} set reaction='like' where ${column}=$1 and user_id=$2 returning user_id`,[target,ids.other]));
      check(table+': cannot update another reaction',edited.accepted&&edited.rows.length===0);
      const removed=await probe(()=>db.query(`delete from public.${table} where ${column}=$1 and user_id=$2 returning user_id`,[target,ids.other]));
      check(table+': cannot delete another reaction',removed.accepted&&removed.rows.length===0);
      const own=await probe(()=>db.query(`delete from public.${table} where ${column}=$1 and user_id=$2 returning user_id`,[target,ids.actor]));
      check(table+': own unlike allowed',own.accepted&&own.rows.length===1);
      check(table+': other reaction retained',(await db.query(`select count(*)::int as n from public.${table} where ${column}=$1 and user_id=$2`,[target,ids.other])).rows[0].n===1);
    }
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).*
      from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[ids.aiActor,'a06-reaction-'+runId]);
    await db.query(`insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at)
      values($1,$2,$3,'post','{}',true,'available',now())`,[ids.aiPost,'a06-reaction-'+runId,ids.aiActor]);
    const ai=(value,enabled=true)=>probe(()=>db.query("select public.set_beta_synthetic_activity_interaction($1,'like',$2,$3) as value",[ids.aiPost,enabled,value]));
    for(const value of [...REACTIONS,'laugh','angry',' LOVE ']) {
      const response=await ai(value),expected=candidate||!['fire','haha','applause','thoughtful'].includes(value);
      result.diagnostics.push({table:'AI RPC',value,...response});
      check('AI RPC: '+value+(expected?' accepted':' baseline picker mismatch reproduced'),response.accepted===expected);
      if(expected)check('AI RPC: exact acknowledgement '+value,response.rows[0].value.reaction===value.trim().toLowerCase());
    }
    for(const value of ['', 'invalid']){const response=await ai(value);check('AI RPC: rejects '+JSON.stringify(value),!response.accepted&&response.code==='22023');}
    for(const action of ['save','hide']) {
      const response=await probe(()=>db.query("select public.set_beta_synthetic_activity_interaction($1,$2,true,'invalid') as value",[ids.aiPost,action]));
      check('AI '+action+': unrelated reaction is not stored',response.accepted&&response.rows[0].value.reaction===null);
    }
    if(candidate)for(const [action,reaction]of [['like',null],['like','invalid'],['save','like'],['hide','love'],['view','wow'],['rsvp','like']])await variant(async()=>{
      let code;
      try{await db.query("insert into public.beta_synthetic_activity_interactions(activity_id,user_id,interaction_type,reaction) values($1,$2,$3,$4)",[ids.aiPost,ids.other,action,reaction]);}catch(e){code=e.code;}
      check('AI stored value invariant '+action+'/'+reaction,code==='23514');
    });
    const direct=await probe(()=>db.query("insert into public.beta_synthetic_activity_interactions(activity_id,user_id,interaction_type,reaction) values($1,$2,'like','invalid')",[ids.aiPost,ids.actor]));
    check('AI direct table write denied',!direct.accepted&&direct.code==='42501');
    const removed=await ai('like',false);check('AI unlike acknowledgement',removed.accepted&&removed.rows[0].value.enabled===false&&removed.rows[0].value.reaction===null);
    check('AI RPC used authenticated actor only',(await db.query('select count(*)::int as n from public.beta_synthetic_activity_interactions where activity_id=$1 and user_id<>$2',[ids.aiPost,ids.actor])).rows[0].n===0);
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally {
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(e){result.cleanupFailure=e.message;}
    await db.end().catch(()=>undefined);
    if(before)try {
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);
      result.afterFingerprint=hash(JSON.stringify(after));check('Independent readback: existing state unchanged',result.afterFingerprint===result.beforeFingerprint);
      result.residue=(await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.beta_synthetic_profiles where id=$2) as ai_profiles,
        (select count(*)::int from public.beta_synthetic_activities where id=$3) as ai_activities`,[Object.values(ids),ids.aiActor,ids.aiPost])).rows[0];
      check('No fixture residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
    }catch(e){result.cleanupFailure=e.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?(candidate?'PASS':'DIAGNOSTIC_COMPLETE'):'FAIL';save('results.json',result);
    console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));
    if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={TABLES,REACTIONS,OLD,NEW,FILE,SOURCE_SHA,snapshot,validateRun,validateCandidate};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
