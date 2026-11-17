const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ts = require('typescript'), esbuild = require('esbuild');
const { ROOT, hash } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { compileEdge } = require('./admin-language-edge-package.cjs');
const DIR = 'supabase/candidates/c02-language-release/', checks = [];
function load(file) {
  const compiled = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [file], bundle: true, write: false,
    platform: 'node', target: 'node22', format: 'cjs', packages: 'external' });
  const m = { exports: {} }; new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(require, m, m.exports); return m.exports;
}
const { createLanguageEdgeEndpoint, parseLanguageEdgeConfig, LANGUAGE_EDGE_ORIGIN: origin } = load(DIR + 'edge.ts');
const { createLanguagePublicProxy } = load(DIR + 'publicProxy.ts');
const { createLanguageReleaseGateway } = load(DIR + 'gateway.ts');
const { createLanguageDeliveryGateway } = load(DIR + 'delivery.ts');
const { LANGUAGE_TEMPLATE_RULE_VERSION } = load('packages/shared/src/languageTemplateRules.ts');
const build = { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ', direction: 'rtl',
  fallbackLocale: 'en-US', fontId: 'fixture', publicOrigin: 'https://language.fixture.invalid', sources: ['Hello'] };
const adminOrigin = 'https://admin.fixture.invalid';
const publicKey = 'e30.' + Buffer.from(JSON.stringify({ role: 'anon', ref: 'jajzwkfwuoxkvisvznet', exp: 4000000000 })).toString('base64url') + '.fixture';
const config = { format: 'kurdlove.language-edge.v1', projectRef: 'jajzwkfwuoxkvisvznet', releaseEnabled: true,
  deliveryEnabled: true, adminOrigin, publicKey, build };
const env = name => ({ SUPABASE_URL: origin, C02_LANGUAGE_RELEASE_ENABLED: 'true', C02_LANGUAGE_DELIVERY_ENABLED: 'true' })[name];
const nonce = 'c'.repeat(64), authorityPath = `/language-releases/${build.scope}.json?nonce=${nonce}`;
const edgeRequest = (suffix = '/state', extra = {}) => new Request(origin + '/functions/v1/c02-language-release' + suffix,
  { method: 'POST', body: '{}', ...extra, headers: { Origin: adminOrigin, 'Content-Type': 'application/json', ...extra.headers } });
const proxyConfig = { enabled: true, publicOrigin: build.publicOrigin, scope: build.scope };
const publicRequest = (suffix = authorityPath, options) => new Request(build.publicOrigin + suffix, options);
const json = (body, extra = {}) => new Response(body, { headers: { 'Content-Type': 'application/json', ...extra } });
async function check(name, run) { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); }

