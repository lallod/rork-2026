const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Entry } = require('@napi-rs/keyring');
const { assessRemote, credentialVerifier, readCli, STAGING_REF, SLUG } = require('./member-translation-source-stage-prepare.cjs');

const ROOT = path.resolve(__dirname, '..');
const APPROVED_HASH = '2d165a3ff0e46642f979cd61153f4a7bf6069c266da81dddb2c962aed9c45627';
const APPROVED_PREPARATION = 'docs/verification/b01-cloudflare-pilot-2026-10-16/staging-source-retry-prepared-2026-10-18.json';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function validatePackage(directory, now = Date.now()) {
  const folder = path.resolve(directory);
  assert.equal(folder, path.join(ROOT, 'tmp/b01-source-stage-20261018-r3'), 'Only the approved package is permitted');
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  const original = JSON.parse(fs.readFileSync(path.join(ROOT, APPROVED_PREPARATION), 'utf8'));
  assert.equal(manifest.artifactsSha256, APPROVED_HASH, 'Approval does not cover another package');
  assert.equal(hash(JSON.stringify(manifest.artifacts)), APPROVED_HASH);
  assert.deepEqual(manifest, original.package, 'Prepared manifest changed');
  assert.equal(manifest.projectRef, STAGING_REF); assert.equal(manifest.slug, SLUG);
  assert.equal(manifest.verifyJwt, true); assert.equal(manifest.sqlIncluded, false);
  assert.deepEqual(manifest.newSecrets, []);
  assert.ok(Date.parse(manifest.notBefore) <= now && now + 300000 < Date.parse(manifest.expiresAt),
    'At least five minutes of the approved window must remain');
  for (const item of manifest.artifacts) {
    const file = path.resolve(folder, item.file);
    assert.ok(file.startsWith(folder + path.sep));
    assert.ok(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink());
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, item.bytes); assert.equal(hash(bytes), item.sha256);
  }
  const expected = manifest.artifacts.map(item => item.file).sort();
  const actual = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      assert.ok(!entry.isSymbolicLink(), 'No linked files may enter deployment');
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else actual.push(path.relative(folder, file).replaceAll('\\', '/'));
    }
  };
  visit(path.join(folder, 'supabase'));
  assert.deepEqual(actual.sort(), expected, 'Only the seven reviewed files may be uploaded');
  const ts = require('typescript');
  const entry = path.join(folder, `supabase/functions/${SLUG}/index.ts`);
  const ast = ts.createSourceFile(entry, fs.readFileSync(entry, 'utf8'), ts.ScriptTarget.Latest, true);
  const configurations = ast.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .filter(declaration => declaration.name.getText(ast) === 'config');
  assert.equal(configurations.length, 1, 'Exactly one pinned probe configuration is required');
  const config = JSON.parse(configurations[0].initializer.getText(ast));
  assert.match(config.serviceKeySha256, /^[a-f0-9]{64}$/);
  return { folder, manifest, baseline: original.remoteBaseline, config };
}

function assertSameBaseline(actual, expected) {
  assert.equal(actual.functionsSha256, expected.functionsSha256, 'Retained function metadata changed');
  assert.equal(actual.secretNamesSha256, expected.secretNamesSha256, 'Secret names changed');
}

function cleanupIdentity(current, owned) {
  assert.ok(current && owned, 'No deletion without a known owned deployment');
  for (const key of ['id', 'slug', 'name', 'version', 'ezbr_sha256', 'updated_at', 'verify_jwt'])
    assert.equal(current[key], owned[key], 'Probe identity changed; do not delete a replacement');
  assert.equal(current.slug, SLUG); assert.equal(current.name, SLUG);
  assert.equal(typeof current.verify_jwt, 'boolean'); assert.equal(current.version, 1);
  return true;
}

function validateKey(key, role) {
  credentialVerifier(key, role);
}

