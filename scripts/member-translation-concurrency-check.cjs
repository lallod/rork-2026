const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');

const root = path.resolve(__dirname, '..');
const sqlPath = 'supabase/candidates/b01-member-translation/persistence.sql';
const legalPath = 'supabase/migrations/202608020001_versioned_legal_consents.sql';
const launcherPath = 'scripts/admin-language-draft-concurrency-check.ps1';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sql = read(sqlPath), legal = read(legalPath);
const legalStart = legal.indexOf('create or replace function public.has_current_legal_consents(');
assert.ok(legalStart >= 0);
const legalDefinition = legal.slice(legalStart, legal.indexOf('$$;', legalStart) + 3);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actors = Array.from({ length: 8 }, (_, index) => uid(index + 1));
const version = 'synthetic-concurrency-v1';
const results = [], locks = [];
const report = { taskId: 'B01', startedAt: new Date().toISOString(), results, locks,
  sourceSha256Before: hash(sql), activation: false, deployment: false, externalProviderCalls: 0,
  realMemberData: false, liveSupabaseConnection: false, realAuthVerification: false,
  scope: 'Disposable loopback PostgreSQL, independent TCP sessions, synthetic adult profiles and auth-claim fixtures.' };

function options(argv) {
  assert.equal(argv.length, 8, 'Only --port, --data, --run and --out are supported');
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    assert.ok(['--port', '--data', '--run', '--out'].includes(argv[index]));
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
  return { port, data, out, run: args['--run'], password };
}

