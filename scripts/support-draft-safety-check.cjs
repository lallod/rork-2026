const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ts, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/settings-detail.tsx';
const sourceText = fs.readFileSync(file, 'utf8');
const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true);
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function declaration(name) {
  let target;
  function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === name) target = node; ts.forEachChild(node, visit); }
  visit(source); assert.ok(target, `Missing ${name}`); return target.getText(source);
}
function expression(name, globals) {
  const { node, source: parsed } = variableInitializer(file, name);
  return evaluate(`module.exports = ${node.getText(parsed)}`, 'support-expression.ts', { globals });
}
function fixture(options = {}) {
  let current = true;
  const effects = [], calls = [];
  const globals = {
    settingsAccount: { userId: 'owner-a', isCurrent: () => current },
    supportPending: { current: false }, supportAttempted: { current: false },
    supportDetails: 'Private support details', supportTopic: 'Safety', supportProfileReady: true,
    isLiveMode: !options.local, currentUser: { id: 'owner-a', name: 'A' },
    randomUUID: () => 'fixture-id',
    draftNavigation: { allowSavedExit: () => effects.push(['allowExit']) },
    queryClient: { invalidateQueries: () => { calls.push(['cache']); return options.cache?.() ?? Promise.resolve(); } },
    queryKeys: { moderation: { queue: ['moderation'] } },
    createLiveReport: async (payload, owner) => { calls.push(['create', payload, owner]); await options.create?.(); return 'report-a'; },
    saveSupportRequest: async (request, account, onWrite) => {
      calls.push(['read', request, account.userId]); await options.read?.();
      if (!account.isCurrent()) throw new Error('Not signed in');
      onWrite(); calls.push(['save']); await options.save?.();
    },
  };
  for (const name of ['IsSubmitting', 'Submitted', 'SubmissionUncertain', 'SupportNotice', 'SupportTopic', 'SupportDetails']) {
    globals[`set${name}`] = value => effects.push([name, value]);
  }
  return { globals, calls, effects, stale: () => { current = false; },
    run: (name = 'submitSupportRequest', ...args) => evaluate(`module.exports = ${declaration(name)}`, 'support-function.ts', { globals })(...args) };
}
function storageFixture(raw = null, options = {}) {
  let value = raw, current = true;
  const writes = [], reads = [];
  const save = evaluate(`let supportStorageWrite = Promise.resolve(); module.exports = ${declaration('saveSupportRequest')}`, 'support-storage.ts', { globals: {
    SUPPORT_REQUESTS_STORAGE_KEY: 'fixture',
    AsyncStorage: {
      async getItem() { reads.push('read'); await options.read?.(); return value; },
      async setItem(_key, next) { writes.push(next); await options.write?.(); value = next; },
    },
  } });
  const account = { userId: 'owner-a', isCurrent: () => current };
  return { writes, reads, value: () => value, stale: () => { current = false; },
    save: (id = 'new', owner = 'owner-a', onWrite = () => {}) => save({ id, userId: owner, userName: 'A', topic: 'Safety', details: 'Support details', status: 'open' }, account, onWrite) };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const action of ['submitSupportRequest', 'changeSupportTopic', 'changeSupportDetails']) {
    await test(`${action}: stale callbacks cannot write`, async () => {
      const f = fixture(); f.stale(); await f.run(action, 'Changed'); assert.deepEqual(f.calls, []); assert.deepEqual(f.effects, []);
    });
    for (const ref of ['supportPending', 'supportAttempted']) await test(`${action}: ${ref} prevents same-render edits or resubmission`, async () => {
      const f = fixture(); f.globals[ref].current = true; await f.run(action, 'Changed'); assert.deepEqual(f.calls, []); assert.deepEqual(f.effects, []);
    });
  }
  for (const local of [true, false]) {
    await test(`${local ? 'local' : 'live'} rapid double submit writes once and confirmed callbacks stay locked`, async () => {
      const gate = deferred(), phase = local ? 'save' : 'create';
      const f = fixture({ local, [phase]: () => gate.promise });
      const first = f.run(); const second = f.run(); await tick(); gate.resolve(); await first; await second; await f.run();
      assert.equal(f.calls.filter(call => call[0] === phase).length, 1);
      assert.ok(f.effects.some(([name, value]) => name === 'Submitted' && value === true));
      assert.ok(f.effects.some(([name]) => name === 'allowExit'));
      assert.equal(f.globals.supportPending.current, false);
      const payload = f.calls.find(call => call[0] === (local ? 'read' : 'create'));
      assert.equal(payload[2], 'owner-a'); assert.equal(payload[1].details, 'Private support details');
    });
    await test(`${local ? 'local' : 'live'} uncertain write retains text, disables repeat, and shows no private error`, async () => {
      const phase = local ? 'save' : 'create';
      const f = fixture({ local, [phase]: async () => { throw new Error('private server error'); } });
      await f.run(); await f.run();
      assert.equal(f.calls.filter(call => call[0] === phase).length, 1);
      assert.ok(f.effects.some(([name, value]) => name === 'SubmissionUncertain' && value));
      assert.equal(f.effects.some(([name]) => ['Submitted', 'SupportDetails', 'allowExit'].includes(name)), false);
      assert.equal(JSON.stringify(f.effects).includes('private server error'), false);
    });
  }
  for (const phase of ['read', 'save', 'create']) for (const fail of [false, true]) await test(`Late ${phase} ${fail ? 'failure' : 'success'} cannot affect another account`, async () => {
    const gate = deferred(), f = fixture({ local: phase !== 'create', [phase]: async () => { await gate.promise; if (fail) throw new Error('failure'); } });
    const pending = f.run(); await tick(); const count = f.effects.length; f.stale(); gate.resolve(); await pending;
    assert.equal(f.effects.length, count); assert.equal(f.calls.some(call => call[0] === 'cache'), false);
    if (phase === 'read') assert.equal(f.calls.some(call => call[0] === 'save'), false);
  });
  for (const cache of [() => { throw new Error('cache failure'); }, () => Promise.reject(new Error('cache failure'))]) await test('Cache failure cannot undo confirmed support', async () => {
    const f = fixture({ cache }); await f.run(); await tick();
    assert.ok(f.effects.some(([name, value]) => name === 'Submitted' && value));
    assert.equal(f.effects.some(([name]) => name === 'SubmissionUncertain'), false);
  });
  await test('Read failure can retry without destroying the support draft', async () => {
    let fail = true;
    const f = fixture({ local: true, read: async () => { if (fail) throw new Error('read failure'); } });
    await f.run(); assert.equal(f.globals.supportAttempted.current, false); assert.equal(f.calls.some(call => call[0] === 'save'), false);
    fail = false; await f.run(); assert.equal(f.calls.filter(call => call[0] === 'save').length, 1);
  });
  for (const details of ['', '   ', 'too short', 'x'.repeat(601)]) await test(`Invalid detail length ${details.length} cannot start a write`, async () => {
    const f = fixture(); f.globals.supportDetails = details; await f.run(); assert.deepEqual(f.calls, []);
  });
  await test('Unready profile cannot submit', async () => {
    const f = fixture(); f.globals.supportProfileReady = false; await f.run(); assert.deepEqual(f.calls, []);
  });
  await test('Only the matching, loaded authenticated profile is eligible', () => {
    const state = { supportOwnerId: 'a', isLiveMode: true, isCurrentUserLoading: false, isCurrentUserError: false, currentUser: { id: 'a' }, isSameLiveUserId: (a, b) => a === b };
    assert.equal(expression('supportProfileReady', state), true);
    for (const values of [{ supportOwnerId: '' }, { currentUser: { id: 'b' } }, { isCurrentUserLoading: true }, { isCurrentUserError: true }]) assert.equal(expression('supportProfileReady', { ...state, ...values }), false);
  });
  await test('Account/mode changes remount support but loading and profile refresh do not', () => {
    const state = { authUserId: 'a', dataSourceMode: 'live', currentUser: { id: 'a' } };
    const key = expression('supportFormKey', state);
    assert.notEqual(expression('supportFormKey', { ...state, authUserId: 'b' }), key);
    assert.notEqual(expression('supportFormKey', { ...state, dataSourceMode: 'local' }), key);
    assert.equal(expression('supportFormKey', { ...state, currentUser: { id: 'loading' }, isCurrentUserLoading: true }), key);
    assert.match(sourceText, /<SupportRequestFields key=\{supportFormKey\}/);
    assert.match(sourceText, /sectionKey !== "help" && usingLiveData/);
  });
  await test('Text, whitespace and topic-only drafts are guarded; confirmed requests are clean', () => {
    const state = { submitted: false, supportDetails: '', supportTopic: 'Account' };
    assert.equal(expression('hasSupportDraft', state), false);
    for (const change of [{ supportDetails: ' ' }, { supportDetails: 'draft' }, { supportTopic: 'Safety' }]) {
      assert.equal(expression('hasSupportDraft', { ...state, ...change }), true);
      assert.equal(expression('hasSupportDraft', { ...state, ...change, submitted: true }), false);
    }
    assert.match(sourceText, /useUnsavedChanges\(hasSupportDraft, isSubmitting, settingsAccount.isCurrent/);
    assert.match(sourceText, /isBusy: \(\) => supportPending.current/);
  });
  for (const raw of ['', '{broken', '{}', 'null', '[null]', '[{"id":"old"}]']) await test(`Unreadable or invalid local queue stays intact: ${raw}`, async () => {
    const f = storageFixture(raw); await assert.rejects(f.save()); assert.equal(f.writes.length, 0); assert.equal(f.value(), raw);
  });
  await test('Concurrent local requests preserve both records and existing closed requests', async () => {
    const f = storageFixture(JSON.stringify([{ id: 'old', userId: 'b', topic: 'Account', details: 'Existing', status: 'closed', extra: 1 }]));
    await Promise.all([f.save('first'), f.save('second')]);
    const records = JSON.parse(f.value()); assert.deepEqual(records.map(item => item.id), ['second', 'first', 'old']); assert.equal(records[2].extra, 1);
  });
  await test('Account change during local read stops write', async () => {
    const gate = deferred(), f = storageFixture(null, { read: () => gate.promise });
    const pending = assert.rejects(f.save()); await tick(); f.stale(); gate.resolve(); await pending; assert.equal(f.writes.length, 0);
  });
  await test('Mismatched local owner cannot read or write the queue', async () => {
    const f = storageFixture(); await assert.rejects(f.save('new', 'b')); assert.deepEqual(f.reads, []); assert.deepEqual(f.writes, []);
  });
  await test('Failed local write does not stall later queue operations', async () => {
    let fail = true;
    const f = storageFixture(null, { write: async () => { if (fail) throw new Error('disk full'); } });
    await assert.rejects(f.save('failed')); fail = false; await f.save('next'); assert.deepEqual(JSON.parse(f.value()).map(item => item.id), ['next']);
  });
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results }, null, 2));
  process.exitCode = results.some(item => item.status === 'FAIL') ? 1 : 0;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
