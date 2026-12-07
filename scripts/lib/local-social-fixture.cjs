const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const root = path.resolve(__dirname, '../..');

function loadLocalSocial(name, storage, protection = draftEncryptionFixture(storage, 'web'), overrides = {}) {
  const imports = {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/onboarding/draftEncryption': protection.reload(),
    '@/lib/dev/localQaArtifacts': loadSource('rork-2026-main/expo/lib/dev/localQaArtifacts.ts'),
    '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
    ...overrides,
  };
  const helper = 'rork-2026-main/expo/lib/social/localSocialStorage.ts';
  if (fs.existsSync(path.join(root, helper))) imports['./localSocialStorage'] = loadSource(helper, { imports });
  return loadSource(`rork-2026-main/expo/lib/social/${name}.ts`, { imports });
}

module.exports = { loadLocalSocial };
