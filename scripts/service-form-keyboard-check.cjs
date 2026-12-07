const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo/app/service-profile.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const opening = nodes.filter(node => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
const prop = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.text === name)?.initializer;
const evaluate = (node, globals) => vm.runInNewContext(ts.transpileModule('(' + node.getText(ast) + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, globals);
const scroll = opening.find(node => node.tagName.getText(ast) === 'ScrollView');
const input = id => opening.find(node => prop(node, 'testID')?.text === id);
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }
test('The service screen reuses the existing measured keyboard-scroll hook', () => {
  const hook = nodes.find(node => ts.isCallExpression(node) && node.expression.getText(ast) === 'useCommentComposerScroll');
  assert(hook); assert.equal(hook.arguments[0].getText(ast), 'scrollToInput');
  const declaration = nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === 'scrollToInput');
  assert.equal(declaration.initializer.expression.getText(ast), 'useCallback');
  assert.equal(declaration.initializer.arguments[1].elements.length, 0);
  const calls = [], reveal = evaluate(declaration.initializer.arguments[0], { scrollRef: { current: { scrollTo: value => calls.push(value) } } });
  reveal(178, false); assert.equal(calls[0].y, 178); assert.equal(calls[0].animated, false);
});
test('The actual scroll viewport tracks offset, content and temporary keyboard space', () => {
  assert.equal(prop(scroll, 'ref').expression.getText(ast), 'scrollRef');
  assert.equal(prop(scroll, 'onScroll').expression.getText(ast), 'onInputScroll');
  assert.equal(prop(scroll, 'onContentSizeChange').expression.getText(ast), 'onInputContentSizeChange');
  assert.equal(prop(scroll, 'scrollEventThrottle').expression.text, '16');
  for (const keyboardInset of [0, 280, 420]) {
    const styles = evaluate(prop(scroll, 'contentContainerStyle').expression, { styles: { content: { paddingBottom: 24 } }, keyboardInset });
    assert.equal(Object.assign({}, ...styles).paddingBottom, 24 + keyboardInset);
  }
  assert.equal(prop(scroll, 'keyboardShouldPersistTaps').text, 'handled');
  assert(scroll.attributes.properties.some(p => p.name?.text === 'automaticallyAdjustKeyboardInsets'));
});
for (const [id, ref, multiline] of [
  ['service-profile-request-time', 'preferredTimeRef', false],
  ['service-profile-request-details', 'requestDetailsRef', true],
  ['service-profile-feedback-input', 'feedbackInputRef', true],
]) test(id + ' reveals its own native input, including growth for multiline', () => {
  const field = input(id); assert(field);
  assert.equal(prop(field, 'ref').expression.getText(ast), ref);
  const native = {}, calls = [], globals = { [ref]: { current: native }, onComposerFocus: value => calls.push(value) };
  evaluate(prop(field, 'onFocus').expression, globals)(); assert.equal(calls.pop(), native);
  if (multiline) { evaluate(prop(field, 'onContentSizeChange').expression, globals)(); assert.equal(calls.pop(), native); }
});
test('Existing form editing gates, lengths and explicit submit commands remain', () => {
  const feedback = input('service-profile-feedback-input');
  assert.equal(prop(feedback, 'value').expression.getText(ast), 'feedbackText');
  assert.equal(prop(feedback, 'maxLength').expression.text, '1000');
  assert.equal(prop(feedback, 'editable').expression.getText(ast), '!isOwnProvider && !isFeedbackBusy');
  assert.equal(prop(input('service-profile-feedback-submit'), 'onPress').expression.getText(ast), 'submitFeedback');
  assert.equal(prop(input('service-profile-request-time'), 'maxLength').expression.text, '120');
  const callbacks = opening.flatMap(node => ['onFocus', 'onContentSizeChange'].map(name => prop(node, name)?.getText(ast) || ''));
  assert(callbacks.every(value => !/submit|mutate|createLive/i.test(value)));
});
test('No new keyboard listener, timeout or business API is added to the screen', () => {
  assert(!source.includes('Keyboard.addListener'));
  const scrollCallback = nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === 'scrollToInput').initializer.arguments[0];
  assert.equal(scrollCallback.body.statements.length, 1);
  assert(!scrollCallback.getText(ast).includes('setTimeout'));
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual service input and scroll wiring; shared hook behavior and installed native checks are separate' }));
