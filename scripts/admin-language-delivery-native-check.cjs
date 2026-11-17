const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { Client } = require('pg');
const { options } = require('./admin-language-draft-concurrency-check.cjs');
const { ROOT, BASELINE, INSTALLED_GUARD, TARGET, FIXTURE_SQL, footprint, buildBundle, hash } = require('./admin-language-delivery-bundle.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const opt = options(process.argv.slice(2)), bundle = await buildBundle();
  const body = bundle.files.get('database/upgrade-disabled.body.sql').toString('utf8');
  const report = { task: 'C02', liveDatabase: false, installation: false, activation: false,
    scope: 'Disposable password-protected loopback PostgreSQL, simulated claims and separate TCP sessions.',
    sourceSha256: bundle.manifest.sourceSha256, manifestSha256: hash(JSON.stringify(bundle.manifest, null, 2) + '\n'), checks: [], races: [] };
  const clients = [], pending = [];
  async function connect() {
    const client = new Client({ host: '127.0.0.1', port: opt.port, database: 'postgres', user: 'postgres',
      password: opt.password, ssl: false, connectionTimeoutMillis: 5000, query_timeout: 20000,
      options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000', application_name: 'c02-upgrade-' + opt.run });
    client.on('error', () => {}); await client.connect(); clients.push(client);
    await client.query('set search_path=pg_catalog,public');
    await client.query("select set_config('kurdlove.c02.target_ref',$1,false)", [TARGET]);
    return client;
  }
  const start = promise => {
    const item = { settled: false }; item.promise = promise.then(value => { item.settled = true; return { value }; },
      error => { item.settled = true; return { error }; }); pending.push(item); return item;
  };
  async function check(name, work) {
    try { await work(); report.checks.push({ name, passed: true }); console.log('PASS ' + name); }
    catch (error) { report.checks.push({ name, passed: false, code: error.code, message: error.message }); throw error; }
  }
  let observer, a, b, initialSchema, initialData;
  async function data() {
    const result = {};
    for (const table of ['catalog_versions','registry','drafts','revisions','receipts','create_intents']) {
      result[table] = (await observer.query(`select to_jsonb(t)-'review_evidence' value from language_private.${table} t order by (to_jsonb(t)-'review_evidence')::text collate "C"`)).rows;
    }
    result.audit = (await observer.query('select to_jsonb(t) value from public.admin_actions t order by id')).rows;
    result.profiles = (await observer.query('select to_jsonb(t) value from public.profiles t order by user_id')).rows;
    return result;
  }
  async function unchanged() { assert.deepEqual(await footprint(observer), initialSchema); assert.deepEqual(await data(), initialData); }
  async function blocked(name, holder, waiter, item) {
    let blockers = [];
    for (let n = 0; n < 80; n++) {
      blockers = (await observer.query('select pg_blocking_pids($1) ids', [waiter.processID])).rows[0].ids;
      if (blockers.includes(holder.processID) || item.settled) break;
      await pause(20);
    }
    assert.ok(blockers.includes(holder.processID)); assert.equal(item.settled, false);
    report.races.push({ name, holderPid: holder.processID, waiterPid: waiter.processID, blockers });
  }
  try {
    observer = await connect(); a = await connect(); b = await connect();
    await check('Exact disposable loopback identity and three distinct sessions', async () => {
      const row = (await observer.query(`select current_setting('data_directory') data,current_setting('cluster_name') cluster,
        current_setting('listen_addresses') listen,current_setting('server_version') version,
        host(inet_server_addr()) host,current_setting('port')::int port,current_database() db,current_user actor`)).rows[0];
      assert.equal(path.resolve(row.data), opt.data); assert.equal(row.cluster, 'c02_' + opt.run);
      assert.equal(row.listen, '127.0.0.1'); assert.equal(row.host, '127.0.0.1'); assert.equal(row.port, opt.port);
      assert.equal(row.db, 'postgres'); assert.equal(row.actor, 'postgres');
      assert.equal(new Set(clients.map(c => c.processID)).size, 3);
      assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth','language_private')")).rows[0].n, 0);
      report.server = { version: row.version, host: row.host, port: row.port, runId: opt.run };
    });
    await observer.query(FIXTURE_SQL);
    await observer.query(fs.readFileSync(path.join(ROOT, BASELINE), 'utf8'));
    await observer.query(fs.readFileSync(path.join(ROOT, INSTALLED_GUARD), 'utf8'));
    await check('Portable candidate matches native installed baseline exactly', async () => {
      assert.deepEqual(await footprint(observer), JSON.parse(bundle.files.get('database/baseline-footprint.json')));
    });
    await observer.query(`insert into public.profiles values('${id(1)}','super_admin','active',null,false);
      insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries)
      values('${id(2)}','ckb-IQ','${'a'.repeat(64)}','${'b'.repeat(64)}','{}');
      insert into language_private.registry values('ckb-IQ','${id(2)}',false);
      begin;
      insert into language_private.drafts(id,catalog_id,created_by,revision) values('${id(3)}','${id(2)}','${id(1)}',2);
      insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id) values
      ('${id(3)}',1,'draft','{"test:comment":"retain history"}','${'c'.repeat(64)}','${id(1)}'),
      ('${id(3)}',2,'archived','{"test:comment":"retain history"}','${'c'.repeat(64)}','${id(1)}');
      insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result)
      values('${id(1)}','${id(4)}','${'d'.repeat(64)}','${id(4)}','{"test":"retained"}');
      insert into language_private.create_intents values('${id(1)}','${'d'.repeat(64)}','${id(4)}');
      insert into public.admin_actions(admin_id,action) values('${id(1)}','language_draft.archive'); commit;`);
    initialSchema = await footprint(observer); initialData = await data();
    await check('A reader blocks upgrade, bounded lock timeout leaves no partial DDL', async () => {
      await b.query('begin'); await b.query('select * from language_private.registry');
      await a.query('begin'); const item = start(a.query(body));
      await blocked('reader-versus-upgrade', b, a, item);
      assert.equal((await item.promise).error?.code, '55P03');
      await a.query('rollback'); await b.query('rollback'); await unchanged();
    });
    await check('Failure after all DDL rolls back new objects and preserves archived history', async () => {
      await a.query('begin'); await a.query(body);
      assert.equal((await observer.query("select to_regnamespace('language_release_private') is null absent")).rows[0].absent, true);
      await assert.rejects(() => a.query("do $$ begin raise exception 'injected'; end $$;"), /injected/);
      await a.query('rollback'); await unchanged();
    });
    await check('A competing registry writer waits until upgrade rollback', async () => {
      await a.query('begin'); await a.query(body); await b.query('begin');
      const item = start(b.query('update language_private.registry set draft_enabled=true'));
      await blocked('upgrade-versus-writer', a, b, item);
      await a.query('rollback'); assert.ifError((await item.promise).error);
      await b.query('rollback'); await unchanged();
    });
    await check('Disconnected upgrader automatically rolls back all DDL and releases locks', async () => {
      const dropped = await connect(); await dropped.query('begin'); await dropped.query(body);
      assert.equal((await observer.query('select pg_terminate_backend($1) terminated', [dropped.processID])).rows[0].terminated, true);
      await dropped.end().catch(() => {});
      await unchanged();
    });
    await check('Concurrent upgrade cannot install twice; committed result preserves every prior row', async () => {
      await a.query('begin'); await a.query(body); await b.query('begin');
      const item = start(b.query(body)); await blocked('upgrade-versus-upgrade', a, b, item);
      await a.query('commit'); assert.match((await item.promise).error?.message || '', /C02_BASELINE_DRIFT|C02_DELIVERY_ALREADY_PRESENT/);
      await b.query('rollback'); assert.deepEqual(await data(), initialData);
    });
    await check('Approved password guard, closed RPCs and empty disabled release state survive commit', async () => {
      const after = await footprint(observer);
      const guard = after.functions.find(f => f.name === 'language_private.require_admin');
      const previousGuard = initialSchema.functions.find(f => f.name === 'language_private.require_admin');
      assert.equal(guard.definition, previousGuard.definition); assert.equal(guard.owner, previousGuard.owner);
      for (const row of after.functions) {
        const prior = initialSchema.functions.find(f => f.name === row.name);
        const expectedAcl = ['language_private.require_admin','language_private.digest'].includes(row.name)
          ? prior.acl.replace(/}$/, ',language_release_executor=X/postgres}') : prior.acl;
        assert.equal(row.acl, expectedAcl, row.name);
      }
      const executor = (await observer.query("select rolcanlogin,rolsuper,rolinherit,rolbypassrls from pg_roles where rolname='language_release_executor'")).rows[0];
      assert.ok(Object.values(executor).every(value => value === false));
      assert.equal((await observer.query("select count(*)::int n from pg_auth_members where roleid=(select oid from pg_roles where rolname='language_release_executor')")).rows[0].n, 0);
      for (const kind of ['command','read']) for (const role of ['anon','authenticated','service_role'])
        assert.equal((await observer.query("select has_function_privilege($1,$2,'execute') allowed", [role, `public.admin_language_draft_${kind}(jsonb)`])).rows[0].allowed, false);
      assert.equal((await observer.query('select count(*)::int n from language_release_private.scopes')).rows[0].n, 0);
      await observer.query('begin');
      await observer.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id(1), role: 'authenticated', aal: 'aal1' })]);
      assert.equal((await observer.query('select language_private.require_admin() actor')).rows[0].actor, id(1));
      await observer.query('rollback');
    });
    report.ok = true;
  } catch (error) { report.ok = false; report.failure = { code: error.code, message: error.message }; }
  finally {
    for (const client of clients) { try { await client.query('rollback'); } catch {} }
    await Promise.all(pending.map(item => item.promise));
    for (const client of clients) await client.end().catch(() => {});
  }
  report.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(opt.out), { recursive: true });
  fs.writeFileSync(opt.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: report.ok, checks: report.checks.length, races: report.races.length, failure: report.failure }));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
