const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/', A = '55555555-5555-4555-8555-000000000001', B = '55555555-5555-4555-8555-000000000002', P = '55555555-5555-4555-8555-000000000003', L = '55555555-5555-4555-8555-000000000004';
const now = Date.parse('2026-11-04T12:00:00Z');
const beforeIndex = process.argv.indexOf('--before');
const before = beforeIndex < 0 ? null : JSON.parse(fs.readFileSync(process.argv[beforeIndex + 1], 'utf8'));
const source = file => before?.files.find(row => row.file === file)?.text ?? fs.readFileSync(file, 'utf8');
const state = loadSource(root + 'lib/services/listingState.ts');
const listing = { id: L, provider_id: P, listing_period: 'month', status: 'active', starts_at: '2026-11-01T12:00:00Z', expires_at: '2026-12-01T12:00:00Z', created_at: '2026-11-01T00:00:00Z' };
const results = [], test = async (name, action) => { try { await action(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
const plain = value => JSON.parse(JSON.stringify(value));

async function mapped(listings) {
  const file = root + 'lib/api/services.ts', ast = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'mapProviderRows');
  assert(fn);
  const client = { from(table) { const chain = { select() { return chain; }, in() { return chain; }, is() { return chain; }, eq() { return chain; }, order() { return chain; }, then(yes, no) { return Promise.resolve({ data: table === 'service_listings' ? listings : [], error: null }).then(yes, no); } }; return chain; } };
  class FixedDate extends Date { static now() { return now; } }
  const api = evaluate(fn.getText(ast) + '\nexport { mapProviderRows };', file, { globals: { ...state, Date: FixedDate, serviceListingStatusAt: row => state.serviceListingStatusAt(row, now), selectServiceListing: rows => state.selectServiceListing(rows, now), supabase: client, loadMediaAssets: async () => new Map(), publicMediaUrl: () => '', categoryAudience: () => 'all', normalizeProviderAudience: () => 'all' } });
  return (await api.mapProviderRows([{ id: P, owner_id: A, business_name: 'Neutral fixture', category: 'wellness', status: 'approved' }], { includePendingOwned: true }))[0];
}

function transport(options = {}) {
  const calls = [], listeners = new Set(); let current = A;
  const fixture = { id: P, owner_id: A, business_name: 'Neutral fixture', status: 'approved', ...options.provider };
  const change = id => { current = id; for (const fn of listeners) fn('SIGNED_IN', id ? { user: { id } } : null); };
  const clientFor = pinned => ({ async rpc(name, args) {
    calls.push({ pinned, name, args }); await options.hook?.(calls.length, change);
    return { data: options.reply, error: options.rpcError };
  }, from(table) {
    const call = { table, pinned, filters: [] };
    const chain = { select(fields) { call.fields = fields; return chain; }, order() { return chain; }, limit(n) { call.limit = n; return chain; }, eq(...args) { call.filters.push(args); return chain; }, is(...args) { call.filters.push(args); return chain; }, maybeSingle() { return chain; }, then(yes, no) { return run().then(yes, no); } };
    async function run() { calls.push(call); await options.hook?.(calls.length, change); return { data: table === 'service_providers' ? (options.missing ? null : fixture) : (Object.hasOwn(options, 'listings') ? options.listings : [listing]), error: options.errorAt === calls.length ? Error('offline') : null }; }
    return chain;
  } });
  const client = { createAccountSupabaseClient: clientFor, supabase: { auth: { getUser: async () => ({ data: { user: current ? { id: current } : null }, error: null }), getSession: async () => ({ data: { session: current ? { user: { id: current }, access_token: current } : null }, error: null }), onAuthStateChange: fn => { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; } } } };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope }, globals: { AbortController, setTimeout, clearTimeout } });
  const api = loadSource(root + 'lib/api/serviceListing.ts', { imports: { './publicationAccount': publication } });
  return { calls, listeners, api, read: (id = P, user = A) => api.fetchOwnedServiceListings(id, user) };
}

