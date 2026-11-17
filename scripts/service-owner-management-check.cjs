const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const apiFile = root + 'lib/api/services.ts';
const screenFile = root + 'app/my-services.tsx';
const hookFile = root + 'lib/services/useServiceRemoval.ts';
const removalFile = root + 'lib/api/serviceRemoval.ts';
const A = '55555555-5555-4555-8555-000000000001';
const B = '55555555-5555-4555-8555-000000000002';
const ID = '55555555-5555-4555-8555-000000000003';
const provider = { id: ID, ownerId: A, businessName: 'Fixture service' };
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const results = [];
const unhandled = [];
process.on('unhandledRejection', error => unhandled.push(String(error)));
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); } }
const { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const listingState = loadSource(root + 'lib/services/listingState.ts');

function transport(options = {}) {
  const listeners = new Set();
  const state = { user: A, calls: [], row: { id: ID, owner_id: A, deleted_at: null, status: 'pending', business_name: 'Fixture service' }, hook: async () => {} };
  state.change = (id, event = 'SIGNED_IN') => { state.user = id; for (const fn of listeners) fn(event, id ? { user: { id } } : null); };
  function clientFor(pinned) {
    return { from(table) {
      const call = { table, pinned, filters: [], write: false, single: false };
      const chain = {
        select() { return chain; }, order() { return chain; }, limit() { return chain; },
        eq(key, value) { call.filters.push([key, value]); return chain; },
        in() { return chain; }, is() { return chain; }, maybeSingle() { call.single = true; return chain; },
        update(value) { call.write = true; call.value = value; return chain; },
        then(yes, no) { return run().then(yes, no); },
      };
      async function run() {
        call.identity = pinned || state.user; state.calls.push(call); call.index = state.calls.length;
        await state.hook('before', call);
        if (call.write && !options.denied) Object.assign(state.row, call.value);
        let data = table === 'service_providers' ? (call.single ? { ...state.row } : [{ ...state.row }]) : [];
        if (options.foreign && table === 'service_providers') data = call.single ? { ...data, owner_id: B } : [{ ...state.row, owner_id: B }];
        await state.hook('after', call);
        if (call.write && options.lostAck) throw new Error('Lost acknowledgement');
        if (call.write && options.denied) return { data: null, error: new Error('Denied') };
        return options.response ? options.response(call, { data, error: null }) : { data, error: null };
      }
      return chain;
    } };
  }
  const clientModule = { createAccountSupabaseClient: clientFor, supabase: { ...clientFor(null), auth: {
    getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: null }),
    getSession: async () => ({ data: { session: state.user ? { user: { id: state.user }, access_token: state.user } : null }, error: null }),
    onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
  } } };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': clientModule } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': clientModule, '@/lib/supabase/accountScope': scope } });
  const removal = fs.existsSync(removalFile) ? loadSource(removalFile, { imports: { './publicationAccount': publication } }) : {};
  const ast = ts.createSourceFile(apiFile, fs.readFileSync(apiFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['fetchLiveOwnServiceProviders', 'deleteLiveServiceProvider', 'mapProviderRows', 'loadMediaAssets', 'categoryAudience', 'publicMediaUrl'];
  const code = ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(ast)).join('\n');
  const api = evaluate(code, apiFile, { globals: {
    ...publication, ...removal, ...listingState, supabase: clientModule.supabase, isSupabaseAuthEnabled: () => true,
    isSyntheticActivityId: id => typeof id === 'string' && id.startsWith('ai:'), syntheticActivityReadOnlyError: () => new Error('AI read only'),
    isSameLiveUserId: (a, b) => a === b, serviceCategories: [], resolvedSupabaseMediaUrl: () => '',
    attachSignedSupabaseMediaUrls: async (assets, account) => { if (assets.length) assert.equal(account.userId, A); return assets; },
  } });
  return { state, listeners, read: (user = A) => api.fetchLiveOwnServiceProviders(user), remove: (id = ID, user = A) => api.deleteLiveServiceProvider(id, user) };
}

