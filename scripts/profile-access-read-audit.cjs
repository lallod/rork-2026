const fs = require('node:fs');
const path = require('node:path');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

function connectionOptions(env) {
  const ref = env.SUPABASE_TARGET_PROJECT_REF;
  if (!/^[a-z0-9]{20}$/u.test(ref || '')) throw new Error('A configured target project is required');
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com$/u.test(env.SUPABASE_TARGET_DB_HOST || '')) {
    throw new Error('A Supabase pooler host is required');
  }
  return {
    host: env.SUPABASE_TARGET_DB_HOST, port: 5432, user: `postgres.${ref}`, database: 'postgres',
    ssl: { rejectUnauthorized: true, ...(env.SUPABASE_TARGET_DB_CA_FILE
      ? { ca: fs.readFileSync(path.resolve(env.SUPABASE_TARGET_DB_CA_FILE), 'utf8') } : {}) },
    connectionTimeoutMillis: 20_000, statement_timeout: 15_000,
    options: '-c default_transaction_read_only=on',
  };
}

async function readAs(client, role, userId, callback) {
  if (!['anon', 'authenticated'].includes(role)) throw new Error('Unsupported audit role');
  await client.query('savepoint audit_identity');
  try {
    await client.query({
      text: "select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)",
      values: [userId || '', role, JSON.stringify({ role, ...(userId ? { sub: userId } : {}) })], queryMode: 'extended',
    });
    await client.query(role === 'anon' ? 'set local role anon' : 'set local role authenticated');
    return await callback();
  } finally {
    // Rolling back the savepoint restores both role and claims, even after SQL errors.
    await client.query('rollback to savepoint audit_identity');
    await client.query('release savepoint audit_identity');
  }
}

async function readIds(client, text, values = []) {
  await client.query('savepoint audit_query');
  try {
    const result = await client.query({ text, values, queryMode: 'extended' });
    return { ids: result.rows.map((row) => row.user_id), denied: false };
  } catch (error) {
    await client.query('rollback to savepoint audit_query');
    if (error.code === '42501') return { ids: [], denied: true };
    throw error;
  } finally {
    await client.query('release savepoint audit_query');
  }
}

function compareIds(actual, expected, allowDenial = false) {
  if (actual.denied) return allowDenial && expected.length === 0;
  return actual.ids.length === new Set(actual.ids).size
    && actual.ids.length === expected.length
    && actual.ids.every((id) => expected.includes(id));
}

