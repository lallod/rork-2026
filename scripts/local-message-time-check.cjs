const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { fixture } = require('./local-message-project-check.cjs');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const app = 'rork-2026-main/expo/';
const chat = app + 'app/(tabs)/messages/chat.tsx';
const iso = '2026-09-27T12:23:45.678Z';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function creator() {
  const source = ts.createSourceFile(chat, fs.readFileSync(chat, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let fn;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'createLocalMessage') fn = node; ts.forEachChild(node, visit); }; visit(source);
  let next = 0;
  return evaluate(fn.getText(source) + '\nmodule.exports = createLocalMessage', 'creator.ts', { globals: { Crypto: { randomUUID: () => String(++next) }, Date: class extends Date { constructor(value = iso) { super(value); } } } });
}
async function formatting(fallback) {
  const imports = {};
  for (const name of ['intl-datetimeformat', 'intl-numberformat']) imports[`@formatjs/${name}`] = await import(pathToFileURL(path.resolve(app, `node_modules/@formatjs/${name}/index.js`)));
  for (const name of ['ckb-date', 'ckb-number', 'time-zones']) imports[`./format-data/${name}.json`] = { default: require(path.resolve(app, `lib/i18n/format-data/${name}.json`)) };
  function DateTimeFormat(...args) { return new Intl.DateTimeFormat(...args); }
  DateTimeFormat.supportedLocalesOf = (locales, options) => fallback ? [] : Intl.DateTimeFormat.supportedLocalesOf(locales, options);
  const formatters = loadSource(app + 'lib/i18n/formatters.ts', { imports, globals: { Intl: { DateTimeFormat, NumberFormat: Intl.NumberFormat } } });
  return loadSource(app + 'lib/i18n/index.ts', { imports: { './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } }, '@/lib/i18n/formatters': formatters, '@/lib/i18n/soraniLegacy.generated': { soraniLegacyTranslations: {} }, '@/lib/i18n/soraniManual': { soraniManualTranslations: {} }, '@/lib/i18n/soraniDynamic': { translateSoraniDynamic: () => undefined } }, globals: { Date } });
}
async function main() {
  const originalTZ = process.env.TZ;
  try {
    for (const fallback of [false, true]) {
      const i18n = await formatting(fallback), helper = loadSource(app + 'lib/messages/messageTime.ts', { imports: { '@/lib/i18n': i18n } });
      for (const zone of ['Europe/Oslo', 'Asia/Baghdad', 'America/New_York']) {
        process.env.TZ = zone;
        for (const value of [iso, '2026-03-29T00:59:00.000Z', '2026-03-29T01:01:00.000Z', '2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']) {
          for (const language of ['en', 'ckb']) await test(`UTC display ${value} ${zone} ${language} fallback=${fallback}`, () => {
            i18n.setActiveLanguage(language === 'en' ? 'ckb' : 'en');
            const expected = i18n.formatAppTime(new Date(value), { hour: 'numeric', minute: '2-digit' }, language);
            assert.equal(helper.formatStoredMessageTime(value, language), expected);
            assert.doesNotMatch(expected, /T\d\d:.*Z$/); if (language === 'ckb') assert.match(expected, /[\u0660-\u0669]/);
          });
        }
      }
    }
  } finally { originalTZ === undefined ? delete process.env.TZ : process.env.TZ = originalTZ; }
  const untouched = loadSource(app + 'lib/messages/messageTime.ts', { imports: { '@/lib/i18n': { formatAppTime: () => { throw new Error('Must not format ambiguous old data'); } } } });
  for (const value of ['', '12:23', '12:23 PM', '١٢:٢٣', '۱۲:۲۳', 'Yesterday', '1', '09/10/2026', '2026-02-30T12:23:45.678Z', '2026-09-27T12:23:45', '2026-09-27', '2026-09-27T12:23:45.678+02:00']) await test('Preserve noncanonical/legacy bytes: ' + value, () => { assert.equal(untouched.formatStoredMessageTime(value, 'ckb'), value); });
  for (const [a, b, same] of [[iso, '2026-09-27T12:23:00.000Z', true], [iso, '2026-09-27T12:24:00.000Z', false], [iso, '2026-09-28T12:23:45.678Z', false], ['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z', false], ['12:23', '12:23', true], [iso, '12:23', false], ['١٢:٢٣', '12:23', false]]) await test('Grouping retains actual minute identity: ' + a + ' / ' + b, () => { assert.equal(untouched.isSameMessageMinute(a, b), same); });
  for (const type of ['text', 'image', 'voice', 'gif']) await test('Chat creator stores UTC once for ' + type, () => { const row = creator()('Message', type, { sharedPostId: 'post' }, 'asset'); assert.equal(row.timestamp, iso); assert.equal(row.type, type); assert.equal(row.sharedPostId, 'post'); });
  await test('Inbox recalculates time using explicit language without mutating stored messages', () => {
    const { node, source } = variableInitializer(app + 'app/(tabs)/messages/index.tsx', 'localConversations');
    const row = { id: 'm', senderId: 'peer', text: 'Message', timestamp: iso, type: 'text', read: true }, before = JSON.stringify(row);
    for (const language of ['en', 'ckb']) {
      const globals = { useMemo: run => run(), profiles: [], liveCurrentUserId: 'owner', language, timeZone: undefined, localConversationsQuery: { data: [{ recipientId: 'peer', messages: [row] }] }, isSameLiveUserId: (a, b) => a === b,
        formatStoredMessageTime: (value, lang) => { assert.equal(value, iso); assert.equal(lang, language); return lang + '-time'; } };
      const result = evaluate('module.exports = ' + node.getText(source), 'inbox.ts', { globals }); assert.equal(result[0].lastMessageTime, language + '-time');
    }
    assert.equal(JSON.stringify(row), before); assert.match(node.getText(source), /\[language,/);
  });
  await test('Bubble rendering reacts to language and uses the display helper', () => {
    const { node, source } = variableInitializer(chat, 'renderMessage'); const text = node.getText(source);
    assert.match(text, /formatStoredMessageTime\(item.timestamp, language, timeZone\)/); assert.match(text, /\}, \[[^\]]*language/); assert.match(text, /isSameMessageMinute\(prevMsg.timestamp, item.timestamp\)/);
  });
  await test('Manual retry after restart retains original UTC time and identity', async () => {
    const f = fixture(), create = creator(), first = await f.attempts.prepare('owner', 'peer', create('Original'));
    await f.threads.appendLocalChatMessage('owner', 'peer', first);
    const again = fixture(f.memory), retry = await again.attempts.prepare('owner', 'peer', { ...create('Original'), id: 'later-id', timestamp: '2026-10-01T02:00:00.000Z' });
    assert.equal(retry.id, first.id); assert.equal(retry.timestamp, iso); await again.threads.appendLocalChatMessage('owner', 'peer', retry);
    const history = await again.threads.fetchLocalChatMessages('owner', 'peer'); assert.equal(history.length, 1); assert.equal(history[0].timestamp, iso);
  });
  await test('New request acceptance persists UTC before delivery and retry preserves it', async () => {
    const f = fixture(); f.seedRequest(); let fail = true; f.state.hook = phase => { if (phase === 'ack' && fail) { fail = false; throw new Error('ack lost'); } };
    const request = { id: 'request', requesterId: 'peer', name: 'Member', avatar: '', message: 'Private request', time: '1h' };
    await assert.rejects(f.requests.resolveLocalMessageRequest('owner', request, 'accept', () => true));
    const prepared = JSON.parse(f.memory.get(f.key('requests'))).requests[0].resolution.message; assert.equal(new Date(prepared.timestamp).toISOString(), prepared.timestamp);
    const again = fixture(f.memory); await again.requests.resolveLocalMessageRequest('owner', request, 'accept', () => true);
    assert.equal((await again.threads.fetchLocalChatMessages('owner', 'peer'))[0].timestamp, prepared.timestamp);
  });
  await test('New story reply persists UTC and uncertain delivery retry keeps it', async () => {
    const f = storyReplyFixture(), saved = await f.draft('local'); f.state.step = () => { throw new Error('uncertain'); };
    await assert.rejects(f.send(saved)); const original = f.state.sends[0]; assert.equal(new Date(original.timestamp).toISOString(), original.timestamp);
    f.state.step = null; await f.send(saved); assert.equal(f.state.sends[1].timestamp, original.timestamp); assert.equal(f.state.sends[1].id, original.id);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  const status = results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL'; console.log(JSON.stringify({ status, checks: results.length, results }, null, 2)); process.exitCode = status === 'PASS' ? 0 : 1;
}
module.exports = { formatting };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
