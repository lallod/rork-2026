const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const { projectFixture } = require('./chat-draft-project-fixture.cjs');

function loadSafetyStore(kind, storage, options = {}) {
  const protection = options.protection ?? draftEncryptionFixture(storage, 'web');
  const imports = {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/onboarding/draftEncryption': protection.reload(),
    '@/lib/messages/chatDraftProject': options.backend ?? projectFixture(),
    '@/lib/dev/localQaArtifacts': options.artifacts ?? loadSource('rork-2026-main/expo/lib/dev/localQaArtifacts.ts'),
    'react-native': { Platform: { OS: options.platform ?? 'ios' } },
    ...(options.coverStorage ? { '@/lib/events/localEventCoverStorage': options.coverStorage } : {}),
  };
  imports['@/lib/social/localSocialStorage'] = loadSource('rork-2026-main/expo/lib/social/localSocialStorage.ts', { imports });
  const file = kind === 'moderation' ? 'moderation/localModeration.ts' : 'notifications/localNotifications.ts';
  return loadSource(`rork-2026-main/expo/lib/${file}`, { imports, globals: options.globals });
}

module.exports = { loadSafetyStore };
