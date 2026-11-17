const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const filename = 'apps/web/app/admin/LaunchCenter.tsx';
const content = fs.readFileSync(path.resolve(__dirname, '..', filename), 'utf8');
const source = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const results = [];
function functions(names, globals) {
  const found = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) found.push(node.getText(source));
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(found.length, names.length);
  return evaluate(`${found.join('\n')}\nexport {${names.join(',')}};`, filename, { globals });
}
const { node, source: definitionsSource } = variableInitializer(filename, 'launchTaskDefinitions');
const definitions = evaluate(`export const definitions = ${node.getText(definitionsSource)};`, filename).definitions;
const helpers = functions(['createDefaultTasks', 'mergeTaskProgress', 'formatUpdatedAt'], { launchTaskDefinitions: definitions });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function fixture(mode = 'supabase', persist = () => {}) {
  const tasksRef = { current: helpers.createDefaultTasks().slice(0, 2).map((task, index) => ({ ...task, id: `task-${index}`, evidence: 'Fixture proof' })) };
  const state = { tasks: tasksRef.current, busy: new Set(), message: null, drafts: {}, writes: [] };
  const pendingTaskUpdates = { current: new Map() };
  const responses = new Map();
  const setTasks = update => { state.tasks = typeof update === 'function' ? update(state.tasks) : update; tasksRef.current = state.tasks; };
  const client = { from() {
    let patch;
    let taskId;
    return {
      update(value) { patch = value; return this; }, eq(_column, value) { taskId = value; return this; }, select() { return this; },
      single() { state.writes.push({ taskId, patch }); return responses.get(taskId)?.promise ?? Promise.resolve({ data: { ...state.tasks.find(task => task.id === taskId), ...patch }, error: null }); },
    };
  } };
  function handler() {
    const globals = {
      tasks: state.tasks, tasksRef, pendingTaskUpdates, syncMode: mode, client, adminUserId: 'admin-fixture',
      persistLocalTasks: persist, setTasks, commitTasks: setTasks,
      setBusyId: value => { state.busy = new Set(value ? [value] : []); },
      setBusyTaskIds: update => { state.busy = typeof update === 'function' ? update(state.busy) : update; },
      setMessage: value => { state.message = value; },
      setDrafts: update => { state.drafts = typeof update === 'function' ? update(state.drafts) : update; },
    };
    return functions(['updateTask'], globals).updateTask;
  }
  return { state, handler, responses };
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}
async function main() {
  await check('Launch guidance matches the current English and Sorani interface scope', () => {
    const languageTask = definitions.find(task => task.slug === 'accessibility-localization');
    assert.match(languageTask.description, /Sorani/);
    assert.match(languageTask.next_action, /RTL/);
    assert.ok(!content.includes('Hide unfinished Norwegian, Kurdish and Arabic choices for v1.'));
    assert.ok(!content.includes('One stable English v1 before expansion'));
  });
  await check('Malformed saved progress cannot discard valid tasks or crash the view', () => {
    const task = helpers.createDefaultTasks()[0];
    const merged = helpers.mergeTaskProgress([null, { ...task, status: 'invalid', notes: {}, evidence: null, updated_at: 'invalid' }, { ...helpers.createDefaultTasks()[1], notes: 'Retained note' }]);
    assert.equal(merged[0].status, 'todo');
    assert.equal(merged[0].notes, '');
    assert.equal(merged[0].evidence, '');
    assert.equal(merged[1].notes, 'Retained note');
    assert.doesNotThrow(() => helpers.formatUpdatedAt(merged[0].updated_at));
    assert.doesNotThrow(() => helpers.formatUpdatedAt('invalid'));
  });
  await check('Blocked browser storage leaves the task editable and reports failure', async () => {
    const f = fixture('local', () => { throw new Error('Fixture storage quota exceeded'); });
    const task = f.state.tasks[0];
    await f.handler()(task, { status: 'in_progress' });
    assert.equal(f.state.busy.size, 0);
    assert.equal(f.state.tasks[0].status, 'todo');
    assert.match(f.state.message, /storage|saved/i);
  });
  await check('A failed task save cannot roll back a different successful task', async () => {
    const f = fixture();
    const firstReply = deferred();
    f.responses.set('task-0', firstReply);
    const first = f.handler()(f.state.tasks[0], { status: 'in_progress' });
    await new Promise(resolve => setImmediate(resolve));
    await f.handler()(f.state.tasks[1], { status: 'done' });
    firstReply.resolve({ data: null, error: new Error('Fixture rejected update') });
    await first;
    assert.equal(f.state.tasks[0].status, 'todo');
    assert.equal(f.state.tasks[1].status, 'done');
    assert.equal(f.state.busy.size, 0);
  });
  await check('Thrown request failures clear the pending state and allow retry', async () => {
    const f = fixture();
    f.responses.set('task-0', { promise: Promise.reject(new Error('Fixture offline')) });
    await f.handler()(f.state.tasks[0], { status: 'in_progress' });
    assert.equal(f.state.busy.size, 0);
    assert.equal(f.state.tasks[0].status, 'todo');
    f.responses.delete('task-0');
    await f.handler()(f.state.tasks[0], { status: 'in_progress' });
    assert.equal(f.state.tasks[0].status, 'in_progress');
  });
  await check('Newer unsaved text remains after an earlier blur save', async () => {
    const f = fixture();
    const response = deferred();
    f.responses.set('task-0', response);
    const task = f.state.tasks[0];
    f.state.drafts = { [task.slug]: { notes: 'Submitted note' } };
    const saving = f.handler()(task, { notes: 'Submitted note' });
    await new Promise(resolve => setImmediate(resolve));
    f.state.drafts[task.slug].notes = 'Still typing a newer note';
    response.resolve({ data: { ...task, notes: 'Submitted note' }, error: null });
    await saving;
    assert.equal(f.state.drafts[task.slug].notes, 'Still typing a newer note');
    const fields = [];
    function visit(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ['textarea', 'input'].includes(node.tagName.getText(source))) {
        const text = node.getText(source);
        if (text.includes('task.notes') || text.includes('task.evidence')) fields.push(node);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(fields.length, 2);
    for (const field of fields) {
      const text = field.getText(source);
      assert.ok(/\bvalue=/.test(text) && /\bonChange=/.test(text), 'Draft fields must be controlled');
      assert.ok(!text.includes('task.updated_at'), 'A timestamp key remounts the active input');
    }
  });
  await check('Completion still requires evidence and not-applicable requires notes', async () => {
    const f = fixture();
    const task = { ...f.state.tasks[0], evidence: '', notes: '' };
    f.state.tasks[0] = task;
    await f.handler()(task, { status: 'done' });
    assert.equal(f.state.writes.length, 0);
    await f.handler()(task, { status: 'not_applicable' });
    assert.equal(f.state.writes.length, 0);
  });
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FINDINGS', checks: results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
