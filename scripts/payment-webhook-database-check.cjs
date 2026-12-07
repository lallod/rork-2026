const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { fixture } = require('./payment-webhook-contract-check.cjs');

const root = path.resolve(__dirname, '..');
const sourcePaths = {
  handler: 'supabase/functions/payment-webhook/index.ts',
  harness: 'scripts/payment-webhook-contract-check.cjs',
  launcher: 'scripts/admin-language-draft-concurrency-check.ps1',
  runner: 'scripts/payment-webhook-database-check.cjs',
  concurrency: 'scripts/payment-webhook-concurrency-cases.cjs',
  initial: 'supabase/migrations/202606260001_initial_platform.sql',
  events: 'supabase/migrations/202606270002_master_data_gaps.sql',
  recorder: 'supabase/migrations/202607270003_store_billing_receipts.sql',
  ordered: 'supabase/migrations/202608020016_revenuecat_event_log_ownership.sql',
  constraint: 'supabase/migrations/202608020017_revenuecat_event_constraint_target.sql',
  profileGuard: 'supabase/migrations/202608150004_internal_test_account_integrity.sql',
};
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const hashes = () => Object.fromEntries(Object.values(sourcePaths).map(file => [file,
  crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')]));
const actor = '11111111-1111-4111-8111-111111111111';
const now = Date.now();
const results = [];
const report = {
  taskId: 'H07', startedAt: new Date().toISOString(), results, sourceSha256Before: hashes(),
  scope: 'Changed webhook input/refund boundary through the actual ordered billing SQL on disposable loopback PostgreSQL.',
  realMemberData: false, liveSupabaseConnection: false, externalProviderCalls: 0,
  accountCreation: false, activation: false, deployment: false, charges: 0,
  limits: [
    'Actual TypeScript handler, HMAC, Request/Response and payment SQL; a test adapter replaces Supabase HTTP/PostgREST.',
    'Minimal synthetic profiles and auth/admin helpers, not the complete Supabase schema, Auth or hosted RLS acceptance.',
    'Sequential delivery and rollback checks, not independent-session concurrency or provider/store delivery.',
    'No mobile SDK, real purchase, store product configuration, restore, physical-device acceptance or T17 completion.',
  ],
};

function options(argv) {
  assert.ok(argv.length === 8 || argv.length === 10, 'Use --port, --data, --run, --out and optional --mode');
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    assert.ok(['--port', '--data', '--run', '--out', '--mode'].includes(argv[index]));
    assert.equal(args[argv[index]], undefined); args[argv[index]] = argv[index + 1];
  }
  assert.match(args['--port'], /^\d+$/);
  const port = Number(args['--port']); assert.ok(port > 1024 && port <= 65535);
  assert.match(args['--run'], /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  const data = path.resolve(args['--data']);
  assert.equal(data, path.join(root, 'tmp/c02-language-draft-postgres', args['--run'], 'cluster'));
  assert.equal(fs.realpathSync(data), data);
  const out = path.resolve(args['--out']);
  assert.ok(out.startsWith(root + path.sep) && !fs.existsSync(out), 'New workspace receipt required');
  const password = process.env.C02_LOCAL_POSTGRES_PASSWORD;
  assert.ok(typeof password === 'string' && password.length >= 40, 'Ephemeral local password required');
  const mode = args['--mode'] ?? 'sequential';
  assert.ok(['sequential', 'concurrency'].includes(mode), 'Unknown database test mode');
  return { port, data, out, run: args['--run'], password, mode };
}

function definition(file, marker, ending) {
  const text = read(file), start = text.indexOf(marker);
  assert.ok(start >= 0, 'Missing SQL source: ' + marker);
  const end = text.indexOf(ending, start);
  assert.ok(end >= start, 'Missing SQL terminator: ' + marker);
  return text.slice(start, end + ending.length);
}

const parameters = [
  ['target_user_id', 'uuid'], ['store_provider', 'text'], ['store_product_id', 'text'],
  ['store_transaction_id', 'text'], ['store_original_transaction_id', 'text'],
  ['transaction_status', 'text'], ['transaction_amount_cents', 'integer'],
  ['transaction_currency', 'text'], ['transaction_purchased_at', 'timestamptz'],
  ['transaction_expires_at', 'timestamptz'], ['transaction_environment', 'text'],
  ['transaction_auto_renews', 'boolean'], ['provider_event_id', 'text'],
  ['provider_event_type', 'text'], ['provider_metadata', 'jsonb'],
  ['provider_event_timestamp_ms', 'bigint'],
];
const statement = 'select public.service_record_revenuecat_transaction(' +
  parameters.map(([name, type], index) => `${name} => $${index + 1}::${type}`).join(',') + ') as value';

async function main() {
  const opt = options(process.argv.slice(2)), clients = [];
  report.mode = opt.mode;
  if (opt.mode === 'concurrency') {
    report.scope = 'Independent-session overlapping webhook delivery through the actual ordered billing SQL on disposable loopback PostgreSQL.';
    report.limits[2] = 'Database overlap and lock waits are observed; Supabase HTTP/PostgREST, provider delivery and real store receipts are not exercised.';
  }
  let observer, writer, completed = false;
  const connect = async () => {
    const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'postgres', database: 'postgres',
      password: opt.password, ssl: false, connectionTimeoutMillis: 5000, query_timeout: 20000,
      application_name: 'h07-isolated-' + opt.run,
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000' });
    client.on('error', () => {});
    await client.connect(); clients.push(client); return client;
  };
  const rpcFor = (client, beforeCommit = async () => {}) => async (name, args) => {
    assert.equal(name, 'service_record_revenuecat_transaction');
    assert.deepEqual(Object.keys(args).sort(), parameters.map(([key]) => key).sort());
    await client.query('begin');
    try {
      await client.query('set local role service_role');
      const data = (await client.query(statement, parameters.map(([key]) => args[key]))).rows[0].value;
      await beforeCommit(data);
      await client.query('commit');
      return { data, error: null };
    } catch (error) {
      await client.query('rollback');
      return { data: null, error: { code: error.code, message: error.message } };
    }
  };
  const rpc = (name, args) => rpcFor(writer)(name, args);
  const state = async () => {
    const tables = ['payment_transactions', 'payment_receipts', 'subscription_entitlements', 'memberships', 'payment_events'];
    const value = {};
    for (const table of tables) value[table] = (await observer.query('select * from public.' + table)).rows;
    return value;
  };
  const empty = async () => {
    for (const [table, rows] of Object.entries(await state())) assert.equal(rows.length, 0, table + ' must be empty');
  };
  const base = (overrides = {}) => ({
    app_user_id: actor, original_app_user_id: actor, aliases: [actor],
    event_timestamp_ms: now, purchased_at_ms: now - 60000, expiration_at_ms: now + 30 * 86400000,
    ...overrides,
  });
  const send = (f, overrides = {}, options = {}) => f.send({ ...options, event: base(overrides) });
  const reset = async () => {
    await observer.query(`truncate public.payment_receipts, public.payment_transactions,
      public.subscription_entitlements, public.memberships, public.payment_events;
      update public.store_products set active=true;`);
  };
  const check = async (name, run, mode = 'sequential') => {
    if (mode !== opt.mode) return;
    const start = Date.now();
    try {
      await reset(); await run();
      results.push({ name, status: 'PASS', ms: Date.now() - start });
      console.log('PASS ' + name);
    } catch (error) {
      results.push({ name, status: 'FAIL', code: error.code, detail: error.message });
      throw error;
    }
  };
  try {
    observer = await connect(); writer = await connect();
    const identity = (await observer.query(`select current_setting('data_directory') as data,
      current_setting('cluster_name') as cluster,current_setting('listen_addresses') as listen,
      current_setting('server_version') as version,host(inet_server_addr()) as host,
      current_setting('port')::int as port,current_database() as database`)).rows[0];
    assert.equal(path.resolve(identity.data), opt.data); assert.equal(identity.cluster, 'c02_' + opt.run);
    assert.equal(identity.listen, '127.0.0.1'); assert.equal(identity.host, '127.0.0.1');
    assert.equal(identity.port, opt.port); assert.equal(identity.database, 'postgres');
    assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth')")).rows[0].n, 0);
    report.runId = opt.run;
    report.server = { version: identity.version, host: identity.host, port: identity.port,
      isolatedClusterVerified: true, writerRole: 'service_role' };
    await observer.query(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      create table public.profiles(user_id uuid primary key,status text not null,deleted_at timestamptz,
        profile_completed_at timestamptz,completion_score integer,is_synthetic_user boolean,
        is_internal_test_account boolean);`);
    for (const table of ['memberships', 'payment_transactions']) {
      await observer.query(definition(sourcePaths.initial, 'create table if not exists public.' + table + ' (', '\n);'));
    }
    await observer.query(definition(sourcePaths.events, 'create table if not exists public.payment_events (', '\n);'));
    await observer.query(definition(sourcePaths.profileGuard, 'create or replace function public.is_real_active_profile(', '$$;'));
    for (const file of [sourcePaths.recorder, sourcePaths.ordered, sourcePaths.constraint]) await observer.query(read(file));
    await observer.query(`insert into public.profiles values($1,'active',null,now(),100,false,false)`, [actor]);
    for (const provider of ['apple', 'google']) {
      await observer.query(`insert into public.store_products(provider,product_id,tier,billing_period,active)
        values($1,'fixture-premium-monthly','premium','monthly',true)`, [provider]);
    }

    await check('Rejected changed inputs cannot reach SQL or leave billing rows', async () => {
      const cases = [
        { event: { purchased_at_ms: 1e100 } }, { event: { purchased_at_ms: undefined } },
        { event: { expiration_at_ms: 'invalid' } }, { event: { expiration_at_ms: undefined } },
        { event: { event_timestamp_ms: 1.5 } }, { event: { type: undefined } },
        { event: { price_in_purchased_currency: 1e100 } }, { event: { price_in_purchased_currency: '9.99' } },
        { event: { store: 'TEST_STORE' } }, { rawBody: '{"event":[]}' },
      ];
      const f = fixture({ rpc });
      for (const input of cases) {
        const result = input.rawBody ? await f.send(input) : await send(f, input.event);
        assert.equal(result.status, 400);
      }
      assert.equal(f.calls.length, 0); await empty();
      const misconfigured = fixture({ rpc, env: { REVENUECAT_ALLOWED_ENVIRONMENTS: 'SANDBOXX' } });
      assert.equal((await send(misconfigured, { environment: 'SANDBOXX' })).status, 503);
      assert.equal(misconfigured.calls.length, 0); await empty();
    });

    for (const [store, provider, app_id] of [['APP_STORE', 'apple', 'fixture-ios'], ['PLAY_STORE', 'google', 'fixture-android']]) {
      await check(provider + ' purchase and negative refund persist the correct amounts and access state', async () => {
        const f = fixture({ rpc });
        assert.equal((await send(f, { store, app_id })).status, 200);
        const purchased = await state();
        assert.equal(purchased.memberships[0].status, 'active');
        assert.equal(purchased.payment_receipts[0].amount_cents, 999);
        const refund = { store, app_id, id: 'fixture-refund', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT',
          price_in_purchased_currency: -9.99, event_timestamp_ms: now + 2000 };
        assert.equal((await send(f, refund)).status, 200);
        const refunded = await state();
        assert.equal(refunded.payment_transactions.length, 1);
        assert.equal(refunded.payment_transactions[0].status, 'refunded');
        assert.equal(refunded.payment_transactions[0].amount_cents, 999);
        assert.equal(refunded.payment_transactions[0].metadata.revenuecat_price_in_purchased_currency, -9.99);
        assert.equal(refunded.subscription_entitlements[0].status, 'refunded');
        assert.equal(refunded.memberships[0].status, 'inactive');
        assert.equal(refunded.payment_receipts.length, 2);
        const receipt = refunded.payment_receipts.find(row => row.document_type === 'refund_record');
        assert.equal(receipt.status, 'refunded'); assert.equal(receipt.amount_cents, 999);
        assert.deepEqual(refunded.payment_receipts.find(row => row.document_type === 'payment_record'), purchased.payment_receipts[0]);
        assert.equal(refunded.payment_events.length, 2);

        const duplicate = await send(f, refund);
        assert.equal(duplicate.status, 200); assert.equal(duplicate.body.data.result.duplicate, true);
        assert.deepEqual(await state(), refunded, 'Duplicate refund must preserve every stored row');
        const stale = await send(f, { store, app_id, id: 'fixture-delayed-renewal', type: 'RENEWAL',
          transaction_id: 'fixture-stale-transaction', event_timestamp_ms: now + 1000 });
        assert.equal(stale.status, 200); assert.equal(stale.body.data.result.reason, 'stale_event');
        const afterStale = await state();
        for (const table of ['payment_transactions', 'payment_receipts', 'subscription_entitlements', 'memberships']) {
          assert.deepEqual(afterStale[table], refunded[table]);
        }
        assert.equal(afterStale.payment_events.length, 3);
        assert.equal(afterStale.payment_events.find(row => row.provider_event_id === 'fixture-delayed-renewal').payload.ignored_reason, 'stale_event');
      });
    }

    await check('A refund received before its delayed purchase cannot create active membership', async () => {
      const f = fixture({ rpc });
      assert.equal((await send(f, { id: 'fixture-first-refund', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT',
        price_in_purchased_currency: -9.99, event_timestamp_ms: now + 2000 })).status, 200);
      const before = await state();
      assert.equal(before.memberships[0].status, 'inactive'); assert.equal(before.payment_receipts.length, 1);
      assert.equal(before.payment_receipts[0].document_type, 'refund_record');
      const delayed = await send(f);
      assert.equal(delayed.status, 200); assert.equal(delayed.body.data.result.ignored, true);
      const after = await state();
      assert.deepEqual(after.memberships, before.memberships); assert.deepEqual(after.payment_receipts, before.payment_receipts);
      assert.deepEqual(after.payment_transactions, before.payment_transactions);
    });

    await check('A newer verified refund reversal restores access without discarding the refund receipt', async () => {
      const f = fixture({ rpc });
      assert.equal((await send(f)).status, 200);
      assert.equal((await send(f, { id: 'fixture-refund', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT',
        price_in_purchased_currency: -9.99, event_timestamp_ms: now + 1000 })).status, 200);
      const refundReceipt = (await state()).payment_receipts.find(row => row.document_type === 'refund_record');
      assert.equal((await send(f, { id: 'fixture-reversal', type: 'REFUND_REVERSED', event_timestamp_ms: now + 2000 })).status, 200);
      const after = await state();
      assert.equal(after.memberships[0].status, 'active'); assert.equal(after.subscription_entitlements[0].status, 'active');
      assert.equal(after.payment_receipts.length, 2);
      assert.deepEqual(after.payment_receipts.find(row => row.document_type === 'refund_record'), refundReceipt);
    });

    await check('Valid early renewal dates survive the handler and SQL without becoming the event date', async () => {
      const f = fixture({ rpc }), starts = now + 12 * 3600000;
      assert.equal((await send(f, { type: 'RENEWAL', purchased_at_ms: starts })).status, 200);
      const stored = await state();
      assert.equal(stored.payment_transactions[0].purchased_at.getTime(), starts);
      assert.equal(stored.subscription_entitlements[0].starts_at.getTime(), starts);
    });

    await check('Explicit non-renewing null expiry survives SQL without fabricated expiry or auto-renewal', async () => {
      const f = fixture({ rpc });
      assert.equal((await send(f, { type: 'NON_RENEWING_PURCHASE', expiration_at_ms: null })).status, 200);
      const stored = await state();
      assert.equal(stored.payment_transactions[0].expires_at, null);
      assert.equal(stored.subscription_entitlements[0].expires_at, null);
      assert.equal(stored.subscription_entitlements[0].auto_renews, false);
      assert.equal(stored.memberships[0].current_period_end, null);
    });

    for (const price of [null, 0]) await check('Receipt preserves ' + (price === null ? 'unknown price' : 'zero-price trial'), async () => {
      const f = fixture({ rpc });
      assert.equal((await send(f, { price_in_purchased_currency: price })).status, 200);
      const stored = await state();
      assert.equal(stored.payment_transactions[0].amount_cents, price);
      assert.equal(stored.payment_receipts[0].amount_cents, price);
    });

    await check('A disabled product is rejected by actual SQL with no successful acknowledgment or partial rows', async () => {
      await observer.query('update public.store_products set active=false');
      const f = fixture({ rpc }), reply = await send(f);
      assert.equal(reply.status, 500); assert.equal(f.calls.length, 1);
      assert.equal(f.logs[0][1].code, '22023');
      assert.equal(JSON.stringify(reply.body).includes('not active or configured'), false);
      await empty();
    });

    await check('A failure at the receipt write rolls back the entire billing RPC before a valid retry', async () => {
      const f = fixture({ rpc });
      await observer.query('alter table public.payment_receipts add constraint fixture_force_receipt_failure check (amount_cents <> 999)');
      try {
        const reply = await send(f);
        assert.equal(reply.status, 500); assert.equal(f.logs[0][1].code, '23514');
        assert.equal(JSON.stringify(reply.body).includes('fixture_force_receipt_failure'), false);
        await empty();
      } finally {
        await observer.query('alter table public.payment_receipts drop constraint fixture_force_receipt_failure');
      }
      assert.equal((await send(f)).status, 200);
      const stored = await state();
      for (const rows of Object.values(stored)) assert.equal(rows.length, 1);
      assert.equal(stored.memberships[0].status, 'active');
    });
    if (opt.mode === 'concurrency') {
      await require('./payment-webhook-concurrency-cases.cjs').run({
        connect, observer, state, send, actor, now, rpcFor, report,
        check: (name, run) => check(name, run, 'concurrency'),
      });
    }
    completed = true;
  } finally {
    for (const client of clients) await client.end();
    report.sourceSha256After = hashes();
    report.sourcesUnchanged = JSON.stringify(report.sourceSha256After) === JSON.stringify(report.sourceSha256Before);
    report.finishedAt = new Date().toISOString();
    report.passed = results.filter(result => result.status === 'PASS').length;
    report.total = results.length;
    report.status = completed && report.sourcesUnchanged
      ? (opt.mode === 'concurrency' ? 'LOCAL_HANDLER_SQL_CONCURRENCY_PASS' : 'LOCAL_HANDLER_SQL_CHAIN_PASS')
      : 'INCOMPLETE_OR_FAILED';
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    fs.writeFileSync(opt.out, JSON.stringify(report, null, 2) + '\n');
  }
  assert.equal(report.sourcesUnchanged, true);
  console.log(JSON.stringify({ status: report.status, passed: report.passed, total: report.total, report: path.relative(root, opt.out) }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
