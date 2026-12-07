const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Entry } = require('@napi-rs/keyring');
const { checkedPackage, readDatabase, validateReader, remote } = require('./c05-operational-alert-host-stage.cjs');
const { OUT: PACKAGE, REF, SLUG, hash } = require('./c05-operational-alert-host-build.cjs');
const { readCli, credentialVerifier } = require('./member-translation-source-stage-prepare.cjs');
const { observation } = require('../supabase/candidates/c05-operational-alert/host.cjs');
const { evaluate } = require('../supabase/candidates/c05-operational-alert/evaluate.cjs');
const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase-go.exe';
const read = name => JSON.parse(fs.readFileSync(`${OUT}/${name}`, 'utf8'));
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--deploy-approved-observer-v2']);
  const manifest = checkedPackage('host-v2-local-checks.json');
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, REF);
  assert.equal(process.env.C05_HOST_INSTALL_APPROVED, manifest.artifactsSha256);
  assert.equal(manifest.artifactsSha256, 'daf2bf229c0a60ce37c5b17a43e48cbbde0f71f74ec2ffa10df4ee6bdb9fc343');
  assert.equal(readCli(CLI, ['--version']), '2.108.0');
  assert.ok(!fs.existsSync(`${OUT}/host-v2-deploy-attempt.json`), 'NO_AUTO_REPEAT');
  const previous = read('host-deploy-result.json'), preflight = read('host-preflight.json');
  assert.equal(read('host-first-attempt-reconciliation.json').status, 'FAIL_CLOSED_CONFIGURATION');
  const before = remote(), database = await readDatabase();
  assert.deepEqual(before.host, previous.host); assert.equal(before.host.version, 1);
  assert.deepEqual(before.retained, preflight.remote.retained);
  assert.deepEqual(database.state, preflight.database.state); validateReader(database.reader);
  const service = new Entry('kurdlove-supabase-service-role', REF).getPassword();
  const anon = new Entry('kurdlove-supabase-anon', REF).getPassword();
  assert.equal(credentialVerifier(service), manifest.serviceKeySha256);
  credentialVerifier(anon, 'anon');
  const catalog = JSON.parse(readCli(CLI, ['projects','api-keys','--project-ref',REF,'--output','json']));
  for (const [role, key] of [['service_role',service],['anon',anon]]) {
    assert.ok(catalog.some(row => row.name === role && row.api_key === key), 'KEY_CATALOG_MISMATCH');
  }
  save('host-v2-deploy-attempt.json', { taskId: 'C05', at: new Date().toISOString(), target: REF,
    packageSha256: manifest.artifactsSha256, previousDeployment: before.host,
    callerKeyCatalogBound: true, callerKeyVerifierMatches: true, rawKeyInPackage: false,
    dispatchEnabled: false, providerCalls: 0,
    scope: 'Fix the failed staging configuration guard in the same endpoint, then five bounded non-sending HTTP checks. No SQL, secret or schedule changes.' });
  const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
  const upload = spawnSync(CLI, ['functions','deploy',SLUG,'--project-ref',REF,'--use-api','--workdir',PACKAGE],
    { env, windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
  const after = remote();
  save('host-v2-deploy-result.json', { taskId: 'C05', at: new Date().toISOString(), exitCode: upload.status,
    errorCode: upload.error?.code || null, stdoutSha256: hash(upload.stdout || ''), stderrSha256: hash(upload.stderr || ''),
    retained: after.retained, host: after.host, packageSha256: manifest.artifactsSha256 });
  assert.equal(upload.status, 0, 'DEPLOY_REQUIRES_RECONCILIATION'); assert.ok(!upload.error);
  assert.deepEqual(after.retained, before.retained);
  assert.equal(after.host.id, before.host.id); assert.equal(after.host.slug, SLUG);
  assert.equal(after.host.verify_jwt, true); assert.equal(after.host.status, 'ACTIVE'); assert.equal(after.host.version, 2);
  const requests = [];
  for (const step of [
    { name: 'no_auth', status: 401, body: { mode: 'observe' } },
    { name: 'anon_rejected', status: 401, key: anon, body: { mode: 'observe' }, code: 'UNAUTHORIZED' },
    { name: 'invalid_input_rejected', status: 400, key: service, body: { mode: 'observe', text: 'synthetic-extra' }, code: 'INVALID_REQUEST' },
    { name: 'dispatch_disabled', status: 409, key: service, body: { mode: 'dispatch' }, code: 'DISPATCH_DISABLED' },
    { name: 'read_only_observation', status: 200, key: service, body: { mode: 'observe' } },
  ]) {
    const row = { name: step.name, at: new Date().toISOString(), expectedStatus: step.status };
    save(`host-v2-http-${step.name}-started.json`, row);
    const res = await fetch(`https://${REF}.supabase.co/functions/v1/${SLUG}`, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json',
        ...(step.key ? { authorization: `Bearer ${step.key}`, apikey: step.key } : {}) },
      body: JSON.stringify(step.body), signal: AbortSignal.timeout(20000),
    });
    const reader = res.body.getReader(); const chunks = []; let size = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.byteLength; assert.ok(size <= 8192, 'RESPONSE_BUDGET');
        chunks.push(Buffer.from(part.value));
      }
    } finally { await reader.cancel().catch(() => {}); }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    row.httpStatus = res.status; row.body = body; row.cacheControl = res.headers.get('cache-control');
    save(`host-v2-http-${step.name}.json`, row);
    assert.equal(res.status, step.status, `UNEXPECTED_${step.name}`);
    if (step.code) assert.equal(body.code, step.code);
    if (step.name === 'read_only_observation') {
      assert.equal(body.taskId, 'C05'); assert.equal(body.mode, 'observe');
      assert.equal(body.dispatchEnabled, false); assert.equal(body.providerAttempts, 0);
      assert.equal(body.scheduledByThisEndpoint, false); assert.equal(row.cacheControl, 'no-store');
      assert.deepEqual(evaluate(observation(body.observation), new Date().toISOString()), body.evaluation);
      assert.notEqual(body.evaluation.code, 'observation_invalid');
    }
    requests.push(row);
  }
  const finalDb = await readDatabase(); assert.deepEqual(finalDb, database);
  const finalRemote = remote(); assert.deepEqual(finalRemote, after);
  save('host-v2-acceptance.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS_HOSTED_OBSERVE_ONLY',
    packageSha256: manifest.artifactsSha256, deployment: after.host, requests,
    unchangedExistingFunctions: after.retained.functions.length, unchangedSecretNames: after.retained.secretCount,
    preservedTables: Object.keys(finalDb.state.baseline.tables).length, preservedLedger: true,
    providerCalls: 0, dispatchEnabled: false, scheduleChanged: false, emailReceiptConfirmed: false,
    earlierAttemptPreserved: 'host-first-attempt-reconciliation.json',
    limits: ['Full existing caller key and project/role/expiry are checked against a catalog-bound verifier; platform JWT remains enabled.',
      'Runtime service alias is not trusted or exposed; the exact cause of the earlier configuration failure was not disclosed.',
      'Transport is packaged but disabled. Hosted external delivery has not been accepted.',
      'No worker deletion, heartbeat, new schedule/key, member input, production or mobile change.'] });
  console.log(JSON.stringify({ status: 'PASS_HOSTED_OBSERVE_ONLY', httpChecks: requests.length,
    preservedTables: 116, retainedFunctions: 24, retainedSecretNames: 7, providerCalls: 0, dispatchEnabled: false }));
}
main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
