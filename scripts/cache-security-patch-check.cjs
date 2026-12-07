'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const appPath = path.join(root, 'rork-2026-main/expo');
const app = createRequire(path.join(appPath, 'package.json'));
const guard = require('../rork-2026-main/expo/build-support/verify-cache-patch.cjs');
const request = { url: 'https://fixture.invalid/account', method: 'GET', headers: { host: 'fixture.invalid', 'accept-language': 'en' } };

function checks(directory, baseline = false) {
  const Policy = require(directory);
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  }
  function policy(cc, age = 10, extra = {}, shared = true, original = request) {
    const p = new Policy(original, { status: 200, headers: { 'cache-control': cc, age: String(age), ...extra } }, { shared });
    p.now = () => p._responseTime;
    return p;
  }
  const restrictions = ['no-cache', 'no-store', 'private', 'must-revalidate', 'proxy-revalidate', 's-maxage=1', 's-maxage=0'];
  for (const lower of restrictions) for (const shared of [true, false]) for (const upper of [false, true]) {
    const directive = upper ? lower.toUpperCase() : lower;
    const allowed = !shared && ['private', 'proxy-revalidate', 's-maxage=1', 's-maxage=0'].includes(lower);
    test(`${directive}, shared=${shared}: stale paths and serialization`, () => {
      const original = policy(`max-age=1, ${directive}, stale-while-revalidate=100, stale-if-error=100`, 10, {}, shared);
      for (const p of [original, Policy.fromObject(JSON.parse(JSON.stringify(original.toObject())))]) {
        p.now = () => p._responseTime;
        for (const cc of ['max-stale', 'max-stale=999999999']) {
          const incoming = { ...request, headers: { ...request.headers, 'cache-control': cc } };
          const result = p.evaluateRequest(incoming);
          assert.equal(p.satisfiesWithoutRevalidation(incoming), allowed);
          assert.equal(Boolean(result.response), allowed);
          if (!allowed) assert.equal(result.revalidation.synchronous, true);
        }
        assert.equal(p.useStaleWhileRevalidate(), allowed);
        for (const status of [500, 502, 503, 504]) assert.equal(p.revalidatedPolicy(request, { status, headers: {} }).policy === p, allowed);
      }
    });
  }
  for (const shared of [true, false]) for (const optIn of ['', ', public', ', immutable']) {
    test(`Cookie shared=${shared}, optIn=${optIn}`, () => {
      const p = policy(`max-age=1, stale-while-revalidate=100, stale-if-error=100${optIn}`, 10, { 'set-cookie': 'session=synthetic-only' }, shared);
      const allowed = !shared || Boolean(optIn);
      assert.equal(p.satisfiesWithoutRevalidation({ ...request, headers: { ...request.headers, 'cache-control': 'max-stale' } }), allowed);
      assert.equal(p.useStaleWhileRevalidate(), allowed);
      assert.equal(p.revalidatedPolicy(request, { status: 503, headers: {} }).policy === p, allowed);
    });
  }
  for (const [name, incoming, allowed] of [
    ['same GET', request, true], ['GET to HEAD', { ...request, method: 'HEAD' }, true],
    ['different URL', { ...request, url: 'https://fixture.invalid/other' }, false],
    ['missing URL', { method: 'GET', headers: request.headers }, false],
    ['different method', { ...request, method: 'POST' }, false],
    ['different host', { ...request, headers: { ...request.headers, host: 'other.invalid' } }, false],
    ['different Vary', { ...request, headers: { ...request.headers, 'accept-language': 'ckb' } }, false],
  ]) test(`Error fallback ${name}`, () => {
    const p = policy('max-age=1, stale-if-error=100', 10, { vary: 'accept-language' });
    assert.equal(p.revalidatedPolicy(incoming, { status: 503, headers: {} }).policy === p, allowed);
  });
  test('HEAD cannot reuse POST on error', () => {
    const p = policy('max-age=1, stale-if-error=100', 10, {}, true, { ...request, method: 'POST' });
    assert.equal(p.revalidatedPolicy({ ...request, method: 'HEAD' }, { status: 503, headers: {} }).policy === p, false);
  });
  for (const cc of ['private', 'no-store', 'no-cache']) test(`Fresh ${cc} stays restricted`, () => {
    assert.equal(policy(`max-age=60, ${cc}`, 0).satisfiesWithoutRevalidation(request), false);
  });
  for (const cc of ['must-revalidate', 'proxy-revalidate', 's-maxage=60']) test(`Fresh ${cc} is reusable`, () => {
    assert.equal(policy(`max-age=60, ${cc}`, 0).satisfiesWithoutRevalidation(request), true);
  });
  for (const cc of ['must-revalidate', 'public', 's-maxage=60']) test(`Authenticated opt-in ${cc} respects Vary`, () => {
    const p = policy(`max-age=60, ${cc}, stale-if-error=100`, 0, { vary: 'Authorization' }, true,
      { ...request, headers: { ...request.headers, authorization: 'Bearer synthetic-A' } });
    assert.equal(p.satisfiesWithoutRevalidation(request), false);
    assert.equal(p.revalidatedPolicy(request, { status: 503, headers: {} }).policy === p, false);
  });
  test('Ordinary stale and numeric boundaries', () => {
    const p = policy('max-age=1', 10);
    for (const [value, expected] of [['9', true], ['8', false], ['0', false], ['invalid', false]]) {
      assert.equal(p.satisfiesWithoutRevalidation({ ...request, headers: { ...request.headers, 'cache-control': `max-stale=${value}` } }), expected);
    }
  });
  test('No stale-if-error without a positive directive', () => {
    for (const cc of ['', ', stale-if-error=0', ', stale-if-error=invalid']) {
      const p = policy(`max-age=60${cc}`, 0);
      assert.equal(p.revalidatedPolicy(request, { status: 503, headers: {} }).policy === p, false);
    }
  });
  test('304 validation still succeeds', () => {
    const p = policy('max-age=1, no-cache', 10, { etag: '"fixture"' });
    const result = p.revalidatedPolicy(request, { status: 304, headers: { etag: '"fixture"' } });
    assert.equal(result.modified, false);
    assert.equal(result.matches, true);
  });
  for (const [name, headers] of [['cookie', { 'set-cookie': 'session=synthetic-only' }],
    ['private', { 'cache-control': 'private, max-age=60' }], ['no-store', { 'cache-control': 'no-store' }]]) {
    test(`Original October 9 probe: ${name}`, () => {
      const p = new Policy(request, { status: 200, headers }, { shared: true });
      p.now = () => p._responseTime;
      assert.equal(p.satisfiesWithoutRevalidation({ ...request, headers: { ...request.headers, 'cache-control': 'max-stale=999999999' } }), false);
    });
  }
  const failed = results.filter(result => !result.pass);
  console.log(JSON.stringify({ mode: baseline ? 'baseline-observations' : 'candidate', directory, checks: results.length, passes: results.length - failed.length, failures: failed }, null, 2));
  if (baseline) assert(failed.length > 0, 'Baseline must reproduce a failure');
  else assert.equal(failed.length, 0, 'Cache policy regression failure');
  return results;
}