function ui(options = {}) {
  const slots = [], prompts = [], alerts = [], writes = [], callbacks = [], effects = [];
  let cursor = 0, identity, active, key, value, currentUser = A, live = true, enabled = true;
  const cache = new Map(); let cancels = 0;
  const client = {
    async cancelQueries() { effects.push('cancel'); await options.cancel?.(++cancels); },
    setQueryData(k, next) { options.cache?.(); const s = JSON.stringify(k); cache.set(s, typeof next === 'function' ? next(cache.get(s)) : next); effects.push('cache'); },
    invalidateQueries() { effects.push('invalidate'); return options.invalidate?.() ?? Promise.resolve(); },
  };
  const confirm = (...args) => prompts.push(args[3]);
  const write = async (...args) => { writes.push(args); return options.write ? options.write() : []; };
  if (fs.existsSync(hookFile)) {
    const hook = loadSource(hookFile, { imports: {
      react: { useRef(initial) { const i = cursor++; return slots[i] ?? (slots[i] = { current: initial }); }, useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; } },
      '@tanstack/react-query': { useQueryClient: () => client }, '@/lib/api/queryKeys': { queryKeys },
      '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
      '@/lib/api/services': { deleteLiveServiceProvider: write }, '@/lib/services/localServices': { removeLocalServiceProvider: write },
      '@/lib/ui/alerts': { confirmAppAction: confirm, showAppAlert: (...args) => alerts.push(args) },
      '@/lib/settings/useSettingsAccount': { useSettingsAccount(user, mode) { const next = JSON.stringify([user, mode]); if (key !== next) { key = next; const created = {}; identity = { created, isCurrent: () => active === created }; } active = identity.created; return identity; } },
    } });
    value = { render: () => hook.useServiceRemoval(currentUser, live, enabled, options.scope || 'focused') };
  } else {
    const globals = { isLiveMode: true, liveCurrentUserId: A, queryClient: client, queryKeys,
      deleteLiveServiceProvider: write, removeLocalServiceProvider: write, confirmAppAction: confirm,
      showAppAlert: (...args) => { alerts.push(args); if (args[0] === 'Service removed') callbacks.push('removed'); } };
    const old = variableInitializer(screenFile, 'removeProviderAfterConfirmation');
    globals.removeProviderAfterConfirmation = evaluate('module.exports = ' + old.node.getText(old.source), screenFile, { globals });
    const request = variableInitializer(screenFile, 'handleRemoveProvider');
    const run = evaluate('module.exports = ' + request.node.getText(request.source), screenFile, { globals });
    value = { render: () => ({ request: run, isPending: () => false, isRemoved: () => false }) };
  }
  const renderHook = value.render;
  function render(user = A, isLive = true, isEnabled = true) { cursor = 0; currentUser = user; live = isLive; enabled = isEnabled; value = renderHook(); return value; }
  render();
  return { render, prompts, alerts, writes, callbacks, effects, cache, get value() { return value; }, leave() { active = null; }, request(item = provider) { value.request(item, () => callbacks.push('removed')); }, async confirm(index = prompts.length - 1) { prompts[index](); await tick(); await tick(); } };
}

