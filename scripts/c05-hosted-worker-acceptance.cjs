const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { parseEnv } = require('node:util');
const esbuild = require('esbuild');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');
const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
const ROOT = path.resolve(__dirname, '..');
const OUT = 'docs/verification/c05-hosted-job-2026-10-20';
const TEMP = 'tmp/c05-hosted-job-20261020';
const SOURCE = 'scripts/fixtures/c05-hosted-worker.js';
const STAGING = 'jajzwkfwuoxkvisvznet';
const EMAIL = 'c05-worker-20261020@qa.invalid';
const PURPOSE = 'c05_hosted_worker_fixture';
const HOST = 'https://kurdlove-admin-staging.pages.dev';
const PREFIX = 'admin/c05-single-job-20261020';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const evidence = file => read(`${OUT}/${file}`);
function save(file, value) {
  fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
  fs.writeFileSync(path.join(ROOT, OUT, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
function loadProbe() {
  const sandbox = { module: { exports: {} }, require: name => {
    if (name === '@supabase/supabase-js') return {};
    const child = { module: { exports: {} }, require: () => ({}), URL };
    vm.runInNewContext(esbuild.transformSync(fs.readFileSync(path.join(ROOT,
      'scripts/fixtures/c05-worker-rejection.js'), 'utf8'), { format: 'cjs' }).code, child);
    return child.module.exports;
  }, URL };
  vm.runInNewContext(esbuild.transformSync(fs.readFileSync(path.join(ROOT, SOURCE), 'utf8'),
    { format: 'cjs' }).code, sandbox);
  return sandbox.module.exports;
}

async function withDb(fn, readOnly = true) {
  const db = connection();
  try {
    await db.connect();
    await db.query(readOnly ? 'begin isolation level repeatable read read only' : 'begin');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: STAGING, environment: 'staging' }]);
    const result = await fn(db);
    await db.query(readOnly ? 'rollback' : 'commit');
    return result;
  } catch (error) { await db.query('rollback').catch(() => {}); throw error; }
  finally { await db.end(); }
}

async function preflight() {
  return withDb(async db => {
    const queues = (await db.query('select status,count(*)::int count from public.account_deletion_requests group by status order by status')).rows;
    assert.ok(queues.every(row => row.status === 'completed'), 'EXISTING_ACCOUNT_QUEUE_NOT_EMPTY');
    const flags = (await db.query("select key,enabled,metadata from public.feature_flags where key='media_cleanup_enabled'")).rows;
    assert.equal(flags.length, 1);
    assert.equal(flags[0].enabled, false);
    assert.notEqual(flags[0].metadata?.production_ready, true);
    const heartbeat = (await db.query("select count(*)::int count from public.operations_heartbeats where operation_key='account_deletion_worker'")).rows[0].count;
    assert.equal(heartbeat, 0, 'ACCOUNT_WORKER_BASELINE_CHANGED');
    const collision = (await db.query('select count(*)::int count from auth.users where email=$1', [EMAIL])).rows[0].count;
    assert.equal(collision, 0, 'FIXTURE_ALREADY_EXISTS_DO_NOT_REPEAT');
    const mediaQueue = (await db.query('select status,count(*)::int count from public.media_deletion_queue group by status order by status')).rows;
    const bucket = (await db.query("select id,public from storage.buckets where id='profile-photos'")).rows;
    assert.deepEqual(bucket, [{ id: 'profile-photos', public: false }]);
    return { queues, mediaQueue, flags, accountWorkerHeartbeatCount: heartbeat, privateBucket: true };
  });
}

async function prepare() {
  const state = await snapshot();
  assert.ok(!state.schedules || state.schedules.count === 0, 'SCHEDULE_PRESENT');
  const checks = await preflight();
  save('preparation.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PREPARED_NOT_EXECUTED',
    projectRef: STAGING, runId: crypto.randomUUID(), email: EMAIL, purpose: PURPOSE,
    checks, state,
    approval: 'Pending exact owner approval: create and permanently delete this one new hidden fixture account and its one artificial private image, invoke one exact hosted job, then close the temporary staging page.',
    boundaries: ['Read-only preparation. No account, image, queue entry, heartbeat or hosted worker request created.',
      'Do not change media cleanup flag, existing media queue, cron, worker secrets, admin, providers, production or mobile app.',
      'No fake success alert; external alert delivery remains separate acceptance.',
      'Use a pre-seeded artificial queue entry, not another A05 registration/self-service/retention test.'] });
  console.log(JSON.stringify({ status: 'PREPARED_NOT_EXECUTED', task: 'C05', checkedTables: Object.keys(state.tables).length, ...checks }));
}

