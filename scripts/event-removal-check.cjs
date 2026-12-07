const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const { fixture, OWNER, OTHER, EVENT } = require('./lib/community-client-fixture.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const { QueryClient } = createRequire(path.resolve(root + 'package.json'))('@tanstack/react-query');
const { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const event = { id: EVENT, organizerId: OWNER, title: 'Fixture event' };

function transport(options = {}) {
  const base = fixture(); base.state.rows.events[0].organizer_id = OWNER;
  let current = OWNER;
  const listeners = new Set(), calls = [];
  const change = id => { current = id; for (const fn of listeners) fn('SIGNED_IN', id ? { user: { id } } : null); };
  const clientFor = identity => ({ from(table) {
    const query = base.supabase.from(table), args = []; let proxy;
    proxy = new Proxy(query, { get(target, key) {
      if (key === 'then') return (yes, no) => (async () => {
        const call = { identity, table, args, index: calls.length + 1, write: args.some(x => x.method === 'update') }; calls.push(call);
        await options.before?.(call, change, base);
        const result = await query;
        return options.after ? options.after(call, result, change, base) : result;
      })().then(yes, no);
      return typeof target[key] === 'function' ? (...values) => { args.push({ method: key, args: values }); target[key](...values); return proxy; } : target[key];
    } }); return proxy;
  } });
  const client = { isSupabaseAuthEnabled: () => true, createAccountSupabaseClient: clientFor, supabase: { ...clientFor('GLOBAL'), auth: {
    getSession: async () => { await options.session?.(change); return { data: { session: current ? { user: { id: current }, access_token: current } : null }, error: null }; },
    onAuthStateChange: fn => { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
  } } };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const helper = loadSource(root + 'lib/api/eventRemoval.ts', { imports: { './publicationAccount': publication } });
  const api = loadSource(root + 'lib/api/events.ts', { imports: { ...base.imports, './eventRemoval': helper, '@/lib/supabase/client': client } });
  return { base, calls, listeners, change, run: (id = EVENT, owner = OWNER) => api.deleteLiveEvent(id, owner) };
}

function ui(options = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const slots = [], prompts = [], alerts = [], writes = [], callbacks = [];
  let cursor, key, identity, active, value;
  const cancel = client.cancelQueries.bind(client), setMany = client.setQueriesData.bind(client), setOne = client.setQueryData.bind(client); let cancels = 0;
  client.cancelQueries = async (...args) => { await options.cancel?.(++cancels); return cancel(...args); };
  client.setQueriesData = (...args) => { options.cache?.(); return setMany(...args); };
  client.setQueryData = (...args) => { options.cache?.(); return setOne(...args); };
  client.invalidateQueries = () => options.invalidate?.();
  const api = loadSource(root + 'lib/events/useEventRemoval.ts', { imports: {
    react: { useRef(initial) { const i = cursor++; return slots[i] ?? (slots[i] = { current: initial }); }, useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], f => { slots[i] = typeof f === 'function' ? f(slots[i]) : f; }]; } },
    '@tanstack/react-query': { useQueryClient: () => client }, '@/lib/api/queryKeys': { queryKeys },
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/api/events': { async deleteLiveEvent(...args) { writes.push(args); return options.write?.(); } },
    '@/lib/events/localEvents': { async removeLocalEvent(...args) { writes.push(args); return options.write ? options.write() : []; } },
    '@/lib/ui/alerts': { confirmAppAction: (...args) => prompts.push(args[3]), showAppAlert: (...args) => alerts.push(args) },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount(user, mode) { const next = JSON.stringify([user, mode]); if (key !== next) { key = next; const created = {}; identity = { isCurrent: () => active === created, created }; } active = identity.created; return identity; } },
  } });
  function render(user = OWNER, live = true, enabled = true, scope = 'list') { cursor = 0; value = api.useEventRemoval(user, live, enabled, scope); return value; }
  render();
  return { client, prompts, alerts, writes, callbacks, render, get value() { return value; }, leave() { active = null; }, request(e = event) { value.request(e, () => callbacks.push('removed')); }, async confirm(index = prompts.length - 1) { prompts[index](); await tick(); await tick(); }, merge: api.removeEventFromCache };
}

