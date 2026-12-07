const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { Entry } = require('@napi-rs/keyring');
const ROOT = path.resolve(__dirname, '../..');
const REF = 'jajzwkfwuoxkvisvznet';
const PACKAGE = path.join(ROOT, 'tmp/c02-language-edge-package/2026-10-05');
const EVIDENCE = path.join(ROOT, 'docs/verification/c02-language-edge-deployment-2026-10-05');
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase.exe';
const { assessRemote, parseInventory, SLUGS } = require(path.join(ROOT, 'scripts/admin-language-draft-edge-prepare.cjs'));
const { outputPath } = require(path.join(ROOT, 'scripts/admin-language-draft-package.cjs'));
const { packageConnectionOptions } = require(path.join(ROOT, 'scripts/supabase-stage-chat-package.cjs'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(EVIDENCE, name)));
function checkArtifacts(relative) {
  const directory = path.join(ROOT, relative);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json')));
  for (const item of manifest.artifacts) {
    const file = path.resolve(directory, item.file);
    assert.ok(file.startsWith(directory + path.sep));
    assert.equal(fs.realpathSync(file), file);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, item.bytes); assert.equal(hash(bytes), item.sha256);
  }
  return { count: manifest.artifacts.length, sha256: manifest.artifactsSha256 };
}
function inventory(kind) {
  assert.ok(['functions', 'secrets'].includes(kind));
  const env = { ...process.env, NO_COLOR: '1' };
  for (const key of Object.keys(env)) if (/^(SUPABASE_|C02_LANGUAGE_)|^ADMIN_REQUIRE_MFA$/.test(key)) delete env[key];
  const result = spawnSync(CLI, [kind, 'list', '--project-ref', REF, '--output', 'json'],
    { cwd: PACKAGE, env, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  assert.ok(result.status === 0 && !result.error, 'Read-only metadata check failed');
  return parseInventory(result.stdout);
}
async function main() {
  const out = outputPath(process.argv.slice(2));
  const previous = read('after-c02-language-draft-read.json');
  const acceptance = read('acceptance.json');
  assert.equal(acceptance.status, 'DEPLOYED_GATED_HTTP_AND_DATABASE_VERIFIED');
  assert.equal(acceptance.projectRef, REF);
  const original = checkArtifacts('tmp/c02-language-stage-package/2026-10-05');
  const derived = checkArtifacts('tmp/c02-language-edge-package/2026-10-05');
  assert.equal(original.count, 24); assert.equal(derived.count, 19);
  assert.equal(derived.sha256, read('owner-approval.json').artifactsSha256);
  const functions = inventory('functions'), secrets = inventory('secrets');
  const retained = assessRemote(functions.filter(row => !SLUGS.includes(row.slug)), secrets);
  assert.deepEqual(retained.functions, previous.functions);
  assert.equal(retained.secretNamesSha256, previous.secretNamesSha256);
  const candidates = functions.filter(row => SLUGS.includes(row.slug));
  assert.deepEqual(candidates, previous.candidates);
  const secretValues = [...secrets].sort((a,b) => a.name.localeCompare(b.name)).map(({name,value}) => ({name,value}));
  const secretValuesSha256 = hash(JSON.stringify(secretValues));
  assert.equal(secretValuesSha256, previous.secretValuesSha256);
  const options = packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: REF,
    SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com',
    SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') });
  const password = new Entry('kurdlove-supabase', REF).getPassword(); assert.ok(password);
  const db = new Client({ ...options, password, application_name: 'kurdlove-c02-auth-readiness-read-only' });
  db.on('error', () => {});
  let readiness;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    try {
      const state = (await db.query("select current_setting('transaction_read_only') as read_only")).rows[0];
      assert.equal(state.read_only, 'on');
      readiness = (await db.query(`select count(*)::int as active_super_admins,
        count(*) filter(where exists(select 1 from auth.mfa_factors f where f.user_id=p.user_id and f.status='verified'))::int as with_verified_mfa
        from public.profiles p where p.role='super_admin' and p.status='active'
        and p.deleted_at is null and not coalesce(p.is_synthetic_user,false)`)).rows[0];
      assert.equal(readiness.active_super_admins, 1);
    } finally { assert.equal((await db.query('rollback')).command, 'ROLLBACK'); }
  } finally { await db.end().catch(() => {}); }
  const report = { ok: true, checkedAt: new Date().toISOString(), projectRef: REF,
    scope: 'Read-only remote deployment metadata and aggregate admin/MFA readiness; retained HTTP tests are not rerun.',
    originalArtifactsUnchanged: original.count, derivedArtifactsUnchanged: derived.count,
    retainedFunctionsUnchanged: retained.functions.length, deployedCandidatesUnchanged: candidates.length,
    candidateGatePresent: retained.candidateGatePresent, secretValueDigestsUnchangedSinceDeployment: true,
    adminReadiness: readiness, realAdminMfaReady: readiness.with_verified_mfa === 1,
    retainedHttpEvidence: { file: 'hosted-http.json', checkedAt: read('hosted-http.json').checkedAt, passed: 10 },
    sourceSha256: hash(fs.readFileSync(__filename)), databaseMutated: false, accountsOrMfaChanged: false,
    featureActivated: false, deploymentRepeated: false, productionChanged: false };
  outputPath(process.argv.slice(2)); fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report));
}
main().catch(() => { console.error('C02_READ_ONLY_RECHECK_FAILED; no activation or account change attempted'); process.exitCode=1; });
