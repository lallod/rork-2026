const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo/app/question-detail.tsx');
const source = fs.readFileSync(file, 'utf8'), ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const variable = name => nodes.find(node => ts.isVariableDeclaration(node) && node.name.getText(ast) === name)?.initializer;
const evaluate = (node, globals) => vm.runInNewContext(ts.transpileModule('(' + node.getText(ast) + ')', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, globals);
const tests = [];
function test(name, run) { tests.push({ name, run }); }
for (const status of ['pending', 'hidden', 'reported', undefined]) test('Live ' + status + ' cannot compose or submit an answer', () => {
  const canAnswerQuestion = evaluate(variable('canAnswerQuestion'), { questionUsesLiveApi: true, question: status ? { status } : undefined });
  assert.equal(canAnswerQuestion, false);
  assert.equal(evaluate(variable('canSubmit'), { canAnswerQuestion, answerText: 'Neutral staging test answer', questionId: 'question-1' }), false);
});
test('Published member and disclosed AI questions can still accept valid answers', () => {
  for (const isSynthetic of [false, true]) {
    const canAnswerQuestion = evaluate(variable('canAnswerQuestion'), { questionUsesLiveApi: true, question: { status: 'published', isSynthetic } });
    assert.equal(canAnswerQuestion, true);
    assert.equal(evaluate(variable('canSubmit'), { canAnswerQuestion, answerText: 'Neutral staging test answer', questionId: 'question-1' }), true);
    assert.equal(evaluate(variable('canSubmit'), { canAnswerQuestion, answerText: 'short', questionId: 'question-1' }), false);
    assert.equal(evaluate(variable('canSubmit'), { canAnswerQuestion, answerText: 'Long enough answer', questionId: '' }), false);
  }
});
test('Existing local preview behavior is preserved', () => {
  assert.equal(evaluate(variable('canAnswerQuestion'), { questionUsesLiveApi: false, question: { status: 'pending' } }), true);
});
test('Actual composer, input and submit button are inside the publication gate', () => {
  const condition = nodes.find(node => ts.isConditionalExpression(node) && node.condition.getText(ast) === 'canAnswerQuestion');
  assert(condition); assert.equal(condition.whenFalse.kind, ts.SyntaxKind.NullKeyword);
  assert(condition.whenTrue.getText(ast).includes('testID="question-answer-input"'));
  assert(condition.whenTrue.getText(ast).includes('testID="question-answer-submit"'));
  assert.equal(source.match(/testID="question-answer-input"/g)?.length, 1);
});
test('Submit callback rejects the same gate before optimistic state or API work', async () => {
  let writes = 0;
  const submit = evaluate(variable('submitAnswer'), { isPostingAnswer: false, canSubmit: false, setAnswerNotice: () => writes++ });
  await submit(); assert.equal(writes, 0);
});
test('Owner pending notice and delete action remain available', () => {
  assert(source.includes('testID="question-pending-review"'));
  assert(source.includes('testID="question-delete"'));
  assert(source.includes('This question is waiting for admin review before it appears publicly.'));
});
(async () => {
  for (const item of tests) { await item.run(); console.log('PASS ' + item.name); }
  console.log(JSON.stringify({ status: 'PASS', passed: tests.length, scope: 'Actual publication, submission and JSX gates; installed native checks are separate.' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
