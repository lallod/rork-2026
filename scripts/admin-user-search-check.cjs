const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = new Map();
let searchEffect;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node.getText(source));
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
    && node.arguments[0]?.getText(source).includes('void loadUserSearch(0)')) searchEffect = node.arguments[0].getText(source);
  ts.forEachChild(node, visit);
}
visit(source);
function bind(names, globals = {}) {
  for (const name of names) assert.ok(functions.has(name), name);
  return evaluate(`${names.map(name => functions.get(name)).join('\n')}\nexport {${names.join(',')}};`, filename, { globals });
}
const queryHelpers = bind(['normalizeAdminProfileSearchTerm', 'searchAdminUsers', 'fetchAdminUsersPage'], { ADMIN_USER_PAGE_SIZE: 50 });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { resolve, promise };
}
function fixture() {
  const state = { rows: [], total: null, busy: false, status: null, calls: [] };
  const version = { current: 0 };
  const response = { value: Promise.resolve({ rows: [{ user_id: 'active-user' }], total: 1 }) };
  const globals = {
    isAdmin: true, adminSupabase: {}, userSearchVersionRef: version,
    setUserSearchRows: update => { state.rows = typeof update === 'function' ? update(state.rows) : update; },
    setUserSearchTotal: value => { state.total = value; },
    setIsUserSearchBusy: value => { state.busy = value; },
    setStatus: value => { state.status = value; },
    withAdminLoadTimeout: value => value,
    searchAdminUsers: (...args) => { state.calls.push(args.slice(1)); return response.value; },
  };
  const load = (search = '', statusFilter = 'all', typeFilter = 'all', offset = 0) =>
    bind(['loadUserSearch'], { ...globals, search, statusFilter, typeFilter }).loadUserSearch(offset);
  return { state, version, response, load, globals };
}
const results = [];
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const [name, search, status, role] of [
    ['status-only filter', '', 'active', 'all'],
    ['role-only filter', '', 'all', 'super_admin'],
    ['combined filters without search', '', 'active', 'super_admin'],
    ['one-character search with status filter', 'A', 'active', 'all'],
    ['text-only search', 'Aram', 'all', 'all'],
  ]) await check(name, async () => {
    const f = fixture(); await f.load(search, status, role);
    assert.equal(f.state.calls.length, 1);
    assert.deepEqual(f.state.calls[0], [search, status, role, 0]);
    assert.equal(f.state.rows[0].user_id, 'active-user');
    assert.equal(f.state.total, 1); assert.equal(f.state.busy, false);
  });
  await check('empty or short unfiltered search does not query', async () => {
    const f = fixture(); await f.load(); await f.load('A');
    assert.equal(f.state.calls.length, 0); assert.equal(f.state.rows.length, 0);
  });
  await check('filter-only query applies exact status and role with pagination', async () => {
    const calls = [];
    const client = { rpc: async (name, args) => {
      calls.push([name, JSON.parse(JSON.stringify(args))]);
      return { data: { rows: [{ user_id: 'active-user' }], total: 1 }, error: null };
    } };
    const result = await queryHelpers.searchAdminUsers(client, '', 'active', 'super_admin', 50);
    assert.equal(result.total, 1);
    assert.deepEqual(calls, [['admin_search_profiles', {
      search_term: null, status_filter: 'active', role_filter: 'super_admin', row_offset: 50, row_limit: 50,
    }]]);
    await queryHelpers.fetchAdminUsersPage(client, 100);
    assert.deepEqual(calls[1], ['admin_search_profiles', {
      search_term: null, status_filter: null, role_filter: null, row_offset: 100, row_limit: 50,
    }]);
  });
  await check('missing or malformed RPC result is not silently treated as an empty page', async () => {
    for (const data of [null, {}, { rows: [], total: -1 }, { rows: [], total: '1' }]) {
      await assert.rejects(queryHelpers.searchAdminUsers({ rpc: async () => ({ data, error: null }) }, '', 'active', 'all', 0), /Invalid admin profile/);
    }
    await assert.rejects(queryHelpers.searchAdminUsers({ rpc: async () => ({ data: null, error: new Error('Access denied') }) }, '', 'active', 'all', 0), /Access denied/);
  });
  await check('clearing search invalidates an in-flight response', async () => {
    const f = fixture(); const pending = deferred(); f.response.value = pending.promise;
    const old = f.load('Aram'); await f.load();
    pending.resolve({ rows: [{ user_id: 'stale' }], total: 1 }); await old;
    assert.equal(f.state.rows.length, 0); assert.equal(f.state.total, null); assert.equal(f.state.busy, false);
  });
  await check('newer filter response wins over a slow previous search', async () => {
    const f = fixture(); const pending = deferred(); f.response.value = pending.promise;
    const old = f.load('Aram'); f.response.value = Promise.resolve({ rows: [{ user_id: 'new' }], total: 1 });
    await f.load('', 'active'); pending.resolve({ rows: [{ user_id: 'stale' }], total: 5 }); await old;
    assert.equal(f.state.rows[0].user_id, 'new'); assert.equal(f.state.total, 1); assert.equal(f.state.busy, false);
  });
  await check('filter changes invalidate old work before the debounce fires', () => {
    assert.ok(searchEffect); const f = fixture(); let canceled = false;
    const effect = evaluate(`export const run = ${searchEffect};`, filename, { globals: {
      ...f.globals, isUserServerSearch: true, loadUserSearch: () => {},
      window: { setTimeout: () => 42, clearTimeout: id => { assert.equal(id, 42); canceled = true; } },
    } }).run;
    const cleanup = effect(); const before = f.version.current; cleanup();
    assert.equal(canceled, true); assert.ok(f.version.current > before);
  });
  await check('pagination deduplicates overlapping results', async () => {
    const f = fixture(); await f.load('Aram');
    f.response.value = Promise.resolve({ rows: [{ user_id: 'active-user' }, { user_id: 'next-user' }], total: 2 });
    await f.load('Aram', 'all', 'all', 50);
    assert.deepEqual(Array.from(f.state.rows, row => row.user_id), ['active-user', 'next-user']);
  });
  await check('errors are shown and busy state clears', async () => {
    const f = fixture(); f.response.value = Promise.reject(new Error('Fixture request failed'));
    await f.load('Aram'); assert.ok(f.state.status); assert.equal(f.state.busy, false);
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
