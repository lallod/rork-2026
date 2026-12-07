const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '..');
const originalFile = 'supabase/migrations/202607300001_service_visibility_and_synthetic_readiness_fix.sql';
const candidateFile = 'supabase/migrations/202611040001_service_listing_visibility_window.sql';
const baseline = process.argv.includes('--baseline');
const outIndex = process.argv.indexOf('--out');
const output = outIndex >= 0 ? path.resolve(process.argv[outIndex + 1] || '') : null;
if (output) assert(output.startsWith(path.join(root, 'docs/verification') + path.sep));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const uid = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const ids = { owner: uid(1), reader: uid(2), provider: uid(3), service: uid(4), offering: uid(5), review: uid(6), gallery: uid(7), listing: uid(8), secondListing: uid(9), missing: uid(10) };
const tables = ['service_providers', 'services', 'service_offerings', 'service_reviews', 'service_gallery', 'service_listings'];
const original = fs.readFileSync(path.join(root, originalFile), 'utf8');
const originalBoundary = original.slice(0, original.indexOf('create or replace function public.synthetic_user_readiness_report()'));
assert(originalBoundary.includes('create policy "service_listings_select_visible_or_owner_or_admin"'));
const results = [];

async function main() {
  const db = new PGlite();
  const test = async (name, run) => {
    await db.exec('begin');
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
    finally { await db.exec('reset role; rollback'); }
  };
  const asRole = async (role, run) => {
    assert(['anon', 'authenticated'].includes(role));
    await db.exec('set local role ' + role);
    try { return await run(); } finally { await db.exec('reset role'); }
  };
  const asUser = async (id, run, role = 'authenticated') => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [id || '']);
    return asRole(role, run);
  };
  const visible = async (id = ids.reader, role = 'authenticated') => asUser(id, async () => {
    const counts = {};
    for (const table of tables) counts[table] = (await db.query(`select count(*)::int as count from public.${table}`)).rows[0].count;
    return counts;
  }, role);
  const expected = count => Object.fromEntries(tables.map(table => [table, count]));
  const setWindow = async sql => db.exec('update public.service_listings set ' + sql);
  const snapshots = async () => ({
    rows: await Promise.all(tables.map(async table => ({ table, rows: (await db.query(`select to_jsonb(t) as row from public.${table} t order by id`)).rows }))),
    functions: (await db.query(`select p.oid::regprocedure::text as name,p.proacl::text as acl,p.prosecdef,p.provolatile,p.proconfig
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by 1`)).rows,
    writePolicies: (await db.query("select * from pg_policies where schemaname='public' and cmd<>'SELECT' order by tablename,policyname")).rows,
    privileges: (await db.query(`select role,table_name,has_table_privilege(role,table_name,'SELECT') as read,
      has_table_privilege(role,table_name,'INSERT') as insert,has_table_privilege(role,table_name,'UPDATE') as update,
      has_table_privilege(role,table_name,'DELETE') as delete from unnest(array['anon','authenticated','service_role']) role
      cross join unnest($1::text[]) table_name order by 1,2`, [tables])).rows,
  });
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      grant usage on schema public,auth to anon,authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      create table public.profiles(user_id uuid primary key,status text default 'active',deleted_at timestamptz,is_synthetic_user boolean default false);
      create function public.is_real_active_profile(target uuid) returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from public.profiles p where p.user_id=target and p.status='active' and p.deleted_at is null and not p.is_synthetic_user) $$;
      create table public.service_providers(id uuid primary key,owner_id uuid,status text default 'approved',deleted_at timestamptz);
      create table public.services(id uuid primary key,provider_id uuid,status text default 'approved',deleted_at timestamptz);
      create table public.service_offerings(id uuid primary key,provider_id uuid,status text default 'approved',deleted_at timestamptz);
      create table public.service_reviews(id uuid primary key,service_id uuid,reviewer_id uuid,status text default 'approved',deleted_at timestamptz);
      create table public.service_gallery(id uuid primary key,service_id uuid);
      create table public.service_listings(id uuid primary key,provider_id uuid,status text default 'active',starts_at timestamptz,expires_at timestamptz);
      insert into public.profiles(user_id) values('${ids.owner}'),('${ids.reader}');
      insert into public.service_providers(id,owner_id) values('${ids.provider}','${ids.owner}');
      insert into public.services(id,provider_id) values('${ids.service}','${ids.provider}');
      insert into public.service_offerings(id,provider_id) values('${ids.offering}','${ids.provider}');
      insert into public.service_reviews(id,service_id,reviewer_id) values('${ids.review}','${ids.service}','${ids.owner}');
      insert into public.service_gallery(id,service_id) values('${ids.gallery}','${ids.service}');
      insert into public.service_listings(id,provider_id) values('${ids.listing}','${ids.provider}');
    `);
    for (const table of tables) await db.exec(`alter table public.${table} enable row level security; grant select on public.${table} to anon,authenticated;`);
    await db.exec(originalBoundary);
    const before = await snapshots();
    if (!baseline) await db.exec(fs.readFileSync(path.join(root, candidateFile), 'utf8'));
    await test('Migration preserves all rows, function grants and write privileges', async () => assert.deepEqual(await snapshots(), before));
    for (const role of ['authenticated', 'anon']) {
      const actor = role === 'anon' ? null : ids.reader;
      for (const [name, sql, publicCount] of [
        ['current bounded period', "starts_at=now()-interval '1 day',expires_at=now()+interval '1 day'", 1],
        ['exact start is included', "starts_at=now(),expires_at=now()+interval '1 day'", 1],
        ['exact expiry is excluded', "starts_at=now()-interval '1 day',expires_at=now()", 0],
        ['elapsed active period is excluded without a cleanup job', "starts_at=now()-interval '2 days',expires_at=now()-interval '1 second'", 0],
        ['future active period is excluded', "starts_at=now()+interval '1 second',expires_at=now()+interval '1 day'", 0],
        ['inverted period fails closed', "starts_at=now()+interval '2 days',expires_at=now()-interval '1 day'", 0],
        ['legacy absent bounds remain unchanged', 'starts_at=null,expires_at=null', 1],
        ['absent start keeps a valid expiry', "starts_at=null,expires_at=now()+interval '1 day'", 1],
        ['absent start cannot bypass expiry', "starts_at=null,expires_at=now()-interval '1 second'", 0],
        ['absent expiry keeps a started listing', "starts_at=now()-interval '1 day',expires_at=null", 1],
        ['absent expiry cannot bypass a future start', "starts_at=now()+interval '1 day',expires_at=null", 0],
      ]) await test(`${role}: ${name} across provider, service, offering, review, gallery and listing`, async () => {
        await setWindow(sql); assert.deepEqual(await visible(actor, role), expected(publicCount));
        const helper = await asUser(actor, () => db.query('select public.is_public_service_provider($1) as provider,public.is_public_service($2) as service', [ids.provider, ids.service]), role);
        assert.deepEqual(helper.rows[0], { provider: Boolean(publicCount), service: Boolean(publicCount) });
      });
      await test(`${role}: one valid listing cannot disclose another elapsed or future listing`, async () => {
        await setWindow("starts_at=now()-interval '2 days',expires_at=now()-interval '1 day'");
        await db.query("insert into public.service_listings(id,provider_id,starts_at,expires_at) values($1,$2,now(),now()+interval '1 day')", [ids.secondListing, ids.provider]);
        assert.deepEqual(await visible(actor, role), expected(1));
        const rows = await asUser(actor, () => db.query('select id from public.service_listings'), role);
        assert.deepEqual(rows.rows, [{ id: ids.secondListing }]);
        await db.query("update public.service_listings set starts_at=now()+interval '2 days',expires_at=now()+interval '3 days' where id=$1", [ids.listing]);
        assert.deepEqual(await visible(actor, role), expected(1));
      });
    }
    for (const [name, sql] of [
      ['elapsed', "starts_at=now()-interval '2 days',expires_at=now()-interval '1 day'"],
      ['future', "starts_at=now()+interval '1 day',expires_at=now()+interval '2 days'"],
      ['pending payment', "status='pending_payment'"],
    ]) await test(`Owner can still read their ${name} service tree for management`, async () => {
      await setWindow(sql); assert.deepEqual(await visible(ids.owner), expected(1));
    });
    for (const status of ['draft', 'pending_payment', 'pending_review', 'rejected', 'expired', 'cancelled']) await test(`${status} cannot become public through a valid date range`, async () => {
      await db.query('update public.service_listings set status=$1,starts_at=now(),expires_at=now()+interval \'1 day\'', [status]);
      assert.deepEqual(await visible(), expected(0));
    });
    for (const [name, sql] of [
      ['pending provider', "update public.service_providers set status='pending'"],
      ['hidden provider', "update public.service_providers set status='hidden'"],
      ['deleted provider', 'update public.service_providers set deleted_at=now()'],
      ['hidden owner', "update public.profiles set status='hidden' where user_id='" + ids.owner + "'"],
      ['deleted owner', "update public.profiles set deleted_at=now() where user_id='" + ids.owner + "'"],
      ['synthetic owner', "update public.profiles set is_synthetic_user=true where user_id='" + ids.owner + "'"],
    ]) await test(`${name} remains nonpublic even during a valid listing period`, async () => {
      await db.exec(sql); assert.deepEqual(await visible(), expected(0));
    });
    await test('An unrelated provider cannot lend its current listing to this provider', async () => {
      await setWindow('provider_id=\'' + ids.missing + '\''); assert.deepEqual(await visible(), expected(0));
    });
    await test('A missing provider or service has no public visibility', async () => {
      assert.deepEqual((await db.query('select public.is_public_service_provider($1) as provider,public.is_public_service($1) as service', [ids.missing])).rows[0], { provider: false, service: false });
    });
    if (!baseline) {
      await test('Applying the migration twice is stable and keeps the same read boundary', async () => {
        const state = await snapshots(); await db.exec(fs.readFileSync(path.join(root, candidateFile), 'utf8')); assert.deepEqual(await snapshots(), state);
        await setWindow("expires_at=now()-interval '1 second'"); assert.deepEqual(await visible(), expected(0));
      });
      await test('Rollback restores only the former read contract, with no row or permission changes', async () => {
        const state = await snapshots(); await db.exec(originalBoundary); assert.deepEqual(await snapshots(), state);
        await setWindow("expires_at=now()-interval '1 second'"); assert.deepEqual(await visible(), expected(1));
      });
    }
    const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', baseline,
      scope: 'Actual service visibility function and RLS SQL in isolated PGlite/PostgreSQL. Synthetic data and minimal profile helper only. No hosted writes, billing transaction, native UI or publication.',
      originalFile, originalSha256: sha(original), candidateFile: baseline ? null : candidateFile,
      candidateSha256: baseline ? null : sha(fs.readFileSync(path.join(root, candidateFile))), results };
    if (output) { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'PASS') process.exitCode = 1;
  } finally { await db.close(); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
