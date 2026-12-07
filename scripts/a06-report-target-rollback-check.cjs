const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: APPLIED } = require('./a06-activate-stage-ordinary-sharing.cjs');

const FILE = 'supabase/migrations/202609290004_private_report_target_membership.sql';
const SOURCE_SHA = '3be5eb125b7ecaacc27ed8a37f7e0cea2fb230468a3b1324bfbc27813304138e';
const BASELINE = '11075aa878e77460b36bf45d0bad9829655106bc29efe3cf16383ecf6fd55dc9';
const TABLES = ['reports', 'conversations', 'conversation_members', 'messages', 'profiles', 'blocks'];
function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(args.length === 1 && ['--baseline-only', '--candidate-rollback'].includes(args[0]));
  return args[0] === '--candidate-rollback';
}
async function snapshot(db) {
  return {
    previous: await readState(db),
    triggers: (await db.query(`select c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition,
      pg_get_functiondef(t.tgfoid) as function_definition from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=any($1)
      and not t.tgisinternal order by 1,2`, [TABLES])).rows,
    functions: (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,
      p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('is_visible_moderation_target','guard_pending_report_visible_target',
      'guard_private_report_target_membership') order by 1`)).rows,
    policies: (await db.query(`select tablename,policyname,roles::text[],cmd,qual,with_check from pg_policies
      where schemaname='public' and tablename=any($1) order by 1,2`, [TABLES])).rows,
    reports: (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(r)::text,''
      order by to_jsonb(r)::text),'')) as fingerprint from public.reports r`)).rows,
  };
}
async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const sql = candidate ? fs.readFileSync(FILE, 'utf8') : null;
  if (candidate) assert.equal(hash(sql), SOURCE_SHA, 'Exact reviewed candidate required');
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['sender','recipient','outsider','conversation','message','missing'].map(key => [key, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-report-targets', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', runId, projectRef: STAGING_REF, candidate, mode: 'rollback-only',
    startedAt: new Date().toISOString(), probeSha256: hash(fs.readFileSync(__filename)),
    sourceFile: candidate ? FILE : null, sourceSha256: sql ? hash(sql) : null, checks: [], findings: [],
    limits: ['Real PostgreSQL ordinary roles and claims; not Auth HTTP or native UI.',
      'Only fresh transaction-local accounts and conversations. No Storage files, admin, external calls or permanent activation.',
      'Only private conversation/message report target membership, not every content/report contract.'] };
  const save = (name, data) => fs.writeFileSync(path.join(directory, name), JSON.stringify(data, null, 2) + '\n');
  const check = (name, pass) => { report.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); assert.ok(pass, name); };
  const query = (who, text, values, role = 'authenticated') => ordinary(db, who, () => db.query(text, values), role);
  const insert = (who, type, target, role = 'authenticated', reporter = who) => query(who,
    `insert into public.reports(reporter_id,target_type,target_id,reason,category,severity)
      values($1,$2,$3,'A06 private target fixture','other','medium') returning id`, [reporter, type, target], role);
  const deny = async (name, fn, codes) => { let error; try { await fn(); } catch (caught) { error = caught; }
    if (!codes.includes(error?.code)) report.unexpected = { name, code: error?.code, message: error?.message };
    check(name, codes.includes(error?.code)); };
  const isolated = async fn => { await db.query('savepoint scenario'); try { await fn(); } finally {
    await db.query('rollback to savepoint scenario'); await db.query('release savepoint scenario'); } };
  let before, inTransaction = false;
  try {
    await db.connect(); await observer.connect();
    before = await snapshot(db);
    validateApplied(before.previous, fs.readFileSync(APPLIED, 'utf8'));
    assert.ok(!before.functions.some(row => row.signature.startsWith('guard_private_report_target_membership')));
    assert.ok(!before.triggers.some(row => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)));
    report.beforeFingerprint = hash(JSON.stringify(before)); save('before.json', before);
    if (candidate) assert.equal(report.beforeFingerprint, BASELINE, 'Reviewed baseline must be unchanged');
    await db.query('begin read write'); inTransaction = true;
    await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='15s'");
    await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive staging contract lock', (await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged before fixture writes', hash(JSON.stringify(await snapshot(db))) === report.beforeFingerprint);
    if (candidate) {
      await db.query(sql);
      const prepared = await snapshot(db);
      report.candidateFingerprint = hash(JSON.stringify(prepared));
      save('candidate.json', prepared);
      const outside = structuredClone(prepared);
      outside.triggers = outside.triggers.filter(row => row.tgname !== 'reports_private_target_membership_guard');
      outside.previous.core.sharing.media.attachments.triggers = outside.previous.core.sharing.media.attachments.triggers
        .filter(row => row.tgname !== 'reports_private_target_membership_guard');
      outside.functions = outside.functions.filter(row => !row.signature.startsWith('guard_private_report_target_membership('));
      check('Candidate changes only one report trigger and its function', JSON.stringify(outside) === JSON.stringify(before));
    }
    for (const label of ['sender','recipient','outsider']) {
      const id = ids[label], email = `a06-report-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_report_target_rollback','run_id',$3::text),now(),now())`, [id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 report fixture','member','active',false,'none',now(),100) on conflict(user_id) do update
        set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',
        profile_completed_at=now(),completion_score=100`, [id,email]);
      check(`${label}: ordinary active profile`, (await db.query('select public.is_real_active_profile($1) as active',[id])).rows[0].active);
    }
    await db.query('insert into public.conversations(id) values($1)', [ids.conversation]);
    await db.query('insert into public.conversation_members(conversation_id,user_id) values($1,$2),($1,$3)', [ids.conversation,ids.sender,ids.recipient]);
    await db.query("insert into public.messages(id,conversation_id,sender_id,body) values($1,$2,$3,'A06 private fixture')", [ids.message,ids.conversation,ids.sender]);
    for (const type of ['conversation','message']) {
      const target = ids[type];
      for (const label of ['sender','recipient']) check(`${type}: ${label} can report exact target`, (await insert(ids[label],type,target)).rowCount === 1);
      check(`${type}: outsider cannot read original`, (await query(ids.outsider,`select id from public.${type === 'message' ? 'messages' : 'conversations'} where id=$1`,[target])).rowCount === 0);
      if (candidate) await deny(`${type}: outsider cannot report private target`, () => insert(ids.outsider,type,target), ['42501']);
      else {
        const result = await insert(ids.outsider,type,target);
        check(`${type}: baseline reproduced unauthorized report`, result.rowCount === 1);
        report.findings.push({ type, issue: 'Nonmember can insert report for unreadable private target', reportId: result.rows[0].id });
      }
      await deny(`${type}: anonymous cannot report`, () => insert(null,type,target,'anon',ids.sender), ['42501','P0001']);
      await deny(`${type}: forged reporter denied`, () => insert(ids.outsider,type,target,'authenticated',ids.sender), ['42501']);
      await deny(`${type}: unknown UUID denied`, () => insert(ids.sender,type,ids.missing), ['42501','P0001']);
      await deny(`${type}: prefixed alias rejected by UUID contract`, () => insert(ids.sender,type,`ai:${target}`), ['22P02']);
      if (candidate) {
        await isolated(async () => {
          await db.query('delete from public.conversation_members where conversation_id=$1 and user_id=$2',[ids.conversation,ids.recipient]);
          await deny(`${type}: removed member denied`, () => insert(ids.recipient,type,target), ['42501']);
        });
        for (const [blocker, blocked] of [[ids.sender,ids.recipient],[ids.recipient,ids.sender]]) await isolated(async () => {
          await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker,blocked]);
          check(`${type}: member can still report abuse after blocking ${blocker === ids.sender ? 'sender' : 'recipient'}`,
            (await insert(ids.recipient,type,target)).rowCount === 1);
          await deny(`${type}: block does not admit outsider`, () => insert(ids.outsider,type,target), ['42501']);
        });
      }
    }
    if (candidate) await isolated(async () => {
      const row = (await insert(ids.recipient,'message',ids.message)).rows[0];
      await db.query('delete from public.conversation_members where conversation_id=$1 and user_id=$2',[ids.conversation,ids.recipient]);
      check('Unchanged historical report remains administratively updatable after member removal',
        (await db.query("update public.reports set details='Preserved case' where id=$1 returning id",[row.id])).rowCount === 1);
    });
    check('Reporter can read own receipts', (await query(ids.recipient,'select id from public.reports where reporter_id=$1',[ids.recipient])).rowCount >= 2);
    check('Other reporters cannot read private reports', (await query(ids.outsider,'select id from public.reports where reporter_id=$1',[ids.recipient])).rowCount === 0);
  } catch (error) { report.failure = { code: error.code, message: error.message }; }
  finally {
    if (inTransaction) { try { await db.query('rollback'); report.rollbackConfirmed = true; } catch (error) { report.cleanupFailure = error.message; } }
    await db.end().catch(() => {});
    if (before) try {
      await observer.query('begin isolation level repeatable read read only');
      const after = await snapshot(observer); save('after.json',after);
      check('Independent readback: schema, reports, existing data and ledger unchanged', JSON.stringify(after) === JSON.stringify(before));
      report.residue = (await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports,
        (select count(*)::int from public.conversations where id=$2) as conversations`, [[ids.sender,ids.recipient,ids.outsider],ids.conversation])).rows[0];
      check('No disposable accounts or reports remain', Object.values(report.residue).every(n => n === 0));
      await observer.query('rollback'); report.independentReadback = true;
    } catch (error) { report.cleanupFailure = error.message; }
    await observer.end().catch(() => {});
    report.finishedAt = new Date().toISOString();
    report.status = !report.failure && !report.cleanupFailure && report.rollbackConfirmed && report.independentReadback ? 'PASS' : 'FAIL';
    save('results.json',report); console.log(JSON.stringify({ ...report, evidence: directory },null,2));
    if (report.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { validateRun, snapshot, FILE, SOURCE_SHA, BASELINE };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
