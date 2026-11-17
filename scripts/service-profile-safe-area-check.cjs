const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = path.join(__dirname, '../rork-2026-main/expo/app/service-profile.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const attribute = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === name)?.initializer;
const opening = nodes.filter(node => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
const scroll = opening.find(node => node.tagName.getText(ast) === 'ScrollView');
assert(scroll);
const loaded = scroll.parent.parent.openingElement;
const missing = opening.find(node => attribute(node, 'testID')?.text === 'service-profile-missing-state');
assert(missing);
function evaluate(node, globals = {}) {
  const code = ts.transpileModule(`const value = (${node.getText(ast)}); value;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return vm.runInNewContext(code, globals);
}
const stylesDeclaration = nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === 'styles');
const styles = evaluate(stylesDeclaration.initializer, { StyleSheet: { create: value => value, absoluteFill: {}, hairlineWidth: 1 }, Platform: { OS: 'android' } });
const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
for (const topInset of [0, 24, 32, 48, 59, 72]) for (const [name, frame] of [['loaded', loaded], ['missing', missing]]) {
  test(`${name} viewport reserves fixed top inset ${topInset}`, () => {
    const value = flatten(evaluate(attribute(frame, 'style').expression, { styles, colors: { background: '#ffffff' }, topInset }));
    assert.equal(value.paddingTop, topInset, 'The screen outside the scroll view must own the safe area');
    assert.equal(value.flex, 1);
    if (name === 'loaded') {
      const scrollStyle = flatten(evaluate(attribute(scroll, 'style').expression, { styles, bottomNavHeight: 88 }));
      assert.equal(scrollStyle.flex, 1); assert.equal(scrollStyle.minHeight, 0); assert.equal(scrollStyle.marginBottom, 88);
      assert.equal(scrollStyle.paddingTop, undefined, 'No moving inset on scroll content');
      assert.equal(styles.content.paddingTop, undefined);
      const screenHeight = 844;
      assert.equal(topInset + (screenHeight - topInset - scrollStyle.marginBottom), screenHeight - 88);
    }
  });
}
test('Hero back and brand offsets are local, not a second safe-area inset', () => {
  const back = opening.find(node => attribute(node, 'accessibilityLabel')?.text === 'Back to services' && attribute(node, 'style')?.getText(ast).includes('styles.backButton'));
  const brand = opening.find(node => attribute(node, 'style')?.getText(ast).includes('styles.brandOverlay'));
  assert(back && brand);
  assert.equal(attribute(back, 'style').expression.getText(ast), 'styles.backButton');
  assert.equal(attribute(brand, 'style').expression.getText(ast), 'styles.brandOverlay');
  assert.equal(styles.backButton.top, 16); assert.equal(styles.brandOverlay.top, 18);
  assert(styles.backButton.width >= 44 && styles.backButton.height >= 44);
});
test('The protected frame does not overlay or intercept content', () => {
  for (const frame of [loaded, missing]) assert.equal(attribute(frame, 'pointerEvents'), undefined);
  assert.equal(loaded.tagName.getText(ast), 'View'); assert.equal(scroll.parent.parent, loaded.parent);
  assert.equal(styles.scrollArea.overflow, undefined);
});
test('Existing keyboard behavior, bottom navigation and real verification guard remain', () => {
  assert(scroll.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText(ast) === 'automaticallyAdjustKeyboardInsets'));
  assert.equal(attribute(scroll, 'keyboardShouldPersistTaps')?.text, 'handled');
  assert.equal(opening.filter(node => node.tagName.getText(ast) === 'AppBottomNav').length, 2);
  assert.match(source, /provider\.verified && <BadgeCheck/);
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual service-profile JSX/style geometry; not native or physical acceptance' }));
require('./service-gallery-layout-check.cjs').main().catch(error => { console.error(error.stack); process.exitCode = 1; });
