const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const chatFile = root + 'app/(tabs)/messages/chat.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), peer = uid(2);
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function expression(name, globals) {
  const { node, source } = variableInitializer(chatFile, name);
  return evaluate('module.exports = ' + node.getText(source), chatFile, { globals });
}
function apiFixture(options = {}) {
  const state = { current: true, user: owner, reads: 0, writes: [] };
  const supabase = { isSupabaseAuthEnabled: () => !options.api };
  const client = { async rpc(name, args) {
    state.writes.push({ name, args: JSON.parse(JSON.stringify(args)) });
    await options.write?.(state);
    return { data: null, error: options.writeError };
  } };
  const accounts = loadSource(root + 'lib/messages/messageAccount.ts', { imports: {
    '@/lib/supabase/client': supabase, '@/lib/api/client': {},
    '@/lib/api/publicationAccount': { async withPublicationAccount(id, run) {
      const assertCurrent = () => { if (state.user !== id) throw Error('Not signed in'); };
      assertCurrent(); return run({ userId: id, client: options.noClient ? null : client, assertCurrent });
    } },
  } });
  const source = loadSource(root + 'lib/messages/unmatchChat.ts', { imports: {
    '@/lib/supabase/client': supabase, './messageAccount': accounts,
    './chatMatch': { async fetchChatMatch(userId, recipientId, isCurrent) {
      assert.equal(userId, owner); assert.equal(recipientId, peer); assert.equal(isCurrent(), true);
      state.reads += 1;
      await options.read?.(state);
      return options.matches?.[state.reads - 1] ?? state.reads === 1;
    } },
  } });
  return { state, run: (user = owner, recipient = peer) => source.unmatchChat(user, recipient, () => state.current) };
}
const flush = async () => { for (let i = 0; i < 25; i++) await new Promise(resolve => setImmediate(resolve)); };
function uiFixture(options = {}) {
  const state = { current: true, foreground: true, confirmations: [], notices: [], writes: 0, routes: [], cancellations: [], removals: [], cache: [], busy: false };
  const current = () => state.current;
  const keys = loadSource(root + 'lib/api/queryKeys.ts');
  const globals = {
    useCallback: fn => fn, unmatchReady: { current: true }, unmatchPending: { current: false },
    sendPending: { current: false }, retryingOutboxRef: { current: false }, imagePending: { current: false }, voicePending: { current: false },
    isMessageCurrent: () => state.current && state.foreground && !globals.unmatchPending.current,
    confirmAppAction: (...args) => state.confirmations.push(args),
    t: (text, args) => args ? text.replace('{{name}}', args.name) : text, displayName: 'Test member',
    safetyAccount: { isCurrent: current }, attachmentScope: { isCurrent: current }, messageForeground: { isCurrent: () => state.foreground },
    liveCurrentUserId: owner, liveRecipientId: peer,
    setIsUnmatchPending: busy => { state.busy = busy; },
    async unmatchChat(userId, recipientId, isCurrent) {
      assert.equal(userId, owner); assert.equal(recipientId, peer); assert.equal(isCurrent(), true);
      state.writes++; await options.write?.(state, globals);
      if (options.error) throw Error(typeof options.error === 'string' ? options.error : 'Offline');
    },
    queryKeys: keys.queryKeys,
    messagePagesKey: (user, recipient) => ['pages', user, recipient],
    messageHeadKey: (user, recipient) => ['head', user, recipient],
    queryClient: {
      async cancelQueries(args) { state.cancellations.push(args); await options.cancel?.(state); },
      removeQueries: args => state.removals.push(args),
      setQueryData: (...args) => state.cache.push(args),
      invalidateQueries: args => state.cache.push(args),
    },
    setActiveCall: value => { state.call = value; }, setShowChatActions: value => { state.menu = value; },
    showChatNotice: text => state.notices.push(text), router: { replace: route => state.routes.push(route) },
  };
  return { state, globals, run: expression('handleUnmatch', globals) };
}
async function main() {
  await test('Existing authenticated RPC is used and its result is read back', async () => {
    const f = apiFixture(); await f.run(); assert.equal(f.state.reads, 2);
    assert.deepEqual(f.state.writes, [{ name: 'unmatch_dating_pair', args: { target_user_id: peer, requester_user_id: owner } }]);
  });
  await test('Already ended match is idempotent without a second write', async () => {
    const f = apiFixture({ matches: [false] }); await f.run(); assert.equal(f.state.writes.length, 0);
  });
  await test('Void response without match removal is not success', async () => {
    await assert.rejects(apiFixture({ matches: [true, true] }).run(), /not confirmed/);
  });
  await test('RPC error is preserved', async () => await assert.rejects(apiFixture({ writeError: Error('Denied') }).run(), /Denied/));
  await test('Unsupported transport never invokes the database', async () => {
    const f = apiFixture({ api: true }); await assert.rejects(f.run(), /Invalid chat match/); assert.equal(f.state.reads, 0);
  });
  await test('Missing scoped client fails closed', async () => await assert.rejects(apiFixture({ noClient: true }).run(), /unavailable/));
  for (const [user, target] of [['', peer], [owner, 'bad'], [owner, owner], [owner, owner.toUpperCase()], [owner, `${peer}),id.gt.0`]]) {
    await test(`Invalid pair ${user}/${target}`, async () => {
      const f = apiFixture(); await assert.rejects(f.run(user, target)); assert.equal(f.state.writes.length, 0);
    });
  }
  for (const phase of ['before', 'read', 'write', 'readback']) for (const kind of ['current', 'user']) {
    await test(`Stale account or screen cannot complete: ${phase}/${kind}`, async () => {
      const depart = state => { state[kind] = kind === 'user' ? uid(8) : false; };
      const f = apiFixture({ read: state => { if ((phase === 'read' && state.reads === 1) || (phase === 'readback' && state.reads === 2)) depart(state); }, write: phase === 'write' ? depart : undefined });
      if (phase === 'before') depart(f.state);
      await assert.rejects(f.run(), /Not signed in/);
      assert.equal(f.state.writes.length, phase === 'before' || phase === 'read' ? 0 : 1);
    });
  }
  for (const readNumber of [1, 2]) await test(`Read failure ${readNumber} does not become success`, async () => {
    const f = apiFixture({ read: state => { if (state.reads === readNumber) throw Error('Read failed'); } });
    await assert.rejects(f.run(), /Read failed/); assert.equal(f.state.writes.length, readNumber - 1);
  });
  const base = { isLiveMode: true, isSupabaseAuthEnabled: () => true, liveCurrentUserId: owner, profile: {}, hasResolvedRecipient: true,
    isServiceConversation: false, isSyntheticConversation: false, isBlocked: false, isKnownBlockedRecipient: false, isFocused: true, messageForeground: { active: true } };
  await test('Unmatch is available without fetching all historical pages', () => assert.equal(expression('canManageChatMatch', base), true));
  for (const [key, value] of [['isLiveMode', false], ['isSupabaseAuthEnabled', () => false], ['liveCurrentUserId', ''], ['profile', null], ['hasResolvedRecipient', false], ['isServiceConversation', true], ['isSyntheticConversation', true], ['isBlocked', true], ['isKnownBlockedRecipient', true], ['isFocused', false], ['messageForeground', { active: false }]]) {
    await test(`No unmatch for ineligible UI: ${key}`, () => assert.equal(expression('canManageChatMatch', { ...base, [key]: value }), false));
  }
  for (const query of [{ isSuccess: false, data: true }, { isSuccess: true, data: false }, { isSuccess: true, data: undefined }, { isSuccess: true, data: 'true' }]) {
    await test(`Requires a confirmed pair: ${JSON.stringify(query)}`, () => assert.equal(expression('showUnmatchAction', { canManageChatMatch: true, chatMatchQuery: query }), false));
  }
  await test('Cancel confirmation makes no write', async () => {
    const f = uiFixture(); f.run(); await flush(); assert.equal(f.state.confirmations.length, 1); assert.equal(f.state.writes, 0);
    assert.equal(f.state.confirmations[0][4], 'Cancel');
  });
  await test('Confirmed action clears only the current pair caches and exits', async () => {
    const f = uiFixture(); f.run(); f.state.confirmations[0][3](); await flush();
    assert.equal(f.state.writes, 1); assert.deepEqual(f.state.routes, ['/messages']); assert.equal(f.state.removals.length, 6);
    assert(f.state.removals.every(row => row.exact && (row.queryKey.includes(owner) || row.queryKey.includes(peer))));
    assert.equal(f.globals.isMessageCurrent(), false, 'Sending stays stopped until the screen leaves');
  });
  await test('Double confirmation sends once', async () => {
    const f = uiFixture(); f.run(); const confirm = f.state.confirmations[0][3]; confirm(); confirm(); await flush(); assert.equal(f.state.writes, 1);
  });
  for (const lock of ['sendPending', 'retryingOutboxRef', 'imagePending', 'voicePending', 'unmatchPending']) {
    await test(`Busy ${lock} blocks an old confirmation`, async () => {
      const f = uiFixture(); f.run(); f.globals[lock].current = true; f.state.confirmations[0][3](); await flush(); assert.equal(f.state.writes, 0);
    });
  }
  await test('Account departure while confirmation is open makes no write', async () => {
    const f = uiFixture(); f.run(); f.state.current = false; f.state.confirmations[0][3](); await flush(); assert.equal(f.state.writes, 0);
  });
  await test('Account departure during write cannot clear another account cache or navigate', async () => {
    const f = uiFixture({ write: state => { state.current = false; } }); f.run(); f.state.confirmations[0][3](); await flush();
    assert.equal(f.state.removals.length, 0); assert.equal(f.state.routes.length, 0);
  });
  await test('Departure during cache cancellation cannot remove a new account cache', async () => {
    const f = uiFixture({ cancel: state => { state.current = false; } }); f.run(); f.state.confirmations[0][3](); await flush();
    assert.equal(f.state.removals.length, 0); assert.equal(f.state.routes.length, 0);
  });
  await test('Unconfirmed failure keeps chat and local drafts; permits a later retry', async () => {
    for (const error of ['Offline', 'Match service unavailable', 'Match removal was not confirmed']) {
      const f = uiFixture({ error }); f.run(); f.state.confirmations[0][3](); await flush();
      assert.equal(f.state.routes.length, 0); assert.equal(f.state.removals.length, 0); assert.equal(f.state.busy, false); assert.equal(f.globals.unmatchPending.current, false);
      assert.deepEqual(f.state.notices, ['Could not confirm unmatch. Refresh the conversation before trying again.']);
      assert(!f.state.notices.includes(error));
    }
  });
  await test('Sorani includes confirmation, action and honest failure copy', () => {
    const { soraniManualTranslations } = loadSource(root + 'lib/i18n/soraniManual.ts');
    for (const text of ['Unmatch', 'Unmatch with {{name}}?', 'This ends your dating match. It does not block this person or delete your account.', 'Could not confirm unmatch. Refresh the conversation before trying again.']) {
      assert.match(soraniManualTranslations[text], /[\u0600-\u06ff]/);
    }
    assert.match(soraniManualTranslations['Unmatch with {{name}}?'], /\{\{name\}\}/);
  });
  for (const kind of ['voice','video']) await test(`Pending unmatch reports busy, not blocked, on ${kind} call control`, () => {
    const ts = require('typescript');
    const source = ts.createSourceFile(chatFile, fs.readFileSync(chatFile,'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let attributes;
    const visit = node => {
      if (ts.isJsxOpeningElement(node)) {
        const entries = node.attributes.properties.filter(ts.isJsxAttribute);
        if (entries.some(entry => entry.name.getText(source) === 'testID' && entry.initializer?.text === `chat-start-${kind}-call`)) attributes = entries;
      }
      ts.forEachChild(node,visit);
    };
    visit(source); assert(attributes);
    const value = (name, globals) => evaluate('module.exports = '+attributes.find(entry => entry.name.getText(source) === name).initializer.expression.getText(source), chatFile, { globals });
    const state = { isUnmatchPending:true, canStartChatCall:false, isSyntheticConversation:false, t:text => `translated:${text}` };
    assert.equal(value('accessibilityLabel',state),'translated:Saving...');
    assert.equal(value('accessibilityState',state).busy,true);
    assert.equal(value('accessibilityState',state).disabled,true);
    assert.equal(value('accessibilityLabel',{ ...state, isUnmatchPending:false, canStartChatCall:true }),`Request ${kind} call`);
  });
  const result = { taskIds: ['B01', 'H04'], at: new Date().toISOString(), kind: 'isolated-source-tests-not-live-acceptance', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results };
  const outputIndex = process.argv.indexOf('--output');
  if (outputIndex >= 0) {
    const output = path.resolve(process.argv[outputIndex + 1]); fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.passed !== result.total) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
