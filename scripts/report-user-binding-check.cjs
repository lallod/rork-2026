const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,validateRun,validateCandidate}=require('./a06-report-user-binding-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;

test('Probe is staging-only, rollback-only and source-pinned',()=>{
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,
    SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  assert.equal(validateRun(env,['--baseline-only']),false);
  assert.equal(validateRun(env,['--candidate-rollback']),true);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},
    {SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
  assert.equal(hash(fs.readFileSync(FILE)),SOURCE_SHA);
});

test('Candidate diff rejects unrelated changes',()=>{
  const base={helper:[],previous:{core:{triggers:[],previous:{core:{sharing:{media:{attachments:{triggers:[]}}}}}}}};
  const candidate=structuredClone(base);
  candidate.helper=[{signature:'guard_report_user_binding()'}];
  const row={tgname:'reports_user_binding_guard',relname:'reports',definition:'guard_report_user_binding()'};
  candidate.previous.core.triggers.push(row);
  candidate.previous.core.previous.core.sharing.media.attachments.triggers.push(row);
  validateCandidate(base,candidate);
  for(const mutate of [s=>s.previous.core.other=true,s=>s.helper.push({}),s=>s.previous.core.triggers.push({...row,tgname:'other'}),
    s=>s.previous.core.triggers[0].relname='profiles']){
    const changed=structuredClone(candidate);mutate(changed);assert.throws(()=>validateCandidate(base,changed));
  }
});

test('Report user binding executes in PostgreSQL',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table profiles(user_id uuid primary key);
      create table reports(id uuid primary key default gen_random_uuid(),target_type text,target_id uuid,
        target_user_id uuid references profiles(user_id) on delete set null,details text,status text default 'pending');
      grant insert,select on reports to authenticated;
      insert into profiles values('${id(1)}'),('${id(2)}');
      insert into reports(id,target_type,target_id,target_user_id) values('${id(9)}','post','${id(3)}','${id(2)}');`);
    await db.exec(fs.readFileSync(FILE,'utf8'));
    const insert=(type,target,user)=>db.query('insert into reports(target_type,target_id,target_user_id) values($1,$2,$3) returning id',[type,target,user]);
    for(const type of ['profile','person','user']){
      await t.test(`${type}: exact link and absent link accepted`,async()=>{
        assert.equal((await insert(type,id(1),id(1))).rows.length,1);
        assert.equal((await insert(type,id(1),null)).rows.length,1);
      });
      await t.test(`${type}: unrelated user denied even to privileged writer`,async()=>{
        await assert.rejects(()=>insert(type,id(1),id(2)),{code:'42501'});
        await assert.rejects(()=>insert(type,null,id(2)),{code:'42501'});
      });
    }
    for(const type of ['post','comment','story','question','answer','event','service','service_review','conversation','message',null,'PROFILE','unknown']){
      await t.test(`${type}: arbitrary user link denied, optional link accepted`,async()=>{
        await assert.rejects(()=>insert(type,id(1),id(1)),{code:'42501'});
        assert.equal((await insert(type,id(1),null)).rows.length,1);
      });
    }
    await t.test('Authenticated insertion also triggers the guard',async()=>{
      await db.exec('set role authenticated');
      try{await assert.rejects(()=>insert('profile',id(1),id(2)),{code:'42501'});
        assert.equal((await insert('profile',id(1),id(1))).rows.length,1);
      }finally{await db.exec('reset role');}
    });
    await t.test('Privileged association, target-ID and target-type updates cannot create mismatches',async()=>{
      const row=(await insert('profile',id(1),id(1))).rows[0];
      for(const sql of ['target_user_id=$1','target_id=$1'])await assert.rejects(
        ()=>db.query(`update reports set ${sql} where id=$2`,[id(2),row.id]),{code:'42501'});
      await assert.rejects(()=>db.query("update reports set target_type='post' where id=$1",[row.id]),{code:'42501'});
      await db.query('update reports set target_user_id=null where id=$1',[row.id]);
      await db.query('update reports set target_user_id=$1 where id=$2',[id(1),row.id]);
      assert.equal((await db.query('select target_user_id from reports where id=$1',[row.id])).rows[0].target_user_id,id(1));
    });
    await t.test('Legacy reports can be reviewed without silently rewriting historical links',async()=>{
      await db.query("update reports set target_type=target_type,target_id=target_id,target_user_id=target_user_id,details='Reviewed',status='resolved' where id=$1",[id(9)]);
      const row=(await db.query('select * from reports where id=$1',[id(9)])).rows[0];
      assert.equal(row.target_user_id,id(2));assert.equal(row.status,'resolved');
      await db.query('update reports set target_user_id=null where id=$1',[id(9)]);
    });
    await t.test('Deleting a profile still clears optional FK without removing the report',async()=>{
      const row=(await insert('profile',id(2),id(2))).rows[0];
      await db.query('delete from profiles where user_id=$1',[id(2)]);
      const actual=(await db.query('select target_id,target_user_id from reports where id=$1',[row.id])).rows[0];
      assert.equal(actual.target_id,id(2));assert.equal(actual.target_user_id,null);
    });
    await t.test('No client role receives executable RPC privileges',async()=>{
      for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query(
        "select has_function_privilege($1,'public.guard_report_user_binding()','EXECUTE') as allowed",[role])).rows[0].allowed,false);
    });
  }finally{await db.close();}
});
