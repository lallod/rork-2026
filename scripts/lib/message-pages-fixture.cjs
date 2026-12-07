const { loadSource } = require('./isolated-source-test.cjs');
const root = 'rork-2026-main/expo/lib/';
function messagePagesFixture(fetchLiveMessages = async () => [], fetchLiveSyntheticMessagePage = async (peer, owner, options) => {
  const messages = await fetchLiveMessages(peer, owner, true, options);
  return { messages, hasMore: messages.length === 200 };
}, fetchLiveApiMessagePage = async () => { throw Error('API page transport must be supplied explicitly'); }) {
  const history = loadSource(root + 'messages/messageHistory.ts', { imports: { '@/lib/api/userIds': loadSource(root + 'api/userIds.ts') } });
  return loadSource(root + 'messages/messagePages.ts', { imports: {
    '@/lib/api/social': { fetchLiveMessages, fetchLiveSyntheticMessagePage, fetchLiveApiMessagePage }, '@/lib/api/queryKeys': loadSource(root + 'api/queryKeys.ts'), './messageHistory': history,
  } });
}
module.exports = { messagePagesFixture };
