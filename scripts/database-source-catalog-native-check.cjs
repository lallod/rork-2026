const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { Client } = require('pg');
const { options } = require('./admin-language-draft-concurrency-check.cjs');
const { load, id, sha } = require('./admin-language-workflow-fixture.cjs');
const { setup, seeds } = require('./database-source-catalog-check.cjs');
const { FOOTPRINT_SQL } = require('./admin-language-delivery-bundle.cjs');
const ROOT = path.resolve(__dirname, '..');
const FILE = 'supabase/candidates/c02-language-drafts/sourceCatalog.ts';
const scope = { environment: 'local-fixture', project: 'native-source-catalog', sourceLocale: 'en-US' };
const tables = ['catalog_versions', 'registry', 'drafts', 'revisions', 'receipts', 'create_intents'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function attempt(work) {
  const state = { settled: false };
  state.promise = work.then(value => { state.settled = true; return { value }; }, error => { state.settled = true; return { error }; });
  return state;
}
async function main() {
  const opt = options(process.argv.slice(2));
  const report = { task: 'C02', mode: 'Disposable loopback PostgreSQL, separate TCP sessions, synthetic master data. No live Supabase, Auth or administrator.',
    liveDatabase: false, activation: false, startedAt: new Date().toISOString(), checks: [], races: [] };
  const clients = [], gates = [], pending = [];
  const api = load(FILE).createDatabaseSourcePreparation;
  const run = work => { const state = attempt(work); pending.push(state); return state; };
  const connect = async () => {
    const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'postgres', database: 'postgres', password: opt.password,
      ssl: false, connectionTimeoutMillis: 5000, query_timeout: 20000, application_name: 'c02-source-isolated-' + opt.run,
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000' });
    client.on('error', () => {}); await client.connect(); clients.push(client); return client;
  };
  const query = client => (sql, parameters = []) => client.query(sql, parameters);
  function paused(client, predicate) {
    let announce, release, armed = false;
    const entered = new Promise(resolve => { announce = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    gates.push(release);
    return { entered, release, arm: () => { armed = true; }, candidate: api(async (sql, parameters = []) => {
      const result = await client.query(sql, parameters);
      if (armed && predicate(sql)) { armed = false; announce(); await held; }
      return result;
    }, scope) };
  }
  let observer, a, b, baseline, schema, fatal;
  const snapshot = async () => {
    const data = {};
    for (const table of tables) data[table] = (await observer.query(`select to_jsonb(t) as value from language_private.${table} t order by to_jsonb(t)::text collate "C"`)).rows;
    for (const table of ['profiles', 'admin_actions', 'profile_option_groups', 'profile_options', 'app_content_blocks']) {
      data[table] = (await observer.query(`select to_jsonb(t) as value from public.${table} t order by to_jsonb(t)::text collate "C"`)).rows;
    }
    return data;
  };
  const assertIdle = async client => {
    const state = (await observer.query("select state,xact_start from pg_stat_activity where pid=$1", [client.processID])).rows[0];
    assert.equal(state?.state, 'idle'); assert.equal(state.xact_start, null);
    assert.equal((await observer.query('select count(*)::int n from pg_locks where pid=$1 and locktype=\'relation\'', [client.processID])).rows[0].n, 0);
  };
  const blocked = async (name, holder, waiter, state) => {
    let blockers = [];
    for (let i = 0; i < 80; i++) {
      blockers = (await observer.query('select pg_blocking_pids($1) ids', [waiter.processID])).rows[0].ids;
      if (blockers.includes(holder.processID) || state.settled) break;
      await sleep(20);
    }
    assert.notEqual(holder.processID, waiter.processID);
    assert.ok(blockers.includes(holder.processID), name + ': real lock contention required'); assert.equal(state.settled, false);
    report.races.push({ name, holderPid: holder.processID, waiterPid: waiter.processID, observedBlockers: blockers });
  };
  const entered = async gate => {
    let timer;
    try { await Promise.race([gate.entered, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test pause not reached')), 6000); })]); }
    finally { clearTimeout(timer); }
  };
  const finish = async state => { const result = await state.promise; assert.ifError(result.error); return result.value; };
  const check = async (name, fn) => {
    const started = Date.now();
    try { await fn(); report.checks.push({ name, status: 'PASS', ms: Date.now() - started }); console.log('PASS ' + name); }
    catch (error) { report.checks.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
  };
  try {
    observer = await connect(); a = await connect(); b = await connect();
    await check('Fresh password-protected local PostgreSQL with three independent TCP sessions and exact disposable identity', async () => {
      const actual = (await observer.query(`select current_setting('data_directory') as data,current_setting('cluster_name') as cluster,
        current_setting('listen_addresses') as listen,current_setting('server_version') as version,host(inet_server_addr()) as host,
        current_setting('port')::int as port,current_database() as database,current_user as actor`)).rows[0];
      assert.equal(path.resolve(actual.data), opt.data); assert.equal(actual.cluster, 'c02_' + opt.run);
      assert.equal(actual.listen, '127.0.0.1'); assert.equal(actual.host, '127.0.0.1'); assert.equal(actual.port, opt.port);
      assert.equal(actual.database, 'postgres'); assert.equal(actual.actor, 'postgres');
      assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth','language_private')")).rows[0].n, 0);
      report.server = { version: actual.version, host: actual.host, port: actual.port, runId: opt.run, backendPids: clients.map(c => c.processID) };
      assert.equal(new Set(report.server.backendPids).size, 3);
    });
    await observer.query(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());`);
    for (const file of ['schema.sql', 'read.sql']) await observer.query(fs.readFileSync(path.join(ROOT, 'supabase/candidates/c02-language-drafts', file), 'utf8'));
    await setup({ exec: sql => observer.query(sql), query: query(observer) });
    for (const [index, seed] of seeds.entries()) {
      await observer.query('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5)',
        [id(20 + index), seed.locale, seed.catalogHash, seed.mappingHash, seed.entries]);
      await observer.query('insert into language_private.registry values($1,$2,false)', [seed.locale, id(20 + index)]);
    }
    // Existing history is synthetic and contains no application administrator.
    await observer.query('begin');
    await observer.query('insert into language_private.drafts(id,catalog_id,created_by,revision) values($1,$2,$3,1)', [id(30), id(20), id(40)]);
    await observer.query("insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id) values($1,1,'draft',$2,$3,$4)",
      [id(30), { prior: 'Preserve existing revision' }, 'd'.repeat(64), id(40)]);
    await observer.query('insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result) values($1,$2,$3,$2,$4)',
      [id(40), id(41), 'e'.repeat(64), { keep: true }]);
    await observer.query('insert into language_private.create_intents values($1,$2,$3)', [id(40), 'e'.repeat(64), id(41)]);
    await observer.query('commit');
    baseline = await snapshot(); schema = (await observer.query(FOOTPRINT_SQL)).rows[0].value;
    await check('Read-only source capture and rollback-only registration preserve native database and existing history', async () => {
      const candidate = api(query(a), scope), prepared = await candidate.prepare(seeds), result = await candidate.rehearse(prepared);
      assert.equal(result.registration, 'rolled-back'); assert.equal(result.locales.length, 2);
      assert.deepEqual(await snapshot(), baseline); await assertIdle(a);
    });
    await check('Native read-only transaction rejects an accidental source write and fully exits transaction', async () => {
      const candidate = api(async (sql, parameters = []) => {
        if (/^select to_char/.test(sql)) await a.query("update public.profile_option_groups set label='Must not persist'");
        return a.query(sql, parameters);
      }, scope);
      await assert.rejects(candidate.prepare(seeds), error => error.code === '25006');
      assert.deepEqual(await snapshot(), baseline); await assertIdle(a);
    });
    await check('A concurrent three-table commit cannot mix old groups with new options/content in one source snapshot', async () => {
      const gate = paused(a, sql => /^select id,slug,label/.test(sql)); gate.arm();
      const pendingCapture = run(gate.candidate.prepare(seeds)); await entered(gate);
      await b.query('begin');
      await b.query("update public.profile_option_groups set label='New group' where id=$1", [id(1)]);
      await b.query("update public.profile_options set label='New option' where id=$1", [id(3)]);
      await b.query("update public.app_content_blocks set title='New content' where id=$1", [id(5)]);
      await b.query('commit'); gate.release();
      const value = await finish(pendingCapture);
      assert.equal(value.sources.profileChoices.groups[0].label, 'Occupation');
      assert.equal(value.sources.profileChoices.options[0].label, 'Engineer');
      assert.equal(value.sources.appContent.blocks[0].title, 'Help');
      await assert.rejects(gate.candidate.rehearse(value), /changed/);
      await b.query('begin');
      await b.query("update public.profile_option_groups set label='Occupation' where id=$1", [id(1)]);
      await b.query("update public.profile_options set label='Engineer' where id=$1", [id(3)]);
      await b.query("update public.app_content_blocks set title='Help' where id=$1", [id(5)]);
      await b.query('commit'); assert.deepEqual(await snapshot(), baseline);
    });
    for (const [name, sql, args] of [
      ['group edits', "update public.profile_option_groups set label='Concurrent' where id=$1", [id(1)]],
      ['option insertion', "insert into public.profile_options values($1,'occupation','new','New',array[]::text[],true,0,'{}')", [id(80)]],
      ['content deletion', 'delete from public.app_content_blocks where id=$1', [id(5)]],
      ['registry activation', "update language_private.registry set draft_enabled=true where locale='en-US'", []],
      ['catalog insertion', 'insert into language_private.catalog_versions(locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4)', ['en-US', 'f'.repeat(64), 'f'.repeat(64), {}]],
    ]) await check('Registration holds ' + name + ' until rollback without exposing partial catalogs', async () => {
      const gate = paused(a, sql => /^insert into language_private.catalog_versions/.test(sql));
      const value = await gate.candidate.prepare(seeds); gate.arm();
      const rehearsal = run(gate.candidate.rehearse(value)); await entered(gate);
      await b.query('begin'); const writer = run(b.query(sql, args));
      await blocked(name, a, b, writer);
      assert.deepEqual(await snapshot(), baseline);
      gate.release(); assert.equal((await finish(rehearsal)).registration, 'rolled-back');
      await finish(writer); await b.query('rollback');
      assert.deepEqual(await snapshot(), baseline); await assertIdle(a); await assertIdle(b);
    });
    await check('Two independent registration rehearsals serialize and both roll back without duplicates', async () => {
      const gate = paused(a, sql => /^insert into language_private.catalog_versions/.test(sql));
      const second = api(query(b), scope), one = await gate.candidate.prepare(seeds), two = await second.prepare(seeds);
      gate.arm(); const firstRun = run(gate.candidate.rehearse(one)); await entered(gate);
      const secondRun = run(second.rehearse(two)); await blocked('two catalog rehearsals', a, b, secondRun);
      gate.release(); await finish(firstRun); await finish(secondRun);
      assert.deepEqual(await snapshot(), baseline); await assertIdle(a); await assertIdle(b);
    });
    for (const mode of ['source', 'registry']) await check('Commit while waiting for ' + mode + ' lock is seen before registration, not hidden by an old snapshot', async () => {
      const candidate = api(query(a), scope), value = await candidate.prepare(seeds);
      await b.query('begin');
      if (mode === 'source') await b.query("update public.profile_options set label='Committed while waiting' where id=$1", [id(3)]);
      else await b.query("update language_private.registry set draft_enabled=true where locale='en-US'");
      const rehearsal = run(candidate.rehearse(value)); await blocked(mode + ' commit before snapshot', b, a, rehearsal);
      await b.query('commit'); const result = await rehearsal.promise;
      assert.match(result.error?.message || '', mode === 'source' ? /changed/ : /active/);
      await assertIdle(a);
      if (mode === 'source') await b.query("update public.profile_options set label='Engineer' where id=$1", [id(3)]);
      else await b.query("update language_private.registry set draft_enabled=false where locale='en-US'");
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Native lock timeout fails closed and releases all locks; same clean connection can be prepared again', async () => {
      const candidate = api(query(a), scope), value = await candidate.prepare(seeds);
      await b.query('begin'); await b.query("update public.profile_options set label='Held' where id=$1", [id(3)]);
      const work = run(candidate.rehearse(value)); await blocked('lock timeout', b, a, work);
      const result = await work.promise; assert.equal(result.error?.code, '55P03');
      await b.query('rollback'); await assertIdle(a);
      await candidate.rehearse(await candidate.prepare(seeds)); assert.deepEqual(await snapshot(), baseline);
    });
    await check('Native query cancellation after an insert rolls back partial registration', async () => {
      let sleeping, armed = false; const reached = new Promise(resolve => { sleeping = resolve; });
      const candidate = api(async (sql, parameters = []) => {
        const result = await a.query(sql, parameters);
        if (armed && /^insert into language_private.catalog_versions/.test(sql)) { armed = false; sleeping(); await a.query('select pg_sleep(12)'); }
        return result;
      }, scope);
      const value = await candidate.prepare(seeds); armed = true;
      const work = run(candidate.rehearse(value)); await reached;
      let ready = false;
      for (let i = 0; i < 60; i++) {
        ready = (await observer.query("select wait_event='PgSleep' ready from pg_stat_activity where pid=$1", [a.processID])).rows[0]?.ready;
        if (ready) break; await sleep(20);
      }
      assert.equal(ready, true);
      assert.equal((await observer.query('select pg_cancel_backend($1) canceled', [a.processID])).rows[0].canceled, true);
      assert.equal((await work.promise).error?.code, '57014');
      assert.deepEqual(await snapshot(), baseline); await assertIdle(a);
    });
    await check('Terminating only the disposable test backend after an insert leaves no persistent catalog and quarantines its wrapper', async () => {
      const doomed = await connect(), gate = paused(doomed, sql => /^insert into language_private.catalog_versions/.test(sql));
      const value = await gate.candidate.prepare(seeds); gate.arm();
      const work = run(gate.candidate.rehearse(value)); await entered(gate);
      const live = (await observer.query('select application_name from pg_stat_activity where pid=$1', [doomed.processID])).rows[0];
      assert.equal(live.application_name, 'c02-source-isolated-' + opt.run);
      assert.equal((await observer.query('select pg_terminate_backend($1) terminated', [doomed.processID])).rows[0].terminated, true);
      gate.release(); assert.match((await work.promise).error?.message || '', /Rollback unconfirmed/);
      await assert.rejects(gate.candidate.prepare(seeds), /discarded/);
      await b.query('begin'); await b.query("update public.profile_options set label='Locks released' where id=$1", [id(3)]); await b.query('rollback');
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Existing definitions, private history and source rows are identical; no application admin or live activation exists', async () => {
      assert.deepEqual(await snapshot(), baseline); assert.deepEqual((await observer.query(FOOTPRINT_SQL)).rows[0].value, schema);
      assert.equal((await observer.query("select count(*)::int n from public.profiles where role='super_admin'")).rows[0].n, 0);
      assert.equal((await observer.query('select count(*)::int n from language_private.registry where draft_enabled')).rows[0].n, 0);
      await assertIdle(a); await assertIdle(b);
    });
  } catch (error) { fatal = error; report.error = { code: error.code, detail: error.message }; }
  finally {
    for (const release of gates) release();
    for (const client of clients) await client.query('rollback').catch(() => {});
    await Promise.all(pending.map(state => state.promise));
    for (const client of clients) await client.end().catch(() => {});
    report.finishedAt = new Date().toISOString(); report.passed = !fatal && report.checks.length > 0;
    report.sources = [FILE, 'scripts/database-source-catalog-native-check.cjs', 'scripts/database-source-catalog-check.cjs',
      'scripts/admin-language-draft-concurrency-check.ps1', 'scripts/admin-language-draft-concurrency-check.cjs',
      'supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
      'packages/shared/src/databaseTextDraft.ts', 'packages/shared/src/profileChoiceReview.ts', 'packages/shared/src/appContentReview.ts']
      .map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
    fs.mkdirSync(path.dirname(opt.out), { recursive: true }); fs.writeFileSync(opt.out, JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify({ passed: report.passed, groups: report.checks.length, observedLockRaces: report.races.length, error: report.error }));
  if (fatal) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
