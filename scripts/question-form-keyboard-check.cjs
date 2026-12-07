const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo/app/create-question.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const opening = nodes.filter(node => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
const prop = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.text === name)?.initializer;
const evaluate = (node, globals) => vm.runInNewContext(ts.transpileModule('(' + node.getText(ast) + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, globals);
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }
test('Question form reuses the measured keyboard hook with a stable scroll callback', () => {
  const hook = nodes.find(node => ts.isCallExpression(node) && node.expression.getText(ast) === 'useCommentComposerScroll');
  assert(hook); assert.equal(hook.arguments[0].getText(ast), 'scrollToInput');
  const declaration = nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === 'scrollToInput');
  assert.equal(declaration.initializer.expression.getText(ast), 'useCallback');
  assert.equal(declaration.initializer.arguments[1].elements.length, 0);
  const calls = [], reveal = evaluate(declaration.initializer.arguments[0], { scrollRef: { current: { scrollTo: value => calls.push(value) } } });
  reveal(178, false); assert.equal(calls[0].y, 178); assert.equal(calls[0].animated, false);
  assert.equal(declaration.initializer.arguments[0].body.statements.length, 1);
});
test('The actual form scroll viewport tracks offset and reserves temporary keyboard space', () => {
  const scroll = opening.find(node => node.tagName.getText(ast) === 'ScrollView');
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
for (const id of ['create-question-title', 'create-question-body', 'create-question-city']) test(id + ' uses the same focused-input callback without changing its draft value', () => {
  const field = opening.find(node => prop(node, 'testID')?.text === id);
  assert(field); assert.equal(field.tagName.getText(ast), 'Field');
  assert.equal(prop(field, 'onInputFocus').expression.getText(ast), 'onComposerFocus');
  assert.equal(prop(field, 'disabled').expression.getText(ast), 'isSaving');
  assert.equal(prop(field, 'value').expression.getText(ast), ({ 'create-question-title': 'title', 'create-question-body': 'body', 'create-question-city': 'city' })[id]);
});
test('Field focus and content growth reveal only that field and preserve editing gates', () => {
  const input = opening.find(node => node.tagName.getText(ast) === 'TextInput');
  assert.equal(prop(input, 'ref').expression.getText(ast), 'inputRef');
  const native = {}, calls = [], globals = { inputRef: { current: native }, onInputFocus: value => calls.push(value) };
  for (const name of ['onFocus', 'onContentSizeChange']) { evaluate(prop(input, name).expression, globals)(); assert.equal(calls.pop(), native); }
  assert.equal(prop(input, 'editable').expression.getText(ast), '!disabled');
  assert.equal(prop(input, 'maxLength').expression.getText(ast), 'maxLength');
  assert.equal(prop(input, 'onChangeText').expression.getText(ast), 'onChangeText');
});
test('Submission stays explicit and no new keyboard listener or timeout is added', () => {
  const submit = opening.find(node => prop(node, 'testID')?.text === 'create-question-submit');
  assert.equal(prop(submit, 'disabled').expression.getText(ast), 'isSaving || !canSubmit');
  assert.equal(prop(submit, 'onPress').expression.getText(ast), 'handleSave');
  assert(!source.includes('Keyboard.addListener')); assert(!source.includes('setTimeout'));
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Question field and scroll wiring; hook behavior and native checks are separate' }));
