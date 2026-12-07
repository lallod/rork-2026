const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture } = require('./local-message-project-check.cjs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const row = (id, action, stage = 'completed', owner = 'owner') => ({ id, recipientId: owner, requesterId: 'peer', name: 'Member', avatar: '', message: 'Private request', time: '1h',
  ...(action ? { resolution: { action, stage, ...(action === 'accept' ? { message: { id: `accepted-${id}`, senderId: 'peer', text: 'Private request', type: 'text', timestamp: '12:00', read: false } } : {}) } } : {}) });
const rows = () => [row('accepted', 'accept'), row('declined', 'decline'), row('pending'), row('prepared-accept', 'accept', 'prepared'), row('prepared-decline', 'decline', 'prepared'), row('foreign', 'decline', 'completed', 'other'), { ...row('unlinked'), recipientId: undefined }];
const envelope = requests => JSON.stringify({ version: 1, requests, seededRecipientIds: ['owner', 'other'], metadata: { preserved: true } });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
function setup(options = {}) {
  const f = fixture(options.memory, undefined, undefined, options); let current = true;
  if (!options.empty) f.memory.set(f.key('requests'), envelope(rows()));
  return { ...f, current: () => current, stale: () => { current = false; }, review: () => f.requests.reviewCompletedLocalMessageRequests('owner', () => current), saved: () => JSON.parse(f.memory.get(f.key('requests'))) };
}
function uiFixture() {
  const file = 'rork-2026-main/expo/components/DemoRequestCleanup.tsx', code = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let fn, copy;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'run') fn = node; if (ts.isVariableDeclaration(node) && node.name?.text === 'cleanupCopy') copy = node.initializer; ts.forEachChild(node, visit); }; visit(source);
  const f = setup(), effects = [];
  f.memory.set(f.key('requests'), envelope(rows().map(r => ({ ...r, recipientId: r.recipientId === 'owner' ? 'u1' : r.recipientId }))));
  const globals = { kind: 'messages', copy: evaluate('module.exports = ' + copy.getText(source), 'copy.ts').messages,
    isCurrent: f.current, pending: { current: false }, review: null, account: { userId: 'me' },
    ...loadSource('rork-2026-main/expo/lib/api/userIds.ts'), reviewCompletedLocalMessageRequests: f.requests.reviewCompletedLocalMessageRequests,
    LocalMessageRequestError: f.requests.LocalMessageRequestError, LocalModerationStorageError: class extends Error {},
    setBusy: value => effects.push(['busy', value]), setNotice: value => effects.push(['notice', value]), setReview: value => { effects.push(['review', value]); globals.review = value; } };
  return { ...f, globals, effects, run: remove => evaluate(fn.getText(source) + '\nmodule.exports = run;', 'ui.ts', { globals })(remove) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Review is frozen, count-only, read-only and includes both completed decisions', async () => { const f = setup(), before = [...f.memory], r = await f.review(); assert.equal(r.count, 2); assert.ok(Object.isFrozen(r)); assert.deepEqual(Object.keys(r).sort(), ['clear', 'count']); assert.deepEqual([...f.memory], before); assert.ok(!f.state.calls.some(c => c[0] === 'write')); });
  await test('Confirmation preserves pending/prepared/foreign/unlinked rows and seed metadata', async () => { const f = setup(); await (await f.review()).clear(); assert.deepEqual(f.saved(), JSON.parse(envelope(rows().slice(2)))); assert.equal(f.state.calls.filter(c => c[0] === 'write').length, 1); });
  await test('Other projects, conversations, drafts, send attempts and profiles are neither opened nor changed', async () => {
    const f = setup(); const canaries = [f.key('threads'), f.key('attempts'), 'kurdlove:local-message-requests:v2:["https://other.invalid"]', 'profile', 'drafts', 'kurdlove_local_chat_threads'];
    canaries.forEach(key => f.memory.set(key, 'PRIVATE')); await (await f.review()).clear();
    for (const key of canaries) { assert.equal(f.memory.get(key), 'PRIVATE'); assert.ok(!f.state.calls.some(c => c[0] === 'read' && c[1] === key)); }
  });
  await test('Accepted conversation remains byte-identical and stale acceptance cannot resurrect a request', async () => {
    const f = setup(); await f.threads.appendLocalChatMessage('owner', 'peer', row('accepted', 'accept').resolution.message); const before = f.memory.get(f.key('threads'));
    await (await f.review()).clear(); await assert.rejects(f.requests.resolveLocalMessageRequest('owner', row('accepted'), 'accept', f.current), /changed/); assert.equal(f.memory.get(f.key('threads')), before);
  });
  await test('Prepared acceptance survives cleanup and can finish normally', async () => { const f = setup(); await (await f.review()).clear(); await f.requests.resolveLocalMessageRequest('owner', row('prepared-accept'), 'accept', f.current); assert.equal((await f.review()).count, 1); assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer'))[0].id, 'accepted-prepared-accept'); });
  await test('Empty review does not create a key', async () => { const f = setup({ empty: true }), r = await f.review(); assert.equal(r.count, 0); await r.clear(); assert.equal(f.memory.size, 0); });
  await test('No completed rows leaves original bytes unchanged', async () => { const f = setup(); const raw = envelope(rows().slice(2)); f.memory.set(f.key('requests'), raw); await (await f.review()).clear(); assert.equal(f.memory.get(f.key('requests')), raw); });
  await test('Discarding review changes nothing', async () => { const f = setup(), before = [...f.memory]; await f.review(); assert.deepEqual([...f.memory], before); });
  for (const raw of ['', '{', '{}', '{"version":2,"requests":[],"seededRecipientIds":[]}', envelope([row('x', 'decline'), row('x', 'decline')]), envelope([{ ...row('x', 'accept'), resolution: { action: 'accept', stage: 'completed' } }])]) {
    await test('Malformed store is preserved: ' + raw.slice(0, 32), async () => { const f = setup(); f.memory.set(f.key('requests'), raw); await assert.rejects(f.review(), /Nothing was deleted/); assert.equal(f.memory.get(f.key('requests')), raw); assert.ok(!f.state.calls.some(c => c[0] === 'write')); });
  }
  for (const atConfirm of [false, true]) await test(`Projectless requests block cleanup unopened, confirmation=${atConfirm}`, async () => { const f = setup(), r = atConfirm ? await f.review() : null, before = f.memory.get(f.key('requests')); f.memory.set('kurdlove_local_message_requests', 'UNLINKED'); await assert.rejects(r ? r.clear() : f.review()); assert.equal(f.memory.get(f.key('requests')), before); assert.ok(!f.state.calls.some(c => c[0] === 'read' && c[1] === 'kurdlove_local_message_requests')); });
  for (const change of [null, envelope([...rows(), row('new')]), envelope(rows().map(r => r.id === 'foreign' ? { ...r, name: 'Changed' } : r)), envelope(rows()).replace('Private', 'Altered')]) {
    await test('Any changed shared store invalidates prior consent: ' + String(change).slice(0, 25), async () => { const f = setup(), r = await f.review(); change === null ? f.memory.delete(f.key('requests')) : f.memory.set(f.key('requests'), change); await assert.rejects(r.clear()); assert.equal(f.memory.get(f.key('requests')) ?? null, change); });
  }
  await test('Empty review cannot authorize later rows', async () => { const f = setup({ empty: true }), r = await f.review(); f.memory.set(f.key('requests'), envelope(rows())); await assert.rejects(r.clear(), /changed/); assert.equal(f.saved().requests.length, 7); });
  await test('Final comparison detects a write after confirmation read', async () => { const f = setup(), r = await f.review(); let reads = 0; const changed = envelope([...rows(), row('later')]); f.state.hook = phase => { if (phase === 'read' && ++reads === 2) f.memory.set(f.key('requests'), changed); }; await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.get(f.key('requests')), changed); });
  for (const phase of ['keys', 'read', 'write', 'ack']) await test(`Storage ${phase} failure cannot claim successful cleanup`, async () => { const f = setup(), r = await f.review(), before = f.memory.get(f.key('requests')); f.state.hook = step => { if (step === phase) throw new Error('private storage failure'); }; await assert.rejects(r.clear()); if (phase !== 'ack') assert.equal(f.memory.get(f.key('requests')), before); f.state.hook = null; assert.equal((await f.review()).count, phase === 'ack' ? 0 : 2); });
  await test('Silently ignored write fails verification and consumes consent', async () => { const f = setup(), r = await f.review(), before = f.memory.get(f.key('requests')); f.state.hook = phase => { if (phase === 'ack') f.memory.set(f.key('requests'), before); }; await assert.rejects(r.clear(), /verify/); f.state.hook = null; await assert.rejects(r.clear(), /changed/); assert.equal((await f.review()).count, 2); });
  for (const phase of ['keys', 'read', 'ack']) await test(`Account/focus departure during ${phase} never confirms success`, async () => { const f = setup(), r = await f.review(); f.state.hook = step => { if (phase === step) f.stale(); }; await assert.rejects(r.clear()); if (phase !== 'ack') assert.ok(!f.state.calls.some(c => c[0] === 'write')); });
  await test('Stale account cannot start review or confirmation', async () => { const f = setup(), r = await f.review(); f.stale(); f.state.calls.length = 0; await assert.rejects(f.review()); await assert.rejects(r.clear()); assert.equal(f.state.calls.length, 0); });
  await test('Concurrent confirmation executes at most one write', async () => { const f = setup(), r = await f.review(), out = await Promise.allSettled([r.clear(), r.clear()]); assert.equal(out.filter(r => r.status === 'fulfilled').length, 1); assert.equal(f.state.calls.filter(c => c[0] === 'write').length, 1); });
  await test('Queued pending decision remains valid after cleanup', async () => { const f = setup(), r = await f.review(), clear = r.clear(), decision = f.requests.resolveLocalMessageRequest('owner', row('pending'), 'decline', f.current); await clear; await decision; assert.equal((await f.review()).count, 1); });
  await test('Two modules coordinate cleanup with request resolution', async () => {
    const held = new Set(), gate = deferred();
    const locks = { request: async (key, _opts, cb) => { if (held.has(key)) return cb(null); held.add(key); try { return await cb({}); } finally { held.delete(key); } } };
    const globals = { navigator: { locks } };
    const a = setup({ platform: 'web', globals }), b = setup({ memory: a.memory, empty: true, platform: 'web', globals }), r = await a.review();
    b.state.hook = phase => phase === 'write' ? gate.promise : undefined; const pending = b.requests.resolveLocalMessageRequest('owner', row('pending'), 'decline', b.current); await tick(); await assert.rejects(r.clear(), /Another tab/); gate.resolve(); await pending; await assert.rejects(r.clear(), /changed/); assert.equal((await a.review()).count, 3);
  });
  await test('Web without safe locks fails without storage access', async () => { const f = setup({ platform: 'web', globals: {} }); await assert.rejects(f.review(), /updated browser/); assert.equal(f.state.calls.length, 0); });
  await test('UI canonicalizes me to u1 and review/confirm uses actual storage', async () => { const f = uiFixture(); await f.run(false); assert.equal(f.globals.review.count, 2); await f.run(true); assert.equal(f.saved().requests.length, 5); assert.ok(f.effects.some(e => e[0] === 'notice' && e[1]?.text.includes('unchanged'))); });
  await test('UI cannot confirm without review', async () => { const f = uiFixture(); await f.run(true); assert.equal(f.state.calls.length, 0); });
  await test('UI blocks duplicate review while reading', async () => { const f = uiFixture(), gate = deferred(); f.state.hook = phase => phase === 'read' ? gate.promise : undefined; const pending = f.run(false); await tick(); await f.run(false); gate.resolve(); await pending; assert.equal(f.state.calls.filter(c => c[0] === 'read').length, 1); });
  await test('UI never exposes raw storage errors', async () => { const f = uiFixture(); f.state.hook = () => { throw new Error('PRIVATE'); }; await f.run(false); assert.ok(f.effects.some(e => e[0] === 'notice' && e[1]?.error)); assert.ok(!JSON.stringify(f.effects).includes('PRIVATE')); });
  await test('UI suppresses late feedback after account departure', async () => { const f = uiFixture(), gate = deferred(); f.state.hook = () => gate.promise; const pending = f.run(false); await tick(); f.stale(); const count = f.effects.length; gate.resolve(); await pending; assert.equal(f.effects.length, count); });
  const status = results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL'; console.log(JSON.stringify({ status, checks: results.length, results }, null, 2)); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
