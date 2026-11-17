const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
const { Entry } = require('@napi-rs/keyring');
const { readDatabase, validateReader, remote } = require('./c05-operational-alert-host-stage.cjs');
const { readCli, credentialVerifier } = require('./member-translation-source-stage-prepare.cjs');
const { REF, SLUG, hash } = require('./c05-operational-alert-host-build.cjs');
const { createProbeHost, MARKER } = require('../supabase/candidates/c05-operational-alert/probe-host.cjs');

const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const ORIGINAL = 'tmp/c05-operation-alert-host-20261020-v2';
const PACKAGE = 'tmp/c05-hosted-chain-staging-20261020';
const ROLLBACK = 'tmp/c05-hosted-chain-restore-20261020';
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase-go.exe';
const DSN = 'https://bd214474e60a379db77478adefeb1e08@o4512229563105280.ingest.de.sentry.io/4512229587681360';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const evidence = name => read(`${OUT}/${name}`);
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const now = () => new Date().toISOString();
const safeError = error => error instanceof assert.AssertionError
  ? error.message.split('\n')[0].slice(0, 160) : error.code || error.name;
function writeFile(root, file, bytes) {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, bytes, { flag: 'wx' });
}
function checkFiles(root, artifacts) {
  for (const item of artifacts) {
    const bytes = fs.readFileSync(path.join(root, item.file));
    assert.equal(bytes.length, item.bytes, 'ARTIFACT_SIZE_CHANGED');
    assert.equal(hash(bytes), item.sha256, 'ARTIFACT_HASH_CHANGED');
  }
}
function keys(manifest) {
  const service = new Entry('kurdlove-supabase-service-role', REF).getPassword();
  const anon = new Entry('kurdlove-supabase-anon', REF).getPassword();
  assert.equal(credentialVerifier(service), manifest.serviceKeySha256);
  credentialVerifier(anon, 'anon');
  const catalog = JSON.parse(readCli(CLI, ['projects', 'api-keys', '--project-ref', REF, '--output', 'json']));
  for (const [role, key] of [['service_role', service], ['anon', anon]]) {
    assert.ok(catalog.some(row => row.name === role && row.api_key === key), 'EXISTING_KEY_BINDING_CHANGED');
  }
  return { service, anon };
}
function cli(args) {
  const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
  const result = spawnSync(CLI, args, {
    env, windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024,
  });
  return { exitCode: result.status, errorCode: result.error?.code || null,
    stdoutSha256: hash(result.stdout || ''), stderrSha256: hash(result.stderr || '') };
}
function sourceReadback(name, artifacts) {
  const dir = `tmp/c05-hosted-chain-${name}-readback-20261020`;
  assert.ok(!fs.existsSync(dir), 'PRESERVE_SOURCE_READBACK');
  fs.mkdirSync(dir, { recursive: true });
  const result = cli(['functions', 'download', SLUG, '--project-ref', REF, '--use-api', '--workdir', dir]);
  save(`host-chain-${name}-download.json`, { taskId: 'C05', at: now(), ...result });
  assert.equal(result.exitCode, 0, 'SOURCE_DOWNLOAD_FAILED'); assert.equal(result.errorCode, null);
  const sources = artifacts.filter(item => item.file.startsWith('supabase/functions/'));
  checkFiles(dir, sources);
  save(`host-chain-${name}-source.json`, {
    taskId: 'C05', at: now(), status: 'PASS_DEPLOYED_SOURCE_MATCH', checked: sources,
  });
}
function expectedHost(actual, before, version) {
  assert.deepEqual(actual.retained, before.retained, 'UNRELATED_REMOTE_CHANGED');
  assert.equal(actual.host.id, before.host.id); assert.equal(actual.host.slug, SLUG);
  assert.equal(actual.host.version, version); assert.equal(actual.host.verify_jwt, true);
  assert.equal(actual.host.status, 'ACTIVE');
}
function unused(db) {
  assert.ok(!db.state.ledger.ledger.some(row => row.environment === 'staging'
    && row.alert_code === 'heartbeat_missing'), 'SYNTHETIC_LEDGER_SLOT_ALREADY_USED');
}
async function http(name, key, body, probeHeader) {
  save(`host-chain-http-${name}-started.json`, { taskId: 'C05', at: now(), name });
  const result = await fetch(`https://${REF}.supabase.co/functions/v1/${SLUG}`, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}`, apikey: key } : {}),
      ...(probeHeader ? { 'x-c05-probe': MARKER } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
  const reader = result.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength; assert.ok(size <= 8192, 'RESPONSE_BUDGET');
      chunks.push(Buffer.from(part.value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  const record = { taskId: 'C05', at: now(), name, httpStatus: result.status,
    body: JSON.parse(Buffer.concat(chunks).toString('utf8')), cacheControl: result.headers.get('cache-control') };
  save(`host-chain-http-${name}.json`, record);
  return record;
}

async function prepare() {
  assert.ok(!fs.existsSync(PACKAGE) && !fs.existsSync(ROLLBACK), 'PRESERVE_EXISTING_PACKAGES');
  const original = read(`${ORIGINAL}/manifest.json`);
  assert.deepEqual(original, evidence('host-v2-local-checks.json').package);
  checkFiles(ORIGINAL, original.artifacts);
  const checks = evidence('host-probe-local-checks.json');
  assert.equal(checks.status, 'PASS_LOCAL_HOSTED_CHAIN_PROBE');
  for (const [file, digest] of Object.entries(checks.sourceHashes)) assert.equal(hash(fs.readFileSync(file)), digest);
  const previous = evidence('host-probe-preflight.json');
  const before = remote(), database = await readDatabase();
  assert.deepEqual(before, previous.remote); assert.equal(before.host.version, 2);
  assert.deepEqual(database, previous.database); validateReader(database.reader); unused(database);
  const credential = keys(original);
  for (const item of original.artifacts) writeFile(ROLLBACK, item.file, fs.readFileSync(path.join(ORIGINAL, item.file)));
  checkFiles(ROLLBACK, original.artifacts);
  const notBefore = now();
  const config = { serviceKeySha256: original.serviceKeySha256, dsn: DSN,
    notBefore, expiresAt: new Date(Date.parse(notBefore) + 600000).toISOString() };
  createProbeHost({ ...config, env: () => null });
  const compiled = await esbuild.build({
    entryPoints: ['supabase/candidates/c05-operational-alert/probe-host.cjs'], bundle: true,
    format: 'esm', platform: 'node', target: 'es2022', write: false,
    banner: { js: "import { Buffer } from 'node:buffer';" },
  });
  assert.equal(hash(compiled.outputFiles[0].contents), hash(fs.readFileSync('tmp/c05-hosted-chain-local-20261020/probe.mjs')));
  const files = {
    [`supabase/functions/${SLUG}/probe.mjs`]: compiled.outputFiles[0].text,
    [`supabase/functions/${SLUG}/index.ts`]: "import probe from './probe.mjs';\n"
      + `Deno.serve(probe.createProbeHost({ env: (name: string) => Deno.env.get(name), ...${JSON.stringify(config)} }));\n`,
    'supabase/config.toml': fs.readFileSync(`${ORIGINAL}/supabase/config.toml`, 'utf8'),
  };
  const artifacts = Object.entries(files).map(([file, text]) => ({ file, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  for (const [file, text] of Object.entries(files)) {
    assert.ok(!text.includes(credential.service) && !text.includes(credential.anon), 'RAW_CREDENTIAL_IN_PACKAGE');
    writeFile(PACKAGE, file, text);
  }
  const typecheck = spawnSync(path.resolve('tmp/b01-deno-1.46.3/deno.exe'), [
    'check', '--no-config', '--no-lock', `${PACKAGE}/supabase/functions/${SLUG}/index.ts`,
  ], { windowsHide: true, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024 });
  assert.equal(typecheck.status, 0, 'EXACT_ENTRY_TYPECHECK_FAILED');
  const manifest = { taskId: 'C05', projectRef: REF, marker: MARKER, config,
    artifacts, artifactsSha256: hash(JSON.stringify(artifacts)), original,
    scriptSha256: hash(fs.readFileSync(__filename)), checkedSourceHashes: checks.sourceHashes };
  writeFile(PACKAGE, 'manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  save('host-chain-preflight.json', { taskId: 'C05', at: now(), database, remote: before,
    packageSha256: manifest.artifactsSha256, typecheckExitCode: typecheck.status,
    rollbackFilesVerified: original.artifacts, publicDsnReadApproved: true,
    publicDsnBrowserReadAllowed: true, privateProviderKeyRead: false, unusedLedgerSlot: true,
    callerCatalogBinding: true, rawCredentialsInPackage: false, providerCalls: 0 });
  console.log(JSON.stringify({ status: 'READY_BOUNDED_STAGING_PROBE', expiresAt: config.expiresAt }));
}

async function run() {
  const manifest = read(`${PACKAGE}/manifest.json`), preflight = evidence('host-chain-preflight.json');
  assert.equal(manifest.scriptSha256, hash(fs.readFileSync(__filename)), 'ORCHESTRATION_CHANGED');
  assert.equal(manifest.artifactsSha256, preflight.packageSha256);
  assert.equal(hash(JSON.stringify(manifest.artifacts)), manifest.artifactsSha256);
  checkFiles(PACKAGE, manifest.artifacts); checkFiles(ROLLBACK, manifest.original.artifacts);
  for (const [file, digest] of Object.entries(manifest.checkedSourceHashes)) assert.equal(hash(fs.readFileSync(file)), digest);
  assert.ok(Date.parse(manifest.config.expiresAt) - Date.now() > 240000, 'INSUFFICIENT_PROBE_WINDOW');
  const before = remote(), database = await readDatabase();
  assert.deepEqual(before, preflight.remote); assert.deepEqual(database, preflight.database); unused(database);
  const credential = keys(manifest.original);
  save('host-chain-attempt.json', { taskId: 'C05', at: now(), target: REF,
    packageSha256: manifest.artifactsSha256, expiresAt: manifest.config.expiresAt,
    maximumSendingRequests: 1, retryAllowed: false, scheduleChanged: false,
    scope: 'One synthetic staging delivery through the existing ledger and existing public EU ingest. Always restore exact observe-only v2 source.' });
  let stopped = null, response = null, restoration = null;
  try {
    const upload = cli(['functions', 'deploy', SLUG, '--project-ref', REF, '--use-api', '--workdir', PACKAGE]);
    const hosted = remote();
    save('host-chain-deployment.json', { taskId: 'C05', at: now(), ...upload, remote: hosted });
    assert.equal(upload.exitCode, 0, 'PROBE_UPLOAD_UNCONFIRMED'); assert.equal(upload.errorCode, null);
    expectedHost(hosted, before, 3); sourceReadback('probe', manifest.artifacts);
    for (const step of [
      { name: 'no-auth', key: null, header: true, status: 401 },
      { name: 'anon', key: credential.anon, header: true, status: 401, code: 'UNAUTHORIZED' },
      { name: 'missing-marker', key: credential.service, header: false, status: 409, code: 'PROBE_HEADER_REQUIRED' },
      { name: 'extra-input', key: credential.service, header: true, status: 400, code: 'INVALID_REQUEST', extra: true },
    ]) {
      const result = await http(step.name, step.key, { mode: 'dispatch', ...(step.extra ? { extra: true } : {}) }, step.header);
      assert.equal(result.httpStatus, step.status, `UNEXPECTED_${step.name}`);
      if (step.code) assert.equal(result.body.code, step.code);
    }
    assert.deepEqual(await readDatabase(), database, 'STATE_CHANGED_BEFORE_SEND');
    assert.ok(Date.parse(manifest.config.expiresAt) - Date.now() > 60000, 'PROBE_WINDOW_TOO_SHORT');
    // This durable local receipt prevents rerunning an uncertain sending attempt.
    save('host-chain-send-attempt.json', { taskId: 'C05', at: now(), marker: MARKER, retryAllowed: false });
    response = await http('synthetic-dispatch', credential.service, { mode: 'dispatch' }, true);
    assert.equal(response.httpStatus, 200); assert.equal(response.body.synthetic, true);
    assert.equal(response.body.marker, MARKER);
  } catch (error) {
    stopped = safeError(error);
    save('host-chain-stopped.json', { taskId: 'C05', at: now(), code: stopped, retryAllowed: false });
  } finally {
    // Restore even after an ambiguous deploy or interrupted delivery. Never resend.
    save('host-chain-restore-attempt.json', { taskId: 'C05', at: now(), originalPackageSha256: manifest.original.artifactsSha256 });
    const upload = cli(['functions', 'deploy', SLUG, '--project-ref', REF, '--use-api', '--workdir', ROLLBACK]);
    const restored = remote();
    save('host-chain-restoration.json', { taskId: 'C05', at: now(), ...upload, remote: restored });
    assert.equal(upload.exitCode, 0, 'RESTORATION_REQUIRES_RECONCILIATION'); assert.equal(upload.errorCode, null);
    assert.ok([3, 4].includes(restored.host.version), 'UNEXPECTED_RESTORED_VERSION');
    expectedHost(restored, before, restored.host.version);
    sourceReadback('restored', manifest.original.artifacts);
    const disabled = await http('restored-dispatch-disabled', credential.service, { mode: 'dispatch' }, false);
    assert.equal(disabled.httpStatus, 409); assert.equal(disabled.body.code, 'DISPATCH_DISABLED');
    const observe = await http('restored-observation', credential.service, { mode: 'observe' }, false);
    assert.equal(observe.httpStatus, 200); assert.equal(observe.body.dispatchEnabled, false);
    assert.equal(observe.body.providerAttempts, 0); assert.equal(observe.body.scheduledByThisEndpoint, false);
    restoration = { remote: restored, dispatchEnabled: false, sourceVerified: true };
  }
  const after = await readDatabase();
  save('host-chain-after.json', { taskId: 'C05', at: now(), database: after, restoration, stopped, response });
  assert.deepEqual(after.state.baseline, database.state.baseline, 'EXISTING_DATABASE_CHANGED');
  assert.deepEqual(after.reader, database.reader);
  const { ledger: beforeRows, ...beforeObjects } = database.state.ledger;
  const { ledger: afterRows, ...afterObjects } = after.state.ledger;
  assert.deepEqual(afterObjects, beforeObjects);
  assert.deepEqual(afterRows.filter(row => !(row.environment === 'staging' && row.alert_code === 'heartbeat_missing')), beforeRows);
  const added = afterRows.filter(row => row.environment === 'staging' && row.alert_code === 'heartbeat_missing');
  assert.ok(added.length <= 1, 'UNEXPECTED_NEW_DELIVERIES');
  const delivery = response?.body?.delivery;
  if (added.length) {
    assert.equal(added[0].operation_key, 'account_deletion_worker');
    for (const field of ['due_count', 'failed_count', 'stalled_count']) assert.equal(added[0][field], 0);
    assert.ok(Date.parse(added[0].reserved_at) >= Date.parse(manifest.config.notBefore));
    assert.ok(Date.parse(added[0].reserved_at) < Date.parse(manifest.config.expiresAt));
  }
  const accepted = !stopped && delivery?.status === 'accepted' && delivery.providerOutcome === 'accepted'
    && delivery.attempts === 1 && delivery.reason === 'matching_provider_receipt'
    && added.length === 1 && added[0].delivery_status === 'accepted'
    && added[0].event_id.replaceAll('-', '') === delivery.eventId;
  save('host-chain-reconciliation.json', {
    taskId: 'C05', at: now(), status: 'RECONCILED_AND_OBSERVER_RESTORED',
    matchingProviderAndDurableReceipt: accepted,
    restoredVersion: restoration.remote.host.version, dispatchEnabled: false,
    sourceVerified: true, preservedTables: Object.keys(after.state.baseline.tables).length,
    preservedOtherFunctions: restoration.remote.retained.functions.length,
    preservedSecretNames: restoration.remote.retained.secretCount, existingLedgerRowsUnchanged: true,
    addedSyntheticDelivery: added, stopped, response: response?.body || null,
    emailReceiptConfirmed: false, automaticMonitoringEnabled: false, noResend: true,
  });
  console.log(JSON.stringify({ status: 'RECONCILED_AND_OBSERVER_RESTORED',
    stopped, matchingProviderAndDurableReceipt: accepted,
    addedDeliveries: added.length, deliveryStatus: added[0]?.delivery_status,
    response: response?.body || null }));
}
async function main() {
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, REF);
  assert.equal(process.env.C05_HOST_CHAIN_APPROVED, MARKER);
  assert.equal(readCli(CLI, ['--version']), '2.108.0');
  assert.equal(process.argv.length, 3);
  if (process.argv[2] === '--prepare-approved-once') await prepare();
  else if (process.argv[2] === '--run-approved-once') await run();
  else throw new Error('Unknown mode');
}
if (require.main === module) main().catch(error => { console.error(safeError(error)); process.exitCode = 1; });
