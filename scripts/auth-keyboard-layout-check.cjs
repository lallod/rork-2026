const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.join(__dirname, '../rork-2026-main/expo/app/auth.tsx');
const ast = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const wrappers = [], roots = [];
function visit(node) {
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'KeyboardAvoidingView') wrappers.push(node);
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute => ts.isJsxAttribute(attribute) && attribute.name.text === 'testID' && attribute.initializer?.text === 'auth-screen')) roots.push(node);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(wrappers.length, 1, 'One shared keyboard boundary must cover all authentication modes');
const wrapper = wrappers[0];
const attributes = wrapper.openingElement.attributes.properties;
const behavior = attributes.find(node => ts.isJsxAttribute(node) && node.name.text === 'behavior');
assert(behavior?.initializer && ts.isJsxExpression(behavior.initializer));
const evaluate = new Function('Platform', `return (${behavior.initializer.expression.getText(ast)});`);
const checks = [];
let failures = 0;
function check(name, run) {
  try { run(); checks.push({ name, passed: true }); }
  catch (error) { failures++; checks.push({ name, passed: false, error: error.message }); }
}
check('Android explicitly reduces the available form height for the IME', () => assert.equal(evaluate({ OS: 'android' }), 'height'));
check('iOS retains its existing padding behavior', () => assert.equal(evaluate({ OS: 'ios' }), 'padding'));
check('Web retains browser-managed keyboard behavior', () => assert.equal(evaluate({ OS: 'web' }), undefined));
check('The scrollable form remains inside the keyboard boundary', () => {
  const scrolls = [];
  function find(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'ScrollView') scrolls.push(node);
    ts.forEachChild(node, find);
  }
  find(wrapper);
  assert.equal(scrolls.length, 1);
  const taps = scrolls[0].openingElement.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.text === 'keyboardShouldPersistTaps');
  assert.equal(taps?.initializer?.text, 'handled');
  for (const id of ['auth-email', 'auth-password', 'auth-recovery-email', 'auth-recovery-password', 'auth-recovery-confirm-password']) assert(wrapper.getText(ast).includes(`testID="${id}"`));
});
check('No text scaling cap or disabled avoidance is introduced', () => {
  assert(!attributes.some(node => ts.isJsxAttribute(node) && node.name.text === 'enabled'));
  assert(!wrapper.getText(ast).includes('allowFontScaling={false}'));
  assert(!wrapper.getText(ast).includes('maxFontSizeMultiplier'));
});
check('The status-bar inset is fixed outside the scrollable keyboard boundary', () => {
  assert.equal(roots.length, 1);
  const style = roots[0].openingElement.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.text === 'style');
  const renderStyle = new Function('styles', 'insets', `return (${style.initializer.expression.getText(ast)});`);
  for (const top of [0, 24, 44]) {
    const value = renderStyle({ screen: { flex: 1 } }, { top });
    const merged = Object.assign({}, ...[value].flat());
    assert.equal(merged.paddingTop, top);
    assert.equal(merged.flex, 1);
  }
  assert(roots[0].getText(ast).includes(wrapper.getText(ast)));
});
check('Scrollable top spacing does not double-count or scroll away the status-bar inset', () => {
  let scroll;
  function find(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'ScrollView') scroll = node;
    ts.forEachChild(node, find);
  }
  find(wrapper); assert(scroll);
  const style = scroll.openingElement.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.text === 'contentContainerStyle');
  const renderStyle = new Function('styles', 'insets', `return (${style.initializer.expression.getText(ast)});`);
  for (const top of [0, 24, 44]) {
    const merged = Object.assign({}, ...renderStyle({ content: { flexGrow: 1 } }, { top, bottom: 28 }));
    assert.equal(merged.paddingTop, 14);
    assert.equal(merged.paddingBottom, 52);
  }
});
console.log(JSON.stringify({ passed: failures === 0, checks, scope: 'Actual authentication JSX platform policy and containment, not native keyboard acceptance.' }, null, 2));
if (failures) process.exitCode = 1;
