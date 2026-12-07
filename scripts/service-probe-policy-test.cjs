const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { resolveProbeTarget, anonymousHeaders, assessProbe } = require('./lib/service-probe-policy.cjs');
const { buildProbes, requestProbe } = require('./supabase-service-restriction-check.cjs');

async function main() {
  const ref = 'abcdefghijklmnopqrst';
  const origin = `https://${ref}.supabase.co`;
  assert.equal(resolveProbeTarget(`${origin}/`, ref), origin);
  for (const url of [origin.replace('https:', 'http:'), 'https://example.invalid', `${origin}:8443`, `${origin}/path`, `${origin}?key=1`, `${origin}#fragment`, `https://user:pass@${ref}.supabase.co`]) {
    assert.throws(() => resolveProbeTarget(url, ref));
  }
  assert.throws(() => resolveProbeTarget(origin, 'invalid-ref'));
  const token = (role) => `fixture.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;
  const headers = anonymousHeaders(token('anon'));
  assert.equal(headers.apikey, token('anon'));
  for (const key of [token('service_role'), token('authenticated'), 'sb_secret_fixture', '', 'invalid']) assert.throws(() => anonymousHeaders(key));
  assert.deepEqual(anonymousHeaders('sb_publishable_fixture'), { apikey: 'sb_publishable_fixture' });

  const cases = [
    ['auth', 200, '{"external":{"email":true}}', true],
    ['auth', 200, '<html>not settings</html>', false],
    ['auth', 200, '[]', false],
    ['storage', 200, '[]', true],
    ['storage', 200, '[{"name":"private-fixture.jpg"}]', false],
    ['storage', 200, '{}', false],
    ['storage', 403, '{}', true],
    ['storage', 400, '{"statusCode":"403","error":"Unauthorized","code":"AccessDenied"}', true],
    ['storage', 400, '{"statusCode":"500","error":"Unauthorized","code":"AccessDenied"}', false],
    ['storage', 400, '{"statusCode":"403","error":"Unauthorized","code":"PGRST202"}', false],
    ['storage', 400, '{"statusCode":"403","error":"Unknown","code":"AccessDenied"}', false],
    ['storage', 400, '{}', false],
    ['auth', 400, '{"statusCode":"403","error":"Unauthorized","code":"AccessDenied"}', false],
    ['invite', 200, 'false', true],
    ['invite', 200, 'true', false],
    ['invite', 200, '"false"', false],
    ['invite', 404, '{"code":"PGRST202"}', false],
    ['auth', 401, '{}', false],
    ['auth', 500, '{}', false],
    ['auth', 302, '', false],
    ['storage', 402, '{}', false],
    ['storage', 403, '{"code":"exceed_storage_size_quota"}', false],
    ['auth', 429, '{}', false],
    ['auth', 0, '', false],
  ];
  for (const [kind, status, body, expected] of cases) assert.equal(assessProbe(kind, status, body).ok, expected, `${kind}/${status}/${body}`);
  assert.equal(assessProbe('auth', 400, '{"message":"unknown quota-probe argument"}').restricted, false);
  assert.equal(assessProbe('auth', 403, '{"message":"Service for this project is restricted"}').restricted, true);

  const probes = buildProbes(origin, headers, 'test-fixture');
  assert.equal(probes.length, 3);
  const invite = probes.find((probe) => probe.kind === 'invite');
  assert.deepEqual(Object.keys(JSON.parse(invite.options.body)).sort(), ['invite_code', 'invite_email']);
  const migration = readFileSync(path.resolve(__dirname, '../supabase/migrations/202607100042_beta_invite_signup_gate.sql'), 'utf8');
  assert.ok(migration.includes('validate_beta_invite(invite_email text, invite_code text)'));
  for (const probe of probes) {
    const result = await requestProbe(probe, async (_url, options) => {
      assert.equal(options.redirect, 'manual');
      assert.ok(options.signal instanceof AbortSignal);
      return new Response(probe.kind === 'invite' ? 'false' : probe.kind === 'storage' ? '[]' : '{"external":{}}');
    });
    assert.equal(result.ok, true);
    assert.equal(Object.hasOwn(result, 'body'), false);
  }
  assert.equal((await requestProbe(invite, async () => { throw new Error('fixture'); })).ok, false);
  console.log(`Service probe policy passed: ${cases.length} response cases, target/key restrictions, RPC signature, redirect boundary, network failure and body-free results.`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
