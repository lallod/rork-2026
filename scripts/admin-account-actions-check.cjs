const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = new Map();
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
function fixture(confirmed, overrides = {}) {
  const calls = [];
  const prompts = [];
  const states = [];
  const globals = {
    Error,
    data: { users: [{ user_id: 'member-id', display_name: 'Member name' }] },
    userSearchRows: [], userDetail: null, selectedUserId: null,
    confirmAccountAction: async details => { prompts.push(JSON.stringify(details)); return typeof confirmed === 'function' ? confirmed(details) : confirmed; },
    window: { confirm: () => { throw new Error('Native browser confirmation must not be used'); } },
    adminSupabase: { functions: { invoke: async (...args) => { calls.push(args); return { error: null }; } } },
    setStatus: value => states.push(['status', value]),
    setActionBusyId: value => states.push(['busy', value]),
    setAuthActionBusyId: value => states.push(['authBusy', value]),
    loadDashboard: async () => { calls.push(['refresh']); },
    setUserDetail: value => states.push(['detail', value]),
    fetchUserDetail: async () => ({ profile: { user_id: 'member-id' } }),
    ...overrides,
  };
  const names = ['describeUserActionTarget', 'updateUserStatus', 'sendPasswordReset'].filter(name => functions.has(name));
  const handlers = evaluate(`${names.map(name => functions.get(name)).join('\n')}\nexport {${names.join(',')}};`, filename, { globals });
  return { ...handlers, calls, prompts, states };
}
const results = [];
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const status of ['active', 'hidden', 'suspended', 'deleted']) {
    await check(`cancel ${status} makes no request or state change`, async () => {
      const f = fixture(false); await f.updateUserStatus('member-id', status);
      assert.equal(f.prompts.length, 1); assert.match(f.prompts[0], /Member name/);
      assert.match(f.prompts[0], /member-id/); assert.equal(f.calls.length, 0); assert.equal(f.states.length, 0);
    });
    await check(`confirm ${status} keeps the original endpoint and payload`, async () => {
      const f = fixture(true); await f.updateUserStatus('member-id', status);
      assert.equal(f.prompts.length, 1);
      assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [
        ['admin-update-user-status', { body: { userId: 'member-id', status } }], ['refresh'],
      ]);
      assert.deepEqual(f.states.at(-1), ['busy', null]);
    });
  }
  await check('soft-delete confirmation says it is reversible and not permanent deletion', async () => {
    const f = fixture(false); await f.updateUserStatus('member-id', 'deleted');
    assert.match(f.prompts[0], /restor/i); assert.match(f.prompts[0], /not permanently/i);
  });
  await check('search results and detail-only targets keep their own identity', async () => {
    const search = fixture(false, { userSearchRows: [{ user_id: 'search-id', display_name: 'Search member' }] });
    await search.updateUserStatus('search-id', 'hidden'); assert.match(search.prompts[0], /Search member/);
    const detail = fixture(false, { userDetail: { profile: { user_id: 'detail-id', display_name: 'Detail member' } } });
    await detail.updateUserStatus('detail-id', 'hidden'); assert.match(detail.prompts[0], /Detail member/);
    await detail.updateUserStatus('unknown-id', 'hidden'); assert.match(detail.prompts[1], /unknown-id/);
    assert.doesNotMatch(detail.prompts[1], /Detail member/);
  });
  await check('cancel password email does not send or reload', async () => {
    const f = fixture(false); await f.sendPasswordReset('member-id', 'member@example.invalid');
    assert.equal(f.prompts.length, 1); assert.match(f.prompts[0], /member@example\.invalid/);
    assert.match(f.prompts[0], /member-id/); assert.equal(f.calls.length, 0); assert.equal(f.states.length, 0);
  });
  await check('confirmed password email retains endpoint, recipient and detail reload', async () => {
    const f = fixture(true, { selectedUserId: 'member-id' });
    await f.sendPasswordReset('member-id', 'member@example.invalid');
    assert.equal(f.prompts.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [['admin-auth-user-action', {
      body: { action: 'send_password_reset', userId: 'member-id', email: 'member@example.invalid' },
    }]]);
    assert.ok(f.states.some(([key]) => key === 'detail')); assert.deepEqual(f.states.at(-1), ['authBusy', null]);
  });
  await check('missing email cannot send or ask for confirmation', async () => {
    const f = fixture(true); await f.sendPasswordReset('member-id', null);
    assert.equal(f.prompts.length, 0); assert.equal(f.calls.length, 0);
    assert.ok(f.states.some(([key, value]) => key === 'status' && /no email/.test(value)));
  });
  await check('server rejection stays visible and never refreshes as success', async () => {
    const f = fixture(true, { adminSupabase: { functions: { invoke: async () => ({ error: new Error('Access denied') }) } } });
    await f.updateUserStatus('member-id', 'hidden');
    assert.ok(f.states.some(([key, value]) => key === 'status' && value === 'Access denied'));
    assert.equal(f.calls.length, 0); assert.deepEqual(f.states.at(-1), ['busy', null]);
  });
  for (const [handler, args] of [
    ['updateUserStatus', ['member-id', 'hidden']],
    ['sendPasswordReset', ['member-id', 'member@example.invalid']],
  ]) {
    await check(`${handler} waits for explicit asynchronous confirmation`, async () => {
      let decide;
      const f = fixture(() => new Promise(resolve => { decide = resolve; }));
      const running = f[handler](...args);
      await Promise.resolve();
      assert.equal(f.prompts.length, 1); assert.equal(f.calls.length, 0); assert.equal(f.states.length, 0);
      decide(false); await running;
      assert.equal(f.calls.length, 0); assert.equal(f.states.length, 0);
    });
  }
  await check('account dialog is bound to current administrator, section and selected target', async () => {
    assert.match(source.text, /request: confirmAccountAction, dialog: accountActionDialog/);
    assert.match(source.text, /isAdmin \? `\$\{profile\?\.user_id\}:\$\{profile\?\.role\}:\$\{activeSection\}:\$\{selectedUserId \?\? "list"\}` : null/);
    assert.match(source.text, /\{accountActionDialog\}/);
    assert.doesNotMatch(functions.get('updateUserStatus') + functions.get('sendPasswordReset'), /window\.confirm/);
  });
  const summary = { scope: 'isolated source handlers; no network, users, credentials or email', passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, results };
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
