const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');

function loadProfileStores(storage, protection = draftEncryptionFixture(storage, 'web'), options = {}) {
  const helper = loadSource('rork-2026-main/expo/lib/profiles/localProfileStorage.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/onboarding/draftEncryption': protection.reload(),
  } });
  const current = loadSource('rork-2026-main/expo/lib/profiles/localCurrentUser.ts', { imports: {
    './localProfileStorage': helper,
    '@/lib/dev/localQaArtifacts': options.qa ?? loadSource('rork-2026-main/expo/lib/dev/localQaArtifacts.ts', { globals: { __DEV__: true } }),
  } });
  const profiles = loadSource('rork-2026-main/expo/lib/profiles/localProfiles.ts', { imports: { './localProfileStorage': helper } });
  return { ...current, ...profiles, helper };
}
module.exports = { loadProfileStores };
