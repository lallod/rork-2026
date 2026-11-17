const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const app = createRequire(path.join(root, 'rork-2026-main/expo/package.json'));
const CachePolicy = app('http-cache-semantics');
const version = app('http-cache-semantics/package.json').version;
const request = { url: 'https://fixture.invalid/account', method: 'GET', headers: { host: 'fixture.invalid' } };
const cases = [
  { name: 'Set-Cookie response without explicit shared freshness', headers: { 'set-cookie': 'session=fixture-only' } },
  { name: 'Private response', headers: { 'cache-control': 'private, max-age=60' } },
  { name: 'No-store response', headers: { 'cache-control': 'no-store' } },
].map(fixture => {
  const policy = new CachePolicy(request, { status: 200, headers: fixture.headers }, { shared: true });
  const hit = policy.satisfiesWithoutRevalidation({ ...request,
    headers: { ...request.headers, 'cache-control': 'max-stale=999999999' } });
  return { name: fixture.name, storable: policy.storable(), maxAge: policy.maxAge(), unsafeHit: hit };
});
const publicPolicy = new CachePolicy(request, { status: 200, headers: { 'cache-control': 'public, max-age=60' } }, { shared: true });
assert.equal(publicPolicy.satisfiesWithoutRevalidation(request), true);
const report = { checkedAt: new Date().toISOString(), version,
  sourceSha256: createHash('sha256').update(fs.readFileSync(app.resolve('http-cache-semantics'))).digest('hex'),
  scope: 'Synthetic in-memory package probe only; no network, real cookies or demonstrated app exploit', cases,
  status: cases.some(test => test.unsafeHit) ? 'OPEN_PACKAGE_BEHAVIOR' : 'PROBE_PASS' };
const output = path.join(root, 'docs/verification/b06-dependencies-2026-10-09', `cache-probe-${version}.json`);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exitCode = cases.some(test => test.unsafeHit) ? 1 : 0;
