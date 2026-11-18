const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const contractFile = 'packages/shared/src/integrationAssurance.ts';
const sqlFile = 'supabase/candidates/c01-integration-assurance/storage.sql';
const clientFile = 'apps/web/app/admin/integrationAssuranceClient.ts';
const globals = { AbortController, setTimeout, clearTimeout, Date };
const api = loadSource(contractFile, { globals });
const clientApi = loadSource(clientFile, { globals, imports: { '../../../../packages/shared/src/integrationAssurance': api } });
const plain = x => JSON.parse(JSON.stringify(x));
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = id(1), target = { projectRef: 'a'.repeat(20), environment: 'staging' };
const details = { ownerName: 'Fixture Owner', expiryState: 'date', expiresOn: '2027-03-01' };
const proof = { kind: 'connection', outcome: 'passed', testedAt: '2026-01-01T12:00:00Z', candidateHash: '1'.repeat(64),
  evidencePath: 'docs/verification/fixture/result.json', evidenceHash: '2'.repeat(64) };
let sequence = 100;
const command = (integrationId = 'google', expectedRevision = 0, data = details, action = 'set_details') =>
  ({ integrationId, operationId: id(sequence++), expectedRevision, action, data: { ...data } });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

async function main() {
  const native = process.argv.includes('--port');
  const opt = native ? require('./admin-language-draft-concurrency-check.cjs').options(process.argv.slice(2)) : null;
  const out = native ? opt.out : path.join(root, 'docs/verification/c01-integration-assurance-2026-10-09/portable.json');
  const protectedFiles = ['apps/web/app/admin/ProviderIntegrations.tsx', 'apps/web/app/admin/IntegrationOverview.tsx',
    'apps/web/app/admin/integrationCatalog.ts', 'apps/web/app/admin/providerMetadata.ts',
    'supabase/migrations/202608150001_admin_release_provider_settings.sql', 'supabase/migrations/202607100034_active_real_admin_gate.sql',
    'supabase/migrations/202606260001_initial_platform.sql','supabase/migrations/202607100017_admin_audit_and_review_guards.sql'];
  const preservation = Object.fromEntries(protectedFiles.map(f => [f, hash(fs.readFileSync(path.join(root, f)))]));
  const checks = [], races = [], connections = [];
  const test = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); };
  let db, dataDir, server, failure;
  const nativeConnect = async () => {
    const { Client } = require('pg');
    const c = new Client({ host: '127.0.0.1', port: opt.port, database: 'postgres', user: 'postgres', password: opt.password,
      connectionTimeoutMillis: 5000, query_timeout: 15000, options: '-c statement_timeout=10000 -c idle_in_transaction_session_timeout=20000' });
    c.on('error', () => {}); await c.connect(); connections.push(c); return c;
  };
  try {
    if (native) {
      db = await nativeConnect();
      const r = (await db.query("select current_setting('data_directory') data,current_setting('cluster_name') cluster,current_setting('listen_addresses') listen,host(inet_server_addr()) host,version() version")).rows[0];
      assert.equal(path.resolve(r.data), opt.data); assert.equal(r.cluster, 'c02_' + opt.run);
      assert.equal(r.listen, '127.0.0.1'); assert.equal(r.host, '127.0.0.1'); server = { version: r.version, concurrentSessions: true, port: opt.port };
    } else {
      const { PGlite } = require('@electric-sql/pglite');
      dataDir = path.join(root, 'tmp/c01-integration-assurance', crypto.randomUUID());
      fs.mkdirSync(dataDir, { recursive: true }); db = new PGlite(dataDir); await db.waitReady;
      server = { version: (await db.query('select version() version')).rows[0].version, concurrentSessions: false };
    }
    const exec = sql => native ? db.query(sql) : db.exec(sql);
    assert.equal((await db.query("select count(*)::int n from pg_tables where schemaname not in ('pg_catalog','information_schema')")).rows[0].n, 0);
    await exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated,anon,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
      create type public.user_role as enum ('member','admin','super_admin');
      create table public.profiles(user_id uuid primary key,role public.user_role,status text,deleted_at timestamptz,is_synthetic_user boolean);
      insert into public.profiles values ('${actor}','super_admin','active',null,false);
      create table public.release_provider_settings(environment text primary key,notes text);
      insert into public.release_provider_settings values ('production','Existing provider metadata');`);
    const block=(file,start,end)=>{
      const source=fs.readFileSync(path.join(root,file),'utf8'),a=source.indexOf(start),b=source.indexOf(end,a+start.length);
      assert.ok(a>=0&&b>a);return source.slice(a,b);
    };
    await exec(block('supabase/migrations/202606260001_initial_platform.sql','create table if not exists public.admin_actions (','create or replace function public.touch_updated_at()'));
    const audit='supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
    await exec(block(audit,'create or replace function public.is_active_admin_profile(','create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await exec(block(audit,'create or replace function public.guard_admin_action_active_admin()','create or replace function public.guard_moderation_status_event_admin_actor()'));
    await exec(fs.readFileSync(path.join(root, 'supabase/migrations/202607100034_active_real_admin_gate.sql'), 'utf8'));
    const begin = async (c = db, role = 'authenticated', account = actor) => {
      await c.query('begin');
      await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(account ? { sub: account, role, aal: 'aal1' } : { role })]);
      assert.ok(['authenticated','anon','service_role'].includes(role)); await c.query('set local role ' + role);
    };
    const request = async (sql, values, role = 'authenticated', account = actor, c = db) => {
      await begin(c, role, account);
      try { const r = await c.query(sql, values); await c.query('commit'); return r.rows[0]?.value; }
      catch (e) { await c.query('rollback'); throw e; }
    };
    const writeSql = 'select public.admin_record_integration_assurance($1::jsonb,$2::jsonb) value';
    const readSql = 'select public.admin_read_integration_assurance($1::jsonb,$2::text,$3::integer) value';
    const write = (cmd, scope = target) => request(writeSql, [JSON.stringify(scope), JSON.stringify(cmd)]);
    const read = (key = 'google', before = null, scope = target) => request(readSql, [JSON.stringify(scope), key, before]);
    const rejects = (promise, code = '22023') => assert.rejects(promise, e => e.code === code && !/Fixture Owner|example|eyJ/.test(e.message));
    const counts = async () => (await db.query(`select (select count(*)::int from c01_integration_assurance.events) events,
      (select count(*)::int from public.admin_actions) audits,(select sum(revision)::int from c01_integration_assurance.integrations) revisions`)).rows[0];

    await test('Candidate installs atomically without a target, replacing no existing setting or role', async () => {
      await exec(fs.readFileSync(path.join(root, sqlFile), 'utf8'));
      assert.equal((await db.query('select count(*)::int n from c01_integration_assurance.integrations')).rows[0].n, 9);
      assert.equal((await db.query('select count(*)::int n from c01_integration_assurance.target')).rows[0].n, 0);
      await rejects(read(), 'P0001');
      assert.equal((await db.query('select notes from public.release_provider_settings')).rows[0].notes, 'Existing provider metadata');
    });
    await test('Private tables have RLS and no client grants; RPCs keep a fixed empty search path',async()=>{
      const tables=(await db.query("select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='c01_integration_assurance' and c.relkind='r'")).rows;
      assert.equal(tables.length,3);assert.ok(tables.every(r=>r.relrowsecurity));
      const functions=(await db.query("select p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('admin_record_integration_assurance','admin_read_integration_assurance')")).rows;
      assert.equal(functions.length,2);assert.ok(functions.every(r=>r.prosecdef && r.proconfig.includes('search_path=""')));
    });
    await test('Missing, mismatched and untrusted target scopes fail closed', async () => {
      await db.query('insert into c01_integration_assurance.target(project_ref,environment) values($1,$2)', [target.projectRef,target.environment]);
      for (const scope of [null, {}, { ...target, environment: 'production' }, { ...target, projectRef: 'b'.repeat(20) }, { ...target, extra: true }]) await rejects(read('google', null, scope));
    });
    await test('Nine catalog IDs start unknown and read through the exact bounded contract', async () => {
      const catalog = loadSource('apps/web/app/admin/integrationCatalog.ts').integrationCatalog;
      assert.deepEqual([...api.integrationIds], plain(catalog.map(x => x.id)));
      for (const key of api.integrationIds) {
        const row = api.readAssuranceSnapshot(await read(key), target, key);
        assert.equal(row.revision, 0); assert.equal(row.details.ownerName, null); assert.equal(row.details.expiryState, 'unknown');
      }
    });
    await test('Guests, members, inactive/deleted/synthetic admins and direct table access are denied', async () => {
      for (const role of ['anon','service_role']) await rejects(request(readSql, [JSON.stringify(target),'google',null], role, null), '42501');
      await rejects(request(readSql, [JSON.stringify(target),'google',null], 'authenticated', id(2)), '42501');
      for (const update of ["status='suspended'", "deleted_at=now()", 'is_synthetic_user=true', "role='member'"]) {
        await db.query('update public.profiles set ' + update);
        await rejects(read(), '42501'); await rejects(write(command()), '42501');
        await db.query("update public.profiles set status='active',deleted_at=null,is_synthetic_user=false,role='super_admin'");
      }
      await rejects(request('select * from c01_integration_assurance.events', []), '42501');
      await rejects(request("update c01_integration_assurance.integrations set revision=99", []), '42501');
      await rejects(request("select c01_integration_assurance.validate_data('set_details',$1::jsonb)", [JSON.stringify(details)]), '42501');
    });
    await test('Active admin can read, only the existing super-admin role can record, AAL1 unchanged', async () => {
      await db.query("update public.profiles set role='admin'"); await read(); await rejects(write(command()), '42501');
      await db.query("update public.profiles set role='super_admin'");
      const cmd = command(), receipt = await write(cmd);
      assert.equal(api.readAssuranceReceipt(receipt,target,cmd).revision,1);
      assert.deepEqual(plain(api.readAssuranceSnapshot(await read(),target,'google').details),details);
    });
    await test('Owner and expiry changes preserve immutable operator-attributed history', async () => {
      const cmd = command('google',1,{ ownerName:null,expiryState:'not_applicable',expiresOn:null }); await write(cmd);
      const row = api.readAssuranceSnapshot(await read(),target,'google');
      assert.equal(row.history.length,2); assert.equal(row.history[1].data.ownerName,details.ownerName);
      assert.equal(row.history[0].recordedBy,actor); assert.equal(row.details.ownerName,null);
    });
    await test('Sorani and Norwegian names remain ordinary metadata, not account creation', async () => {
      for (const name of ['لالۆ پێشەوا','Sølvi Ås']) {
        const row = await read('email'); const cmd = command('email',row.revision,{...details,ownerName:name});
        api.readAssuranceCommand(cmd); await write(cmd); assert.equal(api.readAssuranceSnapshot(await read('email'),target,'email').details.ownerName,name);
      }
      assert.equal((await db.query('select count(*)::int n from public.profiles')).rows[0].n,1);
    });
    await test('Unknown fields, wrong types, invalid dates and credential-shaped text fail in both boundaries', async () => {
      const badDetails = [ { ...details, secret:'blocked' }, {...details,ownerName:'sk_fixture'}, {...details,ownerName:'Bearer fixture'},
        {...details,ownerName:'-----BEGIN ' + 'PRIVATE KEY-----'}, {...details,ownerName:'https://example.invalid'}, {...details,ownerName:'A'.repeat(81)},
        {...details,ownerName:'Name\nLine'}, {...details,ownerName:'A\u202eB'}, {...details,ownerName:5},
        {...details,expiryState:null}, {...details,expiresOn:'2026-02-30'}, {...details,expiresOn:'2026-13-01'},
        {...details,expiryState:'unknown'}, {...details,expiresOn:null}, {...details,expiryState:true} ];
      const before = await counts();
      for (const value of badDetails) { const cmd = command('google',2,value); assert.throws(()=>api.readAssuranceCommand(cmd)); await rejects(write(cmd)); }
      for (const cmd of [ {...command('google',2),expectedRevision:'2'}, {...command('google',2),expectedRevision:2.5},
        {...command('google',2),operationId:'wrong'}, {...command('google',2),integrationId:'new-provider'}, {...command('google',2),extra:'blocked'} ]) {
        assert.throws(()=>api.readAssuranceCommand(cmd)); await rejects(write(cmd));
      }
      assert.deepEqual(await counts(),before);
    });
    await test('Tests retain environment, candidate and file evidence, never change provider activation', async () => {
      const cmd = command('google',2,proof,'record_test'); const result = await write(cmd);
      api.readAssuranceReceipt(result,target,cmd);
      const row = api.readAssuranceSnapshot(await read(),target,'google'); assert.deepEqual(plain(row.history[0].data),proof);
      assert.equal(row.details.expiryState,'not_applicable');
      assert.equal(row.evidenceVerification,'operator_reference_only');
      assert.equal((await db.query('select notes from public.release_provider_settings')).rows[0].notes,'Existing provider metadata');
    });
    await test('Future/invalid timestamps, unsafe evidence URLs/paths and missing hashes cannot become proof', async () => {
      const badTests = [ {...proof,testedAt:'2099-01-01T00:00:00Z'}, {...proof,testedAt:'2026-02-30T12:00:00Z'}, {...proof,testedAt:'2026-01-01T12:00:00+01:00'},
        {...proof,evidencePath:'https://example.invalid/?token=fixture'}, {...proof,evidencePath:'docs/verification/../result.json'},
        {...proof,evidencePath:'docs/verification//result.json'}, {...proof,evidencePath:'docs/verification/token-fixture.json'},
        {...proof,evidenceHash:null}, {...proof,candidateHash:'main'}, {...proof,outcome:'verified'}, {...proof,kind:null}, {...proof,notes:'unbounded'} ];
      const before = await counts(); for (const value of badTests) await rejects(write(command('google',3,value,'record_test')));
      assert.deepEqual(await counts(),before);
    });
    await test('Stale revisions cannot overwrite details or insert test history', async () => {
      const before = await counts(); await rejects(write(command('google',0)), '40001');
      await rejects(write(command('google',2,proof,'record_test')), '40001'); assert.deepEqual(await counts(),before);
    });
    await test('Lost acknowledgement replays exactly once, changed payload or actor is not a retry', async () => {
      const cmd = command('google',3), first = await write(cmd), before = await counts();
      assert.deepEqual(await write(cmd), first); assert.deepEqual(await counts(),before);
      await rejects(write({...cmd,data:{...details,ownerName:'Changed Owner'}}), '40001');
      // Disposable claim fixture only; no Auth account or hosted administrator is created.
      await db.query("insert into public.profiles values($1,'super_admin','active',null,false)",[id(3)]);
      await rejects(request(writeSql,[JSON.stringify(target),JSON.stringify(cmd)],'authenticated',id(3)),'40001');
      await db.query('delete from public.profiles where user_id=$1',[id(3)]);
      await write(command('google',4)); assert.deepEqual(await write(cmd),first); assert.equal((await read()).revision,5);
    });
    await test('Audit failure rolls back the head, history and replay receipt atomically', async () => {
      const before = await counts();
      await db.query("alter table public.admin_actions add constraint fixture_audit_failure check (action <> 'integration_assurance_recorded') not valid");
      await rejects(write(command('google',5)), '23514');
      await db.query('alter table public.admin_actions drop constraint fixture_audit_failure'); assert.deepEqual(await counts(),before);
    });
    await test('History is paginated without dropping older failures or marking a connection automatic', async () => {
      for (let i=0;i<23;i++) await write(command('hosting',i,{...proof,outcome:i%2?'failed':'blocked'},'record_test'));
      const first = api.readAssuranceSnapshot(await read('hosting'),target,'hosting'); assert.equal(first.history.length,20); assert.equal(first.nextBeforeRevision,4);
      const second = api.readAssuranceSnapshot(await read('hosting',4),target,'hosting',4); assert.equal(second.history.length,3); assert.equal(second.nextBeforeRevision,null);
      assert.equal(new Set([...first.history,...second.history].map(r=>r.revision)).size,23);
      assert.equal(first.details.ownerName,null); assert.ok(first.history.every(r=>r.data.outcome!=='passed'));
      await rejects(read('hosting',0));
      assert.equal(api.readAssuranceSnapshot(await read('hosting',1),target,'hosting',1).history.length,0);
      const missing = plain(first); missing.history.splice(2,1); assert.throws(()=>api.readAssuranceSnapshot(missing,target,'hosting'));
      assert.throws(()=>api.readAssuranceSnapshot({...plain(first),nextBeforeRevision:null},target,'hosting'));
    });
    await test('General audit contains only field identities, never owner names, hashes or file contents', async () => {
      const rows = (await db.query('select metadata from public.admin_actions')).rows;
      assert.ok(rows.length); for (const {metadata} of rows) assert.deepEqual(Object.keys(metadata).sort(),['environment','integration_id','kind','operation_id','project_ref','revision']);
    });
    await test('Client parses real database responses, uses only the two scoped RPCs and has no automatic retry', async () => {
      const calls=[];
      const client = clientApi.createIntegrationAssuranceClient({rpc(name,args){ calls.push(name);
        return {abortSignal(){return (name==='admin_read_integration_assurance'?read(args.integration_id,args.before_revision,args.target):write(args.command,args.target)).then(data=>({data,error:null}));}};
      }},target);
      assert.equal((await client.read('hosting')).revision,23);
      assert.equal((await client.record(command('builds',0))).revision,1);
      assert.deepEqual(calls,['admin_read_integration_assurance','admin_record_integration_assurance']); client.close();
      await assert.rejects(client.read('google'),/C01_CLOSED/);
    });
    await test('Client cancels late responses, retains one pending operation and treats lost writes as unconfirmed', async () => {
      const later=deferred(); let calls=0;
      const client=clientApi.createIntegrationAssuranceClient({rpc(){calls++;return{abortSignal(){return later.promise;}};}},target,25);
      const pending=client.record(command('builds',1));
      await assert.rejects(client.read('google'),/C01_BUSY/); await assert.rejects(pending,/C01_UNCONFIRMED/);
      assert.equal(calls,1); later.resolve({data:{},error:null}); client.close();
      const cancelled=clientApi.createIntegrationAssuranceClient({rpc(){return{abortSignal(){return new Promise(()=>{});}};}},target);
      const reading=cancelled.read('google'); cancelled.close(); await assert.rejects(reading,/C01_INTERRUPTED/);
    });
    await test('Client fails closed on wrong target/receipt identity and strips raw service errors', async () => {
      for (const data of [{}, {...await read(),scope:{...target,environment:'production'}}]) {
        const client=clientApi.createIntegrationAssuranceClient({rpc(){return{abortSignal(){return Promise.resolve({data,error:null});}};}},target);
        await assert.rejects(client.read('google'),/C01_INVALID_RESPONSE/); client.close();
      }
      const client=clientApi.createIntegrationAssuranceClient({rpc(){return{abortSignal(){return Promise.reject(new Error('private response text'));}};}},target);
      await assert.rejects(client.record(command('builds',1)),e=>e.message==='C01_UNCONFIRMED'); client.close();
      const malformed=clientApi.createIntegrationAssuranceClient({rpc(){return{abortSignal(){return Promise.resolve({data:{schemaVersion:1},error:null});}};}},target);
      await assert.rejects(malformed.record(command('builds',1)),/C01_UNCONFIRMED/); malformed.close();
    });
    if (native) {
      const a=await nativeConnect(),b=await nativeConnect();
      const attempt=p=>{const state={settled:false};state.promise=p.then(value=>{state.settled=true;return{value};},error=>{state.settled=true;return{error};});return state;};
      const writeRaw=(c,cmd)=>c.query(writeSql,[JSON.stringify(target),JSON.stringify(cmd)]);
      await test('Two independent sessions serialize conflicting writes with one winner',async()=>{
        const pid=(await b.query('select pg_backend_pid() pid')).rows[0].pid;
        await begin(a);await writeRaw(a,command('push',0)); await begin(b);
        const pending=attempt(writeRaw(b,command('push',0)));
        let waiting=false;for(let i=0;i<60;i++){const locks=(await db.query('select pg_blocking_pids($1) blockers',[pid])).rows[0].blockers;if(locks.length){waiting=true;break;}await new Promise(r=>setTimeout(r,20));}
        assert.equal(waiting,true);assert.equal(pending.settled,false);await a.query('commit');
        const result=await pending.promise;assert.equal(result.error.code,'40001');await b.query('rollback');
        assert.equal((await read('push')).revision,1);races.push({scenario:'conflicting writes',observedBlocked:true,winners:1});
      });
      await test('Concurrent duplicate command waits, then receives the same receipt without duplicate audit',async()=>{
        const cmd=command('push',1),pid=(await b.query('select pg_backend_pid() pid')).rows[0].pid;
        const before=await counts();await begin(a);const first=(await writeRaw(a,cmd)).rows[0].value;await begin(b);
        const pending=attempt(writeRaw(b,cmd));let waiting=false;
        for(let i=0;i<60;i++){if((await db.query('select pg_blocking_pids($1) blockers',[pid])).rows[0].blockers.length){waiting=true;break;}await new Promise(r=>setTimeout(r,20));}
        assert.equal(waiting,true);await a.query('commit');const result=await pending.promise;assert.ifError(result.error);
        assert.deepEqual(result.value.rows[0].value,first);await b.query('commit');const after=await counts();
        assert.equal(after.audits,before.audits+1);assert.equal(after.events,before.events+1);races.push({scenario:'duplicate command',observedBlocked:true,commits:1});
      });
    } else {
      await test('Disk-backed reopening retains current details, full history and retry identity',async()=>{
        const cmd=command('builds',1),receipt=await write(cmd),before=await counts();await db.close();const {PGlite}=require('@electric-sql/pglite');db=new PGlite(dataDir);await db.waitReady;
        assert.deepEqual(await counts(),before);assert.equal(api.readAssuranceSnapshot(await read('hosting'),target,'hosting').revision,23);
        assert.deepEqual(await write(cmd),receipt);assert.deepEqual(await counts(),before);
      });
    }
    await test('A repeated installation fails instead of rewriting stored metadata or target binding',async()=>{
      const before=await counts();
      await assert.rejects(exec(fs.readFileSync(path.join(root,sqlFile),'utf8')),e=>e.code==='42P06');
      await db.query('rollback');assert.deepEqual(await counts(),before);
      assert.equal((await db.query('select project_ref from c01_integration_assurance.target')).rows[0].project_ref,target.projectRef);
    });
    await test('Existing provider UI, nine guides, old RPC and role guard are byte-preserved',()=>{
      for(const [file,digest]of Object.entries(preservation))assert.equal(hash(fs.readFileSync(path.join(root,file))),digest,file);
      assert.equal(fs.readdirSync(path.join(root,'supabase/migrations')).some(f=>f.includes('integration_assurance')),false);
    });
  } catch(error) { failure=error;console.error(error.stack); }
  finally {
    if(native){for(const c of connections){await c.query('rollback').catch(()=>{});await c.end().catch(()=>{});}}
    else if(db)await db.close();
    if(dataDir){assert.ok(dataDir.startsWith(path.join(root,'tmp/c01-integration-assurance')+path.sep));fs.rmSync(dataDir,{recursive:true,force:true});}
    const report={checkedAt:new Date().toISOString(),ok:!failure,task:'C01',server,checks,races,preserved:preservation,
      sources:[contractFile,sqlFile,clientFile,'scripts/integration-assurance-check.cjs','scripts/admin-language-draft-concurrency-check.ps1',
        'scripts/admin-language-draft-concurrency-safety-check.cjs'].map(file=>({file,sha256:hash(fs.readFileSync(path.join(root,file)))})),
      scope:'Isolated PostgreSQL and local claim fixtures, not hosted Supabase/Auth acceptance. No accounts, provider settings, production or UI activation changed.',
      hosted:false,installed:false,targetConfigured:false,physicalMobileTest:false,...(failure?{error:failure.message}:{})};
    fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  }
  if(failure)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
