const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { createDispatcher } = require('../supabase/candidates/c05-operational-alert/dispatch.cjs');

const ROOT = path.resolve(__dirname, '..');
const SQL = 'supabase/candidates/c05-operational-alert/delivery.sql';
const SOURCES = [SQL, 'supabase/candidates/c05-operational-alert/evaluate.cjs',
  'supabase/candidates/c05-operational-alert/dispatch.cjs'];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
const sourceHashes = () => Object.fromEntries(SOURCES.map(file => [file, hash(file)]));
const results = [], locks = [], clients = [];
const report = { taskId: 'C05', startedAt: new Date().toISOString(), results, locks,
  sourceHashesBefore: sourceHashes(), externalProviderCalls: 0, liveSupabaseConnection: false,
  realMemberData: false, backendInstalled: false, scheduleCreated: false };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const watch = promise => {
  const state = { settled: false };
  state.promise = promise.then(value => { state.settled = true; return { value }; },
    error => { state.settled = true; return { error }; });
  return state;
};

function options(argv) {
  assert.equal(argv.length, 8);
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    assert.ok(['--port', '--data', '--run', '--out'].includes(argv[index]));
    assert.equal(args[argv[index]], undefined); args[argv[index]] = argv[index + 1];
  }
  assert.match(args['--run'], /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.match(args['--port'], /^\d+$/);
  const port = Number(args['--port']); assert.ok(port > 1024 && port <= 65535);
  const data = path.resolve(args['--data']);
  assert.equal(data, path.join(ROOT, 'tmp/c02-language-draft-postgres', args['--run'], 'cluster'));
  assert.equal(fs.realpathSync(data), data);
  const out = path.resolve(args['--out']);
  assert.ok(out.startsWith(ROOT + path.sep) && !fs.existsSync(out));
  const password = process.env.C02_LOCAL_POSTGRES_PASSWORD;
  assert.ok(typeof password === 'string' && password.length >= 40);
  return { port, data, out, password, run: args['--run'] };
}

