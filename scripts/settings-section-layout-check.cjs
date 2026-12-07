const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const file = path.resolve(__dirname, '../rork-2026-main/expo/app/settings-detail.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let initializer;
const headings = [];
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'styles') initializer = node.initializer;
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'Text') {
    const attributes = node.openingElement.attributes.properties;
    const style = attributes.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(ast) === 'style');
    if (style?.getText(ast).includes('styles.cardTitle')) headings.push(node.openingElement);
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert(initializer && ts.isCallExpression(initializer));
assert.equal(initializer.expression.getText(ast), 'StyleSheet.create');
const code = ts.transpileModule('exports.styles = ' + initializer.arguments[0].getText(ast), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const exportsObject = {};
vm.runInNewContext(code, { exports: exportsObject, StyleSheet: { hairlineWidth: 1 / 3 } });
const { cardTitle, cardTitleRow } = exportsObject.styles;
assert.equal(cardTitleRow.flexDirection, 'row');
assert.equal(cardTitle.flex, 1, 'Translated headings must fill their available row, not an intrinsic LTR-width box');
assert.equal(cardTitle.minWidth, 0, 'Narrow headings must be able to wrap');
assert.equal(cardTitle.width, undefined);
assert.equal(cardTitle.height, undefined);
assert.equal(cardTitle.maxHeight, undefined);
assert(cardTitle.lineHeight >= cardTitle.fontSize * 1.2);
assert.equal(headings.length, 2, 'Cover both information headings and the policy-record heading');
for (const heading of headings) {
  const names = heading.attributes.properties.filter(ts.isJsxAttribute).map(prop => prop.name.getText(ast));
  assert(!names.includes('numberOfLines'), 'A translated heading cannot be truncated to one line');
  assert(!names.includes('adjustsFontSizeToFit'), 'Keep the requested readable font size');
}
console.log(JSON.stringify({ status: 'PASS', headingSites: headings.length, availableRowWidth: true, wrappingAllowed: true, fixedHeight: false, scope: 'Source layout contract, not native pixel acceptance' }));
