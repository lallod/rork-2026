const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), peer = uid(2);
const match = { id: uid(3), user_a_id: owner, user_b_id: peer, unmatched_at: null };
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(options = {}) {
  const state = { current: true, user: owner, calls: [], captures: [] };
  const client = { from(table) {
    const query = { then(resolve, reject) {
      return (async () => {
        await options.read?.(state);
        return { data: options.data === undefined ? [match] : options.data, error: options.error };
      })().then(resolve, reject);
    } };
    state.calls.push(['from', table]);
    for (const method of ['select', 'or', 'is', 'limit']) query[method] = (...args) => { state.calls.push([method, ...args]); return query; };
    return query;
  } };
  const supabase = { isSupabaseAuthEnabled: () => !options.api };
  const accounts = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/supabase/client': supabase, '@/lib/api/client': {},
    '@/lib/api/publicationAccount': { async withPublicationAccount(id, run) {
      state.captures.push(id);
      const assertCurrent = () => { if (state.user !== id) throw Error('Not signed in'); };
      assertCurrent(); return run({ userId: id, client, assertCurrent });
    } },
  } });
  const source = loadSource(root + 'lib/messages/chatMatch.ts', { imports: {
    '@/lib/supabase/client': supabase, './messageAccount': accounts,
  } });
  return { state, run: (user = owner, recipient = peer) => source.fetchChatMatch(user, recipient, () => state.current) };
}
function expression(name, globals) {
  const file = root + 'app/(tabs)/messages/chat.tsx';
  const { node, source } = variableInitializer(file, name);
  return evaluate('module.exports = ' + node.getText(source), file, { globals });
}
async function main() {
  await test('Reads only the exact active pair, not the latest twelve matches', async () => {
    const f = fixture(); assert.equal(await f.run(), true);
    assert.deepEqual(f.state.captures, [owner]);
    assert.deepEqual(f.state.calls, [['from', 'matches'], ['select', 'id, user_a_id, user_b_id, unmatched_at'],
      ['or', `and(user_a_id.eq.${owner},user_b_id.eq.${peer}),and(user_a_id.eq.${peer},user_b_id.eq.${owner})`], ['is', 'unmatched_at', null], ['limit', 1]]);
  });
  await test('Reverse participant order is a confirmed match', async () => {
    assert.equal(await fixture({ data: [{ ...match, user_a_id: peer, user_b_id: owner }] }).run(), true);
  });
  await test('No match is not inferred from an existing conversation', async () => assert.equal(await fixture({ data: [] }).run(), false));
  await test('Unsupported API transport does not invent a match or request credentials', async () => {
    const f = fixture({ api: true }); assert.equal(await f.run(), false); assert.equal(f.state.captures.length, 0);
  });
  for (const [user, recipient] of [['', peer], [owner, ''], [owner, owner], [owner, `${peer}),id.gt.0`], ['u1', 'u2']]) {
    await test(`Invalid pair has no read: ${user}/${recipient}`, async () => {
      const f = fixture(); assert.equal(await f.run(user, recipient), false); assert.equal(f.state.calls.length, 0);
    });
  }
  for (const data of [null, {}, [match, match], [null], [{ ...match, id: 'wrong' }], [{ ...match, unmatched_at: '2026-01-01' }],
    [{ id: match.id, user_a_id: owner, user_b_id: peer }], [{ ...match, user_a_id: peer }], [{ ...match, user_b_id: uid(8) }]]) {
    await test(`Malformed match fails closed: ${JSON.stringify(data)}`, async () => await assert.rejects(fixture({ data }).run(), /Invalid chat match response/));
  }
  await test('Read errors are not treated as confirmed matches', async () => await assert.rejects(fixture({ error: Error('Offline') }).run(), /Offline/));
  for (const phase of ['before', 'during']) for (const departure of ['current', 'user']) {
    await test(`Account or foreground departure: ${phase}/${departure}`, async () => {
      const change = state => { state[departure] = departure === 'current' ? false : uid(8); };
      const f = fixture({ read: phase === 'during' ? change : undefined });
      if (phase === 'before') change(f.state);
      await assert.rejects(f.run(), /Not signed in/);
      if (phase === 'before') assert.equal(f.state.calls.length, 0);
    });
  }
  const base = { isLiveMode: true, isSupabaseAuthEnabled: () => true, liveCurrentUserId: owner, profile: {}, hasResolvedRecipient: true,
    isServiceConversation: false, isSyntheticConversation: false, isBlocked: false, isKnownBlockedRecipient: false,
    isFocused: true, messageForeground: { active: true }, liveMessagePagesQuery: { isSuccess: true, hasNextPage: false }, liveMessagesQuery: { isError: false } };
  await test('Match lookup starts only at a proven history boundary', () => assert.equal(expression('canCheckChatMatch', base), true));
  for (const [key, value] of [['isLiveMode', false], ['isSupabaseAuthEnabled', () => false], ['liveCurrentUserId', ''], ['profile', null],
    ['hasResolvedRecipient', false], ['isServiceConversation', true], ['isSyntheticConversation', true], ['isBlocked', true], ['isKnownBlockedRecipient', true],
    ['isFocused', false], ['messageForeground', { active: false }], ['liveMessagePagesQuery', { isSuccess: false, hasNextPage: false }],
    ['liveMessagePagesQuery', { isSuccess: true }], ['liveMessagePagesQuery', { isSuccess: true, hasNextPage: true }], ['liveMessagesQuery', { isError: true }]]) {
    await test(`No introduction for unsafe/incomplete state: ${key}/${JSON.stringify(value)}`, () => assert.equal(expression('canCheckChatMatch', { ...base, [key]: value }), false));
  }
  for (const patch of [{}, { isSuccess: false }, { isFetching: true }, { data: false }, { data: undefined }, { data: 'true' }]) {
    await test(`Only successful exact match receipt displays: ${JSON.stringify(patch)}`, () => {
      const query = { isSuccess: true, isFetching: false, data: true, ...patch };
      assert.equal(expression('showMatchIntroduction', { canCheckChatMatch: true, chatMatchQuery: query }), Object.keys(patch).length === 0 || patch.isFetching === true);
      assert.equal(expression('showMatchIntroduction', { canCheckChatMatch: false, chatMatchQuery: query }), false);
    });
  }
  await test('Dismissed history notice returns for a new failure, not for its old timestamp', () => {
    const state = { isLiveMode: true, liveMessagesQuery: { isError: false }, liveMessagePagesQuery: { isFetchNextPageError: true, errorUpdatedAt: 20 }, dismissedHistoryError: 10 };
    assert.equal(expression('showOlderHistoryError', state), true);
    assert.equal(expression('showOlderHistoryError', { ...state, dismissedHistoryError: 20 }), false);
    assert.equal(expression('showOlderHistoryError', { ...state, liveMessagesQuery: { isError: true } }), false);
  });
  for (const [isSyntheticConversation, isOnline, expected] of [[false, false, null], [false, true, 'Online now'],
    [true, false, 'One-way AI test chat'], [true, true, 'One-way AI test chat']]) {
    await test(`Header never invents a last-seen time: ${isSyntheticConversation}/${isOnline}`, () => {
      assert.equal(expression('headerStatusText', { isSyntheticConversation, isOnline }), expected);
    });
  }
  console.log(JSON.stringify({ total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