function credential(service) {
  const value = new Entry(service, STAGING).getPassword();
  assert.ok(value, 'REQUIRED_STAGING_CREDENTIAL_MISSING');
  return value;
}

async function createFixture(resume = false, resumeJob = false) {
  assert.ok(process.argv.includes('--approved-one-fixture'), 'EXACT_OWNER_APPROVAL_REQUIRED');
  const prepared = evidence('preparation.json');
  assert.equal(prepared.email, EMAIL);
  assert.equal(prepared.projectRef, STAGING);
  if (!resume) {
    await preflight();
    const before = await snapshot();
    assert.deepEqual(before, prepared.state, 'STAGING_CHANGED_SINCE_PREPARATION');
  } else {
    assert.equal(evidence(resumeJob ? 'resume-stopped.json' : 'creation-stopped.json').phase,
      resumeJob ? 'seed-exact-artificial-job' : 'hide-new-profile');
    const existing = evidence('created-auth.json');
    assert.equal(existing.runId, prepared.runId);
    await withDb(async db => {
      const auth = (await db.query("select id,email,raw_user_meta_data->>'purpose' purpose,raw_user_meta_data->>'run_id' run_id from auth.users where id=$1", [existing.userId])).rows;
      assert.deepEqual(auth, [{ id: existing.userId, email: EMAIL, purpose: PURPOSE, run_id: existing.runId }]);
      const profile = (await db.query('select role,status,is_synthetic_user from public.profiles where user_id=$1', [existing.userId])).rows;
      assert.deepEqual(profile, [{ role: 'member', status: resumeJob ? 'deleted' : 'incomplete', is_synthetic_user: false }]);
      const counts = (await db.query(`select
        (select count(*)::int from public.media_assets where owner_id=$1) assets,
        (select count(*)::int from public.account_deletion_requests where user_id=$1 or id=$2) jobs,
        (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=$3) files`,
      [existing.userId, existing.requestId, existing.storagePath])).rows[0];
      assert.deepEqual(counts, { assets: 0, jobs: 0, files: resumeJob ? 1 : 0 }, 'PARTIAL_FIXTURE_CHANGED');
    });
    if (resumeJob) assert.equal(evidence('uploaded-image.json').storagePath, existing.storagePath);
  }
  // A durable attempt marker is written before any network write. An uncertain response must be reconciled, never retried.
  save(resumeJob ? 'job-resume-attempt.json' : resume ? 'resume-attempt.json' : 'creation-attempt.json', { taskId: 'C05', at: new Date().toISOString(), email: EMAIL, runId: prepared.runId,
    approval: 'Exact one-fixture approval supplied at execution; no general worker invocation permitted.' });
  const service = credential('kurdlove-supabase-service-role');
  async function request(route, body, raw = false, method = 'POST') {
    const response = await fetch(`https://${STAGING}.supabase.co${route}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: service, Authorization: `Bearer ${service}`,
        'Content-Type': raw ? 'image/png' : 'application/json', ...(raw ? { 'x-upsert': 'false' } : {}),
        ...(method === 'PATCH' ? { Prefer: 'return=representation' } : {}) },
      body: raw ? body : JSON.stringify(body),
    });
    assert.ok([200, 201].includes(response.status), `FIXTURE_HTTP_${response.status}`);
    return response.json();
  }
  let phase = 'create-auth';
  try {
    let fixture;
    if (resume) fixture = evidence('created-auth.json');
    else {
      const created = await request('/auth/v1/admin/users', {
        email: EMAIL, email_confirm: true, password: crypto.randomBytes(36).toString('base64url') + '!9a',
        user_metadata: { purpose: PURPOSE, run_id: prepared.runId },
      });
      assert.match(created.id, /^[0-9a-f-]{36}$/);
      assert.equal(created.email, EMAIL);
      fixture = { userId: created.id, email: EMAIL, runId: prepared.runId,
        storagePath: `${created.id}/c05-${prepared.runId}/one-artificial-image.png`,
        requestId: crypto.randomUUID(), mediaId: crypto.randomUUID() };
      save('created-auth.json', fixture);
    }
    phase = 'hide-new-profile';
    await withDb(async db => {
      const auth = (await db.query("select id,email,raw_user_meta_data->>'purpose' purpose,raw_user_meta_data->>'run_id' run_id from auth.users where id=$1", [fixture.userId])).rows;
      assert.deepEqual(auth, [{ id: fixture.userId, email: EMAIL, purpose: PURPOSE, run_id: fixture.runId }]);
    });
    if (!resumeJob) {
      const updated = await request(`/rest/v1/profiles?user_id=eq.${fixture.userId}&select=user_id,role,status,profile_visibility`,
        { status: 'deleted', profile_visibility: 'none', deleted_at: new Date().toISOString() }, false, 'PATCH');
      assert.deepEqual(updated, [{ user_id: fixture.userId, role: 'member', status: 'deleted', profile_visibility: 'none' }]);
    }
    phase = 'upload-artificial-image';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    if (!resumeJob) {
      await request(`/storage/v1/object/profile-photos/${fixture.storagePath}`, png, true);
      save('uploaded-image.json', { taskId: 'C05', bucket: 'profile-photos', storagePath: fixture.storagePath,
        bytes: png.length, sha256: sha(png), artificial: true });
    }
    phase = 'seed-exact-artificial-job';
    await withDb(async db => {
      assert.equal((await db.query("select count(*)::int count from public.profiles where user_id=$1 and role='member' and status='deleted' and profile_visibility='none'", [fixture.userId])).rows[0].count, 1);
      await db.query(`insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status)
        values ($1,$2,'profile-photos',$3,'image/png',$4,'hidden')`, [fixture.mediaId, fixture.userId, fixture.storagePath, png.length]);
      await db.query(`insert into public.account_deletion_requests(id,user_id,subject_hash,status,requested_at,scheduled_for,metadata)
        values ($1,$2,$3,'requested',now(),now(),$4::jsonb)`,
      [fixture.requestId, fixture.userId, sha(fixture.userId), JSON.stringify({ source: PURPOSE, run_id: fixture.runId })]);
    }, false);
    save('fixture.json', { taskId: 'C05', at: new Date().toISOString(), ...fixture });
    save('fixture-state.json', { taskId: 'C05', at: new Date().toISOString(), state: await snapshot() });
    console.log(JSON.stringify({ status: 'ONE_HIDDEN_FIXTURE_PREPARED_NOT_PROCESSED', requestId: fixture.requestId, userId: fixture.userId }));
  } catch (error) {
    save(resumeJob ? 'job-resume-stopped.json' : resume ? 'resume-stopped.json' : 'creation-stopped.json', { taskId: 'C05', at: new Date().toISOString(), phase,
      error: error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name,
      remaining: 'Read back only this email/run marker and exact saved IDs. Do not repeat creation, invoke a broad worker, or claim cleanup.' });
    throw error;
  }
}

async function validateFixture() {
  const fixture = evidence('fixture.json');
  assert.deepEqual(await snapshot(), evidence('fixture-state.json').state, 'STAGING_CHANGED_AFTER_FIXTURE_CREATION');
  return withDb(async db => {
    const auth = (await db.query("select id,email,raw_user_meta_data->>'purpose' purpose,raw_user_meta_data->>'run_id' run_id from auth.users where id=$1", [fixture.userId])).rows;
    assert.deepEqual(auth, [{ id: fixture.userId, email: EMAIL, purpose: PURPOSE, run_id: fixture.runId }]);
    const profiles = (await db.query('select role,status,profile_visibility,is_synthetic_user from public.profiles where user_id=$1', [fixture.userId])).rows;
    assert.deepEqual(profiles, [{ role: 'member', status: 'deleted', profile_visibility: 'none', is_synthetic_user: false }]);
    const assets = (await db.query('select id,bucket,storage_path from public.media_assets where owner_id=$1', [fixture.userId])).rows;
    assert.deepEqual(assets, [{ id: fixture.mediaId, bucket: 'profile-photos', storage_path: fixture.storagePath }]);
    assert.equal((await db.query('select count(*)::int count from public.media_variants where media_asset_id=$1', [fixture.mediaId])).rows[0].count, 0);
    assert.equal((await db.query("select count(*)::int count from storage.objects where bucket_id='profile-photos' and name=$1", [fixture.storagePath])).rows[0].count, 1);
    const queue = (await db.query('select id,user_id,status,legal_hold_reason,metadata,scheduled_for<=now() due from public.account_deletion_requests where id=$1', [fixture.requestId])).rows[0];
    const contract = { ...fixture, issuedAt: Date.now(), expiresAt: Date.now() + 2 * 60 * 60 * 1000 };
    loadProbe().assertQueue(contract, queue);
    assert.equal(queue.due, true);
    assert.equal((await db.query("select count(*)::int count from public.account_deletion_requests where status<>'completed' and id<>$1", [fixture.requestId])).rows[0].count, 0);
    return contract;
  });
}

async function adminAssets() {
  const baseline = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const response = await fetch(`${HOST}/admin/`, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  const html = Buffer.from(await response.arrayBuffer());
  assert.equal(sha(html), baseline.files.find(file => file.file === 'admin/index.html').sha256, 'CURRENT_ADMIN_CHANGED');
  const csp = response.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src 'none'|connect-src 'none'/);
  const { parse } = require('../apps/web/node_modules/next/dist/compiled/node-html-parser');
  const doc = parse(html.toString());
  const urls = [...new Set([...doc.querySelectorAll('script[src]'), ...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(element => element.getAttribute('src') || element.getAttribute('href')))];
  assert.equal(urls.length, 14);
  const assets = [];
  for (const url of urls) {
    assert.ok(url.startsWith('/_next/static/'));
    const asset = await fetch(HOST + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(asset.status, 200);
    const digest = sha(Buffer.from(await asset.arrayBuffer()));
    assert.equal(digest, baseline.files.find(file => file.file === url.slice(1))?.sha256, 'CURRENT_ADMIN_ASSET_CHANGED');
    assets.push({ url, sha256: digest });
  }
  return { htmlSha256: sha(html), csp, assets };
}

async function makePackage(closed = false) {
  const base = read('docs/verification/c05-worker-rejection-2026-10-20/closed-package.json');
  const bytes = fs.readFileSync(path.join(ROOT, base.archive));
  assert.equal(sha(bytes), base.archiveSha256);
  const archive = await JSZip.loadAsync(bytes);
  const preservedAdmin = await adminAssets();
  let contract;
  let files;
  if (closed) {
    files = { [`${PREFIX}/index.html`]: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>C05 job test closed</title><h1>C05 job test closed</h1><p>The test page is no longer active.</p><a href="/admin/">Return to admin</a></html>',
      [`${PREFIX}/probe.js`]: '/* C05 hosted job test closed. No executable code. */\n' };
  } else {
    contract = await validateFixture();
    const env = parseEnv(fs.readFileSync(path.join(ROOT, 'apps/web/.env.local'), 'utf8'));
    assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, `https://${STAGING}.supabase.co`);
    assert.equal(JSON.parse(Buffer.from(env.NEXT_PUBLIC_SUPABASE_ANON_KEY.split('.')[1], 'base64url')).role, 'anon');
    const build = await esbuild.build({ stdin: { contents: `import {startProbe} from './${SOURCE}'; startProbe(${JSON.stringify(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)},${JSON.stringify(contract)});`,
      resolveDir: ROOT, loader: 'js' }, bundle: true, platform: 'browser', format: 'iife', minify: true,
      write: false, sourcemap: false, nodePaths: [path.join(ROOT, 'apps/web/node_modules')] });
    files = { [`${PREFIX}/index.html`]: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>C05 one fixture job</title><h1>C05 one fixture job</h1><p id="status" role="status">Checking fixed scope...</p><button id="run" disabled>Permanently delete the one disposable test account and image</button><pre id="result" aria-live="polite"></pre><a href="/admin/">Return to admin</a><script src="./probe.js" defer></script></html>',
      [`${PREFIX}/probe.js`]: Buffer.from(build.outputFiles[0].contents) };
  }
  const originalFiles = Object.values(archive.files).filter(file => !file.dir && file.name !== '_headers');
  for (const [file, content] of Object.entries(files)) {
    assert.equal(archive.file(file), null, 'DIAGNOSTIC_PATH_COLLISION');
    archive.file(file, content);
  }
  archive.file('_headers', await archive.file('_headers').async('string') +
    `\n/${PREFIX}/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'none'; script-src ${closed ? "'none'" : "'self'"}; connect-src ${closed ? "'none'" : `https://${STAGING}.supabase.co`}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\n`);
  for (const file of originalFiles) assert.equal(sha(await archive.file(file.name).async('nodebuffer')), sha(await file.async('nodebuffer')));
  fs.mkdirSync(path.join(ROOT, TEMP), { recursive: true });
  const destination = `${TEMP}/admin-c05-job-${closed ? 'closed' : 'active'}.zip`;
  const zip = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(path.join(ROOT, destination), zip, { flag: 'wx' });
  save(closed ? 'closed-package.json' : 'package.json', {
    taskId: 'C05', at: new Date().toISOString(), status: 'PACKAGED_NOT_DEPLOYED', archive: destination,
    archiveSha256: sha(zip), baselineArchiveSha256: base.archiveSha256, unchangedBaselineFiles: originalFiles.length,
    contract, preservedAdmin, sourceSha256: sha(fs.readFileSync(path.join(ROOT, SOURCE))), route: `${HOST}/${PREFIX}/`,
    files: Object.entries(files).map(([file, content]) => ({ file, sha256: sha(content) })),
    boundary: 'Only this new temporary test prefix changes. Existing closed test prefix and normal admin files are preserved. No private credential in package.' });
  console.log(JSON.stringify({ status: 'PACKAGED_NOT_DEPLOYED', closed, unchangedBaselineFiles: originalFiles.length }));
}

async function verifyDelivery(closed = false) {
  const delivery = evidence(closed ? 'closed-package.json' : 'package.json');
  const results = [];
  for (const item of delivery.files) {
    const route = item.file.endsWith('index.html') ? item.file.slice(0, -10) : item.file;
    for (const fresh of [false, true]) {
      const response = await fetch(`${HOST}/${route}${fresh ? `?c05=${closed ? 'closed' : 'active'}-20261020` : ''}`,
        { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
      const digest = sha(Buffer.from(await response.arrayBuffer()));
      assert.equal(response.status, 200);
      if (!closed || fresh) assert.equal(digest, item.sha256, 'HOSTED_BYTES_DIFFER');
      assert.match(response.headers.get('cache-control') || '', /no-store/);
      const csp = response.headers.get('content-security-policy') || '';
      assert.match(csp, /default-src 'none'/);
      if (closed) { assert.match(csp, /script-src 'none'/); assert.match(csp, /connect-src 'none'/); }
      results.push({ file: item.file, fresh, status: response.status, sha256: digest, expectedBytes: digest === item.sha256, csp });
    }
  }
  save(closed ? 'closure-http.json' : 'delivery.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS',
    results, preservedAdmin: await adminAssets() });
}

async function finish() {
  const fixture = evidence('fixture.json');
  const observed = evidence('browser-observation.json');
  assert.equal(observed.requestId, fixture.requestId);
  assert.equal(observed.userId, fixture.userId);
  assert.equal(observed.runId, fixture.runId);
  assert.equal(observed.status, 'WORKER_RESPONSE_PASS_PENDING_INDEPENDENT_CHECK');
  loadProbe().verifyResponse(observed.httpStatus, observed.summary);
  const details = await withDb(async db => {
    const counts = (await db.query(`select
      (select count(*)::int from auth.users where id=$1 or email=$2) auth,
      (select count(*)::int from public.profiles where user_id=$1) profiles,
      (select count(*)::int from public.media_assets where owner_id=$1) media,
      (select count(*)::int from public.media_variants where media_asset_id=$3) variants,
      (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=$4) files`,
    [fixture.userId, EMAIL, fixture.mediaId, fixture.storagePath])).rows[0];
    assert.ok(Object.values(counts).every(value => value === 0), 'FIXTURE_RESIDUE_REMAINS');
    const receipt = (await db.query('select * from public.account_deletion_requests where id=$1', [fixture.requestId])).rows[0];
    assert.equal(receipt.status, 'completed'); assert.equal(receipt.user_id, null);
    assert.equal(receipt.subject_hash, sha(fixture.userId));
    assert.equal(receipt.failure_count, 0); assert.equal(receipt.last_error, null);
    assert.equal(receipt.metadata.source, PURPOSE);
    assert.equal(receipt.metadata.run_id, fixture.runId);
    assert.equal(receipt.metadata.identity_anonymized, true);
    assert.equal(receipt.metadata.files_removed, 1);
    assert.ok(receipt.metadata.worker_completed_at && receipt.completed_at);
    const heartbeat = (await db.query("select * from public.operations_heartbeats where operation_key='account_deletion_worker'")).rows[0];
    assert.ok(heartbeat?.last_started_at && heartbeat.last_succeeded_at);
    assert.ok(Date.parse(heartbeat.last_succeeded_at) >= Date.parse(observed.at));
    assert.equal(heartbeat.last_failed_at, null);
    assert.equal(heartbeat.last_error_code, null);
    assert.deepEqual(heartbeat.last_summary, observed.summary);
    const retained = {};
    for (const [table, clause, args] of [
      ['public.account_deletion_requests', 'id<>$1', [fixture.requestId]],
      ['public.operations_heartbeats', 'operation_key<>$1', ['account_deletion_worker']],
    ]) retained[table] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
      string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${table} t where ${clause}`, args)).rows[0];
    return { counts, receipt, heartbeat, retained };
  });
  const after = await snapshot();
  const before = evidence('preparation.json').state;
  const preserved = structuredClone(after);
  Object.assign(preserved.tables, details.retained);
  if (JSON.stringify(preserved) !== JSON.stringify(before)) {
    const fixtureState = evidence('fixture-state.json').state;
    const changes = Object.entries(preserved.tables).filter(([table, value]) =>
      JSON.stringify(value) !== JSON.stringify(before.tables[table])).map(([table, value]) => ({
      table, before: before.tables[table], afterFixtureSetup: fixtureState.tables[table], after: value,
    }));
    save('verification-failed.json', { taskId: 'C05', at: new Date().toISOString(),
      status: 'FAIL_UNRELATED_DATA_CHANGED_DURING_TEST_SETUP',
      observed, details, changes, state: after,
      preservedBaselineTables: Object.keys(before.tables).length - changes.length,
      nonTableStateUnchanged: ['admins', 'schedules', 'sessions', 'schema'].every(key =>
        JSON.stringify(before[key]) === JSON.stringify(after[key])),
      boundary: 'Worker success and genuine heartbeat are confirmed, but full test preservation fails. Do not repeat the job, restore guessed data, or accept these additional changes as expected.',
    });
  }
  assert.deepEqual(preserved, before, 'UNRELATED_DATA_OR_CONFIG_CHANGED');
  save('completion.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS_ONE_HOSTED_JOB_AND_REAL_HEARTBEAT',
    observed, details, unchangedBaselineTables: Object.keys(before.tables).length,
    allowedAdditions: ['One anonymized fixture deletion receipt', 'One genuine account_deletion_worker heartbeat'],
    remaining: ['Close the temporary test page and verify normal admin remains intact.',
      'Relevant external worker alert, separate media worker criteria and restore are not proven by this result.'],
    boundaries: ['No general worker queue request, no retries, no media flag activation, no schedule, no new admin.',
      'The actual hosted worker removed the fixture. Direct fixture creation is not another end-user deletion acceptance.'] });
  console.log('PASS_ONE_HOSTED_JOB_AND_REAL_HEARTBEAT');
}

async function investigate() {
  const prepared = evidence('preparation.json');
  const failed = evidence('verification-failed.json');
  assert.equal(failed.status, 'FAIL_UNRELATED_DATA_CHANGED_DURING_TEST_SETUP');
  const investigation = await withDb(async db => {
    const affected = {};
    for (const [table, sql] of [
      ['media_assets', 'select id,owner_id,status,deleted_at,created_at from public.media_assets where deleted_at >= $1 order by id'],
      ['media_deletion_queue', 'select id,media_asset_id,requested_by,reason,status,not_before,attempt_count,created_at,updated_at from public.media_deletion_queue where created_at >= $1 or updated_at >= $1 order by id'],
      ['post_media', 'select id,post_id,media_asset_id,deleted_at from public.post_media where deleted_at >= $1 order by id'],
      ['profile_photos', 'select id,user_id,media_asset_id,status,is_primary,deleted_at from public.profile_photos where deleted_at >= $1 order by id'],
    ]) affected[table] = (await db.query(sql, [prepared.at])).rows;
    const owners = [...new Set(affected.media_assets.map(row => row.owner_id))];
    const ownerState = (await db.query(`select user_id,role,status,profile_visibility,is_synthetic_user,
      is_internal_test_account,deleted_at,profile_completed_at is not null completed,
      completion_score,public.is_real_active_profile(user_id) active,
      public.is_real_available_profile(user_id) available from public.profiles
      where user_id=any($1::uuid[]) order by user_id`, [owners])).rows;
    const posts = (await db.query(`select id,author_id,status,deleted_at,
      public.is_real_active_profile(author_id) author_active from public.posts
      where id=any($1::uuid[]) order by id`, [affected.post_media.map(row => row.post_id)])).rows;
    const functions = (await db.query(`select p.proname name,p.prosrc body,
      pg_get_functiondef(p.oid) definition,p.prosecdef security_definer,p.proconfig config,
      p.proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname=any($1::text[]) order by p.proname`,
    [['cleanup_profile_media_dependents_trigger', 'cleanup_profile_secondary_dependents_trigger',
      'cleanup_profile_media_dependents', 'cleanup_orphan_media_visibility_dependents',
      'is_real_active_profile', 'is_unavailable_public_profile']])).rows;
    assert.equal(functions.length, 6);
    return { affected, ownerState, posts, functions };
  });
  const state = await snapshot();
  assert.deepEqual(state, failed.state, 'STAGING_CHANGED_DURING_READ_ONLY_INVESTIGATION');
  save('investigation.json', { taskId: 'C05', at: new Date().toISOString(),
    status: 'REPRODUCED_CROSS_PROFILE_MEDIA_SWEEP', ...investigation,
    observations: [
      'Queue, post_media and profile_photos changes already appear in fixture-state before the hosted worker invocation.',
      'Affected media deleted_at and new queue created_at share the profile-hiding transaction timestamp.',
      'Two existing profile lifecycle trigger functions invoke the unscoped orphan-media maintenance function.',
      'All original Auth users, profiles and storage.objects match the preparation fingerprints after the fixture was removed.',
      'Additional media queue entry remains pending; media cleanup flag is still false. No unrelated file deletion occurred.',
    ],
    limits: ['Prior per-row values were not saved; do not restore guessed status/primary flags.',
      'This is a failed full preservation test, despite successful one-job processing and heartbeat.',
      'No function, role, flag, schedule or existing row was modified by the investigation.'],
  });
  console.log(JSON.stringify({ status: 'REPRODUCED_CROSS_PROFILE_MEDIA_SWEEP',
    affectedCounts: Object.fromEntries(Object.entries(investigation.affected).map(([key, rows]) => [key, rows.length])),
    unchangedDuringInvestigation: true }));
}

async function selfTest() {
  const p = loadProbe();
  const c = { requestId: crypto.randomUUID(), userId: crypto.randomUUID(), runId: crypto.randomUUID(),
    email: EMAIL, issuedAt: 1000, expiresAt: 2000 };
  let checks = 0;
  const check = fn => { fn(); checks++; };
  check(() => p.assertPage(c, HOST, `/${PREFIX}/`, 1500));
  for (const change of [{ requestId: '' }, { requestId: null }, { userId: p.OWNER }, { runId: 'x' },
    { email: 'existing@example.com' }, { expiresAt: 1000 }, { expiresAt: 15000000 }, { issuedAt: NaN }]) {
    check(() => assert.throws(() => p.assertContract({ ...c, ...change })));
  }
  for (const args of [['http://localhost', `/${PREFIX}/`, 1500], [HOST, '/admin/', 1500],
    [HOST, `/${PREFIX}/`, 999], [HOST, `/${PREFIX}/`, 2000], [HOST, `/${PREFIX}/`, NaN]]) {
    check(() => assert.throws(() => p.assertPage(c, ...args)));
  }
  const url = `${p.API}/functions/v1/${p.WORKER}`;
  check(() => assert.equal(p.allowedRequest(c, url, { method: 'POST', body: p.workerBody(c) }), true));
  for (const body of ['{}', '{"limit":1}', JSON.stringify({ job_id: crypto.randomUUID(), limit: 1 }),
    JSON.stringify({ job_id: c.requestId, limit: 2 }), '', undefined]) {
    check(() => assert.equal(p.allowedRequest(c, url, { method: 'POST', body }), false));
  }
  for (const route of [url + '?limit=1', `${p.API}/functions/v1/process-media-deletions`,
    `${p.API}/rest/v1/rpc/service_claim_account_deletions`, `${p.API}/auth/v1/admin/users`,
    'https://example.com/functions/v1/process-account-deletions']) {
    check(() => assert.equal(p.allowedRequest(c, route, { method: 'POST', body: p.workerBody(c) }), false));
  }
  check(() => assert.equal(p.allowedRequest(c, url, { method: 'GET', body: p.workerBody(c) }), false));
  const queue = { id: c.requestId, user_id: c.userId, status: 'requested', legal_hold_reason: null,
    metadata: { source: PURPOSE, run_id: c.runId } };
  check(() => p.assertQueue(c, queue));
  for (const change of [{ id: crypto.randomUUID() }, { user_id: p.OWNER }, { status: 'completed' },
    { legal_hold_reason: 'hold' }, { metadata: { source: 'self_service', run_id: c.runId } },
    { metadata: { source: PURPOSE, run_id: 'other' } }]) {
    check(() => assert.throws(() => p.assertQueue(c, { ...queue, ...change })));
  }
  const summary = { claimed: 1, completed: 1, failed: 0, filesRemoved: 1 };
  check(() => p.verifyResponse(200, summary));
  for (const change of [{ claimed: 0 }, { completed: 0 }, { failed: 1 }, { filesRemoved: 0 }, { filesRemoved: 2 }]) {
    check(() => assert.throws(() => p.verifyResponse(200, { ...summary, ...change })));
  }
  check(() => assert.throws(() => p.verifyResponse(500, summary)));
  const { createClient } = require('../apps/web/node_modules/@supabase/supabase-js');
  let requests = 0;
  const client = createClient(p.API, 'public-test', { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      assert.ok(p.allowedRequest(c, input, init)); requests++;
      return new Response(JSON.stringify({ data: summary }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } } });
  const response = await client.functions.invoke(p.WORKER, { body: p.workerBody(c), headers: { 'Content-Type': 'application/json' } });
  p.verifyResponse(response.response.status, response.data?.data);
  assert.equal(requests, 1);
  save('local-checks.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS', guardChecks: checks,
    mockedSdkRequests: requests, realNetworkRequests: 0, sourceSha256: sha(fs.readFileSync(path.join(ROOT, SOURCE))) });
  console.log(JSON.stringify({ status: 'PASS', guardChecks: checks, mockedSdkRequests: requests, realNetworkRequests: 0 }));
}

async function main() {
  const mode = process.argv[2];
  assert.ok(process.argv.length === 3 || (['create', 'resume-fixture', 'resume-job'].includes(mode) && process.argv.length === 4), 'UNEXPECTED_ARGUMENTS');
  if (mode === 'prepare') return prepare();
  if (mode === 'self-test') return selfTest();
  if (mode === 'create') return createFixture();
  if (mode === 'resume-fixture') return createFixture(true);
  if (mode === 'resume-job') return createFixture(true, true);
  if (mode === 'package') return makePackage();
  if (mode === 'close-package') return makePackage(true);
  if (mode === 'delivery') return verifyDelivery();
  if (mode === 'closure') return verifyDelivery(true);
  if (mode === 'ready') { await validateFixture(); console.log('EXACT_FIXTURE_READY_NO_WORKER_CALLED'); return; }
  if (mode === 'finish') return finish();
  if (mode === 'investigate') return investigate();
  throw Error('UNKNOWN_MODE');
}
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C05_${error.code || error.message || error.name}`);
  process.exitCode = 1;
});
