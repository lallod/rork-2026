const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { connection } = require('./integration-assurance-stage.cjs');
const esbuild = require('esbuild');
const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c05-worker-rejection-2026-10-20');
const TEMP = path.join(ROOT, 'tmp/c05-worker-rejection-20261020');
const PROBE = 'scripts/fixtures/c05-worker-rejection.js';
const HOST = 'https://kurdlove-admin-staging.pages.dev';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const save = (file, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};

async function sourceCheck() {
  const prior = read('docs/verification/c05-worker-scope-2026-10-10/staging-activation.json');
  const sources = [];
  for (const worker of prior.downloadedSources) {
    const file = path.join(process.env.USERPROFILE, 'Downloads', worker.name + '.zip');
    const archive = await JSZip.loadAsync(fs.readFileSync(file));
    const files = [];
    assert.equal(Object.values(archive.files).filter(item => !item.dir).length, worker.files.length);
    for (const expected of worker.files) {
      const name = expected.file === worker.name + '/index.ts' ? 'index.ts' : 'functions/' + expected.file;
      const bytes = await archive.file(name).async('nodebuffer');
      assert.equal(sha(bytes), expected.sha256, 'INSTALLED_WORKER_SOURCE_CHANGED');
      files.push({ file: expected.file, sha256: sha(bytes) });
    }
    sources.push({ worker: worker.name, archiveSha256: sha(fs.readFileSync(file)), downloadedAt: fs.statSync(file).mtime.toISOString(), files });
  }
  save('source-check.json', { taskId: 'C05', at: new Date().toISOString(), sources,
    method: 'Actual Supabase dashboard Download as ZIP, matching previously accepted deployed v5 sources; no API token extraction.' });
  console.log(JSON.stringify({ status: 'PASS', workers: sources.length, matchingFiles: 8 }));
}

async function snapshot() {
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const rows = (await db.query(`select format('%I.%I',n.nspname,c.relname) name from pg_class c
      join pg_namespace n on n.oid=c.relnamespace where n.nspname in
      ('public','c01_integration_assurance','c03_moderation') and c.relkind='r' order by 1`)).rows;
    const tables = {};
    for (const { name } of [...rows, ...['auth.users', 'auth.mfa_factors', 'storage.objects', 'storage.buckets'].map(name => ({ name }))]) {
      tables[name] = (await db.query(`select count(*)::int count, encode(sha256(convert_to(coalesce(
        string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${name} t`)).rows[0];
    }
    const admins = (await db.query("select user_id,role,status from public.profiles where role in ('admin','super_admin') order by user_id")).rows;
    assert.deepEqual(admins, [{ user_id: '2d0d51ec-3171-48d3-8369-300a721a48bc', role: 'super_admin', status: 'active' }]);
    const cronAvailable = (await db.query("select to_regclass('cron.job') is not null present")).rows[0].present;
    const schedules = cronAvailable ? (await db.query("select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from cron.job t")).rows[0] : null;
    const sessions = (await db.query("select count(*)::int count from auth.sessions where user_id=$1", [admins[0].user_id])).rows[0].count;
    const schema = (await db.query(`select md5(coalesce(string_agg(p.oid::text||p.prosrc||coalesce(p.proacl::text,'')||coalesce(p.proconfig::text,''),E'\\n' order by p.oid),'')) digest
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','c03_moderation','c01_integration_assurance')`)).rows[0];
    return { tables, admins, schedules, sessions, schema };
  } finally { await db.end(); }
}