async function main() {
  for (const action of ['read', 'remove']) {
    await test(`${action}: requests are pinned to the expected account`, async () => { const f = transport(); await f[action](); assert.ok(f.state.calls.length); assert.ok(f.state.calls.every(c => c.pinned === A)); assert.equal(f.listeners.size, 0); });
    for (const user of ['', B]) await test(`${action}: wrong/missing account dispatches nothing (${user || 'missing'})`, async () => { const f = transport(); await assert.rejects(action === 'read' ? f.read(user) : f.remove(ID, user)); assert.equal(f.state.calls.length, 0); assert.equal(f.listeners.size, 0); });
    for (const back of [false, true]) await test(`${action}: account departure${back ? ' and return' : ''} cannot report success`, async () => { const f = transport(); f.state.hook = async (phase) => { if (phase === 'after') { f.state.change(B); if (back) f.state.change(A); } }; await assert.rejects(f[action]()); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0); });
    await test(`${action}: same-account token refresh remains valid`, async () => { const f = transport(); f.state.hook = async phase => { if (phase === 'after') f.state.change(A, 'TOKEN_REFRESHED'); }; await f[action](); assert.equal(f.listeners.size, 0); });
    await test(`${action}: foreign response is rejected`, async () => { const f = transport({ foreign: true }); await assert.rejects(f[action]()); });
  }
  for (const table of ['services', 'service_offerings', 'service_listings']) await test('Owner hydration pins ' + table, async () => { const f = transport(); await f.read(); const call = f.state.calls.find(c => c.table === table); assert.equal(call?.pinned, A); });
  await test('Owner hydration: account change before media stage stops later reads', async () => { const f = transport(); f.state.hook = async (phase, call) => { if (phase === 'after' && call.table === 'services') f.state.change(B); }; await assert.rejects(f.read()); assert.equal(f.listeners.size, 0); });
  for (const id of ['', 'bad', 'ai:' + ID]) await test('Removal rejects invalid target ' + id, async () => { const f = transport(); await assert.rejects(f.remove(id)); assert.equal(f.state.calls.length, 0); });
  await test('Removal can reconcile a lost acknowledgement without repeating the write', async () => { const f = transport({ lostAck: true }); await f.remove(); assert.equal(f.state.calls.filter(c => c.write).length, 1); assert.equal(f.state.calls.length, 3); });
  await test('Retry of already removed owned service is a read, not a second write', async () => { const f = transport(); await f.remove(); await f.remove(); assert.equal(f.state.calls.filter(c => c.write).length, 1); });
  await test('Denied removal remains failed and keeps the row', async () => { const f = transport({ denied: true }); await assert.rejects(f.remove()); assert.equal(f.state.row.deleted_at, null); });
  for (const data of [null, {}, { id: ID, owner_id: B, deleted_at: '2026-11-04T00:00:00Z' }, { id: ID, owner_id: A, deleted_at: 'invalid' }]) await test('Malformed removal acknowledgement is not success ' + JSON.stringify(data), async () => { const f = transport({ response: (call, result) => call.index === 1 ? result : { data, error: null } }); await assert.rejects(f.remove()); });
  const status = variableInitializer(screenFile, 'statusLabel');
  for (const [listingStatus, verified, adminReviewed, expected] of [
    ['pending_payment', true, true, 'Payment pending'], ['pending_review', true, true, 'Pending review'],
    ['active', true, true, 'Active'], ['expired', true, true, 'Expired'], ['cancelled', true, true, 'Cancelled'],
    ['rejected', false, false, 'Not approved'], ['draft', false, false, 'Draft'], [undefined, true, true, 'Not active'],
  ]) await test(`Owner status ${listingStatus} is based on the listing, not historic approval`, () => {
    const actual = evaluate('module.exports = ' + status.node.getText(status.source), screenFile, { globals: { ...listingState, now: Date.now(), provider: { listingStatus, verified, adminReviewed } } }); assert.equal(actual, expected);
  });
  for (const live of [true, false]) await test('Removal confirmation and duplicate lock: ' + (live ? 'live' : 'local'), async () => {
    const gate = deferred(), f = ui({ write: () => gate.promise }); f.render(A, live); f.request(); assert.equal(f.writes.length, 0); f.prompts[0](); f.prompts[0](); await tick(); assert.equal(f.writes.length, 1); assert.deepEqual(f.writes[0], [ID, A]); f.render(A, live); assert.equal(f.value.isPending(ID), true); gate.resolve([]); await tick(); await tick(); f.render(A, live); assert.equal(f.value.isRemoved(ID), true); assert.equal(f.callbacks.length, 1);
  });
  for (const kind of ['foreign', 'ownerless', 'disabled']) await test('UI rejects ' + kind + ' removal', () => { const f = ui(); f.render(A, true, kind !== 'disabled'); f.request({ ...provider, ownerId: kind === 'foreign' ? B : kind === 'ownerless' ? '' : A }); assert.equal(f.prompts.length, 0); });
  for (const phase of ['dialog', 'cancel', 'write', 'cache']) for (const departure of ['account', 'return', 'unmount']) await test(`Old ${phase} after ${departure} does not write or affect new UI`, async () => {
    const gate = deferred(), f = ui({ cancel: n => (phase === 'cancel' && n === 1) || (phase === 'cache' && n === 2) ? gate.promise : undefined, write: () => phase === 'write' ? gate.promise : undefined });
    f.request(); if (phase !== 'dialog') { f.prompts[0](); await tick(); }
    if (departure === 'unmount') f.leave(); else { f.render(B); if (departure === 'return') f.render(); }
    if (phase === 'dialog') f.prompts[0](); gate.resolve([]); await tick(); await tick(); assert.equal(f.callbacks.length, 0); assert.equal(f.alerts.length, 0); if (phase === 'dialog' || phase === 'cancel') assert.equal(f.writes.length, 0);
  });
  await test('A newer dialog cancels the previous confirmation callback', async () => { const f = ui(); f.request(); f.request(); await f.confirm(0); assert.equal(f.writes.length, 0); await f.confirm(1); assert.equal(f.writes.length, 1); });
  await test('Failed removal retains the listing and permits explicit retry', async () => { let fail = true; const f = ui({ write: () => { if (fail) throw Error('offline'); return []; } }); f.request(); await f.confirm(); f.render(); assert.equal(f.value.isRemoved(ID), false); assert.equal(f.alerts.length, 1); fail = false; f.request(); await f.confirm(); assert.equal(f.callbacks.length, 1); });
  for (const kind of ['cache', 'cancel', 'invalidate']) await test('Confirmed removal survives ' + kind + ' error', async () => { const f = ui({ cache: () => { if (kind === 'cache') throw Error('cache'); }, cancel: n => { if (kind === 'cancel' && n === 2) throw Error('cache'); }, invalidate: () => kind === 'invalidate' ? Promise.reject(Error('refetch')) : undefined }); f.request(); await f.confirm(); f.render(); assert.equal(f.callbacks.length, 1); assert.equal(f.alerts.length, 0); assert.equal(f.value.isRemoved(ID), true); });
  await test('Screen wires busy state, guarded confirmation and explicit read retry', () => { const text = fs.readFileSync(screenFile, 'utf8'); for (const marker of ['serviceRemoval.request', 'serviceRemoval.isPending', 'serviceRemoval.isRemoved', 'my-services-retry', 'aria-busy=']) assert.ok(text.includes(marker), marker); assert.match(text, /import \{ useIsFocused \} from "expo-router\/react-navigation"/); });
  await test('Background cache refresh failures are handled', async () => { await tick(); assert.deepEqual(unhandled, []); });
  const files = [apiFile, screenFile, hookFile, removalFile].filter(file => fs.existsSync(file));
  const report = { status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', passed: results.filter(r => r.status === 'PASS').length, total: results.length, scope: 'Actual source in isolated deterministic account/transport/UI tests; not native acceptance', sources: Object.fromEntries(files.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])), results };
  const out = process.argv.indexOf('--out'); if (out >= 0) { const file = path.resolve(process.argv[out + 1]); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
