const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const app = path.join(__dirname, '../rork-2026-main/expo');
function parse(file) {
  const ast = ts.createSourceFile(file, fs.readFileSync(path.join(app, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes = [];
  function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
  visit(ast);
  const opening = nodes.filter(n => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n));
  return { ast, nodes, opening };
}
const prop = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.text === name)?.initializer;
const screen = parse('app/service-profile.tsx'), chat = parse('app/(tabs)/messages/chat.tsx');
const byId = id => screen.opening.find(n => prop(n, 'testID')?.text === id);
const styleCall = screen.nodes.find(n => ts.isCallExpression(n) && n.expression.getText(screen.ast) === 'StyleSheet.create');
const styles = vm.runInNewContext(ts.transpileModule(`(${styleCall.arguments[0].getText(screen.ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, { StyleSheet: { hairlineWidth: 1 } });
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }
test('The full preferred-time hint is visible text outside the editable field', () => {
  const label = byId('service-profile-request-time-label'), field = byId('service-profile-request-time');
  assert(label && field);
  assert.equal(label.tagName.getText(screen.ast), 'Text');
  assert.match(label.parent.getText(screen.ast), /Preferred time, for example Saturday afternoon/);
  assert.equal(prop(label, 'translate'), undefined);
  assert.equal(prop(label, 'numberOfLines'), undefined);
  assert(label.end < field.pos);
  assert.equal(prop(field, 'accessibilityLabelledBy').text, prop(label, 'nativeID').text);
  assert.equal(prop(field, 'placeholder').text, 'Optional');
  assert.equal(prop(field, 'accessibilityLabel').text, 'Preferred service time');
});
test('Time input retains its existing draft, length and permission controls', () => {
  const field = byId('service-profile-request-time');
  assert.equal(prop(field, 'value').expression.getText(screen.ast), 'requestPreferredTime');
  assert.equal(prop(field, 'maxLength').expression.text, '120');
  assert.equal(prop(field, 'editable').expression.getText(screen.ast), '!isOwnProvider && !isServiceActionBusy');
  assert.equal(prop(field, 'onChangeText').expression.getText(screen.ast), 'isOwnProvider || isServiceActionBusy ? () => {} : setRequestPreferredTime');
});
test('Rating label and full star group wrap without shrinking touch targets', () => {
  assert.equal(styles.feedbackRatingRow.flexWrap, 'wrap');
  assert.equal(styles.feedbackRatingStars.flexDirection, 'row');
  assert.equal(styles.feedbackRatingStars.flexWrap, undefined);
  assert.equal(styles.feedbackRatingButton.width, 44);
  assert.equal(styles.feedbackRatingButton.height, 44);
  const label = screen.opening.find(n => n.tagName.getText(screen.ast) === 'Text' && prop(n, 'style')?.getText(screen.ast).includes('styles.feedbackRatingLabel'));
  assert(label && prop(label, 'numberOfLines') === undefined);
});
test('Chat explicitly avoids the Android keyboard and preserves iOS/web defaults', () => {
  const frame = chat.opening.find(n => n.tagName.getText(chat.ast) === 'KeyboardAvoidingFrame');
  const behavior = prop(frame, 'behavior').expression;
  const js = ts.transpileModule(`(${behavior.getText(chat.ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const OS of ['android', 'ios', 'web']) assert.equal(vm.runInNewContext(js, { Platform: { OS } }), OS === 'android' ? 'height' : undefined);
  assert.equal(prop(frame, 'style').expression.getText(chat.ast), 'styles.chatArea');
  assert.match(frame.parent.getText(chat.ast), /testID="chat-composer"/);
});
test('All visible time-field strings have existing Sorani translations', () => {
  const dictionary = ['soraniManual.ts', 'soraniLegacy.generated.ts'].map(file => fs.readFileSync(path.join(app, 'lib/i18n', file), 'utf8')).join('\n');
  for (const key of ['Preferred time, for example Saturday afternoon', 'Optional', 'Preferred service time']) assert(dictionary.includes(JSON.stringify(key) + ':'), key);
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual JSX and styles; installed-device visual evidence is separate' }));
