const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

function fixture(options = {}) {
  const state = { user: options.user === undefined ? 'owner' : options.user, revision: 0, listeners: new Set(), calls: [], sessions: 0 };
  const change = (user, notify = true) => {
    state.user = user; state.revision++;
    if (notify) for (const fn of state.listeners) fn(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null);
  };
  async function step(name, details) {
    state.calls.push({ name, details });
    await options.step?.(name, state, change);
    if (options.fail === name) throw Error('Injected read failure');
  }
  const row = { id: 'message', conversation_id: 'conversation', sender_id: 'peer', body: 'Hello', created_at: '2026-09-22T12:00:00Z', message_type: 'image', media_asset_id: 'asset' };
  const clientFor = token => ({
    from(table) {
      const filters = [];
      const query = { then(resolve, reject) {
        const name = table === 'conversation_members'
          ? filters.some(f => f[1] === 'user_id' && f[2] === 'owner') ? 'members-owner'
            : filters.some(f => f[1] === 'user_id') ? 'members-peer' : 'members-conversation'
          : table;
        return (async () => {
          await step(name, { token, filters });
          let data;
          if (table === 'conversation_members') data = options.emptyMembers ? [] : name !== 'members-conversation' ? [{ conversation_id: 'conversation' }] : [
            { conversation_id: 'conversation', user_id: options.foreignMembers ? 'other' : 'owner' },
            { conversation_id: 'conversation', user_id: 'peer' },
          ];
          if (table === 'messages') data = options.emptyMessages ? [] : [row];
          if (table === 'media_assets') data = [{ id: 'asset', bucket: 'message-media', storage_path: 'owner/image.jpg' }];
          if (table === 'message_read_receipts') data = [{ message_id: 'message', user_id: 'owner', read_at: '2026-09-22T12:00:01Z' }];
          if (options.transform) data = options.transform(name, data, { token, filters });
          return { data, error: options.responseError === name ? Error('Server refused read') : null };
        })().then(resolve, reject);
      } };
      for (const method of ['select', 'eq', 'in', 'is', 'order', 'limit', 'gt', 'or']) query[method] = (...args) => { filters.push([method, ...args]); return query; };
      return query;
    },
    async rpc(name, args) {
      await step('rpc', { token, name, args });
      let data = options.malformedSynthetic ? [{}] : [{ message: { id: 'ai-message', conversationId: 'ai-chat:peer', senderId: 'owner', recipientId: 'peer', createdAt: row.created_at, text: 'Hello', type: 'text', read: true } }];
      if (options.transform) data = options.transform('rpc', data, { token, name, args });
      if (options.rpcResponse) return options.rpcResponse(name, args, data);
      return { data: name === 'beta_synthetic_profile_message_page' ? { messages: data, hasMore: false } : data,
        error: options.responseError === 'rpc' ? Error('Server refused read') : null };
    },
    storage: { from(bucket) { return { async createSignedUrl(path, ttl) {
      await step('sign', { token, bucket, path, ttl });
      if (options.signReply) return options.signReply({ token, bucket, path, ttl });
      return { data: { signedUrl: 'https://media.test/signed' }, error: null };
    } }; } },
  });
  const client = {
    isSupabaseAuthEnabled: () => !options.api,
    createAccountSupabaseClient: clientFor,
    supabase: {
      from() { throw Error('Shared client must not read messages'); },
      rpc() { throw Error('Shared client must not call message RPCs'); },
      storage: { from() { throw Error('Shared client must not sign private media'); } },
      auth: {
        onAuthStateChange(fn) { state.listeners.add(fn); return { data: { subscription: { unsubscribe() { state.listeners.delete(fn); } } } }; },
        async getSession() {
          state.sessions++;
          await step(`session-${state.sessions}`);
          return { data: { session: state.user ? { user: { id: state.user }, access_token: `token-${state.user}` } : null }, error: null };
        },
      },
    },
  };
  const api = {
    async captureApiAuthScope() {
      const revision = state.revision, token = state.user ? `token-${state.user}` : null;
      await step('capture');
      return { token, isCurrent: () => revision === state.revision };
    },
    async requestJson(url, config) {
      await step(url === '/api/auth/me' ? 'api-auth' : 'api-messages', { url, config });
      if (url === '/api/auth/me') return { user: { id: state.user } };
      let data = options.malformedApi ? null : [{ id: 'api-message', senderId: 'owner', recipientId: options.conversation ? 'conversation' : options.recipient ?? 'peer', text: 'Hello', createdAt: '2026-09-22T12:00:00.000Z', type: 'text', read: false }];
      if (options.transform) data = options.transform('api-messages', data);
      const response = { data, userId: 'owner', recipientId: options.conversation ? 'conversation' : options.recipient ?? 'peer', hasMore: false };
      return options.apiResponse ? options.apiResponse(url, response) : response;
    },
  };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const accounts = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/api/client': api, '@/lib/api/publicationAccount': publication, '@/lib/supabase/client': client,
  } });
  const media = loadSource(root + 'lib/supabase/mediaUrls.ts', { imports: { '@/lib/supabase/client': client }, globals: { setTimeout } });
  const userIds = loadSource(root + 'lib/api/userIds.ts');
  const history = loadSource(root + 'lib/messages/messageHistory.ts', { imports: { '@/lib/api/userIds': userIds } });
  const file = root + 'lib/api/social.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['fetchLiveMessages', 'fetchLiveApiMessagePage', 'fetchLiveSyntheticMessagePage', 'fetchLiveConversationMessages', 'fetchSupabaseMediaAssetMap',
    'fetchSupabaseMessageMediaAssetMap', 'fetchSupabaseSyntheticMessageMediaMap', 'fetchSupabaseSyntheticShareMap', 'isUuid', 'fetchSupabaseReadReceiptMessageIds', 'mapSupabaseMessage', 'mapSyntheticMessage', 'publicSupabaseMediaUrl'];
  const code = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)).map(node => node.getText(source)).join('\n');
  const functions = evaluate(code + '\nmodule.exports = { fetchLiveMessages, fetchLiveApiMessagePage, fetchLiveSyntheticMessagePage, fetchLiveConversationMessages };', file, { globals: {
    ...loadSource(root + 'lib/feed/postAudience.ts'),
    ...accounts, ...api, ...client, ...media, ...history, MESSAGE_HISTORY_LIMIT: 200, CONVERSATION_LIST_LIMIT: 80,
    SUPABASE_MESSAGE_SELECT: 'message fields', isSameLiveUserId: (a, b) => a === b, URLSearchParams, URL,
  } });
  return { state, change, ...functions,
    run() { return options.conversation ? functions.fetchLiveConversationMessages(options.synthetic ? 'ai-chat:peer' : 'conversation', 'owner')
      : functions.fetchLiveMessages(options.recipient ?? 'peer', 'owner', Boolean(options.synthetic), { before: options.before, isCurrent: options.isCurrent }); },
  };
}