function validateKeyBinding(prepared, catalog, key) {
  const verifier = credentialVerifier(key);
  assert.ok(verifier === prepared.config.serviceKeySha256, 'Current key does not match the approved verifier');
  assert.ok(Array.isArray(catalog) && catalog.some(row => row.name === 'service_role' && row.api_key === key),
    'Current protected key does not match the staging API catalog');
  return { existingProtectedKeyMatchesApiCatalog: true, existingKeyMatchesApprovedVerifier: true,
    projectAndRoleValidated: true, rawKeyRecorded: false, newKeyCreated: false };
}

function validateAttemptOutput(output) {
  assert.equal(output, path.join(ROOT, 'tmp/b01-source-stage-retry-run-20261018.json'),
    'This approval permits one recorded attempt, not another output filename or retry');
  assert.ok(!fs.existsSync(output), 'Do not repeat an already-recorded attempt');
}

function safeProbeBody(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.ok !== true) {
    const allowed = new Set(['UNAUTHORIZED', 'GET_ONLY', 'FIXED_PROBE_ONLY', 'NO_INPUT_ALLOWED',
      'PROBE_UNAVAILABLE', 'PROBE_EXPIRED', 'REQUEST_ABORTED', 'PROBE_CLOSED', 'SOURCE_PROBE_FAILED']);
    return { code: allowed.has(body.code) ? body.code : Number.isInteger(body.code) ? body.code : null,
      message: ['Missing authorization header', 'Invalid JWT'].includes(body.message) ? body.message : null };
  }
  const memory = value => value && Object.fromEntries(['rss', 'heapTotal', 'heapUsed', 'external']
    .filter(key => Number.isFinite(value[key]) && value[key] >= 0).map(key => [key, value[key]]));
  return { ok: true, taskId: body.taskId === 'B01' ? 'B01' : null,
    instance: /^[a-f0-9-]{36}$/.test(body.instance) ? body.instance : null,
    invocation: Number.isInteger(body.invocation) ? body.invocation : null,
    sourceSha256: /^[a-f0-9]{64}$/.test(body.sourceSha256) ? body.sourceSha256 : null,
    initializationMs: Number.isFinite(body.initializationMs) ? body.initializationMs : null,
    totalMs: Number.isFinite(body.totalMs) ? body.totalMs : null,
    predictions: Array.isArray(body.predictions) ? body.predictions.slice(0, 3).map(row => ({
      expected: ['en', 'nb', 'ckb'].includes(row.expected) ? row.expected : null,
      actual: ['en', 'nb', 'ckb'].includes(row.actual) ? row.actual : null,
      ms: Number.isFinite(row.ms) ? row.ms : null,
    })) : [],
    memoryBefore: memory(body.memoryBefore), memoryAfter: memory(body.memoryAfter),
    runtime: body.runtime && Object.fromEntries(['deno', 'v8', 'typescript'].map(key => [key,
      typeof body.runtime[key] === 'string' ? body.runtime[key].replace(/[^\w. ()-]/g, '').slice(0, 160) : null])),
    memberContentAccepted: body.memberContentAccepted === false ? false : null,
    providerCalls: body.providerCalls === 0 ? 0 : null,
    databaseCalls: body.databaseCalls === 0 ? 0 : null };
}

