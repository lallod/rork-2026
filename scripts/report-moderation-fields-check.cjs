const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,validateRun,validateCandidate}=require('./a06-report-moderation-fields-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
const user='00000000-0000-4000-8000-000000000001';
test('Exact source, staging destination and rollback-only invocation',()=>{
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  assert.equal(validateRun(env,['--candidate-rollback']),true);assert.equal(validateRun(env,['--baseline-only']),false);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
  assert.equal(hash(fs.readFileSync(FILE)),SOURCE_SHA);
});
test('Candidate accepts only its two captured trigger appearances',()=>{
  const before={triggers:[],previous:{triggers:[]},ledger:[178]};const after=structuredClone(before);
  const trigger={tgname:'reports_moderation_fields_guard',relname:'reports',definition:'guard_report_moderation_fields()'};
  after.triggers.push(trigger);after.previous.triggers.push(trigger);validateCandidate(before,after);
  for(const mutate of [s=>s.ledger=[],s=>s.previous.triggers=[],s=>s.triggers[0].relname='profiles',s=>s.extra=true]){const copy=structuredClone(after);mutate(copy);assert.throws(()=>validateCandidate(before,copy));}
});
test('Actual PostgreSQL moderation-field trigger',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create function public.is_admin() returns boolean language sql as $$select false$$;
      create table reports(id uuid primary key default gen_random_uuid(),reason text,resolution_note text,resolved_at timestamptz,resolved_by uuid,target_snapshot jsonb not null default '{}');
      grant select,insert,update on reports to authenticated,anon,service_role;`);
    await db.exec(fs.readFileSync(FILE,'utf8'));
    const fields={resolution_note:'Pretend reviewer',resolved_at:'2026-01-01T00:00:00Z',resolved_by:user,target_snapshot:{body:'Forged'}};
    const insert=patch=>db.query('insert into reports(reason,resolution_note,resolved_at,resolved_by,target_snapshot) values($1,$2,$3,$4,$5) returning id',
      ['Fixture',patch.resolution_note??null,patch.resolved_at??null,patch.resolved_by??null,JSON.stringify(patch.target_snapshot??{})]);
    const asRole=async(role,work)=>{await db.exec('set role '+role);try{return await work();}finally{await db.exec('reset role');}};
    await t.test('Ordinary report with default protected fields accepted',async()=>assert.equal((await asRole('authenticated',()=>insert({}))).rows.length,1));
    for(const [field,value]of Object.entries(fields)){
      await t.test(field+': member insert rejected despite privileged session_user',async()=>{
        await assert.rejects(()=>asRole('authenticated',()=>insert({[field]:value})),{code:'42501'});
      });
      await t.test(field+': member update cannot change reviewer data',async()=>{
        const row=(await insert({})).rows[0];
        await assert.rejects(()=>asRole('authenticated',()=>db.query(`update reports set ${field}=$1 where id=$2`,[field==='target_snapshot'?JSON.stringify(value):value,row.id])),{code:'42501'});
      });
    }
    await t.test('Non-object, empty string, null and array snapshots are not accepted as internal defaults',async()=>{
      for(const value of ['[]','""','null','{"a":1}'])await assert.rejects(()=>asRole('authenticated',()=>db.query('insert into reports(target_snapshot) values($1::jsonb)',[value])),{code:'42501'});
      await assert.rejects(()=>asRole('authenticated',()=>db.query('insert into reports(target_snapshot) values(null)')),{code:'42501'});
      await assert.rejects(()=>asRole('authenticated',()=>insert({resolution_note:''})),{code:'42501'});
    });
    await t.test('Anonymous role cannot inject metadata even with table grant',async()=>assert.rejects(()=>asRole('anon',()=>insert(fields)),{code:'42501'}));
    await t.test('Service role and database owner can maintain reviewer fields',async()=>{
      assert.equal((await asRole('service_role',()=>insert(fields))).rows.length,1);
      const row=(await insert(fields)).rows[0];await db.query('update reports set resolution_note=null,resolved_by=null where id=$1',[row.id]);
    });
    await t.test('Unchanged historical reviewer fields and ordinary reason changes remain possible',async()=>{
      const row=(await insert(fields)).rows[0];
      await asRole('authenticated',()=>db.query("update reports set resolution_note=resolution_note,target_snapshot=target_snapshot,reason='Updated' where id=$1",[row.id]));
      assert.equal((await db.query('select reason from reports where id=$1',[row.id])).rows[0].reason,'Updated');
    });
    await t.test('Authorized admin predicate preserves review without creating an admin account',async()=>{
      await db.exec('create or replace function public.is_admin() returns boolean language sql as $$select true$$');
      try{assert.equal((await asRole('authenticated',()=>insert(fields))).rows.length,1);}
      finally{await db.exec('create or replace function public.is_admin() returns boolean language sql as $$select false$$');}
    });
    await t.test('Helper not exposed as client RPC',async()=>{
      for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,'public.guard_report_moderation_fields()','EXECUTE') as allowed",[role])).rows[0].allowed,false);
    });
  }finally{await db.close();}
});
