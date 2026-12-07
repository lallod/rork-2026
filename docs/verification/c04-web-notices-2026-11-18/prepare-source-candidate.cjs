'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {safePath, contentFindings} = require('../c04-candidate146-github-2026-11-17/review-submission-inputs.cjs');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rel = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: rel(path.resolve(root, file)), sha256: hash(read(file))});
const parentFile = 'docs/verification/c04-notices147-2026-11-18/source-candidate.json';
const parent = json(parentFile);
const delivered = json(path.join(__dirname, 'completion.json'));
const verified = json(path.join(__dirname, 'verify.json'));
const delta = delivered.change.file;
const original = path.resolve(root, parent.candidate.directory);
const targetRoot = path.join(root, 'tmp/c04-web-notices-source-20261118');
const target = path.join(targetRoot, 'source');
const branch = 'local-c04-web-notices-20261118';
const output = path.join(__dirname, 'source-candidate.json');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:GIT_|GITHUB_|GH_|SENTRY_|EXPO_|SUPABASE_)/i.test(key)));
Object.assign(env, {GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'KurdLove Local Candidate', GIT_AUTHOR_EMAIL: 'candidate@local.invalid',
  GIT_COMMITTER_NAME: 'KurdLove Local Candidate', GIT_COMMITTER_EMAIL: 'candidate@local.invalid'});
function git(cwd, args, input) {
  return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=NUL', '-c', 'commit.gpgsign=false', ...args],
    {cwd, env, input, windowsHide: true, encoding: input ? undefined : 'utf8', maxBuffer: 16e6, timeout: 120000});
}
const gitText = (cwd, args, input) => git(cwd, args, input).toString('utf8').trim();
const rootState = () => ({head: gitText(root, ['rev-parse', 'HEAD']), index: hash(read('.git/index')), refs: hash(Buffer.from(git(root, ['show-ref'])))});
const parentState = () => ({commit: gitText(original, ['rev-parse', 'HEAD']), tree: gitText(original, ['rev-parse', 'HEAD^{tree}']),
  status: gitText(original, ['status', '--porcelain']), manifest: hash(read(parent.candidate.manifest.file))});
function entries(cwd, tree) {
  return git(cwd, ['ls-tree', '-rz', '--full-tree', tree]).split('\0').filter(Boolean).map(line => {
    const match = /^(\d+) blob ([a-f0-9]+)\t(.+)$/.exec(line);
    assert(match && ['100644', '100755'].includes(match[1]), 'Only regular tracked blobs');
    return {mode: match[1], oid: match[2], file: safePath(match[3])};
  });
}

assert(!fs.existsSync(targetRoot) && !fs.existsSync(output), 'Preserve all prior candidates and evidence');
assert.equal(delta, 'scripts/build-kurdlove-beta-pages.cjs');
assert.equal(delivered.sourceBoundary.frozenCandidate, parent.candidate.commit);
for (const item of delivered.references) assert.equal(hash(read(item.file)), item.sha256);
assert.equal(verified.results.length, 6);
assert(verified.results.every(item => item.result === 'PASS'));
assert.equal(hash(read(delta)), delivered.change.sha256);
assert.equal(hash(read(path.join(original, delta))), delivered.reproducedDefect.inputBuilderSha256);
assert.deepEqual(contentFindings(read(delta).toString('utf8'), delta), []);
assert.equal(hash(read(parent.android.apk.file)), parent.android.apk.sha256);
const beforeRoot = rootState(), beforeParent = parentState();
assert.deepEqual(beforeParent, {commit: parent.candidate.commit, tree: parent.candidate.tree, status: '', manifest: parent.candidate.manifest.sha256});
const manifest = json(parent.candidate.manifest.file);
const baseTree = entries(original, parent.candidate.commit);
const byPath = new Map(baseTree.map(item => [item.file, item]));
assert.equal(baseTree.length, 3164);
assert.equal(manifest.files.length, baseTree.length);
const history = gitText(original, ['rev-list', 'HEAD']).split('\n');

