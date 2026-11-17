const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { fixture } = require('./account-deletion-media-behavior-check.cjs');

const root = 'supabase/candidates/c05-worker-scope';
const workerRoot = process.argv.includes('--active') ? 'supabase/functions' : root;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [];
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); throw error; }
}
const scopeOptions = { workerRoot, cleanupEnabled: true, productionReady: true };
const empty = { claimed: 0, completed: 0, failed: 0, filesRemoved: 0 };
const scopedRow = account => account
  ? { request_id: id(1), target_user_id: 'fixture-owner', failure_count: 0 }
  : { queue_id: id(1), media_asset_id: 'fixture-asset', bucket: 'profile-photos', storage_path: 'fixture-owner/original.jpg', attempt_count: 1 };

async function handlers() {
  for (const account of [true, false]) {
    const name = `process-${account ? 'account' : 'media'}-deletions`;
    const rpc = `service_claim_${account ? 'account' : 'media'}_deletion_scoped`;
    const param = account ? 'target_request_id' : 'target_queue_id';
    if (process.argv.includes('--baseline')) {
    await check(`${name}: baseline reproduces malformed JSON starting deletion`, async () => {
      const f = fixture({ cleanupEnabled: true, productionReady: true });
      assert.equal((await f.worker(name)('POST', '{')).status, 200);
      assert.equal(f.state.removed.length, 1);
    });
    await check(`${name}: baseline ignores supplied job ID and claims shared queue`, async () => {
      const f = fixture({ cleanupEnabled: true, productionReady: true });
      await f.worker(name)('POST', { job_id: id(1), limit: 1 });
      assert.equal(f.state.removed.length, 1);
      assert.ok(f.state.rpcCalls.includes(`service_claim_${account ? 'account' : 'media'}_deletions`));
      assert.ok(!f.state.rpcCalls.includes(rpc));
    });
    }
    const bad = ['{', 'null', '[]', '"bad"', '{} trailing', { jobId: id(1) }, { job_id: null }, { job_id: '' },
      { job_id: [id(1)] }, { job_id: 'bad' }, { job_id: id(1), limit: 2 }, { limit: 0 }, { limit: 51 },
      { limit: 1.2 }, { limit: '1' }, { limit: null }, { dry_run: true }];
    for (const body of bad) await check(`${name}: rejects request ${JSON.stringify(body)} before client/heartbeat`, async () => {
      const f = fixture(scopeOptions);
      assert.equal((await f.worker(name)('POST', body)).status, 400);
      assert.equal(f.state.clients, 0);
      assert.equal(f.state.heartbeats.length, 0);
      assert.equal(f.state.removed.length, 0);
    });
    await check(`${name}: scoped request uses exact RPC and processes only returned target`, async () => {
      const f = fixture({ ...scopeOptions, includeVariants: true, claimRows: [scopedRow(account)] });
      assert.equal((await f.worker(name)('POST', { job_id: id(1), limit: 1 })).body.data.filesRemoved, 3);
      assert.deepEqual(JSON.parse(JSON.stringify(f.state.rpcArguments.find(call => call.name === rpc).args)), { [param]: id(1) });
      assert.ok(!f.state.rpcCalls.includes(`service_claim_${account ? 'account' : 'media'}_deletions`));
      assert.equal(f.state.objects.has('profile-photos/other-owner/keep.jpg'), true);
      assert.equal(f.state.heartbeats.at(-1).stage, 'succeeded');
    });
    for (const rows of [[{ ...scopedRow(account), [account ? 'request_id' : 'queue_id']: id(2) }],
      [scopedRow(account), scopedRow(account)], [null], { invalid: true }]) {
      await check(`${name}: rejects out-of-scope/malformed claim ${JSON.stringify(rows)}`, async () => {
        const f = fixture({ ...scopeOptions, claimRows: rows });
        assert.equal((await f.worker(name)('POST', { job_id: id(1) })).status, 500);
        assert.equal(f.state.removed.length, 0);
        assert.equal(f.state.authDeletes.length, 0);
        assert.equal(f.state.completed.length, 0);
        assert.equal(f.state.heartbeats.at(-1).error_code, 'worker_failed');
      });
    }
    await check(`${name}: empty scoped result stays empty; never falls back to global queue`, async () => {
      const f = fixture({ ...scopeOptions, claimRows: [] });
      assert.deepEqual((await f.worker(name)('POST', { job_id: id(1) })).body.data, empty);
      assert.ok(!f.state.rpcCalls.includes(`service_claim_${account ? 'account' : 'media'}_deletions`));
    });
    await check(`${name}: existing valid batch call remains compatible`, async () => {
      const f = fixture(scopeOptions);
      assert.equal((await f.worker(name)('POST', { limit: 1 })).body.data.completed, 1);
      assert.ok(f.state.rpcCalls.includes(`service_claim_${account ? 'account' : 'media'}_deletions`));
    });
    await check(`${name}: authorization still runs before scope parsing and client access`, async () => {
      const f = fixture({ ...scopeOptions, allowAdmin: false });
      assert.equal((await f.worker(name)('POST', { job_id: id(1) })).status, 403);
      assert.equal(f.state.clients, 0);
    });
    await check(`${name}: scoped claim failure never falls back or deletes`, async () => {
      const f = fixture({ ...scopeOptions, claimError: true });
      assert.equal((await f.worker(name)('POST', { job_id: id(1) })).status, 400);
      assert.equal(f.state.removed.length, 0);
      assert.equal(f.state.rpcCalls.filter(x => x.startsWith('service_claim_')).length, 1);
    });
    for(const method of ['GET','OPTIONS'])await check(`${name}: ${method} never claims or deletes in candidate`,async()=>{
      const f=fixture(scopeOptions); assert.equal((await f.worker(name)(method)).status,method==='GET'?405:204);
      assert.equal(f.state.clients,0); assert.equal(f.state.heartbeats.length,0);
    });
    await check(`${name}: scoped storage failure cannot complete the job or delete Auth user`,async()=>{
      const f=fixture({...scopeOptions,claimRows:[scopedRow(account)],storageError:true});
      const response=await f.worker(name)('POST',{job_id:id(1)});
      assert.equal(response.body.data.failed,1); assert.equal(f.state.authDeletes.length,0);
      assert.equal(f.state.completed.length,0); assert.equal(f.state.failed.length,1);
      assert.equal(f.state.heartbeats.at(-1).stage,'failed');
    });
    await check(`${name}: uppercase UUID is normalized before the scoped RPC`,async()=>{
      const jobId='abcdef00-abcd-4abc-8abc-abcdefabcdef';
      const row={...scopedRow(account),[account?'request_id':'queue_id']:jobId};
      const f=fixture({...scopeOptions,claimRows:[row]});
      assert.equal((await f.worker(name)('POST',{job_id:jobId.toUpperCase()})).body.data.completed,1);
    });
  }
  for (const flags of [{ cleanupEnabled: false, productionReady: false }, { cleanupEnabled: true, productionReady: false },
    { cleanupEnabled: false, productionReady: true }]) await check(`Media scoped mode preserves flag gate ${JSON.stringify(flags)}`, async () => {
    const f = fixture({ ...scopeOptions, ...flags });
    assert.equal((await f.worker('process-media-deletions')('POST', { job_id: id(1) })).status, 409);
    assert.equal(f.state.rpcCalls.length, 0);
  });
}

