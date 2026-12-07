const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('../rork-2026-main/expo/node_modules/typescript');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const source = fs.readFileSync(path.join(app, 'lib/api/questions.ts'), 'utf8');
const syntax = ts.createSourceFile('questions.ts', source, ts.ScriptTarget.Latest, true);
const detail = fs.readFileSync(path.join(app, 'app/question-detail.tsx'), 'utf8');
const questionId = 'ai:fa90f1e7-916f-4ccd-a95a-f58310f567b0';
const member = '11111111-1111-4111-8111-111111111111';
const attempt = '22222222-2222-4222-8222-222222222222';
const body = 'Neutral isolated answer retry test.';

function evaluate(code, globals = {}) {
  return vm.runInNewContext(ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, globals);
}
function loadFunction(name, globals) {
  const node = syntax.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert(node, name);
  return evaluate(node.getText(syntax).replace(/^export /, '') + '\n' + name, globals);
}
function scenario(options = {}) {
  const rows = new Map(), calls = [], accounts = [];
  let loseNextResponse = options.loseNextResponse ?? false;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (options.rpcError) return { data: null, error: options.rpcError };
    const id = args.client_action_id_value || crypto.randomUUID();
    let row = rows.get(id);
    if (row && (row.questionId !== 'ai:' + args.question_activity_id_value || row.body !== args.body_value.trim())) {
      return { data: null, error: new Error('Attempt already belongs to different answer content.') };
    }
    if (!row) {
      row = { id, questionId: 'ai:' + args.question_activity_id_value, authorId: member,
        body: args.body_value.trim(), createdAt: new Date().toISOString(), likes: 0 };
      rows.set(id, row);
    }
    if (loseNextResponse) { loseNextResponse = false; throw new Error('Simulated lost acknowledgement after commit'); }
    return { data: { ...row, ...options.responseOverride }, error: null };
  };
  const client = { rpc };
  const create = loadFunction('createLiveQuestionAnswer', {
    Crypto: { randomUUID: crypto.randomUUID }, isSupabaseAuthEnabled: () => true,
    isSyntheticActivityId: id => id.startsWith('ai:'), rawSyntheticActivityId: id => id.slice(3),
    syntheticMemberAnswerRows: loadFunction('syntheticMemberAnswerRows'), supabase: client,
    withPublicationAccount: async (userId, run) => {
      accounts.push(userId);
      if (userId !== member) throw new Error('Account changed before submission');
      return run({ userId, client, assertCurrent: () => {
        if (options.accountChanged) throw new Error('Account changed during submission');
      } });
    },
  });
  return { rows, calls, accounts, create };
}
function selectAttempt(previous, nextBody, nextQuestion = questionId, user = member) {
  const start = detail.indexOf('    const previousSubmission = pendingAnswerSubmissionRef.current;');
  const end = detail.indexOf('    pendingAnswerSubmissionRef.current = submission;', start);
  assert(start >= 0 && end > start);
  return evaluate('(function () {' + detail.slice(start, end) + '\nreturn submission;})()', {
    pendingAnswerSubmissionRef: { current: previous }, body: nextBody, questionId: nextQuestion,
    liveCurrentUserId: user, Crypto: { randomUUID: crypto.randomUUID },
  });
}
const tests = [];
const test = (name, run) => tests.push({ name, run });

