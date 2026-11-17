const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '..');
const candidateFile = 'supabase/migrations/202611040002_service_listing_member_authority.sql';
const baseline = process.argv.includes('--baseline');
const outputIndex = process.argv.indexOf('--out');
const output = outputIndex >= 0 ? path.resolve(process.argv[outputIndex + 1] || '') : null;
if (output) assert(output.startsWith(path.join(root, 'docs/verification') + path.sep));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = { owner: uid(1), other: uid(2), provider: uid(3), pending: uid(4), active: uid(5), payment: uid(6), next: uid(7) };
const sources = [];
function definition(file, name) {
  const text = read(file), start = text.indexOf('create or replace function public.' + name + '(');
  assert(start >= 0, name);
  const sql = text.slice(start, text.indexOf('$$;', start) + 3);
  sources.push({ file, name, sha256: sha(sql) }); return sql;
}
async function main() {
  const db = new PGlite(), results = [];
  const test = async (name, run) => {
    await db.exec('begin');
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
    finally { await db.exec('rollback'); }
  };
  const asUser = async (run, actor = ids.owner, role = 'authenticated') => {
    assert(['authenticated', 'anon', 'service_role'].includes(role));
    await db.exec('savepoint actor');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)", [actor || '', role]);
      await db.exec('set local role ' + role);
      assert.equal((await db.query('select current_user as actor')).rows[0].actor, role);
      const result = await run(); await db.exec('reset role; release savepoint actor'); return result;
    } catch (error) { await db.exec('rollback to savepoint actor; release savepoint actor'); throw error; }
  };
  const update = (id, expression, actor = ids.owner, role = 'authenticated') => asUser(() => db.query('update public.service_listings set ' + expression + ' where id=$1 returning *', [id]), actor, role);
  const insert = (expression = {}, actor = ids.owner, role = 'authenticated') => {
    const row = { id: ids.next, provider_id: ids.provider, status: 'pending_payment', listing_period: 'month', ...expression };
    const names = Object.keys(row); assert(names.every(name => /^[a-z_]+$/.test(name)));
    return asUser(() => db.query('insert into public.service_listings(' + names.join(',') + ') values(' + names.map((_, i) => '$' + (i + 1)).join(',') + ') returning *', Object.values(row)), actor, role);
  };
  const deny = work => assert.rejects(work, error => error.code === '42501');
  const rows = async () => (await db.query('select to_jsonb(t) as row from public.service_listings t order by id')).rows;
  const acl = async () => (await db.query("select relacl::text,relrowsecurity from pg_class where oid='public.service_listings'::regclass")).rows;
  const policies = async () => (await db.query("select * from pg_policies where tablename='service_listings' order by policyname")).rows;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth,public to anon,authenticated,service_role;
      create type public.user_role as enum('member','admin','super_admin');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
      create table public.profiles(user_id uuid primary key,role public.user_role default 'member',status text default 'active',deleted_at timestamptz,is_synthetic_user boolean default false);
      create table public.service_providers(id uuid primary key,owner_id uuid,status text default 'approved',deleted_at timestamptz);
      create table public.payment_transactions(id uuid primary key,user_id uuid,purpose text,status text);
      create table public.service_listings(id uuid primary key,provider_id uuid references service_providers(id),status text default 'draft',
        listing_period text default 'month',payment_transaction_id uuid references payment_transactions(id),starts_at timestamptz,expires_at timestamptz,
        activated_at timestamptz,cancelled_at timestamptz,metadata jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now());
      grant select on service_providers,payment_transactions to authenticated;
      grant select,insert,update,delete on service_listings to authenticated;
      grant all on service_providers,payment_transactions,service_listings to service_role;
      alter table service_listings enable row level security;
      insert into profiles(user_id) values('${ids.owner}'),('${ids.other}');
      insert into service_providers(id,owner_id) values('${ids.provider}','${ids.owner}');
      insert into payment_transactions values('${ids.payment}','${ids.owner}','service_listing','succeeded');
      insert into service_listings(id,provider_id,status) values('${ids.pending}','${ids.provider}','pending_payment');
      insert into service_listings(id,provider_id,status,payment_transaction_id,starts_at,expires_at,activated_at)
        values('${ids.active}','${ids.provider}','active','${ids.payment}',now()-interval '1 day',now()+interval '1 day',now()-interval '1 day');
    `);
    await db.exec(definition('supabase/migrations/202607100034_active_real_admin_gate.sql', 'is_admin'));
    await db.exec(definition('supabase/migrations/202606270002_master_data_gaps.sql', 'prevent_unpaid_service_listing_activation'));
    const policySource = read('supabase/migrations/202606270002_master_data_gaps.sql');
    const policyStart = policySource.indexOf('create policy "service_listings_manage_owner_or_admin"');
    assert(policyStart >= 0); await db.exec(policySource.slice(policyStart, policySource.indexOf(';', policyStart) + 1));
    await db.exec(`create trigger service_listings_payment_guard before insert or update on public.service_listings for each row execute function public.prevent_unpaid_service_listing_activation();`);
    const before = { rows: await rows(), acl: await acl(), policies: await policies() };
    if (!baseline) await db.exec(read(candidateFile));
    await test('Candidate changes no existing rows, RLS policies or table grants', async () => assert.deepEqual({ rows: await rows(), acl: await acl(), policies: await policies() }, before));
    for (const status of ['draft', 'pending_payment']) await test(`Member can still create an unpaid ${status} listing`, async () => {
      const result = await insert({ status }); assert.equal(result.rows[0].status, status); assert.equal(result.rows[0].payment_transaction_id, null);
    });
    for (const status of ['active', 'pending_review', 'rejected', 'expired', 'cancelled']) await test(`Member cannot insert server-owned status ${status}, even with an old successful payment`, () => deny(insert({ status, payment_transaction_id: ids.payment })));
    for (const [field, value] of [
      ['payment_transaction_id', ids.payment], ['starts_at', '2030-01-01T00:00:00Z'], ['expires_at', '2030-02-01T00:00:00Z'],
      ['activated_at', '2030-01-01T00:00:00Z'], ['cancelled_at', '2030-01-01T00:00:00Z'],
    ]) await test(`Member cannot prepopulate authoritative ${field} on a new unpaid listing`, () => deny(insert({ [field]: value })));
    for (const [name, expression] of [
      ['extend expiry', "expires_at=expires_at+interval '1 year'"], ['remove expiry', 'expires_at=null'],
      ['change start', "starts_at=starts_at-interval '1 year'"], ['remove start', 'starts_at=null'],
      ['change activated time', 'activated_at=now()'], ['remove activated time', 'activated_at=null'],
      ['change period after payment', "listing_period='year'"], ['fake cancellation audit', 'cancelled_at=now()'],
      ['reset a paid listing to unpaid', "status='pending_payment'"], ['mark approved', "status='pending_review'"],
    ]) await test('Member cannot ' + name, () => deny(update(ids.active, expression)));
    for (const status of ['cancelled', 'expired', 'rejected']) await test(`Member cannot revive ${status} with the original payment`, async () => {
      await db.query('update public.service_listings set status=$1 where id=$2', [status, ids.active]);
      await deny(update(ids.active, "status='active'"));
    });
    await test('Member cannot reuse the successful payment to activate a second listing', () => deny(insert({ status: 'active', payment_transaction_id: ids.payment, starts_at: '2030-01-01T00:00:00Z' })));
    await test('Unpaid pending period can be corrected without activation', async () => {
      const result = await update(ids.pending, "listing_period='year'"); assert.equal(result.rows[0].listing_period, 'year'); assert.equal(result.rows[0].status, 'pending_payment');
    });
    await test('A payment-bound pending listing cannot change period', async () => {
      await db.query('update service_listings set payment_transaction_id=$1 where id=$2', [ids.payment, ids.pending]);
      await deny(update(ids.pending, "listing_period='year'"));
    });
    await test('No-op updates preserve the original paid period', async () => {
      const original = (await rows()).find(row => row.row.id === ids.active).row;
      const result = await update(ids.active, 'expires_at=expires_at,starts_at=starts_at,listing_period=listing_period,status=status');
      assert.equal(result.rows[0].expires_at.toISOString(), new Date(original.expires_at).toISOString()); assert.equal(result.rows[0].status, 'active');
    });
    await test('Owner can cancel; cancellation time is server-authored and repeats are stable', async () => {
      const result = await update(ids.active, "status='cancelled',cancelled_at='2000-01-01T00:00:00Z'");
      assert.equal(result.rows[0].cancelled_at.toISOString(), (await db.query('select now() as now')).rows[0].now.toISOString());
      const replay = await update(ids.active, "status='cancelled'"); assert.equal(replay.rows[0].cancelled_at.toISOString(), result.rows[0].cancelled_at.toISOString());
    });
    await test('Cancellation cannot also extend the paid dates', () => deny(update(ids.active, "status='cancelled',expires_at=expires_at+interval '1 year'")));
    await test('Unpaid cancellation cannot smuggle in a different period', () => deny(update(ids.pending, "status='cancelled',listing_period='year'")));
    await test('Already cancelled audit time remains immutable to a member', async () => {
      await db.query("update service_listings set status='cancelled',cancelled_at=now() where id=$1", [ids.active]);
      await deny(update(ids.active, 'cancelled_at=null'));
    });
    await test('Another member cannot update or cancel the listing', async () => assert.equal((await update(ids.active, "status='cancelled'", ids.other)).rowCount, 0));
    await test('Another member cannot insert a listing for this provider', () => deny(insert({}, ids.other)));
    await test('Anonymous callers retain no write access', () => deny(insert({}, null, 'anon')));
    await test('A forged JWT role string cannot bypass the actual database role', () => deny(asUser(async () => {
      await db.query("select set_config('request.jwt.claim.role','service_role',true)");
      return db.query("update service_listings set expires_at=expires_at+interval '1 year' where id=$1", [ids.active]);
    })));
    await test('Payment binding cannot be cleared after activation', () => deny(update(ids.active, "status='cancelled',payment_transaction_id=null")));
    await test('Unpaid member drafts cannot attach an existing payment', () => deny(update(ids.pending, `payment_transaction_id='${ids.payment}'`)));
    await test('Member metadata edits do not change the paid period', async () => {
      const result = await update(ids.active, "metadata='{\"note\":\"QA\"}'::jsonb");
      assert.deepEqual(result.rows[0].metadata, { note: 'QA' }); assert.equal(result.rows[0].status, 'active');
    });
    await test('Database maintenance retains its existing ability to correct a period', async () => {
      await db.query("update service_listings set expires_at=expires_at+interval '1 year' where id=$1", [ids.active]);
    });
    await test('Trusted service-role processing retains activation and renewal', async () => {
      const result = await insert({ status: 'active', payment_transaction_id: ids.payment }, null, 'service_role'); assert.equal(result.rowCount, 1);
      assert.equal((await update(ids.active, "expires_at=expires_at+interval '1 year'", null, 'service_role')).rowCount, 1);
    });
    await test('Trusted processing still cannot activate without a successful payment', async () => {
      await assert.rejects(insert({ status: 'active' }, null, 'service_role'));
      await db.query("update payment_transactions set status='failed' where id=$1", [ids.payment]);
      await assert.rejects(insert({ status: 'active', payment_transaction_id: ids.payment }, null, 'service_role'));
    });
    await test('Existing administrator authorization remains usable (local role fixture only)', async () => {
      await db.query("update profiles set role='super_admin' where user_id=$1", [ids.owner]);
      assert.equal((await update(ids.active, "expires_at=expires_at+interval '1 year'")).rowCount, 1);
    });
    await test('Trusted security-definer cleanup can still cancel billing dependents', async () => {
      await db.exec(`create function public.fixture_cleanup() returns void language sql security definer set search_path='' as $$
        update public.service_listings set status='cancelled',cancelled_at=now() where provider_id='${ids.provider}' $$;
        revoke all on function public.fixture_cleanup() from public,anon; grant execute on function public.fixture_cleanup() to authenticated;`);
      await asUser(() => db.query('select public.fixture_cleanup()'));
      assert((await rows()).every(row => row.row.status === 'cancelled'));
    });
    if (!baseline) {
      await test('New guard is invoker-only, has a fixed search path and is not directly client-executable', async () => {
        const row = (await db.query(`select prosecdef,proconfig,has_function_privilege('anon',oid,'execute') as anon,
          has_function_privilege('authenticated',oid,'execute') as member from pg_proc where oid='public.guard_service_listing_member_authority()'::regprocedure`)).rows[0];
        assert.equal(row.prosecdef, false); assert.deepEqual(row.proconfig, ['search_path=""']); assert.equal(row.anon, false); assert.equal(row.member, false);
      });
      await test('Applying twice changes no rows or existing rights', async () => {
        const original = { rows: await rows(), acl: await acl(), policies: await policies() }; await db.exec(read(candidateFile));
        assert.deepEqual({ rows: await rows(), acl: await acl(), policies: await policies() }, original);
      });
      await test('Rollback removes only the guard and restores the pre-existing period update behavior', async () => {
        const original = await rows(); await db.exec('drop trigger service_listings_member_authority_guard on public.service_listings; drop function public.guard_service_listing_member_authority();');
        assert.deepEqual(await rows(), original); assert.equal((await update(ids.active, "expires_at=expires_at+interval '1 year'")).rowCount, 1);
      });
    }
    const report = { at: new Date().toISOString(), taskId: 'B01', baseline, status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL',
      scope: 'Isolated PostgreSQL/PGlite with actual listing payment trigger, owner RLS and admin predicate. No hosted account or payment changes. Local role fixtures do not create application administrators.',
      candidateFile: baseline ? null : candidateFile, candidateSha256: baseline ? null : sha(read(candidateFile)), sources, results };
    if (output) { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
    console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
  } finally { await db.close(); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
