const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');

const STAGING = 'jajzwkfwuoxkvisvznet';
const WORKER_SOURCE = 'supabase/functions/process-account-deletions/index.ts';

function validateWorkerRequest(url, method, body, fixture) {
  const target = new URL(url);
  assert.equal(target.origin, `https://${STAGING}.supabase.co`, 'Worker network target must be staging');
  assert.ok(!target.username && !target.password && !target.hash, 'Unexpected URL authority');
  const route = target.pathname;
  if (method === 'GET' && route === '/rest/v1/media_assets') {
    assert.equal(target.searchParams.get('owner_id'), `eq.${fixture.id}`, 'Foreign media owner');
    assert.equal(target.searchParams.get('select'), 'id,bucket,storage_path');
    assert.equal([...target.searchParams].length, 2);
    return 'assets-read';
  }
  if (method === 'GET' && route === '/rest/v1/media_variants') {
    assert.equal(target.searchParams.get('media_asset_id'), `in.(${fixture.mediaId})`, 'Foreign media asset');
    assert.equal(target.searchParams.get('select'), 'bucket,storage_path');
    assert.equal([...target.searchParams].length, 2);
    return 'variants-read';
  }
  assert.equal(target.search, '', 'Unexpected worker mutation query');
  if (method === 'DELETE' && route === '/storage/v1/object/profile-photos') {
    assert.ok(Array.isArray(body?.prefixes) && body.prefixes.length > 0, 'Missing exact storage paths');
    assert.ok(body.prefixes.every(item => fixture.paths.includes(item)), 'Foreign storage path');
    assert.equal(new Set(body.prefixes).size, body.prefixes.length, 'Duplicate storage paths');
    return 'storage-delete';
  }
  if (method === 'DELETE' && route === `/auth/v1/admin/users/${fixture.id}`) {
    assert.equal(body?.should_soft_delete, false, 'Expected permanent fixture deletion');
    return 'auth-delete';
  }
  if (method === 'POST' && ['/rest/v1/rpc/service_complete_account_deletion', '/rest/v1/rpc/service_fail_account_deletion'].includes(route)) {
    assert.equal(body?.target_request_id, fixture.requestId, 'Foreign deletion request');
    return route.endsWith('service_complete_account_deletion') ? 'complete' : 'fail';
  }
  throw new Error('Unapproved worker request');
}

function assertClaim(rows, fixture, expected) {
  assert.equal(rows.length, expected ? 1 : 0, 'Unexpected scoped claim; transaction must roll back');
  if (expected) {
    assert.equal(rows[0].request_id, fixture.requestId, 'Foreign deletion request claimed');
    assert.equal(rows[0].target_user_id, fixture.id, 'Foreign user claimed');
  }
}

