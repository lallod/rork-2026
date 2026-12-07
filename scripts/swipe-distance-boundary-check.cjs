const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/swipe-filters.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const component = source.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === 'DistanceSlider');
assert.ok(component);
const node = component.body.statements.filter(ts.isVariableStatement)
  .flatMap(item => Array.from(item.declarationList.declarations))
  .find(item => item.name.getText(source) === 'updateFromTouch')?.initializer;
assert.ok(node);
const helpers = source.statements.filter(item =>
  ts.isFunctionDeclaration(item) && ['clamp', 'valueFromTouch'].includes(item.name?.text)
).map(item => item.getText(source)).join('\n');
const constants = source.statements.filter(item => ts.isVariableStatement(item) &&
  item.declarationList.declarations.some(item => ['DISTANCE_MIN', 'DISTANCE_MAX'].includes(item.name.getText(source)))
).map(item => item.getText(source)).join('\n');

function touch(position, width = 1000) {
  let saved;
  const handler = evaluate(`${constants}\n${helpers}\nmodule.exports = ${node.getText(source)};`, file, {
    globals: { trackWidth: width, useCallback: callback => callback, onChange: value => { saved = value; } },
  });
  handler({ nativeEvent: { locationX: position } });
  return saved;
}

const results = [];
function check(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
}
check('Left endpoint and left overshoot emit the displayed minimum of 1 km', () => {
  for (const x of [-50, 0, 1, 2]) assert.equal(touch(x), 1, `position ${x}`);
});
check('Right endpoint and right overshoot remain 500 km', () => {
  for (const x of [999, 1000, 1050]) assert.equal(touch(x), 500, `position ${x}`);
});
check('Interior 5 km steps and original 80 km preference remain reachable', () => {
  for (const km of [5, 10, 80, 250, 495]) assert.equal(touch((km - 1) * 1000 / 499), km);
});
check('Continuous drag never emits an out-of-range or decreasing stored distance', () => {
  let previous = 1;
  for (let x = -20; x <= 1020; x++) {
    const value = touch(x);
    assert.ok(Number.isInteger(value) && value >= 1 && value <= 500, `${x}: ${value}`);
    assert.ok(value >= previous, `${x}: ${value} after ${previous}`);
    previous = value;
  }
});
const receipt = { at: new Date().toISOString(), source: file, passed: results.filter(x => x.status === 'PASS').length,
  failed: results.filter(x => x.status === 'FAIL').length, results,
  boundary: 'Actual source touch callback; native rendering and persisted state require separate device acceptance.' };
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
if (receipt.failed) process.exitCode = 1;
