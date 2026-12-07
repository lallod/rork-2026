'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { safePath, contentFindings } = require('../c04-candidate146-github-2026-11-17/review-submission-inputs.cjs');
const root = path.resolve(__dirname, '../../..');
const read = (file) => fs.readFileSync(path.resolve(root, file));
const json = (file) => JSON.parse(read(file).toString().replace(/^\uFEFF/, ''));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const rel = (file) => path.relative(root, path.resolve(root, file)).replaceAll('\\', '/');
const evidence = (file) => ({ file: rel(file), sha256: hash(read(file)) });
const parentFile = 'docs/verification/c04-web-notices-2026-11-18/source-candidate.json';
const parent = json(parentFile), delivered = json(path.join(__dirname, 'completion.json'));
const delta = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const original = path.resolve(root, parent.candidate.directory);
const targetRoot = path.join(root, 'tmp/c04-native-notices-source-20261118');
const target = path.join(targetRoot, 'source');
const branch = 'local-c04-native-notices-20261118';
const output = path.join(__dirname, 'source-candidate.json');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:GIT_|GITHUB_|GH_|SENTRY_|EXPO_|SUPABASE_)/i.test(key)));
Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'KurdLove Local Candidate', GIT_AUTHOR_EMAIL: 'candidate@local.invalid',
  GIT_COMMITTER_NAME: 'KurdLove Local Candidate', GIT_COMMITTER_EMAIL: 'candidate@local.invalid' });
