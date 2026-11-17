const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');

const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'docs/verification/rea-admin-2026-10-22');
const candidate = 'supabase/candidates/202610220001_profile_initial_role_guard.sql';
const policyName = 'profiles_initial_role_guard';
const fixture = '00000000-0000-4000-8000-000000000004';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const json = name => JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(directory, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function state(db) {
  const policies = (await db.query(`select policyname,permissive,roles,cmd,qual,with_check from pg_policies
    where schemaname='public' and tablename='profiles' order by policyname`)).rows;
  const schema = (await db.query(`select
    (select encode(sha256(convert_to(string_agg(pg_get_functiondef(p.oid),E'\n' order by p.oid),'UTF8')),'hex')
      from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f') functions,
    (select encode(sha256(convert_to(string_agg(pg_get_triggerdef(t.oid),E'\n' order by t.tgname),'UTF8')),'hex')
      from pg_trigger t where t.tgrelid='public.profiles'::regclass) triggers,
    (select encode(sha256(convert_to(string_agg(to_jsonb(c)::text,E'\n' order by column_name,grantee,privilege_type),'UTF8')),'hex')
      from information_schema.column_privileges c where table_schema='public' and table_name='profiles') grants`)).rows[0];
  const data = {};
  for (const table of ['public.profiles', 'auth.users', 'auth.sessions', 'auth.mfa_factors']) {
    data[table] = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${table} t`)).rows[0];
  }
  const counts = (await db.query(`select
    (select count(*)::int from auth.users u left join public.profiles p on p.user_id=u.id where p.user_id is null) missing_profiles,
    (select count(*)::int from public.profiles where role in ('admin','super_admin') and status='active'
      and deleted_at is null and not coalesce(is_synthetic_user,false)) admins,
    (select count(*)::int from auth.users where id=$1) fixture_auth,
    (select count(*)::int from public.profiles where user_id=$1) fixture_profiles`, [fixture])).rows[0];
  return { policies, schema, data, counts };
}
function unchanged(before, after, installed) {
  assert.deepEqual(after.schema, before.schema, 'Functions, triggers or grants changed');
  assert.deepEqual(after.data, before.data, 'Protected profile/Auth state changed');
  assert.deepEqual(after.counts, before.counts, 'Account or missing-profile counts changed');
  assert.deepEqual(after.policies.filter(row => row.policyname !== policyName), before.policies, 'Existing policies changed');
  const added = after.policies.filter(row => row.policyname === policyName);
  if (!installed) assert.deepEqual(added, []);
  else assert.deepEqual(added, [{ policyname: policyName, permissive: 'RESTRICTIVE', roles: '{authenticated}',
    cmd: 'INSERT', qual: null, with_check: "((role = 'member'::user_role) OR is_admin())" }]);
}
async function probe(db, role, profileRole, expectedCode) {
  await db.query('savepoint role_probe');
  let code = null;
  try {
    assert.ok(['authenticated', 'anon', 'service_role'].includes(role));
    await db.query(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)",
      [role === 'anon' ? '' : fixture, role]);
    await db.query('insert into public.profiles(user_id,role) values($1,$2)', [fixture, profileRole]);
  } catch (error) { code = error.code; }
  finally { await db.query('rollback to savepoint role_probe'); await db.query('release savepoint role_probe'); }
  assert.equal(code, expectedCode, `Unexpected ${role}/${profileRole} boundary`);
  return { caller: role, profileRole, expectedCode, observedCode: code, passed: true };
}
async function readOnly(db, action) {
  await db.query('begin isolation level repeatable read read only');
  try { return await action(); } finally { await db.query('rollback'); }
}
async function main() {
  const mode = process.argv[2]; assert.ok(['rehearse', 'apply', 'verify'].includes(mode));
  assert.deepEqual(TARGET, { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' });
  const sql = fs.readFileSync(path.join(root, candidate), 'utf8'), sha256 = hash(Buffer.from(sql));
  const local = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/rea-security-2026-10-22/profile-role-after.json'), 'utf8'));
  assert.equal(local.sources.find(row => row.file === candidate).sha256, sha256);
  assert.equal(local.status, 'LOCAL_CANDIDATE_PASS'); assert.equal(local.checks.length, 13); assert.ok(local.checks.every(row => row.passed));
  if (mode === 'apply') {
    assert.equal(process.argv[3], sha256, 'Bind installation to the reviewed candidate');
    assert.equal(json('profile-rehearsal').status, 'ROLLED_BACK_PASS');
    assert.equal(json('profile-rehearsal').candidateSha256, sha256);
    assert.ok(!fs.existsSync(path.join(directory, 'profile-before-install.json')), 'Reconcile an earlier install attempt before retrying');
  }
  const db = connection(); let before, commitAttempted = false, committed = false;
  try {
    await db.connect();
    if (mode === 'verify') {
      assert.equal(json('profile-installed').candidateSha256, sha256);
      before = json('profile-before-install').before;
      unchanged(before, await readOnly(db, () => state(db)), true);
      await db.query('begin read write');
      await db.query("set local lock_timeout='3s';set local statement_timeout='15s';set local idle_in_transaction_session_timeout='60s'");
      const checks = [];
      for (const role of ['admin', 'super_admin', 'service_provider', 'event_organizer']) checks.push(await probe(db, 'authenticated', role, '42501'));
      checks.push(await probe(db, 'authenticated', 'member', '23503'));
      checks.push(await probe(db, 'anon', 'member', '42501'));
      checks.push(await probe(db, 'service_role', 'member', '23503'));
      await db.query('rollback'); unchanged(before, await readOnly(db, () => state(db)), true);
      save('profile-post-install', { status: 'INDEPENDENT_CONNECTION_PASS', observedAt: new Date().toISOString(),
        target: TARGET, candidateSha256: sha256, checks, protectedStatePreserved: true, accountCreation: false,
        limits: json('profile-rehearsal').limits });
      console.log('Seven post-install probes passed on a new connection; no account/data changes.'); return;
    }
    before = await readOnly(db, async () => {
      assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
        [{ project_ref: TARGET.projectRef, environment: 'staging' }]);
      const observed = await state(db), preflight = json('profile-preflight');
      assert.deepEqual(observed.policies, preflight.policies);
      assert.deepEqual(observed.counts, { missing_profiles: 0, admins: 1, fixture_auth: 0, fixture_profiles: 0 });
      return observed;
    });
    if (mode === 'apply') save('profile-before-install', { observedAt: new Date().toISOString(), target: TARGET, candidateSha256: sha256, before });
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s';set local statement_timeout='15s';set local idle_in_transaction_session_timeout='60s'");
    // No Auth row exists: even the unguarded baseline must stop at its foreign key.
    const baseline = await probe(db, 'authenticated', 'super_admin', '23503');
    await db.query(sql);
    const checks = [];
    for (const role of ['admin', 'super_admin', 'service_provider', 'event_organizer']) checks.push(await probe(db, 'authenticated', role, '42501'));
    checks.push(await probe(db, 'authenticated', 'member', '23503'));
    checks.push(await probe(db, 'anon', 'member', '42501'));
    checks.push(await probe(db, 'service_role', 'member', '23503'));
    unchanged(before, await state(db), true);
    if (mode === 'rehearse') {
      await db.query('rollback'); unchanged(before, await readOnly(db, () => state(db)), false);
      save('profile-rehearsal', { status: 'ROLLED_BACK_PASS', observedAt: new Date().toISOString(), target: TARGET,
        candidateSha256: sha256, baseline, checks, protectedStatePreserved: true, accountCreation: false,
        limits: ['Database-role/claim probes against a nonexistent fixture ID, not hosted Auth/HTTP login.',
          'Every attempted row was rejected; the default member/service path was checked only as far as the expected foreign-key rejection.'],
      });
      console.log('Role-guard rehearsal passed: baseline and seven probes; all changes rolled back, protected state unchanged.'); return;
    }
    commitAttempted = true; await db.query('commit'); committed = true;
    unchanged(before, await readOnly(db, () => state(db)), true);
    save('profile-installed', { status: 'INSTALLED_AND_READBACK_PASS', observedAt: new Date().toISOString(), target: TARGET,
      candidate, candidateSha256: sha256, baseline, checks, protectedStatePreserved: true, accountCreation: false,
      productionChanged: false, frontendDeployed: false, published: false,
      limits: json('profile-rehearsal').limits,
      rollback: 'Only if this exact policy must be reverted: DROP POLICY profiles_initial_role_guard ON public.profiles. Do not change existing policies, roles or data. Reverting reopens the documented conditional insert gap.',
    });
    console.log('Role guard installed only in staging; seven probes passed, one admin and protected profile/Auth state unchanged.');
  } catch (error) {
    await db.query('rollback').catch(() => {});
    const result = { status: 'STOPPED', observedAt: new Date().toISOString(), target: TARGET, candidateSha256: sha256,
      code: error.code || 'GUARD_CHECK_FAILED', message: error.message, commitAttempted, committed, automaticRetry: false };
    save('profile-' + mode + '-failure', result); console.error(JSON.stringify(result)); process.exitCode = 1;
  } finally { await db.end().catch(() => {}); }
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
