const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.join(__dirname, '../rork-2026-main/expo/app/auth.tsx');
const source = fs.readFileSync(filename, 'utf8');
const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let header;
function visit(node) {
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(ast) === 'testID'
    && attribute.initializer && ts.isStringLiteral(attribute.initializer)
    && attribute.initializer.text === 'auth-recovery-header')) header = node;
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(header, 'The real recovery header must exist');
const code = ts.transpileModule('function render() { return ' + header.getText(ast) + '; }', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;
const React = { createElement: (type, props, ...children) => ({ type, props, children }) };
function text(node) {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string') return [node];
  return node.children.flatMap(text);
}
const checks = [];
for (const isAdminRecovery of [false, true]) {
  for (const recoveryStep of ['request', 'update', 'complete']) {
    const tree = new Function('React', 'View', 'Text', 'styles', 'recoveryStep', 'isAdminRecovery', code + '\nreturn render();')(
      React, 'View', 'Text', {}, recoveryStep, isAdminRecovery);
    const labels = text(tree);
    assert.equal(labels[0], isAdminRecovery ? 'Admin password recovery' : 'Password recovery');
    if (recoveryStep === 'complete') assert.equal(labels.length, 1, 'Completed recovery must not ask for another password');
    else assert.equal(labels[1], recoveryStep === 'request'
      ? 'Enter your account email to receive a secure password reset link.'
      : 'Set a new password here. This link does not sign you into the app or the Admin Dashboard.');
    checks.push({ context: isAdminRecovery ? 'admin' : 'member', state: recoveryStep, status: 'PASS' });
  }
}
console.log(JSON.stringify({ status: 'PASS', checks, scope: 'Actual recovery header JSX; no Auth session, email or password change.' }, null, 2));