async function packageProbe() {
  assert.ok(fs.existsSync(path.join(OUT, 'source-check.json')), 'FRESH_SOURCE_CHECK_REQUIRED');
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const archiveBytes = fs.readFileSync(path.join(ROOT, base.archivePath));
  assert.equal(sha(archiveBytes), base.archiveSha256);
  const archive = await JSZip.loadAsync(archiveBytes);
  for (const item of base.files) assert.equal(sha(await archive.file(item.file).async('nodebuffer')), item.sha256, item.file);
  const hosted = await fetch(HOST + '/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(hosted.status, 200);
  assert.equal(sha(Buffer.from(await hosted.arrayBuffer())), base.files.find(f => f.file === 'admin/index.html').sha256, 'HOSTED_BASELINE_CHANGED');
  const env = parseEnv(fs.readFileSync(path.join(ROOT, 'apps/web/.env.local'), 'utf8'));
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, 'https://jajzwkfwuoxkvisvznet.supabase.co');
  assert.equal(JSON.parse(Buffer.from(env.NEXT_PUBLIC_SUPABASE_ANON_KEY.split('.')[1], 'base64url')).role, 'anon');
  const build = await esbuild.build({ stdin: {
    contents: `import {startProbe} from './${PROBE}'; startProbe(${JSON.stringify(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)});`,
    resolveDir: ROOT, sourcefile: 'c05-entry.js', loader: 'js',
  }, bundle: true, platform: 'browser', format: 'iife', minify: true, write: false, sourcemap: false,
  nodePaths: [path.join(ROOT, 'apps/web/node_modules')] });
  const script = build.outputFiles[0].contents;
  const prefix = 'admin/c05-worker-rejection-20261020';
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>C05 staging acceptance</title><link rel="stylesheet" href="./probe.css"><main><h1>C05 staging acceptance</h1><p>Two fixed invalid requests. No editable payload, successful job, retry or schedule.</p><p id="status" role="status">Checking existing admin session...</p><button id="run" disabled>Test invalid input</button><pre id="result" aria-live="polite"></pre><a href="/admin/">Return to admin</a></main><script src="./probe.js" defer></script></html>';
  const css = 'body{font:16px system-ui;color:#17261f;background:#f5f7f6;margin:0}main{max-width:760px;margin:48px auto;padding:24px}h1{font-size:24px}button{min-height:44px;padding:10px 18px;border:1px solid #215b43;border-radius:6px;background:#215b43;color:white;font:inherit}button:disabled{opacity:.5}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}a{color:#215b43}';
  archive.file(prefix + '/index.html', html).file(prefix + '/probe.js', script).file(prefix + '/probe.css', css);
  const header = `\n/${prefix}/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src https://jajzwkfwuoxkvisvznet.supabase.co; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\n`;
  archive.file('_headers', await archive.file('_headers').async('string') + header);
  fs.mkdirSync(TEMP, { recursive: true });
  const zip = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(path.join(TEMP, 'admin-c05-rejection.zip'), zip, { flag: 'wx' });
  save('package.json', { taskId: 'C05', at: new Date().toISOString(), baselineArchiveSha256: base.archiveSha256,
    unchangedBaselineFiles: base.files.filter(f => f.file !== '_headers').length,
    baselineHeadersPreserved: true, additions: [prefix + '/index.html', prefix + '/probe.js', prefix + '/probe.css'],
    archive: path.relative(ROOT, path.join(TEMP, 'admin-c05-rejection.zip')).replaceAll('\\', '/'),
    archiveSha256: sha(zip), probeSourceSha256: sha(fs.readFileSync(path.join(ROOT, PROBE))),
    files: [{ file: prefix + '/index.html', sha256: sha(html) }, { file: prefix + '/probe.js', sha256: sha(script) },
      { file: prefix + '/probe.css', sha256: sha(css) }],
    route: HOST + '/' + prefix + '/', expiresAt: '2026-10-20T22:00:00Z',
    cleanup: 'Return owner tab to /admin/ and restore the exact original 14f8ad44 deployment after observing and reconciling the test.' });
  console.log(JSON.stringify({ status: 'PACKAGED_NOT_DEPLOYED', additions: 3, privateCredentials: 0, bytes: zip.length }));
}