async function main() {
  const out = outputPath(process.argv.slice(2));
  try {
    await check('Strict TypeScript across Edge and public proxy with existing core', () => {
      const program = ts.createProgram([DIR + 'edge.ts', DIR + 'publicProxy.ts'], { strict: true, noEmit: true,
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10,
        allowImportingTsExtensions: true, esModuleInterop: true, skipLibCheck: true, types: ['node'],
        typeRoots: [path.resolve(path.dirname(require.resolve('@types/node/package.json', { paths: [path.join(ROOT, 'apps/api')] })), '..')],
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'] });
      const errors = ts.getPreEmitDiagnostics(program);
      assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors,
        { getCurrentDirectory: () => ROOT, getCanonicalFileName: x => x, getNewLine: () => '\n' }));
    });
    await check('Strict staging configuration rejects wrong project, service key, extra properties and coerced gates', () => {
      for (const change of [{ projectRef: 'other' }, { releaseEnabled: 'true' }, { extra: true }, { publicKey: 'service-secret' },
        { adminOrigin: adminOrigin + '/path' }, { build: { ...build, publicOrigin: 'http://localhost' } }]) {
        assert.throws(() => parseLanguageEdgeConfig({ ...config, ...change }));
      }
    });
    await check('Missing reviewed configuration and closed gates never read environment or instantiate a pool', async () => {
      for (const purpose of ['release', 'delivery']) {
        for (const input of [null, { ...config, releaseEnabled: false, deliveryEnabled: false }]) {
          const endpoint = createLanguageEdgeEndpoint(purpose, input, () => { throw new Error('Environment touched'); }, () => { throw new Error('Pool touched'); });
          assert.equal((await endpoint.handle(edgeRequest())).status, purpose === 'release' ? 503 : 404); await endpoint.close();
        }
      }
    });
    await check('Wrong runtime project and absent/string-coerced gates remain closed before secrets', async () => {
      let calls = 0;
      for (const environment of [() => undefined, key => key === 'SUPABASE_URL' ? 'https://other.supabase.co' : 'true',
        key => key === 'SUPABASE_URL' ? origin : 'TRUE']) {
        const endpoint = createLanguageEdgeEndpoint('release', config, environment, () => { calls++; });
        assert.equal((await endpoint.handle(edgeRequest())).status, 503); await endpoint.close();
      }
      assert.equal(calls, 0);
    });
    await check('Unknown paths, methods, query strings and wrong browser origins cannot instantiate a backend', async () => {
      let calls = 0;
      const endpoint = createLanguageEdgeEndpoint('release', config, env, () => { calls++; });
      for (const request of [edgeRequest('/state?redirect=https://evil.invalid'), edgeRequest('/unknown'), edgeRequest('/%73tate'),
        edgeRequest('/state', { method: 'GET', body: undefined }), edgeRequest('/state', { headers: { Origin: 'https://evil.invalid' } })]) {
        assert.ok([403, 404, 405].includes((await endpoint.handle(request)).status));
      }
      assert.equal(calls, 0); await endpoint.close();
    });
    await check('Both documented ingress prefixes route without trusting forwarded hosts or losing authorization', async () => {
      const observed = [];
      const endpoint = createLanguageEdgeEndpoint('release', config, env, () => ({ handle: async request => {
        observed.push({ url: request.url, token: request.headers.get('Authorization'), body: await request.text() }); return json('{}'); }, close: async () => {} }));
      for (const prefix of ['/functions/v1', '']) {
        const req = new Request(origin + prefix + '/c02-language-release/state', { method: 'POST', body: '{}',
          headers: { Origin: adminOrigin, Authorization: 'Bearer fixture', 'X-Forwarded-Host': 'evil.invalid' } });
        assert.equal((await endpoint.handle(req)).status, 200);
      }
      assert.deepEqual(observed, Array(2).fill({ url: origin + '/c02-language-release/state', token: 'Bearer fixture', body: '{}' }));
      await endpoint.close(); assert.equal((await endpoint.handle(edgeRequest())).status, 503);
    });
    await check('Actual release gateway preserves 10 MiB streaming bound, digest, Auth and CORS through Edge adapter', async () => {
      let verified = 0, retained = 0;
      const bytes = new Uint8Array(10 * 1024 * 1024).fill(65), digest = hash(bytes);
      const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const gateway = createLanguageReleaseGateway(build, { enabled: true, adminOrigin, basePath: '/c02-language-release' }, {
        verify: async () => { verified++; return { subject: id(1), role: 'authenticated', aal: 'aal1', expiresAt: 4000000000 }; },
        sha256: async b => hash(b), connect: () => ({ retainEvidence: async input => { retained++; return { sha256: digest, bytes: input.body.length, replayed: false }; } }),
      });
      const endpoint = createLanguageEdgeEndpoint('release', config, env, () => ({ handle: gateway, close: async () => {} }));
      const metadata = { scope: build.scope, requestId: id(2), draftId: id(3), reviewedRevision: 1, snapshotHash: 'd'.repeat(64), sha256: digest };
      const headers = { Origin: adminOrigin, Authorization: 'Bearer fixture', 'Content-Type': 'application/octet-stream',
        'X-Language-Evidence': JSON.stringify(metadata) };
      const send = body => endpoint.handle(new Request(origin + '/functions/v1/c02-language-release/evidence', { method: 'POST', headers, body, duplex: 'half' }));
      const response = await send(bytes); assert.equal(response.status, 200, await response.clone().text());
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), adminOrigin);
      assert.equal((await send(new Uint8Array(bytes.length + 1))).status, 413); assert.equal(retained, 1); assert.equal(verified, 2);
      await endpoint.close();
    });
    await check('Secret lookup is purpose-scoped and rejects missing credentials without owner fallback', async () => {
      for (const purpose of ['release', 'delivery']) {
        const names = [];
        const endpoint = createLanguageEdgeEndpoint(purpose, config, key => { names.push(key); return env(key); });
        const request = purpose === 'release' ? edgeRequest() : new Request(origin + '/c02-language-delivery' + authorityPath);
        assert.equal((await endpoint.handle(request)).status, 503);
        assert.ok(names.includes(purpose === 'release' ? 'C02_RELEASE_DB_PASSWORD' : 'C02_DELIVERY_DB_PASSWORD'));
        assert.ok(!names.includes(purpose === 'release' ? 'C02_DELIVERY_DB_PASSWORD' : 'C02_RELEASE_DB_PASSWORD'));
        assert.ok(!names.includes('SUPABASE_DB_URL') && !names.includes('SUPABASE_SERVICE_ROLE_KEY')); await endpoint.close();
      }
    });
    await check('Closed public proxy, wrong origin, non-GET and noncanonical nonce never fetch', async () => {
      let count = 0; const fetcher = async () => { count++; throw new Error('Unexpected request'); };
      assert.equal((await createLanguagePublicProxy(null, fetcher)(publicRequest())).status, 404);
      const proxy = createLanguagePublicProxy(proxyConfig, fetcher);
      for (const req of [new Request('https://evil.invalid' + authorityPath), publicRequest('/admin/state'),
        publicRequest(authorityPath + '&x=1'), publicRequest(authorityPath, { method: 'POST', body: 'x' }),
        publicRequest(authorityPath.replace(nonce, '%63' + nonce.slice(1)))]) assert.equal((await proxy(req)).status, 404);
      assert.equal(count, 0);
    });
    await check('Public proxy drops all caller credentials, binds upstream, disables redirect/retry/cache', async () => {
      let count = 0;
      const proxy = createLanguagePublicProxy(proxyConfig, async (url, options) => {
        count++; assert.equal(url, origin + '/functions/v1/c02-language-delivery' + authorityPath);
        assert.deepEqual(options.headers, { Accept: 'application/json', 'Accept-Encoding': 'identity' }); assert.equal(options.redirect, 'manual'); assert.equal(options.cache, 'no-store');
        return json('{}', { 'Set-Cookie': 'secret', 'X-Internal': 'private' });
      });
      const response = await proxy(publicRequest(authorityPath, { headers: { Authorization: 'secret', Cookie: 'secret', 'X-Forwarded-Host': 'evil.invalid' } }));
      assert.equal(response.status, 200); assert.equal(count, 1); assert.equal(response.headers.get('set-cookie'), null);
      assert.equal(response.headers.get('x-internal'), null); assert.match(response.headers.get('cache-control'), /no-store/);
    });
    await check('Redirects, upstream failure, HTML, compression and inconsistent lengths are sanitized', async () => {
      for (const response of [new Response('', { status: 302, headers: { Location: 'https://evil.invalid' } }),
        new Response('database password', { status: 500 }), new Response('private html'), json('{}', { 'Content-Encoding': 'gzip' }),
        json('{}', { 'Content-Length': '5' })]) {
        const result = await createLanguagePublicProxy(proxyConfig, async () => response)(publicRequest());
        assert.equal(result.status, 503); assert.deepEqual(await result.json(), { error: 'DELIVERY_UNAVAILABLE' });
      }
    });
    await check('Public byte limits reject streamed overflows even without Content-Length', async () => {
      for (const [target, size] of [[authorityPath, 8193], [`/language-packs/${'d'.repeat(64)}.json`, 2 * 1024 * 1024 + 1]]) {
        const proxy = createLanguagePublicProxy(proxyConfig, async () => json('x'.repeat(size)));
        assert.equal((await proxy(publicRequest(target))).status, 503);
      }
    });
    await check('Public proxy limits concurrency and propagates cancellation without retries', async () => {
      let entered = 0;
      const proxy = createLanguagePublicProxy(proxyConfig, async (_url, { signal }) => {
        entered++; await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
      });
      const controllers = Array.from({ length: 8 }, () => new AbortController());
      const pending = controllers.map(c => proxy(publicRequest(authorityPath, { signal: c.signal })));
      assert.equal((await proxy(publicRequest())).status, 503);
      controllers.forEach(c => c.abort()); for (const result of await Promise.all(pending)) assert.equal(result.status, 503); assert.equal(entered, 8);
    });
    await check('Full public Worker to Edge to existing delivery gateway preserves authority and artifact bytes', async () => {
      const pack = JSON.stringify({ format: 'kurdlove.language-pack.v1', sourceHash: build.sourceHash, appVersion: build.appVersion,
        templateVersion: LANGUAGE_TEMPLATE_RULE_VERSION, locale: build.locale, direction: build.direction, fallbackLocale: build.fallbackLocale,
        fontId: build.fontId, version: 1, messages: [{ source: 'Hello', value: 'Fixture translation' }] });
      const pin = { sha256: hash(pack), bytes: Buffer.byteLength(pack), version: 1 };
      const gateway = createLanguageDeliveryGateway(build, true, { sha256: async body => hash(body), reader: {
        release: async () => ({ sequence: 1, release: { scope: build.scope, active: pin, fallback: null } }), artifact: async () => ({ body: pack, pin }),
      } });
      const edge = createLanguageEdgeEndpoint('delivery', config, env, () => ({ handle: gateway, close: async () => {} }));
      const proxy = createLanguagePublicProxy(proxyConfig, async (url, options) => edge.handle(new Request(url, options)));
      const authority = await proxy(publicRequest()); assert.equal(authority.status, 200); assert.equal((await authority.json()).nonce, nonce);
      const artifact = await proxy(publicRequest(`/language-packs/${pin.sha256}.json`)); assert.equal(artifact.status, 200);
      assert.equal(await artifact.text(), pack); await edge.close();
    });
    await check('Bundles are reproducible ESM and public bundle contains no pg, secrets or private release routes', () => {
      const a = compileEdge(), b = compileEdge(); assert.equal(a.sourceSha256, b.sourceSha256);
      for (const [name, bytes] of a.files) { assert.equal(hash(bytes), hash(b.files.get(name))); assert.ok(bytes.length < 5 * 1024 * 1024); }
      const edge = Buffer.from(a.files.get('edge.js')).toString(), proxy = Buffer.from(a.files.get('public-proxy.js')).toString();
      assert.match(edge, /from "pg"/); assert.doesNotMatch(edge, /__require\(/);
      assert.doesNotMatch(proxy, /C02_RELEASE_DB_PASSWORD|C02_DELIVERY_DB_PASSWORD|node:|from "pg"|["']\/c02-language-release/);
    });
    console.log(JSON.stringify({ passed: checks.length }));
  } finally {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'edge-results.json'), JSON.stringify({ task: 'C02', checks, passed: checks.length,
      completed: checks.length === 15, liveChanges: false, hostedAcceptance: false }, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
