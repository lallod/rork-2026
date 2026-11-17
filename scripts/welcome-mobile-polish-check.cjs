const assert = require('node:assert/strict');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/welcome.tsx';
const { KurdLoveBrand } = loadSource('rork-2026-main/expo/constants/brand.ts');
const { themes } = loadSource('rork-2026-main/expo/constants/colors.ts');
const results = [];
function expression(name, globals) {
  const { node, source } = variableInitializer(file, name);
  return evaluate('module.exports = ' + node.getText(source), file, { globals });
}
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const createStyles = expression('createStyles', { KurdLoveBrand, StyleSheet: { create: value => value, absoluteFill: {} } });
const { source } = variableInitializer(file, 'createStyles');
let screen;
function findScreen(node) {
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'testID'
    && attribute.initializer && ts.isStringLiteral(attribute.initializer) && attribute.initializer.text === 'welcome-screen')) {
    assert.equal(screen, undefined, 'One public welcome screen');
    screen = node;
  }
  ts.forEachChild(node, findScreen);
}
findScreen(source);
assert.ok(screen, 'Public welcome screen exists');
const scroll = screen.children.find(node => ts.isJsxElement(node)
  && node.openingElement.tagName.getText(source) === 'ScrollView');
assert.ok(scroll, 'Main scroll viewport is inside the fixed screen');
function elementStyle(element, name, globals) {
  const attribute = element.openingElement.attributes.properties.find(node =>
    ts.isJsxAttribute(node) && node.name.getText(source) === name);
  assert.ok(attribute?.initializer && ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression, `${name} expression exists`);
  const value = evaluate('module.exports = ' + attribute.initializer.expression.getText(source), file, { globals });
  return Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
}
for (const [name, insets] of [
  ['Android portrait', { top: 24, bottom: 24, left: 0, right: 0 }],
  ['iPhone portrait', { top: 59, bottom: 34, left: 0, right: 0 }],
  ['landscape left cutout', { top: 0, bottom: 21, left: 59, right: 0 }],
  ['landscape right cutout', { top: 0, bottom: 21, left: 0, right: 59 }],
  ['web without safe-area insets', { top: 0, bottom: 0, left: 0, right: 0 }],
]) {
  test(`${name}: focus scrolling cannot consume the fixed safe-area space`, () => {
    const globals = { styles: createStyles(themes.kurdlove), insets };
    const fixed = elementStyle(screen, 'style', globals);
    for (const edge of ['top', 'bottom', 'left', 'right']) {
      const property = 'padding' + edge[0].toUpperCase() + edge.slice(1);
      assert.equal(fixed[property], insets[edge], `${edge} inset belongs outside scrollable content`);
    }
    const viewport = elementStyle(scroll, 'style', globals);
    const content = elementStyle(scroll, 'contentContainerStyle', globals);
    assert.equal(viewport.flex, 1, 'The scroll viewport stays bounded by the safe screen');
    assert.equal(content.paddingTop, 12, 'Only ordinary spacing scrolls with the header');
    assert.equal(content.paddingBottom, 30, 'Footer spacing remains separate from the fixed bottom inset');
  });
}
for (const [name, colors] of Object.entries(themes)) {
  const styles = createStyles(colors);
  test(`${name}: readable surfaces and text follow the selected theme`, () => {
    assert.equal(styles.screen.backgroundColor, colors.background);
    assert.equal(styles.functionCard.backgroundColor, colors.card);
    assert.equal(styles.modalCard.backgroundColor, colors.card);
    assert.equal(styles.functionTitle.color, colors.foreground);
    assert.equal(styles.modalTitle.color, colors.foreground);
    assert.equal(styles.functionCardBody.color, colors.mutedForeground);
    assert.equal(styles.modalBody.color, colors.mutedForeground);
  });
  test(`${name}: all primary and secondary controls retain minimum touch targets`, () => {
    for (const key of ['languageButton', 'headerButton', 'primaryButton', 'secondaryButton', 'modalCloseButton', 'modalPrimaryButton', 'footerButton']) {
      assert.ok(styles[key].minHeight >= 48, key);
      assert.equal(styles[key].height, undefined, 'Text can grow instead of clipping');
    }
  });
  test(`${name}: hero copy is compact without truncation or viewport-scaled text`, () => {
    assert.equal(styles.title.fontSize, 30); assert.ok(styles.title.lineHeight >= 40);
    assert.equal(styles.primaryButton.flexBasis, styles.secondaryButton.flexBasis);
    assert.equal(styles.primaryText.lineHeight, 24);
    assert.equal(styles.title.height, undefined);
    assert.equal(styles.heroCard.height, undefined);
  });
}
for (const [height, insets] of [[320, { top: 0, bottom: 0 }], [390, { top: 0, bottom: 21 }],
  [568, { top: 20, bottom: 0 }], [844, { top: 47, bottom: 34 }], [180, { top: 0, bottom: 0 }]]) {
  test(`Details leave safe-area space and scrollable copy at height ${height}`, () => {
    const maxHeight = expression('modalMaxHeight', { height, insets });
    const imageHeight = expression('modalImageHeight', { modalMaxHeight: maxHeight });
    assert.ok(maxHeight + Math.max(14, insets.top) + Math.max(14, insets.bottom) <= height);
    assert.ok(imageHeight <= maxHeight * 0.3 + 0.001);
    assert.equal(createStyles(themes.kurdlove).modalScroll.flexShrink, 1);
  });
}
test('Hero minimum height is bounded but content can expand', () => {
  for (const height of [320, 568, 800, 844, 1200]) {
    const minimum = expression('heroHeight', { height });
    assert.ok(minimum >= 380 && minimum <= 460);
  }
});
console.log(JSON.stringify({ total: results.length, passed: results.filter(result => result.status === 'PASS').length, results }, null, 2));
if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
