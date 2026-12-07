const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const crypto = require('node:crypto'), http = require('node:http'), net = require('node:net');
const { PassThrough } = require('node:stream'), { spawn } = require('node:child_process');
const ts = require('typescript'), esbuild = require('esbuild');
const { compileApiRuntime, prepareApiRuntime } = require('./language-release-api-runtime-package.cjs');
const root = path.resolve(__dirname, '..'), dir = 'supabase/candidates/c02-language-release/';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const sources = new Set(), checks = [], resources = new Set(), children = new Set();
function compile(file) {
  const result = esbuild.buildSync({ absWorkingDir: root, entryPoints: [file], bundle: true, write: false,
    platform: 'node', target: 'node22', format: 'cjs', metafile: true, logLevel: 'silent', packages: 'external' });
  Object.keys(result.metafile.inputs).forEach(file => sources.add(file));
  return result.outputFiles[0].contents;
}
function load(file) {
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', Buffer.from(compile(file)).toString())(require, mod, mod.exports);
  return mod.exports;
}
const { startLanguageApiRuntime, parseLanguageApiRuntimeConfig, LANGUAGE_API_RUNTIME_POLICY } = load(dir + 'apiRuntime.ts');
const { readLanguageProducerKey, assertLanguageApiProcess } = load(dir + 'apiRuntimeEntry.ts');
const { createNodeLanguageReleaseApiServer } = load(dir + 'apiServer.ts');
const { startLanguageHttpRuntime } = load(dir + 'runtimeHttp.ts');
const project = 'jajzwkfwuoxkvisvznet', authOrigin = `https://${project}.supabase.co`;
const apiOrigin = 'https://language.fixture.invalid', adminOrigin = 'https://admin.fixture.invalid';
const catalogFile = 'apps/web/app/admin/language-catalog.generated.json';
const catalog = JSON.parse(fs.readFileSync(path.join(root, catalogFile)));
sources.add(catalogFile);
const build = { scope: 'a'.repeat(64), sourceHash: catalog.sourceHash, appVersion: '1.0.0', locale: 'ckb-IQ',
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fixture-font', publicOrigin: apiOrigin, sources: catalog.rows.map(row => row.source) };
const publicKey = 'e30.' + Buffer.from(JSON.stringify({ role: 'anon', ref: project, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url') + '.fixture';
const producer = crypto.randomBytes(32), producerId = crypto.randomUUID(), actor = crypto.randomUUID();
const claims = { sub: actor, role: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now()/1000)+3600, aud: 'authenticated', iss: authOrigin + '/auth/v1' };
const token = 'e30.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
const state = { sequence: 0, release: { scope: build.scope, active: null, fallback: null } };
const config = (port, enabled = false, changes = {}) => ({ format: 'kurdlove.language-api-runtime.v1', projectRef: project,
  releaseEnabled: enabled, apiOrigin, adminOrigin, publicKey: enabled ? publicKey : '', port, build,
  producerKeyId: enabled ? producerId : null, ...changes });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
function request(port, target, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method: options.method || 'GET', agent: false,
      headers: { Host: new URL(apiOrigin).host, ...options.headers } }, response => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }));
      response.on('error', reject);
    });
    req.on('error', reject); req.setTimeout(12000, () => req.destroy(new Error('Fixture request timeout')));
    if (options.body !== undefined) req.write(options.body); req.end();
  });
}
const stateRequest = (port, changes = {}) => request(port, '/admin/language-release/state', { method: 'POST',
  headers: { Authorization: 'Bearer ' + token, Origin: adminOrigin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: build.scope }), ...changes });
