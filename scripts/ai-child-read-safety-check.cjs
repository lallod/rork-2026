const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,REPLACEMENTS,validateRun,validateCandidate}=require('./a06-ai-child-read-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
const baseline=require('../docs/verification/a06-ai-child-read-2026-09-29/baseline/before.json'),sql=fs.readFileSync(FILE,'utf8');
test('Pinned candidate and staging rollback-only invocation',()=>{
  assert.equal(hash(sql),SOURCE_SHA);
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  assert.equal(validateRun(env,['--rollback-only']),false);assert.equal(validateRun(env,['--candidate-rollback']),true);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
});
test('Only five exact read clauses can change',()=>{
  const candidate=structuredClone(baseline);
  const walk=node=>{for(const[key,value]of Object.entries(node)){if(value&&typeof value==='object')walk(value);else if(typeof value==='string')for(const p of REPLACEMENTS)if(value.includes('FUNCTION public.'+p.name+'(')&&value.includes(p.old))node[key]=value.replace(p.old,p.new);}};
  walk(candidate);validateCandidate(baseline,candidate,sql);
  for(const mutate of [s=>s.functions[0].acl='public',s=>s.functions.pop(),s=>s.functions[0].definition+='\n',s=>s.core.ledger.push({version:'unapproved'}),s=>s.core.core.data.post_comments.count++]){
    const changed=structuredClone(candidate);mutate(changed);assert.throws(()=>validateCandidate(baseline,changed,sql));
  }
  assert.throws(()=>validateCandidate(baseline,candidate,sql+'\n'));
});
test('Probe cannot commit and requires independent full cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-ai-child-read-check.cjs'),'utf8');assert.doesNotMatch(source,/query\(['"]commit['"]\)/i);
  for(const part of ['snapshot(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(result.residue).every(n=>n===0)','validateApplied(before.core','validateCandidate(before,state,sql)'])assert.ok(source.includes(part));
});
test('Actual five read functions and visibility helper preserve parent boundaries',async t=>{
  const db=new PGlite(),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const viewer=id(1),author=id(2),parentActor=id(3),childActor=id(4),post=id(5),question=id(6),service=id(7),story=id(8),comment=id(9),answer=id(10),review=id(11),real=id(12);
  try{
    await db.exec(`create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
      create table profiles(user_id uuid primary key,visible boolean default true);
      create function public.can_view_public_profile(uuid) returns boolean language sql as $$select auth.uid() is not null and exists(select 1 from profiles where user_id=$1 and visible)$$;
      create table beta_synthetic_profiles(id uuid primary key,status text default 'available',display_name text,photo_identity_key text,gender text,city text,country text);
      create table synthetic_photo_pool(identity_key text,presentation_gender text,image_slot integer,status text,deleted_at timestamptz,external_url text);
      create table beta_synthetic_activity_settings(singleton boolean,enabled boolean,disclosure text,max_items_per_surface integer);
      insert into beta_synthetic_activity_settings values(true,true,'AI test',100);
      create table beta_synthetic_activities(id uuid primary key,actor_profile_id uuid,activity_type text,parent_activity_id uuid,status text default 'available',visible_to_users boolean default true,payload jsonb default '{}',occurred_at timestamptz default now());
      create table beta_synthetic_activity_interactions(activity_id uuid,user_id uuid,interaction_type text,reaction text,updated_at timestamptz default now());
      create table beta_synthetic_post_comments(id uuid primary key,post_activity_id uuid,author_id uuid,body text,status text default 'approved',deleted_at timestamptz,created_at timestamptz default now());
      create table beta_synthetic_post_comment_reactions(comment_id uuid,user_id uuid);`);
    const source=fs.readFileSync('supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql','utf8'),start=source.indexOf('create or replace function public.is_visible_beta_synthetic_activity('),end=source.indexOf('create or replace function public.is_visible_beta_synthetic_profile(',start);
    assert.ok(start>=0&&end>start);await db.exec(source.slice(start,end));await db.exec(sql);
    const reset=async()=>{
      await db.exec('delete from beta_synthetic_activity_interactions;delete from beta_synthetic_post_comment_reactions;delete from beta_synthetic_post_comments;delete from beta_synthetic_activities;delete from beta_synthetic_profiles;delete from profiles;update beta_synthetic_activity_settings set enabled=true;');
      await db.query("select set_config('test.user',$1,false)",[viewer]);
      await db.query('insert into profiles(user_id) values($1)',[author]);
      for(const a of [parentActor,childActor])await db.query("insert into beta_synthetic_profiles(id,display_name) values($1,'AI fixture')",[a]);
      for(const [target,type,parent,actor]of [[post,'post',null,parentActor],[question,'question',null,parentActor],[service,'service',null,parentActor],[story,'story',null,childActor],[comment,'post_comment',post,childActor],[answer,'answer',question,childActor],[review,'service_review',service,childActor]])await db.query('insert into beta_synthetic_activities(id,activity_type,parent_activity_id,actor_profile_id) values($1,$2,$3,$4)',[target,type,parent,actor]);
      for(const target of [comment,answer,review])await db.query("insert into beta_synthetic_activity_interactions(activity_id,user_id,interaction_type,reaction) values($1,$2,'like','like')",[target,viewer]);
      await db.query("insert into beta_synthetic_post_comments(id,post_activity_id,author_id,body) values($1,$2,$3,'Member comment')",[real,post,author]);
    };
    for(const [target,type,parent]of [[comment,'post_comment',post],[answer,'answer',question],[review,'service_review',service]]){
      const reads=()=>Promise.all([
        db.query('select * from beta_synthetic_public_activities($1,null,$2,100)',[type,target]),
        db.query('select * from beta_synthetic_public_activities($1,$2,null,100)',[type,parent]),
        db.query('select * from beta_synthetic_activity_engagement(array[$1::uuid])',[target]),
        db.query("select * from beta_synthetic_user_activity_ids('like',$1)",[type]),
      ]);
      await t.test(type+': visible controls and disclosure',async()=>{await reset();const rows=await reads();assert.ok(rows.every(r=>r.rows.length===1));assert.equal(rows[0].rows[0].activity.isSynthetic,true);assert.equal(rows[0].rows[0].activity.syntheticDisclosure,'AI test');});
      const cases=[
        ['parent hidden',()=>db.query('update beta_synthetic_activities set visible_to_users=false where id=$1',[parent])],
        ['parent paused',()=>db.query("update beta_synthetic_activities set status='paused' where id=$1",[parent])],
        ['parent actor paused',()=>db.query("update beta_synthetic_profiles set status='paused' where id=$1",[parentActor])],
        ['parent actor missing',()=>db.query('delete from beta_synthetic_profiles where id=$1',[parentActor])],
        ['child hidden',()=>db.query('update beta_synthetic_activities set visible_to_users=false where id=$1',[target])],
        ['child actor paused',()=>db.query("update beta_synthetic_profiles set status='paused' where id=$1",[childActor])],
        ['parent missing',()=>db.query('update beta_synthetic_activities set parent_activity_id=null where id=$1',[target])],
        ['parent absent row',()=>db.query('delete from beta_synthetic_activities where id=$1',[parent])],
        ['parent wrong type',()=>db.query('update beta_synthetic_activities set parent_activity_id=$2 where id=$1',[target,story])],
        ['self parent',()=>db.query('update beta_synthetic_activities set parent_activity_id=id where id=$1',[target])],
        ['global disabled',()=>db.exec('update beta_synthetic_activity_settings set enabled=false')],
        ['anonymous',()=>db.exec("select set_config('test.user','',false)")],
      ];
      for(const [label,change]of cases)await t.test(type+': '+label,async()=>{await reset();assert.ok((await reads()).every(r=>r.rows.length===1));await change();assert.ok((await reads()).every(r=>r.rows.length===0));});
    }
    const memberReads=()=>Promise.all([db.query('select * from beta_synthetic_post_comments($1,100)',[post]),db.query('select * from beta_synthetic_post_comment_counts(array[$1::uuid])',[post])]);
    await t.test('Member comment and count visible baseline',async()=>{await reset();assert.ok((await memberReads()).every(r=>r.rows.length===1));});
    for(const [label,change]of [
      ['parent hidden',()=>db.query('update beta_synthetic_activities set visible_to_users=false where id=$1',[post])],
      ['parent author paused',()=>db.query("update beta_synthetic_profiles set status='paused' where id=$1",[parentActor])],
      ['parent wrong type',()=>db.query("update beta_synthetic_activities set activity_type='story' where id=$1",[post])],
      ['member visibility refused',()=>db.exec('update profiles set visible=false')],
      ['member comment deleted',()=>db.exec('update beta_synthetic_post_comments set deleted_at=now()')],
      ['member comment pending',()=>db.exec("update beta_synthetic_post_comments set status='pending'")],
      ['anonymous',()=>db.exec("select set_config('test.user','',false)")],
    ])await t.test('Member reads: '+label,async()=>{await reset();assert.ok((await memberReads()).every(r=>r.rows.length===1));await change();assert.ok((await memberReads()).every(r=>r.rows.length===0));});
    await t.test('Top-level types need no parent; bounded limit retained',async()=>{await reset();for(const[target,type]of[[post,'post'],[question,'question'],[service,'service'],[story,'story']])assert.equal((await db.query('select * from beta_synthetic_public_activities($1,null,$2,100)',[type,target])).rows.length,1);assert.equal((await db.query('select * from beta_synthetic_public_activities(null,null,null,0)')).rows.length,1);});
  }finally{await db.close();}
});
