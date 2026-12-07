'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { safePath, contentFindings } = require('../c04-candidate146-github-2026-11-17/review-submission-inputs.cjs');
const root = path.resolve(__dirname, '../../..');
const oldPrefix = 'docs/verification/c04-candidate146-github-2026-11-17/';
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: relative(path.resolve(root, file)), sha256: sha(read(file))});
const old = json(oldPrefix + 'reviewed-candidate-completion.json');
const meta = json(path.join(__dirname, 'candidate.json'));
const signed = json(path.join(__dirname, 'signed-artifact-check.json'));
const localCheck = json(oldPrefix + 'distribution-notice-local-check.json');
const original = path.resolve(root, old.candidate.directory);
const targetRoot = path.join(root, 'tmp/c04-notices147-source-20261118');
const target = path.join(targetRoot, 'source');
const branch = 'local-c04-notices147-20261118';
const appPrefix = 'rork-2026-main/expo/';
const deltas = [appPrefix + 'app.json', appPrefix + 'assets/legal/third_party_notices.json'];
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:GIT_|GITHUB_|GH_|SENTRY_|EXPO_|SUPABASE_)/i.test(key)));
Object.assign(env, {GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'KurdLove Local Candidate', GIT_AUTHOR_EMAIL: 'candidate@local.invalid',
  GIT_COMMITTER_NAME: 'KurdLove Local Candidate', GIT_COMMITTER_EMAIL: 'candidate@local.invalid'});
function git(cwd, args, input) {
  return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=NUL', '-c', 'commit.gpgsign=false', ...args],
    {cwd, env, input, windowsHide: true, encoding: input ? undefined : 'utf8', maxBuffer: 16e6, timeout: 120000});
}
const gitText = (cwd, args, input) => git(cwd, args, input).toString('utf8').trim();
function rootGitState() {
  return {head: gitText(root, ['rev-parse', 'HEAD']), indexSha256: sha(read('.git/index')),
    refsSha256: sha(Buffer.from(git(root, ['show-ref'])))};
}
function frozenState() {
  return {commit: gitText(original, ['rev-parse', 'HEAD']), tree: gitText(original, ['rev-parse', 'HEAD^{tree}']),
    status: gitText(original, ['status', '--porcelain']), manifestSha256: sha(read(old.candidate.manifest))};
}
function treeEntries(cwd, tree) {
  return git(cwd, ['ls-tree', '-rz', '--full-tree', tree]).split('\0').filter(Boolean).map(line => {
    const match = /^(\d+) blob ([a-f0-9]+)\t(.+)$/.exec(line);
    assert(match, 'Only regular tracked blobs are allowed');
    assert(['100644', '100755'].includes(match[1]));
    return {mode: match[1], oid: match[2], file: safePath(match[3])};
  });
}

assert.equal(signed.result, 'PASS_NOTICE_IN_SIGNED_APK');
assert.equal(sha(read(signed.apk.file)), signed.apk.sha256);
assert.equal(localCheck.summary.passed, 12);
assert.equal(localCheck.summary.failed, 0);
assert.equal(meta.sourceCandidateBase, old.candidate.commit);
assert.equal(sha(read(old.candidate.manifest)), old.candidate.manifestSha256);
assert(!fs.existsSync(targetRoot), 'Never replace a candidate');
assert(!fs.existsSync(path.join(__dirname, 'source-candidate.json')), 'Never replace evidence');
const beforeRoot = rootGitState(), beforeFrozen = frozenState();
assert.deepEqual(beforeFrozen, {commit: old.candidate.commit, tree: old.candidate.tree,
  status: '', manifestSha256: old.candidate.manifestSha256});
const baseline = json(old.candidate.manifest);
assert.equal(baseline.files.length, old.candidate.files);
const baseTree = treeEntries(original, old.candidate.commit);
assert.equal(baseTree.length, baseline.files.length);
const baseEntries = new Map(baseTree.map(item => [item.file, item]));