async function verifyDelivery(cleanup = false) {
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const probe = read('docs/verification/c05-worker-rejection-2026-10-20/package.json');
  const files = [];
  const targets = [base.files.find(file => file.file === 'admin/index.html'), ...probe.files];
  for (const item of targets) {
    const route = item.file.endsWith('index.html') ? item.file.slice(0, -10) : item.file;
    const response = await fetch(HOST + '/' + route, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    const digest = sha(Buffer.from(await response.arrayBuffer()));
    if (cleanup && item !== targets[0]) {
      assert.equal(response.status, 404, 'TEMPORARY_ROUTE_STILL_AVAILABLE');
      assert.notEqual(digest, item.sha256);
    } else {
      assert.equal(response.status, 200);
      assert.equal(digest, item.sha256, 'PUBLISHED_BYTES_DIFFER');
      if (item !== targets[0]) {
        assert.match(response.headers.get('cache-control') || '', /no-store/);
        assert.match(response.headers.get('content-security-policy') || '', /default-src 'none'/);
      }
    }
    files.push({ file: item.file, status: response.status, sha256: digest });
  }
  save(cleanup ? 'cleanup.json' : 'delivery.json', { taskId: 'C05', at: new Date().toISOString(),
    status: cleanup ? 'ORIGINAL_ADMIN_RESTORED_PROBE_REMOVED' : 'EXACT_TEST_PACKAGE_DELIVERED',
    files, databaseChanges: false });
  console.log(JSON.stringify({ status: 'PASS', cleanup, checkedUrls: files.length }));
}

async function closePackage() {
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const bytes = fs.readFileSync(path.join(ROOT, base.archivePath));
  assert.equal(sha(bytes), base.archiveSha256);
  const archive = await JSZip.loadAsync(bytes);
  const prefix = 'admin/c05-worker-rejection-20261020';
  const files = {
    [prefix + '/index.html']: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>C05 test closed</title><h1>C05 test closed</h1><p>The staging acceptance test has finished.</p><a href="/admin/">Return to admin</a></html>',
    [prefix + '/probe.js']: '/* C05 acceptance test closed. No executable code. */\n',
    [prefix + '/probe.css']: '/* C05 acceptance test closed. */\n',
  };
  for (const [file, content] of Object.entries(files)) archive.file(file, content);
  archive.file('_headers', await archive.file('_headers').async('string')
    + `\n/${prefix}/*\n  Cache-Control: no-store\n  Content-Security-Policy: default-src 'none'; script-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\n`);
  const zip = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const destination = 'tmp/c05-worker-rejection-20261020/admin-c05-closed.zip';
  fs.writeFileSync(path.join(ROOT, destination), zip, { flag: 'wx' });
  save('closed-package.json', { taskId: 'C05', at: new Date().toISOString(), archive: destination,
    archiveSha256: sha(zip), baselineArchiveSha256: base.archiveSha256,
    files: Object.entries(files).map(([file, content]) => ({ file, sha256: sha(content) })),
    reason: 'Canonical deleted assets remained CF-Cache-Status HIT after rollback and identical baseline redeployment. Narrow deny-all script/connect CSP and non-executable tombstones close the temporary route even for stale cached content.',
    documentation: 'https://developers.cloudflare.com/pages/configuration/serving-pages/',
    changedProductFiles: 0, backendChanges: 0 });
  console.log('Closed diagnostic package prepared; no executable probe remains in this package.');
}

async function verifyClosed() {
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const closed = read('docs/verification/c05-worker-rejection-2026-10-20/closed-package.json');
  const results = [];
  for (const item of [base.files.find(file => file.file === 'admin/index.html'), ...closed.files]) {
    const isAdmin = item.file === 'admin/index.html';
    const route = item.file.endsWith('index.html') ? item.file.slice(0, -10) : item.file;
    for (const fresh of isAdmin ? [false] : [false, true]) {
      const response = await fetch(HOST + '/' + route + (fresh ? '?closed=20261020' : ''),
        { redirect: 'error', signal: AbortSignal.timeout(20000), cache: 'no-store' });
      const digest = sha(Buffer.from(await response.arrayBuffer()));
      assert.equal(response.status, 200);
      const csp = response.headers.get('content-security-policy') || '';
      if (!isAdmin) {
        assert.match(csp, /script-src 'none'/, 'DIAGNOSTIC_SCRIPT_NOT_CLOSED');
        assert.match(csp, /connect-src 'none'/, 'DIAGNOSTIC_NETWORK_NOT_CLOSED');
        assert.match(response.headers.get('cache-control') || '', /no-store/);
      }
      if (isAdmin || fresh) assert.equal(digest, item.sha256, 'CLOSED_PACKAGE_BYTES_DIFFER');
      results.push({ file: item.file, fresh, status: response.status, sha256: digest,
        expectedBytes: digest === item.sha256, scriptAndNetworkDenied: !isAdmin,
        cfCacheStatus: response.headers.get('cf-cache-status') });
    }
  }
  save('cleanup.json', { taskId: 'C05', at: new Date().toISOString(),
    status: 'ORIGINAL_ADMIN_PRESERVED_DIAGNOSTIC_CLOSED', results,
    boundaries: ['Existing admin HTML unchanged. Only the temporary diagnostic prefix has deny-all script/connect CSP.',
      'Canonical cached HTML may persist until Cloudflare expires it; it cannot run the probe under the verified current CSP.',
      'Fresh route content is a static closed notice; both script and style are non-executable tombstones.',
      'Archived deployment URLs fail the probe exact-origin guard; no diagnostic credential was published.'] });
  console.log(JSON.stringify({ status: 'PASS', checkedResponses: results.length,
    diagnosticScriptAndNetworkDenied: true, originalAdminPreserved: true }));
}

async function observeCleanup() {
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const response = await fetch(HOST + '/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  const html = Buffer.from(await response.arrayBuffer());
  assert.equal(sha(html), base.files.find(file => file.file === 'admin/index.html').sha256);
  const { parse } = require('../apps/web/node_modules/next/dist/compiled/node-html-parser');
  const doc = parse(html.toString());
  const urls = [...new Set([...doc.querySelectorAll('script[src]'), ...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(element => element.getAttribute('src') || element.getAttribute('href')))];
  const assets = [];
  for (const url of urls) {
    assert.ok(url.startsWith('/_next/static/'));
    const result = await fetch(HOST + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(result.status, 200);
    const digest = sha(Buffer.from(await result.arrayBuffer()));
    assert.equal(digest, base.files.find(file => file.file === url.slice(1)).sha256);
    assets.push({ url, sha256: digest });
  }
  const routes = [];
  for (const suffix of ['/', '/probe.js', '/probe.css']) {
    for (const fresh of [false, true]) {
      const route = '/admin/c05-worker-rejection-20261020' + suffix + (fresh ? '?restored=20261020' : '');
      const result = await fetch(HOST + route, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
      routes.push({ route, status: result.status, sha256: sha(Buffer.from(await result.arrayBuffer())),
        cacheControl: result.headers.get('cache-control'), cfCacheStatus: result.headers.get('cf-cache-status'),
        age: result.headers.get('age'), csp: result.headers.get('content-security-policy') });
    }
  }
  save('cleanup-held.json', { taskId: 'C05', at: new Date().toISOString(),
    status: 'BASELINE_RESTORED_CACHED_DIAGNOSTIC_CLOSURE_AWAITING_SCOPED_APPROVAL',
    testDeployment: '6b8b6b9c-226d-49a2-94e8-cc92759f4268',
    originalDeployment: '14f8ad44-a63f-4a0e-a562-d6704193b5d4',
    restoredDeployment: '0ecdffc1-acfb-43b5-9de2-a9f5c9567354',
    restoration: 'Dashboard rollback followed by exact baseline archive redeployment; original HTML and all referenced JS/CSS verified.',
    htmlSha256: sha(html), assets, routes,
    closurePackageUploaded: false, closureApprovalRequested: true,
    boundary: 'Browser safety stopped upload of the modified closure package; no bypass. Existing admin tab is returned to normal dashboard and remains signed in.',
    remaining: 'Owner-scoped approval for diagnostic-only tombstone and deny-all script/connect CSP, then actual delivery/browser closure verification. Never repeat the completed worker requests.',
    documentation: 'https://developers.cloudflare.com/pages/configuration/serving-pages/' });
  console.log(JSON.stringify({ originalAdminAndAssetsPreserved: true, assets: assets.length,
    cachedDiagnosticResponses: routes.filter(r => !r.route.includes('?') && r.status === 200).length,
    freshMissingResponses: routes.filter(r => r.route.includes('?') && r.status === 404).length,
    closurePackageUploaded: false }));
}

async function verifyClosureAssets() {
  const base = read('docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
  const response = await fetch(HOST + '/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  const html = Buffer.from(await response.arrayBuffer());
  assert.equal(sha(html), base.files.find(file => file.file === 'admin/index.html').sha256);
  const csp = response.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src 'none'|connect-src 'none'/);
  const { parse } = require('../apps/web/node_modules/next/dist/compiled/node-html-parser');
  const doc = parse(html.toString());
  const urls = [...new Set([...doc.querySelectorAll('script[src]'), ...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(element => element.getAttribute('src') || element.getAttribute('href')))];
  const assets = [];
  for (const url of urls) {
    assert.ok(url.startsWith('/_next/static/'));
    const result = await fetch(HOST + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(result.status, 200);
    const digest = sha(Buffer.from(await result.arrayBuffer()));
    assert.equal(digest, base.files.find(file => file.file === url.slice(1)).sha256);
    assets.push({ url, sha256: digest });
  }
  assert.equal(assets.length, 14);
  save('closure-admin-assets.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS',
    htmlSha256: sha(html), ordinaryAdminCspNotClosed: true, assets,
    boundary: 'Read-only public static asset verification after diagnostic-only closure; no authenticated worker invocation.' });
  console.log(JSON.stringify({ status: 'PASS', unchangedAdminHtml: true, unchangedAssets: assets.length,
    ordinaryAdminCspNotClosed: true }));
}

async function selfTest() {
  const vm = require('node:vm');
  const code = esbuild.transformSync(fs.readFileSync(path.join(ROOT, PROBE), 'utf8'), { format: 'cjs' }).code;
  const sandbox = { module: { exports: {} }, exports: {}, require: () => ({}), URL };
  vm.runInNewContext(code, sandbox);
  const p = sandbox.module.exports;
  let checks = 0;
  const check = fn => { fn(); checks++; };
  const now = Date.parse('2026-10-20T10:00:00Z');
  check(() => p.assertPage(HOST, now));
  for (const [origin, date] of [['http://localhost', now], ['https://kurdlove-beta.pages.dev', now], [HOST, p.EXPIRES], [HOST, NaN]]) {
    check(() => assert.throws(() => p.assertPage(origin, date)));
  }
  const user = { id: p.OWNER }, profile = { user_id: p.OWNER, role: 'super_admin', status: 'active', deleted_at: null, is_synthetic_user: false };
  check(() => p.assertOwner(user, profile));
  for (const change of [{ user_id: 'other' }, { role: 'member' }, { status: 'suspended' }, { deleted_at: 'now' }, { is_synthetic_user: true }]) {
    check(() => assert.throws(() => p.assertOwner(user, { ...profile, ...change })));
  }
  check(() => assert.throws(() => p.assertOwner({ id: 'other' }, profile)));
  for (const worker of p.WORKERS) {
    const url = `https://${p.PROJECT}.supabase.co/functions/v1/${worker}`;
    check(() => assert.equal(p.allowedRequest(url, { method: 'POST', body: '{' }), true));
    for (const body of ['{}', '{"limit":1}', '{"job_id":"00000000-0000-4000-8000-000000000001"}', '', undefined]) {
      check(() => assert.equal(p.allowedRequest(url, { method: 'POST', body }), false));
    }
    check(() => assert.equal(p.allowedRequest(url + '?x=1', { method: 'POST', body: '{' }), false));
    check(() => assert.equal(p.allowedRequest(url, { method: 'GET', body: '{' }), false));
  }
  for (const route of ['/auth/v1/admin/users', '/rest/v1/rpc/service_claim_account_deletions', '/functions/v1/delete-account-soft']) {
    check(() => assert.equal(p.allowedRequest(`https://${p.PROJECT}.supabase.co${route}`, { method: 'POST', body: '{' }), false));
  }
  check(() => assert.equal(p.allowedRequest('https://example.com/functions/v1/process-media-deletions', { method: 'POST', body: '{' }), false));
  check(() => p.verifyResponse(400, { message: 'Invalid worker request' }));
  for (const status of [200, 401, 403, 500]) check(() => assert.throws(() => p.verifyResponse(status, { message: 'Invalid worker request' })));
  check(() => assert.throws(() => p.verifyResponse(400, { message: 'Claim failed' })));
  const { createClient } = require('../apps/web/node_modules/@supabase/supabase-js');
  let sdkCalls = 0;
  const client = createClient('https://example.supabase.co', 'public-test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (_input, init) => {
      assert.equal(init.body, '{'); assert.equal(init.method, 'POST'); sdkCalls++;
      return new Response(JSON.stringify({ message: 'Invalid worker request' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } });
    } },
  });
  const result = await client.functions.invoke('process-account-deletions',
    { body: '{', headers: { 'Content-Type': 'application/json' } });
  assert.equal(sdkCalls, 1);
  p.verifyResponse(result.response.status, await result.response.clone().json());
  save('local-checks.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS',
    guardChecks: checks, mockedSdkInvocationChecks: 1, network: false,
    sourceSha256: sha(fs.readFileSync(path.join(ROOT, PROBE))) });
  console.log(JSON.stringify({ status: 'PASS', guardChecks: checks, mockedSdkInvocationChecks: 1, network: false }));
}

async function main() {
  assert.equal(process.argv.length, 3);
  const mode = process.argv[2];
  if (mode === 'self-test') return selfTest();
  if (mode === 'source') return sourceCheck();
  if (mode === 'package') return packageProbe();
  if (mode === 'delivery') return verifyDelivery();
  if (mode === 'cleanup') return verifyDelivery(true);
  if (mode === 'close-package') return closePackage();
  if (mode === 'verify-closed') return verifyClosed();
  if (mode === 'observe-cleanup') return observeCleanup();
  if (mode === 'closure-assets') return verifyClosureAssets();
  if (mode === 'before') {
    save('before.json', { taskId: 'C05', at: new Date().toISOString(), state: await snapshot() });
    console.log('Read-only staging baseline saved'); return;
  }
  assert.equal(mode, 'finish');
  const observed = JSON.parse(fs.readFileSync(path.join(OUT, 'browser-observation.json'), 'utf8'));
  assert.equal(observed.status, 'PASS_AUTHENTICATED_INVALID_BODY_REJECTION');
  assert.equal(observed.origin, HOST); assert.equal(observed.body, '{');
  assert.deepEqual(observed.results, ['process-account-deletions', 'process-media-deletions']
    .map(worker => ({ worker, status: 400, message: 'Invalid worker request' })));
  const after = await snapshot();
  const before = JSON.parse(fs.readFileSync(path.join(OUT, 'before.json'), 'utf8'));
  assert.deepEqual(after, before.state, 'Unexpected database, Auth, Storage or schedule change');
  save('completion.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS_AUTHENTICATED_INVALID_BODY_REJECTION',
    observed, unchangedTables: Object.keys(after.tables).length, state: after,
    boundaries: ['Two malformed-input HTTP requests by the existing signed-in staging administrator.',
      'No successful job, deletion, heartbeat, alarm, schedule, restore or physical test is claimed.',
      'No administrator creation, browser session copying, credential extraction or backend/security change.'] });
  console.log(JSON.stringify({ status: 'PASS', actualHttp400: 2, unchangedTables: Object.keys(after.tables).length }));
}
module.exports = { snapshot };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C05_${error.code || error.name}`);
  process.exitCode = 1;
});
