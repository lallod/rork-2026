const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '..');
const candidate = 'supabase/candidates/202610220001_profile_initial_role_guard.sql';
const input = [
  'supabase/migrations/202606260001_initial_platform.sql',
  'supabase/migrations/202606290001_synthetic_user_metadata.sql',
  'supabase/migrations/202607100025_profile_self_lifecycle_guard.sql',
  'supabase/migrations/202607100034_active_real_admin_gate.sql',
];
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const between = (source, start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Expected SQL source block is missing');
  return source.slice(a, b);
};
const user = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

async function main() {
  assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--baseline'));
  const baseline = process.argv.includes('--baseline');
  const db = new PGlite();
  const checks = [];
  const check = async (name, action) => { await action(); checks.push({ name, passed: true }); };
  const asMember = async action => {
    await db.exec('set role authenticated');
    try { return await action(); } finally { await db.exec('reset role'); }
  };
  try {
    const initial = read(input[0]);
    await db.exec(`create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb not null default '{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
      grant usage on schema auth to authenticated,service_role;
      grant execute on all functions in schema auth to authenticated,service_role;
      create type public.user_role as enum ('member','service_provider','event_organizer','admin','super_admin');
      create type public.profile_status as enum ('incomplete','active','hidden','suspended','deleted');`);
    await db.exec(between(initial, 'create table if not exists public.profiles (', 'create table if not exists public.user_locations ('));
    await db.exec(between(initial, 'create or replace function public.create_profile_for_new_auth_user()', 'create or replace function public.is_active_profile('));
    await db.exec(between(initial, 'create or replace function public.prevent_profile_role_escalation()', 'create index if not exists profiles_active_idx'));
    for (const file of input.slice(1)) await db.exec(read(file));
    await db.exec(`alter table public.profiles enable row level security;
      grant select,insert,update,delete on public.profiles to authenticated,service_role;
      create policy fixture_owner_read on public.profiles for select to authenticated using(user_id=auth.uid());`);
    await db.exec(between(initial, 'drop policy if exists "profiles_update_own"', 'drop policy if exists "own_or_admin_select_user_locations"'));
    if (!baseline) {
      await db.exec(read(candidate));
      await db.exec(read(candidate));
    }
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)", [user]);
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',
      [user, 'ordinary-fixture@example.invalid', JSON.stringify({ role: 'super_admin' })]);
    await check('Auth trigger creates a member and ignores supplied role metadata', async () => {
      assert.equal((await db.query('select role from profiles where user_id=$1', [user])).rows[0].role, 'member');
    });
    await check('An intact member profile cannot change its role', async () => {
      await assert.rejects(() => asMember(() => db.query("update profiles set role='super_admin' where user_id=$1", [user])), /Only admins/);
    });
    await check('A member cannot remove its own profile through these policies', async () => {
      assert.equal((await asMember(() => db.query('delete from profiles where user_id=$1 returning user_id', [user]))).rows.length, 0);
    });
    // Explicit abnormal-state fixture, not a route available to an ordinary member.
    await db.query('delete from profiles where user_id=$1', [user]);
    if (baseline) {
      await asMember(() => db.query("insert into profiles(user_id,role,status) values($1,'super_admin','active')", [user]));
      await check('Conditional gap reproduced only after privileged fixture removal of the profile', async () => {
        assert.equal((await asMember(() => db.query('select public.is_admin() as allowed'))).rows[0].allowed, true);
      });
    } else {
      for (const role of ['admin', 'super_admin', 'service_provider', 'event_organizer']) {
        await check(`Missing-profile member insert cannot self-assign ${role}`, async () => {
          await assert.rejects(() => asMember(() => db.query('insert into profiles(user_id,role,status) values($1,$2,\'active\')', [user, role])), { code: '42501' });
        });
      }
      await check('Missing-profile recovery with the default member role still works', async () => {
        assert.equal((await asMember(() => db.query('insert into profiles(user_id) values($1) returning role', [user]))).rows[0].role, 'member');
      });
      await check('Existing member upsert remains possible without role escalation', async () => {
        await asMember(() => db.query("insert into profiles(user_id,display_name) values($1,'Fixture updated') on conflict(user_id) do update set display_name=excluded.display_name", [user]));
        assert.equal((await db.query('select display_name from profiles where user_id=$1', [user])).rows[0].display_name, 'Fixture updated');
      });
      await check('Restrictive policy cannot replace ownership checks', async () => {
        await db.query('insert into auth.users(id,email) values($1,$2)', [other, 'other-fixture@example.invalid']);
        await db.query('delete from profiles where user_id=$1', [other]);
        await assert.rejects(() => asMember(() => db.query('insert into profiles(user_id) values($1)', [other])), { code: '42501' });
      });
      await check('Authorized service role retains its existing database bypass', async () => {
        await db.exec('set role service_role');
        try { await db.query('insert into profiles(user_id) values($1)', [other]); }
        finally { await db.exec('reset role'); }
      });
      await check('Authorized admin predicate is preserved without creating an admin account', async () => {
        await db.exec('create or replace function public.is_admin() returns boolean language sql stable as $$select true$$');
        await db.query('delete from profiles where user_id=$1', [other]);
        await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
        await asMember(() => db.query("insert into profiles(user_id,role) values($1,'service_provider')", [other]));
        assert.equal((await db.query('select role from profiles where user_id=$1', [other])).rows[0].role, 'service_provider');
      });
      await check('Policy remains restrictive and insert-only for authenticated callers', async () => {
        const row = (await db.query("select permissive,roles,cmd from pg_policies where policyname='profiles_initial_role_guard'")).rows[0];
        assert.equal(row.permissive, 'RESTRICTIVE');
        assert.equal(row.cmd, 'INSERT');
        assert.deepEqual(row.roles, ['authenticated']);
      });
    }
    const result = { schemaVersion: 1, date: '2026-10-22', taskIds: ['A06', 'C04'],
      status: baseline ? 'CONDITIONAL_GAP_REPRODUCED' : 'LOCAL_CANDIDATE_PASS', checks,
      sources: [...input, ...(baseline ? [] : [candidate])].map(file => ({ file,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })),
      scope: 'In-memory PostgreSQL using the named actual profile/auth-trigger/role/lifecycle policies and functions. Minimal Auth schema and ordinary table privileges are explicit fixtures.',
      limits: ['A missing profile was arranged by the database owner, not produced by an ordinary account.',
        'This does not demonstrate an exploit against an intact account or establish current hosted grants/state.',
        'No remote database, live Auth account, provider, existing admin or production was accessed. No deployment.'],
    };
    const directory = path.join(root, 'docs/verification/rea-security-2026-10-22');
    fs.mkdirSync(directory, { recursive: true });
    const destination = path.join(directory, baseline ? 'profile-role-before.json' : 'profile-role-after.json');
    if (fs.existsSync(destination)) assert.deepEqual(JSON.parse(fs.readFileSync(destination, 'utf8')), result, 'Existing evidence does not match this run');
    else fs.writeFileSync(destination, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ status: result.status, checks: checks.length, liveTests: false }));
  } finally { await db.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
