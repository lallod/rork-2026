const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const app = process.argv[2] || 'rork-2026-main/expo/';
const legacy = loadSource(path.join(app, 'lib/i18n/soraniLegacy.generated.ts'));
const manual = loadSource(path.join(app, 'lib/i18n/soraniManual.ts'));
const dynamic = loadSource(path.join(app, 'lib/i18n/soraniDynamic.ts'), { imports: { './soraniLegacy.generated': legacy, './soraniManual': manual } });
const i18n = loadSource(path.join(app, 'lib/i18n/index.ts'), { imports: {
  '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual,
  '@/lib/i18n/soraniDynamic': dynamic, '@/lib/i18n/formatters': {},
  './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
} });
function styles(file) {
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let definition;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'styles') definition = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(ast); assert(definition);
  return vm.runInNewContext(ts.transpileModule(`(${definition.getText(ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
    { StyleSheet: { create: value => value, hairlineWidth: 1 }, Platform: { OS: 'android' }, WEB_TEXT_INPUT_RESET: {} });
}
let passed = 0;
const failures = [];
function check(name, run) { try { run(); passed++; } catch (error) { failures.push({ name, detail: error.message }); } }
const reasons = ['Fake profile or impersonation', 'Harassment or hate', 'Scam or money request', 'Underage user', 'Other safety concern'];
for (const source of reasons) {
  check(`Sorani static report label: ${source}`, () => {
    const result = i18n.translateStatic(source, undefined, 'ckb');
    assert.notEqual(result, source); assert.match(result, /[\u0600-\u06ff]/); assert(!/[A-Za-z]/.test(result));
    assert.equal(i18n.translateTextNode(source, 'ckb'), result);
  });
  check(`Accessible report label: ${source}`, () => {
    const result = i18n.translate(`Report reason ${source}`, undefined, 'ckb');
    assert.match(result, /[\u0600-\u06ff]/); assert(!/[A-Za-z]/.test(result));
  });
  check(`English report label unchanged: ${source}`, () => assert.equal(i18n.translate(source, undefined, 'en'), source));
}
const settingsFile = path.join(app, 'app/settings-detail.tsx'), settings = styles(settingsFile);
check('Notification label wraps inside remaining row width', () => {
  assert.equal(settings.toggleLabel.flex, 1); assert.equal(settings.toggleLabel.minWidth, 0);
  assert(settings.toggleLabel.paddingEnd >= 8);
  const source = fs.readFileSync(settingsFile, 'utf8');
  const render = source.slice(source.indexOf('function renderNotificationToggle('), source.indexOf('function resolveBlockedProfile('));
  assert(render.includes('styles.controlLabel, styles.toggleLabel'));
});
check('Settings switch and row preserve touch size and disabled semantics', () => {
  assert.equal(settings.toggleTrack.flexShrink, 0); assert.equal(settings.toggleTrack.width, 44); assert(settings.toggleRow.minHeight >= 44);
  const source = fs.readFileSync(settingsFile, 'utf8');
  assert(source.includes('accessibilityRole="switch"')); assert(source.includes('checked: value, disabled, busy: disabled'));
  assert(source.includes('void handleNotificationToggle(preferenceKey, value);'));
});
const create = styles(path.join(app, 'app/create-question.tsx'));
check('Multiline question details has room for enlarged translated hint', () => {
  assert(create.fieldInputMultiline.minHeight >= 120); assert(create.fieldInputMultiline.paddingVertical >= 10);
});
console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', passed, failures, nativeAcceptance: false }));
if (failures.length) process.exitCode = 1;