async function main() {
  await test('A later unpaid renewal cannot replace the currently active listing', async () => { const row = await mapped([{ ...listing, id: B, status: 'pending_payment', created_at: '2026-11-03T00:00:00Z', starts_at: null, expires_at: null }, listing]); assert.equal(row.listingStatus, 'active'); });
  await test('An active-status row is displayed expired at its actual end', async () => { const row = await mapped([{ ...listing, expires_at: '2026-11-04T12:00:00Z' }]); assert.equal(row.listingStatus, 'expired'); });
  await test('An approved provider without a listing cannot appear active', async () => { const row = await mapped([]); assert.equal(row.listingStatus, 'unavailable'); });
  await test('A future paid period is scheduled, not active now', async () => { const row = await mapped([{ ...listing, starts_at: '2026-11-05T00:00:00Z' }]); assert.equal(row.listingStatus, 'scheduled'); });
  await test('Service checkout must not use the membership capability', () => { const text = source(root + 'app/create-service-profile.tsx'); assert(text.includes('const hasListingPaymentProvider = mode === "paid" && hasConfiguredServiceListingPaymentProvider()')); assert(!text.includes('const hasListingPaymentProvider = hasConfiguredPaymentProvider()')); });
  if (!before) {
    for (const required of [false,true]) await test('Server listing policy reads '+required, async () => {
      const f=transport({reply:{requires_payment:required,revision:1}});
      assert.equal(await f.api.serviceListingPolicyQuery(A).queryFn(),required?'paid':'free');
      assert.equal(f.calls[0].name,'service_listing_policy'); assert.equal(f.calls[0].pinned,A);
    });
    await test('Malformed billing state never defaults to free',async () => {
      const f=transport({reply:{requires_payment:null,revision:1}}); await assert.rejects(f.api.serviceListingPolicyQuery(A).queryFn());
    });
    await test('Renewal sends only the listing id as the signed-in owner',async () => {
      const f=transport({reply:B}); assert.equal(await f.api.claimFreeServiceListing(A,L),B);
      assert.deepEqual(plain(f.calls),[{pinned:A,name:'claim_free_service_listing',args:{p_listing_id:L}}]);
    });
    await test('Account switch discards free activation response',async () => {
      const f=transport({reply:B,hook:(_,change)=>change(B)}); await assert.rejects(f.api.claimFreeServiceListing(A,L)); assert.equal(f.listeners.size,0);
    });
    for (const [name, patch, time, expected] of [
      ['inside', {}, now, 'active'], ['exact start', {}, Date.parse(listing.starts_at), 'active'], ['exact end', {}, Date.parse(listing.expires_at), 'expired'],
      ['before start', {}, Date.parse(listing.starts_at) - 1, 'scheduled'], ['null dates retained', { starts_at: null, expires_at: null }, now, 'active'],
      ['one-sided past', { starts_at: null, expires_at: '2026-11-02T00:00:00Z' }, now, 'expired'], ['bad start', { starts_at: 'bad' }, now, 'unavailable'],
      ['bad end', { expires_at: 'bad' }, now, 'unavailable'], ['reversed interval', { expires_at: '2026-10-01T00:00:00Z' }, now, 'unavailable'],
      ['zero interval', { expires_at: listing.starts_at }, now, 'unavailable'], ['invalid clock', {}, NaN, 'unavailable'],
    ]) await test('Listing clock: ' + name, () => assert.equal(state.serviceListingStatusAt({ ...listing, ...patch }, time), expected));
    for (const status of ['pending_payment','pending_review','draft','cancelled','rejected','expired']) await test('Clock cannot activate ' + status, () => assert.equal(state.serviceListingStatusAt({ ...listing, status }, now), status));
    await test('Selection is deterministic, non-mutating, and favors active over scheduled', () => { const rows = [{ ...listing, id: B, starts_at: '2026-11-05T00:00:00Z', created_at: '2026-11-03T00:00:00Z' }, listing]; const old = JSON.stringify(rows); assert.equal(state.selectServiceListing(rows, now).id, L); assert.equal(state.selectServiceListing([...rows].reverse(), now).id, L); assert.equal(JSON.stringify(rows), old); });
    await test('Without a valid active window, most recent pending intent is visible', () => assert.equal(state.selectServiceListing([{ ...listing, status: 'expired' }, { ...listing, id: B, status: 'pending_payment', created_at: '2026-11-03T00:00:00Z' }], now).id, B));
    await test('Enabled membership billing cannot enable listing billing', () => { const config = loadSource(root + 'lib/payments/config.ts', { imports: { '@/lib/payments/nativePurchases': { hasNativePurchaseConfiguration: () => true, hasNativeRestoreConfiguration: () => true } }, globals: { process: { env: { EXPO_PUBLIC_PAYMENTS_ENABLED: 'true', EXPO_PUBLIC_PAYMENT_PROVIDER: 'revenuecat' } } } }); assert.equal(config.hasConfiguredPaymentProvider(), true); assert.equal(config.hasConfiguredServiceListingPaymentProvider(), false); });
    await test('Owner read pins both queries and exposes no payment identifiers or metadata', async () => { const f = transport(), data = await f.read(); assert.equal(data.ownerId, A); assert.equal(data.listings[0].id, L); assert(f.calls.every(call => call.pinned === A)); assert.deepEqual(f.calls[0].filters, [['id', P], ['owner_id', A], ['deleted_at', null]]); assert.deepEqual(f.calls[1].filters, [['provider_id', P]]); assert(!f.calls[1].fields.includes('payment')); assert(!f.calls[1].fields.includes('metadata')); assert.equal(f.listeners.size, 0); });
    for (const [name, options] of Object.entries({ foreign: { provider: { owner_id: B } }, missing: { missing: true }, wrongId: { provider: { id: B } }, deleted: { provider: { status: 'deleted' } }, emptyName: { provider: { business_name: '' } } })) await test('Provider boundary: ' + name, async () => { const f = transport(options); await assert.rejects(f.read()); assert.equal(f.calls.length, 1); });
    for (const [id, user] of [['bad', A], [P, 'bad'], [P, B], [P, '']]) await test('Invalid target or account: ' + id + '/' + user, async () => { const f = transport(); await assert.rejects(f.read(id, user)); assert.equal(f.calls.length, 0); });
    for (const stage of [1, 2]) for (const back of [false, true]) await test('Account change in read ' + stage + (back ? ' and return' : ''), async () => { const f = transport({ hook: (n, change) => { if (n === stage) { change(B); if (back) change(A); } } }); await assert.rejects(f.read()); assert.equal(f.calls.length, stage); assert.equal(f.listeners.size, 0); });
    for (const errorAt of [1, 2]) await test('Read failure is not empty success: ' + errorAt, async () => { const f = transport({ errorAt }); await assert.rejects(f.read()); assert.equal(f.calls.length, errorAt); });
    for (const [name, listings] of Object.entries({ null: null, duplicate: [listing, listing], foreign: [{ ...listing, provider_id: B }], badId: [{ ...listing, id: 'invalid' }], badPeriod: [{ ...listing, listing_period: 'century' }], badStatus: [{ ...listing, status: 'paid' }], badDate: [{ ...listing, expires_at: 'bad' }], missingDate: [{ ...listing, expires_at: undefined }], tooMany: Array.from({ length: 101 }, () => listing) })) await test('Listing response fails closed: ' + name, async () => { const f = transport({ listings }); await assert.rejects(f.read()); });
    await test('Empty history is legitimate and readonly', async () => { const f = transport({ listings: [] }); assert.deepEqual(plain((await f.read()).listings), []); assert.equal(f.calls.length, 2); });
    await test('Legacy missing dates remain null; no dates or renewals fabricated', async () => { const f = transport({ listings: [{ ...listing, starts_at: null, expires_at: null }] }); const row = (await f.read()).listings[0]; assert.equal(row.starts_at, null); assert.equal(row.expires_at, null); });
  }
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', beforeChange: Boolean(before), passed: results.filter(r => r.status === 'PASS').length, total: results.length, results, scope: 'Isolated actual-source checks; no purchase, provider connection, native or database-write acceptance' };
  const out = process.argv.indexOf('--out'); if (out >= 0) { const target = path.resolve(process.argv[out + 1]); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
