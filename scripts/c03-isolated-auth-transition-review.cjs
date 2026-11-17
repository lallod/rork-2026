const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const OUT = 'docs/verification/c03-isolated-auth-transition-2026-10-22';
const PROOF = `${OUT}/36fe2a71-987b-4296-9bf9-7d592054c1d4.json`;
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file)));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const labels = ['content', 'report', 'safety', 'photo', 'master-edit', 'profile-edit', 'content-edit'];

function validate(proof) {
  assert.equal(proof.status, 'PASS_REAL_AUTH_ROLE_TRANSITION_ISOLATED');
  assert.equal(proof.error, undefined);
  assert.equal(proof.hostedAccesses, 0);
  assert.equal(proof.realAccountChanges, 0);
  assert.equal(proof.containersRemoved, 4);
  assert.equal(proof.temporaryPackageRemoved, true);
  assert.equal(proof.isolation.length, 4);
  assert.equal(proof.isolation[0].network, 'none');
  for (const item of proof.isolation) {
    assert.ok(['none', 'shared-isolated-loopback'].includes(item.network));
    assert.equal(item.rootReadOnly, true); assert.equal(item.nonRoot, true);
    assert.equal(item.noNewPrivileges, true); assert.deepEqual(item.capabilities, ['ALL']);
    assert.equal(item.hostMounts, 0); assert.equal(item.publishedPorts, 0); assert.equal(item.persistentVolumes, 0);
  }
  const value = proof.result;
  assert.equal(value.status, proof.status);
  assert.equal(value.jwtUnchangedAcrossTransition, true);
  assert.equal(value.jwtRole, 'authenticated');
  assert.equal(value.fixtureRoleBefore, 'super_admin'); assert.equal(value.fixtureRoleAfter, 'member');
  assert.equal(value.productFingerprintUnchangedDuringDenial, true);
  assert.deepEqual(value.independentSqlCounts, { audit: 7, moderationReceipts: 4, editReceipts: 3, admins: 0 });
  assert.ok(value.httpEvidence.authUserSuccesses >= 20);
  assert.equal(value.httpEvidence.rpcDenials, 14);
  assert.equal(value.checks.length, 51);
  assert.ok(value.checks.every(item => item.status === 'PASS'));
  const names = new Set(value.checks.map(item => item.name));
  assert.equal(names.size, 51);
  for (const label of labels) {
    assert.ok(names.has(label + ': real HTTP transaction allowed'));
    assert.ok(names.has(label + ': previous successful request/receipt denied after role loss'));
    assert.ok(names.has(label + ': new operation denied after role loss'));
    assert.ok(names.has(label + ': SQL independently denies former actor through real PostgREST'));
    assert.ok(names.has(label + ': user cannot invoke service-only transaction directly'));
  }
  assert.equal(proof.packageInfo.sources.length, 10);
  assert.equal(proof.packageInfo.sqlSources.length, 7);
  assert.equal(proof.packageInfo.installedLocalSql.length, 13);
}

