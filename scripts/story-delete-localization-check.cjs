const assert = require('node:assert/strict');
const { evaluate, loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/story-viewer.tsx';
const { node, source } = variableInitializer(file, 'handleDeleteStory');
const translations = {
  ...loadSource('rork-2026-main/expo/lib/i18n/soraniLegacy.generated.ts').soraniLegacyTranslations,
  ...loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations,
};
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture({ live = true, allowed = true, id = 'story-a', reject = false, locale = 'ckb' } = {}) {
  const calls = [], translated = [];
  const t = value => {
    translated.push(value);
    if (locale === 'en') return value;
    assert.equal(typeof translations[value], 'string', `Missing Sorani: ${value}`);
    assert.notEqual(translations[value], value);
    return translations[value];
  };
  const globals = {
    t, currentStory: id ? { id } : null, isLiveMode: live,
    canDeleteLiveStory: allowed, canDeleteLocalStory: allowed, liveCurrentUserId: 'owner-a',
    confirmAppAction: (...args) => calls.push(['confirm', ...args]),
    showAppAlert: (...args) => calls.push(['alert', ...args]),
    deleteLiveStory: async value => { calls.push(['live-delete', value]); if (reject) throw Error('offline'); },
    removeLocalStory: async (...args) => { calls.push(['local-delete', ...args]); if (reject) throw Error('disk'); return []; },
    queryClient: { setQueryData: (...args) => calls.push(['cache', ...args]), invalidateQueries: args => calls.push(['invalidate', args]) },
    queryKeys: { stories: { detail: id => ['story', id], live: ['stories'], localDetail: id => ['local', id], localDrafts: ['local'] } },
    goBackOrReplace: route => calls.push(['back', route]),
  };
  const handler = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'story-delete-callback.ts', { globals });
  return { handler, calls, translated };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Missing/deleted story pauses autoplay; loaded story still plays', () => {
    const { node, source } = variableInitializer(file, 'shouldPauseProgress');
    const state = { isHoldingStory: false, isReplyFocused: true, hasMissingStory: false, translationPausedStoryId: null, currentStory: { id: 'story-a' }, replyForeground: { active: true },
      isWaitingForRequestedStory: false, isReplyInputFocused: false, replyText: '', hasReplyRecipient: false, isReplyReady: true,
      isSendingReply: false, storyLikeQuery: { isError: false, isFetching: false }, isLiking: false };
    const paused = values => evaluate(`module.exports = ${node.getText(source)}`, 'story-progress.ts', { globals: { ...state, ...values } });
    assert.equal(paused({}), false);
    assert.equal(paused({ isReplyFocused: false }), true);
    assert.equal(paused({ hasMissingStory: true }), true);
    assert.equal(paused({ hasMissingStory: true, currentStory: undefined }), true);
    assert.equal(paused({ isWaitingForRequestedStory: true }), true);
    assert.equal(paused({ replyForeground: { active: false } }), true);
  });
  await test('Language changes refresh the callback', () => assert.match(node.arguments[1].getText(source), /\bt\b/));
  await test('Missing story does nothing', () => { const f = fixture({ id: null }); f.handler(); assert.equal(f.calls.length, 0); });
  for (const live of [true, false]) {
    await test(`${live ? 'Live' : 'Local'} ownership denial stays read-only and translated`, () => {
      const f = fixture({ live, allowed: false }); f.handler();
      assert.equal(f.calls.length, 1); assert.equal(f.calls[0][0], 'alert'); assert.equal(f.translated.length, 3);
      assert.equal(f.calls[0][3], translations.OK);
    });
    for (const locale of ['en', 'ckb']) await test(`${live ? 'Live' : 'Local'} ${locale} confirmation, cancel, success`, async () => {
      const f = fixture({ live, locale }); f.handler();
      assert.equal(f.calls.length, 1);
      const c = f.calls[0]; assert.equal(c[0], 'confirm');
      assert.equal(c[1], locale === 'en' ? 'Delete story?' : translations['Delete story?']);
      assert.equal(c[3], locale === 'en' ? 'Delete' : translations.Delete);
      assert.equal(c[5], locale === 'en' ? 'Cancel' : translations.Cancel);
      assert.equal(f.calls.some(row => row[0].endsWith('-delete')), false, 'Cancel must not mutate data');
      c[4](); await tick();
      assert.equal(f.calls.filter(row => row[0].endsWith('-delete')).length, 1);
      assert.equal(f.calls.find(row => row[0] === 'alert')[1], locale === 'en' ? 'Story deleted' : translations['Story deleted']);
      assert.equal(f.calls.find(row => row[0] === 'alert')[3], locale === 'en' ? 'OK' : translations.OK);
      assert.equal(f.calls.at(-1)[0], 'back');
      const deletion = f.calls.find(row => row[0].endsWith('-delete'));
      assert.equal(deletion[1], 'story-a'); if (!live) assert.equal(deletion[2], 'owner-a');
    });
    await test(`${live ? 'Live' : 'Local'} failure translates without success/navigation/cache`, async () => {
      const f = fixture({ live, reject: true }); f.handler(); f.calls[0][4](); await tick();
      assert.equal(f.calls.find(row => row[0] === 'alert')[1], translations['Could not delete story']);
      assert.equal(f.calls.find(row => row[0] === 'alert')[3], translations.OK);
      assert.equal(f.calls.some(row => ['cache', 'invalidate', 'back'].includes(row[0])), false);
    });
  }
  const alertsFile = 'rork-2026-main/expo/lib/ui/alerts.ts';
  function alertsFixture(os) {
    const native = [], browser = [];
    const api = loadSource(alertsFile, {
      imports: { 'react-native': { Platform: { OS: os }, Alert: { alert: (...args) => native.push(args) } }, '@/lib/i18n': { translateTextNode: value => value } },
      globals: { alert: value => browser.push(value), confirm: value => { browser.push(value); return false; } },
    });
    return { ...api, native, browser };
  }
  for (const os of ['android', 'ios']) {
    for (const label of ['OK', translations.OK]) await test(`${os} receives the explicit acknowledgement label: ${label}`, () => {
      const f = alertsFixture(os); f.showAppAlert('Title', 'Message', label);
      assert.deepEqual(JSON.parse(JSON.stringify(f.native)), [['Title', 'Message', [{ text: label }]]]);
      assert.equal(f.browser.length, 0);
    });
    await test(`${os} existing callers retain the platform default`, () => {
      const f = alertsFixture(os); f.showAppAlert('Title', 'Message');
      assert.deepEqual(f.native, [['Title', 'Message']]);
    });
    await test(`${os} destructive confirmation remains explicit and cancellable`, () => {
      const f = alertsFixture(os); let confirmed = 0;
      f.confirmAppAction('Title', 'Message', translations.Delete, () => confirmed++, translations.Cancel);
      const buttons = f.native[0][2]; assert.equal(buttons.length, 2);
      assert.equal(buttons[0].text, translations.Cancel); assert.equal(buttons[0].style, 'cancel');
      assert.equal(buttons[1].text, translations.Delete); assert.equal(buttons[1].style, 'destructive');
      assert.equal(confirmed, 0); buttons[1].onPress(); assert.equal(confirmed, 1);
    });
  }
  await test('Web alert host receives the explicit acknowledgement label', () => {
    const f = alertsFixture('web'), events = [];
    const unsubscribe = f.subscribeAppAlerts(request => events.push(request));
    f.showAppAlert('Title', 'Message', translations.OK);
    assert.equal(events.length, 1); assert.equal(events[0].kind, 'alert');
    assert.equal(events[0].confirmLabel, translations.OK);
    assert.equal(f.native.length, 0); assert.equal(f.browser.length, 0);
    unsubscribe();
    f.showAppAlert('Fallback', 'Message', translations.OK);
    assert.deepEqual(f.browser, ['Fallback\n\nMessage']);
  });
  await test('Web default and confirmation labels keep their existing behavior', () => {
    const f = alertsFixture('web'), events = [];
    f.subscribeAppAlerts(request => events.push(request));
    f.showAppAlert('Title', 'Message'); assert.equal(events[0].confirmLabel, undefined);
    let confirmed = 0;
    f.confirmAppAction('Confirm', 'Message', translations.Delete, () => confirmed++, translations.Cancel);
    assert.equal(events[1].kind, 'confirm'); assert.equal(events[1].confirmLabel, translations.Delete);
    assert.equal(events[1].cancelLabel, translations.Cancel); assert.equal(confirmed, 0);
    events[1].onConfirm(); assert.equal(confirmed, 1);
  });
  const passed = results.filter(row => row.status === 'PASS').length;
  console.log(JSON.stringify({ status: passed === results.length ? 'PASS' : 'FAIL', total: results.length, passed, results }, null, 2));
  if (passed !== results.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
