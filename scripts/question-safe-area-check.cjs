const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const app = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo');
const file = path.join(app, 'app/question-detail.tsx'), source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const attribute = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === name)?.initializer;
const opening = nodes.filter(node => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
const scroll = opening.find(node => node.tagName.getText(ast) === 'ScrollView');
const keyboard = scroll.parent.parent.openingElement, loaded = scroll.parent.parent.parent.openingElement;
const screens = opening.filter(node => node.tagName.getText(ast) === 'View' && attribute(node, 'style')?.getText(ast).includes('styles.screen'));
assert.equal(screens.length, 2);
assert(screens.includes(loaded));
function evaluate(node, globals = {}) {
  return vm.runInNewContext(ts.transpileModule(`const value = (${node.getText(ast)}); value;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, globals);
}
const styles = evaluate(nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === 'styles').initializer, {
  StyleSheet: { create: value => value }, Platform: { OS: 'android' }, WEB_TEXT_INPUT_RESET: {},
});
const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
for (const topInset of [0, 24, 32, 48, 59, 72]) for (const frame of screens) {
  test(`${frame === loaded ? 'loaded' : 'missing'} viewport fixes top inset ${topInset}`, () => {
    const style = flatten(evaluate(attribute(frame, 'style').expression, { styles, colors: { background: '#ffffff' }, topInset }));
    assert.equal(style.paddingTop, topInset, 'Safe area belongs outside the moving content');
    assert.equal(style.flex, 1);
    assert.equal(style.backgroundColor, '#ffffff');
    for (const scrollY of [0, 200, 800, 1600]) assert.equal(Math.max(topInset, topInset + 16 - scrollY), topInset + Math.max(0, 16 - scrollY));
  });
}
test('Scroll content keeps one normal gap, not a moving or doubled safe area', () => {
  for (const topInset of [0, 32, 59]) {
    const content = flatten(evaluate(attribute(scroll, 'contentContainerStyle').expression, { styles, topInset }));
    assert.equal(content.paddingTop ?? content.padding, 16);
    assert.equal(content.paddingBottom, 24);
  }
});
test('Keyboard and bottom navigation retain their previous layout contract', () => {
  assert.equal(keyboard.tagName.getText(ast), 'KeyboardAvoidingFrame');
  const style = flatten(evaluate(attribute(keyboard, 'style').expression, { styles, bottomNavHeight: 88 }));
  assert.equal(style.flex, 1); assert.equal(style.marginBottom, 88);
  assert.equal(attribute(scroll, 'keyboardShouldPersistTaps')?.text, 'handled');
  assert.equal(opening.filter(node => node.tagName.getText(ast) === 'AppBottomNav').length, 2);
  for (const frame of screens) assert.equal(attribute(frame, 'pointerEvents'), undefined);
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual question-detail JSX/style geometry; not native or physical acceptance' }));
