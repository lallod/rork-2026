const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { validateRun, FILE, SOURCE_SHA } = require('./a06-report-target-rollback-check.cjs');
const { hash, STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sender = uid(1), recipient = uid(2), outsider = uid(3), conversation = uid(4), message = uid(5), missing = uid(6);

test('Probe accepts only explicit rollback on verified staging', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  assert.equal(validateRun(env, ['--baseline-only']), false);
  assert.equal(validateRun(env, ['--candidate-rollback']), true);
  for (const args of [[], ['--apply'], ['--candidate-rollback','--apply']]) assert.throws(() => validateRun(env,args));
  for (const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'}, {SUPABASE_TARGET_CONFIRM:''},
    {SUPABASE_TARGET_DB_HOST:'localhost'}, {SUPABASE_TARGET_DB_CA_FILE:''}]) assert.throws(() => validateRun({...env,...patch},['--candidate-rollback']));
  assert.equal(hash(fs.readFileSync(FILE)), SOURCE_SHA);
});

test('Private target membership guard uses real PostgreSQL trigger execution', async t => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table conversation_members(conversation_id uuid,user_id uuid,primary key(conversation_id,user_id));
      create table messages(id uuid primary key,conversation_id uuid);
      create table reports(id uuid primary key default gen_random_uuid(),reporter_id uuid,target_type text,target_id uuid,details text,status text default 'pending');
      alter table reports enable row level security;
      grant usage on schema auth to authenticated,anon;
      grant select,insert,update on reports to authenticated,anon;
      create policy report_insert on reports for insert to authenticated with check(reporter_id=auth.uid());
      create policy report_read on reports for select to authenticated using(reporter_id=auth.uid());
      insert into conversation_members values('${conversation}','${sender}'),('${conversation}','${recipient}');
      insert into messages values('${message}','${conversation}');`);
    await db.exec(fs.readFileSync(FILE,'utf8'));
    const insert = (who,type,target) => db.query('insert into reports(reporter_id,target_type,target_id) values($1,$2,$3) returning id',[who,type,target]);
    const asUser = async (who, fn, role = 'authenticated') => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[who || '']);
      await db.exec(`set role ${role}`);
      try { return await fn(); } finally { await db.exec('reset role'); }
    };
    for (const type of ['conversation','message']) {
      const target = type === 'conversation' ? conversation : message;
      for (const user of [sender,recipient]) await t.test(`${type}: member ${user} accepted`,async () => {
        assert.equal((await asUser(user,()=>insert(user,type,target))).rows.length,1);
      });
      await t.test(`${type}: outsider rejected`,async () => {
        await assert.rejects(()=>asUser(outsider,()=>insert(outsider,type,target)),{code:'42501'});
      });
      await t.test(`${type}: privileged insertion cannot manufacture outsider report`,async () => {
        await assert.rejects(()=>insert(outsider,type,target),{code:'42501'});
      });
      await t.test(`${type}: unknown reference rejected`,async () => {
        await assert.rejects(()=>asUser(sender,()=>insert(sender,type,missing)),{code:'42501'});
      });
      await t.test(`${type}: null reference rejected`,async () => {
        await assert.rejects(()=>asUser(sender,()=>insert(sender,type,null)),{code:'42501'});
      });
      await t.test(`${type}: anonymous insert rejected`,async () => {
        await assert.rejects(()=>asUser(null,()=>insert(sender,type,target),'anon'),{code:'42501'});
      });
      await t.test(`${type}: reporter impersonation rejected by RLS`,async () => {
        await assert.rejects(()=>asUser(outsider,()=>insert(sender,type,target)),{code:'42501'});
      });
      await t.test(`${type}: report target retargeting rejected`,async () => {
        const row=(await insert(sender,type,target)).rows[0];
        await assert.rejects(()=>db.query('update reports set target_id=$1 where id=$2',[missing,row.id]),{code:'42501'});
        await assert.rejects(()=>db.query('update reports set reporter_id=$1 where id=$2',[outsider,row.id]),{code:'42501'});
      });
    }
    for (const type of ['post','comment','profile','story','question','answer','event','service','service_review']) {
      await t.test(`${type}: existing nonprivate target rules not replaced`,async () => {
        assert.equal((await asUser(sender,()=>insert(sender,type,missing))).rows.length,1);
      });
    }
    await t.test('Retargeting a nonprivate report to a foreign message is denied',async () => {
      const row=(await insert(outsider,'post',missing)).rows[0];
      await assert.rejects(()=>db.query("update reports set target_type='message',target_id=$1 where id=$2",[message,row.id]),{code:'42501'});
    });
    await t.test('Unchanged history survives member removal; new submissions do not',async () => {
      const row=(await insert(recipient,'message',message)).rows[0];
      await db.query('delete from conversation_members where user_id=$1',[recipient]);
      await assert.rejects(()=>asUser(recipient,()=>insert(recipient,'message',message)),{code:'42501'});
      await db.query("update reports set target_id=target_id,reporter_id=reporter_id,details='Reviewed',status='resolved' where id=$1",[row.id]);
      assert.equal((await db.query('select status from reports where id=$1',[row.id])).rows[0].status,'resolved');
    });
    await t.test('Guard does not grant executable RPC to any client role',async () => {
      for (const role of ['anon','authenticated','service_role']) {
        assert.equal((await db.query("select has_function_privilege($1,'guard_private_report_target_membership()','EXECUTE') as allowed",[role])).rows[0].allowed,false);
      }
    });
  } finally { await db.close(); }
});
