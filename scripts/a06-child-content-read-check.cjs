const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {ordinary}=require('./a06-private-media-rollback-check.cjs');
const {readState,validateApplied,FILE:ACTIVE}=require('./a06-activate-stage-ai-reaction-targets.cjs');
const FILE='supabase/migrations/202609290014_child_content_read_guards.sql';
const SOURCE_SHA='ebc3147be8c1161343e764e7fd8989fdff2805578fd3a55c175b0c1ed9e1185e';
const POLICIES={comments_parent_read_guard:'post_comments',answers_block_read_guard:'answers'};
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.ok(args.length===1&&['--rollback-only','--candidate-rollback'].includes(args[0]));return args[0]==='--candidate-rollback';}
function validateCandidate(before,after,sql){
  assert.equal(hash(sql),SOURCE_SHA);const clean=structuredClone(after),found=new Set();
  const walk=node=>{if(!node||typeof node!=='object')return;for(const [key,value]of Object.entries(node)){
    if(Array.isArray(value)){node[key]=value.filter(row=>{
      if(!Object.hasOwn(POLICIES,row?.policyname??''))return true;
      assert.equal(row.tablename,POLICIES[row.policyname]);assert.equal(row.permissive,'RESTRICTIVE');assert.equal(row.cmd,'SELECT');assert.equal(row.with_check,null);
      assert.deepEqual(Array.isArray(row.roles)?row.roles:row.roles.replace(/[{}]/g,'').split(','),['anon','authenticated']);found.add(row.policyname);return false;
    });for(const item of node[key])walk(item);}else if(value&&typeof value==='object')walk(value);
  }};walk(clean);assert.deepEqual([...found].sort(),Object.keys(POLICIES).sort());
  assert.deepEqual(clean,before,'Only two restrictive SELECT policies may change; data, functions, writes, grants and ledger unchanged');
}
async function snapshot(db){
  const core=await readState(db),data={};
  for(const table of ['post_comments','answers'])data[table]=(await db.query("select count(*)::int as count,md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by row_to_json(t)::text),'')) as fingerprint from public."+table+' t')).rows[0];
  const policies=(await db.query("select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public' and tablename in ('posts','post_comments','questions','answers') order by tablename,policyname")).rows;
  return {core,data,policies};
}
async function main(){
  const candidate=validateRun(process.env,process.argv.slice(2)),sql=fs.readFileSync(FILE,'utf8');assert.equal(hash(sql),SOURCE_SHA);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};assert.ok(options.password);
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['owner','author','actor','post','comment','question','answer','ownerPhoto','authorPhoto'].map(k=>[k,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-child-content-read',runId);fs.mkdirSync(directory,{recursive:true});
  const result={task:'A06',runId,projectRef:STAGING_REF,candidate,sourceSha256:hash(fs.readFileSync(__filename)),candidateSha256:candidate?SOURCE_SHA:null,startedAt:new Date().toISOString(),checks:[],observations:[],limits:[
    'Actual PostgreSQL member/anonymous role and claims; not real Auth JWT or HTTP.',
    'Two child-table SELECT boundaries only; existing admin/MFA never used or changed.',
    'All fixtures and candidate policies roll back; no permanent activation or production changes.'
  ]};
  const save=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  const check=(name,pass)=>{result.checks.push({name,status:pass?'PASS':'FAIL'});assert.ok(pass,name);};
  const trusted=()=>db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)");
  const read=async(table,key,actor=ids.actor,role='authenticated')=>{
    assert.ok(['posts','post_comments','questions','answers'].includes(table));
    try{return(await ordinary(db,actor,()=>db.query('select id,body from public.'+table+' where id=$1',[ids[key]]),role)).rows;}
    catch(error){if(role==='anon'&&error.code==='42501'){result.anonymousPermissionDenials=(result.anonymousPermissionDenials??0)+1;return [];}throw error;}
    finally{await trusted();}
  };
  const variant=async work=>{await trusted();await db.query('savepoint child_variant');try{await work();}finally{await db.query('rollback to savepoint child_variant');await db.query('release savepoint child_variant');}};
  const expect=async(name,table,key,expected,actor=ids.actor,role='authenticated')=>{
    const rows=await read(table,key,actor,role),ok=rows.length===expected;
    result.observations.push({name,table,expected,actual:rows.length,match:ok});
    check(name+': bounded read completed',rows.length<=1);
    if(candidate||expected===1)check(name+': expected visibility',ok);
  };
  let before,transaction=false;
  try{
    await db.connect();await observer.connect();before=await snapshot(db);validateApplied(before.core,fs.readFileSync(ACTIVE,'utf8'));save('before.json',before);result.beforeFingerprint=hash(JSON.stringify(before));
    await db.query('begin read write');transaction=true;await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='20s'");await db.query("set local idle_in_transaction_session_timeout='60s'");
    check('Exclusive probe lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as ok")).rows[0].ok);
    check('Baseline unchanged under lock',hash(JSON.stringify(await snapshot(db)))===result.beforeFingerprint);
    if(candidate){await db.query(sql);const state=await snapshot(db);validateCandidate(before,state,sql);save('candidate.json',state);result.candidateFingerprint=hash(JSON.stringify(state));check('Only two exact read policies added',true);}
    for(const label of ['owner','author','actor']){
      const id=ids[label],email='a06-child-'+label+'-'+runId+'@qa.invalid';
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_child_read_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 child fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
    }
    for(const label of ['owner','author']){
      await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable child fixture',about='A06 isolated child visibility fixture.',profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[ids[label]]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_child_read')",[ids[label]]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_child_read','{"fixture":true}'::jsonb from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[ids[label]]);
      await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[ids[label+'Photo'],ids[label],ids[label]+'/a06-child.png']);
      check(label+': public ordinary fixture',(await db.query('select public.is_public_dating_profile($1) as ok',[ids[label]])).rows[0].ok);
    }
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 parent','approved','public')",[ids.post,ids.owner]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 child','approved')",[ids.comment,ids.post,ids.author]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 parent','A06 parent','approved')",[ids.question,ids.owner]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 child','approved')",[ids.answer,ids.question,ids.author]);
    for(const [table,key,parent,pkey]of [['post_comments','comment','posts','post'],['answers','answer','questions','question']]){
      await expect(table+': public child',table,key,1);await expect(table+': own child',table,key,1,ids.author);
      const anonymousPublic=await read(table,key,null,'anon');check(table+': anonymous public query bounded',anonymousPublic.length<=1);
      result.observations.push({name:table+': anonymous public control',actual:anonymousPublic.length,match:true});
      const cases=[
        ['parent-deleted',()=>db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]])],
        ['parent-pending',()=>db.query("update public."+parent+" set status='pending' where id=$1",[ids[pkey]])],
        ['child-deleted',()=>db.query('update public.'+table+' set deleted_at=now() where id=$1',[ids[key]])],
        ['child-pending',()=>db.query("update public."+table+" set status='pending' where id=$1",[ids[key]])],
        ['parent-inactive',()=>db.query("update public.profiles set status='suspended' where user_id=$1",[ids.owner])],
        ['child-inactive',()=>db.query("update public.profiles set status='suspended' where user_id=$1",[ids.author])],
      ];
      if(table==='post_comments')cases.push(['parent-private',()=>db.query("update public.posts set visibility='private' where id=$1",[ids.post])]);
      else cases.push(['parent-anonymous',()=>db.query('update public.questions set is_anonymous=true where id=$1',[ids.question])]);
      for(const [name,change]of cases)await variant(async()=>{
        await change();await expect(table+'/'+name,table,key,0);await expect(table+'/'+name+'/anon',table,key,0,null,'anon');
        await expect(table+'/'+name+'/own retained',table,key,1,ids.author);
      });
      for(const author of ['owner','author'])for(const reverse of [false,true])await variant(async()=>{
        await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',reverse?[ids.actor,ids[author]]:[ids[author],ids.actor]);
        await expect(table+'/'+author+'-block-'+reverse,table,key,0);
        await expect(table+'/'+author+'-block-'+reverse+'/own retained',table,key,1,ids.author);
      });
      await variant(async()=>{
        await db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]]);
        const changed=await ordinary(db,ids.author,()=>db.query('update public.'+table+" set body='A06 edited own child' where id=$1 returning id",[ids[key]]));await trusted();
        check(table+': own edit survives hidden parent',changed.rows.length===1);
        const removed=await ordinary(db,ids.author,()=>db.query('update public.'+table+' set deleted_at=now() where id=$1 returning id',[ids[key]]));await trusted();
        check(table+': own soft delete survives hidden parent',removed.rows.length===1);
      });
    }
    await variant(async()=>{await db.query("update public.posts set visibility='private' where id=$1",[ids.post]);await expect('Post owner retains comments on own private post','post_comments','comment',1,ids.owner);});
  }catch(error){result.failure={code:error.code,message:error.message};}
  finally{
    if(transaction)try{await db.query('rollback');result.rollbackConfirmed=true;}catch(e){result.cleanupFailure=e.message;}
    await db.end().catch(()=>undefined);
    if(before)try{
      await observer.query('begin isolation level repeatable read read only');const after=await snapshot(observer);save('after.json',after);result.afterFingerprint=hash(JSON.stringify(after));check('Independent state unchanged',result.afterFingerprint===result.beforeFingerprint);
      result.residue=(await observer.query("select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,(select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,(select count(*)::int from public.posts where id=$2) as posts,(select count(*)::int from public.post_comments where id=$3) as comments,(select count(*)::int from public.questions where id=$4) as questions,(select count(*)::int from public.answers where id=$5) as answers",[Object.values(ids),ids.post,ids.comment,ids.question,ids.answer])).rows[0];
      check('No fixture residue',Object.values(result.residue).every(n=>n===0));await observer.query('rollback');result.independentReadback=true;
    }catch(e){result.cleanupFailure=e.message;}
    await observer.end().catch(()=>undefined);result.finishedAt=new Date().toISOString();result.reproducedCases=result.observations.filter(o=>!o.match).length;
    result.status=!result.failure&&!result.cleanupFailure&&result.rollbackConfirmed&&result.independentReadback?(candidate?'PASS':'DIAGNOSTIC_COMPLETE'):'FAIL';save('results.json',result);
    console.log(JSON.stringify({status:result.status,runId,checks:result.checks.length,reproducedCases:result.reproducedCases,failure:result.failure,cleanupFailure:result.cleanupFailure,evidence:directory},null,2));if(result.status==='FAIL')process.exitCode=1;
  }
}
module.exports={FILE,SOURCE_SHA,POLICIES,validateRun,validateCandidate,snapshot};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
