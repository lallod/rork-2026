const path = require('node:path');
const assert = require('node:assert/strict');
const s = require('./b01-profile-sign144-20261112.cjs');
async function finish() {
  const before = s.read('before');
  assert(s.read('fixture-restored').passed);
  const failure = s.read('failure-visual'), recovery = s.read('recovery-visual');
  assert(failure.errorVisible && failure.retryVisible && failure.noSpinner && failure.noProfileForm);
  assert(recovery.editorVisible && recovery.originalNeutralPhotoVisible && recovery.photoCount === 1);
  for (const review of [failure, recovery]) assert.equal(s.q.t.base.h.hash(path.join(s.out, review.image)), review.imageSha256);
  assert(s.read('retry-action').explicitNativeRetry && s.read('retry-action').attempts === 1);
  const after = await s.controls();
  for (const key of ['first', 'second', 'settings', 'database', 'sessions', 'sources', 'scopeLock', 'profile', 'media']) assert.deepEqual(after[key], before[key], key);
  for (const key of ['airplane', 'wifi', 'mobileData']) assert.equal(after.network[key], before.network[key], key);
  s.save('postflight', { at: new Date().toISOString(), ...after, originalNeutralReferencesAndProfileRestored: true });
  s.save('completion', { at: new Date().toISOString(), taskId: 'B01', relatedTaskIds: ['A03', 'A04'], package: 1,
    status: 'PASS_NATIVE_PROFILE_SIGNING_FAILURE_RECOVERY', accepted: true, androidBuild: 144,
    closesOnly: 'Existing neutral private profile photo references temporarily point to an absent storage object. Native editor shows its error and Retry, not a permanent spinner. Original references restored automatically; one native Retry renders the original photo and editor without a new sign-in or data change.',
    fixedProductFiles: ['rork-2026-main/expo/app/edit-profile.tsx'], localTests: 85, typecheck: true, focusedLint: true,
    sourceControls: 517, tableControls: after.database.tables.length,
    evidence: ['before.json', 'fixture-applied.json', 'failure-fixture-readback.json', '01-missing-object-load.png', 'failure-visual.json', 'fixture-restored.json', 'retry-action.json', '03-recovered-photo.png', 'recovery-visual.json', 'postflight.json'],
    reproduction: '../b01-profile-sign143-2026-11-12/original-build-finding.json',
    localFix: '../b01-profile-sign143-2026-11-12/local-fix.json',
    build: '../b01-profile-error144-2026-11-12/signing.json',
    limitations: ['Controlled absent-object reference failure only; not every signer/network failure or token expiry.', 'Not account switching, all private cache/revocation/deletion lifetimes, export acceptance, iOS or physical-device acceptance.', 'Exact HTTP status was not collected; native UI, controlled references and authoritative restoration are the causal evidence.'],
    boundaries: { schemaChanged: false, flagsChanged: false, securityChanged: false, storageObjectsChanged: false, appDataCleared: false,
      newLogin: false, adminChanged: false, secondEmulatorUsed: false, productionChanged: false, emailSent: false, purchase: false, published: false,
      fullPackage1Accepted: false, package2Started: false } });
  console.log('PASS_NATIVE_PROFILE_SIGNING_FAILURE_RECOVERY');
}
finish().catch(e => { console.error(e.message); process.exitCode = 1; });