function attempt(promise) {
  const state = { settled: false };
  state.promise = promise.then(value => { state.settled = true; return { value }; },
    error => { state.settled = true; return { error }; });
  return state;
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const opt = options(process.argv.slice(2)), clients = [], ended = new Set();
  report.runId = opt.run;
  const connect = async () => {
    const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'postgres', database: 'postgres',
      password: opt.password, ssl: false, connectionTimeoutMillis: 5000, query_timeout: 20000,
      application_name: 'b01-isolated-' + opt.run,
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000' });
    client.on('error', () => {});
    await client.connect(); clients.push(client); return client;
  };
  const end = async client => { if (!ended.has(client)) { await client.end(); ended.add(client); } };
  let observer, a, b, pending, complete = false;
  const begin = async (client, role = 'service_role', actor = actors[0]) => {
    assert.ok(['service_role', 'authenticated'].includes(role));
    await client.query('begin');
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [actor, JSON.stringify({ sub: actor, role })]);
    await client.query('set local role ' + role);
  };
  const decide = async (client, granted = true) => (await client.query(
    'select public.set_member_translation_consent($1,$2) as value', [version, granted])).rows[0].value;
  const debit = async (client, actor = actors[0]) => (await client.query(
    'select public.debit_member_translation_budget($1,$2) as value', [actor, version])).rows[0].value;
  const transaction = async (client, role, actor, run) => {
    await begin(client, role, actor);
    try { const value = await run(); await client.query('commit'); return value; }
    catch (error) { await client.query('rollback'); throw error; }
  };
  const grant = (client = a, actor = actors[0], granted = true) => transaction(client, 'authenticated', actor, () => decide(client, granted));
  const spend = (client = a, actor = actors[0]) => transaction(client, 'service_role', actor, () => debit(client, actor));
  const counters = async () => (await observer.query(`select
    (select coalesce(sum(attempts),0)::int from translation_private.app_daily_usage) as app,
    (select coalesce(sum(attempts),0)::int from translation_private.member_daily_usage) as members,
    (select count(*)::int from translation_private.consent_events) as events`)).rows[0];
  const noSpending = async () => { const value = await counters(); assert.equal(value.app, 0); assert.equal(value.members, 0); };
  const consent = async (actor = actors[0]) => (await observer.query(
    'select id,granted from translation_private.consents where member_id=$1 and policy_version=$2', [actor, version])).rows[0];
  const waiting = async (name, holder = a, waiter = b, state = pending) => {
    let blockers = [];
    for (let index = 0; index < 80; index++) {
      blockers = (await observer.query('select pg_blocking_pids($1) as ids', [waiter.processID])).rows[0].ids;
      if (blockers.includes(holder.processID) || state.settled) break;
      await pause(15);
    }
    assert.notEqual(holder.processID, waiter.processID);
    assert.ok(blockers.includes(holder.processID), name + ': independent database lock must be observed');
    assert.equal(state.settled, false);
    locks.push({ name, holderPid: holder.processID, waiterPid: waiter.processID, observedBlockers: blockers });
  };
  const finish = async (code) => {
    const reply = await pending.promise; pending = null;
    if (code) { assert.equal(reply.error?.code, code); await b.query('rollback'); }
    else { assert.ifError(reply.error); await b.query('commit'); }
    return reply;
  };
  const reset = async () => {
    await a.query('rollback');
    if (pending) { await pending.promise; pending = null; }
    await b.query('rollback');
    await observer.query(`truncate translation_private.consents,translation_private.consent_events,
      translation_private.member_daily_usage,translation_private.app_daily_usage;
      delete from public.user_legal_consents;delete from public.profiles;
      update translation_private.policy set enabled=true,version='${version}',member_processing_approved=true,
        language_quality_approved=true,member_daily_limit=2,app_daily_limit=3;`);
    for (const actor of actors) {
      await observer.query("insert into public.profiles(user_id,status,birthday) values($1,'active','1995-01-01')", [actor]);
      await observer.query('insert into public.user_legal_consents(user_id,policy_id) values($1,$2)', [actor, uid(100)]);
    }
  };
  const test = async (name, run, resetFirst = true) => {
    const started = Date.now();
    try { if (resetFirst) await reset(); await run(); results.push({ name, status: 'PASS', ms: Date.now() - started }); }
    catch (error) { results.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
    console.log('PASS ' + name);
  };
  try {
    observer = await connect(); a = await connect(); b = await connect();
    const identity = (await observer.query(`select current_setting('data_directory') as data,
      current_setting('cluster_name') as cluster,current_setting('listen_addresses') as listen,
      current_setting('server_version') as version,host(inet_server_addr()) as host,
      current_setting('port')::int as port,current_database() as database`)).rows[0];
    assert.equal(path.resolve(identity.data), opt.data); assert.equal(identity.cluster, 'c02_' + opt.run);
    assert.equal(identity.listen, '127.0.0.1'); assert.equal(identity.host, '127.0.0.1');
    assert.equal(identity.port, opt.port); assert.equal(identity.database, 'postgres');
    assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth','translation_private')")).rows[0].n, 0);
    report.server = { version: identity.version, host: identity.host, port: identity.port,
      independentBackendPids: clients.map(client => client.processID) };
    assert.equal(new Set(report.server.independentBackendPids).size, 3);
    await observer.query(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create table public.profiles(user_id uuid primary key,status text not null,birthday date,
        deleted_at timestamptz,suspended_at timestamptz,is_synthetic_user boolean not null default false);
      create table public.legal_policy_versions(id uuid primary key,status text,required boolean,locale text);
      create table public.user_legal_consents(user_id uuid,policy_id uuid,revoked_at timestamptz);`);
    await observer.query(legalDefinition); await observer.query(sql);
    await observer.query("insert into public.legal_policy_versions values($1,'current',true,'en')", [uid(100)]);
    await test('Fresh candidate is disabled, unapproved and has no consent or spending history', async () => {
      const p = (await observer.query('select * from translation_private.policy')).rows[0];
      assert.equal(p.enabled, false); assert.equal(p.member_processing_approved, false);
      assert.equal(p.language_quality_approved, false); assert.equal(p.member_daily_limit, 0); assert.equal(p.app_daily_limit, 0);
      assert.deepEqual(await counters(), { app: 0, members: 0, events: 0 });
    }, false);

    for (const commit of [true, false]) await test('Concurrent first grants / holder ' + (commit ? 'commit' : 'rollback'), async () => {
      await begin(a, 'authenticated'); const first = await decide(a);
      await begin(b, 'authenticated'); pending = attempt(decide(b)); await waiting('first consent decision');
      assert.equal((await counters()).events, 0);
      await a.query(commit ? 'commit' : 'rollback'); const reply = (await finish()).value;
      assert.equal(reply.granted, true); assert.equal((await counters()).events, 1);
      if (commit) assert.deepEqual(reply, first); else assert.notEqual(reply.id, first.id);
      await noSpending();
    });
    await test('Concurrent revocations keep one revocation receipt and prevent subsequent spending', async () => {
      const accepted = await grant();
      await begin(a, 'authenticated'); const first = await decide(a, false);
      await begin(b, 'authenticated'); pending = attempt(decide(b, false)); await waiting('duplicate revocation');
      await a.query('commit'); assert.deepEqual((await finish()).value, first);
      assert.notEqual(first.id, accepted.id); assert.equal((await counters()).events, 2);
      assert.equal(await spend(), false); await noSpending();
    });
    await test('Revocation queued after a first grant is not overwritten by that earlier grant', async () => {
      await begin(a, 'authenticated'); await decide(a);
      await begin(b, 'authenticated'); pending = attempt(decide(b, false)); await waiting('grant then revoke');
      await a.query('commit'); assert.equal((await finish()).value.granted, false);
      assert.equal((await consent()).granted, false); assert.equal((await counters()).events, 2);
      assert.equal(await spend(), false);
    });
    await test('A separately explicit grant after a queued revocation gets a new receipt, never reuses the old grant', async () => {
      const first = await grant(); await begin(a, 'authenticated'); const revoked = await decide(a, false);
      await begin(b, 'authenticated'); pending = attempt(decide(b)); await waiting('explicit grant after revoke');
      await a.query('commit'); const last = (await finish()).value;
      assert.equal(last.granted, true); assert.notEqual(last.id, first.id); assert.notEqual(last.id, revoked.id);
      assert.equal((await counters()).events, 3);
    });
    await test('The tenth hourly grant is idempotent under contention and an eleventh distinct grant is denied', async () => {
      for (let index = 0; index < 9; index++) { await grant(); await grant(a, actors[0], false); }
      await begin(a, 'authenticated'); const tenth = await decide(a);
      await begin(b, 'authenticated'); pending = attempt(decide(b)); await waiting('last grant rate slot');
      await a.query('commit'); assert.deepEqual((await finish()).value, tenth);
      await grant(a, actors[0], false);
      await assert.rejects(grant(), { code: 'PT429', message: 'CONSENT_RATE_LIMITED' });
      assert.equal((await counters()).events, 20); assert.equal((await consent()).granted, false); await noSpending();
    });

    for (const scope of ['member', 'application']) for (const commit of [true, false])
      await test(`Competing last ${scope} slot / holder ${commit ? 'commit' : 'rollback'}`, async () => {
        await grant(); await grant(a, actors[1]);
        await observer.query('update translation_private.policy set member_daily_limit=$1,app_daily_limit=$2',
          scope === 'member' ? [1, 10] : [10, 1]);
        const secondActor = scope === 'member' ? actors[0] : actors[1];
        await begin(a); assert.equal(await debit(a), true);
        await begin(b, 'service_role', secondActor); pending = attempt(debit(b, secondActor)); await waiting(scope + ' final slot');
        await noSpending(); await a.query(commit ? 'commit' : 'rollback');
        assert.equal((await finish()).value, !commit);
        const state = await counters(); assert.equal(state.app, 1); assert.equal(state.members, 1);
      });

    for (const commit of [true, false]) await test('Pending consent revocation / ' + (commit ? 'commit' : 'rollback'), async () => {
      await grant(); await begin(a, 'authenticated'); await decide(a, false);
      await begin(b); pending = attempt(debit(b)); await waiting('revoke before budget');
      await a.query(commit ? 'commit' : 'rollback'); assert.equal((await finish()).value, !commit);
      assert.equal((await counters()).app, commit ? 0 : 1);
    });
    const mutations = [
      ['disabled policy', 'update translation_private.policy set enabled=false'],
      ['rotated policy', "update translation_private.policy set version='synthetic-concurrency-v2'"],
      ['suspended profile', `update public.profiles set status='suspended' where user_id='${actors[0]}'`],
      ['underage profile', `update public.profiles set birthday=current_date-interval '17 years' where user_id='${actors[0]}'`],
      ['deleted profile', `delete from public.profiles where user_id='${actors[0]}'`],
    ];
    for (const [name, mutation] of mutations) for (const commit of [true, false])
      await test(`Pending ${name} / ${commit ? 'commit' : 'rollback'}`, async () => {
        await grant(); await a.query('begin'); await a.query(mutation);
        await begin(b); pending = attempt(debit(b)); await waiting(name + ' before budget');
        await a.query(commit ? 'commit' : 'rollback'); assert.equal((await finish()).value, !commit);
        const state = await counters(); assert.equal(state.app, commit ? 0 : 1); assert.equal(state.members, state.app);
      });
    for (const target of ['consent', 'policy']) await test('Debit first, then ' + target + ' revocation: one prior attempt, no later reuse', async () => {
      await grant(); await begin(a); assert.equal(await debit(a), true);
      if (target === 'consent') { await begin(b, 'authenticated'); pending = attempt(decide(b, false)); }
      else { await b.query('begin'); pending = attempt(b.query('update translation_private.policy set enabled=false')); }
      await waiting('debit before ' + target + ' revocation'); await a.query('commit'); await finish();
      assert.equal((await counters()).app, 1); assert.equal(await spend(), false);
      assert.equal((await counters()).app, 1);
    });

    for (const operation of ['consent', 'budget']) for (const cancel of [true, false])
      await test(`${operation} waiter ${cancel ? 'cancelled' : 'lock timed out'} leaves no partial write`, async () => {
        if (operation === 'budget') {
          await grant(); await begin(a); await debit(a); await begin(b); pending = attempt(debit(b));
        } else {
          await begin(a, 'authenticated'); await decide(a); await begin(b, 'authenticated'); pending = attempt(decide(b));
        }
        await waiting(operation + (cancel ? ' cancellation' : ' timeout'));
        if (cancel) assert.equal((await observer.query('select pg_cancel_backend($1) cancelled', [b.processID])).rows[0].cancelled, true);
        await finish(cancel ? '57014' : '55P03'); await a.query('rollback');
        await noSpending(); assert.equal((await counters()).events, operation === 'budget' ? 1 : 0);
      });
    await test('Disconnecting the uncommitted budget holder rolls it back and releases the waiting last slot', async () => {
      await grant(); await observer.query('update translation_private.policy set member_daily_limit=1,app_daily_limit=1');
      const holder = await connect(); await begin(holder); assert.equal(await debit(holder), true);
      await begin(b); pending = attempt(debit(b)); await waiting('holder disconnect', holder);
      await end(holder); assert.equal((await finish()).value, true);
      const state = await counters(); assert.equal(state.app, 1); assert.equal(state.members, 1);
    });
    for (const scope of ['member', 'application']) await test('Eight independent requests do not overspend the ' + scope + ' limit', async () => {
      for (const actor of actors) await grant(a, actor);
      await observer.query('update translation_private.policy set member_daily_limit=$1,app_daily_limit=$2', scope === 'member' ? [1, 10] : [2, 5]);
      const workers = [];
      for (let index = 0; index < 8; index++) workers.push(await connect());
      assert.equal(new Set(workers.map(client => client.processID)).size, 8);
      // Queue all workers behind an observed real row lock, then release them together.
      await a.query('begin'); await a.query('select * from translation_private.policy for update');
      const calls = [];
      for (let index = 0; index < workers.length; index++) {
        const actor = scope === 'member' ? actors[0] : actors[index];
        await begin(workers[index], 'service_role', actor); calls.push(attempt(debit(workers[index], actor)));
        await waiting(scope + ' burst worker ' + index, a, workers[index], calls[index]);
      }
      await a.query('commit');
      let allowed = 0;
      // Each transaction must commit as soon as its query finishes, or it would hold the common quota lock.
      const completions = workers.map((worker, index) => calls[index].promise.then(async reply => {
        assert.ifError(reply.error); if (reply.value) allowed++;
        await worker.query('commit'); await end(worker);
      }));
      await Promise.all(completions);
      const expected = scope === 'member' ? 1 : 5, state = await counters();
      assert.equal(allowed, expected); assert.equal(state.app, expected); assert.equal(state.members, expected);
      (report.bursts ||= []).push({ scope, requests: workers.length, allowed, backendPids: workers.map(worker => worker.processID) });
    });
    complete = true;
  } catch (error) {
    report.error = { code: error.code, detail: error.message }; throw error;
  } finally {
    // Roll back holders before waiting for blocked statements; only clients created in this fixture are touched.
    for (const client of clients) {
      if (ended.has(client)) continue;
      if (observer && client !== observer) await observer.query('select pg_cancel_backend($1)', [client.processID]).catch(() => {});
    }
    if (a && !ended.has(a)) await a.query('rollback').catch(() => {});
    if (pending) await pending.promise;
    for (const client of clients) if (!ended.has(client)) {
      await client.query('rollback').catch(() => {}); await end(client).catch(() => {});
    }
    report.finishedAt = new Date().toISOString();
    report.status = complete && results.every(item => item.status === 'PASS') ? 'LOCAL_POSTGRES_CONCURRENCY_PASS' : 'LOCAL_POSTGRES_CONCURRENCY_FAIL';
    report.passedGroups = results.filter(item => item.status === 'PASS').length; report.totalGroups = results.length;
    report.clientsClosed = clients.every(client => ended.has(client));
    report.sources = [sqlPath, legalPath, launcherPath, 'scripts/member-translation-concurrency-check.cjs']
      .map(file => ({ path: file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
    report.existingLegalFunctionSha256 = hash(legalDefinition);
    report.limits = ['Independent PostgreSQL sessions are tested, but this is not hosted Supabase, GoTrue, PostgREST or full-schema acceptance.',
      'Auth roles and adult profiles are explicit local fixtures. No real account, admin role, consent, translation or provider request is created.',
      'Application attempt counters do not prove external provider quotas, charges or automatic retries.',
      'A committed debit is not a reusable permission to dispatch: the existing server boundary must recheck current access and consent.',
      'Cleanup is recorded separately by the existing isolated-cluster launcher. Nothing is applied to staging or production.'];
    report.documentation = ['https://www.postgresql.org/docs/17/explicit-locking.html',
      'https://www.postgresql.org/docs/17/transaction-iso.html', 'https://www.postgresql.org/docs/17/runtime-config-client.html'];
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    fs.writeFileSync(opt.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
}
main().then(() => console.log(JSON.stringify({ status: report.status, groups: results.length, observedLocks: locks.length })))
  .catch(error => { console.error(JSON.stringify({ status: report.status || 'FAILED', code: error.code, error: error.message })); process.exitCode = 1; });
