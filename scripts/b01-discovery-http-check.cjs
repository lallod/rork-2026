const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');

const OUT = 'docs/verification/b01-discovery-completion-2026-10-20/staging-install/anonymous-http.json';
const TARGET = 'https://jajzwkfwuoxkvisvznet.supabase.co';
async function main() {
  assert.ok(!fs.existsSync(OUT), 'Do not repeat unchanged HTTP acceptance');
  const env = parseEnv(fs.readFileSync('apps/web/.env.local', 'utf8'));
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, TARGET);
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  assert.equal(JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role, 'anon');
  const results = [];
  for (const [name, body] of [
    ['my_incoming_dating_likes', {}],
    ['public_profile_culture', { target_user_ids: [] }],
  ]) {
    const response = await fetch(`${TARGET}/rest/v1/rpc/${name}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    results.push({ function: name, status: response.status, code: data.code,
      ok: response.status === 401 && data.code === '42501' && data.message === `permission denied for function ${name}` });
  }
  const evidence = { at: new Date().toISOString(), taskIds: ['A01', 'B01'], mode: 'anonymous-postgrest-negative-read',
    ok: results.every(item => item.ok), results, requests: 2, retries: 0,
    scriptSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    memberDataReturned: false, authenticatedMemberTest: false,
    limits: ['Public anon key only. No member session, forged claims, member writes, production access or provider calls.',
      'Confirms live PostgREST function resolution and anonymous denial, not member acceptance.'] };
  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(evidence));
  if (!evidence.ok) process.exitCode = 1;
}
main().catch(error => { console.error(JSON.stringify({ ok: false, code: error.code || error.name })); process.exitCode = 1; });
