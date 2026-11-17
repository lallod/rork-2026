const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const app = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo');
const source = fs.readFileSync(path.join(app, 'app/question-detail.tsx'), 'utf8');
const ast = ts.createSourceFile('question-detail.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const declaration = name => nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === name);
const expression = declaration('questionUsesLiveApi').initializer.getText(ast);
const query = declaration('answersQuery').initializer.arguments[0];
const enabled = query.properties.find(node => node.name?.getText(ast) === 'enabled').initializer.getText(ast);
const run = (code, globals) => vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, globals);
let passed = 0;
for (const [name, liveQuestion, question, expected] of [
  ['initial loading with no question', undefined, undefined, false],
  ['failed question with no data', null, undefined, false],
  ['missing identifiers', {}, {}, false],
  ['invisible question', { id: 'q1' }, undefined, false],
  ['different visible question', { id: 'q1' }, { id: 'q2' }, false],
  ['visible loaded question', { id: 'q1' }, { id: 'q1' }, true],
]) {
  const ready = run(expression, { liveQuestion, question }); assert.equal(ready, expected, name);
  const allowed = run(enabled, { questionUsesLiveApi: ready, isCurrentUserLoading: false, liveCurrentUserId: 'member-id', questionId: 'q1' });
  assert.equal(allowed, expected, name + ': request gate');
  passed++; console.log('PASS ' + name);
}
for (const globals of [
  { isCurrentUserLoading: true, liveCurrentUserId: 'member-id', questionId: 'q1' },
  { isCurrentUserLoading: false, liveCurrentUserId: '', questionId: 'q1' },
  { isCurrentUserLoading: false, liveCurrentUserId: 'member-id', questionId: '' },
]) { assert.equal(run(enabled, { questionUsesLiveApi: true, ...globals }), false); passed++; }
console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual question readiness and answer-query enable expressions; not native acceptance' }));
