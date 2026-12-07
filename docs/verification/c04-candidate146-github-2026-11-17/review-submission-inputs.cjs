'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { scanArtifact } = require('../../../scripts/lib/artifact-secret-policy.cjs');
const { scanSource } = require('../../../scripts/lib/secrets-scan-policy.cjs');
const root = path.resolve(__dirname, '../../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const prefix = 'docs/verification/c04-candidate146-github-2026-11-17/';
const textExtensions = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.json', '.jsonc', '.md', '.sql', '.css', '.html', '.yml', '.yaml', '.txt', '.csv', '.xml', '.svg', '.properties', '.gradle', '.kt', '.java', '.swift', '.plist', '.sh', '.ps1', '.py', '.toml', '.example', '.prisma', '.patch', '.podspec', '.webmanifest', '.lock']);

function safePath(file) {
  assert.equal(typeof file, 'string');
  assert.ok(file && !file.includes('\\') && !path.posix.isAbsolute(file));
  assert.ok(!file.split('/').some(part => !part || part === '.' || part === '..'));
  assert.ok(!file.includes(':'));
  return file;
}

function contentFindings(text, file) {
  const findings = new Set(scanArtifact(text, '.txt', { projectRef: 'jajzwkfwuoxkvisvznet' }).findings);
  for (const finding of scanSource(text, { allowedTokenStorage: true,
    allowedFirebaseClientConfig: file === 'rork-2026-main/expo/google-services.json' })) findings.add(finding.name);
  if (/\b[A-Z0-9._%+-]+@(?:gmail|outlook|hotmail|icloud|yahoo)\.[A-Z]{2,}\b/i.test(text)) findings.add('personal-account-address-review');
  return [...findings].sort();
}

function disposition(file, findings, text) {
  if (file.startsWith('docs/') || file === 'PLAN.md' || file === 'apps/web/app/admin/launch-status.generated.json') return 'private-document-hold';
  if (findings.length) return 'literal-review-hold';
  return text ? 'source-pattern-check-clear-not-upload-authorized' : 'binary-review-hold';
}

function tests() {
  for (const bad of ['../outside', '/absolute', 'C:/outside', 'a\\b', 'a//b']) assert.throws(() => safePath(bad));
  assert.equal(safePath('scripts/check.cjs'), 'scripts/check.cjs');
  assert.equal(disposition('docs/proof.json', [], true), 'private-document-hold');
  assert.equal(disposition('PLAN.md', [], true), 'private-document-hold');
  assert.equal(disposition('apps/web/app/admin/launch-status.generated.json', [], true), 'private-document-hold');
  assert.equal(disposition('app/photo.jpg', [], false), 'binary-review-hold');
  assert.equal(disposition('app/file.ts', ['example'], true), 'literal-review-hold');
  assert.equal(disposition('app/file.ts', [], true), 'source-pattern-check-clear-not-upload-authorized');
  assert.ok(contentFindings('const contact="synthetic@example.gmail.com";', 'app.ts').length === 0);
  assert.ok(contentFindings('const contact="synthetic@gmail.com";', 'app.ts').includes('personal-account-address-review'));
  const fakeToken = 'sbp_' + 'z'.repeat(30);
  assert.ok(contentFindings(fakeToken, 'app.ts').includes('supabase-management-token'));
  assert.ok(!JSON.stringify(contentFindings(fakeToken, 'app.ts')).includes(fakeToken));
  return 16;
}

function main() {
  const assertions = tests();
  const packageProof = readJson(prefix + 'local-package.json');
  const manifestBytes = fs.readFileSync(path.join(root, packageProof.manifest.file));
  assert.equal(hash(manifestBytes), packageProof.manifest.sha256, 'Historical selection must remain unchanged');
  const manifest = JSON.parse(manifestBytes);
  const dispositions = readJson(prefix + 'submission-literal-dispositions.json');
  const reviewed = new Map(dispositions.records.map(item => [safePath(item.file), item]));
  assert.equal(reviewed.size, dispositions.records.length, 'No duplicated literal decisions');
  const selected = new Map(manifest.files.map(item => [safePath(item.file), { ...item, baselineSha256: item.sha256, evidence: ['local-package.json'] }]));
  const deltas = [
    ...readJson(prefix + 'preview-profile-preparation.json').changes.map(item => ({ file: item.path, sha256: item.afterSha256, evidence: 'preview-profile-preparation.json' })),
    ...readJson(prefix + 'staging-ci-preparation.json').changedFiles.map(item => ({ file: item.path, sha256: item.sha256, evidence: 'staging-ci-preparation.json' })),
    ...readJson('docs/verification/c01-account-register-2026-11-17/completion.json').sourceFiles.map(item => ({ file: item.path, sha256: item.sha256, evidence: 'C01 completion.json' })),
  ];
  for (const delta of deltas) {
    safePath(delta.file);
    const old = selected.get(delta.file);
    selected.set(delta.file, { ...old, file: delta.file, expectedCurrentSha256: delta.sha256,
      evidence: [...(old?.evidence || []), delta.evidence] });
  }
  const results = [];
  const totals = {};
  for (const entry of [...selected.values()].sort((a, b) => a.file.localeCompare(b.file, 'en'))) {
    const absolute = path.resolve(root, entry.file);
    assert.ok(absolute.startsWith(root + path.sep));
    assert.equal(fs.realpathSync(absolute), absolute, 'No linked input may be reviewed');
    assert.ok(fs.statSync(absolute).isFile(), 'Expected a selected regular file');
    const preliminary = disposition(entry.file, [], false);
    // Historical private documents remain held without opening or repacking their contents.
    if (preliminary === 'private-document-hold') {
      results.push({ file: entry.file, disposition: preliminary, contentRead: false,
        historicalSha256: entry.baselineSha256, evidence: entry.evidence });
      totals[preliminary] = (totals[preliminary] || 0) + 1;
      continue;
    }
    const bytes = fs.readFileSync(absolute);
    const currentSha256 = hash(bytes);
    const expected = entry.expectedCurrentSha256 || entry.baselineSha256;
    const isText = textExtensions.has(path.extname(entry.file).toLowerCase()) || ['.gitignore', '.gitattributes', '.easignore', '.npmrc.example', '_headers', '_redirects'].includes(path.basename(entry.file));
    const findings = isText ? contentFindings(bytes.toString('utf8'), entry.file) : [];
    if (currentSha256 !== expected) findings.push('unreconciled-source-delta');
    const decision = reviewed.get(entry.file);
    const reviewedLiteral = decision && decision.sha256 === currentSha256 &&
      JSON.stringify(decision.findings) === JSON.stringify(findings);
    const category = reviewedLiteral ? 'reviewed-test-or-template-not-upload-authorized' : disposition(entry.file, findings, isText);
    results.push({ file: entry.file, bytes: bytes.length, sha256: currentSha256,
      matchesRecordedInput: currentSha256 === expected, disposition: category, findings,
      literalDispositionMatched: !!reviewedLiteral, evidence: entry.evidence });
    totals[category] = (totals[category] || 0) + 1;
  }
  const proof = { format: 'kurdlove.c04-submission-privacy-review.v1', task: 'C04', recordedAt: new Date().toISOString(),
    result: 'BOUNDED_SUBMISSION_REVIEW_NOT_TRANSFER_CLEARANCE', selectedFiles: selected.size,
    historicalSelectedFiles: manifest.files.length, namedDeltaEntries: deltas.length,
    newNamedFiles: selected.size - manifest.files.length, totals, helperAssertionsPassed: assertions,
    policySources: ['scripts/lib/artifact-secret-policy.cjs', 'scripts/lib/secrets-scan-policy.cjs'],
    reviewedLiteralDecisions: 'submission-literal-dispositions.json',
    knownLimitation: 'Pattern checks are not proof of absence of all secrets or personal data. Test literals and public client identifiers require explicit disposition, not automatic deletion.',
    privateEvidenceDelivery: 'Not chosen or authorized. Existing plan link-existence gate remains unchanged; held documents are not replaced by stubs or silently omitted.',
    sourceDeltaBoundary: 'Only prior 3123-name selection plus two preview, three staging-CI and ten C01 register sources. No filesystem-wide or app-behavior scan.',
    actions: { networkRequests: 0, credentialStoreReads: 0, gitWrites: 0, filesCopiedOrDeleted: 0, appTestsRepeated: 0,
      productionOrProviderChanges: 0, uploads: 0, ciRuns: 0, historicalPackageModified: false }, results };
  fs.writeFileSync(path.join(__dirname, 'submission-privacy-review.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify({ selectedFiles: selected.size, newNamedFiles: proof.newNamedFiles, totals,
    literalHolds: results.filter(item => item.disposition === 'literal-review-hold').map(({ file, findings }) => ({ file, findings })) }, null, 2));
}

if (require.main === module) main();
module.exports = { safePath, contentFindings, disposition, tests };
