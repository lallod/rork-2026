const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['moderateReport', 'moderateContent', 'updateSafetyRow'];
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) functions.push(node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(functions.length, names.length);
function fixture(confirmation, error = null) {
  const calls = [], prompts = [], states = [];
  const globals = {
    Error,
    runModeration: async (operation, command, message) => {
      prompts.push(message);
      const approved = await (typeof confirmation === 'function' ? confirmation() : confirmation);
      if (!approved || error) return false;
      calls.push([{content:'admin-moderate-content',report:'moderate-report',safety:'admin-update-safety-data'}[operation], {body:command}]);
      return true;
    },
    adminSupabase: { functions: { invoke: async (...args) => { calls.push(args); return { error }; } } },
    setStatus: value => states.push(['status', value]),
    setActionBusyId: value => states.push(['busy', value]),
    selectedServiceId: null, selectedVerificationId: null, selectedUserId: null,
    selectedEventId: null, selectedQuestionId: null, selectedPostId: null, selectedStoryId: null,
    selectedReportId: null, detailLoadVersionRef: { current: 0 },
    loadDashboard: async () => { calls.push(['refresh']); },
  };
  return { ...evaluate(`${functions.join('\n')}\nexport {${names.join(',')}};`, filename, { globals }), calls, prompts, states };
}
const cases = [];
for (const status of ['approved', 'rejected', 'hidden']) {
  cases.push({ name: `report ${status}`, handler: 'moderateReport', args: ['report-id', status, 'Reviewed note'],
    endpoint: 'moderate-report', payload: { reportId: 'report-id', status, resolutionNote: 'Reviewed note' }, target: 'report-id' });
}
for (const targetType of ['profile_verification', 'profile_photo', 'service_provider', 'service', 'service_offering', 'service_listing', 'service_review', 'event', 'question', 'answer', 'post', 'post_comment', 'story']) {
  cases.push({ name: `${targetType} moderation`, handler: 'moderateContent', args: [targetType, 'content-id', 'hidden'],
    endpoint: 'admin-moderate-content', payload: { targetType, targetId: 'content-id', status: 'hidden' }, target: 'content-id' });
}
for (const prefix of ['deactivate', 'restore']) {
  for (const [kind, ids] of [['block', { blockId: 'block-id' }], ['profile_hide', { viewerId: 'viewer-id', hiddenUserId: 'hidden-id' }], ['post_hide', { userId: 'viewer-id', postId: 'post-id' }]]) {
    const payload = { action: `${prefix}_${kind}`, ...ids };
    cases.push({ name: payload.action, handler: 'updateSafetyRow', args: [payload], endpoint: 'admin-update-safety-data', payload, target: Object.values(ids)[0] });
  }
}
const results = [];
async function check(name, test) {
  try { await test(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const item of cases) {
    await check(`cancel: ${item.name}`, async () => {
      const f = fixture(false); await f[item.handler](...item.args);
      assert.equal(f.prompts.length, 1); assert.ok(JSON.stringify(f.prompts[0]).includes(item.target));
      assert.deepEqual(f.calls, []); assert.deepEqual(f.states, []);
    });
    await check(`confirm: ${item.name}`, async () => {
      const f = fixture(true); await f[item.handler](...item.args);
      assert.equal(f.prompts.length, 1);
      assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [[item.endpoint, { body: item.payload }], ['refresh']]);
      assert.deepEqual(f.states.at(-1), ['busy', null]);
    });
  }
  for (const handler of names) {
    const item = cases.find(row => row.handler === handler);
    await check(`waits for explicit choice: ${handler}`, async () => {
      let decide;
      const f = fixture(() => new Promise(resolve => { decide = resolve; }));
      const running = f[handler](...item.args);
      await Promise.resolve();
      assert.deepEqual(f.calls, []); assert.deepEqual(f.states, []);
      decide(false); await running; assert.deepEqual(f.calls, []);
    });
    await check(`unconfirmed controller does not refresh or report success: ${handler}`, async () => {
      const f = fixture(true, new Error('Access denied')); await f[handler](...item.args);
      assert.equal(f.calls.length, 0);
      assert.deepEqual(f.states, []);
    });
  }
  await check('report hide explains its additional target effect', async () => {
    const f = fixture(false); await f.moderateReport('report-id', 'hidden');
    assert.match(JSON.stringify(f.prompts[0]), /reported target/i);
    assert.match(JSON.stringify(f.prompts[0]), /conversation|message/i);
  });
  await check('block removal warns about contact and both hide targets are identified', async () => {
    const f = fixture(false); await f.updateSafetyRow({ action: 'deactivate_block', blockId: 'block-id' });
    assert.match(JSON.stringify(f.prompts[0]), /contact/i);
    await f.updateSafetyRow({ action: 'restore_profile_hide', viewerId: 'viewer-id', hiddenUserId: 'hidden-id' });
    assert.match(JSON.stringify(f.prompts[1]), /viewer-id/); assert.match(JSON.stringify(f.prompts[1]), /hidden-id/);
  });
  const result = { scope: 'Isolated actual source handlers, stubbed moderation controller. Controller/transport acceptance is a separate suite; no network or real data', sourceSha256: crypto.createHash('sha256').update(source.text).digest('hex'),
    passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, results };
  const record = process.argv.find(arg => arg.startsWith('--record='))?.slice(9);
  if (record) {
    assert.match(record, /^(before|after)$/);
    const folder = path.resolve('docs/verification/c03-moderation-protocol-2026-10-09/handlers');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${record}.json`), JSON.stringify(result, null, 2), { flag: 'wx' });
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