async function main() {
  for (const options of [{}, { conversation: true }, { synthetic: true }, { conversation: true, synthetic: true }, { api: true }, { api: true, conversation: true }]) {
    const label = JSON.stringify(options);
    await test(`History succeeds using only captured account ${label}`, async () => {
      const f = fixture(options); const messages = await f.run();
      assert.equal(messages.length, 1);
      for (const call of f.state.calls) {
        if (call.details?.token) assert.equal(call.details.token, 'token-owner');
        if (call.name.startsWith('api-')) assert.equal(call.details.config.headers.Authorization, 'Bearer token-owner');
      }
      assert.equal(f.state.listeners.size, 0);
      if (!options.api && !options.synthetic) { assert.equal(messages[0].mediaUri, 'https://media.test/signed'); assert.equal(messages[0].read, true); }
    });
    for (const user of ['other', null]) await test(`Wrong or missing initiating account rejected ${label} ${user}`, async () => {
      const f = fixture({ ...options, user }); await assert.rejects(f.run(), /Not signed in/);
      assert.ok(f.state.calls.every(call => call.name.startsWith('session-') || ['capture', 'api-auth'].includes(call.name)));
      assert.equal(f.state.listeners.size, 0);
    });
    const phases = options.api ? ['capture', 'api-auth', 'api-messages'] : options.synthetic ? ['session-2', 'rpc', 'session-3']
      : ['session-2', ...(options.conversation ? ['members-conversation'] : ['members-owner', 'members-peer', 'members-conversation']), 'messages', 'media_assets', 'message_read_receipts', 'sign', 'session-3'];
    for (const phase of phases) for (const next of ['other', null]) await test(`Account departure during ${phase} rejected ${label} ${next}`, async () => {
      const f = fixture({ ...options, step(name, state, change) { if (name === phase) change(next); } });
      await assert.rejects(f.run(), /Not signed in/);
      assert.equal(f.state.listeners.size, 0);
      if (phase.startsWith('members-')) assert.equal(f.state.calls.some(c => c.name === 'messages'), false);
      if (phase === 'messages') assert.equal(f.state.calls.some(c => c.name === 'media_assets' || c.name === 'sign'), false);
      if (phase === 'media_assets') assert.equal(f.state.calls.some(c => c.name === 'sign'), false);
    });
  }
  for (const phase of ['members-owner', 'members-peer', 'members-conversation', 'messages', 'media_assets', 'message_read_receipts', 'rpc']) await test(`Server failure retained at ${phase}`, async () => {
    const f = fixture({ synthetic: phase === 'rpc', responseError: phase });
    await assert.rejects(f.run(), /Server refused read/); assert.equal(f.state.listeners.size, 0);
  });
  for (const options of [{ emptyMembers: true }, { emptyMessages: true }]) await test(`Empty history ${JSON.stringify(options)} avoids media work`, async () => {
    const f = fixture(options); assert.equal((await f.run()).length, 0);
    assert.ok(!f.state.calls.some(c => ['media_assets', 'message_read_receipts', 'sign'].includes(c.name)));
  });
  await test('Reporting a conversation still requires own membership', async () => {
    const f = fixture({ conversation: true, foreignMembers: true });
    await assert.rejects(f.run(), /Could not load messages/); assert.ok(!f.state.calls.some(c => c.name === 'messages'));
  });
  await test('Final session check rejects missed auth events', async () => {
    const f = fixture({ step(name, state, change) { if (name === 'sign') change('other', false); } });
    await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
  });
  await test('Leaving then reentering same account cannot revive old operation', async () => {
    const f = fixture({ step(name, state, change) { if (name === 'messages') { change(null); change('owner'); } } });
    await assert.rejects(f.run(), /Not signed in/);
  });
  await test('API recipient path is encoded and uses GET request', async () => {
    const f = fixture({ api: true, recipient: 'peer /?' }); await f.run();
    const call = f.state.calls.find(c => c.name === 'api-messages');
    assert.equal(call.details.url, '/api/messages/peer%20%2F%3F/history?limit=200'); assert.equal(call.details.config.method, undefined);
  });
  await test('Malformed API history remains an error', async () => {
    await assert.rejects(fixture({ api: true, malformedApi: true }).run(), /Could not load messages/);
  });
  await test('Malformed synthetic history remains an error', async () => {
    await assert.rejects(fixture({ synthetic: true, malformedSynthetic: true }).run(), /Could not load messages/);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
