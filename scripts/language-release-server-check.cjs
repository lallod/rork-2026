const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), loaded = new Map(), checks = [];
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function load(file) {
  file = path.resolve(root, file); if (!path.extname(file)) file += '.ts';
  assert.ok(file.startsWith(root + path.sep) && file.endsWith('.ts'));
  if (loaded.has(file)) return loaded.get(file);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    if (name === 'pg' || name === 'node:crypto') return require(name);
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  loaded.set(file, module.exports); return module.exports;
}
const dir = 'supabase/candidates/c02-language-release/';
const { createLanguageSessionVerifier } = load(dir + 'auth.ts');
const { createLanguageReleaseGateway } = load(dir + 'gateway.ts');
const { createLanguageSqlPool } = load(dir + 'pool.ts');
const { createNodeLanguageReleaseServer } = load(dir + 'server.ts');
const { createNodeLanguageDeliveryServer } = load(dir + 'deliveryServer.ts');
const { readBoundedBytes, LanguageHttpError } = load(dir + 'http.ts');
const { LanguageReleaseError } = load(dir + 'producer.ts');
const build = { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ',
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fonts-fixture', publicOrigin: 'https://fixture.invalid', sources: ['Hello'] };
const origin = 'https://admin.fixture.invalid', authOrigin = 'https://auth.fixture.invalid', basePath = '/admin/language-release';
const expiry = Math.floor(Date.now() / 1000) + 3600;
const actor = () => ({ subject: id(1), role: 'authenticated', expiresAt: expiry, aal: 'aal1' });
const token = (extra = {}) => ['e30', Buffer.from(JSON.stringify({ sub: id(1), role: 'authenticated',
  iss: `${authOrigin}/auth/v1`, aud: 'authenticated', exp: actor().expiresAt, aal: 'aal1', ...extra })).toString('base64url'), 'fixture'].join('.');
const command = { format: 'kurdlove.language-release-command.v1', requestId: id(2), scope: build.scope,
  expectedSequence: 0, reason: 'Fixture', operation: 'activate', draftId: id(3), revision: 4 };
const state = (sequence = 1) => ({ sequence, release: { scope: build.scope,
  active: { sha256: 'c'.repeat(64), bytes: 100, version: 1 }, fallback: null } });
const request = (route = '/command', body = JSON.stringify(command), extra = {}) => new Request(`https://server.fixture.invalid${basePath}${route}`, {
  method: 'POST', body, duplex: 'half', ...extra, headers: { Origin: origin, Authorization: `Bearer ${token()}`,
    'Content-Type': 'application/json', ...extra.headers },
});
let verifyCount = 0, connectCount = 0, executeCount = 0, retainCount = 0;
let result = { replayed: false, result: state(), head: state() }, verifyFailure = null, observedActor;
const dependencies = {
  verify: async () => { verifyCount++; if (verifyFailure) throw verifyFailure; return actor(); },
  connect: value => { connectCount++; observedActor = value; return {
    execute: async () => { executeCount++; if (result instanceof Error) throw result; return result; },
    retainEvidence: async input => { retainCount++; return { sha256: sha(input.body), bytes: input.body.byteLength, replayed: false, privateData: 'must not leak' }; },
    readState: async () => ({ ...state(), privateData: 'must not leak' }),
  }; },
  sha256: async bytes => sha(bytes),
};
const handler = createLanguageReleaseGateway(build, { enabled: true, adminOrigin: origin, basePath }, dependencies);
const expect = async (response, status, error) => {
  assert.equal(response.status, status); const json = await response.json(); if (error) assert.deepEqual(json, { error }); return json;
};
async function check(name, run) {
  try { await run(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  try {
    await check('Disabled server composition never creates a pg connection or verifies a user', async () => {
      const server = createNodeLanguageReleaseServer({ enabled: false, build, adminOrigin: origin, basePath,
        authOrigin, publicKey: 'fixture-public-key', database: null });
      await expect(await server.handle(request()), 503, 'RELEASE_DISABLED'); await server.close();
    });
    await check('Route, method, query and Origin checks happen before Auth and never enable wildcard CORS', async () => {
      const before = verifyCount;
      await expect(await handler(request('/other')), 404, 'NOT_FOUND');
      await expect(await handler(request('/command?token=secret')), 404, 'NOT_FOUND');
      await expect(await handler(request('/command', null, { method: 'GET' })), 405, 'METHOD_NOT_ALLOWED');
      const denied = await handler(request('/command', undefined, { headers: { Origin: 'https://other.invalid' } }));
      assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null); await expect(denied, 403, 'FORBIDDEN');
      const preflight = await handler(request('/evidence', null, { method: 'OPTIONS' }));
      assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
      assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), null); assert.equal(verifyCount, before);
    });
    await check('Auth failure or aborted request cannot read a body or dispatch a database mutation', async () => {
      const before = connectCount; verifyFailure = new LanguageHttpError(401, 'UNAUTHORIZED');
      await expect(await handler(request()), 401, 'UNAUTHORIZED'); verifyFailure = null;
      const controller = new AbortController(); controller.abort();
      await expect(await handler(request('/command', undefined, { signal: controller.signal })), 499, 'REQUEST_CANCELLED');
      assert.equal(connectCount, before);
    });
    await check('Command MIME, encoding, byte count, invalid UTF-8 and exact shape reject without executing', async () => {
      const before = executeCount;
      for (const headers of [{ 'Content-Type': 'text/plain' }, { 'Content-Encoding': 'gzip' }]) {
        await expect(await handler(request('/command', undefined, { headers })), 415, 'UNSUPPORTED_MEDIA_TYPE');
      }
      for (const length of ['-1','1.5','999999999999999999999999','8193']) {
        await expect(await handler(request('/command', undefined, { headers: { 'Content-Length': length } })), 413, 'REQUEST_TOO_LARGE');
      }
      await expect(await handler(request('/command', ' '.repeat(8193))), 413, 'REQUEST_TOO_LARGE');
      await expect(await handler(request('/command', new Uint8Array([0xff]))), 400, 'INVALID_REQUEST');
      await expect(await handler(request('/command', JSON.stringify({ ...command, secret: true }))), 400, 'INVALID_REQUEST');
      await expect(await handler(request('/command', JSON.stringify({ ...command, scope: 'd'.repeat(64) }))), 400, 'INVALID_REQUEST');
      assert.equal(executeCount, before);
    });
    await check('Streaming reads enforce actual size, length agreement, deadline and cancellation', async () => {
      const signal = new AbortController().signal;
      await assert.rejects(() => readBoundedBytes(new Response('12345').body, { maxBytes: 4, length: null, signal }), { code: 'REQUEST_TOO_LARGE' });
      await assert.rejects(() => readBoundedBytes(new Response('1').body, { maxBytes: 4, length: '2', signal }), { code: 'INVALID_REQUEST' });
      let count = 0;
      const fragmented = new ReadableStream({ pull(controller) { if (count++ < 4096) controller.enqueue(new Uint8Array([1])); else controller.close(); } });
      assert.equal((await readBoundedBytes(fragmented, { maxBytes: 4096, length: null, signal })).byteLength, 4096);
      let cancelled = false;
      await assert.rejects(() => readBoundedBytes(new ReadableStream({ cancel() { cancelled = true; } }),
        { maxBytes: 4, length: null, signal, timeoutMs: 10 }), { code: 'REQUEST_TIMEOUT' });
      assert.equal(cancelled, true);
      const controller = new AbortController();
      const pending = readBoundedBytes(new ReadableStream({}), { maxBytes: 4, length: null, signal: controller.signal });
      controller.abort(); await assert.rejects(() => pending, { code: 'REQUEST_CANCELLED' });
    });
    await check('Successful command projects minimal receipt and uses only the verified actor', async () => {
      result = { replayed: false, result: { ...state(), privateData: 'secret' }, head: state(), sql: 'secret' };
      const response = await handler(request());
      assert.equal(response.headers.get('Cache-Control'), 'no-store'); assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
      const body = await expect(response, 200); assert.deepEqual(body, { requestId: command.requestId, scope: build.scope,
        replayed: false, result: state(), head: state() }); assert.deepEqual(observedActor, actor());
    });
    await check('Replay can return an older result and a newer current head without conflating them', async () => {
      result = { replayed: true, result: state(), head: state(3) };
      const body = await expect(await handler(request()), 200); assert.equal(body.result.sequence, 1); assert.equal(body.head.sequence, 3);
    });
    await check('Malformed or contradictory server receipts never become successful responses', async () => {
      for (const invalid of [null, [], { replayed: false, result: state(), head: state(2) },
        { replayed: true, result: state(), head: { sequence: 1, release: { scope: build.scope, active: null, fallback: null } } },
        { replayed: true, result: state(2), head: state(2) }, { replayed: 'true', result: state(), head: state() },
        { replayed: false, result: { sequence: 1, release: null }, head: state() }]) {
        result = invalid; await expect(await handler(request()), 503, 'RELEASE_UNAVAILABLE');
      }
      result = { replayed: false, result: state(), head: state() };
      await expect(await handler(request('/command', JSON.stringify({ ...command, operation: 'bundled', draftId: undefined, revision: undefined }))), 503, 'RELEASE_UNAVAILABLE');
    });
    await check('Known conflicts are distinguished; raw database errors and secrets are never returned', async () => {
      result = new LanguageReleaseError('RELEASE_CONFLICT'); await expect(await handler(request()), 409, 'RELEASE_CONFLICT');
      result = new Error('postgres://private-password'); await expect(await handler(request()), 503, 'RELEASE_UNAVAILABLE');
      result = new LanguageReleaseError('RELEASE_UNAVAILABLE'); result.message = 'private mutation detail';
      await expect(await handler(request()), 503, 'RELEASE_UNAVAILABLE');
      result = { replayed: false, result: state(), head: state() };
    });
    await check('Private evidence is raw bounded bytes with exact revision/hash binding and minimal receipt', async () => {
      const bytes = new Uint8Array([0,255,7,20]), meta = { requestId: id(4), scope: build.scope, draftId: id(3),
        reviewedRevision: 2, snapshotHash: 'd'.repeat(64), sha256: sha(bytes) };
      const headers = { 'Content-Type': 'application/octet-stream', 'X-Language-Evidence': JSON.stringify(meta) };
      assert.deepEqual(await expect(await handler(request('/evidence', bytes, { headers })), 200), { ...meta, bytes: 4, replayed: false });
      const before = retainCount;
      await expect(await handler(request('/evidence', new Uint8Array([1]), { headers })), 409, 'EVIDENCE_HASH_MISMATCH');
      await expect(await handler(request('/evidence', bytes, { headers: { ...headers, 'X-Language-Evidence': JSON.stringify({ ...meta, filename: 'secret.pdf' }) } })), 400, 'INVALID_REQUEST');
      await expect(await handler(request('/evidence', bytes, { headers: { ...headers, 'X-Language-Evidence': JSON.stringify({ ...meta, requestId: meta.requestId + '\n' }) } })), 400, 'INVALID_REQUEST');
      await expect(await handler(request('/evidence', bytes, { headers: { ...headers, 'Content-Length': String(10 * 1024 * 1024 + 1) } })), 413, 'REQUEST_TOO_LARGE');
      assert.equal(retainCount, before);
    });
    await check('State read is authenticated, build-bound and does not expose private stored columns', async () => {
      const body = await expect(await handler(request('/state', JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: build.scope }))), 200);
      assert.deepEqual(body, { scope: build.scope, head: state() });
      await expect(await handler(request('/state', JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: 'e'.repeat(64) }))), 400, 'INVALID_REQUEST');
    });
    await check('Admission limit bounds pending Auth and body work; capacity returns after completion', async () => {
      let resume; const wait = new Promise(resolve => { resume = resolve; });
      const limited = createLanguageReleaseGateway(build, { enabled: true, adminOrigin: origin, basePath },
        { ...dependencies, verify: async () => { await wait; return actor(); } });
      const pending = Array.from({ length: 8 }, () => limited(request()));
      await expect(await limited(request()), 429, 'RATE_LIMITED'); resume();
      for (const response of await Promise.all(pending)) await expect(response, 200);
      await expect(await limited(request()), 200);
    });
    await check('No automatic retry occurs after uncertain mutation result', async () => {
      const before = executeCount; result = new Error('lost commit acknowledgement');
      await expect(await handler(request()), 503, 'RELEASE_UNAVAILABLE'); assert.equal(executeCount, before + 1);
      result = { replayed: false, result: state(), head: state() };
    });
    await check('Cancellation after mutation dispatch does not falsely claim a rollback or trigger another write', async () => {
      let started, complete, writes = 0;
      const dispatched = new Promise(resolve => { started = resolve; });
      const finish = new Promise(resolve => { complete = resolve; });
      const late = createLanguageReleaseGateway(build, { enabled: true, adminOrigin: origin, basePath }, { ...dependencies,
        connect: () => ({ execute: async () => { writes++; started(); await finish; return result; } }),
      });
      const controller = new AbortController();
      const pending = late(request('/command', undefined, { signal: controller.signal }));
      await dispatched; controller.abort(); complete();
      const receipt = await expect(await pending, 200); assert.equal(receipt.result.sequence, 1); assert.equal(writes, 1);
    });
    let authCalls = [], authResponse = () => new Response(JSON.stringify({ id: id(1), email: 'private@fixture.invalid' }), { headers: { 'Content-Type': 'application/json' } });
    const verifier = createLanguageSessionVerifier({ authOrigin, publicKey: 'fixture-public-key' }, async (url, options) => {
      authCalls.push({ url, options }); return authResponse();
    });
    await check('Auth service verification precedes decoded identity, issuer, audience, role, expiry and assurance checks', async () => {
      assert.deepEqual(await verifier(request()), actor());
      assert.equal(authCalls[0].url, `${authOrigin}/auth/v1/user`); assert.equal(authCalls[0].options.redirect, 'error');
      assert.equal(authCalls[0].options.credentials, 'omit'); assert.equal(authCalls[0].options.headers.apikey, 'fixture-public-key');
      for (const claims of [{ sub: id(8) }, { role: 'service_role' }, { iss: 'https://other.invalid/auth/v1' },
        { aud: 'other' }, { exp: 1 }, { exp: actor().expiresAt + 0.5 }, { nbf: actor().expiresAt }, { aal: 'invented' }]) {
        await assert.rejects(() => verifier(request('/command', undefined, { headers: { Authorization: `Bearer ${token(claims)}` } })), { code: 'UNAUTHORIZED' });
      }
      assert.equal((await verifier(request('/command', undefined, { headers: { Authorization: `Bearer ${token({ aal: 'aal2' })}` } }))).aal, 'aal2');
    });
    await check('Missing, cookie-only, oversized and malformed bearer tokens never contact Auth', async () => {
      const before = authCalls.length;
      for (const authorization of ['', 'Bearer abc', 'Basic abc', 'Bearer ' + 'a'.repeat(16385)]) {
        await assert.rejects(() => verifier(request('/command', undefined, { headers: { Authorization: authorization, Cookie: 'session=forged' } })), { code: 'UNAUTHORIZED' });
      }
      assert.equal(authCalls.length, before);
    });
    await check('Decompressed Auth responses use actual bounded bytes rather than compressed wire length', async () => {
      authResponse = () => new Response(JSON.stringify({ id: id(1) }), {
        headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': '3' },
      });
      assert.deepEqual(await verifier(request()), actor());
      authResponse = () => new Response('x'.repeat(65537), {
        headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': '3' },
      });
      await assert.rejects(() => verifier(request()), { code: 'RELEASE_UNAVAILABLE' });
    });
    await check('Invalid online session cannot be rescued by locally plausible JWT claims', async () => {
      authResponse = () => new Response('private rejection', { status: 401 });
      await assert.rejects(() => verifier(request()), { code: 'UNAUTHORIZED' });
      authResponse = () => new Response('upstream secret', { status: 500 });
      await assert.rejects(() => verifier(request()), { code: 'RELEASE_UNAVAILABLE' });
    });
    await check('Auth response MIME, malformed JSON, actual byte overflow and redirect mismatch fail closed', async () => {
      for (const create of [() => new Response('ok'), () => new Response('{bad', { headers: { 'Content-Type': 'application/json' } }),
        () => new Response('x'.repeat(65537), { headers: { 'Content-Type': 'application/json' } }),
        () => { const r = new Response('{}', { headers: { 'Content-Type': 'application/json' } }); Object.defineProperty(r, 'url', { value: 'https://other.invalid' }); return r; }]) {
        authResponse = create; await assert.rejects(() => verifier(request()), { code: 'RELEASE_UNAVAILABLE' });
      }
    });
    await check('Auth cancellation propagates to the actual request and leaks no upstream error', async () => {
      const controller = new AbortController(); let reached;
      const started = new Promise(resolve => { reached = resolve; });
      const hanging = createLanguageSessionVerifier({ authOrigin, publicKey: 'key' }, async (_, options) => {
        reached(); return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('private upstream')), { once: true }));
      });
      const pending = hanging(request('/command', undefined, { signal: controller.signal })); await started; controller.abort();
      await assert.rejects(() => pending, { code: 'REQUEST_CANCELLED' });
    });
    await check('Online Auth deadline aborts a hanging transport before any database work', async () => {
      let aborted = false;
      const hanging = createLanguageSessionVerifier({ authOrigin, publicKey: 'key' }, async (_, options) =>
        new Promise((_, reject) => options.signal.addEventListener('abort', () => { aborted = true; reject(new Error('fixture timeout')); }, { once: true })));
      const before = Date.now(); await assert.rejects(() => hanging(request()), { code: 'RELEASE_UNAVAILABLE' });
      assert.equal(aborted, true); assert.ok(Date.now() - before >= 7900 && Date.now() - before < 12000);
    });
    const dbConfig = { host: 'db.fixture.invalid', port: 5432, database: 'postgres', user: 'language_release_connection', password: 'private-fixture' };
    let options, statements = [], releases = [], failQuery = false, role = {}, idleError;
    const validRole = () => ({ rolname: 'language_release_connection', rolcanlogin: true, rolsuper: false, rolinherit: false,
      rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolbypassrls: false, memberships: ['language_release_executor'] });
    role = validRole();
    const driver = { on: (_, cb) => { idleError = cb; }, end: async () => {}, connect: async () => ({
      query: async (sql, values) => { statements.push({ sql, values }); if (failQuery) throw new Error('private SQL failure');
        return { rows: sql.includes('from pg_roles r') ? [role] : [{ ok: true }] }; }, release: discard => { releases.push(discard); },
    }) };
    const pool = createLanguageSqlPool(dbConfig, config => { options = config; return driver; });
    await check('Disabled public delivery composition does not create a database connection', async () => {
      const server = createNodeLanguageDeliveryServer({ enabled: false, build, database: null });
      const response = await server.handle(new Request(`${build.publicOrigin}/language-releases/${build.scope}.json?nonce=${'a'.repeat(64)}`));
      assert.equal(response.status, 404); await server.close();
    });
    await check('Delivery pool accepts only its separate read principal and cannot use the write executor', async () => {
      assert.throws(() => createLanguageSqlPool(dbConfig, () => driver, 'delivery'), /Invalid dedicated/);
      assert.throws(() => createLanguageSqlPool({ ...dbConfig, user: 'language_delivery_connection' }, () => driver, 'release'), /Invalid dedicated/);
      const deliveryPool = createLanguageSqlPool({ ...dbConfig, user: 'language_delivery_connection' }, () => driver, 'delivery');
      role = { ...validRole(), rolname: 'language_delivery_connection', memberships: ['language_release_executor'] };
      await assert.rejects(() => deliveryPool.acquire(), /RELEASE_UNAVAILABLE/);
      role.memberships = ['language_delivery_reader'];
      const connection = await deliveryPool.acquire(); await connection.release(false);
      assert.ok(statements.some(row => row.sql === 'set role language_delivery_reader'));
      await deliveryPool.close(); role = validRole();
    });
    await check('Dedicated pg pool forces certificate verification, bounded waits and connection limits', async () => {
      assert.equal(options.ssl.rejectUnauthorized, true); assert.equal(options.max, 2); assert.equal(options.connectionTimeoutMillis, 5000);
      assert.equal(options.query_timeout, 12000); assert.equal(options.statement_timeout, 10000); assert.equal(options.connectionString, undefined);
      assert.doesNotThrow(() => idleError(new Error('private connection detail')));
      for (const bad of [{ user: 'postgres' }, { user: 'service_role' }, { host: '/socket' }, { port: 0 }, { database: 'other' }]) {
        assert.throws(() => createLanguageSqlPool({ ...dbConfig, ...bad }, () => { throw new Error('should not create'); }), /Invalid dedicated/);
      }
    });
    await check('Session principal must be low privilege with exactly the executor membership', async () => {
      for (const bad of [{ rolname: 'postgres' }, { rolsuper: true }, { rolinherit: true }, { rolcreaterole: true },
        { rolbypassrls: true }, { memberships: ['language_release_executor','other_admin'] }, { memberships: null }]) {
        role = { ...validRole(), ...bad }; await assert.rejects(() => pool.acquire(), { message: 'RELEASE_UNAVAILABLE' });
        assert.equal(releases.at(-1), true);
      }
      role = validRole();
    });
    await check('Each transaction uses one checked-out client; release resets role once and forbids later queries', async () => {
      const client = await pool.acquire(); await client.query('select $1', ['fixture']); await client.release(false);
      const count = releases.length; await client.release(false); assert.equal(releases.length, count); assert.equal(releases.at(-1), false);
      await assert.rejects(() => client.query('select 1'), { message: 'RELEASE_UNAVAILABLE' });
      assert.ok(statements.some(row => row.sql === 'set role language_release_executor'));
      assert.deepEqual(statements.find(row => row.sql === 'select $1').values, ['fixture']);
    });
    await check('Query failure and uncertain commit discard the connection even if subsequent rollback succeeds', async () => {
      const client = await pool.acquire(); failQuery = true;
      await assert.rejects(() => client.query('commit'), { message: 'RELEASE_UNAVAILABLE' }); failQuery = false;
      await client.query('rollback'); await client.release(false); assert.equal(releases.at(-1), true);
      const uncertain = await pool.acquire(); await uncertain.release(true); assert.equal(releases.at(-1), true);
    });
    await check('Pool admission and close prevent unbounded waiting or later acquisition', async () => {
      const clients = await Promise.all(Array.from({ length: 4 }, () => pool.acquire()));
      await assert.rejects(() => pool.acquire(), { message: 'RELEASE_UNAVAILABLE' });
      for (const client of clients) await client.release(false);
      await pool.close(); await assert.rejects(() => pool.acquire(), { message: 'RELEASE_UNAVAILABLE' });
    });
    await check('Server remains a non-installed candidate with no environment credential reads or listener', () => {
      const source = fs.readFileSync(path.join(root, dir, 'server.ts'), 'utf8');
      assert.ok(!/process\.env|Deno\.env|Deno\.serve|\.listen\(/.test(source));
      assert.ok(!fs.existsSync(path.join(root, 'supabase/functions/admin-language-release/index.ts')));
      assert.ok(!fs.existsSync(path.join(root, 'apps/web/app/api/admin/language-release/route.ts')));
      const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'language_release_server'); assert.equal(stage.risk, 'local');
    });
  } finally {
    const report = { generatedAt: new Date().toISOString(), status: checks.some(row => row.status === 'FAIL') ? 'FAIL' : 'PASS',
      scope: 'Local Web Request/Response, fake Auth transport and pg driver. No live session, database credentials, installed route or hosted pool acceptance.',
      checks, sourceHashes: Object.fromEntries([...loaded.keys(), __filename].map(file => [path.relative(root, file).replaceAll('\\','/'), sha(fs.readFileSync(file))])) };
    if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'server-results.json'), JSON.stringify(report, null, 2) + '\n'); }
    console.log(JSON.stringify({ passed: checks.filter(row => row.status === 'PASS').length, failed: checks.filter(row => row.status === 'FAIL').length, report: out }));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