async function auditProfileAccess(client) {
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: ok === true });
  await client.query('begin isolation level repeatable read read only');
  try {
    const { rows: profiles } = await client.query({ text: `select user_id,
      role in ('admin', 'super_admin') as admin_role,
      public.is_public_dating_profile(user_id) as public_eligible,
      coalesce(is_internal_test_account, false) as internal_test,
      profile_visibility <> 'everyone' as hidden
      from public.profiles order by user_id limit 101`, queryMode: 'extended' });
    if (!profiles.length || profiles.length > 100) throw new Error('Profile audit requires 1-100 rows; larger populations need an approved sample');
    const ids = profiles.map((profile) => profile.user_id);
    const members = profiles.filter((profile) => !profile.admin_role);
    const { rows: locations } = await client.query({ text: 'select user_id from public.user_locations where user_id = any($1::uuid[])', values: [ids], queryMode: 'extended' });
    const { rows: blocks } = await client.query({ text: 'select blocker_id, blocked_id from public.blocks where deleted_at is null and blocker_id = any($1::uuid[]) and blocked_id = any($1::uuid[])', values: [ids], queryMode: 'extended' });
    const { rows: guards } = await client.query({ text: `select
      (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass) as profiles_rls,
      (select relrowsecurity from pg_class where oid = 'public.user_locations'::regclass) as locations_rls,
      not exists (select 1 from pg_roles where rolname in ('anon', 'authenticated') and (rolbypassrls or rolsuper)) as roles_restricted,
      not has_column_privilege('anon', 'public.profiles', 'email', 'SELECT') as anon_email_private,
      not has_column_privilege('anon', 'public.profiles', 'birthday', 'SELECT') as anon_birthday_private,
      not has_column_privilege('authenticated', 'public.profiles', 'email', 'SELECT') as member_email_private,
      not has_column_privilege('authenticated', 'public.profiles', 'birthday', 'SELECT') as member_birthday_private`, queryMode: 'extended' });
    for (const [name, ok] of Object.entries(guards[0])) check(name, ok);
    check('member_sample_present', members.length > 0);

    const context = async (role, userId) => {
      const { rows } = await client.query({ text: "select current_user as role, auth.uid() as user_id, current_setting('transaction_read_only') as read_only", queryMode: 'extended' });
      check('role_claims_read_only', rows[0].role === role && rows[0].user_id === userId && rows[0].read_only === 'on');
    };
    await readAs(client, 'anon', null, async () => {
      await context('anon', null);
      for (const text of ['select user_id from public.profiles', 'select user_id from public.user_locations', 'select user_id from public.get_my_private_profile()']) {
        check('anonymous_denied', compareIds(await readIds(client, text), [], true));
      }
    });

    for (const member of members) {
      await readAs(client, 'authenticated', member.user_id, async () => {
        await context('authenticated', member.user_id);
        const { rows } = await client.query({ text: 'select public.is_admin() as admin', queryMode: 'extended' });
        check('member_not_admin', rows[0].admin === false);
        const publicIds = profiles.filter((target) => target.public_eligible && !blocks.some((block) =>
          (block.blocker_id === member.user_id && block.blocked_id === target.user_id)
          || (block.blocked_id === member.user_id && block.blocker_id === target.user_id))).map((target) => target.user_id);
        const profileIds = [...new Set([member.user_id, ...publicIds])];
        check('profile_row_visibility', compareIds(await readIds(client, 'select user_id from public.profiles'), profileIds));
        check('private_profile_owner_only', compareIds(await readIds(client, 'select user_id from public.get_my_private_profile()'), [member.user_id]));
        check('precise_location_owner_only', compareIds(await readIds(client, 'select user_id from public.user_locations'), locations.filter((row) => row.user_id === member.user_id).map((row) => row.user_id)));
        check('public_age_visibility', compareIds(await readIds(client, 'select user_id from public.public_profile_ages($1::uuid[])', [ids]), publicIds));
        check('public_location_visibility', compareIds(await readIds(client, 'select user_id from public.public_profile_locations($1::uuid[])', [ids]), publicIds.filter((id) => locations.some((row) => row.user_id === id))));
      });
    }
    return {
      scope: 'Read-only PostgreSQL role/claim simulation on existing rows; not client-token authentication or full RLS approval.',
      ok: checks.every((item) => item.ok), profiles: profiles.length, membersTested: members.length,
      publicEligible: profiles.filter((row) => row.public_eligible).length,
      internalTestProfiles: profiles.filter((row) => row.internal_test).length,
      hiddenProfiles: profiles.filter((row) => row.hidden).length, activeBlockPairs: blocks.length,
      checks: checks.length, failedChecks: checks.filter((item) => !item.ok).map((item) => item.name),
      notProven: [
        'Independent correctness of is_public_dating_profile eligibility rules',
        'Client JWT validation, writes, column-lock triggers, two-device behavior and all other RPCs',
        ...(blocks.length ? [] : ['Blocked-pair behavior: no existing block fixtures']),
        ...(profiles.some((row) => row.hidden) ? [] : ['Explicit private-profile behavior: no existing hidden fixtures']),
      ],
    };
  } finally {
    await client.query('rollback');
  }
}

async function main() {
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST'] });
  const options = connectionOptions(process.env);
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', process.env.SUPABASE_TARGET_PROJECT_REF).getPassword();
  if (!password) throw new Error('Database credential unavailable');
  const client = new Client({ ...options, password });
  try {
    await client.connect();
    const result = await auditProfileAccess(client);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } finally { await client.end(); }
}

module.exports = { connectionOptions, readAs, readIds, compareIds, auditProfileAccess };
if (require.main === module) main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: 'Profile access audit did not complete', code: /^[A-Z0-9]{5}$/u.test(error.code || '') ? error.code : 'AUDIT_ERROR' }));
  process.exitCode = 1;
});
