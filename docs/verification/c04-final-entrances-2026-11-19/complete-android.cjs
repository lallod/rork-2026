'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = file => ({file: path.relative(root, path.resolve(root, file)).replaceAll('\\', '/'), sha256: sha(read(file))});
const dir = path.join(__dirname, 'android');
const source = json(path.join(dir, 'candidate.json'));
const build = json(path.join(dir, 'build-01.json'));
const unsigned = json(path.join(dir, 'artifact-check.json'));
const signed = json(path.join(dir, 'signed-artifact-check.json'));
const signing = json(path.join(dir, 'signing.json'));
const web = json(path.join(__dirname, 'completion.json'));
const ci = json('docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json');
const old = json('docs/verification/c04-consolidated-package-2026-11-18/completion.json');
assert.equal(source.sourceCandidate, ci.candidate);
assert.equal(web.candidate, ci.candidate);
assert.equal(ci.conclusion, 'success');
assert.equal(build.exitCode, 0);
assert.equal(build.offlineGradle, true);
assert.equal(unsigned.result, 'PASS_NOTICE_IN_UNSIGNED_APK');
assert.equal(signed.result, 'PASS_NOTICE_IN_SIGNED_APK');
assert.equal(source.versionCode, 149);
assert.equal(signing.versionCode, 149);
assert.equal(unsigned.versionCode, 149);
assert.equal(signed.versionCode, 149);
assert.equal(sha(read(signing.apk)), signing.sha256);
assert.equal(signing.certificateSha256, old.android.certificateSha256);
for (const key of ['privateFileAclVerified', 'privateFileRemoved', 'permissionsUnchanged', 'backupGuardsPreserved', 'sixteenKbZipAlignment']) assert.equal(signing[key], true, key);
assert.equal(signing.permissionCount, 38);
assert.equal(signing.installed, false);
assert.deepEqual(signing.architectures, ['x86_64', 'arm64-v8a']);
assert.equal(signed.signedPayloadMatchesUnsigned, true);
assert.equal(unsigned.onlyDeclaredSoraniModuleChanged, true);
assert.equal(unsigned.otherApplicationAndDependencyModuleSourcesUnchanged, true);
assert.equal(unsigned.generatedDifferences.filter(item => item.source === '/lib/i18n/soraniManual.ts').length, 1);
assert.equal(unsigned.notice.sha256, web.notices.sha256);
assert.equal(unsigned.notice.sha256, old.notices.sha256);
assert.equal(unsigned.nativeChecks.length, 58);
assert.equal(sha(read(old.android.apk.file)), old.android.apk.sha256);
const result = {
  format: 'kurdlove.c04-ci-passed-android-package.v1', taskIds: ['C04'], at: new Date().toISOString(),
  result: 'LOCAL_SIGNED_ANDROID149_AND_WEB_BOUND_TO_PASSED_CI_CANDIDATE',
  candidate: ci.candidate, ciRun: ci.runId, versionCode: 149, apk: evidence(signing.apk),
  apkBytes: signing.bytes, architectures: signing.architectures, certificateSha256: signing.certificateSha256,
  sourceCount: source.sourceCount, compiledAppSources: unsigned.matchedSourceFiles,
  onlyProductDelta: 'The already CI-accepted Sorani translation for profile-photo retry under a different account.',
  soraniSourceVerifiedInCompiledMap: true, compiledPayloadVerifiedInSignedApk: true,
  otherApplicationAndDependencyModuleSourcesUnchanged: true,
  notices: {bytes: unsigned.notice.bytes, sha256: unsigned.notice.sha256},
  nativeLibraries: unsigned.nativeChecks.length,
  reusedNativeAlignmentChecks: unsigned.reusedNativeAlignmentChecks,
  newNativeAlignmentChecks: unsigned.newNativeAlignmentChecks,
  signaturePreserved: true, permissionsPreserved: true, permissionCount: signing.permissionCount,
  backupGuardsPreserved: true, temporaryPrivateSigningFileRemoved: true,
  oldAndroid148Preserved: true, webCandidateMatches: true,
  boundaries: {newProductCode: false, appUserJourneysRepeated: 0, newUserJourneysApproved: [],
    emulatorInteraction: false, installed: false, providerMutation: false, cloudBuild: false,
    privateExistingSigningKeyTemporarilyRead: true, ciStarted: false, push: false,
    email: false, purchase: false, publication: false},
  remaining: [
    'Normal native final entrance requires working authorized screen control; the prior stopped capture path was not retried.',
    'Hosted/signed-in acceptance requires an authorized candidate-bound test deployment and working browser control.',
    'Existing iOS/signing, rights, integration and physical-test requirements remain open.'
  ],
  references: ['candidate.json', 'build-01.json', 'artifact-check.json', 'signing.json', 'signed-artifact-check.json']
    .map(file => evidence(path.join(dir, file))).concat([
      evidence(path.join(__dirname, 'completion.json')),
      evidence(path.join(__dirname, 'source-candidate.json')),
      evidence('docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json'),
      evidence(path.join(__dirname, 'android-prepare01-failure.json')),
    ]),
};
fs.writeFileSync(path.join(__dirname, 'android-completion.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, candidate: result.candidate, versionCode: result.versionCode,
  appSources: result.compiledAppSources, nativeLibraries: result.nativeLibraries, signaturePreserved: true,
  installed: false, published: false}));
