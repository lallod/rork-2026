const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const app = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo');
const file = path.join(app, 'app/question-detail.tsx');
const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let definition;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'styles') definition = node.initializer;
  ts.forEachChild(node, visit);
}
visit(ast);
assert(definition);
const styles = vm.runInNewContext(ts.transpileModule(`(${definition.getText(ast)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText, { StyleSheet: { create: value => value }, Platform: { OS: 'android' }, WEB_TEXT_INPUT_RESET: {} });
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
test('Long author and translated actions can occupy separate rows', () => {
  assert.equal(styles.questionFooter.flexDirection, 'row');
  assert.equal(styles.questionFooter.flexWrap, 'wrap');
  assert(styles.questionFooter.gap >= 8);
  assert.equal(styles.authorText.flexShrink, 1);
  assert.equal(styles.authorText.maxWidth, '100%');
});
test('An enlarged reply count cannot push action buttons beyond the row', () => {
  assert.equal(styles.questionFooterActions.flexWrap, 'wrap');
  assert.equal(styles.questionFooterActions.maxWidth, '100%');
  assert.equal(styles.replyCount.flexShrink, 1);
});
test('Save and report keep their accessible touch targets', () => {
  assert(styles.saveButton.width >= 44);
  assert(styles.saveButton.height >= 44);
  assert.equal(styles.saveButton.flexShrink, 0);
});
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Question footer layout contracts; native screenshots verify rendered geometry separately' }));
