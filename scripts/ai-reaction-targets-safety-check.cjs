const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,REPLACEMENTS,validateRun,validateCandidate}=require('./a06-ai-reaction-targets-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
const sql=fs.readFileSync(FILE,'utf8');
const baseline=JSON.parse(fs.readFileSync('docs/verification/a06-ai-reaction-targets-2026-09-29/baseline/before.json','utf8'));

test('Exact candidate, staging TLS and rollback-only invocation required',()=>{
  assert.equal(hash(sql),SOURCE_SHA);
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  assert.equal(validateRun(env,['--candidate-rollback']),true);assert.equal(validateRun(env,['--rollback-only']),false);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
});
test('Candidate validator accepts only two exact clauses and preserves data/ACLs',()=>{
  const candidate=structuredClone(baseline);
  const apply=node=>{for(const[key,value]of Object.entries(node)){if(value&&typeof value==='object')apply(value);else if(typeof value==='string')for(const p of REPLACEMENTS)if(value.includes('FUNCTION public.'+p.name+'(')&&value.includes(p.old))node[key]=value.replace(p.old,p.new);}};
  apply(candidate);validateCandidate(baseline,candidate,sql);
  for(const mutate of [s=>s.functions[0].acl='public',s=>s.data.beta_synthetic_post_comments.count++,s=>s.functions[0].definition+='\n',s=>s.functions.pop()]){
    const changed=structuredClone(candidate);mutate(changed);assert.throws(()=>validateCandidate(baseline,changed,sql));
  }
  assert.throws(()=>validateCandidate(baseline,candidate,sql+'\n'));
});
test('Probe cannot commit and demands independent cleanup readback',()=>{
  const source=fs.readFileSync(require.resolve('./a06-ai-reaction-targets-check.cjs'),'utf8');
  assert.doesNotMatch(source,/query\(['"]commit['"]\)/i);
  for(const part of ['snapshot(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(result.residue).every(n=>n===0)','validateApplied(before.core','validateCandidate(before,state,sql)'])assert.ok(source.includes(part),part);
});
test('Actual RPCs and actual AI visibility helper enforce both parent boundaries',async t=>{
  const db=new PGlite();
  const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const actor=uuid(1),author=uuid(2),parentActor=uuid(3),childActor=uuid(4),post=uuid(5),comment=uuid(6),realComment=uuid(7),story=uuid(8);
  try{
    await db.exec(`create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
      create table profiles(user_id uuid primary key,active boolean default true,visible boolean default true,blocked boolean default false);
      create function public.require_real_active_profile(uuid,text) returns void language plpgsql as $$begin if not exists(select 1 from profiles where user_id=$1 and active) then raise exception 'Inactive user';end if;end;$$;
      create function public.can_view_public_profile(uuid) returns boolean language sql as $$select exists(select 1 from profiles where user_id=$1 and active and visible and not blocked)$$;
      create table beta_synthetic_profiles(id uuid primary key,status text default 'available');
      create table beta_synthetic_activity_settings(singleton boolean,enabled boolean);
      insert into beta_synthetic_activity_settings values(true,true);
      create table beta_synthetic_activities(id uuid primary key,actor_profile_id uuid,activity_type text,parent_activity_id uuid,status text default 'available',visible_to_users boolean default true);
      create table beta_synthetic_activity_interactions(activity_id uuid,user_id uuid,interaction_type text,reaction text,updated_at timestamptz,primary key(activity_id,user_id,interaction_type));
      create table beta_synthetic_post_comments(id uuid primary key,post_activity_id uuid,author_id uuid,status text default 'approved',deleted_at timestamptz);
      create table beta_synthetic_post_comment_reactions(comment_id uuid,user_id uuid,primary key(comment_id,user_id));`);
    const source=fs.readFileSync('supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql','utf8');
    const begin=source.indexOf('create or replace function public.is_visible_beta_synthetic_activity('),end=source.indexOf('create or replace function public.is_visible_beta_synthetic_profile(',begin);
    assert.ok(begin>=0&&end>begin);await db.exec(source.slice(begin,end));
    await db.exec(sql);
    const reset=async()=>{
      await db.exec('delete from beta_synthetic_activity_interactions;delete from beta_synthetic_post_comment_reactions;delete from beta_synthetic_post_comments;delete from beta_synthetic_activities;delete from beta_synthetic_profiles;delete from profiles;update beta_synthetic_activity_settings set enabled=true;');
      for(const id of [actor,author])await db.query('insert into profiles(user_id) values($1)',[id]);
      for(const id of [parentActor,childActor])await db.query('insert into beta_synthetic_profiles(id) values($1)',[id]);
      for(const [id,owner,type,parent]of [[post,parentActor,'post',null],[comment,childActor,'post_comment',post],[story,childActor,'story',null]])await db.query('insert into beta_synthetic_activities(id,actor_profile_id,activity_type,parent_activity_id) values($1,$2,$3,$4)',[id,owner,type,parent]);
      await db.query('insert into beta_synthetic_post_comments(id,post_activity_id,author_id) values($1,$2,$3)',[realComment,post,author]);
      await db.query("select set_config('test.user',$1,false)",[actor]);
    };
    const ai=(enabled=true,id=comment,type='like')=>db.query("select public.set_beta_synthetic_activity_interaction($1,$2,$3,'love') as receipt",[id,type,enabled]);
    const real=(enabled=true)=>db.query('select public.set_beta_synthetic_post_comment_reaction($1,$2,$3) as receipt',[post,realComment,enabled]);
    const cases=[
      ['parent hidden',()=>db.query('update beta_synthetic_activities set visible_to_users=false where id=$1',[post])],
      ['parent paused',()=>db.query("update beta_synthetic_activities set status='paused' where id=$1",[post])],
      ['parent actor paused',()=>db.query("update beta_synthetic_profiles set status='paused' where id=$1",[parentActor])],
      ['parent actor absent',()=>db.query('delete from beta_synthetic_profiles where id=$1',[parentActor])],
      ['parent wrong type',()=>db.query("update beta_synthetic_activities set activity_type='story' where id=$1",[post])],
      ['activity setting disabled',()=>db.exec('update beta_synthetic_activity_settings set enabled=false')],
    ];
    for(const [label,call,table]of [['AI',ai,'beta_synthetic_activity_interactions'],['Real',real,'beta_synthetic_post_comment_reactions']]){
      await t.test(label+': available like and unlike',async()=>{await reset();await call();assert.equal((await db.query('select count(*)::int n from '+table)).rows[0].n,1);await call(false);assert.equal((await db.query('select count(*)::int n from '+table)).rows[0].n,0);});
      for(const [name,change]of cases)await t.test(label+': '+name,async()=>{
        await reset();await change();await assert.rejects(()=>call(),e=>e.code==='22023');
        assert.equal((await db.query('select count(*)::int n from '+table)).rows[0].n,0);
        await reset();await call();await change();
        await assert.rejects(()=>call(),e=>e.code==='22023');await assert.rejects(()=>call(false),e=>e.code==='22023');
        assert.equal((await db.query('select count(*)::int n from '+table)).rows[0].n,1);
      });
    }
    for(const parent of [null,story,comment,uuid(99)])await t.test('AI missing/wrong/self parent '+parent,async()=>{await reset();await db.query('update beta_synthetic_activities set parent_activity_id=$1 where id=$2',[parent,comment]);await assert.rejects(()=>ai(),e=>e.code==='22023');});
    await t.test('Unavailable child author rejected',async()=>{await reset();await db.query("update beta_synthetic_profiles set status='paused' where id=$1",[childActor]);await assert.rejects(()=>ai(),e=>e.code==='22023');});
    await t.test('Unauthenticated requests rejected',async()=>{await reset();await db.query("select set_config('test.user','',false)");await assert.rejects(()=>ai(),e=>e.code==='42501');await assert.rejects(()=>real(),e=>e.code==='42501');});
    await t.test('Real comment author privacy and blocks retained',async()=>{for(const field of ['active','visible','blocked']){await reset();await db.query('update profiles set '+field+'=$1 where user_id=$2',[field==='blocked',author]);await assert.rejects(()=>real(),e=>e.code==='22023');}});
    await t.test('Top-level post/story actions are not forced to have parents',async()=>{await reset();await ai(true,post);await ai(true,post,'save');await ai(true,post,'hide');await ai(true,story);await ai(true,story,'view');assert.equal((await db.query('select count(*)::int n from beta_synthetic_activity_interactions')).rows[0].n,5);});
  }finally{await db.close();}
});
