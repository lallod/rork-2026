const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['fetchAdminQuestionRow', 'fetchReportTargetContext', 'QuestionDetailDrawer'];
const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
assert.equal(declarations.length, names.length);
const compiled = ts.transpileModule(declarations.map(node => node.getText(source)).join('\n') + `\nexport {${names.join(',')}};`, {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;
const moduleValue = { exports: {} };
const components = ['AdminNotice', 'AdminRecordSection', 'DetailJsonSection', 'DetailItem', 'AdminContentDataEditor', 'DetailRowsSection'];
vm.runInNewContext(compiled, {
  module: moduleValue, exports: moduleValue.exports,
  stringValue: value => typeof value === 'string' ? value : '',
  numberValue: (value, fallback) => typeof value === 'number' ? value : fallback,
  React: { Fragment: 'Fragment', createElement: (type, props, ...children) => ({ type, props, children }) },
  ...Object.fromEntries(components.map(name => [name, name])),
});
const api = moduleValue.exports;
const id = 'fa90f1e7-916f-4ccd-a95a-f58310f567b0';
const syntheticRow = {
  activity: { id: `ai:${id}`, activityType: 'question', isSynthetic: true, actor: { id: 'ai-actor', name: 'Test actor' },
    occurredAt: '2026-09-05T19:08:09.926Z', title: 'Test question', body: 'Test body', category: 'Culture', city: 'Erbil', country: 'Iraq',
    author_id: 'must-not-become-real-member', source: 'ordinary', is_synthetic: false },
};
function client(results) {
  const calls = [];
  return { calls, from(table) {
    const call = { table, filters: [] }; calls.push(call);
    return { select(columns) { call.columns = columns; return this; },
      eq(key, value) { call.filters.push([key, value]); return this; },
      async maybeSingle() { assert(Object.hasOwn(results, table), `Unexpected query: ${table}`); return results[table]; } };
  }, async rpc(name, args) {
    assert.equal(name, 'beta_synthetic_public_activities');
    calls.push({ rpc: name, args });
    assert(Object.hasOwn(results, name), 'Unexpected RPC');
    return results[name];
  } };
}
const normal = value => JSON.parse(JSON.stringify(value));
test('ordinary question remains the authoritative result without any AI lookup', async () => {
  const data = { id, title: 'Member question', author_id: 'member' };
  const c = client({ questions: { data, error: null } });
  assert.equal((await api.fetchAdminQuestionRow(c, id)).data, data);
  assert.equal(c.calls.length, 1);
});
test('ordinary read failure is preserved and cannot be replaced with an AI result', async () => {
  const error = { message: 'permission denied' };
  const c = client({ questions: { data: null, error } });
  assert.equal((await api.fetchAdminQuestionRow(c, id)).error, error);
  assert.equal(c.calls.length, 1);
});
test('reported AI question uses exact ID and type, discloses its source, and cannot impersonate a member', async () => {
  const c = client({ questions: { data: null, error: null }, beta_synthetic_public_activities: { data: [syntheticRow], error: null } });
  const result = await api.fetchReportTargetContext(c, 'question', id);
  assert.equal(result.row.title, 'AI test · Test question');
  assert.equal(result.row.body, 'Test body');
  assert.equal(result.row.is_synthetic, true);
  assert.equal(result.row.source, 'disclosed_ai_test');
  assert.equal(result.row.author_id, undefined);
  assert.deepEqual(normal(c.calls[1].args), { activity_type_value: 'question', parent_activity_id_value: null, activity_id_value: id, result_limit: 1 });
  assert.deepEqual(normal(result.errors), []);
});
test('missing synthetic target stays absent; an access error remains visible to the reviewer', async () => {
  for (const error of [null, { message: 'permission denied' }]) {
    const c = client({ questions: { data: null, error: null }, beta_synthetic_public_activities: { data: [], error } });
    const result = await api.fetchReportTargetContext(c, 'question', id);
    assert.equal(result.row, null);
    assert.equal(result.errors.length, error ? 1 : 0);
    if (error) assert.match(result.errors[0], /permission denied/);
  }
});
test('malformed, extra, wrong-ID and wrong-type responses cannot show a different target', async () => {
  for (const data of [null, {}, [syntheticRow, syntheticRow], [{}],
    [{ activity: { ...syntheticRow.activity, id: 'ai:another-question' } }],
    [{ activity: { ...syntheticRow.activity, activityType: 'post' } }],
    [{ activity: { ...syntheticRow.activity, isSynthetic: false } }]]) {
    const c = client({ questions: { data: null, error: null }, beta_synthetic_public_activities: { data, error: null } });
    const result = await api.fetchReportTargetContext(c, 'question', id);
    assert.equal(result.row, null);
    assert.match(result.errors[0], /Invalid AI question response/);
  }
});
function render(question) {
  return api.QuestionDetailDrawer({ questionId: id, detail: { question, author: null, answers: [], reports: [],
    moderationEvents: [], relatedActions: [], errors: [] }, isLoading: false });
}
function nodes(tree, type) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(value => nodes(value, type));
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.children, type)];
}
test('AI question renders its actual body and disclosure without a real-member edit form', async () => {
  const c = client({ questions: { data: null, error: null }, beta_synthetic_public_activities: { data: [syntheticRow], error: null } });
  const tree = render((await api.fetchAdminQuestionRow(c, id)).data);
  assert.match(JSON.stringify(tree), /Test body/);
  assert.match(JSON.stringify(tree), /disclosed AI test content/);
  assert.equal(nodes(tree, 'AdminContentDataEditor').length, 0);
  assert.equal(nodes(tree, 'DetailRowsSection').some(node => node.props.title === 'Reports about this question'), true);
});
test('ordinary member question keeps its editor and answer moderation controls', () => {
  const tree = render({ id, title: 'Member question', author_id: 'member' });
  assert.equal(nodes(tree, 'AdminContentDataEditor').length, 1);
  const answers = nodes(tree, 'DetailRowsSection').find(node => node.props.title === 'Answers');
  assert.equal(answers.props.moderation.targetType, 'answer');
  assert.equal(answers.props.editing.targetType, 'answer');
});