test('Lost acknowledgement followed by retry returns one server object', async () => {
  const s = scenario({ loseNextResponse: true });
  await assert.rejects(s.create(questionId, body, member, attempt), /lost acknowledgement/);
  const result = await s.create(questionId, body, member, attempt);
  assert.equal(s.rows.size, 1, 'Retry created a duplicate answer');
  assert.equal(result.id, attempt);
  assert.equal(s.calls.length, 2);
});
test('The supplied attempt ID and question are forwarded to the RPC', async () => {
  const s = scenario(); await s.create(questionId, body, member, attempt);
  assert.equal(s.calls[0].args.client_action_id_value, attempt);
  assert.equal(s.calls[0].args.question_activity_id_value, questionId.slice(3));
});
test('An explicit new attempt can intentionally send the same text again', async () => {
  const s = scenario();
  await s.create(questionId, body, member, attempt);
  await s.create(questionId, body, member, crypto.randomUUID());
  assert.equal(s.rows.size, 2);
});
test('The synthetic write is bound to the expected member account', async () => {
  const s = scenario(); await s.create(questionId, body, member, attempt);
  assert.deepEqual(s.accounts, [member]);
});
test('A mismatched account does not reach the server', async () => {
  const s = scenario(); await assert.rejects(s.create(questionId, body, 'other-member', attempt), /Account changed/);
  assert.equal(s.calls.length, 0);
});
test('Account change while awaiting a response rejects success', async () => {
  const s = scenario({ accountChanged: true });
  await assert.rejects(s.create(questionId, body, member, attempt), /Account changed/);
});
for (const [key, value] of [['id', 'wrong-id'], ['questionId', 'ai:wrong-question'], ['authorId', 'other-member']]) {
  test('A response with an incorrect ' + key + ' is not accepted', async () => {
    const s = scenario({ responseOverride: { [key]: value } });
    await assert.rejects(s.create(questionId, body, member, attempt), /Invalid created AI test answer payload/);
  });
}
test('Unavailable new RPC never silently falls back to non-idempotent writing', async () => {
  const s = scenario({ rpcError: { code: 'PGRST202', message: 'Function unavailable' } });
  await assert.rejects(s.create(questionId, body, member, attempt), error => error.code === 'PGRST202');
  assert.equal(s.calls.length, 1); assert.equal(s.rows.size, 0);
});
test('Unchanged draft retries reuse the attempt ID', () => {
  const previous = { body, questionId, userId: member, clientActionId: attempt };
  assert.equal(selectAttempt(previous, body).clientActionId, attempt);
});
test('An edited draft uses a fresh attempt ID', () => {
  assert.notEqual(selectAttempt({ body, questionId, userId: member, clientActionId: attempt }, body + ' Edited.').clientActionId, attempt);
});
test('The same text in a different question uses a fresh attempt ID', () => {
  assert.notEqual(selectAttempt({ body, questionId, userId: member, clientActionId: attempt }, body, 'ai:other-question').clientActionId, attempt);
});
test('The same text after an account change uses a fresh attempt ID', () => {
  assert.notEqual(selectAttempt({ body, questionId, userId: member, clientActionId: attempt }, body, questionId, 'other-member').clientActionId, attempt);
});
test('The mutation uses the captured target and author, not a later screen context', async () => {
  const tree = ts.createSourceFile('question-detail.tsx', detail, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let mutation;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'createAnswerMutation') mutation = node;
    ts.forEachChild(node, visit);
  }
  visit(tree); assert(mutation);
  const option = mutation.initializer.arguments[0].properties.find(item => item.name?.getText(tree) === 'mutationFn');
  let args;
  const fn = evaluate('(' + option.initializer.getText(tree) + ')', {
    questionId: 'ai:later-question', liveCurrentUserId: 'later-member',
    createLiveQuestionAnswer: (...values) => { args = values; },
  });
  await fn({ body, questionId, userId: member, clientActionId: attempt });
  assert.deepEqual(args, [questionId, body, member, attempt]);
});

(async () => {
  const results = [];
  for (const item of tests) {
    try { await item.run(); results.push({ name: item.name, status: 'PASS' }); }
    catch (error) { results.push({ name: item.name, status: 'FAIL', message: error.message }); }
  }
  const result = { taskId: 'B01', criterion: 'S13 / A03 retry', at: new Date().toISOString(),
    status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL',
    scope: 'Actual app source in an isolated RPC/account harness. Not native or live-server acceptance.',
    sourceSha256: crypto.createHash('sha256').update(source).digest('hex'),
    detailSha256: crypto.createHash('sha256').update(detail).digest('hex'), results };
  if (process.argv[2]) {
    const output = path.resolve(root, process.argv[2]);
    assert(output.startsWith(path.join(root, 'docs/verification') + path.sep));
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'PASS') process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
