const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', route = app + 'app/(tabs)/messages/chat.tsx';
const source = ts.createSourceFile(route, fs.readFileSync(route, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [], check = (name, run) => { run(); results.push({ name, status: 'PASS' }); };
const fn = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source);
const helpers = evaluate(['serviceConversationPrompt', 'sharedPostBannerLabel'].map(name => 'export ' + fn(name)).join('\n'), route);
const init = (name, globals) => { const found = variableInitializer(route, name); return evaluate('export const value=' + found.node.getText(found.source), route, { globals }).value; };
const same = (a, b) => Boolean(a && b && a === b);
const hidden = (id, a, b) => [...a, ...b].includes(id);
const base = { liveCurrentUserId: uid(1), authUserId: uid(1), isLiveMode: true, isSyntheticConversation: false,
  isMessageCurrent: () => true, isCurrentUserLoading: false, isCurrentUserError: false, preferencesQuery: { isSuccess: true }, isSameLiveUserId: same };
check('Context requires the exact signed-in ordinary member, never demo/synthetic/foreign identity', () => {
  assert.equal(init('chatContextTranslation', base).eligible, true);
  for (const patch of [{ authUserId: uid(99) }, { authUserId: '' }, { isLiveMode: false }, { isSyntheticConversation: true }])
    assert.equal(init('chatContextTranslation', { ...base, ...patch }).eligible, false);
});
check('Current conversation, current user and successful non-fetching safety preferences are mandatory', () => {
  assert.equal(init('chatContextTranslation', base).isAccessible(), true);
  for (const patch of [{ isMessageCurrent: () => false }, { isCurrentUserLoading: true }, { isCurrentUserError: true },
    { preferencesQuery: { isSuccess: false } }, { preferencesQuery: { isSuccess: true, isFetching: true } }])
    assert.equal(init('chatContextTranslation', { ...base, ...patch }).isAccessible(), false);
});
const provider = { id: uid(2), ownerId: uid(3), verified: true, listingStatus: 'active', translationSource: { id: uid(2), ownerId: uid(3) } };
const serviceBase = { chatContextTranslation: init('chatContextTranslation', base), isServiceConversation: true, serviceRecipient: provider,
  liveRecipientId: uid(3), liveServiceProviderQuery: {}, serviceProvidersQuery: { isSuccess: true, data: [provider] },
  hiddenProfileIds: [], blockedProfileIds: [], isProfileHiddenOrBlocked: hidden, isSameLiveUserId: same };
check('Service introduction requires approved active provenance and the actual conversation owner', () => {
  assert.equal(init('serviceIntroTranslation', serviceBase).eligible, true);
  for (const patch of [{ isServiceConversation: false }, { liveRecipientId: uid(99) }, { serviceRecipient: undefined },
    ...[{ isSynthetic: true }, { verified: false }, { listingStatus: 'expired' }, { translationSource: undefined },
      { translationSource: { id: uid(99), ownerId: uid(3) } }, { translationSource: { id: uid(2), ownerId: uid(99) } }].map(p => ({ serviceRecipient: { ...provider, ...p } }))])
    assert.equal(init('serviceIntroTranslation', { ...serviceBase, ...patch }).eligible, false);
});
check('Source equality, query success and owner visibility reject stale list and detail objects', () => {
  assert.equal(init('serviceIntroTranslation', serviceBase).isAccessible(), true);
  assert.equal(init('serviceIntroTranslation', { ...serviceBase, liveServiceProviderQuery: { data: provider, isSuccess: true } }).isAccessible(), true);
  for (const patch of [{ serviceProvidersQuery: { isSuccess: true, data: [{ ...provider }] } }, { serviceProvidersQuery: { isSuccess: false } },
    { serviceProvidersQuery: { isSuccess: true, isFetching: true, data: [provider] } }, { liveServiceProviderQuery: { data: provider, isSuccess: false } },
    { liveServiceProviderQuery: { data: provider, isSuccess: true, isFetching: true } }, { hiddenProfileIds: [uid(3)] }, { blockedProfileIds: [uid(3)] },
    { chatContextTranslation: { ...serviceBase.chatContextTranslation, isAccessible: () => false } }])
    assert.equal(init('serviceIntroTranslation', { ...serviceBase, ...patch }).isAccessible(), false);
});
function elements(name) {
  const found = []; function visit(n) { if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(source) === name) found.push(n); ts.forEachChild(n, visit); }
  visit(source); return found;
}
const attributes = node => Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(p => [p.name.getText(source), p.initializer?.getText(source)]));
const binding = elements('MemberTranslationField').map(attributes).find(p => p.parentId === '{provider.id}');
const expression = (text, globals) => evaluate('export const value=' + text.slice(1, -1), route, { globals }).value;
check('Actual service choice binds offering.name or service.title with exact provider parent and original', () => {
  assert.equal(binding.original, '{service.name}'); assert.equal(binding.parentId, '{provider.id}');
  for (const [kind, field] of [['service-offering', 'name'], ['service', 'title']]) {
    const globals = { translation: { eligible: true }, provider, service: { name: 'Member text', translationSource: { kind, field, id: uid(10), providerId: uid(2) } } };
    assert.equal(expression(binding.eligible, globals), true); assert.equal(expression(binding.kind, globals), kind);
    assert.equal(expression(binding.field, globals), field); assert.equal(expression(binding.id, globals), uid(10));
  }
  for (const service of [{}, { translationSource: { providerId: uid(99) } }]) assert.equal(expression(binding.eligible, { translation: { eligible: true }, provider, service }), false);
});
const banner = elements('SharedContextBanner').map(attributes).find(p => p.testID === '"chat-shared-event-open"');
const bannerBase = { chatContextTranslation: init('chatContextTranslation', base), sharedEventId: uid(12), composerContextKey: 'draft-one', liveRecipientId: uid(3),
  shouldShowOneTimeSharedContext: true, canShowSharedEvent: true, hiddenProfileIds: [], blockedProfileIds: [], isProfileHiddenOrBlocked: hidden };