function compare(before, after) {
  const constructors = [require(path.resolve(before)), require(path.resolve(after))];
  let count = 0;
  let boundaryChanges = 0;
  for (const shared of [true, false]) for (const cc of ['public, max-age=60', 'max-age=60', 'max-age=0', 'immutable, max-age=60']) {
    for (const age of [0, 10, 59, 61, 100, 200]) for (const requestCC of ['', 'max-stale=1000', 'max-stale=1', 'max-age=5', 'no-cache', 'min-fresh=10']) {
      for (const vary of ['', 'accept-language']) {
        const states = constructors.map(Policy => {
          const p = new Policy(request, { status: 200, headers: { age: String(age), 'cache-control': cc, vary, etag: '"test"' } }, { shared });
          p._responseTime = 1792015200000;
          p.now = () => p._responseTime;
          const incoming = { ...request, headers: { ...request.headers, 'cache-control': requestCC } };
          return { storable: p.storable(), maxAge: p.maxAge(), ttl: p.timeToLive(), headers: p.responseHeaders(), result: p.evaluateRequest(incoming), serialized: p.toObject() };
        });
        if (age === 61 && requestCC === 'max-stale=1' && cc !== 'max-age=0') {
          assert.equal(states[0].result.response, undefined);
          assert(states[1].result.response);
          assert.equal(states[1].result.revalidation, undefined);
          const { result: oldResult, ...oldRest } = states[0];
          const { result: newResult, ...newRest } = states[1];
          assert.deepEqual(oldRest, newRest);
          boundaryChanges++;
        } else {
          assert.deepEqual(states[0], states[1], `${shared}/${cc}/${age}/${requestCC}/${vary}`);
          count++;
        }
      }
    }
  }
  console.log(JSON.stringify({ ordinaryComparisons: count, expectedExactBoundaryChanges: boundaryChanges, pass: true }));
}

