const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const checks = [];
for (const name of ['OnboardingDraftCleanup', 'RegistrationDraftCleanup']) {
  const file = `rork-2026-main/expo/components/${name}.tsx`;
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const effects = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect') effects.push(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(effects.length, 1);
  const generation = { current: 0 }, mounted = { current: false };
  const setup = evaluate(`module.exports = ${effects[0].getText(source)}`, file, { globals: { generation, mounted } });
  const cleanup = setup();
  assert.equal(mounted.current, true);
  assert.equal(generation.current, 0);
  checks.push({ name: `${name}: setup preserves counter`, status: 'PASS' });
  generation.current = 7;
  cleanup();
  assert.equal(mounted.current, false);
  assert.equal(generation.current, 8);
  checks.push({ name: `${name}: cleanup invalidates latest operation, not initial snapshot`, status: 'PASS' });
  const replayCleanup = setup();
  assert.equal(mounted.current, true);
  assert.equal(generation.current, 8);
  assert.notEqual(generation.current, 7);
  checks.push({ name: `${name}: strict-effect replay does not revive stale operation`, status: 'PASS' });
  generation.current = 11;
  replayCleanup();
  assert.equal(mounted.current, false);
  assert.equal(generation.current, 12);
  checks.push({ name: `${name}: replay cleanup keeps latest counter`, status: 'PASS' });
}
const output = path.join(root, 'docs/verification/b06-dependencies-2026-10-09/draft-lifecycle.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify({ checkedAt: new Date().toISOString(), checks }, null, 2)}\n`);
for (const check of checks) console.log(`${check.status}: ${check.name}`);
