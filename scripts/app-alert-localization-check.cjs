const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts');
const manual = loadSource(app + 'lib/i18n/soraniManual.ts');
const dynamic = loadSource(app + 'lib/i18n/soraniDynamic.ts', {
  imports: { './soraniLegacy.generated': legacy, './soraniManual': manual },
});
const i18n = loadSource(app + 'lib/i18n/index.ts', { imports: {
  '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual,
  '@/lib/i18n/soraniDynamic': dynamic, '@/lib/i18n/formatters': {},
  './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
} });
const catalog = { ...legacy.soraniLegacyTranslations, ...manual.soraniManualTranslations };
const title = 'Start profile over?';
const message = 'This clears the editable profile draft on this screen, including photos, bios, interests, Kurdish details, and dating answers. Your name, birthday, gender, account, matches, messages, posts, and services stay unchanged. Nothing is saved until you complete the profile and press Save.';
const results = [];
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function fixture(os) {
  const native = [], browser = [];
  let consent = false;
  const api = loadSource(app + 'lib/ui/alerts.ts', { imports: {
    'react-native': { Platform: { OS: os }, Alert: { alert: (...args) => native.push(args) } },
    '@/lib/i18n': i18n,
  }, globals: {
    alert: text => browser.push(text),
    confirm: text => { browser.push(text); return consent; },
  } });
  return { ...api, native, browser, consent(value) { consent = value; } };
}
const expected = (value, language) => language === 'en' ? value : catalog[value === title ? 'Start profile over' : value];
for (const os of ['android', 'ios']) {
  for (const language of ['en', 'ckb']) {
    test(`${os}/${language}: full reset confirmation and both buttons; cancel cannot confirm`, () => {
      i18n.setActiveLanguage(language); const f = fixture(os); let confirmed = 0;
      f.confirmAppAction(title, message, 'Start Over', () => confirmed++);
      const [actualTitle, actualMessage, buttons] = f.native[0];
      assert.equal(actualTitle, expected(title, language)); assert.equal(actualMessage, expected(message, language));
      assert.equal(buttons[0].text, expected('Cancel', language)); assert.equal(buttons[0].style, 'cancel');
      assert.equal(buttons[0].onPress, undefined); assert.equal(confirmed, 0);
      assert.equal(buttons[1].text, expected('Start Over', language)); assert.equal(buttons[1].style, 'destructive');
      buttons[1].onPress(); assert.equal(confirmed, 1); assert.equal(f.browser.length, 0);
    });
    test(`${os}/${language}: alert text and explicit acknowledgement`, () => {
      i18n.setActiveLanguage(language); const f = fixture(os); f.showAppAlert(title, message, 'OK');
      const [a, b, buttons] = f.native[0]; assert.equal(a, expected(title, language)); assert.equal(b, expected(message, language));
      assert.equal(buttons[0].text, expected('OK', language));
    });
  }
  test(`${os}: language is read at call time, not captured at module load`, () => {
    i18n.setActiveLanguage('en'); const f = fixture(os);
    i18n.setActiveLanguage('ckb'); f.confirmAppAction(title, message, 'Start Over', () => {});
    i18n.setActiveLanguage('en'); f.confirmAppAction(title, message, 'Start Over', () => {});
    assert.equal(f.native[0][0], expected(title, 'ckb')); assert.equal(f.native[1][0], title);
  });
  test(`${os}: already translated strings are unchanged`, () => {
    i18n.setActiveLanguage('ckb'); const f = fixture(os);
    f.confirmAppAction(catalog['Start profile over'], catalog[message], catalog['Start Over'], () => {}, catalog.Cancel);
    assert.equal(f.native[0][0], catalog['Start profile over']); assert.equal(f.native[0][1], catalog[message]);
    assert.equal(f.native[0][2][0].text, catalog.Cancel); assert.equal(f.native[0][2][1].text, catalog['Start Over']);
  });
  test(`${os}: optional message and existing platform-default acknowledgement stay optional`, () => {
    i18n.setActiveLanguage('ckb'); const f = fixture(os); f.showAppAlert(title);
    assert.equal(f.native[0][0], catalog['Start profile over']); assert.equal(f.native[0][1], undefined);
    assert.equal(f.native[0].length, 2);
  });
}
for (const language of ['en', 'ckb']) {
  test(`web/${language}: subscribed host gets translated fields and unchanged callback`, () => {
    i18n.setActiveLanguage(language); const f = fixture('web'), events = []; let confirmed = 0;
    const callback = () => confirmed++, unsubscribe = f.subscribeAppAlerts(request => events.push(request));
    f.confirmAppAction(title, message, 'Start Over', callback);
    assert.equal(events[0].title, expected(title, language)); assert.equal(events[0].message, expected(message, language));
    assert.equal(events[0].confirmLabel, expected('Start Over', language)); assert.equal(events[0].cancelLabel, expected('Cancel', language));
    assert.equal(events[0].onConfirm, callback); assert.equal(confirmed, 0); events[0].onConfirm(); assert.equal(confirmed, 1);
    f.showAppAlert(title, message, 'OK'); assert.equal(events[1].title, expected(title, language));
    assert.equal(events[1].message, expected(message, language)); assert.equal(events[1].confirmLabel, expected('OK', language));
    assert(events[1].id > events[0].id); assert.equal(f.native.length, 0); assert.equal(f.browser.length, 0); unsubscribe();
    f.showAppAlert(title); assert.equal(events.length, 2); assert.equal(f.browser[0], expected(title, language));
  });
  test(`web/${language}: fallback localizes text and calls action only on explicit confirmation`, () => {
    i18n.setActiveLanguage(language); const f = fixture('web'); let confirmed = 0;
    f.confirmAppAction(title, message, 'Start Over', () => confirmed++); assert.equal(confirmed, 0);
    assert.equal(f.browser[0], `${expected(title, language)}\n\n${expected(message, language)}`);
    f.consent(true); f.confirmAppAction(title, message, 'Start Over', () => confirmed++); assert.equal(confirmed, 1);
    f.showAppAlert(title, message); assert.equal(f.browser[2], f.browser[0]); assert.equal(f.native.length, 0);
  });
}
test('Unknown text and explicit empty labels are preserved', () => {
  i18n.setActiveLanguage('ckb'); const f = fixture('android');
  f.showAppAlert('QA 9b7a isolated', '', ''); assert.equal(f.native[0][0], 'QA 9b7a isolated');
  assert.equal(f.native[0][1], ''); assert.equal(f.native[0][2][0].text, '');
});
i18n.setActiveLanguage('en');
const passed = results.filter(row => row.status === 'PASS').length;
console.log(JSON.stringify({ status: passed === results.length ? 'PASS' : 'FAIL', total: results.length, passed, results }, null, 2));
if (passed !== results.length) process.exitCode = 1;
