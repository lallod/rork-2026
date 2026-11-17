const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const file = 'supabase/migrations/202611040003_pending_service_basics_edit.sql';
const sql = fs.readFileSync(file, 'utf8');
const A = '55555555-5555-4555-8555-000000000001', B = '55555555-5555-4555-8555-000000000002', ID = '55555555-5555-4555-8555-000000000003';
const timestamp = '2026-10-01T00:00:00.000Z';
const original = { id: ID, ownerId: A, updatedAt: timestamp, businessName: 'Original service', bio: 'Original description', location: 'Oslo, Norway', priceIndication: 'Contact provider' };
const desired = { businessName: 'Updated service', bio: 'Updated description', location: 'Bergen, Norway', priceIndication: 'From 100 NOK' };
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } }
function transport(options = {}) {
  const listeners = new Set();
  const state = { user: A, calls: [], row: { id: ID, owner_id: A, updated_at: timestamp, status: 'pending', deleted_at: null, business_name: original.businessName, display_name: original.businessName, bio: original.bio, location_label: original.location, price_indication: original.priceIndication }, hook: async () => {} };
  state.change = (id, event = 'SIGNED_IN') => { state.user = id; for (const listener of listeners) listener(event, id ? { user: { id } } : null); };
  function clientFor(pinned) {
    return {
      from(table) {
        const call = { table, pinned, filters: [] }; const chain = {
          select() { return chain; }, eq(key, value) { call.filters.push([key, value]); return chain; }, is(key, value) { call.filters.push([key, value]); return chain; },
          async maybeSingle() {
            state.calls.push(call); await state.hook('before-read', call);
            const data = options.missing ? null : { ...state.row, ...(options.foreign ? { owner_id: B } : {}), ...(options.status ? { status: options.status } : {}) };
            await state.hook('after-read', call); if (options.readError) throw Error('read failed'); return { data, error: null };
          },
        }; return chain;
      },
      async rpc(name, args) {
        const call = { name, args, pinned }; state.calls.push(call); await state.hook('before-write', call);
        if (!options.denied && !options.noCommit) Object.assign(state.row, { business_name: args.p_business_name, display_name: args.p_business_name, bio: args.p_bio, location_label: args.p_location, price_indication: args.p_price_indication, updated_at: '2026-11-04T00:00:00.000Z' });
        await state.hook('after-write', call);
        if (options.lostAck) throw Error('lost response');
        return { data: [{ provider_id: ID }], error: options.denied ? { code: options.denied } : null };
      },
    };
  }
  const module = { createAccountSupabaseClient: clientFor, supabase: { auth: {
    getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: null }),
    getSession: async () => ({ data: { session: state.user ? { user: { id: state.user }, access_token: state.user } : null }, error: null }),
    onAuthStateChange(listener) { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
  } } };
  const account = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': module } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': module, '@/lib/supabase/accountScope': account } });
  const api = loadSource(root + 'lib/api/serviceEditing.ts', { imports: { './publicationAccount': publication } });
  return { api, state, listeners, read: (id = ID, user = A) => api.fetchPendingServiceBasics(id, user), save: (source = original, target = desired) => api.savePendingServiceBasics(source, target) };
}
async function main() {
  for (const action of ['read', 'save']) {
    await test('Transport ' + action + ' is pinned to current owner', async () => { const f = transport(); await f[action](); assert(f.state.calls.every(call => call.pinned === A)); assert.equal(f.listeners.size, 0); });
    for (const user of ['', B]) await test(action + ': missing/foreign account sends nothing: ' + (user || 'none'), async () => { const f = transport(); f.state.user = user; await assert.rejects(f[action]()); assert.equal(f.state.calls.length, 0); });
    for (const back of [false, true]) await test(action + ': departure' + (back ? ' and return' : '') + ' never confirms old intent', async () => {
      const f = transport(); f.state.hook = async () => { f.state.change(B); if (back) f.state.change(A); }; await assert.rejects(f[action]()); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0);
    });
    for (const options of [{ foreign: true }, { missing: true }, { status: 'approved' }, { status: 'rejected' }, { status: 'hidden' }]) await test(action + ': unavailable target rejected ' + JSON.stringify(options), async () => { const f = transport(options); await assert.rejects(f[action]()); });
  }
  await test('Save readback confirms exact data and owner, not an arbitrary success response', async () => { const f = transport({ noCommit: true }); await assert.rejects(f.save()); assert.equal(f.state.calls.length, 2); });
  await test('Lost committed reply is reconciled with one read and no repeated mutation', async () => { const f = transport({ lostAck: true }); assert.equal((await f.save()).businessName, desired.businessName); assert.equal(f.state.calls.filter(call => call.name).length, 1); });
  await test('Unknown save and failed read stays unconfirmed', async () => { const f = transport({ lostAck: true, readError: true }); await assert.rejects(f.save()); });
  await test('A newer different edit is reported as conflict', async () => { const f = transport({ denied: '40001' }); f.state.row.updated_at = '2026-11-03T00:00:00.000Z'; await assert.rejects(f.save(), f.api.ServiceEditConflictError); });
  await test('Only six reviewed RPC inputs are sent; media, status and paid period are never included', async () => {
    const f = transport(); await f.save(original, { ...desired, status: 'approved', expires_at: '2099-01-01' });
    assert.deepEqual(Object.keys(f.state.calls[0].args).sort(), ['p_provider_id','p_expected_updated_at','p_business_name','p_bio','p_location','p_price_indication'].sort());
  });
  for (const target of [{ ...desired, businessName: ' ' }, { ...desired, bio: '' }, { ...desired, location: 'a' }, { ...desired, priceIndication: 'x'.repeat(161) }]) await test('Invalid edit sends no request: ' + Object.keys(target).find(key => target[key] !== desired[key]), async () => { const f = transport(); await assert.rejects(f.save(original, target)); assert.equal(f.state.calls.length, 0); });
  await test('Invalid revision sends no request', async () => { const f = transport(); await assert.rejects(f.save({ ...original, updatedAt: 'bad' })); assert.equal(f.state.calls.length, 0); });

  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
      grant usage on schema auth,public to anon,authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table profiles(user_id uuid primary key,status text default 'active',deleted_at timestamptz,profile_completed_at timestamptz default now(),completion_score integer default 100,is_synthetic_user boolean default false,is_internal_test_account boolean default false);
      insert into profiles(user_id) values('${A}'),('${B}');
      create table service_providers(id uuid primary key,owner_id uuid,status text default 'pending',deleted_at timestamptz,updated_at timestamptz,
        business_name text,display_name text,bio text,location_label text,price_indication text,category text default 'food',subcategories text[] default '{Catering}',
        profile_media_asset_id uuid,cover_media_asset_id uuid,approved_at timestamptz,tags text[] default '{neutral}');
      insert into service_providers(id,owner_id,updated_at,business_name,display_name,bio,location_label,price_indication) values('${ID}','${A}','${timestamp}','Original service','Original service','Original description','Oslo, Norway','Contact provider');
      grant select,update on service_providers to authenticated;alter table service_providers enable row level security;
      create policy owner_access on service_providers for all to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());`);
    const source = fs.readFileSync('supabase/migrations/202608150004_internal_test_account_integrity.sql', 'utf8');
    const start = source.indexOf('create or replace function public.is_real_active_profile('); await db.exec(source.slice(start, source.indexOf('$$;', start) + 3));
    const before = (await db.query('select * from service_providers order by id')).rows;
    await db.exec(sql);
    const scoped = work => (async () => { await db.exec('begin'); try { await work(); } finally { await db.exec('rollback'); } })();
    const asUser = async (work, actor = A, role = 'authenticated') => {
      await db.exec('savepoint actor');
      try { await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor || '']); await db.exec('set local role ' + role); const out = await work(); await db.exec('reset role;release savepoint actor'); return out; }
      catch (error) { await db.exec('rollback to savepoint actor;release savepoint actor'); throw error; }
    };
    const invoke = (patch = {}, actor = A, role = 'authenticated') => {
      const p = { id: ID, expected: timestamp, ...desired, ...patch };
      return asUser(() => db.query('select * from public.update_pending_service_provider_basics($1,$2,$3,$4,$5,$6)', [p.id,p.expected,p.businessName,p.bio,p.location,p.priceIndication]), actor, role);
    };
    await test('SQL installation rewrites no existing row', () => scoped(async () => assert.deepEqual((await db.query('select * from service_providers order by id')).rows, before)));
    await test('SQL owner edit updates four basics in place and preserves all other fields', () => scoped(async () => {
      assert.equal((await invoke()).rows[0].provider_id, ID);
      const row = (await db.query('select * from service_providers where id=$1', [ID])).rows[0];
      assert.equal(row.business_name, desired.businessName); assert.equal(row.display_name, desired.businessName); assert.equal(row.bio, desired.bio); assert.equal(row.location_label, desired.location); assert.equal(row.price_indication, desired.priceIndication);
      const ignore = new Set(['business_name','display_name','bio','location_label','price_indication','updated_at']);
      const unchanged = value => Object.fromEntries(Object.entries(value).filter(([key]) => !ignore.has(key)));
      assert.deepEqual(unchanged(row), unchanged(before[0])); assert.equal((await db.query('select count(*)::int as n from service_providers')).rows[0].n, 1);
    }));
    await test('SQL retry of the same payload is idempotent even with the previous revision', () => scoped(async () => { const first = await invoke(); assert.deepEqual((await invoke()).rows, first.rows); }));
    await test('SQL stale different edit is refused without overwriting the saved edit', () => scoped(async () => { await invoke(); await assert.rejects(invoke({ businessName: 'Conflicting name' }), error => error.code === '40001'); assert.equal((await db.query('select business_name from service_providers')).rows[0].business_name, desired.businessName); }));
    await test('SQL missing/wrong owner cannot edit', () => scoped(async () => { for (const actor of [null, B]) await assert.rejects(invoke({}, actor), error => error.code === '42501'); }));
    for (const status of ['approved','hidden','rejected']) await test('SQL refuses ' + status + ' profiles', () => scoped(async () => { await db.query('update service_providers set status=$1', [status]); await assert.rejects(invoke(), error => error.code === '42501'); }));
    for (const condition of ['deleted_at=now()', "status='hidden'", 'completion_score=40', 'profile_completed_at=null', 'is_synthetic_user=true', 'is_internal_test_account=true']) await test('SQL rejects unavailable caller: ' + condition, () => scoped(async () => { await db.exec('update profiles set ' + condition + ` where user_id='${A}'`); await assert.rejects(invoke(), error => error.code === '42501'); }));
    await test('SQL deleted provider stays deleted', () => scoped(async () => { await db.exec('update service_providers set deleted_at=now()'); await assert.rejects(invoke(), error => error.code === '42501'); }));
    for (const patch of [{ id: null }, { expected: null }, { businessName: 'x' }, { bio: '' }, { location: '' }, { priceIndication: 'x'.repeat(161) }]) await test('SQL validates ' + Object.keys(patch)[0], () => scoped(async () => { await assert.rejects(invoke(patch), error => error.code === '22023'); }));
    await test('SQL accepts maximum lengths and normalizes blank optional price', () => scoped(async () => { await invoke({ businessName: 'x'.repeat(160), bio: 'x'.repeat(4000), location: 'x'.repeat(160), priceIndication: '  ' }); assert.equal((await db.query('select price_indication from service_providers')).rows[0].price_indication, null); }));
    for (const role of ['anon','service_role']) await test('SQL RPC has no direct ' + role + ' grant', () => scoped(async () => { await assert.rejects(invoke({}, A, role), error => error.code === '42501'); }));
    await test('SQL function is invoker-only with a fixed search path', () => scoped(async () => { const row = (await db.query("select prosecdef,proconfig from pg_proc where oid='public.update_pending_service_provider_basics(uuid,timestamptz,text,text,text,text)'::regprocedure")).rows[0]; assert.equal(row.prosecdef, false); assert.deepEqual(row.proconfig, ['search_path=""']); }));
  } finally { await db.close(); }
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', migration: file,
    migrationSha256: crypto.createHash('sha256').update(sql).digest('hex'), results };
  const at = process.argv.indexOf('--out');
  if (at >= 0) { const target = path.resolve(process.argv[at + 1]); assert(target.startsWith(path.resolve('docs/verification') + path.sep)); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
