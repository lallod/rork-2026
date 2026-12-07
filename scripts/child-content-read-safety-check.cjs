const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,POLICIES,validateRun,validateCandidate}=require('./a06-child-content-read-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
const sql=fs.readFileSync(FILE,'utf8'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('Only explicit staging rollback with the pinned two-policy candidate is allowed',()=>{
  assert.equal(hash(sql),SOURCE_SHA);
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--rollback-only']);validateRun(env,['--candidate-rollback']);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'}])assert.throws(()=>validateRun({...env,...patch},['--rollback-only']));
});
test('Snapshot validator rejects unrelated data, grants, roles and policy changes',()=>{
  const before={core:{data:[1],policies:[]}},after=structuredClone(before);
  after.core.policies=Object.entries(POLICIES).map(([policyname,tablename])=>({policyname,tablename,permissive:'RESTRICTIVE',cmd:'SELECT',roles:['anon','authenticated'],with_check:null}));
  validateCandidate(before,after,sql);
  for(const mutate of [x=>x.core.data.push(2),x=>x.core.policies.pop(),x=>x.core.policies[0].cmd='ALL',x=>x.core.policies[0].roles=['public'],x=>x.core.policies[0].permissive='PERMISSIVE']){
    const bad=structuredClone(after);mutate(bad);assert.throws(()=>validateCandidate(before,bad,sql));
  }
});
test('Probe never commits and independently verifies rollback and non-admin identity',()=>{
  const source=fs.readFileSync(require.resolve('./a06-child-content-read-check.cjs'),'utf8');
  for(const value of ['snapshot(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(result.residue).every(n=>n===0)','ordinary(db,actor','anonymousPermissionDenials'])assert.ok(source.includes(value));
  assert.doesNotMatch(source,/query\(['"]commit['"]\)|role='(?:admin|super_admin)'|update public\.feature_flags/i);
});
test('Actual candidate composes with captured existing PostgreSQL policies',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
      create type moderation_status as enum ('approved','pending','rejected');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create function is_admin() returns boolean language sql stable as $$select coalesce(current_setting('test.admin',true),'')='true'$$;
      create table test_profiles(id uuid primary key,active boolean,visible boolean);
      create table blocks(a uuid,b uuid);
      create function has_block_between(x uuid,y uuid) returns boolean language sql stable security definer as $$select exists(select 1 from blocks where (a=x and b=y) or (a=y and b=x))$$;
      create function is_active_profile(x uuid) returns boolean language sql stable security definer as $$select exists(select 1 from test_profiles where id=x and active)$$;
      create function is_real_active_profile(x uuid) returns boolean language sql stable as $$select is_active_profile(x)$$;
      create function can_view_public_profile(x uuid) returns boolean language sql stable security definer as $$select exists(select 1 from test_profiles where id=x and active and visible) and not has_block_between(auth.uid(),x)$$;
      create table posts(id uuid primary key,author_id uuid,status moderation_status,visibility text,deleted_at timestamptz,body text);
      create table post_comments(id uuid primary key,post_id uuid,author_id uuid,status moderation_status,deleted_at timestamptz,body text);
      create table questions(id uuid primary key,author_id uuid,status moderation_status,is_anonymous boolean default false,deleted_at timestamptz,body text);
      create table answers(id uuid primary key,question_id uuid,author_id uuid,status moderation_status,deleted_at timestamptz,body text);
      grant usage on schema auth to anon,authenticated,service_role;
      grant select on posts,post_comments,questions,answers to anon,authenticated,service_role;
      grant update,delete on post_comments,answers to authenticated;
      alter table posts enable row level security;alter table post_comments enable row level security;
      alter table questions enable row level security;alter table answers enable row level security;`);
    const captured=JSON.parse(fs.readFileSync('docs/verification/a06-reaction-concurrency-2026-09-29/final/after.json','utf8')),policies=new Map();
    const walk=n=>{if(!n||typeof n!=='object')return;if(['posts','post_comments','questions','answers'].includes(n.tablename)&&n.policyname)policies.set(n.policyname,n);for(const v of Object.values(n))if(v&&typeof v==='object')walk(v);};walk(captured);
    assert.equal(policies.size,9);
    for(const p of policies.values())await db.exec('create policy '+p.policyname+' on '+p.tablename+' as '+p.permissive+' for '+p.cmd+' using ('+p.qual+')'+(p.with_check?' with check ('+p.with_check+')':'')+';');
    await db.exec(sql);
    for(const n of [1,2,3])await db.query('insert into test_profiles values($1,true,true)',[id(n)]);
    await db.query("insert into posts values($1,$2,'approved','public',null,'Parent')",[id(10),id(1)]);
    await db.query("insert into post_comments values($1,$2,$3,'approved',null,'Child')",[id(11),id(10),id(2)]);
    await db.query("insert into questions values($1,$2,'approved',false,null,'Parent')",[id(20),id(1)]);
    await db.query("insert into answers values($1,$2,$3,'approved',null,'Child')",[id(21),id(20),id(2)]);
    const as=async(actor,work,admin=false,role='authenticated')=>{await db.query("select set_config('test.uid',$1,false),set_config('test.admin',$2,false)",[actor??'',String(admin)]);await db.exec('set role '+role);try{return await work();}finally{await db.exec('reset role');}};
    const read=(table,actor=id(3),admin=false,role='authenticated')=>as(actor,async()=>(await db.query('select * from '+table)).rows.length,admin,role);
    const variant=async work=>{await db.exec('begin');try{await work();}finally{await db.exec('rollback');}};
    for(const [child,parent,fk,pid]of [['post_comments','posts','post_id',10],['answers','questions','question_id',20]]){
      await t.test(child+': public visible including policy-level anonymous',async()=>{assert.equal(await read(child),1);assert.equal(await read(child,null,false,'anon'),1);});
      for(const part of ['child','parent'])for(const mode of ['pending','deleted','inactive'])await t.test(child+'/'+part+'/'+mode,()=>variant(async()=>{
        if(mode==='inactive')await db.query('update test_profiles set active=false where id=$1',[id(part==='parent'?1:2)]);
        else await db.exec('update '+(part==='parent'?parent:child)+' set '+(mode==='pending'?"status='pending'":'deleted_at=now()'));
        assert.equal(await read(child),0);assert.equal(await read(child,id(2)),1);assert.equal(await read(child,id(3),true),1);
      }));
      for(const who of [1,2])for(const reversed of [false,true])await t.test(child+'/block/'+who+'/'+reversed,()=>variant(async()=>{
        await db.query('insert into blocks values($1,$2)',reversed?[id(3),id(who)]:[id(who),id(3)]);
        assert.equal(await read(child),0);assert.equal(await read(child,id(2)),1);assert.equal(await read(child,id(3),true),1);
      }));
      await t.test(child+': orphan child hidden but own management remains',()=>variant(async()=>{
        await db.exec('delete from '+parent);assert.equal(await read(child),0);assert.equal(await read(child,id(2)),1);
        assert.equal((await as(id(2),()=>db.query("update "+child+" set body='Own edit' returning id"))).rows.length,1);
        assert.equal((await as(id(2),()=>db.query('delete from '+child+' returning id'))).rows.length,1);
      }));
      await t.test(child+': privileged service bypass unchanged',()=>variant(async()=>{
        await db.exec("update "+parent+" set deleted_at=now()");assert.equal(await read(child,null,false,'service_role'),1);
      }));
    }
    await t.test('Private parent excludes strangers but not either relevant owner',()=>variant(async()=>{
      await db.exec("update posts set visibility='private'");assert.equal(await read('post_comments'),0);assert.equal(await read('post_comments',null,false,'anon'),0);
      assert.equal(await read('post_comments',id(1)),1);assert.equal(await read('post_comments',id(2)),1);
    }));
    await t.test('Anonymous question remains hidden to unrelated readers',()=>variant(async()=>{
      await db.exec('update questions set is_anonymous=true');assert.equal(await read('answers'),0);assert.equal(await read('answers',id(1)),1);assert.equal(await read('answers',id(2)),1);
    }));
    await t.test('Restrictive guards cannot introduce a new read grant',async()=>{
      await db.exec('drop policy comments_select_visible on post_comments;drop policy answers_read_visible on answers;');
      assert.equal(await read('post_comments'),0);assert.equal(await read('answers'),0);
    });
  }finally{await db.close();}
});
