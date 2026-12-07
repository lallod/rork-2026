const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const { assessRemote, parseInventory, buildEdgePackage, deploymentCommands, SLUGS } = require(path.join(ROOT, 'scripts/admin-language-draft-edge-prepare.cjs'));
const { validateBundle } = require(path.join(ROOT, 'scripts/admin-language-draft-stage-runtime-check.cjs'));
const REF = 'jajzwkfwuoxkvisvznet';
const PACKAGE = path.join(ROOT, 'tmp/c02-language-edge-package/2026-10-05');
const EVIDENCE = path.join(ROOT, 'docs/verification/c02-language-edge-deployment-2026-10-05');
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase.exe';
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file));
const save = (file, data) => fs.writeFileSync(path.join(EVIDENCE, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const env = { ...process.env, NO_COLOR: '1' };
for (const key of Object.keys(env)) if (/^(SUPABASE_|C02_LANGUAGE_)|^ADMIN_REQUIRE_MFA$/.test(key)) delete env[key];

function cli(args, timeout = 60000) {
  return spawnSync(CLI, args, { cwd: PACKAGE, env, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 });
}
function readCli(args) {
  const result = cli(args);
  assert.ok(result.status === 0 && !result.error, 'Read-only CLI request failed');
  return result.stdout.trim();
}
function snapshot(expectedSlugs) {
  const functions = parseInventory(readCli(['functions', 'list', '--project-ref', REF, '--output', 'json']));
  const secrets = parseInventory(readCli(['secrets', 'list', '--project-ref', REF, '--output', 'json']));
  const retained = assessRemote(functions.filter(row => !SLUGS.includes(row.slug)), secrets);
  const before = read(path.join(PACKAGE, 'preflight.json'));
  assert.deepEqual(retained.functions, before.functions, 'An existing function changed');
  assert.equal(retained.secretNamesSha256, before.secretNamesSha256);
  assert.equal(retained.secretCount, before.secretCount);
  const candidates = functions.filter(row => SLUGS.includes(row.slug));
  assert.deepEqual(candidates.map(row => row.slug).sort(), [...expectedSlugs].sort(), 'Unexpected candidate presence; no retry or replacement');
  for (const row of candidates) {
    assert.equal(row.name, row.slug); assert.equal(row.verify_jwt, true);
    assert.equal(row.status, 'ACTIVE'); assert.equal(row.version, 1);
    assert.match(row.ezbr_sha256, /^[a-f0-9]{64}$/);
  }
  return { checkedAt: new Date().toISOString(), projectRef: REF, ...retained, candidates,
    secretMetadataSha256: hash(JSON.stringify([...secrets].sort((a, b) => a.name.localeCompare(b.name)))),
    secretValuesSha256: hash(JSON.stringify([...secrets].sort((a, b) => a.name.localeCompare(b.name)).map(row => ({ name: row.name, value: row.value })))),
    secretUpdatedAt: [...new Set(secrets.map(row => row.updated_at))] };
}
function validatePackage() {
  validateBundle(path.join(ROOT, 'tmp/c02-language-stage-package/2026-10-05'));
  const bundle = buildEdgePackage();
  const files = [];
  function walk(dir, prefix = '') {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name), stat = fs.lstatSync(file), relative = prefix + name;
      assert.ok(!stat.isSymbolicLink());
      if (stat.isDirectory()) walk(file, relative + '/');
      else { assert.ok(stat.isFile()); files.push(relative); }
    }
  }
  walk(PACKAGE);
  const expected = [...bundle.files.keys(), 'manifest.json', 'preflight.json'];
  const cache = 'supabase/.temp/linked-project.json';
  if (files.includes(cache)) {
    const linked = read(path.join(PACKAGE, cache));
    assert.deepEqual(Object.keys(linked).sort(), ['name', 'organization_id', 'organization_slug', 'ref']);
    assert.equal(linked.ref, REF);
    assert.ok(Object.values(linked).every(value => typeof value === 'string'));
    expected.push(cache);
  }
  assert.deepEqual(files.sort(), expected.sort());
  for (const [file, bytes] of bundle.files) assert.deepEqual(fs.readFileSync(path.join(PACKAGE, file)), bytes);
  assert.deepEqual(read(path.join(PACKAGE, 'manifest.json')), { ...bundle.manifest, commandsRequiringApproval: deploymentCommands(PACKAGE) });
  return bundle.manifest.artifactsSha256;
}
function main() {
  const args = process.argv.slice(2);
  assert.equal(args.length, 1);
  assert.ok(['--execute-approved', '--resume-before-first-upload', '--continue-read-after-reconciliation'].includes(args[0]));
  const resume = args[0] === '--resume-before-first-upload';
  const readOnlyRemainder = args[0] === '--continue-read-after-reconciliation';
  assert.equal(fs.existsSync(path.join(EVIDENCE, 'started.json')), resume || readOnlyRemainder, 'Reconcile any started operation');
  if (resume) {
    assert.ok(!fs.readdirSync(EVIDENCE).some(name => name.startsWith('attempt-') || name.startsWith('result-')), 'An upload was attempted; automatic retry refused');
  }
  if (readOnlyRemainder) {
    assert.ok(!fs.existsSync(path.join(EVIDENCE, 'attempt-c02-language-draft-read.json')), 'Read endpoint was already attempted');
    const first = read(path.join(EVIDENCE, 'result-c02-language-draft-command.json'));
    const reconciled = read(path.join(EVIDENCE, 'command-reconciliation.json'));
    assert.equal(first.exitCode, 0); assert.equal(first.errorCode, null);
    assert.equal(reconciled.retainedFunctionsSame, true); assert.equal(reconciled.secretNamesSame, true);
    assert.equal(reconciled.candidateGatePresent, false);
    assert.deepEqual(reconciled.candidateFunctions.map(row => row.slug), [SLUGS[0]]);
    assert.equal(read(path.join(EVIDENCE, 'command-http.json')).ok, true);
  }
  const approval = read(path.join(EVIDENCE, 'owner-approval.json'));
  assert.equal(approval.approved, true); assert.equal(approval.projectRef, REF);
  assert.deepEqual(approval.slugs, SLUGS);
  assert.equal(validatePackage(), approval.artifactsSha256);
  assert.equal(readCli(['--version']), '2.108.0');
  const database = read(path.join(EVIDENCE, 'database-before.json'));
  assert.equal(database.ok, true); assert.equal(database.projectRef, REF);
  assert.ok(Date.now() - Date.parse(database.checkedAt) < 30 * 60000, 'Refresh read-only database precheck');
  const before = snapshot(readOnlyRemainder ? [SLUGS[0]] : []);
  if (readOnlyRemainder) {
    assert.deepEqual(before.candidates, read(path.join(EVIDENCE, 'command-reconciliation.json')).candidateFunctions);
    save('reconciled-before-read.json', { ...before,
      reason: 'First endpoint independently verified, including default-off HTTP. Platform default-secret timestamps refreshed during upload; compare value digests without timestamps for the remaining upload.',
      firstUploadSecretValueEqualityProven: false, executorSha256: hash(fs.readFileSync(__filename)) });
  } else if (resume) {
    const prior = read(path.join(EVIDENCE, 'before.json'));
    assert.deepEqual(before.functions, prior.functions);
    assert.equal(before.secretMetadataSha256, prior.secretMetadataSha256);
    save('resume-before-first-upload.json', { ...before, reason: 'CLI read created exact staging linked-project metadata; no deploy command had been attempted.',
      executorSha256: hash(fs.readFileSync(__filename)), automaticRetry: false });
  } else {
    save('before.json', before);
    save('started.json', { startedAt: new Date().toISOString(), projectRef: REF, approvedSlugs: SLUGS,
      approvalSha256: hash(fs.readFileSync(path.join(EVIDENCE, 'owner-approval.json'))), artifactsSha256: approval.artifactsSha256,
      executorSha256: hash(fs.readFileSync(__filename)), automaticRetry: false });
  }
  const completed = readOnlyRemainder ? [SLUGS[0]] : [];
  for (const [index, slug] of SLUGS.entries()) {
    if (completed.includes(slug)) continue;
    validatePackage();
    const current = snapshot(completed);
    assert.equal(current.secretValuesSha256, before.secretValuesSha256);
    save(`before-${slug}.json`, current);
    const args = deploymentCommands(PACKAGE)[index];
    save(`attempt-${slug}.json`, { startedAt: new Date().toISOString(), args, retry: false });
    const result = cli(args, 180000);
    const redact = value => String(value || '').replace(/(?:sbp_|sb_secret_|eyJ)[A-Za-z0-9._-]+/g, '[REDACTED]');
    save(`result-${slug}.json`, { observedAt: new Date().toISOString(), exitCode: result.status,
      errorCode: result.error?.code || null, stdout: redact(result.stdout), stderr: redact(result.stderr) });
    assert.ok(result.status === 0 && !result.error, 'Deployment command did not finish successfully; reconcile before retrying');
    completed.push(slug);
    const observed = snapshot(completed);
    assert.equal(observed.secretValuesSha256, before.secretValuesSha256);
    if (readOnlyRemainder) assert.deepEqual(observed.candidates.find(row => row.slug === SLUGS[0]), before.candidates[0]);
    save(`after-${slug}.json`, observed);
    console.log(JSON.stringify({ deployedAndIndependentlyListed: slug, verifyJwt: true, runtimeGatePresent: false, existingFunctionsUnchanged: observed.functions.length }));
  }
  save('deployment-receipt.json', { status: 'DEPLOYED_GATED_METADATA_VERIFIED', checkedAt: new Date().toISOString(),
    projectRef: REF, slugs: completed, artifactsSha256: approval.artifactsSha256,
    verifyJwt: true, runtimeGatePresent: false, existingFunctionsUnchanged: before.functions.length,
    httpAcceptance: false, hostedFrozenLockEnforcement: false, realAuthMfaAcceptance: false,
    databaseMutated: false, productionChanged: false, accountsOrMfaChanged: false });
}
try { main(); } catch (error) {
  console.error('Approved deployment stopped. Inspect saved receipt and reconcile remote metadata before any retry.');
  process.exitCode = 1;
}
