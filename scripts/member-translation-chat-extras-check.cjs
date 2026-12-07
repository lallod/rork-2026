const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', route = app + 'app/(tabs)/messages/chat.tsx', service = app + 'app/service-profile.tsx';
const sourceFile = app + 'lib/translation/sharedTranslationSource.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [], plain = value => JSON.parse(JSON.stringify(value));
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
function sourcePort(patch = {}) {
  const calls = [], state = { current: true, account: true, row: { id: uid(10), body: '  Complete stored post ' + 'text '.repeat(70), author_id: uid(2), status: 'approved', deleted_at: null }, ...patch };
  const api = loadSource(sourceFile, { imports: { '@/lib/api/publicationAccount': {
    withPublicationAccount: async (memberId, run) => { calls.push(['account', memberId]); return run({ assertCurrent: () => { if (!state.account) throw Error('account changed'); },
      client: { from: table => {
        calls.push(['table', table]);
        const query = { select: value => { calls.push(['select', value]); return query; },
          eq: (...v) => { calls.push(['eq', ...v]); return query; }, is: (...v) => { calls.push(['is', ...v]); return query; },
          limit: n => { calls.push(['limit', n]); return query; }, abortSignal: signal => { calls.push(['signal', signal]); return query; },
          then: (resolve, reject) => Promise.resolve().then(() => { if (state.afterRead) state.afterRead(); return { data: state.rows ?? [state.row], error: state.error ?? null }; }).then(resolve, reject) };
        return query;
      } } }); },
  } } });
  const controller = new AbortController();
  return { api, calls, state, controller, read: (kind = 'post', id = uid(10), memberId = uid(1)) => api.readSharedTranslationSource(kind, id, memberId, controller.signal, () => state.current) };
}
async function main() {
  await check('Exact full post source is read with the expected member and bounded fixed columns', async () => {
    const p = sourcePort(), row = await p.read();
    assert.deepEqual(plain(row), { kind: 'post', id: uid(10), field: 'body', original: p.state.row.body, ownerId: uid(2), memberId: uid(1) });
    assert.equal(row.original.length > 300, true); assert.ok(Object.isFrozen(row));
    assert.deepEqual(p.calls.slice(0, 3), [['account', uid(1)], ['table', 'posts'], ['select', 'id,body,author_id,status,deleted_at']]);
    assert.ok(p.calls.some(c => c[0] === 'limit' && c[1] === 2)); assert.equal(p.calls.at(-1)[1], p.controller.signal);
  });
  await check('Event share uses event.title and organizer, never message title or provider names', async () => {
    const p = sourcePort({ row: { id: uid(10), title: 'Original event title', organizer_id: uid(2), status: 'approved', deleted_at: null } });
    assert.equal((await p.read('event')).field, 'title'); assert.deepEqual(p.calls[1], ['table', 'events']);
    assert.deepEqual(p.calls[2], ['select', 'id,title,organizer_id,status,deleted_at']);
  });
  await check('Unsupported kind, local/synthetic references and absent member cause no database read', async () => {
    for (const args of [['profile', uid(10), uid(1)], ['service', uid(10), uid(1)], ['post', 'ai:' + uid(10), uid(1)], ['post', 'local-1', uid(1)], ['post', uid(10), '']]) {
      const p = sourcePort(); assert.equal(await p.read(...args), null); assert.deepEqual(p.calls, []);
    }
  });
  await check('Read/access failure, duplicate/mismatched/unapproved/deleted rows fail closed', async () => {
    for (const patch of [{ error: Error('denied') }, { rows: [] }, { rows: [null] }, { rows: ['bad'] }, { rows: [[]] }, { rows: [{}, {}] },
      ...[{ id: uid(11) }, { status: 'pending' }, { deleted_at: 'now' }, { author_id: '' }].map(row => ({ row: { ...sourcePort().state.row, ...row } }))])
      assert.equal(await sourcePort(patch).read(), null);
  });
  await check('Empty, oversized, control-character and non-text original values cannot translate', async () => {
    for (const body of ['', ' ', 'a'.repeat(2001), 'no\u0000text', 12]) {
      const p = sourcePort(); p.state.row.body = body; assert.equal(await p.read(), null);
    }
  });
  await check('Abort/current-scope failures stop before reading and reject late account/source replies', async () => {
    const p = sourcePort(); p.controller.abort(); assert.equal(await p.read(), null); assert.deepEqual(p.calls, []);
    const stale = sourcePort({ current: false }); assert.equal(await stale.read(), null); assert.deepEqual(stale.calls, []);
    for (const key of ['current', 'account']) { const late = sourcePort(); late.state.afterRead = () => { late.state[key] = false; }; await assert.rejects(late.read()); }
    const aborted = sourcePort(); aborted.state.afterRead = () => aborted.controller.abort(); await assert.rejects(aborted.read());
  });
  await check('Preview matching is exact PostgreSQL 300-code-point prefix; full source never becomes the excerpt', async () => {
    const p = sourcePort(); p.state.row.body = '\u{1f600}'.repeat(170) + ' source content ' + 'x'.repeat(70);
    const source = await p.read(), preview = Array.from(source.original).slice(0, 300).join('');
    assert.equal(p.api.matchesSharedTranslation(source, 'post', uid(10), uid(1), preview), true);
    for (const args of [['event', uid(10), uid(1), preview], ['post', uid(11), uid(1), preview], ['post', uid(10), uid(2), preview], ['post', uid(10), uid(1), preview.trim() + '!']])
      assert.equal(p.api.matchesSharedTranslation(source, ...args), false);
  });
  const { attachmentSystemLabel } = loadSource(app + 'lib/messages/attachmentLabel.ts');
  const t = value => 'UI:' + value;
  await check('Canonical image/voice labels localize without changing their stored body or duration', () => {
    assert.equal(attachmentSystemLabel('image', 'Shared an image', t), 'UI:Shared an image');
    assert.equal(attachmentSystemLabel('voice', 'Voice message', t), 'UI:Voice message');
    assert.equal(attachmentSystemLabel('voice', 'Voice message - 12:04', t), 'UI:Voice message - 12:04');
  });
  await check('Arbitrary captions and plain-text collisions never pass through UI translation', () => {
    for (const [type, text] of [['text', 'Shared an image'], ['text', 'Voice message'], ['image', 'Voice message'], ['voice', 'Voice message - 1:99'], ['image', ' original caption '], ['voice', 'Free discussion']])
      assert.equal(attachmentSystemLabel(type, text, t), null);
  });
  const guardInit = variableInitializer(route, 'extraTextTranslation');
  const item = { id: uid(20), type: 'image', conversationId: uid(30), text: 'Original caption', sharedPostId: uid(10) };
  const base = { liveCurrentUserId: uid(1), isLiveMode: true, isSyntheticConversation: false, item, activeConversationId: uid(30),
    liveHistoryMessages: [item], isMessageCurrent: () => true, liveMessagesQuery: { isSuccess: true }, preferencesQuery: { isSuccess: true } };
  const guard = patch => evaluate('export const value = ' + guardInit.node.getText(guardInit.source), route, { globals: { ...base, ...patch } }).value;
  await check('Chat consumers require an actual current history record and exact conversation/body/type/shared IDs', () => {
    assert.equal(guard({}).eligible, true);
    for (const patch of [{ isLiveMode: false }, { isSyntheticConversation: true }, { activeConversationId: uid(99) }, { liveHistoryMessages: [] },
      ...[{ id: uid(99) }, { type: 'text' }, { text: 'Stale' }, { sharedPostId: uid(99) }, { sharedEventId: uid(99) }].map(x => ({ item: { ...item, ...x } }))]) assert.equal(guard(patch).eligible, false);
  });
  await check('Failed/fetching history, failed/fetching preferences and lost conversation access block translation', () => {
    assert.equal(guard({}).isAccessible(), true);
    for (const patch of [{ isMessageCurrent: () => false }, { liveMessagesQuery: { isSuccess: false } }, { liveMessagesQuery: { isSuccess: true, isError: true } },
      { liveMessagesQuery: { isSuccess: true, isFetching: true } }, { preferencesQuery: { isSuccess: false } }, { preferencesQuery: { isSuccess: true, isFetching: true } }])
      assert.equal(guard(patch).isAccessible(), false);
  });
  const draftInit = variableInitializer(service, 'sendStructuredServiceRequest');
  await check('Structured service request localizes only template/default copy, retaining raw member input and values', () => {
    const sent = [], dictionaryCalls = [], provider = { businessName: 'Original Business' }, selectedRequestService = { name: 'Flexible', price: 'Free', duration: 'Daily' };
    const run = (time, details) => evaluate('export const send = ' + draftInit.node.getText(draftInit.source), service, { globals: {
      provider, selectedRequestService, canSendServiceRequest: true, requestPreferredTime: time, requestDetails: details,
      t: (key, params) => { dictionaryCalls.push(key); return params ? key.replace(/\{\{(\w+)\}\}/g, (_, k) => params[k]) : 'UI:' + key; },
      openProviderMessage: (...args) => sent.push(args),
    } }).send();
    run('  Daily  ', '  Flexible  '); assert.match(sent[0][0], /request Flexible/); assert.match(sent[0][0], /time: Daily/);
    assert.match(sent[0][0], /Price seen: Free/); assert.match(sent[0][0], /Duration: Daily/); assert.match(sent[0][0], /Details: Flexible/);
    assert.equal(sent[0][1], 'Flexible'); assert.ok(!dictionaryCalls.includes('Flexible')); assert.ok(!dictionaryCalls.includes('Free')); assert.ok(!dictionaryCalls.includes('Daily'));
    run('', ''); assert.match(sent[1][0], /UI:Flexible/); assert.ok(dictionaryCalls.includes('Please let me know availability, price, and next steps.'));
  });
  await check('Shipping flags remain off; shared source query is ephemeral, never persisted or retried', () => {
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    const component = fs.readFileSync(app + 'components/translation/SharedMemberTranslation.tsx', 'utf8');
    assert.match(component, /staleTime: 0, gcTime: 0, retry: false/); assert.match(component, /!runtime \|\| viewKey === "unavailable"/);
    assert.doesNotMatch(component, /AsyncStorage|localStorage|persist/);
  });
  const files = [route, service, sourceFile, app + 'components/translation/SharedMemberTranslation.tsx', app + 'lib/messages/attachmentLabel.ts'];
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_CHAT_EXTRAS_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: files.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual source loader against a synthetic member-scoped database port and actual route guard/draft expressions. Not hosted RLS or full route acceptance.',
      'Service request choices, stored ordinary post/event shares and image/voice body captions only. Business/person names remain original; composer banners, service intro choices, tags/durations/reviews and synthetic/story/Q&A remain separate.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-chat-extras-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
