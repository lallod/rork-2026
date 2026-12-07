const { loadSource } = require('./isolated-source-test.cjs');
const { loadChatDraft } = require('./draft-encryption-fixture.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
function localSendFixture(memory = new Map()) {
  const state = { hook: null, writes: 0 };
  const storage = {
    getItem: async key => { await state.hook?.('read', key); return memory.get(key) ?? null; },
    setItem: async (key, value) => {
      await state.hook?.('write', key, value); memory.set(key, value); state.writes++;
      await state.hook?.('ack', key, value);
    },
    removeItem: async key => memory.delete(key),
    getAllKeys: async () => [...memory.keys()],
  };
  const threads = loadSource(root + 'localThreads.ts', { imports: {
    '@/lib/messages/localMessageStorage': require('./local-message-storage-fixture.cjs').messageStorageFixture(storage),
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
  } });
  const api = loadSource(root + 'localSendAttempts.ts', { imports: {
    '@/lib/messages/localMessageStorage': require('./local-message-storage-fixture.cjs').messageStorageFixture(storage),
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/messages/localThreads': threads,
    '@/lib/messages/chatDraftProject': require('./chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
  } });
  const drafts = loadChatDraft({ imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/lib/messages/chatDraftProject': require('./chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
  } });
  return { memory, state, api, threads, drafts, attempts: api.createLocalSendAttempts() };
}
module.exports = { localSendFixture };