function git(cwd, args, input) {
  return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=NUL', '-c', 'commit.gpgsign=false', ...args],
    { cwd, env, input, windowsHide: true, encoding: input ? undefined : 'utf8', maxBuffer: 16e6, timeout: 120000 });
}
const gitText = (cwd, args, input) => git(cwd, args, input).toString('utf8').trim();
const rootState = () => ({ head: gitText(root, ['rev-parse', 'HEAD']), index: hash(read('.git/index')), refs: hash(Buffer.from(git(root, ['show-ref']))) });
const parentState = () => ({ commit: gitText(original, ['rev-parse', 'HEAD']), tree: gitText(original, ['rev-parse', 'HEAD^{tree}']), status: gitText(original, ['status', '--porcelain']), manifest: hash(read(parent.candidate.manifest.file)) });
function entries(cwd, tree) {
  return git(cwd, ['ls-tree', '-rz', '--full-tree', tree]).split('\0').filter(Boolean).map((line) => {
    const match = /^(\d+) blob ([a-f0-9]+)\t(.+)$/.exec(line);
    assert.ok(match && ['100644', '100755'].includes(match[1]), 'Regular tracked blobs only');
    return { mode: match[1], oid: match[2], file: safePath(match[3]) };
  });
}
assert.ok(!fs.existsSync(targetRoot) && !fs.existsSync(output), 'Preserve existing candidates and evidence');
assert.equal(parent.candidate.commit, '8cf7e6ece363b97a7e207c7980c89b1877bc4240');
assert.equal(delivered.artifact.file, delta);
assert.equal(hash(read(delta)), delivered.artifact.sha256);
assert.equal(delivered.summary.deltaTestsPassed, 8);
assert.equal(delivered.summary.unmappedNativeLibraries, 0);
for (const row of delivered.evidence) assert.equal(hash(read(row.file)), row.sha256);
const beforePayload = json(path.join(original, delta)), afterPayload = json(delta);
const priorPrivacyFile = 'docs/verification/c04-notices147-2026-11-18/source-candidate.json';
const priorPrivacy = json(priorPrivacyFile).privacyDelta;
assert.deepEqual(contentFindings(read(delta).toString('utf8'), delta), ['personal-account-address-review']);
const email = /\b[A-Z0-9._%+-]+@(?:gmail|outlook|hotmail|icloud|yahoo)\.[A-Z]{2,}\b/ig;
const inheritedAuthors = [];
for (const document of afterPayload.documents) {
  const matches = document.text.match(email) || [];
  if (!matches.length) continue;
  assert.deepEqual(document, beforePayload.documents.find((d) => d.id === document.id), 'Only unchanged reviewed author text');
  const prior = priorPrivacy.authorNotices.find((p) => p.documentSha256 === document.id);
  assert.ok(prior); assert.equal(matches.length, prior.occurrences);
  inheritedAuthors.push({ documentSha256: document.id, occurrences: matches.length });
}
assert.equal(inheritedAuthors.length, priorPrivacy.authorNotices.length);
assert.equal(inheritedAuthors.reduce((n, r) => n + r.occurrences, 0), 8);
const withoutTexts = { ...afterPayload, documents: afterPayload.documents.map(({ text, ...rest }) => rest) };
assert.equal(JSON.stringify(withoutTexts).match(email), null, 'No account address outside preserved license text');
assert.equal(beforePayload.components.length, 403); assert.equal(beforePayload.documents.length, 75);
assert.equal(afterPayload.components.length, 404); assert.equal(afterPayload.documents.length, 129);
for (const d of beforePayload.documents) assert.deepEqual(afterPayload.documents.find((n) => n.id === d.id), d);
for (const c of beforePayload.components) {
  const current = afterPayload.components.find((n) => n.name === c.name && n.ecosystem === c.ecosystem && n.version === c.version);
  assert.ok(current);
  const { notices: beforeNotices, ...beforeMeta } = c, { notices: afterNotices, ...afterMeta } = current;
  assert.deepEqual(afterMeta, beforeMeta); assert.ok(beforeNotices.every((id) => afterNotices.includes(id)));
}
const beforeRoot = rootState(), beforeParent = parentState();
assert.deepEqual(beforeParent, { commit: parent.candidate.commit, tree: parent.candidate.tree, status: '', manifest: parent.candidate.manifest.sha256 });
const manifest = json(parent.candidate.manifest.file), baseTree = entries(original, parent.candidate.commit);
assert.equal(baseTree.length, 3164); assert.equal(manifest.files.length, 3164);
const byPath = new Map(baseTree.map((item) => [item.file, item]));
const history = gitText(original, ['rev-list', 'HEAD']).split('\n');
fs.mkdirSync(target, { recursive: true });
gitText(target, ['init', '--template=', '--initial-branch=' + branch]);
gitText(target, ['-c', 'protocol.file.allow=always', 'fetch', '--no-tags', '--depth=' + history.length, original, parent.candidate.commit]);
assert.equal(gitText(target, ['rev-parse', 'FETCH_HEAD']), parent.candidate.commit);
gitText(target, ['read-tree', parent.candidate.commit]);
const files = [];
for (const item of manifest.files) {
  const file = safePath(item.file), source = path.join(original, file), destination = path.join(target, file);
  assert.equal(fs.realpathSync(source), source, 'No linked delivery inputs');
  const bytes = read(source); assert.equal(hash(bytes), item.sha256, file);
  const treeItem = byPath.get(file); assert.ok(treeItem);
  fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, bytes, { flag: 'wx' });
  files.push({ file, bytes: bytes.length, sha256: item.sha256, mode: treeItem.mode, oid: treeItem.oid });
}
const changed = files.find((item) => item.file === delta), deltaBytes = read(delta), beforeSha256 = changed.sha256;
fs.writeFileSync(path.join(target, delta), deltaBytes);
changed.oid = gitText(target, ['hash-object', '-w', '--stdin'], deltaBytes);
changed.sha256 = hash(deltaBytes); changed.bytes = deltaBytes.length;
gitText(target, ['update-index', '--cacheinfo', `${changed.mode},${changed.oid},${delta}`]);
const tree = gitText(target, ['write-tree']);
assert.equal(gitText(target, ['diff-tree', '--no-commit-id', '--name-status', '-r', parent.candidate.commit, tree]), 'M\t' + delta);
const actual = entries(target, tree); assert.equal(actual.length, files.length);
const expected = new Map(files.map((item) => [item.file, item]));
for (const item of actual) {
  assert.equal(item.oid, expected.get(item.file).oid); assert.equal(item.mode, expected.get(item.file).mode);
  assert.equal(hash(read(path.join(target, item.file))), expected.get(item.file).sha256);
}
const commit = gitText(target, ['commit-tree', tree, '-p', parent.candidate.commit, '-m', 'C04: consolidate reviewed Android third-party attribution data']);
gitText(target, ['update-ref', 'refs/heads/' + branch, commit]);
assert.equal(gitText(target, ['status', '--porcelain']), ''); assert.equal(gitText(target, ['remote']), '');
assert.deepEqual(gitText(target, ['rev-list', 'HEAD']).split('\n'), [commit, ...history]);
gitText(target, ['fsck', '--no-reflogs', '--connectivity-only']);
assert.deepEqual(rootState(), beforeRoot); assert.deepEqual(parentState(), beforeParent);
const manifestPath = path.join(targetRoot, 'manifest.json');
const changes = [{ file: delta, change: 'M', beforeSha256, sha256: changed.sha256, bytes: changed.bytes }];
const nextManifest = { format: 'kurdlove.c04-notice-source-manifest.v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(), directory: rel(target), branch, commit, parent: parent.candidate.commit, tree, files, changes, inheritedTrackedBlobs: 3163, independentGitMetadata: true, oldUnreviewedLocalHistoryIncluded: false };
fs.writeFileSync(manifestPath, JSON.stringify(nextManifest, null, 2) + '\n', { flag: 'wx' });
const result = {
  format: 'kurdlove.c04-final-notice-source-binding.v1', taskIds: ['B06', 'C04'], recordedAt: nextManifest.recordedAt,
  result: 'LOCAL_SINGLE_NOTICE_FILE_DELTA_BOUND_NOT_BUILD_OR_RELEASE_ACCEPTANCE',
  candidate: { directory: rel(target), branch, commit, parent: parent.candidate.commit, tree, files: files.length, inheritedTrackedBlobs: 3163, changes, manifest: evidence(manifestPath) },
  noticeData: { before: { components: 403, documents: 75 }, after: { components: 404, documents: 129 }, originalDocumentsPreserved: true, existingComponentMetadataPreserved: true, addedComponent: 'Already shipped Android NDK libc++ runtime, not a new dependency' },
  verification: { exactOneFileDelta: true, otherBlobsAndModesInherited: true, cleanCommittedTree: true, noRemote: true, gitConnectivityPass: true, noNewPrivacyFindings: true, sourceDataTestsReused: 8, appTestsRepeated: 0 },
  privacyDelta: { patternFindings: ['personal-account-address-review'], disposition: 'Reuse the eight byte-identical public author copyright occurrences already dispositioned in the Android147 source binding. No new account addresses and none outside license text.', priorEvidence: evidence(priorPrivacyFile), inheritedAuthors, generalSecretFreeClaim: false },
  preservation: { originalGitStateUnchanged: true, parentCandidateUnchanged: true, parentManifestUnchanged: true, previousArtifactsNotModified: true },
  artifactBoundary: { previousAndroid147StillContains75Documents: true, previousWebStillContains75Documents: true, newNoticeDataPackagedYet: false, runtimeSourceUnchanged: true, requiredNext: 'One bounded build/package confirmation of the new notice bytes; reuse unchanged functional acceptance, do not present old artifacts as this candidate.' },
  configurationBoundary: { planAndAdminSnapshotInherited: true, newVerificationSourcesIncluded: false, note: 'Historical prepared PLAN/admin bytes are preserved. This local candidate does not include the current workspace status or review evidence.' },
  transferBoundary: { newExactCommitUploadApproved: false, priorExactShaApprovalTransferred: false, costBasisStillUnverified: true, destinationIfLaterApproved: 'Private lallod/rork-2026, staging-c04-20261117 only; not main, PR or local-c04-*' },
  remaining: ['Package the consolidated notice data once and bind artifact hashes to this local candidate.', 'Existing license/rights, actual free CI basis and exact submission authorization.', 'Required hosted/native/iOS acceptance already listed in PLAN.md.'],
  actions: { originalWorkspaceGitWrites: false, appRuntimeChange: false, dependencyInstall: false, appBuild: false, appStart: false, mobileInstall: false, providerAccess: false, credentialsRead: false, networkFetch: false, localGitObjectFetchOnly: true, push: false, ci: false, purchase: false, email: false, production: false, publication: false, newUserJourneysApproved: [] },
  references: [parentFile, parent.candidate.manifest.file, priorPrivacyFile, path.join(__dirname, 'completion.json'), __filename].map(evidence),
};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ result: result.result, commit, parent: parent.candidate.commit, files: files.length, changedFiles: [delta], inherited: 3163, push: false }));
