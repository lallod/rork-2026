const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,validateCandidate}=require('./a06-report-visibility-check.cjs');
const {hash}=require('./supabase-stage-chat-package.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('Candidate hash and captured scope are fixed',()=>{
  assert.equal(hash(fs.readFileSync(FILE)),SOURCE_SHA);
  const before={triggers:[],core:{triggers:[]},data:[1]},after=structuredClone(before);
  const trigger={tgname:'reports_synthetic_parent_guard',relname:'reports',definition:'guard_report_synthetic_parent()'};
  after.triggers.push(trigger);after.core.triggers.push(trigger);validateCandidate(before,after);
  for(const mutate of [x=>x.data=[],x=>x.core.triggers=[],x=>x.triggers[0].relname='profiles']){const changed=structuredClone(after);mutate(changed);assert.throws(()=>validateCandidate(before,changed));}
});
test('Actual PostgreSQL report-parent trigger',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table beta_synthetic_activities(id uuid primary key,activity_type text,parent_activity_id uuid,status text default 'available',visible_to_users boolean default true,actor_available boolean default true);
      create function public.is_visible_beta_synthetic_activity(target uuid,types text[]) returns boolean language sql security definer as $$
        select exists(select 1 from public.beta_synthetic_activities where id=target and activity_type=any(types) and status='available' and visible_to_users and actor_available) $$;
      create table reports(id uuid primary key default gen_random_uuid(),reporter_id uuid,target_type text,target_id uuid,status text default 'pending',resolution_note text);
      grant select,insert,update on reports to authenticated,service_role;`);
    await db.exec(fs.readFileSync(FILE,'utf8'));
    const insert=(type,target,role='authenticated',status='pending')=>asRole(role,()=>db.query('insert into reports(reporter_id,target_type,target_id,status) values($1,$2,$3,$4) returning id',[id(99),type,target,status]));
    const asRole=async(role,work)=>{await db.exec('set role '+role);try{return await work();}finally{await db.exec('reset role');}};
    let n=1;
    for(const [type,childType,parentType]of [['comment','post_comment','post'],['post_comment','post_comment','post'],['answer','answer','question'],['service_review','service_review','service']]){
      const parent=id(n++),child=id(n++),wrong=id(n++);
      await db.query('insert into beta_synthetic_activities(id,activity_type,parent_activity_id) values($1,$2,null),($3,$4,$1),($5,\'story\',null)',[parent,parentType,child,childType,wrong]);
      await t.test(type+': correct parent accepted',async()=>assert.equal((await insert(type,child)).rows.length,1));
      for(const [field,value]of [['status','paused'],['visible_to_users',false],['actor_available',false]])await t.test(type+': unavailable parent '+field+' denied',async()=>{
        await db.query(`update beta_synthetic_activities set ${field}=$1 where id=$2`,[value,parent]);
        try{await assert.rejects(()=>insert(type,child),{code:'42501'});await assert.rejects(()=>insert(type,child,'service_role'),{code:'42501'});}
        finally{await db.query(`update beta_synthetic_activities set ${field}=$1 where id=$2`,[field==='status'?'available':true,parent]);}
      });
      for(const replacement of [null,wrong,id(999)])await t.test(type+': invalid parent '+String(replacement)+' denied',async()=>{
        await db.query('update beta_synthetic_activities set parent_activity_id=$1 where id=$2',[replacement,child]);
        try{await assert.rejects(()=>insert(type,child),{code:'42501'});}
        finally{await db.query('update beta_synthetic_activities set parent_activity_id=$1 where id=$2',[parent,child]);}
      });
      await t.test(type+': historical case review preserved but retargeting rechecked',async()=>{
        const existing=(await insert(type,child)).rows[0];
        await db.query("update beta_synthetic_activities set status='paused' where id=$1",[parent]);
        try{
          await asRole('authenticated',()=>db.query("update reports set target_id=target_id,resolution_note='Review' where id=$1",[existing.id]));
          await assert.rejects(()=>asRole('authenticated',()=>db.query('update reports set reporter_id=$1 where id=$2',[id(98),existing.id])),{code:'42501'});
        }finally{await db.query("update beta_synthetic_activities set status='available' where id=$1",[parent]);}
      });
    }
    await t.test('Ordinary replies and other target types left to existing guards',async()=>{
      for(const type of ['comment','answer','service_review','post','profile','message'])assert.equal((await insert(type,id(777))).rows.length,1);
    });
    await t.test('No public RPC grant on trigger helper',async()=>{
      for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,'public.guard_report_synthetic_parent()','EXECUTE') as allowed",[role])).rows[0].allowed,false);
    });
  }finally{await db.close();}
});
