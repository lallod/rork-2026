const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const http = require('node:http'), net = require('node:net'), ts = require('typescript'), esbuild = require('esbuild');
const { ROOT, hash, isolatedDatabase } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { compileRuntime } = require('./admin-language-runtime-package.cjs');
const DIR = 'supabase/candidates/c02-language-release/';
const checks = [], sources = new Set();
function load(file) {
  const compiled = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [file], bundle: true, write: false,
    platform: 'node', target: 'node22', format: 'cjs', packages: 'external', metafile: true });
  Object.keys(compiled.metafile.inputs).forEach(file => sources.add(file));
  const mod = { exports: {} }; new Function('require','module','exports', compiled.outputFiles[0].text)(require, mod, mod.exports);
  return mod.exports;
}
const { startLanguageRuntime } = load(DIR + 'runtime.ts');
const { parseLanguageRuntimeConfig, languageRuntimeDatabase } = load(DIR + 'runtimeConfig.ts');
const { runLanguageRuntime } = load(DIR + 'runtimeEntry.ts');
const { createLanguageReleaseGateway } = load(DIR + 'gateway.ts');
const project = 'jajzwkfwuoxkvisvznet', apiOrigin = 'https://language.fixture.invalid', adminOrigin = 'https://admin.fixture.invalid';
const build = { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ',
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fixture-font', publicOrigin: apiOrigin, sources: ['Hello'] };
const key = changes => 'e30.' + Buffer.from(JSON.stringify({ role: 'anon', ref: project, exp: Math.floor(Date.now()/1000)+3600, ...changes })).toString('base64url') + '.fixture';
const config = (port, changes = {}) => ({ format: 'kurdlove.language-runtime.v1', projectRef: project,
  releaseEnabled: false, deliveryEnabled: false, apiOrigin, adminOrigin, publicKey: '', port, build, ...changes });
async function freePort() {
  const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
async function request(port, target, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method: options.method || 'GET', agent: false,
      headers: { Host: new URL(apiOrigin).host, ...options.headers } }, response => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }));
      response.on('error', reject);
    });
    req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('Test request timed out')));
    if (options.body !== undefined) req.write(options.body); req.end();
  });
}
async function raw(port, text) {
  return new Promise((resolve, reject) => {
    let body = ''; const socket = net.createConnection(port, '127.0.0.1', () => socket.end(text));
    socket.on('data', chunk => { body += chunk.toString(); }); socket.on('error', reject);
    socket.on('close', () => resolve(body)); socket.setTimeout(5000, () => socket.destroy(new Error('Raw request timeout')));
  });
}
async function check(name, work) {
  try { await work(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, detail: error.message }); throw error; }
}
async function main() {
  const out = outputPath(process.argv.slice(2)), resources = []; let db;
  try {
    await check('Strict TypeScript for the complete Node entrypoint', () => {
      const program = ts.createProgram([path.join(ROOT, DIR, 'runtimeEntry.ts')], { noEmit: true, strict: true,
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10,
        allowImportingTsExtensions: true, esModuleInterop: true, skipLibCheck: true, types: ['node'],
        typeRoots: [path.resolve(path.dirname(require.resolve('@types/node/package.json', { paths: [path.join(ROOT, 'apps/api')] })), '..')],
        lib: ['lib.es2022.d.ts','lib.dom.d.ts','lib.dom.iterable.d.ts'] });
      const diagnostics = ts.getPreEmitDiagnostics(program);
      assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCurrentDirectory: () => ROOT, getCanonicalFileName: value => value, getNewLine: () => '\n' }));
    });
    await check('Explicit staging configuration rejects typos, coerced gates, wrong origin/project and owner key', () => {
      assert.equal(parseLanguageRuntimeConfig(config(12000)).releaseEnabled, false);
      for (const change of [{ projectRef: 'other' }, { releaseEnabled: 'true' }, { deliveryEnabled: 1 }, { port: 80 },
        { apiOrigin: 'http://unsafe.invalid' }, { apiOrigin: 'https://other.invalid' }, { password: 'secret' },
        { releaseEnabled: true, publicKey: key({ role: 'service_role' }) }, { releaseEnabled: true, publicKey: key({ ref: 'other' }) },
        { releaseEnabled: true, publicKey: key({ exp: 1 }) }]) assert.throws(() => parseLanguageRuntimeConfig(config(12000, change)));
      assert.equal(parseLanguageRuntimeConfig(config(12000, { releaseEnabled: true, publicKey: key() })).releaseEnabled, true);
    });
    await check('Dedicated secrets cannot become generic database URLs, privileged usernames or shared passwords', () => {
      const release = languageRuntimeDatabase('release', { releasePassword: 'r'.repeat(40) });
      assert.equal(release.user, 'language_release_connection.' + project);
      assert.equal(release.host, 'aws-0-eu-central-1.pooler.supabase.com'); assert.equal(release.port, 5432);
      assert.equal(release.connectionString, undefined);
      assert.throws(() => languageRuntimeDatabase('delivery', { releasePassword: 'r'.repeat(40) }));
      assert.throws(() => languageRuntimeDatabase('release', { releasePassword: 'r'.repeat(40), deliveryPassword: 'r'.repeat(40) }));
      assert.throws(() => languageRuntimeDatabase('release', { releasePassword: 'short' }));
    });
    let port = await freePort();
    const disabled = await startLanguageRuntime(config(port), new Proxy({}, { get() { throw new Error('Disabled runtime read secret'); } })); resources.push(disabled);
    await check('Real disabled HTTP listener exposes only generic liveness, no database/user activation', async () => {
      const health = await request(port, '/healthz'); assert.equal(health.status, 200);
      assert.deepEqual(JSON.parse(health.body), { status: 'ok', mode: 'disabled' });
      assert.equal(health.headers['cache-control'], 'no-store');
      assert.equal((await request(port, '/admin/language-release/state', { method: 'POST', body: '{}' })).status, 503);
      assert.equal((await request(port, '/language-releases/' + build.scope + '.json?nonce=' + 'a'.repeat(64))).status, 404);
      assert.equal((await request(port, '/api/auth/login', { method: 'POST' })).status, 404);
    });
    await check('Preflight retains the exact existing admin CORS policy; no wildcard or cookie credentials', async () => {
      const yes = await request(port, '/admin/language-release/command', { method: 'OPTIONS', headers: { Origin: adminOrigin } });
      assert.equal(yes.status, 204); assert.equal(yes.headers['access-control-allow-origin'], adminOrigin);
      assert.equal(yes.headers['access-control-allow-credentials'], undefined);
      const no = await request(port, '/admin/language-release/command', { method: 'OPTIONS', headers: { Origin: 'https://other.invalid' } });
      assert.equal(no.status, 403); assert.equal(no.headers['access-control-allow-origin'], undefined);
    });
    await check('Wrong Host, duplicate security headers and ambiguous URL forms are rejected on actual sockets', async () => {
      assert.equal((await request(port, '/healthz', { headers: { Host: 'evil.invalid', 'X-Forwarded-Host': new URL(apiOrigin).host } })).status, 400);
      for (const target of ['//evil.invalid/healthz','/a/../healthz','/%68ealthz','https://evil.invalid/healthz']) {
        assert.equal((await request(port, target)).status, 400);
      }
      for (const header of ['Host: evil.invalid','Authorization: one\r\nAuthorization: two','Origin: one\r\nOrigin: two']) {
        assert.match(await raw(port, `GET /healthz HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\n${header}\r\nConnection: close\r\n\r\n`), /HTTP\/1.1 400/);
      }
    });
    await check('Expectation, request smuggling, oversize headers and GET bodies stop before dispatch', async () => {
      assert.match(await raw(port, `POST /admin/language-release/command HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\nExpect: 100-continue\r\nContent-Length: 1\r\n\r\nx`), /HTTP\/1.1 417/);
      assert.match(await raw(port, `POST /admin/language-release/command HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\nContent-Length: 1\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n`), /HTTP\/1.1 400/);
      assert.match(await raw(port, `GET /healthz HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\nX-Huge: ${'a'.repeat(17000)}\r\n\r\n`), /HTTP\/1.1 400/);
      assert.equal((await request(port, '/language-packs/' + 'c'.repeat(64) + '.json', { headers: { 'Content-Length': '1' }, body: 'x' })).status, 400);
    });
    await check('Port collision closes both prepared resources and never changes ports silently', async () => {
      let closed = 0;
      await assert.rejects(() => startLanguageRuntime(config(port), {}, async () => ({
        release: { handle: async () => new Response(), close: async () => { closed++; } },
        delivery: { handle: async () => new Response(), close: async () => { closed++; } },
      })), /listener unavailable/); assert.equal(closed, 2);
    });
    await disabled.close(); resources.pop();
    let closed = 0, seen = [], mode = 'echo', entered, done;
    const factory = async () => {
      const endpoint = { close: async () => { closed++; }, handle: async req => {
        seen.push({ url: req.url, authorization: req.headers.get('authorization'), forwarded: req.headers.get('x-forwarded-host'), cookie: req.headers.get('cookie') });
        if (mode === 'error') throw new Error('postgres://private-secret');
        if (mode === 'cancel') return new Promise(resolve => { entered(); req.signal.addEventListener('abort', () => { done(); resolve(new Response('cancelled')); }, { once: true }); });
        if (mode === 'wait') await new Promise(resolve => { waiters.push(resolve); });
        return new Response(JSON.stringify({ body: await req.text() }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } }; return { release: endpoint, delivery: endpoint };
    };
    port = await freePort(); let waiters = [];
    const active = await startLanguageRuntime(config(port, { releaseEnabled: true, deliveryEnabled: true, publicKey: key() }), {}, factory); resources.push(active);
    await check('Real streamed HTTP preserves body and bearer token but ignores cookies/forwarded host', async () => {
      const result = await request(port, '/admin/language-release/command', { method: 'POST', body: 'Sorani fixture',
        headers: { Authorization: 'Bearer fixture', 'X-Forwarded-Host': 'evil.invalid', Cookie: 'secret', 'Content-Type': 'application/json' } });
      assert.equal(result.status, 200); assert.deepEqual(JSON.parse(result.body), { body: 'Sorani fixture' });
      assert.deepEqual(seen.at(-1), { url: apiOrigin + '/admin/language-release/command', authorization: 'Bearer fixture', forwarded: null, cookie: null });
    });
    await check('Uncaught handler errors remain generic and never expose credentials', async () => {
      mode = 'error'; const result = await request(port, '/admin/language-release/state', { method: 'POST', body: '{}' });
      assert.equal(result.status, 503); assert.deepEqual(JSON.parse(result.body), { error: 'UNAVAILABLE' }); mode = 'echo';
    });
    await check('Disconnect propagates cancellation without retrying a command', async () => {
      mode = 'cancel'; const count = seen.length;
      const started = new Promise(resolve => { entered = resolve; }), cancelled = new Promise(resolve => { done = resolve; });
      const socket = net.createConnection(port, '127.0.0.1', () => socket.write(`POST /admin/language-release/command HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\nContent-Length: 2\r\n\r\n{}`));
      socket.on('error', () => {}); await started; socket.destroy(); await cancelled;
      assert.equal(seen.length, count + 1); mode = 'echo';
    });
    await check('Runtime admission is bounded and restores capacity after requests complete', async () => {
      mode = 'wait'; const pending = Array.from({ length: 16 }, () => request(port, '/admin/language-release/state', { method: 'POST', body: '{}' }));
      try {
        for (let n = 0; n < 100 && waiters.length !== 16; n++) await new Promise(resolve => setTimeout(resolve, 10));
        assert.equal(waiters.length, 16);
        assert.equal((await request(port, '/admin/language-release/state', { method: 'POST', body: '{}' })).status, 429);
      } finally { waiters.forEach(resolve => resolve()); mode = 'echo'; await Promise.all(pending); }
      assert.equal((await request(port, '/healthz')).status, 200);
    });
    await check('Shutdown is idempotent, closes resources and releases the port', async () => {
      assert.equal(active.close(), active.close()); await active.close(); resources.pop(); assert.equal(closed, 2);
      await assert.rejects(() => request(port, '/healthz'));
    });
    await check('Enabled dependency failure occurs before listener creation without touching database', async () => {
      const unused = await freePort();
      await assert.rejects(() => startLanguageRuntime(config(unused, { releaseEnabled: true, publicKey: key() })), /dependencies unavailable/);
      await assert.rejects(() => request(unused, '/healthz'));
    });
    await check('Actual HTTP uploads retain gateway byte limits and return clean error responses', async () => {
      const gatewayPort = await freePort(); let reads = 0;
      const runtime = await startLanguageRuntime(config(gatewayPort, { releaseEnabled: true, publicKey: key() }), {}, async cfg => ({
        release: { close: async () => {}, handle: createLanguageReleaseGateway(build, { enabled: true, adminOrigin, basePath: '/admin/language-release' }, {
          verify: async () => ({ subject: '00000000-0000-4000-8000-000000000001', role: 'authenticated', expiresAt: Date.now()/1000+60 }),
          sha256: async bytes => hash(bytes), connect: () => ({ execute: async () => { throw new Error('No mutation expected'); },
            retainEvidence: async value => ({ sha256: hash(value.body), bytes: value.body.length, replayed: false }),
            readState: async () => { reads++; return { sequence: 0, release: { scope: build.scope, active: null, fallback: null } }; },
          }),
        }) }, delivery: { close: async () => {}, handle: async () => new Response(null, { status: 404 }) },
      }));
      try {
        const headers = { Origin: adminOrigin, 'Content-Type': 'application/json' };
        const valid = JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: build.scope });
        assert.equal((await request(gatewayPort, '/admin/language-release/state', { method: 'POST', headers, body: valid })).status, 200);
        const tooLarge = await request(gatewayPort, '/admin/language-release/state', { method: 'POST', headers, body: 'x'.repeat(8193) });
        assert.equal(tooLarge.status, 413); assert.deepEqual(JSON.parse(tooLarge.body), { error: 'REQUEST_TOO_LARGE' });
        assert.equal((await request(gatewayPort, '/admin/language-release/state', { method: 'POST', headers, body: Buffer.from([255]) })).status, 400);
        assert.equal(reads, 1);
        assert.equal((await request(gatewayPort, '/admin/language-release/state', { method: 'POST', headers, body: valid })).status, 200);
        const evidence = Buffer.alloc(10 * 1024 * 1024, 42), meta = { requestId: '00000000-0000-4000-8000-000000000002',
          scope: build.scope, draftId: '00000000-0000-4000-8000-000000000003', reviewedRevision: 1,
          snapshotHash: 'd'.repeat(64), sha256: hash(evidence) };
        const uploadHeaders = { Origin: adminOrigin, 'Content-Type': 'application/octet-stream', 'X-Language-Evidence': JSON.stringify(meta) };
        assert.equal((await request(gatewayPort, '/admin/language-release/evidence', { method: 'POST', headers: uploadHeaders, body: evidence })).status, 200);
        assert.equal((await request(gatewayPort, '/admin/language-release/evidence', { method: 'POST', headers: uploadHeaders, body: Buffer.concat([evidence, Buffer.from([42])]) })).status, 413);
      } finally { await runtime.close(); }
    });
    await check('Offline bundle is deterministic and runs disabled without reading any environment secrets', async () => {
      const a = compileRuntime(), b = compileRuntime(); assert.equal(a.sha256, b.sha256); assert.equal(a.sourceSha256, b.sourceSha256);
      await assert.rejects(() => runLanguageRuntime([], new Proxy({}, { get() { throw new Error('Environment read'); } })), /Explicit/);
      const mod = { exports: {} }; new Function('require','module','exports', Buffer.from(a.code).toString())(require, mod, mod.exports);
      fs.mkdirSync(out, { recursive: true });
      const file = path.join(out, 'disabled-fixture-config.json'), bundledPort = await freePort();
      fs.writeFileSync(file, JSON.stringify(config(bundledPort)), { flag: 'wx' });
      const runtime = await mod.exports.runLanguageRuntime(['--config', file], new Proxy({}, { get() { throw new Error('Disabled entrypoint read a secret'); } }));
      try { assert.deepEqual(JSON.parse((await request(bundledPort, '/healthz')).body), { status: 'ok', mode: 'disabled' }); }
      finally { await runtime.close(); }
    });
    db = await isolatedDatabase();
    await db.exec(fs.readFileSync(path.join(ROOT, DIR, 'storage.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(ROOT, DIR, 'deliveryStorage.sql'), 'utf8'));
    const sql = fs.readFileSync(path.join(ROOT, DIR, 'connections-disabled.sql'), 'utf8');
    await check('Connection-role candidate refuses missing scoped approval atomically', async () => {
      await assert.rejects(() => db.exec(sql), /C02_SCOPED_CONNECTION_APPROVAL_REQUIRED/); await db.exec('rollback');
      assert.equal((await db.query("select count(*)::int n from pg_roles where rolname like 'language_%_connection'")).rows[0].n, 0);
    });
    await db.query("select set_config('kurdlove.c02.target_ref',$1,false)", [project]);
    await db.query("select set_config('kurdlove.c02.connection_provision_approved','true',false)");
    await check('Role preparation refuses the wrong project, active gates and drifted executor privileges', async () => {
      await db.query("select set_config('kurdlove.c02.target_ref','other',false)");
      await assert.rejects(() => db.exec(sql), /C02_SCOPED_CONNECTION_APPROVAL_REQUIRED/); await db.exec('rollback');
      await db.query("select set_config('kurdlove.c02.target_ref',$1,false)", [project]);
      await db.query('insert into language_release_private.scopes(scope,build,enabled) values($1,$2,true)', [build.scope, JSON.stringify(build)]);
      await assert.rejects(() => db.exec(sql), /C02_GATES_MUST_REMAIN_CLOSED/); await db.exec('rollback');
      await db.query('delete from language_release_private.scopes');
      await db.exec('alter role language_release_executor bypassrls');
      await assert.rejects(() => db.exec(sql), /C02_EXECUTOR_ROLE_MISMATCH/); await db.exec('rollback');
      await db.exec('alter role language_release_executor nobypassrls');
    });
    await check('Connection-role preparation produces exactly two passwordless NOLOGIN least-privilege roles', async () => {
      await db.exec(sql);
      const roles = (await db.query(`select rolname,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolconnlimit,rolpassword
        from pg_authid where rolname in ('language_release_connection','language_delivery_connection') order by rolname`)).rows;
      assert.equal(roles.length, 2);
      for (const role of roles) {
        for (const property of ['rolcanlogin','rolinherit','rolsuper','rolcreatedb','rolcreaterole','rolreplication','rolbypassrls']) assert.equal(role[property], false);
        assert.equal(role.rolpassword, null); assert.equal(role.rolconnlimit, 4);
      }
      const memberships = (await db.query(`select parent.rolname parent,child.rolname child,m.admin_option from pg_auth_members m
        join pg_roles parent on parent.oid=m.roleid join pg_roles child on child.oid=m.member where child.rolname like 'language_%_connection' order by child.rolname`)).rows;
      assert.deepEqual(memberships, [ { parent: 'language_delivery_reader', child: 'language_delivery_connection', admin_option: false },
        { parent: 'language_release_executor', child: 'language_release_connection', admin_option: false } ]);
    });
    await check('Provisioning never adopts or changes existing roles and preserves closed application gates', async () => {
      await assert.rejects(() => db.exec(sql), /C02_CONNECTION_ROLE_ALREADY_EXISTS/); await db.exec('rollback');
      assert.equal((await db.query('select count(*)::int n from language_release_private.scopes')).rows[0].n, 0);
      assert.match(fs.readFileSync(path.join(ROOT, 'apps/web/app/admin/languageAdminDeployment.ts'), 'utf8'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT[^=]*= null;/);
      assert.match(fs.readFileSync(path.join(ROOT, 'rork-2026-main/expo/lib/i18n/languagePackRelease.ts'), 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null;/);
    });
  } finally {
    for (const resource of resources) await resource.close(); if (db) await db.close();
    [DIR + 'connections-disabled.sql', 'scripts/admin-language-runtime-package.cjs', 'scripts/admin-language-runtime-check.cjs'].forEach(file => sources.add(file));
    const report = { task: 'C02', generatedAt: new Date().toISOString(), checks, passed: checks.filter(row => row.passed).length,
      failed: checks.filter(row => !row.passed).length, sourceHashes: Object.fromEntries([...sources].sort().map(file => [file, hash(fs.readFileSync(path.join(ROOT,file)))])),
      liveConnection: false, liveActivation: false, published: false,
      scope: 'Real private-loopback Node HTTP/stream/socket tests; injected enabled endpoints; isolated PGlite role preparation; no hosted TLS proxy, live SQL role or real session.' };
    fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out,'runtime-results.json'), JSON.stringify(report, null, 2)+'\n', { flag: 'wx' });
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed, out }));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