function main() {
  const proof = read(PROOF);
  validate(proof);
  const negatives = [
    p => { p.status = 'ISOLATED_AUTH_TRANSITION_NOT_ACCEPTED'; },
    p => { p.hostedAccesses = 1; },
    p => { p.realAccountChanges = 1; },
    p => { p.isolation[0].network = 'bridge'; },
    p => { p.isolation[2].publishedPorts = 1; },
    p => { p.containersRemoved = 3; },
    p => { p.result.jwtUnchangedAcrossTransition = false; },
    p => { p.result.jwtRole = 'service_role'; },
    p => { p.result.independentSqlCounts.audit = 8; },
    p => { p.result.httpEvidence.rpcDenials = 13; },
    p => { p.result.checks[0].status = 'FAIL'; },
    p => { p.packageInfo.installedLocalSql.pop(); },
  ];
  for (const mutate of negatives) { const changed = structuredClone(proof); mutate(changed); assert.throws(() => validate(changed)); }
  const previousRole = read('docs/verification/c03-role-boundary-2026-10-20/reconciliation.json');
  const editSql = read('docs/verification/c03-data-edit-activation-2026-10-22/database-installed.json');
  const expectedSql = [...previousRole.installed, ...editSql.functions];
  for (const fn of proof.packageInfo.installedLocalSql) {
    const name = fn.signature.split('(')[0];
    const expected = expectedSql.find(value => value.name === (name.includes('.') ? name : 'public.' + name));
    assert.ok(expected, 'Previously delivered SQL required: ' + name);
    assert.equal(fn.sha256, expected.bodySha256 || expected.sourceSha256, 'Installed function body changed: ' + name);
  }
  const editEdge = read('docs/verification/c03-data-edit-activation-2026-10-22/edge-installed.json').downloaded.flatMap(item => item.files);
  const moderationEdge = read('docs/verification/c03-moderation-install-2026-10-09/remote-check.json').downloadedSourceFiles;
  const expectedEdge = [...editEdge, ...moderationEdge];
  for (const source of [...proof.packageInfo.sources, ...proof.packageInfo.sqlSources]) {
    assert.equal(hash(fs.readFileSync(path.join(ROOT, source.file))), source.sha256, 'Tested source changed: ' + source.file);
  }
  for (const source of proof.packageInfo.sources) {
    const expected = expectedEdge.find(item => item.file === source.file && item.sha256 === source.sha256);
    assert.ok(expected, 'Previously deployed Edge source required: ' + source.file);
  }
  const attempts = [
    ['a14a1c53-187e-412e-8662-ca81c4e31674', 'Offline bundler alias rejected before any service or test started; corrected to a resolver plugin.'],
    ['4c17231a-a316-44e8-af2e-0defc4739438', 'Auth readiness failed; isolated Auth database role search path corrected. Both containers removed.'],
    ['0959dbaa-7b47-4d89-b1c6-c2d11535b6ce', 'Main worker could not load the external fixture JSON from its virtual filesystem. Observed error was NotFound at readTextFile; test service stopped, all four containers removed. Corrected to a static JSON import.'],
  ].map(([id, explanation]) => {
    const file = `${OUT}/${id}.json`, value = read(file);
    assert.equal(value.status, 'ISOLATED_AUTH_TRANSITION_NOT_ACCEPTED');
    assert.equal(value.temporaryPackageRemoved, true);
    return { file, sha256: hash(fs.readFileSync(path.join(ROOT, file))), accepted: false, explanation };
  });
  const completion = { taskId: 'C03', at: new Date().toISOString(), status: 'ISOLATED_REAL_AUTH_ROLE_ACCEPTANCE_VERIFIED',
    evidence: PROOF, evidenceSha256: hash(fs.readFileSync(path.join(ROOT, PROOF))),
    acceptance: { actualAuthHttpChecks: 51, exactPreviouslyDeployedEdgeSources: 10, exactPreviouslyInstalledSqlBodies: 13,
      validatorNegativeCases: negatives.length, ordinaryJwtRemainedValid: true, revokedRoleDeniedForSevenOperationPaths: true,
      auditAndReceiptsUnchangedByDeniedRequests: true, hostedAccountsTouched: 0, productCodeChanges: 0 },
    previousAttempts: attempts,
    testSources: ['scripts/c03-isolated-auth-transition.cjs', 'scripts/fixtures/c03-auth-transition-main.mjs',
      'scripts/c03-isolated-auth-transition-review.cjs'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) })),
    boundary: 'Satisfies the existing C03 isolated Auth/fixture resumption path. No hosted role transition is claimed; the sole staging admin and provider MFA were not accessed or altered.',
    preservedEvidence: ['docs/verification/c03-data-edit-activation-2026-10-22/completion.json',
      'docs/verification/c03-role-boundary-2026-10-20/reconciliation.json'],
    remaining: 'C02 Excel/hosted language chain and the other named M1/native/manual gates remain separate. No full-app or mobile readiness claim.',
    milestoneAchieved: false, sources: [
      'https://raw.githubusercontent.com/supabase/supabase/master/docker/docker-compose.yml',
      'https://raw.githubusercontent.com/supabase/auth/master/README.md'] };
  fs.writeFileSync(path.join(ROOT, OUT, 'completion.json'), JSON.stringify(completion, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: completion.status, ...completion.acceptance }));
}
if (require.main === module) main();
module.exports = { validate };
