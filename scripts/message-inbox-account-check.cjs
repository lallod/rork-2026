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
  const createdAt = '2026-09-24T12:00:00Z';
  const clientFor = token => ({
    from(table) {
      const filters = [];
      const query = { then(resolve, reject) {
        const name = table === 'conversation_members'
          ? filters.some(f => f[0] === 'eq') ? 'own-memberships' : 'other-memberships'
          : table === 'messages' ? filters.some(f => f[0] === 'neq') ? 'incoming-messages' : 'latest-messages' : table;
        return (async () => {
          await step(name, { token, filters });
          const data = {
            'own-memberships': [{ conversation_id: 'conversation', user_id: 'owner' }],
            'other-memberships': [{ conversation_id: 'conversation', user_id: 'peer' }],
            'latest-messages': [{ id: 'message-2', conversation_id: 'conversation', sender_id: 'peer', body: 'Hello', created_at: createdAt }],
            'incoming-messages': ['message-1', 'message-2'].map(id => ({ id, conversation_id: 'conversation' })),
            message_read_receipts: [{ message_id: 'message-1' }],
            profiles: [{ user_id: 'peer', display_name: 'Peer Name', online: true, verified_at: createdAt }],
            user_settings: [{ user_id: 'peer', show_online_status: options.showOnline !== false }],
            profile_photos: [{ user_id: 'peer', storage_path: 'peer/portrait.jpg', external_url: options.externalUrl }],
            matches: [{ id: 'match', user_a_id: options.reverseMatch ? 'peer' : 'owner', user_b_id: options.reverseMatch ? 'owner' : 'peer', created_at: createdAt }],
            message_requests: filters.some(f => f[0] === 'eq' && f[1] === 'status' && f[2] === 'accepted') ? [] : [{ id: 'request', sender_id: 'peer', receiver_id: 'owner', status: 'pending', created_at: createdAt }],
          }[name];
          return { data: options.empty === name ? [] : data, error: options.responseError === name ? Error('Server refused read') : null };
        })().then(resolve, reject);
      } };
      for (const method of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gte', 'or', 'order', 'limit']) {
        query[method] = (...args) => { filters.push([method, ...args]); return query; };
      }
      return query;
    },
    async rpc(name, args) {
      await step('rpc', { token, name, args });
      const conversation = { id: 'ai-chat:peer-ai', userId: 'peer-ai', userName: 'AI test', lastMessageTime: createdAt };
      return { data: options.empty === 'rpc' ? [] : options.malformedSynthetic ? [null, {}, { conversation: {} }] : [options.directSynthetic ? conversation : { conversation }],
        error: options.responseError === 'rpc' ? Error('Server refused read') : null };
    },
    storage: { from(bucket) { return { async createSignedUrl(path, ttl) {
      await step('sign', { token, bucket, path, ttl });
      return { data: { signedUrl: 'https://media.test/signed' }, error: options.responseError === 'sign' ? Error('Server refused read') : null };
    } }; } },
  });
  const client = {
    isSupabaseAuthEnabled: () => !options.api,
    createAccountSupabaseClient: clientFor,
    supabase: {
      from() { throw Error('Shared client must not read inbox data'); },
      rpc() { throw Error('Shared client must not call inbox RPCs'); },
      storage: { from() { throw Error('Shared client must not sign private portraits'); } },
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
      await step(url === '/api/auth/me' ? 'api-auth' : 'api-list', { url, config });
      return url === '/api/auth/me' ? { user: { id: state.user } }
        : { data: options.malformedApi ? null : [{ id: 'api-item' }] };
    },
  };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const accounts = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/api/client': api, '@/lib/api/publicationAccount': publication, '@/lib/supabase/client': client,
  } });
  const media = loadSource(root + 'lib/supabase/mediaUrls.ts', {
    imports: { '@/lib/supabase/client': client },
    globals: { setTimeout(callback) { options.signDelay?.(state, change); callback(); } },
  });
  const file = root + 'lib/api/social.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['fetchLiveConversations', 'fetchLiveMatches', 'fetchLiveMessageRequests',
    'fetchSupabaseProfileSummaries', 'fetchOwnReadReceiptMessageIds', 'formatConversationTime', 'mapSupabaseMessageRequest',
    'fetchAcceptedMessageRequestRecovery', 'validateMessageRequestRow'];
  const nodes = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(nodes.length, names.length, 'Every tested function must come from the current app source');
  const code = nodes.map(node => node.getText(source)).join('\n');
  const functions = evaluate(code + '\nmodule.exports = { fetchLiveConversations, fetchLiveMatches, fetchLiveMessageRequests };', file, { globals: {
    ...accounts, ...api, ...client, ...media, CONVERSATION_LIST_LIMIT: 80, CONVERSATION_MESSAGE_SCAN_LIMIT: 800,
    UNREAD_MESSAGE_SCAN_LIMIT: 1000, MESSAGE_REQUEST_LIMIT: 50, SUPABASE_MESSAGE_SELECT: 'message fields',
  } });
  return { state, change, ...functions,
    run() { return functions[options.reader ?? 'fetchLiveConversations']('owner'); },
  };
}

