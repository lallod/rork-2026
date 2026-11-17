const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { PGlite } = require('@electric-sql/pglite');
const { createHost } = require('../supabase/candidates/c05-operational-alert/host.cjs');
const { OUT: PACKAGE } = require('./c05-operational-alert-host-build.cjs');
const OUT = 'docs/verification/c05-operational-alert-2026-10-20/host-v2-local-checks.json';
const BASE = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const KEY = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
  Buffer.from(JSON.stringify({ ref: 'jajzwkfwuoxkvisvznet', role: 'service_role', exp: 4102444800 })).toString('base64url'),
  Buffer.from('only-a-synthetic-local-signature').toString('base64url')].join('.');
const KEY_HASH = crypto.createHash('sha256').update(KEY).digest('hex');
const DSN = 'https://00000000000000000000000000000000@o4512229563105280.ingest.de.sentry.io/4512229587681360';
const now = '2026-10-20T11:00:00.000Z';
const original = { operation: 'account_deletion_worker', observedAt: '2026-10-20T11:00:00.000123+00:00',
  scheduleExpected: false, heartbeat: { lastStartedAt: '2026-10-20T10:00:00+00:00',
    lastSucceededAt: '2026-10-20T10:01:00+00:00', lastFailedAt: null }, queue: { due: 0, failed: 0, staleProcessing: 0 } };
const checks = [];
const check = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); };
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const json = value => new Response(JSON.stringify(value), { status: 200 });
const request = (body = { mode: 'observe' }, options = {}) => new Request(`${BASE}/functions/v1/c05-operation-alert`, {
  method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
  body: JSON.stringify(body), ...options,
});
function fixture(factory = createHost, overrides = {}) {
  const calls = [];
  const send = async (url, options) => {
    calls.push({ url, options });
    assert.equal(url, BASE + '/rest/v1/rpc/service_observe_account_deletion');
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.apikey, KEY); assert.equal(options.headers.authorization, `Bearer ${KEY}`);
    assert.equal(options.body, '{}');
    return json(original);
  };
  const handler = factory({ env: name => ({ SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: KEY })[name],
    send, clock: () => now, serviceKeySha256: KEY_HASH, ...overrides });
  return { handler, calls };
}

