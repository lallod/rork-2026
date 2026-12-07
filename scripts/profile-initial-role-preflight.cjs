const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'docs/verification/rea-admin-2026-10-22/profile-preflight.json');
const sources = [
  'supabase/migrations/202606260001_initial_platform.sql',
  'supabase/migrations/202607100025_profile_self_lifecycle_guard.sql',
  'supabase/migrations/202607100034_active_real_admin_gate.sql',
];
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const functionNames = ['create_profile_for_new_auth_user', 'prevent_profile_role_escalation',
  'prevent_profile_self_lifecycle_change', 'is_admin', 'is_active_admin_profile', 'current_user_role'];

async function main() {
  assert.deepEqual(TARGET, { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' });
  assert.equal(fs.existsSync(out), false, 'Preserve the previous observation; do not repeat unchanged');
  const local = sources.map(file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')).join('\n');
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    const readOnly = (await db.query('show transaction_read_only')).rows[0].transaction_read_only;
    assert.equal(readOnly, 'on');
    const target = (await db.query('select project_ref,environment from c01_integration_assurance.target')).rows;
    assert.deepEqual(target, [{ project_ref: TARGET.projectRef, environment: 'staging' }]);
    const table = (await db.query(`select relrowsecurity rls,relforcerowsecurity forced_rls,
      pg_get_userbyid(relowner) owner from pg_class where oid='public.profiles'::regclass`)).rows;
    const policies = (await db.query(`select policyname,permissive,roles,cmd,qual,with_check
      from pg_policies where schemaname='public' and tablename='profiles' order by policyname`)).rows;
    const grants = (await db.query(`select role,privilege,
      has_table_privilege(role,'public.profiles',privilege) allowed
      from unnest(array['anon','authenticated','service_role']) role
      cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) privilege order by role,privilege`)).rows;
    const columnGrants = (await db.query(`select grantee,column_name,privilege_type from information_schema.column_privileges
      where table_schema='public' and table_name='profiles' and grantee in ('anon','authenticated','service_role')
      order by grantee,column_name,privilege_type`)).rows;
    const triggers = (await db.query(`select n.nspname schema,c.relname relation,t.tgname name,
      t.tgenabled enabled,pg_get_triggerdef(t.oid) definition
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where not t.tgisinternal and t.tgrelid in ('public.profiles'::regclass,'auth.users'::regclass)
      order by 1,2,3`)).rows;
    const functions = (await db.query(`select p.proname name,p.prosrc body,p.prosecdef definer,p.proconfig config,
      pg_get_userbyid(p.proowner) owner,pg_get_function_identity_arguments(p.oid) arguments,
      has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
      from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=any($1::text[]) order by 1`, [functionNames])).rows
      .map(fn => ({ ...fn, bodySha256: hash(fn.body), localBodyMatch: local.includes(fn.body.replace(/\r\n/g, '\n')) }));
    const counts = (await db.query(`select
      (select count(*)::int from auth.users) auth_users,
      (select count(*)::int from public.profiles) profiles,
      (select count(*)::int from auth.users u left join public.profiles p on p.user_id=u.id where p.user_id is null) missing_profiles,
      (select count(*)::int from public.profiles p left join auth.users u on u.id=p.user_id where u.id is null) orphan_profiles,
      (select count(*)::int from public.profiles where role in ('admin','super_admin') and status='active'
        and deleted_at is null and not coalesce(is_synthetic_user,false)) active_real_admins`)).rows[0];
    const roleCounts = (await db.query('select role,status,count(*)::int count from public.profiles group by role,status order by 1,2')).rows;
    const defaultRole = (await db.query(`select column_default from information_schema.columns
      where table_schema='public' and table_name='profiles' and column_name='role'`)).rows;
    await db.query('rollback');
    const result = { schemaVersion: 1, taskIds: ['A06', 'C03'], observedAt: new Date().toISOString(),
      target: TARGET, transactionReadOnly: true, table, policies, grants, columnGrants, triggers, functions, counts, roleCounts, defaultRole,
      sources: sources.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })),
      limits: ['Read-only current schema/grant/count observation; no account or SQL mutation.',
        'No member names, addresses, passwords, tokens, messages or attachment URLs were selected.',
        'This does not exercise authenticated HTTP insertion or an account with a missing profile.'],
    };
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ readOnly: true, counts, roleCounts, table, policies,
      grants: grants.filter(row => row.role === 'authenticated'),
      functions: functions.map(({ name, localBodyMatch, definer }) => ({ name, localBodyMatch, definer })) }));
  } finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
}
main().catch(error => { console.error(JSON.stringify({ code: error.code || 'PROFILE_PREFLIGHT_FAILED',
  message: String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[redacted]') })); process.exitCode = 1; });
