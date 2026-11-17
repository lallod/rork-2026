#!/usr/bin/env node

const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { randomUUID } = require('node:crypto');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { resolveProbeTarget, anonymousHeaders, assessProbe } = require('./lib/service-probe-policy.cjs');

function buildProbes(origin, headers, nonce = randomUUID()) {
  const jsonHeaders = { ...headers, 'content-type': 'application/json' };
  return [
    { kind: 'auth', url: `${origin}/auth/v1/settings`, options: { method: 'GET', headers } },
    { kind: 'storage', url: `${origin}/storage/v1/object/list/profile-photos`, options: {
      method: 'POST', headers: jsonHeaders, body: JSON.stringify({ prefix: '', limit: 1, offset: 0 }),
    } },
    { kind: 'invite', url: `${origin}/rest/v1/rpc/validate_beta_invite`, options: {
      method: 'POST', headers: jsonHeaders,
      body: JSON.stringify({ invite_email: `scan-${nonce}@example.invalid`, invite_code: `INVALID-${nonce}` }),
    } },
  ];
}

async function requestProbe(probe, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(probe.url, { ...probe.options, redirect: 'manual', signal: controller.signal });
    return assessProbe(probe.kind, response.status, await response.text());
  } catch {
    return assessProbe(probe.kind, 0, '');
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const root = path.resolve(__dirname, '..');
  loadLocalTargetContext({ root, allowedKeys: ['SUPABASE_TARGET_PROJECT_REF'] });
  const env = {};
  for (const relative of ['.env', 'rork-2026-main/expo/.env']) {
    const file = path.join(root, relative);
    if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, 'utf8')));
  }
  Object.assign(env, process.env);
  const origin = resolveProbeTarget(env.EXPO_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '', env.SUPABASE_TARGET_PROJECT_REF);
  const headers = anonymousHeaders(String(env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim());
  const results = [];
  for (const probe of buildProbes(origin, headers)) results.push(await requestProbe(probe));
  const ok = results.every((result) => result.ok);
  // Never include response bodies, storage names, key values or invite payloads in logs.
  console.log(JSON.stringify({ ok, projectRef: env.SUPABASE_TARGET_PROJECT_REF,
    scope: 'Anonymous read-only probes: auth settings, storage listing and rejection of a random nonexistent invite. Not email delivery, upload, payment or signed-in authorization proof.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}

module.exports = { buildProbes, requestProbe };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
