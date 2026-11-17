const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateWorkerRequest, assertClaim, claimFixtureDeletion, runBoundedWorkerProbe } = require('./lib/account-deletion-worker-probe.cjs');
const origin = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const fixture = { id: 'fixture-user', mediaId: 'fixture-media', requestId: 'fixture-request', paths: ['fixture-user/run/original.png', 'fixture-user/run/card.png'] };
const ownClaim = { request_id: fixture.requestId, target_user_id: fixture.id };

test('only own media asset and variant reads are allowed', () => {
  assert.equal(validateWorkerRequest(`${origin}/rest/v1/media_assets?select=id,bucket,storage_path&owner_id=eq.fixture-user`, 'GET', null, fixture), 'assets-read');
  assert.equal(validateWorkerRequest(`${origin}/rest/v1/media_variants?select=bucket,storage_path&media_asset_id=in.(fixture-media)`, 'GET', null, fixture), 'variants-read');
  assert.throws(() => validateWorkerRequest(`${origin}/rest/v1/media_assets?select=id,bucket,storage_path&owner_id=eq.other`, 'GET', null, fixture));
  assert.throws(() => validateWorkerRequest(`${origin}/rest/v1/media_variants?select=bucket,storage_path&media_asset_id=in.(other)`, 'GET', null, fixture));
});

test('exact own storage paths allowed, foreign/empty/prefix/duplicate paths rejected', () => {
  const url = `${origin}/storage/v1/object/profile-photos`;
  assert.equal(validateWorkerRequest(url, 'DELETE', { prefixes: fixture.paths }, fixture), 'storage-delete');
  for (const prefixes of [[], ['fixture-user/'], ['other/file.png'], [...fixture.paths, fixture.paths[0]], ['fixture-user/run/original.png/extra']]) {
    assert.throws(() => validateWorkerRequest(url, 'DELETE', { prefixes }, fixture));
  }
});

test('only the exact disposable Auth identity can be hard-deleted', () => {
  assert.equal(validateWorkerRequest(`${origin}/auth/v1/admin/users/fixture-user`, 'DELETE', { should_soft_delete: false }, fixture), 'auth-delete');
  for (const id of ['other', 'fixture-user/extra', '%66ixture-user']) {
    assert.throws(() => validateWorkerRequest(`${origin}/auth/v1/admin/users/${id}`, 'DELETE', { should_soft_delete: false }, fixture));
  }
  assert.throws(() => validateWorkerRequest(`${origin}/auth/v1/admin/users/fixture-user`, 'DELETE', { should_soft_delete: true }, fixture));
});

test('completion and failure mutations require exact request ownership', () => {
  for (const name of ['complete', 'fail']) {
    const url = `${origin}/rest/v1/rpc/service_${name}_account_deletion`;
    assert.equal(validateWorkerRequest(url, 'POST', { target_request_id: fixture.requestId }, fixture), name);
    assert.throws(() => validateWorkerRequest(url, 'POST', { target_request_id: 'other' }, fixture));
  }
});

test('production, foreign authority, extra filters, unknown routes/methods are blocked', () => {
  const ownPath = '/auth/v1/admin/users/fixture-user';
  for (const url of [
    `https://eauapgyhgzzasibwfxpp.supabase.co${ownPath}`,
    `https://jajzwkfwuoxkvisvznet.supabase.co.example.com${ownPath}`,
    `https://user@jajzwkfwuoxkvisvznet.supabase.co${ownPath}`,
    `${origin}${ownPath}?unexpected=true`, `${origin}${ownPath}#extra`,
    `${origin}/rest/v1/rpc/service_claim_account_deletions`,
  ]) assert.throws(() => validateWorkerRequest(url, 'DELETE', { should_soft_delete: false }, fixture));
  assert.throws(() => validateWorkerRequest(`${origin}${ownPath}`, 'POST', {}, fixture));
  assert.throws(() => validateWorkerRequest(`${origin}/rest/v1/media_assets?select=id,bucket,storage_path&owner_id=eq.fixture-user&or=(owner_id.eq.other)`, 'GET', null, fixture));
});

test('claim identity and cardinality checked before commit', () => {
  assert.doesNotThrow(() => assertClaim([ownClaim], fixture, true));
  assert.doesNotThrow(() => assertClaim([], fixture, false));
  for (const rows of [[], [ownClaim, ownClaim], [{ ...ownClaim, target_user_id: 'other' }], [{ ...ownClaim, request_id: 'other' }]]) {
    assert.throws(() => assertClaim(rows, fixture, true));
  }
  assert.throws(() => assertClaim([ownClaim], fixture, false));
});

function database(rows, updateCount = 1) {
  const calls = [];
  return { calls, async query(sql, args) {
    calls.push({ sql, args });
    if (sql.startsWith('select * from public.service_claim')) return { rows };
    return { rowCount: updateCount, rows: [] };
  } };
}

test('foreign or unexpected claims roll back without commit', async () => {
  for (const [scenario, rows] of [['due', [{ ...ownClaim, target_user_id: 'other' }]], ['future', [ownClaim]], ['held', [ownClaim]], ['replay', [ownClaim]]]) {
    const db = database(rows);
    await assert.rejects(claimFixtureDeletion(db, fixture, scenario));
    assert.equal(db.calls.at(-1).sql, 'rollback');
    assert.equal(db.calls.some(call => call.sql === 'commit'), false);
  }
});