function integrity(directory) {
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'kurdlove-cache-guard-'));
  const metadata = path.join(temp, 'package.json');
  const source = path.join(temp, 'index.js');
  try {
    const originalMetadata = fs.readFileSync(path.join(directory, 'package.json'));
    const originalSource = fs.readFileSync(path.join(directory, 'index.js'));
    fs.writeFileSync(metadata, originalMetadata);
    fs.writeFileSync(source, originalSource);
    guard.verifyCacheRoot(temp);
    const pkg = JSON.parse(originalMetadata);
    fs.writeFileSync(metadata, JSON.stringify({ ...pkg, version: '4.3.0' }));
    assert.throws(() => guard.verifyCacheRoot(temp), /changing versions/);
    fs.writeFileSync(metadata, JSON.stringify({ ...pkg, name: 'wrong' }));
    assert.throws(() => guard.verifyCacheRoot(temp), /Unexpected cache package/);
    fs.writeFileSync(metadata, originalMetadata);
    fs.writeFileSync(source, originalSource + '\n// changed\n');
    assert.throws(() => guard.verifyCacheRoot(temp), /missing or changed/);
    fs.unlinkSync(source);
    assert.throws(() => guard.verifyCacheRoot(temp), /ENOENT/);
    console.log(JSON.stringify({ integrityChecks: 5, pass: true }));
  } finally {
    for (const file of [metadata, source]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
}

async function consumer() {
  const crRequire = createRequire(app.resolve('cacheable-request/package.json'));
  assert.equal(fs.realpathSync(crRequire.resolve('http-cache-semantics')), fs.realpathSync(app.resolve('http-cache-semantics')));
  const CacheableRequest = app('cacheable-request');
  const hits = new Map();
  const server = http.createServer((req, res) => {
    const count = (hits.get(req.url) || 0) + 1;
    hits.set(req.url, count);
    const kind = req.url.slice(1);
    res.setHeader('Cache-Control', kind === 'public' || kind === 'api/tunnels' ? 'public, max-age=60' :
      kind === 'cookie' ? 'max-age=1, stale-if-error=100' : `max-age=1, ${kind}`);
    if (kind === 'cookie') res.setHeader('Set-Cookie', `session=synthetic-${count}`);
    if (kind !== 'public' && kind !== 'api/tunnels') res.setHeader('Age', '10');
    res.end(JSON.stringify({ count, kind }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const cache = new CacheableRequest(http.request, new Map());
  const get = (kind, stale) => new Promise((resolve, reject) => {
    const ee = cache({ protocol: 'http:', hostname: '127.0.0.1', port, path: `/${kind}`,
      headers: stale ? { 'cache-control': 'max-stale=999999999' } : {} }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ body: JSON.parse(body), fromCache: res.fromCache }));
      res.on('error', reject);
    });
    ee.on('request', req => { req.setTimeout(3000, () => req.destroy(Error('Loopback timeout'))); req.on('error', reject); req.end(); });
    ee.on('error', reject);
  });
  try {
    for (const kind of ['public', 'cookie', 'no-cache', 'private', 'no-store', 'proxy-revalidate']) {
      const first = await get(kind, false);
      await new Promise(resolve => setImmediate(resolve));
      const second = await get(kind, true);
      assert.equal(first.body.count, 1);
      assert.equal(second.body.count, kind === 'public' ? 1 : 2, kind);
      assert.equal(second.fromCache, kind === 'public', kind);
    }
    const { NgrokClient } = app('@expo/ngrok/src/client');
    const client = new NgrokClient(`http://127.0.0.1:${port}`);
    assert.equal(client.internalApi.defaults.options.cache, undefined);
    assert.equal((await client.listTunnels()).count, 1);
    assert.equal((await client.listTunnels()).count, 2);
    console.log(JSON.stringify({ consumerChecks: 8, serverHits: Object.fromEntries(hits), scope: 'Loopback-only synthetic HTTP; no tunnel or real user data' }));
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

async function main() {
  const [mode, directory, after] = process.argv.slice(2);
  if (mode === '--baseline' || mode === '--check') checks(path.resolve(directory), mode === '--baseline');
  else if (mode === '--compare') compare(directory, after);
  else if (mode === '--installed') {
    guard.verifyProject(appPath);
    const installed = path.dirname(app.resolve('http-cache-semantics/package.json'));
    checks(installed);
    integrity(installed);
    await consumer();
  } else throw Error('Use --baseline/--check <directory> or --installed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
