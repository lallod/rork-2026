const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');

function loadLocalPreferences(storage, protection = draftEncryptionFixture(storage, 'web')) {
  return loadSource('rork-2026-main/expo/lib/settings/localPreferences.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/onboarding/draftEncryption': protection.reload(),
    '@/lib/i18n': {
      getActiveLanguage: () => 'en',
      normalizeAppLanguage: value => ['en', 'ckb'].includes(value) ? value : 'en',
    },
  } });
}

module.exports = { loadLocalPreferences };
