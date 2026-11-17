const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:ACTIVE}=require('./a06-activate-stage-child-content-read.cjs');
const RPCS=['beta_synthetic_public_activities','beta_synthetic_activity_engagement','beta_synthetic_user_activity_ids','beta_synthetic_post_comments','beta_synthetic_post_comment_counts'];
const FILE='supabase/migrations/202609290015_ai_child_read_parent_guards.sql';
const SOURCE_SHA='e63d7f56a5189f7b1f6606b1d0088af70ba85fe31692a02191e45a4790876399';
const REPLACEMENTS=[
  {
    "name": "beta_synthetic_public_activities",
    "old": "      and item.visible_to_users = true",
    "new": "      and item.visible_to_users = true\n      and (\n        item.activity_type not in ('post_comment', 'answer', 'service_review')\n        or public.is_visible_beta_synthetic_activity(item.parent_activity_id,\n          case item.activity_type\n            when 'post_comment' then array['post']\n            when 'answer' then array['question']\n            else array['service']\n          end)\n      )"
  },
  {
    "name": "beta_synthetic_activity_engagement",
    "old": "    and public.is_visible_beta_synthetic_activity(activity.id, null)",
    "new": "    and public.is_visible_beta_synthetic_activity(activity.id, null)\n    and (\n      activity.activity_type not in ('post_comment', 'answer', 'service_review')\n      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id,\n        case activity.activity_type\n          when 'post_comment' then array['post']\n          when 'answer' then array['question']\n          else array['service']\n        end)\n    )"
  },
  {
    "name": "beta_synthetic_user_activity_ids",
    "old": "    and public.is_visible_beta_synthetic_activity(activity.id, null)",
    "new": "    and public.is_visible_beta_synthetic_activity(activity.id, null)\n    and (\n      activity.activity_type not in ('post_comment', 'answer', 'service_review')\n      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id,\n        case activity.activity_type\n          when 'post_comment' then array['post']\n          when 'answer' then array['question']\n          else array['service']\n        end)\n    )"
  },
  {
    "name": "beta_synthetic_post_comments",
    "old": "      and activity.visible_to_users = true",
    "new": "      and activity.visible_to_users = true\n      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])"
  },
  {
    "name": "beta_synthetic_post_comment_counts",
    "old": "    and activity.visible_to_users = true",
    "new": "    and activity.visible_to_users = true\n    and public.is_visible_beta_synthetic_activity(activity.id, array['post'])"
  }
];
function validateCandidate(before,after,sql){
  assert.equal(hash(sql),SOURCE_SHA);const clean=structuredClone(after),counts=new Map(REPLACEMENTS.map(p=>[p.name,0]));
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(typeof value==='string')for(const p of REPLACEMENTS){
      if(value.includes('FUNCTION public.'+p.name+'(')&&value.includes(p.new)){
        assert.equal(value.split(p.new).length,2);node[key]=value.replace(p.new,p.old);counts.set(p.name,counts.get(p.name)+1);
      }
    }else if(value&&typeof value==='object')walk(value);
  }};
  walk(clean);assert.ok([...counts.values()].every(n=>n>=1));
  assert.deepEqual(clean,before,'Only five exact read clauses may change; writes, helpers, grants, data, settings and ledger unchanged');
}
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.ok(args.length===1&&['--rollback-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
async function snapshot(db){
  const core=await readState(db);
  const functions=(await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname",[RPCS])).rows;
  assert.equal(functions.length,RPCS.length);
  return {core,functions};
}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;if(candidate)assert.equal(hash(sql),SOURCE_SHA);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['owner','actor','photo','parentActor','childActor','post','question','service','comment','answer','review','realComment','story'].map(k=>[k,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-ai-child-read',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,candidate,candidateSha256:candidate?SOURCE_SHA:null,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),checks:[],observations:[],limits:[
    'Only AI child-parent read projections and member comment parent-author visibility; not write endpoints or personal AI hide/block preferences.',
    'Actual authenticated PostgreSQL role/claims with postgres session; not real Auth/HTTP, UI or native.',
    'All fixtures roll back. Existing admin/MFA, production, global settings and schedules unchanged.'
  ]};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const trusted=()=>db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)");
  const read=async work=>{try{return(await ordinary(db,ids.actor,work)).rows;}finally{await trusted();}};
  const variant=async work=>{await trusted();await db.query('savepoint ai_read');try{await work();}finally{await db.query('rollback to savepoint ai_read');await db.query('release savepoint ai_read');}};
  const expect=async(name,work,expected)=>{const rows=await read(work);result.observations.push({name,expected,actual:rows.length,match:rows.length===expected});check(name+': bounded query',rows.length<=1);if(candidate||expected===1)check(name+': expected visibility',rows.length===expected);};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));save('before.json',before);result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='60s'");
    check('Exclusive rollback probe lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){await db.query(sql);const state=await snapshot(db);validateCandidate(before,state,sql);save('candidate.json',state);result.candidateFingerprint=hash(JSON.stringify(state));check('Only five exact read clauses changed',true);}
    await trusted();
    for (const label of ['owner', 'actor']) {
      const id = ids[label], email = `a06-target-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_reaction_target_rollback','run_id',$3::text),now(),now())`, [id, email, runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 target fixture','member','active',false,'none',now(),100) on conflict(user_id) do update
        set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,
        profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id, email]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',
      about='A06 isolated reaction visibility fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [ids.owner]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_target_rollback')", [ids.owner]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_target_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [ids.owner]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')", [ids.photo, ids.owner, `${ids.owner}/a06-target.png`]);
    check('Public launch-ready fixture owner', (await db.query('select public.is_public_dating_profile($1) as ok', [ids.owner])).rows[0].ok);


    for(const label of ['parentActor','childActor'])await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1",[ids[label],'a06-ai-read-'+label+'-'+runId]);
    for(const [label,type,parent,author]of [['post','post',null,'parentActor'],['question','question',null,'parentActor'],['service','service',null,'parentActor'],['story','story',null,'childActor'],['comment','post_comment',ids.post,'childActor'],['answer','answer',ids.question,'childActor'],['review','service_review',ids.service,'childActor']])
      await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,$5,'{}',true,'available',now())",[ids[label],'a06-ai-read-'+label+'-'+runId,ids[author],type,parent]);
    for(const key of ['comment','answer','review'])await db.query("insert into public.beta_synthetic_activity_interactions(activity_id,user_id,interaction_type,reaction) values($1,$2,'like','like')",[ids[key],ids.actor]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'A06 isolated read fixture','approved')",[ids.realComment,ids.post,ids.owner]);
    for(const [key,type,pkey]of [['comment','post_comment','post'],['answer','answer','question'],['review','service_review','service']]){
      const calls=[
        ['public-by-id',()=>db.query('select * from public.beta_synthetic_public_activities($1,null,$2,100)',[type,ids[key]])],
        ['public-by-parent',()=>db.query('select * from public.beta_synthetic_public_activities($1,$2,null,100)',[type,ids[pkey]])],
        ['engagement',()=>db.query('select * from public.beta_synthetic_activity_engagement(array[$1::uuid])',[ids[key]])],
        ['own-interaction-ids',()=>db.query("select * from public.beta_synthetic_user_activity_ids('like',$1)",[type])],
      ];
      for(const [name,call]of calls)await expect(key+'/'+name+'/visible',call,1);
      const cases=[
        ['parent-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids[pkey]])],
        ['parent-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids[pkey]])],
        ['parent-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
        ['child-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids[key]])],
        ['child-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.childActor])],
        ['parent-missing',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=null where id=$1',[ids[key]])],
        ['parent-wrong-type',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=$2 where id=$1',[ids[key],ids.story])],
        ['parent-self',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=id where id=$1',[ids[key]])],
      ];
      for(const [scenario,change]of cases)await variant(async()=>{
        for(const [name,call]of calls)await expect(key+'/'+scenario+'/'+name+'/baseline',call,1);
        await change();for(const [name,call]of calls)await expect(key+'/'+scenario+'/'+name,call,0);
      });
    }
    const memberCalls=[
      ['member-comments',()=>db.query('select * from public.beta_synthetic_post_comments($1,100)',[ids.post])],
      ['member-counts',()=>db.query('select * from public.beta_synthetic_post_comment_counts(array[$1::uuid])',[ids.post])],
    ];
    for(const [name,call]of memberCalls)await expect(name+'/visible',call,1);
    for(const [scenario,change]of [
      ['post-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids.post])],
      ['post-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
      ['post-wrong-type',()=>db.query("update public.beta_synthetic_activities set activity_type='story' where id=$1",[ids.post])],
      ['member-blocks-reader',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.owner,ids.actor])],
      ['reader-blocks-member',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.actor,ids.owner])],
    ])await variant(async()=>{for(const[name,call]of memberCalls)await expect(name+'/'+scenario+'/baseline',call,1);await change();for(const[name,call]of memberCalls)await expect(name+'/'+scenario,call,0);});
    for(const [key,type]of [['post','post'],['question','question'],['service','service'],['story','story']])
      await expect('top-level/'+type,()=>db.query('select * from public.beta_synthetic_public_activities($1,null,$2,100)',[type,ids[key]]),1);
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(e){result.cleanupFailure=e.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);result.afterFingerprint=hash(JSON.stringify(after));check('Independent state unchanged',result.afterFingerprint===result.beforeFingerprint);
      result.residue=(await observer.query("select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,(select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,(select count(*)::int from public.beta_synthetic_profiles where id=any($1::uuid[])) as ai_profiles,(select count(*)::int from public.beta_synthetic_activities where id=any($1::uuid[])) as ai_activities,(select count(*)::int from public.beta_synthetic_post_comments where id=any($1::uuid[])) as comments,(select count(*)::int from public.beta_synthetic_activity_interactions where activity_id=any($1::uuid[])) as interactions",[Object.values(ids)])).rows[0];
      check('No fixture residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
    }catch(e){result.cleanupFailure=e.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();result.reproducedCases=result.observations.filter(o=>!o.match).length;
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?(candidate?'PASS':'DIAGNOSTIC_COMPLETE'):'FAIL';save('results.json',result);
    console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,reproducedCases:result.reproducedCases,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,REPLACEMENTS,RPCS,validateCandidate,validateRun,snapshot};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
