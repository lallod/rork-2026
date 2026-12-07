'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(path.resolve(root, file));
const references = new Map();
function document(file, expectedHash) {
  const bytes = read(file), hash = sha(bytes);
  if (expectedHash) assert.equal(hash, expectedHash, file);
  references.set(file, {file, sha256: hash});
  return JSON.parse(bytes);
}
const previous = 'docs/verification/c04-candidate146-github-2026-11-17/';
const packageDir = 'docs/verification/c04-consolidated-package-2026-11-18/';
const output = path.join(__dirname, 'completion.json');
assert(!fs.existsSync(output), 'Preserve the first result; no automatic rerun');
const packaged = document(packageDir + 'completion.json');
assert.equal(packaged.result, 'LOCAL_ANDROID_AND_WEB_CONSOLIDATED_NOTICE_PACKAGE_PASS');
const packageRefs = new Map(packaged.references.map(item => [item.file, item.sha256]));
const sourceFile = 'docs/verification/c04-native-final-reconciliation-2026-11-18/source-candidate.json';
const source = document(sourceFile, packageRefs.get(sourceFile));
const manifest = document(source.candidate.manifest.file, source.candidate.manifest.sha256);
assert.equal(manifest.commit, packaged.candidate);
assert.equal(manifest.commit, source.candidate.commit);
const candidateFiles = new Map(manifest.files.map(item => [item.file, item]));
assert.equal(candidateFiles.size, manifest.files.length);
const delivery = document(previous + 'delivery-binding.json');
const historicalRefs = new Map(delivery.evidenceFiles.map(item => [item.file, item.sha256]));

function bind(file, expectedHash, role) {
  const entry = candidateFiles.get(file);
  assert(entry, 'Named source absent from candidate: ' + file);
  assert.equal(entry.sha256, expectedHash, 'Changed named source: ' + file);
  return {file, sha256: entry.sha256, role, result: 'MATCHED_FROZEN_MANIFEST',
    basis: 'Existing package/source-manifest bytes, not a repeated live or app test'};
}
const migrations = delivery.migrations.bindings.map(item => bind(item.file, item.currentSha256, 'historically-reconciled-migration'));
const backend = delivery.backendSources.bindings.map(item => bind(item.file, item.currentSha256, 'historically-reconciled-backend-source'));
assert.equal(migrations.length, 43); assert.equal(backend.length, 17);
const c03 = delivery.c03Backend.functions.map(fn => ({slug: fn.slug, observedOn: delivery.c03Backend.recordedAt,
  recordedVersion: fn.recordedVersion, recordedStatus: fn.recordedStatus,
  files: fn.files.map(item => bind(item.file, item.expected, 'C03-historical-installed-source'))}));
const transactions = delivery.c03Backend.transactionSql.map(item => bind(item.file, item.sha256, 'C03-historical-transaction-source'));
document(delivery.c03Backend.evidence, historicalRefs.get(delivery.c03Backend.evidence));
document(delivery.c03Backend.sqlActivationEvidence, historicalRefs.get(delivery.c03Backend.sqlActivationEvidence));
const city = bind('services/city-lookup/worker.mjs', delivery.city.recordedSha256, 'historical-city-worker');
document(delivery.city.evidence, historicalRefs.get(delivery.city.evidence));

const languageRefresh = document(previous + 'snapshot-refresh/completion.json');
const languageOutputs = languageRefresh.outputs.map(item => ({...bind(item.file, item.sha256, 'tested-generated-language-snapshot'),
  recordedSourceHash: item.sourceHash}));
const android = document(packageDir + 'android/candidate.json', packageRefs.get(packageDir + 'android/candidate.json'));
const languageRuntime = Object.entries(android.sourceControls).filter(([file]) => file.startsWith('lib/i18n/'))
  .map(([file, hash]) => bind('rork-2026-main/expo/' + file, hash, 'Android148-language-runtime-input'));
const hostGuard = bind(delivery.languageRuntime.adminConfigurationSource,
  delivery.languageRuntime.adminConfigurationSourceSha256, 'language-host-remains-unapproved');
const admin = document('docs/verification/c01-account-register-2026-11-17/hosted-candidate.json');
const adminInputs = Object.entries(admin.reusedSourceHashes).map(([file, hash]) => bind(file, hash, 'C01-tested-hosted-register-input'));

