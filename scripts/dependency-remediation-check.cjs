const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '..');
const apiRequire = createRequire(path.join(root, 'apps/api/package.json'));
const expressRequire = createRequire(apiRequire.resolve('express'));
const activeExpo = process.argv.includes('--active-expo');
const expoRoot = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(expoRoot, 'package.json'));
// Resolve exact lockfile versions, not stale packages left in the pnpm store.
function locked(name, version) {
  if (activeExpo && ['shell-quote', 'source-map-js', 'compression'].includes(name)) {
    assert.equal(expoRequire(`${name}/package.json`).version, version);
    return expoRequire(name);
  }
  const base = path.join(root, 'node_modules/.pnpm', `${name.replace('/', '+')}@${version}`, 'node_modules', name);
  assert.equal(require(path.join(base, 'package.json')).version, version);
  return require(base);
}
const checks = [];
async function check(name, run) {
  try { await run(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}

(async () => {
  if (activeExpo) {
    await check('Expo and React Native keep the existing SDK versions', () => {
      assert.equal(expoRequire('expo/package.json').version, '57.0.21');
      assert.equal(expoRequire('react-native/package.json').version, '0.86.3');
    });
    await check('Both Next.js consumers use the patched 15.5 release', () => {
      for (const project of ['apps/web', 'sites/synthetic-photo-pool-host']) {
        const fromProject = createRequire(path.join(root, project, 'package.json'));
        const metadata = fromProject('next/package.json');
        assert.equal(metadata.version, '15.5.27');
        assert.equal(metadata.license, 'MIT');
      }
    });
    await check('Existing ngrok client leaves the vulnerable HTTP cache disabled', async () => {
      const ngrokRoot = path.dirname(expoRequire.resolve('@expo/ngrok/package.json'));
      const { NgrokClient } = require(path.join(ngrokRoot, 'src/client.js'));
      let hits = 0;
      const server = http.createServer((_, response) => {
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Cache-Control', 'public, max-age=600');
        response.end(JSON.stringify({ hits: ++hits }));
      });
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(0, '127.0.0.1', resolve);
        });
        const client = new NgrokClient(`http://127.0.0.1:${server.address().port}`);
        assert.equal(client.internalApi.defaults.options.cache, undefined);
        const request = () => client.internalApi.get('fixture', { timeout: { request: 5000 } }).json();
        assert.equal((await request()).hits, 1);
        assert.equal((await request()).hits, 2);
      } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      }
    });
    const expoLock = require(path.join(expoRoot, 'package-lock.json'));
    for (const [directory, metadata] of Object.entries(expoLock.packages)) {
      if (!directory.endsWith('/brace-expansion')) continue;
      await check(`Patched brace expansion stays bounded: ${directory}`, () => {
        assert.ok(['1.1.21', '5.0.12'].includes(metadata.version));
        const fromPackage = createRequire(path.join(expoRoot, directory, 'package.json'));
        const main = metadata.version.startsWith('1.') ? './index.js' : './dist/commonjs/index.js';
        const loaded = fromPackage(main);
        const expand = loaded.expand || loaded;
        assert.deepEqual(expand('photo-{1..3}.{jpg,png}'),
          ['photo-1.jpg', 'photo-1.png', 'photo-2.jpg', 'photo-2.png', 'photo-3.jpg', 'photo-3.png']);
        const started = Date.now();
        assert.ok(Array.isArray(expand('{'.repeat(1500) + 'a,b' + '}'.repeat(1500))));
        assert.ok(Array.isArray(expand('{a}' + '}'.repeat(1500) + ',z}')));
        assert.ok(Date.now() - started < 5000, 'Bounded nested/rewrite fixtures should finish promptly');
        assert.equal(metadata.license, 'MIT');
      });
    }
  }
  await check('esbuild compiles TypeScript and JSX with the patched binary', async () => {
    const esbuild = require('esbuild');
    assert.equal(esbuild.version, '0.28.1');
    const result = await esbuild.transform('const n: number = 7; export const View = () => <div>{n}</div>', { loader: 'tsx', jsx: 'automatic', format: 'esm' });
    assert.match(result.code, /jsx/);
    assert.equal(result.warnings.length, 0);
  });
  await check('tsx runs TypeScript without starting the API or contacting services', () => {
    const cli = apiRequire.resolve('tsx/cli');
    const result = execFileSync(process.execPath, [cli, '--eval', 'const n: number = 7; console.log(n * 6)'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.equal(result.trim(), '42');
  });
  await check('fast-uri normalizes percent-encoded scheme-relative hosts', () => {
    const uri = locked('fast-uri', '3.1.8');
    assert.equal(uri.parse('//%41.example/path').host, 'a.example');
    assert.equal(uri.equal('//%41.example/path', '//a.example/path'), true);
    assert.equal(uri.parse('https://example.com/profile').scheme, 'https');
  });
  await check('Express resolves patched proxy trust rules', () => {
    const proxy = expressRequire('proxy-addr');
    assert.equal(expressRequire('proxy-addr/package.json').version, '2.0.8');
    assert.equal(proxy.compile('::ffff:10.0.0.0/8')('203.0.113.10'), false);
    assert.equal(proxy.compile('10.0.0.0/8')('10.2.3.4'), true);
    assert.equal(proxy.compile('::ffff:10.0.0.0/104')('203.0.113.10'), false);
  });
  await check('shell quoting preserves ordinary values and rejects newlines after comments', () => {
    const shell = locked('shell-quote', '1.11.0');
    const values = ['a b', 'semi;colon', 'plain'];
    assert.deepEqual(shell.parse(shell.quote(values)), values);
    for (const separator of ['\n', '\r', '\u2028', '\u2029']) {
      assert.throws(() => shell.quote(['echo', { comment: 'fixture' }, `a${separator}b`]), TypeError);
    }
  });
  await check('source maps roundtrip ordinary positions and reject excessive offsets', () => {
    const maps = locked('source-map-js', '1.2.2');
    const generator = new maps.SourceMapGenerator({ file: 'fixture.js' });
    generator.addMapping({ generated: { line: 1, column: 0 }, original: { line: 2, column: 0 }, source: 'fixture.ts' });
    const source = generator.toJSON();
    assert.equal(new maps.SourceMapConsumer(source).originalPositionFor({ line: 1, column: 0 }).line, 2);
    for (const line of [Number.MAX_SAFE_INTEGER, Infinity, -1, 0.5]) {
      assert.throws(() => new maps.SourceMapConsumer({ version: 3, sections: [{ offset: { line, column: 0 }, map: source }] }), /offset/i);
    }
  });
  await check('sharp loads patched librsvg and converts in-memory images', async () => {
    const sharp = require('sharp');
    assert.equal(sharp.versions.sharp, '0.35.5');
    assert.equal(sharp.versions.rsvg, '2.63.2');
    const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#228855' } }).resize(16, 16).png().toBuffer();
    assert.equal((await sharp(png).metadata()).width, 16);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>');
    assert.equal((await sharp(await sharp(svg).png().toBuffer()).metadata()).height, 8);
  });
  await check('gRPC handler errors do not disclose private exception details', async () => {
    assert.notEqual(process.env.GRPC_NODE_DEBUG_SEND_ERROR_DETAILS, '1');
    const grpc = locked('@grpc/grpc-js', '1.14.5');
    const definition = { fail: { path: '/fixture/Fail', requestStream: false, responseStream: false,
      requestSerialize: value => Buffer.from(value), requestDeserialize: value => value.toString(),
      responseSerialize: value => Buffer.from(value), responseDeserialize: value => value.toString() } };
    const server = new grpc.Server();
    let client;
    try {
      server.addService(definition, { fail() { throw new Error('fixture-private-exception'); } });
      const port = await new Promise((resolve, reject) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, value) => error ? reject(error) : resolve(value)));
      const Client = grpc.makeGenericClientConstructor(definition, 'Fixture');
      client = new Client(`127.0.0.1:${port}`, grpc.credentials.createInsecure());
      const error = await new Promise(resolve => client.fail('fixture', { deadline: Date.now() + 5000 }, failure => resolve(failure)));
      assert.equal(error.code, grpc.status.UNKNOWN);
      assert.equal(error.details, 'Unknown error');
      assert.ok(!error.message.includes('fixture-private-exception'));
    } finally { client?.close(); server.forceShutdown(); }
  });
  await check('compression serves and closes an isolated gzip response', async () => {
    const compression = locked('compression', '1.8.2');
    const app = apiRequire('express')();
    const body = 'Local fixture only. '.repeat(300);
    app.use(compression());
    app.get('/', (_, response) => response.type('text').send(body));
    const server = http.createServer(app);
    try {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      const response = await new Promise((resolve, reject) => {
        const request = http.get({ hostname: '127.0.0.1', port: server.address().port, path: '/', headers: { 'Accept-Encoding': 'gzip' } }, response => {
          const chunks = [];
          response.on('data', chunk => chunks.push(chunk));
          response.on('error', reject);
          response.on('end', () => resolve({ encoding: response.headers['content-encoding'], bytes: Buffer.concat(chunks) }));
        });
        request.setTimeout(5000, () => request.destroy(new Error('Fixture timeout')));
        request.on('error', reject);
      });
      assert.equal(response.encoding, 'gzip');
      assert.equal(zlib.gunzipSync(response.bytes).toString(), body);
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  });
  const output = process.argv.slice(2).find(value => value !== '--active-expo');
  if (output) fs.writeFileSync(output, JSON.stringify({ checkedAt: new Date().toISOString(), scope: activeExpo
    ? 'Root regressions plus active Expo patched packages and both Next.js consumers; no live services'
    : 'Local dependency regressions only; no admin login or live services', checks }, null, 2) + '\n');
  for (const result of checks) console.log(`${result.status}: ${result.name}${result.detail ? `: ${result.detail}` : ''}`);
  process.exitCode = checks.some(result => result.status !== 'PASS') ? 1 : 0;
})();