fs.mkdirSync(target, {recursive: true});
gitText(target, ['init', '--template=', '--initial-branch=' + branch]);
gitText(target, ['-c', 'protocol.file.allow=always', 'fetch', '--no-tags', '--depth=' + history.length, original, parent.candidate.commit]);
assert.equal(gitText(target, ['rev-parse', 'FETCH_HEAD']), parent.candidate.commit);
gitText(target, ['read-tree', parent.candidate.commit]);
const files = [];
for (const item of manifest.files) {
  const file = safePath(item.file), source = path.join(original, file), destination = path.join(target, file);
  assert.equal(fs.realpathSync(source), source, 'No linked delivery inputs');
  const bytes = read(source);
  assert.equal(hash(bytes), item.sha256, file);
  const treeItem = byPath.get(file);
  assert(treeItem);
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.writeFileSync(destination, bytes, {flag: 'wx'});
  files.push({file, bytes: bytes.length, sha256: item.sha256, mode: treeItem.mode, oid: treeItem.oid});
}
const changed = files.find(item => item.file === delta), deltaBytes = read(delta);
const beforeSha256 = changed.sha256;
fs.writeFileSync(path.join(target, delta), deltaBytes);
changed.oid = gitText(target, ['hash-object', '-w', '--stdin'], deltaBytes);
changed.sha256 = hash(deltaBytes);
changed.bytes = deltaBytes.length;
gitText(target, ['update-index', '--cacheinfo', `${changed.mode},${changed.oid},${delta}`]);
const tree = gitText(target, ['write-tree']);
assert.equal(gitText(target, ['diff-tree', '--no-commit-id', '--name-status', '-r', parent.candidate.commit, tree]), 'M\t' + delta);
const actual = entries(target, tree);
assert.equal(actual.length, files.length);
for (const item of actual) {
  const expected = files.find(file => file.file === item.file);
  assert.equal(item.oid, expected.oid, item.file);
  assert.equal(item.mode, expected.mode, item.file);
  assert.equal(hash(read(path.join(target, item.file))), expected.sha256, item.file);
}
const commit = gitText(target, ['commit-tree', tree, '-p', parent.candidate.commit,
  '-m', 'C04: preserve third-party notices in reviewed web package']);
gitText(target, ['update-ref', 'refs/heads/' + branch, commit]);
assert.equal(gitText(target, ['status', '--porcelain']), '');
assert.equal(gitText(target, ['remote']), '');
assert.deepEqual(gitText(target, ['rev-list', 'HEAD']).split('\n'), [commit, ...history]);
gitText(target, ['fsck', '--no-reflogs', '--connectivity-only']);
assert.deepEqual(rootState(), beforeRoot);
assert.deepEqual(parentState(), beforeParent);
assert.equal(hash(read(parent.android.apk.file)), parent.android.apk.sha256);

const manifestPath = path.join(targetRoot, 'manifest.json');
const changes = [{file: delta, change: 'M', beforeSha256, sha256: changed.sha256, bytes: changed.bytes}];
const nextManifest = {format: 'kurdlove.c04-web-source-manifest.v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
  directory: rel(target), branch, commit, parent: parent.candidate.commit, tree, files, changes,
  inheritedTrackedBlobs: files.length - 1, independentGitMetadata: true, oldUnreviewedLocalHistoryIncluded: false};
fs.writeFileSync(manifestPath, JSON.stringify(nextManifest, null, 2) + '\n', {flag: 'wx'});
const result = {format: 'kurdlove.c04-web-source-binding.v1', taskIds: ['B06', 'C04'], recordedAt: nextManifest.recordedAt,
  result: 'LOCAL_SINGLE_FILE_WEB_DELTA_BOUND_NOT_UPLOAD_OR_RELEASE_ACCEPTANCE',
  candidate: {directory: rel(target), branch, commit, parent: parent.candidate.commit, tree, files: files.length,
    inheritedTrackedBlobs: files.length - 1, changes, manifest: evidence(manifestPath)},
  android: {...parent.android, binding: 'All native/app blobs are inherited unchanged from 05c6ea0; reuse existing Android147 binding without a rebuild or app test.'},
  verification: {exactOneFileDelta: true, otherBlobsAndModesInherited: true, cleanCommittedTree: true, noRemote: true,
    gitConnectivityPass: true, deltaPrivacyPatternsEmpty: true, reusedWebChecks: 6, appTestsRepeated: 0},
  preservation: {originalGitStateUnchanged: true, parentCandidateUnchanged: true, parentManifestUnchanged: true, signedAndroid147Unchanged: true},
  configurationBoundary: {planAndAdminSnapshotInherited: true, newerLocalReceiptsIncluded: false,
    note: 'The candidate retains historical prepared PLAN/admin snapshot bytes. Current local status is not claimed to be part of the candidate or deployed.'},
  transferBoundary: {newExactCommitUploadApproved: false, priorExactShaApprovalTransferred: false,
    destinationIfLaterApproved: 'Private lallod/rork-2026, staging-c04-20261117 only; not main, PR or local-c04-*',
    costBasisStillUnverified: true, blockedAccessRetriesPerformed: false},
  remaining: ['Normal current-candidate web build and hosted routing; previous-export packaging tests are not this acceptance.',
    'Exact candidate submission reconciliation and verified free CI basis before private push/run.',
    'Existing IPA/signing/H09 and license/rights requirements; C04, package4 and M1 remain open.'],
  actions: {originalWorkspaceGitWrites: false, newProductChange: false, dependenciesInstalled: false, appBuild: false,
    appStart: false, mobileInstall: false, providerAccess: false, credentialsRead: false, networkFetch: false,
    localGitObjectFetchOnly: true, push: false, ci: false, purchase: false, email: false, production: false, publication: false, newUserJourneysApproved: []},
  references: [parentFile, parent.candidate.manifest.file, path.join(__dirname, 'completion.json'), path.join(__dirname, 'verify.json'), __filename].map(evidence)};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, commit, parent: parent.candidate.commit, files: files.length,
  changedFiles: [delta], inherited: files.length - 1, priorCandidatesPreserved: true, reusedWebChecks: 6, push: false}));