const notices = json(deltas[1]);
assert.equal(sha(read(deltas[1])), signed.notice.sha256);
assert.equal(sha(read(deltas[0])), meta.sourceControls['app.json']);
assert.deepEqual(contentFindings(read(deltas[0]).toString(), deltas[0]), []);
assert.deepEqual(contentFindings(read(deltas[1]).toString(), deltas[1]), ['personal-account-address-review']);
const email = /\b[A-Z0-9._%+-]+@(?:gmail|outlook|hotmail|icloud|yahoo)\.[A-Z]{2,}\b/ig;
const authorNotices = [];
for (const document of notices.documents) {
  const matches = document.text.match(email) || [];
  if (!matches.length) continue;
  assert.equal(sha(Buffer.from(document.text)), document.id);
  const lines = document.text.split('\n').filter(line => {email.lastIndex = 0; return email.test(line);});
  assert(lines.every(line => /^Copyright \(c\) /.test(line)), 'Only preserved upstream copyright lines');
  authorNotices.push({documentSha256: document.id, occurrences: matches.length,
    components: notices.components.filter(component => component.notices.includes(document.id)).map(component => component.name)});
}
assert.equal(authorNotices.reduce((sum, item) => sum + item.occurrences, 0), 8);
const withoutTexts = {...notices, documents: notices.documents.map(({text, ...rest}) => rest)};
assert.equal(JSON.stringify(withoutTexts).match(email), null, 'No account address outside upstream license text');
for (const file of deltas) assert(!/autoviken\s*@\s*gmail\.com/i.test(read(file).toString()), 'Prohibited project identity');
const oldConfig = json(path.join(original, deltas[0]));
const currentConfig = json(deltas[0]);
const pluginIndex = oldConfig.expo.plugins.findIndex(plugin => plugin === 'expo-asset');
assert(pluginIndex >= 0);
oldConfig.expo.plugins[pluginIndex] = ['expo-asset', {assets: ['./assets/legal/third_party_notices.json']}];
assert.deepEqual(currentConfig, oldConfig, 'Only the already tested asset configuration changes');

fs.mkdirSync(target, {recursive: true});
gitText(target, ['init', '--template=', '--initial-branch=' + branch]);
gitText(target, ['-c', 'protocol.file.allow=always', 'fetch', '--no-tags', '--depth=2', original, old.candidate.commit]);
assert.equal(gitText(target, ['rev-parse', 'FETCH_HEAD']), old.candidate.commit);
gitText(target, ['read-tree', old.candidate.commit]);
const files = new Map();
for (const item of baseline.files) {
  const file = safePath(item.file);
  const source = path.join(original, file);
  assert.equal(fs.realpathSync(source), source, 'No linked delivery inputs');
  const bytes = read(source);
  assert.equal(sha(bytes), item.sha256, file);
  const destination = path.join(target, file);
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.writeFileSync(destination, bytes, {flag: 'wx'});
  files.set(file, {file, bytes: bytes.length, sha256: item.sha256, ...baseEntries.get(file)});
}
const changes = [];
for (const file of deltas) {
  const bytes = read(file), prior = files.get(file);
  const destination = path.join(target, file);
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.writeFileSync(destination, bytes, {flag: prior ? 'w' : 'wx'});
  const oid = gitText(target, ['hash-object', '-w', '--stdin'], bytes);
  const mode = prior?.mode || '100644';
  gitText(target, ['update-index', '--add', '--cacheinfo', `${mode},${oid},${file}`]);
  files.set(file, {file, bytes: bytes.length, sha256: sha(bytes), mode, oid});
  changes.push({file, change: prior ? 'M' : 'A', beforeSha256: prior?.sha256 || null, sha256: sha(bytes), bytes: bytes.length});
}
const tree = gitText(target, ['write-tree']);
const actualDelta = gitText(target, ['diff-tree', '--no-commit-id', '--name-status', '-r', old.candidate.commit, tree]);
assert.deepEqual(actualDelta.split('\n').sort(), changes.map(item => `${item.change}\t${item.file}`).sort());
const actualTree = treeEntries(target, tree);
assert.equal(actualTree.length, 3164);
for (const item of actualTree) {
  const expected = files.get(item.file);
  assert.equal(item.oid, expected.oid, item.file);
  assert.equal(item.mode, expected.mode, item.file);
  assert.equal(sha(read(path.join(target, item.file))), expected.sha256, item.file);
}
for (const [file, hash] of Object.entries(meta.sourceControls)) {
  assert.equal(files.get(appPrefix + file).sha256, hash, file);
}
const nativeConfig = JSON.parse(JSON.stringify(currentConfig));
nativeConfig.expo.android.versionCode = 147;
assert.deepEqual(nativeConfig, json(path.join(root, meta.candidate, 'app.json')), 'Only recorded native build-number override');
const commit = gitText(target, ['commit-tree', tree, '-p', old.candidate.commit,
  '-m', 'C04: include reviewed third-party notices bound to Android 147']);
