'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = file => ({file: path.relative(root, path.resolve(root, file)).replaceAll('\\', '/'), sha256: sha(read(file))});
const bindingFile = 'docs/verification/c04-native-final-reconciliation-2026-11-18/source-candidate.json';
const binding = json(bindingFile);
const candidate = binding.candidate.commit;
const payloadFile = path.join(binding.candidate.directory, 'rork-2026-main/expo/assets/legal/third_party_notices.json');
const payload = json(payloadFile);
assert.equal(payload.components.length, 404); assert.equal(payload.documents.length, 129);
assert.equal(sha(read(payloadFile)), binding.candidate.changes[0].sha256);
const android = json(path.join(__dirname, 'android/artifact-check.json'));
const signed = json(path.join(__dirname, 'android/signed-artifact-check.json'));
const signing = json(path.join(__dirname, 'android/signing.json'));
const androidSource = json(path.join(__dirname, 'android/candidate.json'));
const web = json(path.join(__dirname, 'web/completion.json'));
const webManifest = json(path.join(__dirname, 'web/artifact-manifest.json'));
assert.equal(androidSource.sourceCandidate, candidate);
assert.equal(web.candidate, candidate); assert.equal(webManifest.candidate, candidate);
assert.equal(android.result, 'PASS_NOTICE_IN_UNSIGNED_APK');
assert.equal(signed.result, 'PASS_NOTICE_IN_SIGNED_APK');
assert.equal(web.result, 'LOCAL_CURRENT_CANDIDATE_WEB_EXPORT_AND_PACKAGE_PASS');
assert.equal(android.notice.sha256, sha(read(payloadFile)));
assert.equal(signed.notice.sha256, sha(read(payloadFile)));
assert.equal(web.noticeSha256, sha(read(payloadFile)));
assert.equal(sha(read(signing.apk)), signing.sha256);
assert(signing.privateFileRemoved && signing.permissionsUnchanged && signing.backupGuardsPreserved);
const helper = path.join(root, 'docs/verification/c04-web-build-2026-11-18/check-references.cjs');
let code = read(helper).toString('utf8');
const marker = "const root = path.resolve(__dirname, '../../..');";
assert(code.includes(marker));
code = code.replace(marker, 'const root = ' + JSON.stringify(root) + ';').replaceAll('__dirname', JSON.stringify(path.join(__dirname, 'web')));
const loaded = new Module(helper, module); loaded.filename = helper; loaded.paths = Module._nodeModulePaths(path.dirname(helper));
loaded._compile(code, helper);
const references = json(path.join(__dirname, 'web/references.json'));
assert.equal(references.candidate, candidate);
const manifest = json(binding.candidate.manifest.file);
assert.equal(sha(read(binding.candidate.manifest.file)), binding.candidate.manifest.sha256);
for (const item of manifest.files) assert.equal(sha(read(path.join(binding.candidate.directory, item.file))), item.sha256, item.file);
const priorApk = json('docs/verification/c04-notices147-2026-11-18/signing.json');
assert.equal(sha(read(priorApk.apk)), priorApk.sha256);
const priorWeb = json('docs/verification/c04-web-build-2026-11-18/artifact-manifest.json');
for (const item of priorWeb.packagedFiles) assert.equal(sha(read(path.join(priorWeb.packaged, item.file))), item.sha256, item.file);
const result = {
  format: 'kurdlove.c04-consolidated-notice-package.v1', taskIds: ['B06', 'C04'], at: new Date().toISOString(),
  result: 'LOCAL_ANDROID_AND_WEB_CONSOLIDATED_NOTICE_PACKAGE_PASS', candidate,
  productDelta: ['rork-2026-main/expo/assets/legal/third_party_notices.json'],
  notices: {components: payload.components.length, documents: payload.documents.length, bytes: read(payloadFile).length, sha256: sha(read(payloadFile))},
  android: {versionCode: signing.versionCode, apk: evidence(signing.apk), certificateSha256: signing.certificateSha256,
    architectures: signing.architectures, controlledSources: android.controlledSources, boundAppSources: android.matchedSourceFiles,
    nativeLibraries: android.nativeChecks.length, applicationAndDependencyModuleSourcesUnchanged: android.applicationAndDependencyModuleSourcesUnchanged,
    reusedNativeAlignmentChecks: android.reusedNativeAlignmentChecks, newNativeAlignmentChecks: android.newNativeAlignmentChecks,
    existingIdentityPreserved: true, signedPayloadMatchesUnsigned: true, sixteenKbZipAlignment: signing.sixteenKbZipAlignment,
    permissionsUnchanged: true, backupGuardsPreserved: true, privateSigningMaterialRemoved: true},
  web: {package: webManifest.packaged, exportedFiles: web.exportedFiles, packagedFiles: web.packagedFiles,
    stagingEnvironmentInBundle: true, sourceMapsPackaged: false, uniqueLocalAssetsReferenced: references.uniqueLocalAssetsReferenced},
  preservation: {frozenSourceFiles: manifest.files.length, oldAndroid147Unchanged: true, oldWebPackageUnchanged: true},
  reusedAcceptance: ['Prior Android147 and web functional/module-source evidence', 'Eight consolidated notice-data checks; no repeat of source collection or app flows'],
  limits: ['Local packaging proof only, not hosted routing, live member flows, fresh mobile acceptance, independent clean-room build reproduction or full rights clearance.',
    'Private CI/free-cost basis and exact-SHA submission authorization remain open.', 'iOS artifact and physical acceptance are not replaced by Android/web checks.'],
  actions: {appRuntimeChanges: false, dependencyInstall: false, appUserJourneysRepeated: 0, newUserJourneysApproved: [],
    mobileInstall: false, providerMutation: false, push: false, ci: false, email: false, purchase: false, production: false, publication: false},
  references: [bindingFile, payloadFile, path.join(__dirname, 'android.cjs'), path.join(__dirname, 'web.cjs'), __filename,
    'android/candidate.json', 'android/build-01.json', 'android/artifact-check.json', 'android/signing.json', 'android/signed-artifact-check.json',
    'web/completion.json', 'web/artifact-manifest.json', 'web/references.json'].map(file => evidence(/^(?:android|web)\//.test(file) ? path.join(__dirname, file) : file)),
};
fs.writeFileSync(path.join(__dirname, 'completion.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, candidate, androidVersion: signing.versionCode, notices: result.notices, webFiles: web.packagedFiles, newUserJourneysApproved: []}));
