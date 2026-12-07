const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const app = process.argv[2] || path.join(__dirname, '../rork-2026-main/expo');
const apiSource = fs.readFileSync(path.join(app, 'lib/api/questions.ts'), 'utf8');
const api = ts.createSourceFile('questions.ts', apiSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const detail = fs.readFileSync(path.join(app, 'app/question-detail.tsx'), 'utf8');
const detailAst = ts.createSourceFile('question-detail.tsx', detail, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let replyCountNode;
function findReplyCount(node) {
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(detailAst) === 'Text'
      && node.openingElement.attributes.getText(detailAst).includes('styles.replyCount')) replyCountNode = node;
  ts.forEachChild(node, findReplyCount);
}
findReplyCount(detailAst); assert(replyCountNode);
let replyCountExpression = replyCountNode;
while (ts.isParenthesizedExpression(replyCountExpression.parent)) replyCountExpression = replyCountExpression.parent;
if (ts.isConditionalExpression(replyCountExpression.parent)) replyCountExpression = replyCountExpression.parent;
const replyCountCode = ts.transpileModule('(' + replyCountExpression.getText(detailAst) + ')', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, fileName: 'reply-count.tsx',
}).outputText;
function loadFunction(name, globals) {
  const node = api.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert(node, name);
  return vm.runInNewContext(ts.transpileModule(node.getText(api).replace(/^export /, '') + '\n' + name, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, globals);
}
const activity = { id: 'synthetic-question-1', actor: { id: 'synthetic-member', name: 'Test' },
  title: 'Which tradition matters to your family?', body: 'Share your experiences.', category: 'Culture',
  city: 'Erbil', country: 'Iraq', occurredAt: '2026-10-01T00:00:00Z' };
const mapQuestion = loadFunction('mapSyntheticQuestion', {});
const fetchQuestions = loadFunction('fetchLiveQuestions', {
  isSupabaseAuthEnabled: () => true, fetchSupabaseQuestions: async () => [],
  fetchSyntheticActivities: async () => [activity], mapSyntheticQuestionsWithMemberState: async values => values.map(mapQuestion),
});
const start = detail.indexOf('<View style={styles.answersHeader}>');
const end = detail.indexOf('</ScrollView>', start);
assert(start >= 0 && end > start);
const renderCode = ts.transpileModule('(<React.Fragment>' + detail.slice(start, end) + '</React.Fragment>)', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, fileName: 'answers.tsx',
}).outputText;
function render({ live = true, error = false, loading = false, fetching = false, answers = [], footer = false } = {}) {
  let retries = 0;
  const tree = vm.runInNewContext(footer ? replyCountCode : renderCode, {
    React: { Fragment: 'Fragment', createElement: (type, props, ...children) => ({ type, props: props || {}, children }) },
    View: 'View', Text: 'Text', TouchableOpacity: 'Button', AnswerCard: 'AnswerCard', MessageCircle: 'MessageCircle', RefreshCw: 'RefreshCw',
    styles: new Proxy({}, { get: (_, key) => key }), colors: {}, answers, liveAnswers: answers,
    questionUsesLiveApi: live, hasAnswerLoadError: live && error,
    answersQuery: { isError: error, isLoading: loading, isFetching: fetching, isSuccess: !error && !loading, refetch: () => { retries++; return Promise.resolve(); } },
    question: { id: 'question-1' }, questionTranslation: { eligible: false }, createAnswerMutation: { isPending: false },
    liveCurrentUserId: 'member', currentUser: { id: 'member' }, usingLiveQuestion: live,
    isSameLiveUserId: (a, b) => a === b, getUserById: () => null,
    formatReplyCount: count => `${count} ${count === 1 ? 'reply' : 'replies'}`,
  });
  const nodes = [];
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || node === undefined || node === false) return;
    nodes.push(node); if (typeof node === 'object') walk(node.children);
  }
  walk(tree);
  return { nodes, text: nodes.filter(n => typeof n === 'string' || typeof n === 'number').join(' '), retries: () => retries };
}
const tests = [];
const test = (name, run) => tests.push({ name, run });
test('Seeded Culture is presented with the existing Kurdish culture catalog label', () => assert.equal(mapQuestion(activity).category, 'Kurdish culture'));
test('Other category labels are retained', () => assert.equal(mapQuestion({ ...activity, category: 'Food' }).category, 'Food'));
test('Category-only search returns the matching question', async () => assert.equal((await fetchQuestions({ query: 'Culture' })).length, 1));
test('Catalog category filter returns its synthetic question', async () => assert.equal((await fetchQuestions({ category: 'Kurdish culture' })).length, 1));
test('Title and city search still return matches', async () => {
  assert.equal((await fetchQuestions({ query: 'tradition' })).length, 1);
  assert.equal((await fetchQuestions({ query: 'erbil' })).length, 1);
});
test('Unmatched search and different category exclude the question', async () => {
  assert.equal((await fetchQuestions({ query: 'no-match-123' })).length, 0);
  assert.equal((await fetchQuestions({ category: 'Dating' })).length, 0);
});
test('Initial answer-fetch failure is not an empty-success state', () => {
  const result = render({ error: true }); assert(result.text.includes('Could not load answers'));
  assert(!result.text.includes('No answers yet')); assert(!result.text.includes('Be the first to help'));
});
test('Failed answer refresh keeps existing answers and exposes retry', () => {
  const result = render({ error: true, answers: [{ id: 'answer-1', authorId: 'member' }] });
  assert(result.nodes.some(n => n?.type === 'AnswerCard'));
  assert(result.nodes.some(n => n?.props?.testID === 'question-answers-retry'));
});
test('Retry performs exactly the answer refetch', async () => {
  const result = render({ error: true }); const button = result.nodes.find(n => n?.props?.testID === 'question-answers-retry');
  assert(button); assert.equal(button.props.accessibilityRole, 'button');
  await button.props.onPress(); assert.equal(result.retries(), 1);
});
test('Answer retry is disabled and busy while fetching', () => {
  const button = render({ error: true, fetching: true }).nodes.find(n => n?.props?.testID === 'question-answers-retry');
  assert(button); assert.equal(button.props.disabled, true); assert.equal(button.props.accessibilityState.busy, true);
});
test('Loading does not claim zero answers', () => {
  const result = render({ loading: true }); assert(result.text.includes('Loading answers...'));
  assert(!result.text.includes('No answers yet')); assert(!result.nodes.includes(0));
});
test('Successful empty answer list remains an empty-success state', () => assert(render().text.includes('No answers yet')));
test('Local preview is unaffected by an unused live-query error', () => {
  const result = render({ live: false, error: true }); assert(result.text.includes('No answers yet'));
  assert(!result.text.includes('Could not load answers'));
});
test('Question footer hides an unknown count on initial loading and failure', () => {
  assert.equal(render({ footer: true, loading: true }).text, '');
  assert.equal(render({ footer: true, error: true }).text, '');
});
test('Question footer displays confirmed empty and nonempty answer counts', () => {
  assert.equal(render({ footer: true }).text, '0 replies');
  assert.equal(render({ footer: true, answers: [{ id: 'a' }, { id: 'b' }] }).text, '2 replies');
});
test('Question footer retains the cached count on a refresh error', () => {
  assert.equal(render({ footer: true, error: true, answers: [{ id: 'a' }] }).text, '1 reply');
});
test('Question footer keeps local preview counts independent of an unused query', () => {
  assert.equal(render({ footer: true, live: false, error: true }).text, '0 replies');
});
(async () => {
  const results = [];
  for (const item of tests) {
    try { await item.run(); results.push({ name: item.name, status: 'PASS' }); }
    catch (error) { results.push({ name: item.name, status: 'FAIL', message: error.message }); }
  }
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL',
    scope: 'Actual API functions with synthetic fixtures; actual answer JSX rendered with isolated query states. Native evidence is separate.', results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