const readers = ['fetchLiveConversations', 'fetchLiveMatches', 'fetchLiveMessageRequests'];
const phasesFor = reader => [
  ...(reader === 'fetchLiveConversations' ? ['rpc', 'own-memberships', 'other-memberships', 'latest-messages', 'incoming-messages']
    : reader === 'fetchLiveMatches' ? ['matches'] : ['message_requests']),
  'profiles', 'user_settings', 'profile_photos', 'sign',
  ...(reader === 'fetchLiveConversations' ? ['message_read_receipts'] : []),
];
function filter(f, name, method, field, value) {
  const call = f.state.calls.find(c => c.name === name);
  assert.ok(call, `Expected ${name}`);
  assert.ok(call.details.filters.some(item => JSON.stringify(item) === JSON.stringify([method, field, value])), `${name} must include ${method} ${field} ${JSON.stringify(value)}`);
}

async function main() {
  for (const reader of readers) {
    await test(`Captured-account data and private portrait: ${reader}`, async () => {
      const f = fixture({ reader }); const rows = await f.run();
      const row = rows.find(item => item.id === (reader === 'fetchLiveConversations' ? 'conversation' : reader === 'fetchLiveMatches' ? 'peer' : 'request'));
      assert.ok(row); assert.equal(row.userAvatar ?? row.avatar, 'https://media.test/signed');
      if (reader === 'fetchLiveConversations') { assert.equal(row.unreadCount, 1); assert.equal(row.lastMessage, 'Hello'); assert.equal(rows[0].id, 'ai-chat:peer-ai'); }
      if (reader === 'fetchLiveMatches') { assert.equal(row.name, 'Peer'); assert.equal(row.verified, true); }
      if (reader === 'fetchLiveMessageRequests') { assert.equal(row.recipientId, 'owner'); assert.equal(row.status, 'pending'); }
      for (const call of f.state.calls) if (call.details?.token) assert.equal(call.details.token, 'token-owner');
      assert.equal(f.state.listeners.size, 0);
      const signing = f.state.calls.find(c => c.name === 'sign');
      assert.equal(signing.details.bucket, 'profile-photos'); assert.equal(signing.details.ttl, 300);
      filter(f, 'profiles', 'eq', 'status', 'active'); filter(f, 'profiles', 'eq', 'is_synthetic_user', false);
      filter(f, 'profiles', 'gte', 'completion_score', 70); filter(f, 'profiles', 'is', 'deleted_at', null);
      filter(f, 'profile_photos', 'eq', 'status', 'approved'); filter(f, 'profile_photos', 'eq', 'is_primary', true);
    });
    for (const user of ['other', null]) await test(`Wrong initiating account: ${reader} ${user}`, async () => {
      const f = fixture({ reader, user }); await assert.rejects(f.run(), /Not signed in/);
      assert.ok(f.state.calls.every(c => c.name.startsWith('session-'))); assert.equal(f.state.listeners.size, 0);
    });
    for (const phase of ['session-1', 'session-2', ...phasesFor(reader), 'session-3']) {
      for (const next of ['other', null]) await test(`Departure during ${phase}: ${reader} ${next}`, async () => {
        const f = fixture({ reader, step(name, state, change) { if (name === phase) change(next); } });
        await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
        if (['rpc', 'own-memberships', 'matches', 'message_requests', 'other-memberships', 'latest-messages', 'incoming-messages'].includes(phase)) {
          assert.ok(!f.state.calls.some(c => c.name === 'profiles'));
        }
        if (['profiles', 'user_settings', 'profile_photos'].includes(phase)) assert.ok(!f.state.calls.some(c => c.name === 'sign'));
      });
    }
    for (const phase of phasesFor(reader)) await test(`Server error at ${phase}: ${reader}`, async () => {
      const f = fixture({ reader, responseError: phase }); await assert.rejects(f.run(), /Server refused read/);
      assert.equal(f.state.listeners.size, 0);
      if (phase === 'sign') assert.equal(f.state.calls.filter(c => c.name === 'sign').length, 3);
    });
    await test(`Account departure prevents portrait retry: ${reader}`, async () => {
      const f = fixture({ reader, responseError: 'sign', signDelay(state, change) { change('other'); } });
      await assert.rejects(f.run(), /Not signed in/);
      assert.equal(f.state.calls.filter(c => c.name === 'sign').length, 1); assert.equal(f.state.listeners.size, 0);
    });
    await test(`Transport failure remains an error: ${reader}`, async () => {
      const f = fixture({ reader, fail: 'profiles' }); await assert.rejects(f.run(), /Injected read failure/);
      assert.equal(f.state.listeners.size, 0);
    });
    await test(`Missed auth event is rejected by final session check: ${reader}`, async () => {
      const f = fixture({ reader, step(name, state, change) { if (name === 'sign') change('other', false); } });
      await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
    });
    await test(`Leaving and returning cannot revive read: ${reader}`, async () => {
      const f = fixture({ reader, step(name, state, change) { if (name === 'profiles') { change(null); change('owner'); } } });
      await assert.rejects(f.run(), /Not signed in/);
    });
    await test(`Invisible peer is omitted: ${reader}`, async () => {
      const f = fixture({ reader, empty: 'profiles' }); const rows = await f.run();
      assert.equal(rows.length, reader === 'fetchLiveConversations' ? 1 : 0);
    });
    await test(`External portrait avoids private signing: ${reader}`, async () => {
      const f = fixture({ reader, externalUrl: 'https://media.test/public.jpg' }); const rows = await f.run();
      assert.equal((rows.at(-1).avatar ?? rows.at(-1).userAvatar), 'https://media.test/public.jpg');
      assert.ok(!f.state.calls.some(c => c.name === 'sign'));
    });
  }
  await test('Conversation membership, messages and unread receipts retain owner filters and bounds', async () => {
    const f = fixture(); await f.run();
    filter(f, 'own-memberships', 'eq', 'user_id', 'owner');
    filter(f, 'other-memberships', 'neq', 'user_id', 'owner');
    filter(f, 'latest-messages', 'in', 'conversation_id', ['conversation']);
    filter(f, 'incoming-messages', 'neq', 'sender_id', 'owner');
    filter(f, 'incoming-messages', 'is', 'deleted_at', null);
    filter(f, 'message_read_receipts', 'eq', 'user_id', 'owner');
    filter(f, 'message_read_receipts', 'in', 'message_id', ['message-1', 'message-2']);
    for (const [name, limit] of [['own-memberships', 80], ['latest-messages', 800], ['incoming-messages', 1000]]) {
      assert.ok(f.state.calls.find(c => c.name === name).details.filters.some(item => item[0] === 'limit' && item[1] === limit));
    }
  });
  await test('Pending requests remain receiver-scoped', async () => {
    const f = fixture({ reader: 'fetchLiveMessageRequests' }); await f.run();
    filter(f, 'message_requests', 'eq', 'receiver_id', 'owner'); filter(f, 'message_requests', 'eq', 'status', 'pending');
  });
  await test('Matches support both membership sides and exclude unmatched records', async () => {
    const f = fixture({ reader: 'fetchLiveMatches', reverseMatch: true }); const rows = await f.run();
    assert.equal(rows[0].id, 'peer'); filter(f, 'matches', 'is', 'unmatched_at', null);
    assert.ok(f.state.calls.find(c => c.name === 'matches').details.filters.some(item => item[0] === 'or' && item[1] === 'user_a_id.eq.owner,user_b_id.eq.owner'));
  });
  for (const reader of readers) await test(`Empty list avoids profile hydration: ${reader}`, async () => {
    const f = fixture({ reader, empty: reader === 'fetchLiveConversations' ? 'own-memberships' : reader === 'fetchLiveMatches' ? 'matches' : 'message_requests' });
    const rows = await f.run(); assert.equal(rows.length, reader === 'fetchLiveConversations' ? 1 : 0);
    assert.ok(!f.state.calls.some(c => ['profiles', 'sign', 'message_read_receipts'].includes(c.name)));
  });
  await test('Empty incoming list avoids receipt query', async () => {
    const f = fixture({ empty: 'incoming-messages' }); const rows = await f.run();
    assert.equal(rows.at(-1).unreadCount, 0); assert.ok(!f.state.calls.some(c => c.name === 'message_read_receipts'));
  });
  await test('Online visibility setting remains respected', async () => {
    const rows = await fixture({ showOnline: false }).run(); assert.equal(rows.at(-1).online, false);
  });
  for (const options of [{ directSynthetic: true }, { malformedSynthetic: true }]) await test(`Synthetic conversation compatibility: ${JSON.stringify(options)}`, async () => {
    const rows = await fixture(options).run(); assert.equal(rows.length, options.malformedSynthetic ? 1 : 2);
  });
  for (const reader of ['fetchLiveConversations', 'fetchLiveMessageRequests']) {
    await test(`API read uses fixed authorization: ${reader}`, async () => {
      const f = fixture({ reader, api: true }); assert.equal((await f.run())[0].id, 'api-item');
      for (const call of f.state.calls.filter(c => c.name.startsWith('api-'))) {
        assert.equal(call.details.config.headers.Authorization, 'Bearer token-owner'); assert.equal(call.details.config.method, undefined);
      }
      assert.equal(f.state.calls.find(c => c.name === 'api-list').details.url, reader === 'fetchLiveConversations' ? '/api/messages/conversations' : '/api/message-requests');
    });
    for (const user of ['other', null]) await test(`API rejects wrong initiating account: ${reader} ${user}`, async () => {
      const f = fixture({ reader, api: true, user }); await assert.rejects(f.run(), /Not signed in/);
      assert.ok(!f.state.calls.some(c => c.name === 'api-list'));
    });
    for (const phase of ['capture', 'api-auth', 'api-list']) for (const next of ['other', null]) await test(`API departure during ${phase}: ${reader} ${next}`, async () => {
      const f = fixture({ reader, api: true, step(name, state, change) { if (name === phase) change(next); } });
      await assert.rejects(f.run(), /Not signed in/);
    });
    await test(`Malformed API list stays an error: ${reader}`, async () => {
      await assert.rejects(fixture({ reader, api: true, malformedApi: true }).run(), /Invalid .* payload/);
    });
    await test(`API network error stays an error: ${reader}`, async () => {
      await assert.rejects(fixture({ reader, api: true, fail: 'api-list' }).run(), /Injected read failure/);
    });
  }
  await test('Unsupported API match reader stays empty without any request', async () => {
    const f = fixture({ reader: 'fetchLiveMatches', api: true }); assert.equal((await f.run()).length, 0); assert.equal(f.state.calls.length, 0);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
