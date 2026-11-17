const { randomUUID } = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');
const { loadOutbox, loadChatDraft } = require('./draft-encryption-fixture.cjs');
const root = 'rork-2026-main/expo/lib/messages/';

function storyReplyFixture(memory = new Map()) {
  const state = { current: true, foreground: true, sends: [], step: null, storageHook: null };
  const storage = {
    getItem: async key => { await state.storageHook?.('read', key); return memory.get(key) ?? null; },
    setItem: async (key, raw) => { await state.storageHook?.('write', key, raw); memory.set(key, raw); await state.storageHook?.('ack', key, raw); },
    removeItem: async key => { await state.storageHook?.('remove', key); memory.delete(key); },
    getAllKeys: async () => [...memory.keys()],
  };
  const imports = {
    '@/lib/messages/localMessageStorage': require('./local-message-storage-fixture.cjs').messageStorageFixture(storage),
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { randomUUID },
    '@/lib/messages/chatDraftProject': require('./chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
    '@/lib/messages/chatComposerContext': loadSource(root + 'chatComposerContext.ts'),
    '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
    '@/lib/api/client': { getApiBaseUrl: () => null },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    '@/lib/i18n': { formatAppTime: () => '12:00' },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
  };
  const drafts = loadChatDraft({ imports });
  const threads = loadSource(root + 'localThreads.ts', { imports });
  imports['@/lib/messages/localThreads'] = threads;
  const local = loadSource(root + 'localSendAttempts.ts', { imports });
  const outbox = loadOutbox({ imports, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid' } } } });
  const api = loadSource(root + 'storyReplies.ts', { imports: { ...imports,
    '@/lib/messages/chatDraft': drafts,
    '@/lib/messages/localSendAttempts': local,
    '@/lib/messages/messageOutbox': outbox,
    '@/lib/api/social': { sendLiveMessage: async (payload, owner, account, dispatch) => {
      if (!account() || !dispatch()) throw Error('Not signed in');
      state.sends.push({ ...payload, owner }); await state.step?.('send', payload);
      if (!account()) throw Error('Not signed in');
      if (state.transport) return state.transport(payload, owner, account, dispatch);
      return { id: payload.clientMessageId, sender_id: owner, recipient_id: payload.recipientId, text: payload.text };
    } },
    '@/lib/messages/localThreads': { ...threads, appendLocalChatMessage: async (owner, peer, message, fallback, isCurrent) => {
      state.sends.push({ ...message, clientMessageId: message.id, recipientId: peer, owner });
      const result = await threads.appendLocalChatMessage(owner, peer, message, fallback, isCurrent);
      await state.step?.('send', message);
      return result;
    } },
  } });
  const target = (mode, owner = 'owner', recipient = 'peer', storyId = 'story') => ({
    mode, owner, recipient, storyId, scope: api.storyReplyDraftScope(mode, owner, recipient, storyId),
    isCurrent: () => state.current && state.foreground,
  });
  async function draft(mode = 'live', text = 'Original', options = {}) {
    const address = target(mode, options.owner, options.recipient, options.storyId);
    const model = drafts.createChatDraft(address.scope, text);
    model.subscribe(() => {}); await model.start();
    return { model, address };
  }
  async function send(saved, overrides = {}) {
    const text = saved.model.getSnapshot().text.trim();
    return api.sendStoryReply({ ...saved.address, text, synthetic: false,
      capture: () => saved.model.captureSend(text), isAccountCurrent: () => state.current, ...overrides });
  }
  return { memory, state, api, outbox, drafts, threads, local, target, draft, send };
}
module.exports = { storyReplyFixture };