async function run(args) {
  assert.equal(args.length, 6);
  assert.deepEqual(args.filter((_, i) => i % 2 === 0), ['--approved-staging-probe', '--cli', '--out']);
  const prepared = validatePackage(args[1]), binary = path.resolve(args[3]), output = path.resolve(args[5]);
  assert.ok(fs.statSync(binary).isFile());
  assert.equal(path.dirname(output), path.join(ROOT, 'tmp'));
  validateAttemptOutput(output);
  const serviceKey = new Entry('kurdlove-supabase-service-role', STAGING_REF).getPassword();
  const anonKey = new Entry('kurdlove-supabase-anon', STAGING_REF).getPassword();
  validateKey(serviceKey, 'service_role'); validateKey(anonKey, 'anon');
  const report = { taskId: 'B01', startedAt: new Date().toISOString(), projectRef: STAGING_REF, slug: SLUG,
    approval: { userMessage: 'Neste', scopedQuestion: 'One corrected temporary staging source probe using the existing-key verifier, at most six test requests and removal of only that probe; original expiry unchanged.',
      preparedEvidence: APPROVED_PREPARATION, packageSha256: APPROVED_HASH },
    sourceSha256: prepared.manifest.sourceSha256, requests: [], commands: [],
    uploadAttempted: false, deploymentConfirmed: false, cleanupConfirmed: false,
    sqlPerformed: false, providerCalls: 0, newCredentials: false, memberData: false, appActivation: false, productionChanged: false };
  const persist = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  const metadata = () => {
    const functions = JSON.parse(readCli(binary, ['functions', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
    const secrets = JSON.parse(readCli(binary, ['secrets', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
    return { functions, retained: assessRemote(functions.filter(row => row.slug !== SLUG), secrets),
      probe: functions.find(row => row.slug === SLUG) || null };
  };
  const command = (kind, arguments_) => {
    const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
    for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
    const result = spawnSync(binary, arguments_, { cwd: ROOT, env, windowsHide: true, encoding: 'utf8',
      timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    report.commands.push({ kind, at: new Date().toISOString(), arguments: arguments_, exitCode: result.status,
      errorCode: result.error?.code || null, stdoutSha256: hash(result.stdout || ''), stderrSha256: hash(result.stderr || '') });
    persist();
    return result.status === 0 && !result.error;
  };
  let owned, failure;
  try {
    assert.equal(readCli(binary, ['--version']), '2.108.0', 'Recheck a changed CLI before deployment');
    const before = metadata();
    assert.equal(before.probe, null, 'Probe already exists; do not overwrite it');
    assertSameBaseline(before.retained, prepared.baseline);
    report.before = before.retained;
    const catalog = JSON.parse(readCli(binary, ['projects', 'api-keys', '--project-ref', STAGING_REF, '--output', 'json']));
    report.credentialBinding = validateKeyBinding(prepared, catalog, serviceKey);
    report.uploadAttempted = true; persist();
    const uploaded = command('deploy', ['functions', 'deploy', SLUG, '--project-ref', STAGING_REF,
      '--use-api', '--workdir', prepared.folder]);
    const after = metadata();
    report.afterUpload = after;
    assert.ok(after.probe && after.probe.version === 1 && after.probe.name === SLUG
      && after.probe.created_at >= Date.parse(report.startedAt) - 60000, 'New deployment identity was not confirmed');
    owned = { ...after.probe };
    report.ownedDeployment = owned; persist();
    assert.ok(uploaded, 'Upload was not confirmed; reconcile remote state without retry');
    assert.ok(owned.verify_jwt === true && owned.status === 'ACTIVE', 'New protected deployment was not confirmed');
    report.deploymentConfirmed = true; persist();
    assertSameBaseline(after.retained, prepared.baseline);

    const endpoint = `https://${STAGING_REF}.supabase.co/functions/v1/${SLUG}`;
    const steps = [
      { name: 'unauthenticated_rejected', status: 401 },
      { name: 'anonymous_key_rejected', status: 401, key: anonKey, code: 'UNAUTHORIZED' },
      { name: 'method_rejected', status: 405, key: serviceKey, method: 'POST', code: 'GET_ONLY' },
      { name: 'custom_query_rejected', status: 400, key: serviceKey, suffix: '?test=unexpected', code: 'FIXED_PROBE_ONLY' },
      { name: 'fixed_source_first', status: 200, key: serviceKey },
      { name: 'fixed_source_second', status: 200, key: serviceKey },
    ];
    for (const step of steps) {
      assert.ok(report.requests.length < 6);
      const row = { name: step.name, at: new Date().toISOString(), expectedStatus: step.status, status: 'STARTED' };
      report.requests.push(row); persist();
      const started = performance.now();
      try {
        const response = await fetch(endpoint + (step.suffix || ''), { method: step.method || 'GET',
          redirect: 'error', headers: step.key ? { authorization: `Bearer ${step.key}`, apikey: step.key } : {},
          signal: AbortSignal.timeout(15000) });
        const reader = response.body?.getReader();
        let size = 0, text = '', decoder = new TextDecoder();
        if (reader) for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.length;
          if (size > 16384) { await reader.cancel(); throw new Error('Response budget exceeded'); }
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
        row.httpStatus = response.status; row.elapsedMs = performance.now() - started;
        row.body = safeProbeBody(JSON.parse(text));
        row.cacheControl = response.headers.get('cache-control');
        row.requestId = response.headers.get('sb-request-id');
        assert.equal(response.status, step.status, 'Unexpected probe status');
        if (step.code) assert.equal(row.body?.code, step.code, 'Expected handler rejection was not observed');
        if (step.status === 200) {
          assert.equal(row.body?.ok, true); assert.equal(row.body.taskId, 'B01');
          assert.equal(row.body.sourceSha256, prepared.manifest.sourceSha256);
          assert.deepEqual(row.body.predictions.map(item => [item.expected, item.actual]), [['en', 'en'], ['nb', 'nb'], ['ckb', 'ckb']]);
          assert.equal(row.body.memberContentAccepted, false); assert.equal(row.body.providerCalls, 0); assert.equal(row.body.databaseCalls, 0);
          assert.ok(row.body.instance && row.body.invocation >= 1 && row.body.invocation <= 2);
          assert.ok(Number.isFinite(row.body.totalMs) && row.body.totalMs <= 2000);
          assert.equal(row.cacheControl, 'no-store');
        }
        row.status = 'PASS';
      } catch (error) {
        row.status = 'FAIL'; row.elapsedMs = performance.now() - started;
        row.error = error.name === 'TimeoutError' ? 'CLIENT_DEADLINE' : 'PROBE_RESPONSE_NOT_ACCEPTED';
        throw new Error('A probe request failed; no automatic retry');
      } finally { persist(); }
    }
  } catch (error) {
    failure = error;
    report.failure = error.message;
    persist();
  } finally {
    if (owned) {
      try {
        const live = metadata();
        cleanupIdentity(live.probe, owned);
        report.cleanupStartedAt = new Date().toISOString(); persist();
        const deleted = command('delete-owned-probe', ['functions', 'delete', SLUG, '--project-ref', STAGING_REF, '--yes']);
        const afterCleanup = metadata();
        report.afterCleanup = afterCleanup.retained;
        report.cleanupDeleteCliSucceeded = deleted;
        assert.equal(afterCleanup.probe, null, 'Probe removal not confirmed');
        assertSameBaseline(afterCleanup.retained, prepared.baseline);
        report.cleanupConfirmed = true;
      } catch (error) {
        report.cleanupFailure = error.message;
        failure ||= error;
      }
    }
    report.finishedAt = new Date().toISOString();
    report.groupsPassed = report.requests.filter(row => row.status === 'PASS').length;
    const successes = report.requests.filter(row => row.httpStatus === 200 && row.status === 'PASS');
    report.sameIsolateReused = successes.length === 2 && successes[0].body.instance === successes[1].body.instance
      && successes[0].body.invocation === 1 && successes[1].body.invocation === 2;
    report.status = !failure && report.groupsPassed === 6 && report.cleanupConfirmed ? 'HOSTED_FIXED_SOURCE_PROBE_PASS' : 'INCOMPLETE';
    report.limitations = ['Finite fixed-input staging probe, not member Auth/consent or translation acceptance.',
      'No hosted resource stress test or supervisor-policy proof; returned memory samples are not peak memory.',
      'A second request is only warm-worker proof when instance and invocation show reuse.',
      'No SQL, provider inference, production or feature switch change.'];
    persist();
  }
  console.log(JSON.stringify({ status: report.status, groupsPassed: report.groupsPassed,
    requestsSent: report.requests.length, deploymentConfirmed: report.deploymentConfirmed,
    cleanupConfirmed: report.cleanupConfirmed, sameIsolateReused: report.sameIsolateReused,
    output: path.relative(ROOT, output), failure: report.failure, cleanupFailure: report.cleanupFailure }));
  if (failure) process.exitCode = 1;
}

module.exports = { validatePackage, validateAttemptOutput, cleanupIdentity, assertSameBaseline, validateKey, validateKeyBinding, safeProbeBody };
if (require.main === module) run(process.argv.slice(2)).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
