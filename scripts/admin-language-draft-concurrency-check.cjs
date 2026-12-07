const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const root = path.resolve(__dirname, '..');
const sourceFile = 'supabase/candidates/c02-language-drafts/schema.sql';
const source = fs.readFileSync(path.join(root, sourceFile), 'utf8');
const readFile = 'supabase/candidates/c02-language-drafts/read.sql';
const initialFile = 'supabase/migrations/202606260001_initial_platform.sql';
const auditFile = 'supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
const syntheticFile = 'supabase/migrations/202606290001_synthetic_user_metadata.sql';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = id(1);
const results = [], races = [];
const report = { scope: 'Disposable loopback PostgreSQL with separate TCP sessions and local claim fixtures. Not live Supabase/Auth.',
  startedAt: new Date().toISOString(), results, races };
function options(argv) {
  assert.equal(argv.length, 8, 'Only --port, --data, --run and --out are supported');
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    assert.ok(['--port', '--data', '--run', '--out'].includes(argv[i]));
    assert.equal(args[argv[i]], undefined); args[argv[i]] = argv[i + 1];
  }
  assert.match(args['--port'], /^\d+$/);
  const port = Number(args['--port']); assert.ok(port > 1024 && port <= 65535);
  assert.match(args['--run'], /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  const data = path.resolve(args['--data']);
  assert.equal(data, path.join(root, 'tmp/c02-language-draft-postgres', args['--run'], 'cluster'));
  assert.equal(fs.realpathSync(data), data);
  const out = path.resolve(args['--out']); assert.ok(out.startsWith(root + path.sep)); assert.ok(!fs.existsSync(out));
  const password = process.env.C02_LOCAL_POSTGRES_PASSWORD;
  assert.ok(typeof password === 'string' && password.length >= 40, 'Ephemeral local password is required');
  return { port, data, out, run: args['--run'], password };
}
function block(file, start, end) {
  const text = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
  const from = text.indexOf(start), to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `Missing dependency block: ${start}`);
  return text.slice(from, to);
}
function attempt(promise) {
  const state = { settled: false };
  state.promise = promise.then(value => { state.settled = true; return { value }; },
    error => { state.settled = true; return { error }; });
  return state;
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const opt = options(process.argv.slice(2));
  report.runId = opt.run;
  const clients = [];
  const connect = async () => {
    const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'c02_test_owner', database: 'postgres',
      password: opt.password, ssl: false, connectionTimeoutMillis: 5000, query_timeout: 20000,
      application_name: 'c02-isolated-' + opt.run, options: '-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000' });
    client.on('error', () => {});
    await client.connect(); clients.push(client); return client;
  };
  let observer, a, b, pending, completed = false;
  let sequence = 100;
  const catalog = createDraftCatalogBundle().locales.find(row => row.locale === 'ckb-IQ');
  const textId = Object.keys(catalog.entries).find(key => key.startsWith('runtime.'));
  const base = { locale: catalog.locale, catalogHash: catalog.catalogHash, mappingHash: catalog.mappingHash };
  const create = (value = 'First proposal') => ({ format: 'kurdlove.language-draft.v1', requestId: id(sequence++),
    operation: 'create', base, changes: [{ id: textId, field: 'comment', value }] });
  const edit = (saved, value) => ({ ...create(value), operation: 'edit', draftId: saved.result.draftId, expectedRevision: saved.result.revision });
  const write = async (client, payload) => (await client.query('select public.admin_language_draft_command($1::jsonb) as value', [JSON.stringify(payload)])).rows[0].value;
  const readQuery = async (client, payload) => (await client.query('select public.admin_language_draft_read($1::jsonb) as value', [JSON.stringify(payload)])).rows[0].value;
  const detail = draftId => ({ format:'kurdlove.language-draft-read.v1',operation:'read',draftId,revision:null,after:null,limit:10 });
  const begin = async client => {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: actor, role: 'authenticated', aal: 'aal2' })]);
    await client.query('set local role authenticated');
  };
  const save = async (client, payload) => {
    await begin(client);
    try { const value = await write(client, payload); await client.query('commit'); return value; }
    catch (error) { await client.query('rollback'); throw error; }
  };
  const counts = async () => (await observer.query(`select
    (select count(*)::int from language_private.drafts) heads,
    (select count(*)::int from language_private.revisions) revisions,
    (select count(*)::int from language_private.receipts) receipts,
    (select count(*)::int from public.admin_actions) audits,
    (select count(*)::int from language_private.create_intents) intents`)).rows[0];
  const expected = (heads = 1, revisions = heads, receipts = revisions, audits = revisions, intents = heads) => ({ heads, revisions, receipts, audits, intents });
  const waiting = async (name, holder = a, waiter = b, state = pending) => {
    let blockers = [];
    for (let i = 0; i < 60; i += 1) {
      blockers = (await observer.query('select pg_blocking_pids($1) as ids', [waiter.processID])).rows[0].ids;
      if (blockers.includes(holder.processID)) break;
      if (state.settled) break;
      await pause(20);
    }
    assert.notEqual(holder.processID, waiter.processID);
    assert.ok(blockers.includes(holder.processID), `${name}: must observe actual database lock contention`);
    assert.equal(state.settled, false);
    races.push({ name, holderPid: holder.processID, waiterPid: waiter.processID, observedBlockers: blockers });
  };
  const finish = async (code) => {
    const reply = await pending.promise;
    if (code) { assert.equal(reply.error?.code, code); await b.query('rollback'); }
    else { assert.ifError(reply.error); await b.query('commit'); }
    pending = null; return reply;
  };
  const reset = async () => {
    await a.query('rollback');
    if (pending) await pending.promise;
    await b.query('rollback'); pending = null;
    await observer.query(`truncate language_private.create_intents, language_private.receipts,
      language_private.revisions, language_private.drafts, public.admin_actions;
      update public.profiles set role='super_admin',status='active',deleted_at=null,is_synthetic_user=false;
      update language_private.registry set draft_enabled=true, catalog_id='${id(10)}';`);
  };
  const check = async (name, fn) => {
    const start = Date.now();
    try { await reset(); await fn(); results.push({ name, status: 'PASS', ms: Date.now() - start }); }
    catch (error) { results.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
    console.log('PASS ' + name);
  };
  try {
    observer = await connect(); a = await connect(); b = await connect();
    const identity = (await observer.query(`select current_setting('data_directory') as data,
      current_setting('cluster_name') as cluster, current_setting('listen_addresses') as listen,
      current_setting('server_version') as version, host(inet_server_addr()) as host,
      current_setting('port')::int as port, current_database() as database`)).rows[0];
    assert.equal(path.resolve(identity.data), opt.data); assert.equal(identity.cluster, 'c02_' + opt.run);
    assert.equal(identity.listen, '127.0.0.1'); assert.equal(identity.host, '127.0.0.1'); assert.equal(identity.port, opt.port);
    assert.equal(identity.database, 'postgres');
    assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth','language_private')")).rows[0].n, 0);
    report.server = { version: identity.version, host: identity.host, port: identity.port, independentBackendPids: clients.map(c => c.processID) };
    assert.equal(new Set(report.server.independentBackendPids).size, 3);
    await observer.query(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
    await observer.query(block(initialFile, 'do $$', 'do $$\nbegin\n  create type public.moderation_status'));
    await observer.query(block(initialFile, 'create table if not exists public.profiles (', 'create table if not exists public.user_locations ('));
    await observer.query(block(initialFile, 'create table if not exists public.admin_actions (', 'create or replace function public.touch_updated_at()'));
    await observer.query(block(syntheticFile, 'alter table public.profiles', '\n\n'));
    await observer.query(block(auditFile, 'create or replace function public.is_active_admin_profile(', 'create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await observer.query(block(auditFile, 'create or replace function public.guard_admin_action_active_admin()', 'create or replace function public.guard_moderation_status_event_admin_actor()'));
    await observer.query(`insert into auth.users values('${actor}');
      insert into public.profiles(user_id,role,status) values('${actor}','super_admin','active');
      alter table public.profiles enable row level security; alter table public.admin_actions enable row level security;`);
    await observer.query(source);
    await observer.query(fs.readFileSync(path.join(root,readFile),'utf8'));
    for (const [catalogId, catalogHash] of [[id(10), base.catalogHash], [id(11), 'f'.repeat(64)]]) {
      await observer.query('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [catalogId, base.locale, catalogHash, base.mappingHash, JSON.stringify(catalog.entries)]);
    }
    await observer.query('insert into language_private.registry values($1,$2,true)', [base.locale,id(10)]);
    await check('Candidate installs against repository enum/profile/audit definitions on PostgreSQL 16', async () => {
      assert.equal((await observer.query("select pg_typeof(role)::text as role,pg_typeof(status)::text as status from public.profiles")).rows[0].role, 'user_role');
      assert.equal((await save(a, create())).result.state, 'draft'); assert.deepEqual(await counts(), expected());
    });
    for (const mode of ['duplicate-commit','duplicate-rollback','alias-commit','alias-rollback','changed-key-conflict']) {
      await check(mode, async () => {
        const first = create(), second = { ...first, ...(mode.startsWith('alias') ? { requestId: id(sequence++) } : {}),
          ...(mode === 'changed-key-conflict' ? { changes: [{ ...first.changes[0], value: 'Changed retry' }] } : {}) };
        await begin(a); const written = await write(a, first); await begin(b); pending = attempt(write(b, second));
        await waiting(mode); assert.deepEqual(await counts(), expected(0));
        await a.query(mode.endsWith('rollback') ? 'rollback' : 'commit');
        const reply = await finish(mode === 'changed-key-conflict' ? 'PT409' : undefined);
        if (mode === 'changed-key-conflict') assert.equal(reply.error.message, 'IDEMPOTENCY_CONFLICT');
        else if (mode.endsWith('rollback')) {
          assert.equal(reply.value.replayed, false); assert.notEqual(reply.value.result.draftId, written.result.draftId);
          assert.equal(reply.value.originalRequestId, second.requestId);
        } else { assert.equal(reply.value.replayed, true); assert.deepEqual(reply.value.result, written.result); assert.equal(reply.value.originalRequestId, first.requestId); }
        assert.deepEqual(await counts(), expected(1,1,mode === 'alias-commit' ? 2 : 1));
      });
    }
    for (const mode of ['edit-conflict','edit-rollback','edit-exact-retry','archive-before-edit']) {
      await check(mode, async () => {
        const saved = await save(a, create());
        let first = edit(saved, 'First edit');
        if (mode === 'archive-before-edit') first = { format: first.format, requestId: first.requestId,
          operation: 'archive', draftId: saved.result.draftId, expectedRevision: 1, reason: 'Test archive' };
        const second = mode === 'edit-exact-retry' ? first : edit(saved, 'Second edit');
        await begin(a); const changed = await write(a, first); await begin(b); pending = attempt(write(b, second));
        await waiting(mode); assert.deepEqual(await counts(), expected());
        await a.query(mode === 'edit-rollback' ? 'rollback' : 'commit');
        const conflict = mode === 'edit-conflict' || mode === 'archive-before-edit';
        const reply = await finish(conflict ? 'PT409' : undefined);
        if (conflict) assert.equal(reply.error.message, 'REVISION_CONFLICT');
        else if (mode === 'edit-exact-retry') { assert.equal(reply.value.replayed, true); assert.deepEqual(reply.value.result, changed.result); }
        else { assert.equal(reply.value.result.revision, 2); assert.equal(reply.value.replayed, false); }
        assert.deepEqual(await counts(), expected(1,2,2,2));
        const revision = (await observer.query('select state,cells from language_private.revisions where draft_id=$1 and revision=2', [saved.result.draftId])).rows[0];
        assert.equal(revision.state, mode === 'archive-before-edit' ? 'archived' : 'draft');
        if (mode !== 'archive-before-edit') assert.equal(revision.cells[textId + ':comment'], mode === 'edit-rollback' ? 'Second edit' : 'First edit');
        if (mode === 'archive-before-edit') await assert.rejects(() => save(b, { ...second, expectedRevision: 2 }), { code: 'PT409', message: 'INVALID_TRANSITION' });
      });
    }
    for (const target of ['source','role']) for (const commit of [true,false]) {
      await check(`${target} revocation first / ${commit ? 'commit' : 'rollback'}`, async () => {
        const payload = create();
        await a.query('begin');
        await a.query(target === 'source' ? 'update language_private.registry set draft_enabled=false' : "update public.profiles set role='member'");
        await begin(b); pending = attempt(write(b, payload)); await waiting(target + ' revocation');
        await a.query(commit ? 'commit' : 'rollback');
        const reply = await finish(commit ? (target === 'source' ? 'PT409' : 'PT403') : undefined);
        if (commit) { assert.equal(reply.error.message, target === 'source' ? 'STALE_CATALOG' : 'FORBIDDEN'); assert.deepEqual(await counts(), expected(0)); }
        else { assert.equal(reply.value.result.state, 'draft'); assert.deepEqual(await counts(), expected()); }
      });
    }
    for (const target of ['source','role']) await check(`Writer first retains ${target} authority through commit`, async () => {
      const payload = create(); await begin(a); const saved = await write(a, payload);
      await b.query('begin'); pending = attempt(b.query(target === 'source' ? 'update language_private.registry set draft_enabled=false' : "update public.profiles set role='member'"));
      await waiting(target + ' mutation after writer'); await a.query('commit'); await finish();
      assert.deepEqual(await counts(), expected());
      if (target === 'role') await assert.rejects(() => save(a, payload), { code: 'PT403', message: 'FORBIDDEN' });
      else { assert.deepEqual((await save(a, payload)).result, saved.result); await assert.rejects(() => save(a, create('New after disable')), { code: 'PT409', message: 'STALE_CATALOG' }); }
    });
    await check('Catalog rotation waits for writer and never rebases an existing draft', async () => {
      const payload = create(); await begin(a); const saved = await write(a, payload);
      await b.query('begin'); pending = attempt(b.query('update language_private.registry set catalog_id=$1', [id(11)]));
      await waiting('catalog rotation'); await a.query('commit'); await finish();
      await assert.rejects(() => save(a, edit(saved, 'Stale catalog edit')), { code: 'PT409', message: 'STALE_CATALOG' });
      assert.deepEqual((await save(a, payload)).result, saved.result); assert.deepEqual(await counts(), expected());
    });
    for (const cancel of [false,true]) await check(cancel ? 'Cancelled waiting request has no partial write and can retry' : 'Actual three-second lock timeout has no partial write and can retry', async () => {
      const payload = create(); await begin(a); const saved = await write(a, payload); await begin(b);
      const start = Date.now(); pending = attempt(write(b, payload)); await waiting(cancel ? 'cancel' : 'lock timeout');
      if (cancel) assert.equal((await observer.query('select pg_cancel_backend($1) as cancelled', [b.processID])).rows[0].cancelled, true);
      const reply = await finish('PT503'); assert.equal(reply.error.message, 'DRAFT_UNAVAILABLE');
      const elapsed = Date.now() - start; if (!cancel) assert.ok(elapsed >= 2500 && elapsed < 7000);
      assert.deepEqual(await counts(), expected(0)); await a.query('commit');
      assert.deepEqual((await save(b, payload)).result, saved.result); assert.deepEqual(await counts(), expected());
    });
    await check('Two commands competing for the last quota slot cannot exceed sixty receipts', async () => {
      const payload = create(); const saved = await save(a, payload);
      for (let n = 1; n < 59; n += 1) await save(a, { ...payload, requestId: id(sequence++) });
      await begin(a); await write(a, { ...payload, requestId: id(sequence++) });
      await begin(b); pending = attempt(write(b, { ...payload, requestId: id(sequence++) })); await waiting('last quota slot');
      await a.query('commit'); const reply = await finish('PT429'); assert.equal(reply.error.message, 'RATE_LIMITED');
      assert.deepEqual(await counts(), expected(1,1,60,1)); assert.deepEqual((await save(b, payload)).result, saved.result);
    });
    await check('Function statement-timeout metadata is explicit; transaction-hoisted timeout rolls back', async () => {
      const config = (await observer.query("select proconfig from pg_proc where oid='public.admin_language_draft_command(jsonb)'::regprocedure")).rows[0].proconfig;
      assert.ok(config.includes('statement_timeout=10s'));
      await observer.query(`create function public.c02_slow_audit() returns trigger language plpgsql as $$ begin perform pg_sleep(1); return new; end $$;
        create trigger c02_slow_audit before insert on public.admin_actions for each row execute function public.c02_slow_audit();`);
      const payload = create();
      try {
        await begin(a); await a.query("set local statement_timeout='150ms'");
        await assert.rejects(() => write(a,payload), { code: 'PT503', message: 'DRAFT_UNAVAILABLE' }); await a.query('rollback');
        assert.deepEqual(await counts(), expected(0));
      } finally { await a.query('rollback'); await observer.query('drop trigger c02_slow_audit on public.admin_actions; drop function public.c02_slow_audit();'); }
      assert.equal((await save(a,payload)).replayed, false);
      report.statementTimeoutBoundary = 'Session timeout explicitly set before RPC for this test, as PostgREST hoisting must do. Function metadata alone is not proof of deployed HTTP timeout.';
    });
    for (const commit of [true,false]) await check(`Reader waits for competing writer / ${commit ? 'commit' : 'rollback'}`, async () => {
      const saved=await save(a,create());
      await begin(a);await write(a,edit(saved,'Concurrent replacement'));
      await begin(b);pending=attempt(readQuery(b,detail(saved.result.draftId)));await waiting('reader after writer');
      await a.query(commit?'commit':'rollback');const reply=await finish();
      assert.equal(reply.value.draft.revision,commit?2:1);assert.equal(reply.value.revision.revision,commit?2:1);
      assert.equal(reply.value.items[0].value,commit?'Concurrent replacement':'First proposal');
      assert.deepEqual(await counts(),commit?expected(1,2,2,2):expected());
    });
    await check('Reader holds a stable head while a competing writer waits',async()=>{
      const saved=await save(a,create());await begin(a);const page=await readQuery(a,detail(saved.result.draftId));
      await begin(b);pending=attempt(write(b,edit(saved,'After reader')));await waiting('writer after reader');
      assert.equal(page.draft.revision,1);assert.equal(page.items[0].value,'First proposal');
      await a.query('commit');await finish();assert.deepEqual(await counts(),expected(1,2,2,2));
    });
    for(const commit of [true,false]) await check(`Read authorization waits for revocation / ${commit ? 'commit' : 'rollback'}`,async()=>{
      const saved=await save(a,create());await a.query('begin');await a.query("update public.profiles set role='member'");
      await begin(b);pending=attempt(readQuery(b,detail(saved.result.draftId)));await waiting('read after revocation');
      await a.query(commit?'commit':'rollback');const reply=await finish(commit?'PT403':undefined);
      if(commit)assert.equal(reply.error.message,'FORBIDDEN');else assert.equal(reply.value.draft.revision,1);
      assert.deepEqual(await counts(),expected());
    });
    await check('Active read retains its authority until commit, with later reads denied after revocation',async()=>{
      const saved=await save(a,create());await begin(a);await readQuery(a,detail(saved.result.draftId));
      await b.query('begin');pending=attempt(b.query("update public.profiles set role='member'"));await waiting('revocation after read');
      await a.query('commit');await finish();await begin(a);
      await assert.rejects(()=>readQuery(a,detail(saved.result.draftId)),{code:'PT403',message:'FORBIDDEN'});await a.query('rollback');
      assert.deepEqual(await counts(),expected());
    });
    await check('List sees a coherent committed head while a new revision is uncommitted',async()=>{
      const saved=await save(a,create());await begin(a);await write(a,edit(saved,'Uncommitted'));
      await begin(b);const page=await readQuery(b,{format:'kurdlove.language-draft-read.v1',operation:'list',locale:base.locale,state:'all',after:null,limit:10});
      assert.equal(page.items.length,1);assert.equal(page.items[0].revision,1);assert.equal(page.items[0].snapshotHash,saved.result.snapshotHash);
      await b.query('commit');await a.query('rollback');assert.deepEqual(await counts(),expected());
    });
    for(const cancel of [false,true])await check(cancel?'Cancelled blocked reader leaves no mutation':'Blocked reader lock timeout leaves no mutation',async()=>{
      const saved=await save(a,create());await begin(a);await write(a,edit(saved,'Pending write'));
      await begin(b);pending=attempt(readQuery(b,detail(saved.result.draftId)));await waiting(cancel?'reader cancellation':'reader timeout');
      if(cancel)assert.equal((await observer.query('select pg_cancel_backend($1) as cancelled',[b.processID])).rows[0].cancelled,true);
      const reply=await finish('PT503');assert.equal(reply.error.message,'DRAFT_UNAVAILABLE');
      await a.query('rollback');assert.deepEqual(await counts(),expected());
    });
    await check('List and history materialize metadata only, even for large stored revisions',async()=>{
      const cells=Object.fromEntries(Object.keys(catalog.entries).slice(0,128)
        .map(key=>[key+':comment',crypto.randomBytes(1000).toString('hex')]));
      const serialized=JSON.stringify(cells);
      await observer.query('begin');
      try {
        for(let n=0;n<6;n+=1){
          const draftId=id(9000+n);
          await observer.query('insert into language_private.drafts(id,catalog_id,created_by,revision) values($1,$2,$3,6)',[draftId,id(10),actor]);
          await observer.query(`insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id)
            select $1,n,'draft',$2::jsonb,language_private.digest($2::jsonb),$3 from generate_series(1,6) n`,[draftId,serialized,actor]);
        }
        await observer.query('commit');
      } catch(error){await observer.query('rollback');throw error;}
      const before=await counts();
      report.metadataReadBudgets=[];
      for(const operation of ['list','history']){
        const query={format:'kurdlove.language-draft-read.v1',operation,limit:5,
          ...(operation==='list'?{locale:base.locale,state:'all',after:null}:{draftId:id(9000),before:null})};
        await begin(a);await a.query("set local work_mem='64kB'");
        const explained=(await a.query('explain (analyze,buffers,format json) select public.admin_language_draft_read($1::jsonb)',[JSON.stringify(query)])).rows[0]['QUERY PLAN'][0];
        const page=await readQuery(a,query);await a.query('commit');
        assert.equal(page.items.length,5);assert.notEqual(page.next,null);
        const metric={operation,revisionBytes:Buffer.byteLength(serialized),responseBytes:Buffer.byteLength(JSON.stringify(page)),
          tempWrittenBlocks:explained.Plan['Temp Written Blocks']||0,tempReadBlocks:explained.Plan['Temp Read Blocks']||0};
        report.metadataReadBudgets.push(metric);
        assert.ok(metric.responseBytes<8192);
      }
      assert.deepEqual(await counts(),before);
      for(const metric of report.metadataReadBudgets)assert.equal(metric.tempWrittenBlocks,0,
        `${metric.operation}: metadata pages must not spool complete catalogs or revision cells to temporary storage`);
    });
    completed = true;
  } catch (error) {
    report.error = { code: error.code, detail: error.message };
    throw error;
  } finally {
    if (a) await a.query('rollback').catch(() => {});
    if (pending) await pending.promise;
    if (b) await b.query('rollback').catch(() => {});
    for (const client of clients) await client.end().catch(() => {});
    report.finishedAt = new Date().toISOString();
    report.ok = completed && results.length > 0 && results.every(row => row.status === 'PASS');
    report.sources = [sourceFile,readFile,initialFile,auditFile,syntheticFile,'scripts/admin-language-draft-catalog.cjs',
      'scripts/admin-language-draft-concurrency-check.cjs','scripts/admin-language-draft-concurrency-check.ps1'].map(file => ({file,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}));
    fs.mkdirSync(path.dirname(opt.out), { recursive: true }); fs.writeFileSync(opt.out, JSON.stringify(report,null,2) + '\n');
  }
}
if (require.main === module) main().then(() => console.log(JSON.stringify({ok:report.ok,checks:results.length,observedRaces:races.length})))
  .catch(error => { console.error(JSON.stringify({ok:false,error:error.message,code:error.code})); process.exitCode=1; });
module.exports = { options, block };