const signing = document(packageDir + 'android/signing.json', packageRefs.get(packageDir + 'android/signing.json'));
const artifact = document(packageDir + 'android/artifact-check.json', packageRefs.get(packageDir + 'android/artifact-check.json'));
const expo = document(previous + 'environment-expo-identity.json');
const googleFile = 'docs/verification/c01-google-enabled-app-2026-10-12/completion.json';
const google = document(googleFile, expo.references.find(item => item.path === googleFile).sha256);
const web = document(packageDir + 'web/preflight.json');
const defaultSigner = expo.signers.filter(item => item.isDefault && !item.credentialLegacy && !item.buildCredentialLegacy);
assert.equal(defaultSigner.length, 1);
assert.equal(signing.certificateSha256, defaultSigner[0].sha256);
assert.equal(defaultSigner[0].sha1, google.androidGoogleCertificateSha1);
assert.equal(signing.package, defaultSigner[0].applicationIdentifier);
const bundleFile = 'tmp/c04-notices148/android/app/build/generated/assets/react/release/index.android.bundle';
const bundle = read(bundleFile);
const bundleHash = artifact.archiveEntries.find(item => item.entry === 'assets/index.android.bundle').sha256;
assert.equal(sha(bundle), bundleHash);
const googleClients = Object.entries(google.actualAndroidBytecodePublicClients).map(([platform, id]) => {
  assert.equal(web.previewEnvironment[`EXPO_PUBLIC_GOOGLE_${platform.toUpperCase()}_CLIENT_ID`], id);
  assert(bundle.includes(Buffer.from(id)), 'Public Google client ID missing from APK-bound bundle: ' + platform);
  return {platform, id, presentInApkBoundHermesBundle: true, matchesCurrentWebBuildEnvironment: true,
    matchesHistoricalRegisteredClientEvidence: true};
});
const auth = document(previous + 'environment-auth-binding.json');
const keyStatus = document('docs/verification/c04-staging-key-proof-2026-11-18/completion.json');
assert.equal(keyStatus.candidate, packaged.candidate);
assert.equal(keyStatus.result, 'BLOCKED_CURRENT_CANDIDATE_PUBLIC_KEY_SERVER_ACCEPTANCE');
const result = {format: 'kurdlove.c04-candidate-evidence-bridge.v1', taskIds: ['C04'], at: new Date().toISOString(),
  result: 'PASS_NAMED_CANDIDATE_BINDINGS_NOT_LIVE_ACCEPTANCE', candidate: packaged.candidate,
  method: 'Finite comparison of named prior receipts against the already verified frozen manifest and APK-bound bundle. No directory discovery, new general scan or repeated user test.',
  migrations, backend, c03, transactions, city: {...city, recordedVersion: delivery.city.recordedVersion},
  language: {outputs: languageOutputs, runtimeInputs: languageRuntime, hostGuard,
    generatedMetadataAcceptanceReused: true, humanLanguageAcceptance: false, approvedHostedRuntime: false,
    note: 'Stored snapshots and compiled language inputs are bound; this does not revalidate every current generator input or approve a hosted language release.'},
  admin: {namedTestedInputs: adminInputs, hostedRegisterTestsReused: true,
    fullCurrentHostedArtifactEqualityClaimed: false, note: 'Only the nine named inputs are bridged; PLAN/admin status bytes are deliberately historical in the frozen candidate.'},
  google: {applicationIdentifier: signing.package, certificateSha256: signing.certificateSha256,
    matchesRecordedExpoDefaultSigner: true, matchesHistoricalGoogleCertificateSha1: true,
    clients: googleClients, apkBoundBundle: {file: bundleFile, sha256: bundleHash},
    providerObservationDate: expo.recordedAt, historicalGoogleEvidenceDate: google.at,
    newOAuthSignIn: false, currentProviderStateRechecked: false},
  auth: {priorProjectAndFlagComparisonsReused: auth.comparisons.length,
    publicKeyServerAcceptance: 'BLOCKED_BY_NEWER_401_EVIDENCE',
    staleDecodedClaimsNotPromotedToServerAcceptance: true},
  counts: {migrations: migrations.length, backend: backend.length, c03Endpoints: c03.length,
    c03TransactionFiles: transactions.length, cityWorkers: 1, generatedLanguageFiles: languageOutputs.length,
    androidLanguageInputs: languageRuntime.length, hostedAdminNamedInputs: adminInputs.length,
    googlePublicClients: googleClients.length, testsRepeated: 0, newUserJourneysApproved: 0},
  limits: ['Historical source equality is not fresh database/runtime parity or provider acceptance.',
    'Staging 401, exact submission/free CI, final runtime entrances, rights and iOS requirements remain open in PLAN.md.',
    'No functional or end-to-end test is replaced by this metadata/binary binding.'],
  boundaries: {networkRequests: 0, credentialsRead: 0, providerChanges: 0, productChanges: 0,
    buildOrInstall: false, gitWrites: false, email: false, purchase: false, publication: false,
    newUserJourneysApproved: [], wholeC04Accepted: false}, references: [...references.values()]};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, candidate: result.candidate, counts: result.counts,
  publicKeyAcceptance: result.auth.publicKeyServerAcceptance}));
