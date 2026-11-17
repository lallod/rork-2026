'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { safePath, contentFindings } = require('./review-submission-inputs.cjs');
const root = path.resolve(__dirname, '../../..');
const prefix = 'docs/verification/c04-candidate146-github-2026-11-17/';
const output = path.join(root, 'tmp/c04-reviewed-candidate-20261117');
const source = path.join(output, 'source');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const read = file => fs.readFileSync(path.join(root, safePath(file)));
const parent = '491aab570097a429777923baa004a6a41f7a8b8a';
const helpFile = 'docs/verification/c05-operational-alert-2026-10-20/provider-read.json';
const mutableDocuments = new Set(['PLAN.md', 'apps/web/app/admin/launch-status.generated.json']);

function sanitizeHelp(bytes) {
  const value = JSON.parse(bytes);
  const url = new URL(value.publicPlanReference.quotaReference);
  assert.equal(url.origin, 'https://www.sentry.help');
  assert.equal(url.pathname, '/en/articles/13964891-i-ve-exhausted-my-quota-what-now');
  assert.equal(url.searchParams.getAll('code').length, 1);
  url.searchParams.delete('code');
  value.publicPlanReference.quotaReference = url.href;
  return Buffer.from(JSON.stringify(value, null, 2) + '\n');
}

function main() {
  assert.ok(!fs.existsSync(output), 'Reviewed candidate directory must be new');
  const review = json(prefix + 'submission-privacy-review.json');
  const privateReview = json(prefix + 'private-evidence-transfer-review.json');
  const bootstrap = json(prefix + 'staging-ci-bootstrap-review.json');
  const expected = new Map(review.results.map(row => [row.file, row.sha256]));
  for (const row of privateReview.results) expected.set(row.file, row.sha256);
  for (const row of bootstrap.files) expected.set(row.file, row.sha256 || row.unchangedSha256);
  assert.equal(review.selectedFiles, 3135);
  const chosen = new Set(review.results.map(row => safePath(row.file)));
  const planBytes = read('PLAN.md');
  const planLinks = new Set();
  for (const match of planBytes.toString('utf8').matchAll(/!?\[[^\]\r\n]*\]\((<[^>]+>|[^)\r\n]+)\)/g)) {
    const value = match[1].replace(/^<|>$/g, '');
    if (/^(?:https?:|mailto:|data:|codex:|#)/i.test(value)) continue;
    const file = safePath(value.split('#')[0]);
    assert.ok(fs.statSync(path.join(root, file)).isFile(), 'Non-file plan input: ' + file);
    planLinks.add(file); chosen.add(file);
  }
  // These receipts support only the already reviewed delivery, not a new task queue.
  for (const file of ['submission-review-completion.json', 'submission-privacy-review.json',
    'private-evidence-transfer-review.json', 'staging-ci-bootstrap-review.json',
    'submission-literal-dispositions.json', 'prepare-reviewed-candidate.cjs']) chosen.add(prefix + file);
  const rows = [], changedDocuments = [], newInputs = [];
  for (const file of [...chosen].sort()) {
    safePath(file);
    const absolute = path.join(root, file);
    assert.equal(fs.realpathSync(absolute), absolute, 'Linked input: ' + file);
    assert.ok(!/(^|\/)(?:node_modules|\.git|tmp|\.next[^/]*|\.wrangler)(\/|$)/.test(file));
    assert.ok(!/(^|\/)\.env(?:\.|$)/.test(file) || /\.(?:example|template)$/.test(file));
    assert.ok(!/\.(?:jks|keystore|p12|pfx|pem|sqlite|log)$/i.test(file));
    const bytes = read(file), originalSha256 = hash(bytes), old = expected.get(file);
    if (old !== originalSha256) {
      assert.ok(mutableDocuments.has(file) || (old === undefined && file.startsWith('docs/')),
        'Unreviewed input delta: ' + file);
      const findings = contentFindings(bytes.toString('utf8'), file)
        .filter(name => name !== 'personal-account-address-review');
      assert.deepEqual(findings, [], 'New/changed evidence needs review: ' + file);
      (old ? changedDocuments : newInputs).push({ file, previousSha256: old || null, sha256: originalSha256 });
    }
    const copy = file === helpFile ? sanitizeHelp(bytes) : bytes;
    rows.push({ file, bytes: copy.length, originalSha256, sha256: hash(copy),
      sanitized: file === helpFile, data: copy });
  }
  const rootState = () => ({
    head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    indexSha256: hash(fs.readFileSync(path.join(root, '.git/index'))),
    refsSha256: hash(execFileSync('git', ['show-ref'], { cwd: root })),
  });
  const before = rootState();
  const upstreamNames = execFileSync('git', ['ls-tree', '-r', '--name-only', parent],
    { cwd: root, encoding: 'utf8' }).trim().split('\n');
  const omittedUpstreamPaths = upstreamNames.filter(file => !chosen.has(file));
  fs.mkdirSync(source, { recursive: true });
  assert.equal(fs.realpathSync(output), output);
  for (const row of rows) {
    const target = path.join(source, row.file);
    assert.ok(target.startsWith(source + path.sep));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, row.data, { flag: 'wx' });
    assert.equal(hash(fs.readFileSync(target)), row.sha256);
    delete row.data;
  }
  assert.deepEqual(rootState(), before, 'Original Git state changed');
  const report = {
    format: 'kurdlove.c04-reviewed-candidate-tree.v1', task: 'C04', recordedAt: new Date().toISOString(),
    result: 'LOCAL_REVIEWED_TREE_PREPARED_NOT_CI_ACCEPTANCE',
    sourceDirectory: path.relative(root, source).replaceAll('\\', '/'),
    expectedRemoteParent: parent, branch: 'staging-c04-20261117',
    authorization: 'Owner Fortsett planen after the specific private staging submission question; standing continuation approval applies. No payment or production approval.',
    selectedFiles: rows.length, reusedSelection: 3135, planEvidenceFiles: planLinks.size,
    planSha256: hash(planBytes), changedDocuments, newInputs,
    sanitizedEvidence: { file: helpFile, field: 'publicPlanReference.quotaReference',
      change: 'Remove only the code query parameter from the delivery copy; original bytes remain unchanged locally.' },
    omittedUpstreamPaths, omittedUpstreamMeaning: 'These paths are outside the reviewed candidate tree. The existing remote main and the original workspace are not changed or deleted.',
    originalGitState: before, originalGitStatePreserved: true,
    productionWorkflowSha256: rows.find(row => row.file === '.github/workflows/ci.yml').sha256,
    files: rows, appTestsRepeated: 0, gitWrites: 0, uploaded: false, ciStarted: false,
    blocker: 'Billing API lacks user scope and browser is signed out; free Actions allowance is unverified. No scope expansion or paid run authorized.'
  };
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ result: report.result, files: rows.length, planEvidence: planLinks.size,
    changedDocuments: changedDocuments.map(row => row.file), newInputs: newInputs.map(row => row.file),
    omittedUpstreamCount: omittedUpstreamPaths.length, sourceDirectory: report.sourceDirectory,
    manifestSha256: hash(fs.readFileSync(path.join(output, 'manifest.json'))) }, null, 2));
}

if (require.main === module) main();
module.exports = { sanitizeHelp };
