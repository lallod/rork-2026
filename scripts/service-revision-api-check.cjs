const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/', A = '55555555-5555-4555-8555-000000000001', B = '55555555-5555-4555-8555-000000000002', ID = '55555555-5555-4555-8555-000000000003';
const original = { id: ID, ownerId: A, name: 'Neutral service', status: 'approved', revision: 'a'.repeat(32) };
function transport(options = {}) {
  const listeners = new Set(), state = { user: A, row: { ...original }, calls: [], hook: async () => {} };
  state.change = id => { state.user = id; for (const listener of listeners) listener('SIGNED_IN', id ? { user: { id } } : null); };
  const clientFor = pinned => ({ async rpc(name, args) {
    const call = { name, args, pinned }; state.calls.push(call); await state.hook('before', call);
    if (name === 'prepare_service_revision') {
      if (!options.noCommit && !options.denied) state.row = { ...state.row, status: 'pending', revision: 'b'.repeat(32) };
      await state.hook('after', call); if (options.lostAck) throw Error('lost reply');
      return { data: { status: 'pending' }, error: options.denied ? { code: options.denied } : null };
    }
    await state.hook('after', call); if (options.readError) throw Error('offline');
    return { data: options.row === undefined ? state.row : options.row, error: options.readDenied ? { code: '42501' } : null };
  } });
  const module = { createAccountSupabaseClient: clientFor, supabase: { auth: {
    getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: null }),
    getSession: async () => ({ data: { session: state.user ? { user: { id: state.user }, access_token: state.user } : null }, error: null }),
    onAuthStateChange(listener) { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
  } } };
  const account = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': module } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': module, '@/lib/supabase/accountScope': account } });
  const editing = loadSource(root + 'lib/api/serviceEditing.ts', { imports: { './publicationAccount': publication } });
  const api = loadSource(root + 'lib/api/serviceRevision.ts', { imports: { './publicationAccount': publication, './serviceEditing': editing } });
  return { state, listeners, editing, read: (id = ID, owner = A) => api.fetchServiceRevision(id, owner), prepare: (value = original) => api.prepareServiceRevision(value) };
}
const results = [], test = async (name, work) => { try { await work(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
async function main() {
  for (const action of ['read', 'prepare']) {
    await test(action + ' pins every request and releases its account listener', async () => { const f = transport(); await f[action](); assert(f.state.calls.every(c => c.pinned === A)); assert.equal(f.listeners.size, 0); });
    for (const user of [null, B]) await test(action + ' rejects missing/foreign session before requests: ' + user, async () => { const f = transport(); f.state.user = user; await assert.rejects(f[action]()); assert.equal(f.state.calls.length, 0); });
    for (const back of [false, true]) await test(action + ' rejects departure even after account return: ' + back, async () => { const f = transport(); f.state.hook = async () => { f.state.change(B); if (back) f.state.change(A); }; await assert.rejects(f[action]()); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0); });
    for (const row of [null, [], { ...original, ownerId: B }, { ...original, id: B }, { ...original, status: 'hidden' }, { ...original, revision: 'bad' }, { ...original, name: '' }, { ...original, privateExtra: 'not allowed' }]) await test(action + ' refuses malformed or wrong-owner response: ' + JSON.stringify(row), async () => { const f = transport({ row }); await assert.rejects(f[action]()); });
  }
  await test('Preparation sends only provider ID and expected content revision', async () => { const f = transport(); await f.prepare(); assert.deepEqual(f.state.calls.map(c => c.name), ['prepare_service_revision','get_service_revision_state']); assert.deepEqual(JSON.parse(JSON.stringify(f.state.calls[0].args)), { p_provider_id: ID, p_expected_revision: original.revision }); });
  await test('Success payload alone never confirms the transition', async () => { const f = transport({ noCommit: true }); await assert.rejects(f.prepare()); });
  await test('Lost committed reply is confirmed by fresh read without a second write', async () => { const f = transport({ lostAck: true }); assert.equal((await f.prepare()).status, 'pending'); assert.equal(f.state.calls.filter(c => c.name === 'prepare_service_revision').length, 1); });
  await test('Lost reply with unavailable read remains unconfirmed', async () => { await assert.rejects(transport({ lostAck: true, readError: true }).prepare()); });
  await test('Already-pending continuation is read-only', async () => { const f = transport(); f.state.row.status = 'pending'; assert.equal((await f.prepare({ ...original, status: 'pending' })).status, 'pending'); assert.deepEqual(f.state.calls.map(c => c.name), ['get_service_revision_state']); });
  await test('Reapproved service cannot be paused from an old pending continuation', async () => { const f = transport(); await assert.rejects(f.prepare({ ...original, status: 'pending' }), f.editing.ServiceEditConflictError); assert.equal(f.state.calls.length, 1); });
  await test('Changed approved version and server conflict both require reload', async () => { for (const code of [null, '40001']) { const f = transport({ noCommit: true, denied: code }); if (!code) f.state.row.revision = 'c'.repeat(32); await assert.rejects(f.prepare(), f.editing.ServiceEditConflictError); } });
  await test('HTTP 409 stale revision is confirmed by read-back without repeating the write', async () => { const f = transport({ noCommit: true, denied: 'PT409' }); f.state.row.revision = 'c'.repeat(32); await assert.rejects(f.prepare(), f.editing.ServiceEditConflictError); assert.deepEqual(f.state.calls.map(c => c.name), ['prepare_service_revision','get_service_revision_state']); });
  await test('HTTP 409 with unavailable read stays failed, never confirmed or repeated', async () => { const f = transport({ noCommit: true, denied: 'PT409', readError: true }); await assert.rejects(f.prepare(), e => e.code === 'PT409'); assert.equal(f.state.calls.length, 2); assert.equal(f.state.row.status, 'approved'); });
  for (const key of ['id','ownerId','revision','name','status']) await test('Invalid original ' + key + ' sends nothing', async () => { const f = transport(); await assert.rejects(f.prepare({ ...original, [key]: '' })); assert.equal(f.state.calls.length, 0); });
  await test('Unknown input fields never become RPC parameters', async () => { const f = transport(); await assert.rejects(f.prepare({ ...original, expiresAt: '2099' })); assert.equal(f.state.calls.length, 0); });
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  const index = process.argv.indexOf('--out'); if (index >= 0) { const target = path.resolve(process.argv[index + 1]); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
