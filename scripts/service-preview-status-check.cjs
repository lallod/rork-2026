const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function source(file) {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function nodes(root, predicate) {
  const found = [];
  const visit = node => { if (predicate(node)) found.push(node); ts.forEachChild(node, visit); };
  visit(root);
  return found;
}
const draft = source('rork-2026-main/expo/app/create-service-profile.tsx');
const published = source('rork-2026-main/expo/app/service-profile.tsx');
const badge = node => (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === 'BadgeCheck';
const results = [];
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

test('A new service draft never displays a verified badge', () => {
  assert.equal(nodes(draft, badge).length, 0);
});
test('The service draft does not import the verification icon', () => {
  assert.equal(nodes(draft, node => ts.isImportSpecifier(node) && node.name.text === 'BadgeCheck').length, 0);
});
test('Existing service detail keeps the badge guarded by its own verified state', () => {
  const badges = nodes(published, badge);
  assert.equal(badges.length, 1);
  const guard = badges[0].parent;
  assert(ts.isBinaryExpression(guard));
  assert.equal(guard.operatorToken.kind, ts.SyntaxKind.AmpersandAmpersandToken);
  assert.equal(guard.left.getText(), 'provider.verified');
  assert.equal(guard.right, badges[0]);
});

console.log(JSON.stringify({ status: results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL', tests: results.length, results }, null, 2));
if (results.some(result => result.status !== 'PASS')) process.exitCode = 1;
