const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');

const app = process.argv[2] || 'rork-2026-main/expo';
const legacy = loadSource(path.join(app, 'lib/i18n/soraniLegacy.generated.ts'));
const manual = loadSource(path.join(app, 'lib/i18n/soraniManual.ts'));
const dynamic = loadSource(path.join(app, 'lib/i18n/soraniDynamic.ts'), {
  imports: { './soraniLegacy.generated': legacy, './soraniManual': manual },
});
const i18n = loadSource(path.join(app, 'lib/i18n/index.ts'), { imports: {
  '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual,
  '@/lib/i18n/soraniDynamic': dynamic, '@/lib/i18n/formatters': {},
  './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
} });
const file = path.join(app, 'app/report.tsx');
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function elements(tag) {
  const nodes = [];
  function visit(node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === tag) nodes.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return nodes;
}
function attribute(node, name) {
  const item = node.attributes.properties.find(item => ts.isJsxAttribute(item) && item.name.getText(source) === name);
  assert(item?.initializer, `${name} missing`);
  return ts.isJsxExpression(item.initializer) ? item.initializer.expression.getText(source) : item.initializer.getText(source);
}
function expression(text, globals = {}) {
  return evaluate(`module.exports = (${text});`, 'event-display-test.tsx', { globals });
}
const results = [];
function check(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
const title = 'AI test: Newroz / 2026';
for (const prefix of ['Open event description for', 'Open event information for', 'Open event image for', 'Open event details for', 'Open event']) {
  const input = `${prefix} ${title}`;
  check(`Sorani event label preserves title without untranslated UI: ${prefix}`, () => {
    const translated = i18n.translate(input, undefined, 'ckb');
    assert(translated.includes(title));
    assert.match(translated, /[\u0600-\u06ff]/);
    assert(!/[A-Za-z]/.test(translated.replace(title, '')));
  });
  check(`English event label unchanged: ${prefix}`, () => assert.equal(i18n.translate(input, undefined, 'en'), input));
}
for (const os of ['android', 'ios', 'web']) check(`Report keyboard avoidance: ${os}`, () => {
  const frame = elements('KeyboardAvoidingFrame'); assert.equal(frame.length, 1);
  assert.equal(expression(attribute(frame[0], 'behavior'), { Platform: { OS: os } }), os === 'android' ? 'padding' : undefined);
});
check('Report retains handled keyboard taps and drag dismissal', () => {
  const scroll = elements('ScrollView'); assert.equal(scroll.length, 1);
  assert.equal(expression(attribute(scroll[0], 'keyboardShouldPersistTaps')), 'handled');
  assert.equal(expression(attribute(scroll[0], 'keyboardDismissMode')), 'on-drag');
});
check('Report back and close both retain draft-safe closeReport handler', () => {
  const buttons = elements('TouchableOpacity');
  for (const id of ['report-back', 'report-close']) {
    const button = buttons.find(node => {
      try { return expression(attribute(node, 'testID')) === id; } catch { return false; }
    });
    assert(button, id); assert.equal(attribute(button, 'onPress'), 'closeReport');
    assert.equal(expression(attribute(button, 'accessibilityRole')), 'button');
  }
  const back = buttons.find(node => { try { return expression(attribute(node, 'testID')) === 'report-back'; } catch { return false; } });
  assert.equal(expression(attribute(back, 'accessibilityLabel')), 'Go back');
  assert.match(i18n.translate('Go back', undefined, 'ckb'), /[\u0600-\u06ff]/);
  const screen = elements('Stack.Screen'); assert.equal(screen.length, 1);
  assert.match(attribute(screen[0], 'options'), /headerLeft:\s*\(\)\s*=>/);
  assert.equal(elements('BackIcon').length, 1);
});
check('Report header touch target remains at least 44 by 44', () => {
  let definition;
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'styles') definition = node.initializer; ts.forEachChild(node, visit); }
  visit(source); assert(definition);
  const styles = expression(definition.getText(source), { StyleSheet: { create: value => value, hairlineWidth: 1 } });
  assert(styles.closeButton.width >= 44 && styles.closeButton.height >= 44);
});
const eventFile = path.join(app, 'app/create-event.tsx');
const eventSource = ts.createSourceFile(eventFile, fs.readFileSync(eventFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const eventAlerts = [];
function visitEvent(node) {
  if (ts.isCallExpression(node) && node.expression.getText(eventSource) === 'showAppAlert') eventAlerts.push(node);
  ts.forEachChild(node, visitEvent);
}
visitEvent(eventSource);
check('Event form uses the active language for all native alert titles and messages', () => {
  const form = eventSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'CreateEventForm');
  assert(form); assert.match(form.getText(eventSource), /const \{ t \} = useLanguage\(\)/);
  assert.equal(eventAlerts.length, 12);
  for (const alert of eventAlerts) {
    assert.equal(alert.arguments.length, 2);
    for (const argument of alert.arguments) {
      assert(ts.isCallExpression(argument)); assert.equal(argument.expression.getText(eventSource), 't');
    }
  }
});
for (const [index, alert] of eventAlerts.entries()) for (const language of ['en', 'ckb']) {
  check(`Native event alert ${index + 1}: ${language} title and body`, () => {
    const calls = [], inputs = [];
    expression(alert.getText(eventSource), {
      showAppAlert: (...args) => calls.push(args), MAX_EVENT_CAPACITY: 10000,
      formatAppNumber: value => new Intl.NumberFormat(language).format(value),
      t: value => { inputs.push(value); return i18n.translate(value, undefined, language); },
    });
    assert.equal(calls.length, 1); assert.equal(inputs.length, 2);
    for (const [argument, result] of calls[0].entries()) {
      if (language === 'en') assert.equal(result, inputs[argument]);
      else { assert.match(result, /[\u0600-\u06ff]/); assert(!/[A-Za-z]/.test(result), result); }
    }
  });
}
for (const maximum of ['10,000', '10000', '\u0661\u0660\u066c\u0660\u0660\u0660', '\u06f1\u06f0\u066c\u06f0\u06f0\u06f0']) {
  check(`Sorani event capacity preserves localized maximum: ${maximum}`, () => {
    const result = i18n.translate(`Enter a capacity between 1 and ${maximum}.`, undefined, 'ckb');
    assert(result.includes(maximum)); assert(!/[A-Za-z]/.test(result));
  });
}
console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results, nativeAcceptance: false }));
if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
