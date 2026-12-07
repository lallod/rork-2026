const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, 'a06-stage-signed-link-lifetime-check.cjs'), 'utf8');

test('lifetime test reuses exact staging, identity and file request guards', () => {
  assert.match(source, /require\('\.\/a06-stage-private-media-check\.cjs'\)/);
  assert.match(source, /validateRun\(process\.env, cachedStorage \? args\.slice\(0, -1\) : args\)/);
  assert.match(source, /validateRequest\(route, \{ method, token, body \}, scope\)/);
  assert.match(source, /validateFixture\(rows\[0\], fixture, runId\)/);
  assert.match(source, /validateSignedUrl\(link\.url\.href, owner, runId, link\.object\)/);
  assert.match(source, /current\.validateApplied\(coreBefore/);
});

test('bearer checks use unchanged URLs, no authorization and a bounded real wait', () => {
  const read = source.slice(source.indexOf('const readBearer ='), source.indexOf("phase = 'grant-and-issue'"));
  assert.match(read, /const target = new URL\(link\.url\)/);
  assert.match(read, /fetch\(target,/);
  assert.match(read, /cache: 'no-store'/);
  assert.doesNotMatch(read, /Authorization|apikey|searchParams\.set\('token'/);
  assert.match(read, /if \(fresh\) target\.searchParams\.set\('cacheNonce'/);
  assert.match(source, /assert\.ok\(remaining <= 310000/);
  assert.match(source, /setTimeout\(resolve, remaining\)/);
  assert.match(source, /\[400, 401, 403, 404\]\.includes\(result\.status\) && !result\.correctBytes/);
});

test('fixture consent removal precedes Auth cleanup and residue is checked', () => {
  const deletion = source.indexOf('delete from public.user_legal_consents');
  const auth = source.indexOf('await request(`/auth/v1/admin/users/${fixture.id}`');
  assert.ok(deletion > 0 && deletion < auth);
  assert.match(source, /where user_id=\$1 and client_platform='a06_media_fixture'/);
  assert.match(source, /as consents/);
  assert.match(source, /Object\.values\(residue\)\.every\(\(value\) => value === 0\)/);
  assert.match(source, /report\.afterCoreFingerprint === report\.preflight\.coreFingerprint/);
});

test('no worker, schema, flag or schedule mutation is introduced', () => {
  assert.doesNotMatch(source, /\.query\([\s\S]{0,10}(?:alter |create policy|create or replace|drop |grant |revoke |update public\.feature_flags)/i);
  assert.doesNotMatch(source, /cron\.schedule|functions\/v1\/process|applyAtomic\(/);
  assert.doesNotMatch(source, /console\.log\(.*(?:token|password|signedURL|link\.url)/);
  assert.match(source, /prefixes: fixture\.paths/);
});