async function main() {
  const opt = options(process.argv.slice(2));
  const connect = async () => {
    const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'postgres',
      database: 'postgres', password: opt.password, ssl: false, connectionTimeoutMillis: 5000,
      query_timeout: 20000, application_name: 'c05-isolated-' + opt.run,
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000 -c timezone=UTC' });
    client.on('error', () => {}); await client.connect(); clients.push(client); return client;
  };
  let observer, a, b, pending;
  const begin = async client => {
    await client.query('begin');
    await client.query("set local role service_role; select set_config('request.jwt.claim.role','service_role',true)");
  };
  const reserve = async (client, code = 'job_failed') => (await client.query(
    'select public.service_reserve_operation_alert($1,$2,$3,$4,$5) value',
    ['test', code, 0, 1, 0])).rows[0].value;
  const resolve = async (client, eventId, outcome = 'accepted', code = 'job_failed') => (await client.query(
    'select public.service_resolve_operation_alert($1,$2,$3,$4) value',
    ['test', code, eventId, outcome])).rows[0].value;
  const transaction = async (client, work) => {
    await begin(client);
    try { const value = await work(); await client.query('commit'); return value; }
    catch (error) { await client.query('rollback'); throw error; }
  };
  const rows = async () => (await observer.query('select * from public.operation_alert_deliveries order by alert_code')).rows;
  const waiting = async name => {
    let blockers = [];
    for (let index = 0; index < 100; index++) {
      blockers = (await observer.query('select pg_blocking_pids($1) ids', [b.processID])).rows[0].ids;
      if (blockers.includes(a.processID) || pending.settled) break;
      await pause(15);
    }
    assert.notEqual(a.processID, b.processID);
    assert.ok(blockers.includes(a.processID), name + ': real lock wait required');
    assert.equal(pending.settled, false);
    locks.push({ name, holderPid: a.processID, waiterPid: b.processID, observedBlockers: blockers });
  };
  const finish = async errorExpected => {
    const reply = await pending.promise; pending = null;
    if (errorExpected) { assert.match(reply.error?.message || '', errorExpected); await b.query('rollback'); }
    else { assert.ifError(reply.error); await b.query('commit'); }
    return reply.value;
  };
  const reset = async () => {
    await a.query('rollback');
    if (pending) { await pending.promise; pending = null; }
    await b.query('rollback');
    await observer.query('truncate public.operation_alert_deliveries');
  };
  const check = async (name, work, resetFirst = true) => {
    if (resetFirst) await reset();
    const start = Date.now();
    await work(); results.push({ name, status: 'PASS', ms: Date.now() - start });
    console.log('PASS ' + name);
  };
  const ledger = client => ({
    reserve: args => transaction(client, async () => {
      const counts = args.counts === null ? [null, null, null]
        : [args.counts.due, args.counts.failed, args.counts.staleProcessing];
      return (await client.query('select public.service_reserve_operation_alert($1,$2,$3,$4,$5) value',
        [args.environment, args.code, ...counts])).rows[0].value;
    }),
    resolve: args => transaction(client, async () => (await client.query(
      'select public.service_resolve_operation_alert($1,$2,$3,$4) value',
      [args.environment, args.code, args.eventId, args.outcome])).rows[0].value),
  });
  const input = () => ({
    operation: 'account_deletion_worker', observedAt: new Date().toISOString(), scheduleExpected: false,
    heartbeat: null, queue: { due: 0, failed: 1, staleProcessing: 0 },
  });
  const dispatcher = (client, send, replacementLedger) => createDispatcher({
    projectRef: 'jajzwkfwuoxkvisvznet', environment: 'test',
    dsn: `https://${'a'.repeat(32)}@o4512229563105280.ingest.de.sentry.io/4512229587681360`,
    ledger: replacementLedger || ledger(client), send, clock: () => new Date().toISOString(),
  });
  const accepted = async (url, request) => {
    const event = JSON.parse(request.body.split('\n')[2]);
    const saved = (await rows())[0];
    assert.equal(saved.event_id.replaceAll('-', ''), event.event_id);
    assert.equal(saved.delivery_status, 'reserved', 'Reservation must be committed and independently visible before send');
    return new Response(JSON.stringify({ id: event.event_id }), { status: 200 });
  };
  let complete = false;
  try {
    observer = await connect(); a = await connect(); b = await connect();
    const identity = (await observer.query(`select current_setting('data_directory') data,
      current_setting('cluster_name') cluster,current_setting('listen_addresses') listen,
      current_setting('server_version') version,host(inet_server_addr()) host,
      current_setting('port')::int port,current_database() database`)).rows[0];
    assert.equal(path.resolve(identity.data), opt.data); assert.equal(identity.cluster, 'c02_' + opt.run);
    assert.equal(identity.listen, '127.0.0.1'); assert.equal(identity.host, '127.0.0.1');
    assert.equal(identity.port, opt.port); assert.equal(identity.database, 'postgres');
    assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth')")).rows[0].n, 0);
    report.server = { version: identity.version, host: identity.host, port: identity.port,
      independentBackendPids: clients.map(client => client.processID) };
    assert.equal(new Set(report.server.independentBackendPids).size, 3);
    await observer.query(`create role anon;create role authenticated;create role service_role;
      create schema auth;create function auth.role() returns text language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
      create schema c01_integration_assurance;
      create table c01_integration_assurance.target(project_ref text,environment text);
      insert into c01_integration_assurance.target values ('jajzwkfwuoxkvisvznet','staging');`);
    const sql = fs.readFileSync(path.join(ROOT, SQL), 'utf8');
    await check('Candidate installation is fully transactional in an empty isolated PostgreSQL cluster', async () => {
      await observer.query('begin'); await observer.query(sql); await observer.query('rollback');
      assert.equal((await observer.query("select to_regclass('public.operation_alert_deliveries') value")).rows[0].value, null);
      await observer.query(sql);
    }, false);
    await check('Actual client role cannot reserve even with a forged service claim', async () => {
      await a.query("begin;set local role authenticated;select set_config('request.jwt.claim.role','service_role',true)");
      await assert.rejects(() => reserve(a), { code: '42501' }); await a.query('rollback');
      assert.equal((await rows()).length, 0);
      for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          assert.equal((await observer.query("select has_table_privilege($1,'public.operation_alert_deliveries',$2) ok",
            [role, privilege])).rows[0].ok, false);
        }
      }
    });
    for (const commit of [true, false]) await check('Concurrent first reservation, holder ' + (commit ? 'commit' : 'rollback'), async () => {
      await begin(a); const first = await reserve(a); assert.equal(first.send, true);
      await begin(b); pending = watch(reserve(b)); await waiting('first reservation ' + commit);
      assert.equal((await rows()).length, 0);
      await a.query(commit ? 'commit' : 'rollback');
      const second = await finish();
      if (commit) assert.deepEqual(second, { send: false, reason: 'delivery_unconfirmed' });
      else { assert.equal(second.send, true); assert.notEqual(second.eventId, first.eventId); }
      assert.equal((await rows()).length, 1);
    });
    for (const outcome of ['accepted', 'uncertain', 'not_accepted']) await check('Concurrent reservation observes committed ' + outcome, async () => {
      const first = await transaction(a, () => reserve(a));
      await begin(a); await resolve(a, first.eventId, outcome);
      await begin(b); pending = watch(reserve(b)); await waiting('resolution ' + outcome);
      await a.query('commit');
      const reason = { accepted: 'cooldown', uncertain: 'delivery_unconfirmed', not_accepted: 'rejection_backoff' }[outcome];
      assert.deepEqual(await finish(), { send: false, reason });
    });
    for (const outcome of ['accepted', 'not_accepted']) await check('One new reservation after expired ' + outcome + ' cooldown', async () => {
      const first = await transaction(a, () => reserve(a));
      await transaction(a, () => resolve(a, first.eventId, outcome));
      await observer.query("update public.operation_alert_deliveries set reserved_at=reserved_at-interval '2 hours',resolved_at=resolved_at-interval '2 hours'");
      await begin(a); const renewal = await reserve(a); assert.equal(renewal.send, true);
      await begin(b); pending = watch(reserve(b)); await waiting('renewal ' + outcome);
      await a.query('commit');
      assert.deepEqual(await finish(), { send: false, reason: 'delivery_unconfirmed' });
      assert.notEqual(renewal.eventId, first.eventId);
    });
    await check('Conflicting concurrent acknowledgement cannot overwrite provider acceptance', async () => {
      const first = await transaction(a, () => reserve(a));
      await begin(a); await resolve(a, first.eventId);
      await begin(b); pending = watch(resolve(b, first.eventId, 'not_accepted')); await waiting('conflicting acknowledgement');
      await a.query('commit'); await finish(/Terminal outcome/);
      assert.equal((await rows())[0].delivery_status, 'accepted');
    });
    await check('Duplicate concurrent acknowledgement preserves the original completion time', async () => {
      const first = await transaction(a, () => reserve(a));
      await begin(a); await resolve(a, first.eventId);
      await begin(b); pending = watch(resolve(b, first.eventId)); await waiting('duplicate acknowledgement');
      await a.query('commit'); const before = await rows();
      assert.deepEqual(await finish(), { recorded: true, reason: 'already_recorded' });
      assert.deepEqual(await rows(), before);
    });
    await check('Late old-event acknowledgement cannot claim a renewed reservation', async () => {
      const first = await transaction(a, () => reserve(a));
      await transaction(a, () => resolve(a, first.eventId));
      await observer.query("update public.operation_alert_deliveries set reserved_at=reserved_at-interval '2 hours',resolved_at=resolved_at-interval '2 hours'");
      await begin(a); const next = await reserve(a);
      await begin(b); pending = watch(resolve(b, first.eventId)); await waiting('stale acknowledgement');
      await a.query('commit');
      assert.deepEqual(await finish(), { recorded: false, reason: 'stale_or_missing_event' });
      assert.equal((await rows())[0].event_id.replaceAll('-', ''), next.eventId);
      assert.equal((await rows())[0].delivery_status, 'reserved');
    });
    await check('An independent alert condition commits while another condition is locked', async () => {
      await begin(a); await reserve(a);
      await transaction(b, () => reserve(b, 'worker_failed'));
      assert.deepEqual((await rows()).map(row => row.alert_code), ['worker_failed']);
      await a.query('commit'); assert.equal((await rows()).length, 2);
    });
    await check('Lost pre-commit connection rolls back and releases the blocked reservation', async () => {
      await begin(a); const abandoned = await reserve(a);
      await begin(b); pending = watch(reserve(b)); await waiting('connection loss');
      assert.equal((await observer.query('select pg_terminate_backend($1) stopped', [a.processID])).rows[0].stopped, true);
      const surviving = await finish(); assert.equal(surviving.send, true);
      assert.notEqual(surviving.eventId, abandoned.eventId);
      a = await connect(); assert.equal((await rows()).length, 1);
    });
    await check('Eight independent dispatchers send and acknowledge exactly one provider event', async () => {
      const peers = [a, b];
      for (let index = 0; index < 6; index++) peers.push(await connect());
      assert.equal(new Set(peers.map(client => client.processID)).size, 8);
      let sends = 0;
      const send = async (...args) => { sends++; return accepted(...args); };
      const replies = await Promise.all(peers.map(client => dispatcher(client, send)(input())));
      assert.equal(sends, 1); assert.equal(replies.filter(result => result.status === 'accepted').length, 1);
      assert.equal(replies.filter(result => result.attempts === 0).length, 7);
      assert.equal((await rows()).length, 1); assert.equal((await rows())[0].delivery_status, 'accepted');
      report.dispatchBurst = { independentBackendPids: peers.map(client => client.processID),
        simulatedProviderCalls: sends, replies };
      for (const client of peers.slice(2)) await client.end();
    });
    await check('Accepted provider response with lost acknowledgement never causes an automatic resend', async () => {
      let sends = 0; const realLedger = ledger(a);
      const send = async (...args) => { sends++; return accepted(...args); };
      const first = await dispatcher(a, send, { reserve: realLedger.reserve, resolve: async () => { throw new Error('synthetic lost reply'); } })(input());
      assert.equal(first.status, 'ledger_unconfirmed'); assert.equal(first.providerOutcome, 'accepted');
      assert.equal((await rows())[0].delivery_status, 'reserved');
      const second = await dispatcher(b, send)(input());
      assert.equal(second.reason, 'delivery_unconfirmed'); assert.equal(sends, 1);
    });
    await check('Uncertain transport is persisted and remains held across independent reconnects', async () => {
      let sends = 0;
      const send = async () => { sends++; throw new Error('synthetic timeout after possible ingestion'); };
      assert.equal((await dispatcher(a, send)(input())).status, 'uncertain');
      assert.equal((await rows())[0].delivery_status, 'uncertain');
      const fresh = await connect();
      assert.equal((await dispatcher(fresh, send)(input())).reason, 'delivery_unconfirmed');
      assert.equal(sends, 1); await fresh.end();
    });
    await check('Known provider rejection persists the five-minute backoff without immediate retry', async () => {
      let sends = 0;
      const send = async () => { sends++; return new Response('{}', { status: 429 }); };
      assert.equal((await dispatcher(a, send)(input())).status, 'not_accepted');
      assert.equal((await dispatcher(b, send)(input())).reason, 'rejection_backoff');
      assert.equal(sends, 1);
    });
    await check('Candidate sources remain byte-identical throughout all independent-session tests', async () => {
      report.sourceHashesAfter = sourceHashes(); assert.deepEqual(report.sourceHashesAfter, report.sourceHashesBefore);
    }, false);
    complete = true; report.status = 'PASS_INDEPENDENT_LOCAL_POSTGRES';
  } catch (error) {
    report.status = 'FAIL'; report.error = { name: error.name, code: error.code, message: error.message };
    throw error;
  } finally {
    await Promise.allSettled(clients.map(client => client.end()));
    report.finishedAt = new Date().toISOString();
    report.limits = ['Synthetic loopback PostgreSQL only; not a hosted installation or real authentication proof.',
      'Provider transport is injected; no additional Sentry event or email is sent.',
      'Reconnecting clients and committed storage are tested; hosted durability/monitor scheduling remain open.'];
    fs.writeFileSync(opt.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ status: report.status, tests: results.length, observedLocks: locks.length,
      externalProviderCalls: 0, completed: complete }));
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
