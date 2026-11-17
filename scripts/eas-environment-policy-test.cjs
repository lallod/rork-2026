const assert = require('node:assert/strict');
const { evaluateEnvironmentPolicy, expectedEnvironmentRefs } = require('./lib/eas-environment-policy.cjs');

const fixtureConfig = { build: { production: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co' } }, preview: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://bbbbbbbbbbbbbbbbbbbb.supabase.co' } } } };
assert.deepEqual(expectedEnvironmentRefs(fixtureConfig, { SUPABASE_TARGET_PROJECT_REF: 'bbbbbbbbbbbbbbbbbbbb' }), { productionExpectedRef: 'aaaaaaaaaaaaaaaaaaaa', previewExpectedRef: 'bbbbbbbbbbbbbbbbbbbb' });
assert.equal(expectedEnvironmentRefs(fixtureConfig, { SUPABASE_PRODUCTION_PROJECT_REF: 'cccccccccccccccccccc' }).productionExpectedRef, 'cccccccccccccccccccc');
assert.throws(() => expectedEnvironmentRefs({}, { SUPABASE_TARGET_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa' }), /missing/);
assert.throws(() => expectedEnvironmentRefs(fixtureConfig, { SUPABASE_PREVIEW_PROJECT_REF: '' }), /invalid/);

function makeScan(environment, ref, overrides = {}) {
  return {
    environment,
    readable: true,
    profileRef: ref,
    remoteRef: ref,
    anonKeyProjectRef: ref,
    hasRemoteAnonKey: true,
    anonKeyMatchesLocal: environment === 'production',
    profilePublicSiteUrl: 'https://kurdlove.example',
    remotePublicSiteUrl: 'https://kurdlove.example',
    requiresBetaInvite: false,
    publicSignupApproved: true,
    ...overrides,
  };
}

const sharedProjectFailures = evaluateEnvironmentPolicy({
  scans: [makeScan('preview', 'aaaaaaaaaaaaaaaaaaaa'), makeScan('production', 'aaaaaaaaaaaaaaaaaaaa')],
  previewExpectedRef: 'aaaaaaaaaaaaaaaaaaaa',
  productionExpectedRef: 'aaaaaaaaaaaaaaaaaaaa',
  expectedPublicSiteUrl: 'https://kurdlove.example',
  localProductionAnonKeyAvailable: true,
  remoteAnonKeysMatch: true,
});
assert(sharedProjectFailures.some((failure) => failure.includes('build profiles must use different')));
assert(sharedProjectFailures.some((failure) => failure.includes('remote EAS environments must use different')));

const isolatedFailures = evaluateEnvironmentPolicy({
  scans: [makeScan('preview', 'bbbbbbbbbbbbbbbbbbbb'), makeScan('production', 'aaaaaaaaaaaaaaaaaaaa')],
  previewExpectedRef: 'bbbbbbbbbbbbbbbbbbbb',
  productionExpectedRef: 'aaaaaaaaaaaaaaaaaaaa',
  expectedPublicSiteUrl: 'https://kurdlove.example',
  localProductionAnonKeyAvailable: true,
  remoteAnonKeysMatch: false,
});
assert.deepEqual(isolatedFailures, []);

const hiddenRemoteDriftFailures = evaluateEnvironmentPolicy({
  scans: [
    makeScan('preview', 'bbbbbbbbbbbbbbbbbbbb', { remoteRef: 'cccccccccccccccccccc' }),
    makeScan('production', 'aaaaaaaaaaaaaaaaaaaa'),
  ],
  previewExpectedRef: 'bbbbbbbbbbbbbbbbbbbb',
  productionExpectedRef: 'aaaaaaaaaaaaaaaaaaaa',
  expectedPublicSiteUrl: 'https://kurdlove.example',
  localProductionAnonKeyAvailable: true,
  remoteAnonKeysMatch: false,
});
assert(hiddenRemoteDriftFailures.some((failure) => failure.includes('remote EAS environment points to')));

const wrongProductionKeyFailures = evaluateEnvironmentPolicy({
  scans: [
    makeScan('preview', 'bbbbbbbbbbbbbbbbbbbb'),
    makeScan('production', 'aaaaaaaaaaaaaaaaaaaa', { anonKeyMatchesLocal: false }),
  ],
  previewExpectedRef: 'bbbbbbbbbbbbbbbbbbbb',
  productionExpectedRef: 'aaaaaaaaaaaaaaaaaaaa',
  expectedPublicSiteUrl: 'https://kurdlove.example',
  localProductionAnonKeyAvailable: true,
  remoteAnonKeysMatch: false,
});
assert(wrongProductionKeyFailures.some((failure) => failure.includes('locally selected production project key')));

console.log('EAS environment policy test: PASS');
