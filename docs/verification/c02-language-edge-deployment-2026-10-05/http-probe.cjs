const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Entry } = require('@napi-rs/keyring');
const ROOT = path.resolve(__dirname, '../..');
const { outputPath } = require(path.join(ROOT, 'scripts/admin-language-draft-package.cjs'));
const REF = 'jajzwkfwuoxkvisvznet';
async function main() {
  const args = process.argv.slice(2);
  assert.equal(args.length, 4); assert.equal(args[0], '--target'); assert.equal(args[2], '--out');
  assert.ok(['command', 'read', 'both'].includes(args[1]));
  const out = outputPath(args.slice(2));
  const key = new Entry('kurdlove-supabase-anon', REF).getPassword();
  assert.ok(key && key.split('.').length === 3, 'Existing legacy anonymous staging key required');
  const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
  assert.equal(claims.ref, REF); assert.equal(claims.role, 'anon');
  const results = [];
  const targets = args[1] === 'both' ? ['command', 'read'] : [args[1]];
  for (const target of targets) {
    const url = `https://${REF}.supabase.co/functions/v1/c02-language-draft-${target}`;
    for (const test of [
      { name: 'No authentication', method: 'POST', headers: {}, status: 401 },
      { name: 'Invalid JWT', method: 'POST', headers: { authorization: 'Bearer invalid-test-jwt' }, status: 401 },
      { name: 'Anonymous staging JWT, empty POST', method: 'POST', headers: { authorization: `Bearer ${key}`, apikey: key }, status: 503 },
      { name: 'Anonymous staging JWT, GET', method: 'GET', headers: { authorization: `Bearer ${key}`, apikey: key }, status: 503 },
      { name: 'CORS preflight', method: 'OPTIONS', headers: { origin: 'https://example.invalid', 'access-control-request-method': 'POST' }, status: 204 },
    ]) {
      const result = { target, name: test.name, expectedStatus: test.status, ok: false };
      try {
        const response = await fetch(url, { method: test.method, redirect: 'manual', signal: AbortSignal.timeout(30000),
          headers: { ...test.headers, ...(test.method === 'POST' ? { 'content-type': 'application/json' } : {}) },
          ...(test.method === 'POST' ? { body: '{}' } : {}) });
        result.status = response.status;
        result.executionIdPresent = !!response.headers.get('x-deno-execution-id');
        assert.equal(response.status, test.status);
        if (test.status === 503) {
          assert.deepEqual(await response.json(), { error: 'DRAFT_UNAVAILABLE' });
          assert.equal(response.headers.get('cache-control'), 'no-store');
          result.closedGateResponse = true;
        } else await response.body?.cancel();
        result.ok = true;
      } catch { result.failure = 'Unexpected HTTP result or transport failure; no response contents retained'; }
      results.push(result);
    }
  }
  const report = { ok: results.every(result => result.ok), checkedAt: new Date().toISOString(), projectRef: REF,
    scope: 'Actual hosted HTTP rejection and default-off gate checks, using the existing anonymous staging key. No user/admin sign-in or MFA.',
    results, authenticatedAdminAcceptance: false, hostedFrozenLockEnforcement: false,
    accountCreated: false, featureActivated: false, databaseMutationRequested: false };
  outputPath(args.slice(2)); fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report)); if (!report.ok) process.exitCode = 1;
}
main().catch(() => { console.error('Gated endpoint probe refused; credentials and response bodies withheld.'); process.exitCode = 1; });