gitText(target, ['update-ref', 'refs/heads/' + branch, commit]);
assert.equal(gitText(target, ['status', '--porcelain']), '');
assert.equal(gitText(target, ['remote']), '', 'No remote destination configured');
assert.deepEqual(gitText(target, ['rev-list', 'HEAD']).split('\n'), [commit, old.candidate.commit, old.candidate.parent]);
assert.deepEqual(rootGitState(), beforeRoot, 'Original workspace Git state must stay unchanged');
assert.deepEqual(frozenState(), beforeFrozen, 'Frozen reviewed candidate must stay unchanged');

const manifest = {format: 'kurdlove.c04-notices147-source-manifest.v1', taskIds: ['B06', 'C04'],
  recordedAt: new Date().toISOString(), directory: relative(target), branch, commit, parent: old.candidate.commit, tree,
  files: [...files.values()].sort((a,b) => a.file.localeCompare(b.file, 'en')), changes,
  inheritedTrackedBlobs: 3162, oldLocalHistoryIncluded: false, independentGitMetadata: true};
const manifestPath = path.join(targetRoot, 'manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', {flag: 'wx'});
const result = {format: 'kurdlove.c04-notices147-source-binding.v1', taskIds: ['B06', 'C04'], recordedAt: manifest.recordedAt,
  result: 'LOCAL_TWO_FILE_CANDIDATE_BOUND_TO_ANDROID147_NOT_UPLOAD_AUTHORIZATION',
  candidate: {directory: manifest.directory, branch, commit, parent: manifest.parent, tree,
    files: files.size, inheritedTrackedBlobs: manifest.inheritedTrackedBlobs, manifest: evidence(manifestPath), changes},
  android: {versionCode: 147, apk: signed.apk, sourceControlsBound: Object.keys(meta.sourceControls).length,
    onlySourceToBuildOverride: 'app.json: android.versionCode=147; existing build environment remains recorded in build-01.json'},
  configurationBoundary: {planAndAdminSnapshotInheritedFrom: old.candidate.commit, copiedFromCurrentWorkspace: false,
    currentCompletionReceiptIncludedInCandidate: false, newSourceBindingReceiptIncludedInCandidate: false,
    note: 'The unchanged candidate PLAN/admin snapshot is historical preparation state, not the later local status or a new hosted admin update.'},
  privacyDelta: {filesReviewed: deltas.length, patternFindings: {appConfig: [], noticePayload: ['personal-account-address-review']},
    disposition: 'Eight occurrences in byte-preserved upstream copyright text, none outside document texts. Preserve author attribution, not KurdLove login-account configuration.',
    authorNotices, limitation: 'Bounded literal disposition, not general secret-free or license clearance; no upload performed.'},
  preservation: {originalGitStateUnchanged: true, frozenCandidateUnchanged: true, existingSanitizedEvidenceReusedUnchanged: true},
  verification: {exactTwoFileTreeDelta: true, allOtherTrackedBlobsAndModesInherited: true, cleanCommittedTree: true,
    noRemoteConfigured: true, nativeSourceControlsBound: true, priorNoticeChecksReused: 12, appTestsRepeated: 0},
  transferBoundary: {newExactCommitUploadApproved: false, priorAuthorizationSilentlyTransferred: false,
    destinationIfLaterApproved: 'Private lallod/rork-2026, staging-c04-20261117 only; not main, PR or local-c04-*',
    missing: 'Confirm exact new candidate and unchanged private transfer scope, plus a verified free CI basis; existing two-attempt cost-access stop remains.'},
  actions: {originalWorkspaceGitWrites: false, productCodeChanged: false, dependencyInstall: false, appBuild: false,
    appStart: false, mobileInstall: false, cloudRequest: false, privateKeyRead: false, push: false, ciStart: false,
    email: false, purchase: false, productionChange: false, publication: false, newUserJourneysAccepted: []},
  references: [oldPrefix + 'reviewed-candidate-completion.json', old.candidate.manifest,
    path.join(__dirname, 'candidate.json'), path.join(__dirname, 'signed-artifact-check.json'),
    path.join(__dirname, 'completion.json'), oldPrefix + 'distribution-notice-local-check.json', __filename].map(evidence)};
fs.writeFileSync(path.join(__dirname, 'source-candidate.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, commit, parent: manifest.parent, files: files.size,
  changes: changes.map(item => item.file), androidSourcesBound: result.android.sourceControlsBound,
  originalAndFrozenCandidatesPreserved: true, push: false, ci: false}));