async function check(name, run) {
  await run(); checks.push({ name, passed: true }); console.log('PASS ' + name);
}
function subprocess(file, configPath, opts = {}) {
  const child = spawn(process.execPath, [...(opts.flags || []), file, '--config', configPath], {
    cwd: root, windowsHide: true, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, ...opts.environment },
    stdio: ['pipe','pipe','pipe'],
  });
  children.add(child); let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data.toString(); }); child.stderr.on('data', data => { stderr += data.toString(); });
  child.stdin.on('error', () => {});
  const ended = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code, signal) => {
    children.delete(child); resolve({ code, signal, stdout, stderr });
  }); });
  return { child, ended, output: () => stdout + stderr };
}
async function main() {
  const attempt = process.argv[2]; assert.match(attempt || '', /^[1-9][0-9]*$/);
  const out = path.join(root, 'docs/verification/c02-api-runtime-2026-10-22', `attempt-${attempt}.json`);
  assert.equal(fs.existsSync(out), false, 'Preserve earlier attempts');
  const temp = path.join(root, 'tmp/c02-api-runtime-check', 'attempt-' + attempt);
  assert.equal(fs.existsSync(temp), false); fs.mkdirSync(temp, { recursive: true });
  const metrics = {}, startedAt = new Date().toISOString(); let failure;
  try {
    await check('Strict TypeScript and database-free source closure for the new entrypoint', () => {
      const program = ts.createProgram([path.join(root, dir, 'apiRuntimeEntry.ts')], { noEmit: true, strict: true,
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10,
        allowImportingTsExtensions: true, esModuleInterop: true, skipLibCheck: true, types: ['node'],
        typeRoots: [path.resolve(path.dirname(require.resolve('@types/node/package.json', { paths: [path.join(root, 'apps/api')] })), '..')],
        lib: ['lib.es2022.d.ts','lib.dom.d.ts','lib.dom.iterable.d.ts'] });
      const diagnostics = ts.getPreEmitDiagnostics(program);
      assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCurrentDirectory: () => root, getCanonicalFileName: value => value, getNewLine: () => '\n' }));
      assert.ok([...sources].every(file => !/(?:pool|server|runtimeEntry|apiKeyMaintenance)\.ts$/.test(file)));
    });
    await check('Staging-only exact config keeps app delivery disabled and excludes producer secrets', () => {
      assert.equal(parseLanguageApiRuntimeConfig(config(12000)).transport.deliveryEnabled, false);
      for (const change of [{ producerKeyId: producerId }, { publicKey }, { projectRef: 'production' }, { releaseEnabled: 'true' },
        { producerKey: 'not allowed' }, { deliveryEnabled: true }, { format: 'kurdlove.language-runtime.v1' }, { port: 0 },
        { apiOrigin: 'http://unsafe.invalid' }]) assert.throws(() => parseLanguageApiRuntimeConfig(config(12000, false, change)));
      assert.throws(() => parseLanguageApiRuntimeConfig(config(12000, true, { producerKeyId: '00000000-0000-0000-0000-000000000000' })));
      assert.throws(() => parseLanguageApiRuntimeConfig(config(12000, true, { producerKeyId: producerId + '\n' })));
    });
    await check('Dedicated process rejects debug, tracing, TLS override, credential environment and unknown Node flags', () => {
      const safe = { environment: {}, flags: ['--max-old-space-size=512', '--disable-sigusr1'], platform: 'linux', enabled: true, inspector: false };
      assertLanguageApiProcess(safe);
      for (const name of ['NODE_OPTIONS','NODE_DEBUG','NODE_DEBUG_NATIVE','NODE_TLS_REJECT_UNAUTHORIZED','NODE_EXTRA_CA_CERTS',
        'SSLKEYLOGFILE','HTTPS_PROXY','LD_PRELOAD','OTEL_EXPORTER_OTLP_ENDPOINT','SENTRY_DSN','DATABASE_URL','C02_PRODUCER_KEY']) {
        assert.throws(() => assertLanguageApiProcess({ ...safe, environment: { [name]: 'PRIVATE' } }));
      }
      for (const flag of ['--inspect','--require=private.cjs','--import=private.mjs','--trace-tls','--heap-prof','--report-on-fatalerror'])
        assert.throws(() => assertLanguageApiProcess({ ...safe, flags: [...safe.flags, flag] }));
      assert.throws(() => assertLanguageApiProcess({ ...safe, inspector: true }));
      assert.throws(() => assertLanguageApiProcess({ ...safe, flags: ['--max-old-space-size=512'] }));
      assert.throws(() => assertLanguageApiProcess({ ...safe, flags: ['--disable-sigusr1'] }));
    });
    await check('Key pipe accepts exactly 32 binary bytes only after EOF and leaves caller-owned bytes intact', async () => {
      const input = new PassThrough(), controller = new AbortController(); let completed = false;
      const result = readLanguageProducerKey(input, controller.signal).then(key => { completed = true; return key; });
      input.write(producer.subarray(0, 7)); input.write(producer.subarray(7)); await pause(5); assert.equal(completed, false);
      input.end(); const own = await result; assert.deepEqual(own, producer); assert.notEqual(own, producer); own.fill(0);
      assert.ok(producer.some(byte => byte)); assert.equal(input.listenerCount('data'), 0); assert.equal(input.listenerCount('end'), 0);
    });
    await check('Key pipe rejects truncated, oversized, zero, encoded, interactive, aborted and broken input', async () => {
      for (const body of [Buffer.alloc(0), producer.subarray(0, 31), Buffer.concat([producer, Buffer.from('\n')]), Buffer.alloc(32), Buffer.from(producer.toString('hex'))]) {
        const input = new PassThrough(); const rejected = assert.rejects(readLanguageProducerKey(input, new AbortController().signal), /Private binary key input required/);
        input.end(body); await rejected; input.destroy();
      }
      for (const setup of ['tty','encoded','abort','broken']) {
        const input = new PassThrough(), controller = new AbortController();
        if (setup === 'tty') input.isTTY = true;
        if (setup === 'encoded') input.setEncoding('utf8');
        const rejected = assert.rejects(readLanguageProducerKey(input, controller.signal), /Private binary key input required/);
        if (setup === 'abort') controller.abort();
        if (setup === 'broken') input.destroy(new Error('PRIVATE input path'));
        await rejected; input.destroy();
      }
    });
    await check('Stalled key pipe expires in five seconds without any listener being started', async () => {
      const input = new PassThrough(), start = Date.now();
      await assert.rejects(readLanguageProducerKey(input, new AbortController().signal), /Private binary key input required/);
      assert.ok(Date.now()-start >= 4900 && Date.now()-start < 7000); input.destroy();
    });
    let fetchCalls = 0, mode = 'normal', entered, blockedSignal, activeRpc = 0;
    const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
    const fetcher = async (url, init) => {
      fetchCalls++; assert.equal(new URL(url).origin, authOrigin); assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store'); assert.equal(init.credentials, 'omit');
      const headers = new Headers(init.headers); assert.equal(headers.get('authorization'), 'Bearer ' + token);
      assert.equal(headers.get('apikey'), publicKey); assert.equal(headers.get('cookie'), null);
      if (mode === 'throw') throw new Error('PRIVATE upstream token/key: ' + producer.toString('hex'));
      if (mode === 'auth-wait' && url.endsWith('/auth/v1/user') || mode === 'rpc-wait' && url.includes('/rest/v1/')) {
        blockedSignal = init.signal; entered.resolve();
        await new Promise((resolve, reject) => {
          if (init.signal.aborted) reject(new Error('PRIVATE aborted'));
          else init.signal.addEventListener('abort', () => reject(new Error('PRIVATE aborted')), { once: true });
        });
      }
      if (url.endsWith('/auth/v1/user')) return json({ id: actor });
      activeRpc++; assert.equal(activeRpc, 1);
      try {
        const packet = JSON.parse(init.body), envelope = JSON.parse(packet.payload), purpose = envelope.format.includes('-evidence.') ? 'evidence' : 'read';
        assert.equal(envelope.keyId, producerId); assert.equal(envelope.actorId, actor);
        assert.equal(packet.proof, crypto.createHmac('sha256', producer).update(`KurdLove/C02/${purpose}/v1\n`).update(packet.payload).digest('hex'));
        assert.ok(!init.body.includes(producer.toString('hex'))); metrics.maxRpcRequestBytes = Math.max(metrics.maxRpcRequestBytes || 0, Buffer.byteLength(init.body));
        metrics.peakRssObserved = Math.max(metrics.peakRssObserved || 0, process.memoryUsage().rss);
        if (mode === 'oversize') return new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(52*1024*1024+1) } });
        if (purpose === 'evidence') {
          const bytes = Buffer.from(envelope.request.bodyBase64, 'base64');
          assert.equal(bytes.length, 10*1024*1024); assert.equal(sha(bytes), envelope.request.sha256);
          return json({ sha256: sha(bytes), bytes: bytes.length, replayed: false });
        }
        assert.equal(envelope.request.operation, 'state'); return json(state);
      } finally { activeRpc--; }
    };
    let port = await freePort();
    const disabled = await startLanguageApiRuntime(config(port), undefined, fetcher); resources.add(disabled);
    await check('Actual disabled listener needs no secret, makes no external call and exposes no app delivery', async () => {
      assert.deepEqual(JSON.parse((await request(port, '/healthz')).body), { status: 'ok', mode: 'disabled' });
      assert.equal((await stateRequest(port)).status, 503);
      assert.equal((await request(port, '/language-releases/' + build.scope + '.json')).status, 404); assert.equal(fetchCalls, 0);
      await assert.rejects(() => startLanguageApiRuntime(config(port), producer, fetcher));
    });
    await check('Actual API CORS preflight is restricted to the existing exact admin origin', async () => {
      const yes = await request(port, '/admin/language-release/state', { method: 'OPTIONS', headers: { Origin: adminOrigin } });
      assert.equal(yes.status, 204); assert.equal(yes.headers['access-control-allow-origin'], adminOrigin);
      assert.equal(yes.headers['access-control-allow-credentials'], undefined);
      assert.equal((await request(port, '/admin/language-release/state', { method: 'OPTIONS', headers: { Origin: 'https://evil.invalid' } })).status, 403);
    });
    await disabled.close(); resources.delete(disabled);
    port = await freePort(); const live = await startLanguageApiRuntime(config(port, true), producer, fetcher); resources.add(live);
    await check('Real HTTP state traverses actual online verifier, signing, RPC limits and minimal state projection', async () => {
      const result = await stateRequest(port); assert.equal(result.status, 200);
      assert.deepEqual(JSON.parse(result.body), { scope: build.scope, head: state });
      assert.equal(result.headers['cache-control'], 'no-store'); assert.ok(!result.body.includes(actor));
      assert.equal((await request(port, '/healthz', { headers: { Host: 'evil.invalid', 'X-Forwarded-Host': new URL(apiOrigin).host } })).status, 400);
    });
    await check('One admitted API request bounds large-work capacity, keeps health/preflight live and releases after disconnect', async () => {
      mode = 'auth-wait'; entered = deferred();
      const socket = net.createConnection(port, '127.0.0.1', () => socket.write(`POST /admin/language-release/state HTTP/1.1\r\nHost: ${new URL(apiOrigin).host}\r\nAuthorization: Bearer ${token}\r\nContent-Length: 2\r\nContent-Type: application/json\r\n\r\n{}`));
      socket.on('error', () => {}); await entered.promise;
      const before = fetchCalls; assert.equal((await stateRequest(port)).status, 429); assert.equal(fetchCalls, before);
      assert.equal((await request(port, '/healthz')).status, 200);
      assert.equal((await request(port, '/admin/language-release/state', { method: 'OPTIONS' })).status, 204);
      socket.destroy(); for (let n = 0; n < 100 && !blockedSignal.aborted; n++) await pause(10);
      assert.equal(blockedSignal.aborted, true); mode = 'normal'; await pause(20); assert.equal((await stateRequest(port)).status, 200);
    });
    await check('10 MiB streamed HTTP evidence is signed and bounded with the complete current build catalogue', async () => {
      const bytes = Buffer.alloc(10*1024*1024, 71);
      const meta = { requestId: crypto.randomUUID(), scope: build.scope, draftId: crypto.randomUUID(), reviewedRevision: 1,
        snapshotHash: 'b'.repeat(64), sha256: sha(bytes) };
      const result = await request(port, '/admin/language-release/evidence', { method: 'POST', body: bytes,
        headers: { Authorization: 'Bearer ' + token, Origin: adminOrigin, 'Content-Type': 'application/octet-stream', 'X-Language-Evidence': JSON.stringify(meta) } });
      assert.equal(result.status, 200); assert.deepEqual(JSON.parse(result.body), { ...meta, bytes: bytes.length, replayed: false });
      metrics.catalogueEntries = build.sources.length; metrics.evidenceBytes = bytes.length; bytes.fill(0);
    });
    await check('Actual HTTP oversized and encoded input stop before RPC and upstream over-limit/error responses stay generic', async () => {
      assert.equal((await stateRequest(port, { body: 'x'.repeat(8193) })).status, 413);
      assert.equal((await stateRequest(port, { headers: { Authorization: 'Bearer '+token, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' } })).status, 415);
      for (const value of ['oversize','throw']) {
        mode = value; const result = await stateRequest(port); assert.equal(result.status, 503);
        assert.ok(!result.body.includes('PRIVATE') && !result.body.includes(producer.toString('hex')));
      }
      mode = 'normal'; assert.equal((await stateRequest(port)).status, 200);
    });
    await check('API close now cancels pending online Auth as well as RPC and refuses subsequent requests', async () => {
      for (const waitMode of ['auth-wait','rpc-wait']) {
        const api = createNodeLanguageReleaseApiServer({ enabled: true, build, adminOrigin, basePath: '/admin/language-release',
          authOrigin, publicKey, producer: { keyId: producerId, key: producer } }, fetcher);
        mode = waitMode; entered = deferred();
        const req = new Request(apiOrigin+'/admin/language-release/state', { method: 'POST', headers: {
          Authorization: 'Bearer '+token, 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: build.scope }) });
        const pending = api.handle(req); await entered.promise; api.close(); assert.equal(blockedSignal.aborted, true);
        const result = await pending; assert.ok([499,503].includes(result.status));
        assert.equal((await api.handle(new Request(apiOrigin))).status, 503);
      }
      mode = 'normal';
    });
    await check('Port collision closes API resources and never substitutes another port', async () => {
      await assert.rejects(() => startLanguageApiRuntime(config(port, true), producer, fetcher), /listener unavailable/);
      assert.equal((await stateRequest(port)).status, 200);
    });
    await check('Graceful runtime shutdown interrupts stalled work after five seconds and releases the exact port', async () => {
      mode = 'auth-wait'; entered = deferred();
      const pending = stateRequest(port).catch(() => ({ status: 0 })); await entered.promise;
      const start = Date.now(), closing = live.close(); assert.equal(live.close(), closing); await closing; await pending;
      assert.equal(blockedSignal.aborted, true); assert.ok(Date.now()-start >= 4900 && Date.now()-start < 7000);
      await assert.rejects(() => request(port, '/healthz')); resources.delete(live); mode = 'normal';
    });
    await check('Public response buffer is capped independently of endpoint behavior', async () => {
      const next = await freePort(), transport = parseLanguageApiRuntimeConfig(config(next, true)).transport;
      const endpoint = { handle: async () => new Response('x'.repeat(65537)), close: async () => {} };
      const runtime = await startLanguageHttpRuntime(transport, { release: endpoint, delivery: endpoint }, LANGUAGE_API_RUNTIME_POLICY); resources.add(runtime);
      assert.equal((await stateRequest(next)).status, 503); await runtime.close(); resources.delete(runtime);
    });
    let entry;
    await check('Offline API package is deterministic, immutable and contains no config, key, SQL driver or activation', () => {
      const first = compileApiRuntime(), second = compileApiRuntime();
      assert.equal(first.sha256, second.sha256); assert.equal(first.sourceSha256, second.sourceSha256);
      const packagePath = path.join(root, 'tmp/c02-language-api-runtime', 'runtime-check-' + attempt);
      const packaged = prepareApiRuntime(['--out', packagePath]); entry = path.join(packagePath, 'language-api-runtime.cjs');
      assert.equal(sha(fs.readFileSync(entry)), first.sha256);
      assert.deepEqual(fs.readdirSync(packagePath).sort(), ['API_RUNTIME_OPERATIONS.md','language-api-runtime.cjs','manifest.json']);
      const manifest = JSON.parse(fs.readFileSync(path.join(packagePath, 'manifest.json')));
      for (const flag of ['activation','installation','credentials','configIncluded','appDelivery']) assert.equal(manifest[flag], false);
      assert.throws(() => prepareApiRuntime(['--out', packagePath]));
      assert.throws(() => prepareApiRuntime(['--out', temp]));
      for (const artifact of manifest.artifacts) assert.equal(sha(fs.readFileSync(path.join(packagePath, artifact.file))), artifact.sha256);
      metrics.runtimePackage = { directory: path.relative(root, packagePath).replaceAll('\\','/'), sha256: first.sha256,
        sourceSha256: first.sourceSha256, manifestSha256: sha(fs.readFileSync(path.join(packagePath, 'manifest.json'))) };
    });
    const configPath = path.join(temp, 'disabled.json'); fs.writeFileSync(configPath, JSON.stringify(config(await freePort())), { flag: 'wx' });
    await check('Real CLI invalid config and secret/debug environment return fixed messages without dumping paths or secrets', async () => {
      const bad = subprocess(entry, 'PRIVATE_DO_NOT_LOG.json'); bad.child.stdin.end(); const result = await bad.ended;
      assert.equal(result.code, 1); assert.equal(result.stdout, ''); assert.equal(result.stderr.trim(), 'Language API runtime unavailable.');
      const env = subprocess(entry, configPath, { environment: { C02_PRODUCER_KEY: producer.toString('hex') } }); env.child.stdin.end();
      const envResult = await env.ended; assert.equal(envResult.code, 1); assert.equal(envResult.stderr.trim(), 'Language API runtime unavailable.');
    });
    await check('Real CLI refuses oversized config and malformed pipe bytes before opening its port', async () => {
      const tooLarge = path.join(temp, 'oversize-config.json'); fs.writeFileSync(tooLarge, ' '.repeat(2*1024*1024+1), { flag: 'wx' });
      const oversized = subprocess(entry, tooLarge); oversized.child.stdin.end();
      const result = await oversized.ended; assert.equal(result.code, 1); assert.equal(result.stderr.trim(), 'Language API runtime unavailable.');
      const next = await freePort(), enabledPath = path.join(temp, 'invalid-key-config.json');
      fs.writeFileSync(enabledPath, JSON.stringify(config(next, true)), { flag: 'wx' });
      for (const body of [Buffer.alloc(0), Buffer.concat([producer, Buffer.from('\n')])]) {
        const child = subprocess(entry, enabledPath, { flags: ['--max-old-space-size=512', ...(process.platform === 'win32' ? [] : ['--disable-sigusr1'])] });
        child.child.stdin.end(body); const result = await child.ended;
        assert.equal(result.code, 1); assert.equal(result.stdout, ''); assert.equal(result.stderr.trim(), 'Language API runtime unavailable.');
        await assert.rejects(() => request(next, '/healthz'));
      }
    });
    await check('Real disabled CLI starts without reading an open stdin pipe and remains loopback-only', async () => {
      const configValue = JSON.parse(fs.readFileSync(configPath)); const child = subprocess(entry, configPath);
      try {
        for (let n = 0; n < 200 && !child.output().includes('listening'); n++) await pause(10);
        assert.equal(child.output().trim(), 'Language API runtime listening on private loopback.');
        assert.deepEqual(JSON.parse((await request(configValue.port, '/healthz')).body), { status: 'ok', mode: 'disabled' });
        assert.equal((await stateRequest(configValue.port)).status, 503);
      } finally { child.child.kill(); await child.ended; }
      await assert.rejects(() => request(configValue.port, '/healthz'));
    });
    await check('Real enabled CLI consumes only ephemeral pipe bytes, starts privately and does not log key or bearer', async () => {
      const next = await freePort(), enabledPath = path.join(temp, 'enabled-synthetic.json');
      fs.writeFileSync(enabledPath, JSON.stringify(config(next, true)), { flag: 'wx' });
      const child = subprocess(entry, enabledPath, { flags: ['--max-old-space-size=512', ...(process.platform === 'win32' ? [] : ['--disable-sigusr1'])] });
      try {
        child.child.stdin.end(producer);
        for (let n = 0; n < 200 && !child.output().includes('listening'); n++) await pause(10);
        assert.equal(child.output().trim(), 'Language API runtime listening on private loopback.');
        assert.deepEqual(JSON.parse((await request(next, '/healthz')).body), { status: 'ok', mode: 'enabled' });
        assert.equal((await request(next, '/admin/language-release/state', { method: 'OPTIONS' })).status, 204);
        assert.ok(!child.output().includes(producer.toString('hex')) && !child.output().includes(token));
      } finally { child.child.kill(); await child.ended; }
      await assert.rejects(() => request(next, '/healthz'));
    });
  } catch (error) { failure = { message: error.message, code: error.code }; }
  finally {
    for (const resource of resources) await resource.close(); resources.clear();
    for (const child of children) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
    producer.fill(0);
  }
  sources.add('scripts/language-release-api-runtime-check.cjs');
  sources.add('scripts/language-release-api-runtime-package.cjs');
  sources.add(dir + 'API_RUNTIME_OPERATIONS.md');
  const report = { task: 'C02', startedAt, completedAt: new Date().toISOString(), status: failure ? 'NOT_ACCEPTED' : 'LOCAL_API_RUNTIME_PASS',
    checks, failure, metrics, node: process.version, platform: process.platform,
    sourceBindings: [...sources].sort().map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
    actualHttpSockets: true, actualProductAuthAndApiCode: true, authAndRpcResponsesSynthetic: true,
    actualDatabaseRepeated: false, hostedTlsTested: false, hostedSecretStorageAccepted: false, providerLogsAccepted: false,
    fullActivationCapacityAccepted: false, stagingChanged: false, appChanged: false, allTestProcessesStopped: true,
    ephemeralKeyCleared: true, milestoneAchieved: false };
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2)+'\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, checks: checks.length, failure, evidence: path.relative(root, out) }));
  if (failure) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
