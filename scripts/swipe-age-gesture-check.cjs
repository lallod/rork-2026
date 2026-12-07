const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/swipe-filters.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const component = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'AgeRangeSlider');
assert.ok(component);
const helpers = source.statements.filter(node =>
  ts.isFunctionDeclaration(node) && ['clamp', 'valueFromTouch'].includes(node.name?.text)
).map(node => node.getText(source)).join('\n');
const constants = source.statements.filter(node => ts.isVariableStatement(node) &&
  node.declarationList.declarations.some(item => ['AGE_MIN', 'AGE_MAX'].includes(item.name.getText(source)))
).map(node => node.getText(source)).join('\n');
const body = component.body.statements.filter(ts.isVariableStatement).map(node => node.getText(source)).join('\n');

function gesture(minAge, maxAge, start, end) {
  const changes = [];
  const handlers = evaluate(`${constants}\n${helpers}\n${body}\nmodule.exports = { startFromTouch, updateFromTouch };`, file, {
    globals: {
      minAge, maxAge, onChange: (...value) => changes.push(value),
      useCallback: callback => callback,
      // Model grant/release before a React render commits. State remains the
      // current render's snapshot; refs update synchronously across callbacks.
      useState: value => [typeof value === 'number' ? 1000 : value, () => {}],
      useRef: value => ({ current: value }),
    },
  });
  handlers.startFromTouch({ nativeEvent: { locationX: start } });
  handlers.updateFromTouch({ nativeEvent: { locationX: end } });
  return Array.from(changes.at(-1));
}

const results = [];
function check(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
}
check('Quick upper-thumb tap is not reverted by release before rerender', () => {
  assert.deepEqual(gesture(18, 19, 1000, 1000), [18, 100]);
});
check('Upper thumb released beyond left endpoint clamps to minimum plus one', () => {
  assert.deepEqual(gesture(18, 100, 1000, -50), [18, 19]);
});
check('Lower thumb released beyond right endpoint clamps to maximum minus one', () => {
  assert.deepEqual(gesture(18, 100, 0, 1050), [99, 100]);
});
check('Lower thumb can move away from an overlapping upper boundary', () => {
  assert.deepEqual(gesture(99, 100, 0, 0), [18, 100]);
});
const receipt = { at: new Date().toISOString(), source: file,
  passed: results.filter(result => result.status === 'PASS').length,
  failed: results.filter(result => result.status === 'FAIL').length, results,
  boundary: 'Actual source callbacks with grant/release before rerender; native hit-target geometry verified separately.' };
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
if (receipt.failed) process.exitCode = 1;