async function claimFixtureDeletion(db, fixture, scenario) {
  assert.ok(['future', 'held', 'due', 'replay'].includes(scenario), 'Unknown worker probe scenario');
  await db.query('begin');
  try {
    if (scenario === 'due') {
      const update = await db.query(`update public.account_deletion_requests
        set legal_hold_reason=null,scheduled_for=now()-interval '1 minute'
        where id=$1 and user_id=$2 and legal_hold_reason='A05 disposable fixture hold'
        returning id`, [fixture.requestId, fixture.id]);
      assert.equal(update.rowCount, 1);
    }
    await db.query('set local role service_role');
    const claimed = (await db.query('select * from public.service_claim_account_deletion_scoped($1)', [fixture.requestId])).rows;
    assertClaim(claimed, fixture, scenario === 'due');
    // No destructive HTTP call can start before the claim is checked and committed.
    await db.query('commit');
    return { data: claimed, error: null };
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

async function runBoundedWorkerProbe({ db, service, fixture, observer, check }) {
  const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: [process.cwd() + '/rork-2026-main/expo'] }));
  const identity = (await db.query(`select id from auth.users where id=$1 and email=$2
    and raw_user_meta_data->>'purpose'='a05_account_lifecycle'
    and raw_user_meta_data->>'run_id'=$3`, [fixture.id, fixture.email, fixture.runId])).rows;
  assert.equal(identity.length, 1, 'The worker probe requires its own fresh disposable identity');
  const traffic = [], heartbeats = [], scenarios = [];
  const networkViolations = [];
  const sdk = createClient(`https://${STAGING}.supabase.co`, service, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const request = new Request(input, init);
      let operation;
      try {
        const body = ['POST', 'DELETE'].includes(request.method) ? await request.clone().json() : undefined;
        operation = validateWorkerRequest(request.url, request.method, body, fixture);
      } catch (error) {
        networkViolations.push(error.message);
        throw error;
      }
      traffic.push({ operation });
      return fetch(request, { signal: AbortSignal.timeout(20000) });
    } },
  });
  let scenario = 'future';
  const client = {
    from: (...args) => sdk.from(...args), storage: sdk.storage, auth: sdk.auth,
    async rpc(name, params) {
      if (name === 'service_record_operation_heartbeat') {
        // A local source probe must not advertise a deployed-worker heartbeat.
        heartbeats.push({ stage: params.stage, summary: params.summary });
        return { data: null, error: null };
      }
      if (name !== 'service_claim_account_deletion_scoped') return sdk.rpc(name, params);
      assert.equal(params.target_request_id, fixture.requestId);
      return claimFixtureDeletion(db, fixture, scenario);
    },
  };
  let handler;
  const secret = crypto.randomBytes(32).toString('hex');
  loadSource(WORKER_SOURCE, {
    imports: {
      '../_shared/cors.ts': loadSource('supabase/functions/_shared/cors.ts', { globals: { Response } }),
      '../_shared/workerScope.ts': loadSource('supabase/functions/_shared/workerScope.ts'),
      '../_shared/supabase.ts': {
        createServiceClient: () => client,
        requireActiveAdmin: async () => ({ error: { status: 403, message: 'No administrator impersonation in this probe' } }),
      },
    },
    globals: { Response, TextEncoder, crypto: crypto.webcrypto,
      Deno: { env: { get: name => name === 'ACCOUNT_DELETION_WORKER_SECRET' ? secret : undefined }, serve: fn => { handler = fn; } },
    },
  });
  assert.equal(typeof handler, 'function');
  async function invoke(name, expected) {
    scenario = name;
    const before = traffic.length;
    const response = await handler(new Request('http://local-worker-probe.invalid/', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-kurdlove-deletion-secret': secret }, body: JSON.stringify({ limit: 1, job_id: fixture.requestId }),
    }));
    assert.equal(response.status, 200);
    const result = (await response.json()).data;
    assert.deepEqual(result, expected);
    assert.equal(networkViolations.length, 0, 'Worker attempted a request outside its fixture');
    scenarios.push({ name, result, operations: traffic.slice(before) });
    check(`Worker ${name}: expected result`, true);
  }
  const empty = { claimed: 0, completed: 0, failed: 0, filesRemoved: 0 };
  await invoke('future', empty);
  check('Future deletion does not reach Storage or Auth mutations', traffic.length === 0);
  const held = await db.query(`update public.account_deletion_requests set
    legal_hold_reason='A05 disposable fixture hold',scheduled_for=now()-interval '1 minute'
    where id=$1 and user_id=$2 and status='requested' returning id`, [fixture.requestId, fixture.id]);
  assert.equal(held.rowCount, 1);
  await invoke('held', empty);
  check('Held deletion does not reach Storage or Auth mutations', traffic.length === 0);
  await invoke('due', { claimed: 1, completed: 1, failed: 0, filesRemoved: 3 });
  const removed = (await db.query(`select
    (select count(*)::int from auth.users where id=$1) as auth,
    (select count(*)::int from auth.sessions where user_id=$1) as sessions,
    (select count(*)::int from public.profiles where user_id=$1) as profiles,
    (select count(*)::int from public.media_assets where owner_id=$1) as assets,
    (select count(*)::int from public.media_variants where media_asset_id=$2) as variants,
    (select count(*)::int from public.push_devices where user_id=$1) as push,
    (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($3::text[])) as files`,
  [fixture.id, fixture.mediaId, fixture.paths])).rows[0];
  check('Worker afterread: Auth, sessions, profile, media, variants, push and objects absent', Object.values(removed).every(value => value === 0));
  const queue = (await db.query(`select status,user_id,completed_at,metadata->>'worker_completed_at' as worker_completed_at,
    (metadata->>'files_removed')::int as files_removed from public.account_deletion_requests where id=$1`, [fixture.requestId])).rows[0];
  check('Worker queue receipt confirms completion and three removed objects', queue?.status === 'completed' && queue.user_id === null
    && queue.completed_at && queue.worker_completed_at && queue.files_removed === 3);
  const preserved = (await db.query(`select
    (select count(*)::int from auth.users where id=$1) as auth,
    (select count(*)::int from public.profiles where user_id=$1) as profiles,
    (select count(*)::int from public.media_assets where owner_id=$1) as assets,
    (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($2::text[])) as files`,
  [observer.id, observer.paths])).rows[0];
  check('Observer account, profile, independent media and object survive worker', Object.values(preserved).every(value => value === 1));
  const operations = traffic.map(item => item.operation);
  check('Worker removes storage before Auth and confirms the queue last', operations.join(',') === 'assets-read,variants-read,storage-delete,auth-delete,complete');
  await invoke('replay', empty);
  check('Completed request replay performs no further destructive calls', traffic.length === operations.length);
  return { execution: 'unchanged local worker source against real staging services', source: WORKER_SOURCE,
    sourceSha256: crypto.createHash('sha256').update(require('node:fs').readFileSync(WORKER_SOURCE)).digest('hex'),
    claimBoundary: 'Exact service_claim_account_deletion_scoped(requestId) in a service_role transaction; only the expected fixture result can commit',
    heartbeatBoundary: 'Captured locally, not persisted as deployed-worker health',
    deployedEndpointInvoked: false, scenarios, removed, preserved, queue, heartbeats, networkViolations };
}

module.exports = { validateWorkerRequest, assertClaim, claimFixtureDeletion, runBoundedWorkerProbe };