test('only own held fixture is made due, then real function executes as service_role', async () => {
  const db = database([ownClaim]);
  assert.deepEqual((await claimFixtureDeletion(db, fixture, 'due')).data, [ownClaim]);
  assert.deepEqual(db.calls[1].args, [fixture.requestId, fixture.id]);
  assert.match(db.calls[1].sql, /legal_hold_reason='A05 disposable fixture hold'/);
  assert.equal(db.calls[2].sql, 'set local role service_role');
  assert.equal(db.calls[3].sql, 'select * from public.service_claim_account_deletion_scoped($1)');
  assert.deepEqual(db.calls[3].args, [fixture.requestId]);
  assert.equal(db.calls.at(-1).sql, 'commit');
});

test('missing fixture refuses claim and rolls back; unknown scenario never opens a transaction', async () => {
  const db = database([ownClaim], 0);
  await assert.rejects(claimFixtureDeletion(db, fixture, 'due'));
  assert.equal(db.calls.some(call => call.sql.startsWith('select *')), false);
  assert.equal(db.calls.at(-1).sql, 'rollback');
  const untouched = database([]);
  await assert.rejects(claimFixtureDeletion(untouched, fixture, 'unknown'));
  assert.equal(untouched.calls.length, 0);
});

test('missing scoped RPC rolls back without falling back to the shared queue', async () => {
  const calls = [];
  const db = { async query(sql, args) {
    calls.push({sql, args});
    if (sql.startsWith('select *')) throw Object.assign(new Error('Scoped function missing'), {code:'42883'});
    return {rowCount:1, rows:[]};
  } };
  await assert.rejects(claimFixtureDeletion(db, fixture, 'due'), {code:'42883'});
  assert.equal(calls.at(-1).sql, 'rollback');
  assert.equal(calls.some(c => c.sql === 'commit'), false);
  assert.deepEqual(calls.filter(c => c.sql.startsWith('select *')), [
    {sql:'select * from public.service_claim_account_deletion_scoped($1)',args:[fixture.requestId]},
  ]);
});

test('actual worker probe loads its dependencies and completes only the scoped synthetic lifecycle without network', async () => {
  const target = { id: '00000000-0000-4000-8000-000000000002', mediaId: '00000000-0000-4000-8000-000000000003',
    requestId: '00000000-0000-4000-8000-000000000001',
    email: 'c05-local-probe@qa.invalid', runId: 'local-only',
    paths: ['original', 'card', 'thumb'].map(name => `00000000-0000-4000-8000-000000000002/run/${name}.png`) };
  const observer = { id: 'observer-user', paths: ['observer-user/keep.png'] };
  const calls = [], requests = [], checks = [];
  let due = false, completed = false, deleted = false;
  const db = { async query(sql, args) {
    calls.push({ sql, args });
    if (sql.includes("raw_user_meta_data->>'purpose'")) return { rows: [{ id: target.id }] };
    if (sql.startsWith('update public.account_deletion_requests')) {
      assert.deepEqual(args, [target.requestId, target.id]);
      if (sql.includes('set legal_hold_reason=null')) due = true;
      return { rowCount: 1, rows: [] };
    }
    if (sql.startsWith('select * from public.service_claim')) {
      assert.equal(sql, 'select * from public.service_claim_account_deletion_scoped($1)');
      assert.deepEqual(args, [target.requestId]);
      return { rows: due && !completed ? [{ request_id: target.requestId, target_user_id: target.id, failure_count: 0 }] : [] };
    }
    if (sql.includes('as sessions')) {
      assert.ok(deleted); return { rows: [{ auth: 0, sessions: 0, profiles: 0, assets: 0, variants: 0, push: 0, files: 0 }] };
    }
    if (sql.startsWith('select status,user_id,completed_at')) {
      assert.ok(completed); return { rows: [{ status: 'completed', user_id: null,
        completed_at: '2026-10-10T00:00:00Z', worker_completed_at: '2026-10-10T00:00:00Z', files_removed: 3 }] };
    }
    if (sql.includes('as files')) {
      assert.equal(args[0], observer.id); return { rows: [{ auth: 1, profiles: 1, assets: 1, files: 1 }] };
    }
    assert.ok(['begin', 'commit', 'rollback', 'set local role service_role'].includes(sql), 'Unexpected SQL in local fixture');
    return { rows: [], rowCount: 0 };
  } };
  const originalFetch = global.fetch;
  // The real Supabase SDK is exercised, but this replacement cannot reach a network.
  global.fetch = async (input, init) => {
    const request = new Request(input, init), url = new URL(request.url);
    const body = ['POST','DELETE'].includes(request.method) ? await request.clone().json() : undefined;
    const operation = validateWorkerRequest(url.href, request.method, body, target);
    requests.push(operation);
    let data;
    if (operation === 'assets-read') data = [{ id: target.mediaId, bucket: 'profile-photos', storage_path: target.paths[0] }];
    else if (operation === 'variants-read') data = target.paths.slice(1).map(storage_path => ({bucket: 'profile-photos', storage_path}));
    else if (operation === 'storage-delete') data = [];
    else if (operation === 'auth-delete') { deleted = true; data = { user: { id: target.id } }; }
    else if (operation === 'complete') { assert.ok(deleted); completed = true; data = null; }
    else throw new Error('Unexpected synthetic HTTP operation: ' + operation);
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await runBoundedWorkerProbe({ db, fixture: target, observer, service: 'local-fixture-only',
      check(name, pass) { assert.ok(pass, name); checks.push(name); } });
    assert.deepEqual(result.scenarios.map(s => s.name), ['future','held','due','replay']);
    assert.deepEqual(requests, ['assets-read','variants-read','storage-delete','auth-delete','complete']);
    assert.equal(calls.filter(c => c.sql === 'select * from public.service_claim_account_deletion_scoped($1)').length, 4);
    assert.equal(calls.some(c => c.sql.includes('service_claim_account_deletions(')), false);
    assert.equal(result.deployedEndpointInvoked, false);
    assert.ok(checks.length >= 8);
  } finally { global.fetch = originalFetch; }
});