async function sqlChecks() {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
      create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
      create schema c01_integration_assurance;create table c01_integration_assurance.target(project_ref text,environment text);
      insert into c01_integration_assurance.target values ('jajzwkfwuoxkvisvznet','staging');
      create table public.operations_heartbeats(operation_key text primary key,last_started_at timestamptz,last_succeeded_at timestamptz,last_failed_at timestamptz,last_summary jsonb,last_error_code text);
      create table public.account_deletion_requests(status text,scheduled_for timestamptz,updated_at timestamptz,private_member text);
      insert into public.operations_heartbeats values ('account_deletion_worker',now()-interval '2 min',now()-interval '1 min',null,'{"private":"must-not-leak"}','private-error');
      insert into public.account_deletion_requests values ('requested',now()-interval '1 min',now(),'private@example.test'),
        ('processing',now(),now()-interval '31 min','private-storage-path'),('failed',now()+interval '1 hour',now(),'hidden');
      `);
    await pg.exec(fs.readFileSync('supabase/candidates/c05-operational-alert/delivery.sql', 'utf8'));
    const sql = fs.readFileSync('supabase/candidates/c05-operational-alert/observe.sql', 'utf8');
    await check('Aggregate reader installation is reversible', async () => {
      await pg.exec('begin'); await pg.exec(sql); await pg.exec('rollback');
      assert.equal((await pg.query("select to_regprocedure('public.service_observe_account_deletion()') value")).rows[0].value, null);
    });
    await pg.exec(sql);
    const aggregate = async () => (await pg.query('select public.service_observe_account_deletion() value')).rows[0].value;
    await check('Reader rejects missing service role and client execution', async () => {
      await assert.rejects(aggregate, /Service role required/);
      for (const role of ['anon','authenticated']) {
        await pg.exec(`set role ${role};select set_config('request.jwt.claim.role','service_role',false)`);
        await assert.rejects(aggregate, /permission denied/); await pg.exec('reset role');
      }
    });
    await pg.exec("set role service_role;select set_config('request.jwt.claim.role','service_role',false)");
    await check('Aggregate has only allowed fields and excludes private worker/member data', async () => {
      const value = await aggregate();
      assert.deepEqual(value.queue, { due: 1, failed: 1, staleProcessing: 1 });
      assert.equal(value.scheduleExpected, false);
      assert.deepEqual(Object.keys(value).sort(), ['heartbeat','observedAt','operation','queue','scheduleExpected']);
      assert.deepEqual(Object.keys(value.heartbeat).sort(), ['lastFailedAt','lastStartedAt','lastSucceededAt']);
      assert.doesNotMatch(JSON.stringify(value), /private|hidden|storage|example/);
    });
    await check('Reader works in a read-only transaction', async () => {
      await pg.exec('begin read only'); await aggregate(); await pg.exec('rollback');
    });
    await pg.exec("reset role;create schema cron;create table cron.job(jobname text,active boolean,command text);insert into cron.job values ('unrelated',true,'private'),('kurdlove-account-deletion-daily',false,'private')");
    await pg.exec('set role service_role');
    await check('Unrelated or inactive schedules do not imply scheduled operation', async () => assert.equal((await aggregate()).scheduleExpected, false));
    await pg.exec("reset role;update cron.job set active=true where jobname='kurdlove-account-deletion-daily';set role service_role");
    await check('Only the actual matching active schedule sets scheduleExpected', async () => assert.equal((await aggregate()).scheduleExpected, true));
    await pg.exec("reset role;delete from public.operations_heartbeats;set role service_role");
    await check('Missing heartbeat is explicitly null', async () => assert.equal((await aggregate()).heartbeat, null));
    await pg.exec("reset role;update c01_integration_assurance.target set environment='production';set role service_role");
    await check('Wrong target fails closed', async () => assert.rejects(aggregate, /Explicit staging target/));
  } finally { await pg.close(); }
}

async function main() {
  assert.ok(!fs.existsSync(OUT));
  for (const [label, req, status] of [
    ['GET', () => request(null, { method: 'GET', body: undefined }), 405],
    ['No key', () => request({}, { headers: { 'content-type': 'application/json' } }), 401],
    ['Member key', () => request({}, { headers: { authorization: 'Bearer member', 'content-type': 'application/json' } }), 401],
    ['Extra input', () => request({ mode: 'observe', text: 'private' }), 400],
    ['Arbitrary action', () => request({ mode: 'delete' }), 400],
    ['Dispatch disabled', () => request({ mode: 'dispatch' }), 409],
    ['Wrong media type', () => request({}, { headers: { authorization: `Bearer ${KEY}`, 'content-type': 'text/plain' } }), 415],
    ['Compressed body', () => request({}, { headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'content-encoding': 'gzip' } }), 415],
    ['Oversized body', () => request({ mode: 'x'.repeat(200) }), 400],
    ['Declared oversized body', () => request({}, { headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'content-length': '200' } }), 413],
  ]) await check(`${label} rejected before any downstream request`, async () => {
    const f = fixture(); assert.equal((await f.handler(req())).status, status); assert.equal(f.calls.length, 0);
  });
  await check('Query string cannot select a target or override mode', async () => {
    const f = fixture(), r = request(); const changed = new Request(r.url + '?dispatch=true', r);
    assert.equal((await f.handler(changed)).status, 400); assert.equal(f.calls.length, 0);
  });
  await check('Wrong deployment origin fails closed', async () => {
    const f = fixture(createHost, { env: name => name === 'SUPABASE_URL' ? 'https://wrong.supabase.co' : KEY });
    assert.equal((await f.handler(request())).status, 503); assert.equal(f.calls.length, 0);
  });
  await check('Changed or missing pinned verifier rejects access before network calls', async () => {
    for (const verifier of [undefined, 'b'.repeat(64)]) {
      const f = fixture(createHost, { serviceKeySha256: verifier });
      assert.equal((await f.handler(request())).status, verifier ? 401 : 503); assert.equal(f.calls.length, 0);
    }
  });
  await check('A runtime alias cannot replace the catalog-bound caller credential', async () => {
    const f = fixture(createHost, { env: name => name === 'SUPABASE_URL' ? BASE : 'sb_secret_runtime_alias' });
    assert.equal((await f.handler(request())).status, 200); assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].options.headers.apikey, KEY);
  });
  await check('Even pinned anonymous, wrong-project or expired keys fail before network calls', async () => {
    for (const overrides of [{ role: 'anon' }, { ref: 'wrong' }, { exp: 1 }]) {
      const parts = KEY.split('.');
      parts[1] = Buffer.from(JSON.stringify({ ref: 'jajzwkfwuoxkvisvznet', role: 'service_role', exp: 4102444800, ...overrides })).toString('base64url');
      const wrong = parts.join('.');
      const f = fixture(createHost, { serviceKeySha256: crypto.createHash('sha256').update(wrong).digest('hex') });
      assert.equal((await f.handler(request({}, { headers: { authorization: `Bearer ${wrong}`, 'content-type': 'application/json' } }))).status, 401);
      assert.equal(f.calls.length, 0);
    }
  });
  await check('Slow request body is cancelled on deadline', async () => {
    let cancelled = false;
    const f = fixture(createHost, { bodyTimeoutMs: 10 });
    const r = request(null, { body: new ReadableStream({ cancel() { cancelled = true; } }), duplex: 'half' });
    assert.equal((await f.handler(r)).status, 400); assert.equal(cancelled, true); assert.equal(f.calls.length, 0);
  });
  for (const [label, mutate] of [
    ['private extra', x => { x.member = 'private'; }],
    ['invalid counts', x => { x.queue.failed = -1; }],
    ['wrong operation', x => { x.operation = 'media_cleanup'; }],
    ['non-UTC clock', x => { x.observedAt = '2026-10-20T11:00:00+02:00'; }],
    ['future observation', x => { x.observedAt = '2027-01-01T11:00:00Z'; }],
    ['summary leakage', x => { x.heartbeat.summary = 'private'; }],
  ]) await check(`Invalid observation ${label} is not exposed or sent`, async () => {
    let n = 0; const data = structuredClone(original); mutate(data);
    const f = fixture(createHost, { send: async () => { n++; return json(data); } });
    const res = await f.handler(request()); assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { code: 'OBSERVATION_UNAVAILABLE' }); assert.equal(n, 1);
  });
  await check('Failed and stalled RPC transport do not reserve or send', async () => {
    for (const result of ['rejected', 'timeout', 'body-limit']) {
      let n = 0, aborted = false;
      const f = fixture(createHost, { rpcTimeoutMs: 10, send: async (_, init) => {
        n++; init.signal.addEventListener('abort', () => { aborted = true; });
        if (result === 'timeout') return new Promise(() => {});
        return result === 'rejected' ? new Response('private error', { status: 500 }) : json({ private: 'x'.repeat(3000) });
      } });
      assert.equal((await f.handler(request())).status, 503); assert.equal(n, 1); assert.equal(aborted, true);
    }
  });
  for (const [label, factory] of [['source', createHost], ['exact bundle', (await import(pathToFileURL(PACKAGE + '/supabase/functions/c05-operation-alert/host.mjs'))).default.createHost]]) {
    await check(`Observe-only ${label} calls only the aggregate RPC and returns safe normalized data`, async () => {
      const f = fixture(factory), res = await f.handler(request()), body = await res.json();
      assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(body.evaluation.state, 'manual_success'); assert.equal(body.evaluation.code, null);
      assert.equal(body.observation.observedAt, now); assert.equal(body.providerAttempts, 0); assert.equal(body.dispatchEnabled, false);
      assert.equal(f.calls.length, 1); assert.doesNotMatch(JSON.stringify(body), /synthetic-local-service-key/);
    });
  }
  await check('Enabled local adapter preserves observe/reserve/send/resolve order and matching acknowledgement', async () => {
    const calls = [], eventId = 'a'.repeat(32), data = structuredClone(original); data.queue.failed = 1;
    const f = fixture(createHost, { dispatchEnabled: true, dsn: DSN, send: async (url, init) => {
      calls.push(url);
      if (url.endsWith('/service_observe_account_deletion')) return json(data);
      if (url.endsWith('/service_reserve_operation_alert')) {
        assert.deepEqual(JSON.parse(init.body), { target_environment: 'staging', target_alert_code: 'job_failed', due_count: 0, failed_count: 1, stalled_count: 0 });
        return json({ send: true, reason: 'reserved', eventId, environment: 'staging', operation: 'account_deletion_worker', code: 'job_failed', reservedAt: now, counts: data.queue });
      }
      if (url.endsWith('/envelope/')) {
        assert.equal(init.headers.authorization, undefined); assert.equal(init.headers.apikey, undefined);
        assert.doesNotMatch(init.body, /synthetic-local-service-key|private/); return json({ id: eventId });
      }
      assert.ok(url.endsWith('/service_resolve_operation_alert'));
      assert.deepEqual(JSON.parse(init.body), { target_environment: 'staging', target_alert_code: 'job_failed', target_event_id: eventId, outcome: 'accepted' });
      return json({ recorded: true, reason: 'recorded' });
    } });
    const res = await f.handler(request({ mode: 'dispatch' })), body = await res.json();
    assert.equal(res.status, 200); assert.equal(body.delivery.status, 'accepted'); assert.equal(body.delivery.emailReceiptConfirmed, false);
    assert.equal(calls.length, 4); assert.ok(calls[2].includes('ingest.de.sentry.io'));
  });
  await check('Held reservation never reaches provider transport', async () => {
    const data = structuredClone(original); data.queue.failed = 1; let n = 0;
    const f = fixture(createHost, { dispatchEnabled: true, dsn: DSN, send: async url => {
      n++; if (url.endsWith('/service_observe_account_deletion')) return json(data);
      assert.ok(url.endsWith('/service_reserve_operation_alert')); return json({ send: false, reason: 'delivery_unconfirmed' });
    } });
    const body = await (await f.handler(request({ mode: 'dispatch' }))).json();
    assert.equal(body.delivery.status, 'held'); assert.equal(body.delivery.attempts, 0); assert.equal(n, 2);
  });
  await sqlChecks();
  const sources = ['host.cjs', 'observe.sql', 'evaluate.cjs', 'dispatch.cjs'].map(name => `supabase/candidates/c05-operational-alert/${name}`);
  fs.writeFileSync(OUT, JSON.stringify({ taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_HOST',
    checks, sourceHashes: Object.fromEntries(sources.map(file => [file, sha(file)])),
    package: JSON.parse(fs.readFileSync(PACKAGE + '/manifest.json')), networkCalls: 0,
    limits: ['All provider/REST responses are simulated; SQL fixtures are isolated PGlite, not hosted acceptance.'] }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_HOST', checks: checks.length, networkCalls: 0 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