async function main() {
  const results = [];
  async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
  await test('Exact owned soft-delete acknowledgement, fixed credentials and idempotent retry', async () => {
    const f = transport(); await f.run(); await f.run();
    assert.equal(f.base.state.writes.length, 1); assert.ok(f.base.state.rows.events[0].deleted_at);
    assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0);
    for (const call of f.calls) assert.ok(call.args.some(x => x.method === 'eq' && x.args[0] === 'organizer_id' && x.args[1] === OWNER));
  });
  for (const id of ['', null, 4, 'invalid', EVENT + 'x']) await test('Invalid event ' + id, async () => { const f = transport(); await assert.rejects(() => f.run(id)); assert.equal(f.calls.length, 0); });
  for (const owner of ['', null, OTHER]) await test('Wrong expected owner ' + owner, async () => { const f = transport(); await assert.rejects(() => f.run(EVENT, owner)); assert.equal(f.calls.length, 0); });
  await test('Capture account change never dispatches', async () => { const f = transport({ session: change => change(OTHER) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); });
  for (const row of [null, {}, [], { id: OTHER, organizer_id: OWNER, deleted_at: null }, { id: EVENT, organizer_id: OTHER, deleted_at: null }, { id: EVENT, organizer_id: OWNER }, { id: EVENT, organizer_id: OWNER, deleted_at: 'bad' }]) await test('Invalid preflight ' + JSON.stringify(row), async () => {
    const f = transport({ after: (call, result) => call.index === 1 ? { data: row, error: null } : result }); await assert.rejects(() => f.run()); assert.equal(f.base.state.writes.length, 0);
  });
  for (const mode of ['throw', 'error', 'empty', 'wrong-id', 'wrong-owner', 'active', 'invalid-date']) await test('Uncertain ' + mode + ' reconciles once without replay', async () => {
    const f = transport({ after: (call, result) => {
      if (!call.write) return result;
      if (mode === 'throw') throw Error('Lost ack');
      const data = mode === 'empty' ? null : { ...result.data, ...(mode === 'wrong-id' ? { id: OTHER } : mode === 'wrong-owner' ? { organizer_id: OTHER } : mode === 'active' ? { deleted_at: null } : mode === 'invalid-date' ? { deleted_at: 'bad' } : {}) };
      return { data, error: mode === 'error' ? Error('Lost ack') : null };
    } }); await f.run(); assert.equal(f.calls.length, 3); assert.equal(f.base.state.writes.length, 1);
  });
  for (const row of [null, {}, { id: OTHER, organizer_id: OWNER, deleted_at: '2026-09-20T00:00:00Z' }, { id: EVENT, organizer_id: OTHER, deleted_at: '2026-09-20T00:00:00Z' }, { id: EVENT, organizer_id: OWNER, deleted_at: null }]) await test('Unconfirmed read is not success ' + JSON.stringify(row), async () => {
    const f = transport({ after: (call, result) => call.index === 2 ? { data: null, error: Error('Lost') } : call.index === 3 ? { data: row, error: null } : result }); await assert.rejects(() => f.run()); assert.equal(f.base.state.writes.length, 1);
  });
  for (const step of [1, 2, 3]) for (const back of [false, true]) await test('Account departure at ' + step + ', return=' + back, async () => {
    const f = transport({ before: (call, change) => { if (call.index === step) { change(OTHER); if (back) change(OWNER); } }, after: (call, result) => call.write ? { data: null, error: Error('Lost') } : result });
    await assert.rejects(() => f.run()); assert.equal(f.calls.length, step); assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0);
  });
  await test('Real denied write stays failed', async () => { const f = transport(); f.base.state.fail = q => q.operation === 'update' ? Error('Denied') : null; await assert.rejects(() => f.run()); assert.equal(f.base.state.rows.events[0].deleted_at, null); });
  for (const live of [true, false]) await test('UI requires confirmation, locks duplicate confirms and calls expected owner ' + live, async () => {
    const gate = deferred(), f = ui({ write: () => gate.promise }); f.render(OWNER, live); f.request(); assert.equal(f.writes.length, 0); f.prompts[0](); f.prompts[0](); await tick(); assert.equal(f.writes.length, 1); assert.deepEqual(f.writes[0], [EVENT, OWNER]);
    f.render(OWNER, live); assert.equal(f.value.isPending(EVENT), true); gate.resolve([]); await tick(); await tick(); f.render(OWNER, live); assert.equal(f.value.isRemoved(EVENT), true); assert.equal(f.callbacks.length, 1); f.request(); assert.equal(f.prompts.length, 1);
  });
  for (const state of ['foreign', 'synthetic', 'disabled', 'ownerless']) await test('Blocked removal ' + state, () => { const f = ui(); f.render(state === 'ownerless' ? '' : OWNER, true, state !== 'disabled'); f.request({ ...event, ...(state === 'foreign' ? { organizerId: OTHER } : state === 'synthetic' ? { isSynthetic: true } : {}) }); assert.equal(f.prompts.length, 0); });
  for (const phase of ['dialog', 'cancel', 'write', 'cache']) for (const departure of ['account', 'target', 'return', 'unmount']) await test('Stale ' + phase + '/' + departure + ' has no success/error UI', async () => {
    const gate = deferred(), f = ui({ cancel: n => (phase === 'cancel' && n === 1) || (phase === 'cache' && n === 2) ? gate.promise : undefined, write: () => phase === 'write' ? gate.promise : undefined });
    f.request(); if (phase !== 'dialog') { f.prompts[0](); await tick(); }
    if (departure === 'unmount') f.leave(); else if (departure === 'target') f.render(OWNER, true, true, 'detail'); else { f.render(OTHER); if (departure === 'return') f.render(); }
    if (phase === 'dialog') f.prompts[0](); gate.resolve(); await tick(); await tick(); assert.equal(f.callbacks.length, 0); assert.equal(f.alerts.length, 0); if (phase === 'dialog' || phase === 'cancel') assert.equal(f.writes.length, 0);
  });
  await test('New dialog supersedes old callback', async () => { const f = ui(); f.request(); f.request(); await f.confirm(0); assert.equal(f.writes.length, 0); await f.confirm(1); assert.equal(f.writes.length, 1); });
  await test('Write failure retains event and permits explicit retry', async () => { let fail = true; const f = ui({ write: () => { if (fail) throw Error('Denied'); } }); f.request(); await f.confirm(); f.render(); assert.equal(f.value.isRemoved(EVENT), false); assert.equal(f.alerts.length, 1); fail = false; f.request(); await f.confirm(); assert.equal(f.callbacks.length, 1); });
  for (const kind of ['cache', 'cancel', 'invalidate']) await test('Confirmed deletion survives ' + kind + ' failure', async () => {
    const f = ui({ cache: () => { if (kind === 'cache') throw Error('cache'); }, cancel: n => { if (kind === 'cancel' && n === 2) throw Error('cache'); }, invalidate: () => kind === 'invalidate' ? Promise.reject(Error('refetch')) : undefined });
    f.request(); await f.confirm(); assert.equal(f.alerts.length, 0); assert.equal(f.callbacks.length, 1); f.render(); assert.equal(f.value.isRemoved(EVENT), true);
  });
  await test('All event cache shapes are pruned only in initiating namespace', async () => {
    const f = ui(); for (const user of [OWNER, OTHER]) { f.client.setQueryData(queryKeys.events.own(user), [event]); f.client.setQueryData(queryKeys.events.detail(EVENT, user), event); f.client.setQueryData(queryKeys.events.livePaged('x', user), { pages: [[event], [{ ...event, id: OTHER }]], pageParams: [0, 20] }); }
    f.request(); await f.confirm(); assert.deepEqual(f.client.getQueryData(queryKeys.events.own(OWNER)), []); assert.equal(f.client.getQueryData(queryKeys.events.detail(EVENT, OWNER)), null); assert.equal(f.client.getQueryData(queryKeys.events.own(OTHER)).length, 1); const pages = f.client.getQueryData(queryKeys.events.livePaged('x', OWNER)); assert.deepEqual(pages.pageParams, [0, 20]); assert.equal(pages.pages[0].length, 0); assert.equal(pages.pages[1].length, 1);
  });
  for (const screen of ['my-events', 'event-detail']) await test('Actual ' + screen + ' callback delegates to guarded confirmation', () => {
    const file = root + 'app/' + screen + '.tsx', { node, source } = variableInitializer(file, 'handleRemoveEvent'); let calls = 0, success;
    const run = evaluate('module.exports = ' + node.getText(source), file, { globals: { event, canRemoveEvent: true, isEventActionBusy: false, isLiveMode: true, eventRemoval: { request: (e, cb) => { assert.equal(e, event); calls++; success = cb; } }, router: { replace: () => {} }, showAppAlert() {} } });
    run(event); assert.equal(calls, 1); success(); assert.match(fs.readFileSync(file, 'utf8'), /aria-busy=/);
  });
  const failures = results.filter(x => x.status !== 'PASS'); console.log(JSON.stringify({ ok: !failures.length, passed: results.length - failures.length, total: results.length, failures }, null, 2)); if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { transport, ui };