async function sqlChecks() {
  const db = new PGlite();
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const account = value => query('select * from public.service_claim_account_deletion_scoped($1)', [value]);
  const media = value => query('select * from public.service_claim_media_deletion_scoped($1)', [value]);
  const snapshot = async () => ({ accounts: await query('select * from account_deletion_requests order by id'),
    media: await query('select * from media_deletion_queue order by id'), assets: await query('select * from media_assets order by id') });
  const legacyFunctions = () => query("select proname,pg_get_functiondef(oid) definition,proacl::text permissions from pg_proc where pronamespace='public'::regnamespace and proname in ('service_claim_account_deletions','service_claim_media_deletions') order by proname");
  function originalClaim(file, start, end) {
    const source=fs.readFileSync(file,'utf8');const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
    assert.ok(from>=0 && to>from,'Existing claim function boundaries');return source.slice(from,to);
  }
  async function seed() {
    await db.exec(`reset role; truncate account_deletion_requests,media_deletion_queue,media_assets;
      update feature_flags set enabled=true,metadata='{"production_ready":true}';
      insert into account_deletion_requests(id,user_id,subject_hash,status,scheduled_for,created_at,updated_at) values
        ('${id(1)}','${id(101)}','fixture-1','requested',now()-interval '1 hour',now(),now()),
        ('${id(2)}','${id(102)}','fixture-2','requested',now()-interval '2 hours',now(),now());
      insert into media_assets(id,bucket,storage_path) values
        ('${id(11)}','profile-photos','fixture-1/original.jpg'),('${id(12)}','profile-photos','fixture-2/keep.jpg');
      insert into media_deletion_queue(id,media_asset_id,not_before,created_at,updated_at) values
        ('${id(1)}','${id(11)}',now()-interval '1 hour',now(),now()),
        ('${id(2)}','${id(12)}',now()-interval '2 hours',now(),now());`);
  }
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table account_deletion_requests(id uuid primary key,user_id uuid,subject_hash text,status text,
        legal_hold_reason text,failure_count integer not null default 0,last_error text,metadata jsonb not null default '{}',
        scheduled_for timestamptz,created_at timestamptz,updated_at timestamptz);
      create table feature_flags(key text primary key,enabled boolean,metadata jsonb);
      insert into feature_flags values('media_cleanup_enabled',true,'{"production_ready":true}');
      create table media_assets(id uuid primary key,bucket text,storage_path text,deleted_at timestamptz,
        processing_status text default 'ready',processing_error text,reference_count integer not null default 0);
      create table media_deletion_queue(id uuid primary key,media_asset_id uuid references media_assets(id),status text default 'pending',
        attempt_count integer not null default 0,not_before timestamptz,created_at timestamptz,updated_at timestamptz,
        completed_at timestamptz,locked_at timestamptz,last_error text);
      create function media_asset_reference_count(target uuid) returns integer language sql as
        $$ select reference_count from media_assets where id=target $$;`);
    await db.exec(originalClaim('supabase/migrations/202607300004_account_deletion_processor.sql',
      'create or replace function public.service_claim_account_deletions(', 'create or replace function public.service_complete_account_deletion('));
    await db.exec(originalClaim('supabase/migrations/202608190007_safe_media_cleanup_worker.sql',
      'create or replace function public.service_claim_media_deletions(', 'create or replace function public.service_complete_media_deletion('));
    const legacyBefore=await legacyFunctions();assert.equal(legacyBefore.length,2);
    await check('Scoped schema installation rolls back without leaving any new functions', async () => {
      await db.exec('begin');
      await db.exec(fs.readFileSync(root + '/schema.sql', 'utf8'));
      assert.equal((await query("select count(*)::int n from pg_proc where proname like 'service_claim_%_scoped'"))[0].n, 2);
      await db.exec('rollback');
      assert.equal((await query("select count(*)::int n from pg_proc where proname like 'service_claim_%_scoped'"))[0].n, 0);
    });
    await check('Scoped SQL compiles in isolated PostgreSQL; no existing function is replaced', async () => {
      await db.exec(fs.readFileSync(root + '/schema.sql', 'utf8'));
      assert.equal((await query("select count(*)::int n from pg_proc where proname like 'service_claim_%_scoped'"))[0].n, 2);
      assert.deepEqual(await legacyFunctions(),legacyBefore);
    });
    for (const kind of ['account','media']) {
      const call = kind === 'account' ? account : media;
      const table = kind === 'account' ? 'account_deletion_requests' : 'media_deletion_queue';
      await check(`${kind} SQL: older foreign job is unchanged while exact target is claimed`, async () => {
        await seed(); const before = (await query(`select * from ${table} where id=$1`, [id(2)]))[0];
        await db.exec('set role service_role');
        const rows = await call(id(1)); await db.exec('reset role');
        assert.equal(rows.length, 1);
        assert.equal(rows[0][kind === 'account' ? 'request_id' : 'queue_id'], id(1));
        assert.deepEqual((await query(`select * from ${table} where id=$1`, [id(2)]))[0], before);
        if(kind === 'media') assert.equal((await query('select processing_status from media_assets where id=$1',[id(12)]))[0].processing_status,'ready');
      });
      await check(`${kind} SQL: missing target makes no changes`, async () => {
        await seed(); const before = await snapshot(); assert.equal((await call(id(999))).length,0);
        assert.deepEqual(await snapshot(),before);
      });
      await check(`${kind} SQL: null target rejected without mutation`, async () => {
        await seed(); const before = await snapshot(); await assert.rejects(()=>call(null),/target/i);
        assert.deepEqual(await snapshot(),before);
      });
      for(const role of ['anon','authenticated']) await check(`${kind} SQL: ${role} denied even with a known job ID`, async () => {
        await seed(); const before=await snapshot(); await db.exec(`set role ${role}`);
        try { await assert.rejects(()=>call(id(1)), error=>error.code==='42501'); }
        finally { await db.exec('reset role'); }
        assert.deepEqual(await snapshot(),before);
      });
      await check(`${kind} SQL: immediate replay cannot claim the job twice`, async () => {
        await seed(); assert.equal((await call(id(1))).length,1); assert.equal((await call(id(1))).length,0);
      });
    }
    for(const patch of ["legal_hold_reason='fixture hold'","failure_count=5","user_id=null","status='completed'",
      "scheduled_for=now()+interval '1 day'","status='processing',updated_at=now()"]){
      await check(`Account SQL: preserves exclusion ${patch}`, async()=>{
        await seed(); await db.exec(`update account_deletion_requests set ${patch} where id='${id(1)}'`);
        const before=await snapshot(); assert.equal((await account(id(1))).length,0); assert.deepEqual(await snapshot(),before);
      });
    }
    await check('Account SQL: preserves recovery of a stale processing request',async()=>{
      await seed(); await db.exec(`update account_deletion_requests set status='processing',updated_at=now()-interval '16 minutes' where id='${id(1)}'`);
      assert.equal((await account(id(1))).length,1);
    });
    for(const [enabled, ready] of [[false,false],[false,true],[true,false]])await check(`Media SQL: cannot bypass ${enabled}/${ready} flag pair`,async()=>{
      await seed(); await query('update feature_flags set enabled=$1,metadata=$2::jsonb',[enabled,JSON.stringify({production_ready:ready})]);
      const before=await snapshot(); await assert.rejects(()=>media(id(1)),/not enabled/); assert.deepEqual(await snapshot(),before);
    });
    await check('Media SQL: referenced target alone is cancelled, not another referenced queued job',async()=>{
      await seed(); await db.exec('update media_assets set reference_count=1');
      const before=(await query('select * from media_deletion_queue where id=$1',[id(2)]))[0];
      assert.equal((await media(id(1))).length,0);
      assert.equal((await query('select status from media_deletion_queue where id=$1',[id(1)]))[0].status,'cancelled');
      assert.deepEqual((await query('select * from media_deletion_queue where id=$1',[id(2)]))[0],before);
    });
    for(const patch of ["status='completed'","not_before=now()+interval '1 day'","status='processing'"])await check(`Media SQL: preserves exclusion ${patch}`,async()=>{
      await seed(); await db.exec(`update media_deletion_queue set ${patch} where id='${id(1)}'`);
      const before=await snapshot(); assert.equal((await media(id(1))).length,0); assert.deepEqual(await snapshot(),before);
    });
    await check('Media SQL: deleted asset is not reclaimed',async()=>{
      await seed(); await db.exec(`update media_assets set deleted_at=now() where id='${id(11)}'`);
      const before=await snapshot(); assert.equal((await media(id(1))).length,0); assert.deepEqual(await snapshot(),before);
    });
    await check('Candidate claims can be rolled back without leaving fixture mutations',async()=>{
      await seed(); const before=await snapshot(); await db.exec('begin');
      await account(id(1)); await media(id(1)); await db.exec('rollback'); assert.deepEqual(await snapshot(),before);
    });
    await check('Exact rollback removes only the new RPCs and preserves existing functions, flags and data',async()=>{
      await seed();const before=await snapshot(),flags=await query('select * from feature_flags');
      await db.exec(fs.readFileSync(root+'/rollback.sql','utf8'));
      assert.equal((await query("select count(*)::int n from pg_proc where proname like 'service_claim_%_scoped'"))[0].n,0);
      assert.deepEqual(await legacyFunctions(),legacyBefore);assert.deepEqual(await snapshot(),before);
      assert.deepEqual(await query('select * from feature_flags'),flags);
    });
  } finally { await db.close(); }
}

async function main() {
  if (process.argv.includes('--active')) {
    for (const file of ['_shared/workerScope.ts', 'process-account-deletions/index.ts', 'process-media-deletions/index.ts']) {
      assert.ok(fs.readFileSync(root + '/' + file).equals(fs.readFileSync(workerRoot + '/' + file)), 'Active source drift: ' + file);
    }
  }
  let error;
  try { await handlers(); await sqlChecks(); } catch(e) { error=e; }
  const files=[__filename,'scripts/account-deletion-media-behavior-check.cjs',root+'/_shared/workerScope.ts',root+'/schema.sql',root+'/rollback.sql',
    root+'/process-account-deletions/index.ts',root+'/process-media-deletions/index.ts',
    'supabase/functions/process-account-deletions/index.ts','supabase/functions/process-media-deletions/index.ts',
    'supabase/functions/_shared/supabase.ts','supabase/functions/_shared/cors.ts','supabase/functions/_shared/workerScope.ts',
    'supabase/migrations/202607300004_account_deletion_processor.sql','supabase/migrations/202608190007_safe_media_cleanup_worker.sql'];
  const report={ task:'C05/H08',at:new Date().toISOString(),status:error?'FAIL':'PASS',baselineRequested:process.argv.includes('--baseline'),checks:results,
    workerRoot, candidate:{projectRef:'jajzwkfwuoxkvisvznet',deploymentStatus:'NOT_ASSESSED_BY_LOCAL_TEST',
      endpoints:['process-account-deletions','process-media-deletions'],verifyJwt:true,
      addedFunctions:['service_claim_account_deletion_scoped(uuid)','service_claim_media_deletion_scoped(uuid)'],
      writesDuringInstallation:[],scheduleChanges:false,flagChanges:false,secretChanges:false,productionChanges:false},
    sources:files.map(file=>({file:path.relative(process.cwd(),path.resolve(file)).replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')})),
    limits:['Local source test only; no deployment, live database call or real data in this test.', 'Mock Auth/Storage and isolated SQL do not prove hosted worker, network concurrency or real heartbeat acceptance.',
      'Existing flags, retention, retry policies and schedules are unchanged. See the separate installation receipt for hosted status.'] };
  const output=process.argv.find(arg=>arg.startsWith('--output='))?.slice(9);
  if(output){const target=path.resolve(output); if(fs.existsSync(target))throw new Error('Refusing to overwrite prior evidence');
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify({status:report.status,checks:results.length,failure:error?.message,output},null,2));
  if(error)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