check('Actual unsent event binding is tied to composer context/recipient and stops on consumed/dismissed context', () => {
  const get = patch => expression(banner.translation, { ...bannerBase, ...patch });
  assert.equal(get({}).kind, 'event'); assert.equal(get({}).id, uid(12)); assert.equal(get({}).isAccessible(), true);
  for (const patch of [{ shouldShowOneTimeSharedContext: false }, { canShowSharedEvent: false },
    { chatContextTranslation: { ...bannerBase.chatContextTranslation, isAccessible: () => false } }]) assert.equal(get(patch).isAccessible(), false);
  assert.notEqual(get({ composerContextKey: 'draft-two' }).scopeId, get({}).scopeId);
  assert.notEqual(get({ liveRecipientId: uid(99) }).scopeId, get({}).scopeId);
  assert.equal(get({ hiddenProfileIds: [uid(4)] }).isOwnerAccessible(uid(4)), false);
  assert.equal(get({ blockedProfileIds: [uid(4)] }).isOwnerAccessible(uid(4)), false);
});
check('Unsent event uses exact-full-field matching; existing stored-preview consumers keep their 300-code-point contract', () => {
  const { matchesSharedTranslation } = loadSource(app + 'lib/translation/sharedTranslationSource.ts', { imports: { '@/lib/api/publicationAccount': {} } });
  const row = { kind: 'event', id: uid(12), memberId: uid(1), original: '\u{1f600}'.repeat(310) };
  assert.equal(matchesSharedTranslation(row, 'event', uid(12), uid(1), row.original, 'exact'), true);
  assert.equal(matchesSharedTranslation(row, 'event', uid(12), uid(1), Array.from(row.original).slice(0, 300).join(''), 'exact'), false);
  assert.equal(matchesSharedTranslation(row, 'event', uid(12), uid(1), Array.from(row.original).slice(0, 300).join('')), true);
  assert.equal(matchesSharedTranslation(row, 'event', uid(12), uid(1), row.original), false);
  assert.match(fn('SharedContextBanner'), /previewMode="exact"/);
});
const calls = [], t = (s, params) => { calls.push(s); return (s === 'Shared post' ? 'UI:Shared post' : s).replace(/\{\{(\w+)\}\}/g, (_, k) => params[k]); };
check('Service prompt localizes the template before interpolation, preserving business/name/price even on dictionary collisions', () => {
  const service = { name: 'Flexible', price: 'Free' }, p = { businessName: 'Daily' };
  assert.equal(helpers.serviceConversationPrompt(p, service, t), 'Hi Daily, I want to ask about Flexible (Free).');
  assert.equal(helpers.serviceConversationPrompt(p, { ...service, price: '' }, t), 'Hi Daily, I want to ask about Flexible.');
  assert.equal(helpers.serviceConversationPrompt(p, undefined, t), 'Hi Daily, I want to ask about your services.');
  for (const value of ['Daily', 'Flexible', 'Free']) assert.ok(!calls.includes(value));
  assert.match(fn('ServiceConversationIntro'), /onPrompt\(serviceConversationPrompt\(provider, service, t\)\)/);
});
check('Post banner localizes only the existing attribution template, leaving names and unknown copied titles intact', () => {
  assert.equal(helpers.sharedPostBannerLabel("Flexible's post", t), "Flexible's post");
  assert.equal(helpers.sharedPostBannerLabel('Shared post', t), 'UI:Shared post');
  assert.equal(helpers.sharedPostBannerLabel('Unrecognized member title', t), 'Unrecognized member title');
  assert.ok(calls.includes("{{name}}'s post")); assert.ok(!calls.includes('Flexible'));
  assert.match(fs.readFileSync(app + 'components/PostCard.tsx', 'utf8'), /sharedPostName: `\$\{post.userName\}'s post`/);
});
check('Business and personal share banners have no member-translation controls; stored payload remains raw', () => {
  for (const p of elements('SharedContextBanner').map(attributes).filter(p => p.testID !== '"chat-shared-event-open"')) assert.equal(p.translation, undefined);
  const payload = variableInitializer(route, 'outboundSharedContext').node.getText(source);
  assert.match(payload, /sharedPostName: hasConsumedComposerContext \? undefined : resolvedSharedPostName/);
  assert.match(payload, /sharedEventName: hasConsumedComposerContext \? undefined : resolvedSharedEventName/);
  assert.doesNotMatch(payload, /translated|BannerLabel|\bt\(/);
});
check('Shipping switches remain off; no automatic draft translation or persistence is introduced', () => {
  assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
  assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  assert.doesNotMatch(fn('ServiceConversationIntro') + fn('SharedContextBanner'), /fetch\(|AsyncStorage|localStorage|useEffect/);
});
const files = [route, app + 'components/translation/SharedMemberTranslation.tsx', app + 'lib/translation/sharedTranslationSource.ts'];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_CHAT_CONTEXT_BINDINGS_PASS', passedGroups: results.length, results,
  sourceFiles: files.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
  limits: ['Actual route expressions and helpers with synthetic identities, not hosted RLS, native or full logged-in route acceptance.',
    'Service introduction choices and unsent event-title banners only; post attribution is UI copy. Reviews/tags/durations and synthetic/story/Q&A remain separate.'] };
if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-chat-context-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt, null, 2));
