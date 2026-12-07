const { loadSource } = require('./isolated-source-test.cjs');
const { projectFixture } = require('./chat-draft-project-fixture.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const project = 'https://fixture.invalid';
const threadKey = 'kurdlove:local-message-threads:v2:' + JSON.stringify([project]);
const requestKey = 'kurdlove:local-message-requests:v2:' + JSON.stringify([project]);
const attemptKey = (owner = 'owner', peer = 'peer') => 'kurdlove:local-send-attempts:v2:' + JSON.stringify([project, owner, peer]);

function messageStorageFixture(storage, backend = projectFixture(), options = {}) {
  return loadSource('rork-2026-main/expo/lib/messages/localMessageStorage.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    'react-native': { Platform: { OS: options.platform ?? 'ios' } },
    '@/lib/messages/chatDraftProject': backend,
    '@/lib/onboarding/draftEncryption': (options.protection ?? draftEncryptionFixture(storage, 'web')).api,
  }, globals: options.globals });
}
module.exports = { messageStorageFixture, project, threadKey, requestKey, attemptKey };
