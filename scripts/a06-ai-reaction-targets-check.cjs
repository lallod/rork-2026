const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:ACTIVE}=require('./a06-activate-stage-reaction-targets.cjs');
const RPCS=['set_beta_synthetic_activity_interaction','set_beta_synthetic_post_comment_reaction'];
const FILE='supabase/migrations/202609290013_ai_reaction_parent_guards.sql';
const SOURCE_SHA='f637d47648fe258146b22d01f968654733d493160f72a05be7cce5bc98ed961b';
const REPLACEMENTS=[
  {
    "name": "set_beta_synthetic_activity_interaction",
    "old": "    and public.is_visible_beta_synthetic_activity(activity.id, null);",
    "new": "    and public.is_visible_beta_synthetic_activity(activity.id, null)\n    and (\n      activity.activity_type <> 'post_comment'\n      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id, array['post'])\n    );"
  },
  {
    "name": "set_beta_synthetic_post_comment_reaction",
    "old": "      and activity.visible_to_users = true\n      and public.can_view_public_profile(item.author_id)",
    "new": "      and activity.visible_to_users = true\n      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])\n      and public.can_view_public_profile(item.author_id)"
  }
];
function validateCandidate(before,after,sql){
  assert.equal(hash(sql),SOURCE_SHA);
  const clean=structuredClone(after),counts=new Map(REPLACEMENTS.map(p=>[p.name,0]));
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(typeof value==='string')for(const p of REPLACEMENTS){
      if(value.includes('FUNCTION public.'+p.name+'(')&&value.includes(p.new)){
        assert.equal(value.split(p.new).length,2);node[key]=value.replace(p.new,p.old);counts.set(p.name,counts.get(p.name)+1);
      }
    }else if(value&&typeof value==='object')walk(value);
  }};
  walk(clean);assert.ok([...counts.values()].every(n=>n>=1));
  assert.deepEqual(clean,before,'Only the two exact RPC visibility clauses may change; grants, settings, data and reads stay unchanged');
}
function validateRun(env,args) {
  packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.ok(args.length===1&&['--rollback-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';
}
async function snapshot(db) {
  const core=await readState(db);
  const functions=(await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname",[RPCS])).rows;
  const data={};
  for(const table of ['beta_synthetic_post_comments','beta_synthetic_post_comment_reactions','beta_synthetic_activity_interactions'])
    data[table]=(await db.query("select count(*)::int as count,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by row_to_json(t)::text),'')) as fingerprint from public."+table+" t")).rows[0];
  return {core,functions,data};
}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=candidate?fs.readFileSync(FILE,'utf8'):null;
  if(candidate)assert.equal(hash(sql),SOURCE_SHA);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['owner','actor','photo','parentActor','childActor','post','comment','realComment','story','wrongParent'].map(k=>[k,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-ai-reaction-targets',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,mode:'rollback-only',candidate,candidateSha256:sql?hash(sql):null,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),checks:[],diagnostics:[],limits:[
    'Actual PostgreSQL authenticated role/claims, not actual Auth HTTP or native UI.',
    'AI reaction target and parent visibility only; concurrency and separate read projections remain open.',
    'No global settings changed; all fixtures and SQL writes roll back, with independent readback.'
  ]};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const trusted=()=>db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)");
  const probe=async work=>{try{return{accepted:true,rows:(await ordinary(db,ids.actor,work)).rows};}catch(e){return{accepted:false,code:e.code,message:e.message};}finally{await trusted();}};
  const variant=async work=>{await trusted();await db.query('savepoint ai_target');try{await work();}finally{await db.query('rollback to savepoint ai_target');await db.query('release savepoint ai_target');}};
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));
    save('before.json',before);result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive rollback probe lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){await db.query(sql);const state=await snapshot(db);validateCandidate(before,state,sql);save('candidate.json',state);result.candidateFingerprint=hash(JSON.stringify(state));check('Only two exact RPC visibility clauses changed',true);}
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

    for(const label of ['parentActor','childActor'])await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1",[ids[label],'a06-ai-reaction-'+label+'-'+runId]);
    for(const [label,type,author,parent]of [['post','post','parentActor',null],['wrongParent','story','parentActor',null],['story','story','childActor',null],['comment','post_comment','childActor',ids.post]])
      await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,$5,'{}',true,'available',now())",[ids[label],'a06-ai-reaction-'+label+'-'+runId,ids[author],type,parent]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'A06 isolated reaction fixture','approved')",[ids.realComment,ids.post,ids.owner]);
    const ai=(id,enabled=true,reaction='like')=>probe(()=>db.query("select public.set_beta_synthetic_activity_interaction($1,'like',$2,$3) as receipt",[id,enabled,reaction]));
    const real=(enabled=true,parent=ids.post)=>probe(()=>db.query("select public.set_beta_synthetic_post_comment_reaction($1,$2,$3) as receipt",[parent,ids.realComment,enabled]));
    for(const [label,call]of [['AI post',()=>ai(ids.post)],['AI story',()=>ai(ids.story)],['AI comment',()=>ai(ids.comment)],['real comment',()=>real()]])await variant(async()=>{
      const r=await call();check(label+': available reaction accepted',r.accepted);
    });
    const aiCases=[
      ['target-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids.comment])],
      ['target-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids.comment])],
      ['target-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.childActor])],
      ['parent-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids.post])],
      ['parent-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids.post])],
      ['parent-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
      ['missing-parent',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=null where id=$1',[ids.comment])],
      ['wrong-parent-type',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=$2 where id=$1',[ids.comment,ids.wrongParent])],
      ['self-parent',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=id where id=$1',[ids.comment])],
    ];
    const realCases=[
      ['parent-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids.post])],
      ['parent-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids.post])],
      ['parent-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
      ['parent-wrong-type',()=>db.query("update public.beta_synthetic_activities set activity_type='story' where id=$1",[ids.post])],
      ['comment-deleted',()=>db.query('update public.beta_synthetic_post_comments set deleted_at=now() where id=$1',[ids.realComment])],
      ['comment-pending',()=>db.query("update public.beta_synthetic_post_comments set status='pending' where id=$1",[ids.realComment])],
      ['comment-author-private',()=>db.query("update public.profiles set profile_visibility='none' where user_id=$1",[ids.owner])],
      ['author-blocks-viewer',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.owner,ids.actor])],
      ['viewer-blocks-author',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.actor,ids.owner])],
    ];
    for(const [label,cases,call]of [['AI comment',aiCases,(enabled,reaction)=>ai(ids.comment,enabled,reaction)],['real comment',realCases,enabled=>real(enabled)]])
      for(const [scenario,change]of cases)for(const operation of ['new','replace','remove'])await variant(async()=>{
        if(operation!=='new')check(label+': seed '+scenario+'/'+operation,(await call(true,'like')).accepted);
        await change();
        const response=await call(operation!=='remove','love');
        result.diagnostics.push({label,scenario,operation,response,expected:'DENIED',defect:response.accepted});
        check(label+': '+scenario+'/'+operation+' probe completed',response.accepted||response.code==='22023');
        if(candidate)check(label+': '+scenario+'/'+operation+' unavailable target denied',!response.accepted&&response.code==='22023');
      });
    await variant(async()=>{const r=await real(true,ids.wrongParent);check('Real comment cannot substitute parent ID',!r.accepted&&r.code==='22023');});
    for(const key of ['post','story'])for(const state of ['hidden','paused','author-paused'])await variant(async()=>{
      if(state==='author-paused')await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids[key==='post'?'parentActor':'childActor']]);
      else await db.query('update public.beta_synthetic_activities set '+(state==='hidden'?'visible_to_users=false':"status='paused'")+' where id=$1',[ids[key]]);
      const r=await ai(ids[key]);check('AI '+key+' '+state+' denied',!r.accepted&&r.code==='22023');
    });
    for(const [label,call]of [['AI comment',(enabled)=>ai(ids.comment,enabled)],['real comment',enabled=>real(enabled)]])await variant(async()=>{
      check(label+': normal like accepted',(await call(true)).accepted);
      check(label+': normal unlike accepted',(await call(false)).accepted);
    });
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(e){result.cleanupFailure=e.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);
      result.afterFingerprint=hash(JSON.stringify(after));check('Independent state unchanged',result.afterFingerprint===result.beforeFingerprint);
      result.residue=(await observer.query("select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,(select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,(select count(*)::int from public.beta_synthetic_profiles where id=any($1::uuid[])) as ai_profiles,(select count(*)::int from public.beta_synthetic_activities where id=any($1::uuid[])) as ai_activities,(select count(*)::int from public.beta_synthetic_post_comments where id=any($1::uuid[])) as comments",[Object.values(ids)])).rows[0];
      check('No fixture residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
    }catch(e){result.cleanupFailure=e.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?(candidate?'PASS':'DIAGNOSTIC_COMPLETE'):'FAIL';
    result.reproducedCases=result.diagnostics.filter(d=>d.defect).length;save('results.json',result);
    console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,reproducedCases:result.reproducedCases,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));
    if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={RPCS,FILE,SOURCE_SHA,REPLACEMENTS,validateRun,validateCandidate,snapshot};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
