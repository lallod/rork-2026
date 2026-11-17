const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, storageKey, envelope, item } = require('./local-moderation-storage-check.cjs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
const legacy = 'kurdlove_local_moderation_queue';

function setup(options = {}) {
  const f = fixture({ allowRemove: true, ...options });
  if (!options.empty) f.memory.set(storageKey(), envelope([item(), item('qa', { title: '[hidden-qa]', status: 'resolved' })]));
  return { ...f, review: () => f.api.reviewLocalModerationCleanup('owner', f.current) };
}

function uiFixture(options = {}) {
  const file = 'rork-2026-main/expo/components/DemoRequestCleanup.tsx';
  const code = fs.readFileSync(file, 'utf8'), source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let fn, copy;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'run') fn = node; if (ts.isVariableDeclaration(node) && node.name?.text === 'cleanupCopy') copy = node.initializer; ts.forEachChild(node, visit); }; visit(source);
  const f = setup(options), effects = [], globals = { isCurrent: f.current, pending: { current: false }, review: null, account: { userId: 'owner' },
    kind: 'moderation', copy: evaluate('module.exports = ' + copy.getText(source), 'copy.ts').moderation, LocalMessageRequestError: class extends Error {},
    reviewLocalModerationCleanup: f.api.reviewLocalModerationCleanup, LocalModerationStorageError: f.api.LocalModerationStorageError,
    setBusy: value => effects.push(['busy', value]), setNotice: value => effects.push(['notice', value]),
    setReview: value => { effects.push(['review', value]); globals.review = value; } };
  return { ...f, globals, effects, run: remove => evaluate(fn.getText(source) + '\nmodule.exports = run;', 'cleanup-ui.ts', { globals })(remove) };
}

const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Review includes every stored request, without exposing bytes or making writes', async () => {
    const f = setup(), before = [...f.memory], r = await f.review(); assert.equal(r.count, 2); assert.ok(Object.isFrozen(r));
    assert.deepEqual(Object.keys(r).sort(), ['clear', 'count']); assert.deepEqual([...f.memory], before); assert.equal(f.calls.some(c => ['write', 'remove'].includes(c[0])), false);
  });
  await test('Explicit confirmation removes only the reviewed project/account key', async () => {
    const f = setup(); for (const key of [storageKey('user-owner'), storageKey('owner', 'https://other.invalid'), 'local-messages', 'profile', 'auth-session']) f.memory.set(key, 'PRIVATE');
    const r = await f.review(); await r.clear(); assert.equal(f.memory.has(storageKey()), false); assert.equal(f.memory.size, 5);
    assert.ok(f.calls.filter(c => ['read', 'remove'].includes(c[0])).every(c => c[1] === storageKey()));
  });
  await test('Empty storage review does not create or delete records', async () => { const f = setup({ empty: true }), r = await f.review(); assert.equal(r.count, 0); await r.clear(); assert.equal(f.calls.some(c => ['write', 'remove'].includes(c[0])), false); });
  await test('Empty review never authorizes later new requests', async () => { const f = setup({ empty: true }), r = await f.review(); await f.append(); await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.has(storageKey()), true); });
  await test('Cancelled/discarded review leaves exact contents intact', async () => { const f = setup(), before = f.memory.get(storageKey()); await f.review(); assert.equal(f.memory.get(storageKey()), before); assert.equal(f.calls.some(c => c[0] === 'remove'), false); });
  for (const raw of ['', '{', '[]', '{}', envelope([item()], 'other'), envelope([item()], 'owner', 'https://other.invalid'), envelope([item(), item()])]) {
    await test(`Invalid data are not reset: ${raw.slice(0, 38)}`, async () => { const f = setup(); f.memory.set(storageKey(), raw); await assert.rejects(f.review()); assert.equal(f.memory.get(storageKey()), raw); assert.equal(f.calls.some(c => c[0] === 'remove'), false); });
  }
  for (const phase of ['before review', 'before confirmation']) await test(`Unlinked legacy queue blocks cleanup ${phase}, unopened`, async () => {
    const f = setup(), before = f.memory.get(storageKey()); let r;
    if (phase === 'before confirmation') r = await f.review(); f.memory.set(legacy, 'PRIVATE UNLINKED');
    await assert.rejects(r ? r.clear() : f.review(), /Older requests/); assert.equal(f.memory.get(storageKey()), before); assert.equal(f.calls.some(c => c[0] === 'read' && c[1] === legacy), false);
  });
  await test('New request after review invalidates the entire cleanup', async () => { const f = setup(), r = await f.review(); await f.append(item('new', { reason: 'New content' })); const before = f.memory.get(storageKey()); await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.get(storageKey()), before); });
  await test('Same IDs but edited request content invalidates cleanup', async () => { const f = setup(), r = await f.review(); const raw = envelope([item('request-a', { reason: 'changed' })]); f.memory.set(storageKey(), raw); await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.get(storageKey()), raw); });
  await test('Observed non-cooperating write during final comparison is preserved', async () => {
    let armed = false, keys = 0; const raw = envelope([item('new')]); const f = setup({ keys: memory => { if (armed && ++keys === 2) memory.set(storageKey(), raw); } });
    const r = await f.review(); armed = true; await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.get(storageKey()), raw);
  });
  for (const phase of ['review', 'confirmation']) await test(`Departed account cannot start ${phase}`, async () => { const f = setup(), r = phase === 'confirmation' ? await f.review() : null; f.calls.length = 0; f.stale(); await assert.rejects(r ? r.clear() : f.review()); assert.equal(f.calls.length, 0); });
  for (const phase of ['read', 'keys', 'remove', 'afterRemove']) await test(`Account departure during ${phase} cannot confirm success`, async () => {
    let armed = false; const gate = deferred(), f = setup({ [phase]: async () => { if (armed) await gate.promise; } }); const r = await f.review(); armed = true;
    const pending = r.clear(); await tick(); f.stale(); gate.resolve(); await assert.rejects(pending);
    if (['read', 'keys'].includes(phase)) assert.equal(f.calls.some(c => c[0] === 'remove'), false);
  });
  for (const phase of ['keys', 'read', 'remove']) await test(`Storage failure during ${phase} preserves data and allows new review`, async () => {
    let armed = false; const f = setup({ [phase]: async () => { if (armed) throw new Error('unavailable'); } }), r = await f.review(), before = f.memory.get(storageKey()); armed = true;
    await assert.rejects(r.clear()); assert.equal(f.memory.get(storageKey()), before); armed = false; await (await f.review()).clear(); assert.equal(f.memory.has(storageKey()), false);
  });
  await test('Lost deletion acknowledgement is recovered by read-only review', async () => {
    const f = setup({ afterRemove: () => { throw new Error('ack lost'); } }), r = await f.review(); await assert.rejects(r.clear()); assert.equal((await f.review()).count, 0); assert.equal(f.calls.filter(c => c[0] === 'remove').length, 1);
  });
  await test('A removal silently ignored by storage cannot claim success', async () => {
    const raw = envelope([item()]), f = setup({ afterRemove: (key, memory) => memory.set(key, raw) }); await assert.rejects((await f.review()).clear(), /Could not confirm/); assert.equal(f.memory.get(storageKey()), raw);
  });
  await test('Review cannot be replayed after completed removal', async () => { const f = setup(), r = await f.review(); await r.clear(); await f.append(item('new')); const before = f.memory.get(storageKey()); await assert.rejects(r.clear(), /changed/); assert.equal(f.memory.get(storageKey()), before); });
  await test('Concurrent confirmations remove at most once', async () => { const f = setup(), r = await f.review(); const results = await Promise.allSettled([r.clear(), r.clear()]); assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(f.calls.filter(c => c[0] === 'remove').length, 1); });
  await test('New append queued after removal survives', async () => { const f = setup(), r = await f.review(); const clear = r.clear(), append = f.append(item('new')); await clear; await append; assert.equal(JSON.parse(f.memory.get(storageKey())).items[0].id, 'new'); });
  for (const globals of [{}, { navigator: {} }, { navigator: { locks: {} } }]) await test('Unsupported browser fails closed without opening storage', async () => {
    const f = setup({ platform: 'web', globals }); await assert.rejects(f.review(), /updated browser/); await assert.rejects(f.append(), /updated browser/); assert.equal(f.calls.length, 0);
  });
  await test('Busy browser lock fails without storage access', async () => { const f = setup({ platform: 'web', globals: { navigator: { locks: { request: async (_n, _o, cb) => cb(null) } } } }); await assert.rejects(f.review(), /another tab/); assert.equal(f.calls.length, 0); });
  await test('Read, append, review and clear use the same non-stealing browser lock', async () => {
    const locks = []; const f = setup({ platform: 'web', globals: { navigator: { locks: { request: async (name, options, cb) => { locks.push([name, options]); return cb({}); } } } } });
    await f.read(); await f.append(item('new')); await (await f.review()).clear(); assert.equal(locks.length, 4); assert.equal(new Set(locks.map(l => l[0])).size, 1); assert.ok(locks.every(l => JSON.stringify(l[1]) === '{"ifAvailable":true}'));
  });
  await test('Two actual module instances coordinate append versus cleanup', async () => {
    let held = false; const gate = deferred();
    const locks = { request: async (_n, _o, cb) => { if (held) return cb(null); held = true; try { return await cb({}); } finally { held = false; } } };
    const memory = new Map(), globals = { navigator: { locks } }, a = setup({ memory, platform: 'web', globals }), b = setup({ memory, platform: 'web', globals, empty: true, write: () => gate.promise });
    const review = await a.review(), pending = b.append(item('new', { reason: 'other tab' })); await tick(); await assert.rejects(review.clear(), /another tab/); gate.resolve(); await pending;
    await assert.rejects(review.clear(), /changed/); assert.equal(JSON.parse(memory.get(storageKey())).items.length, 3);
  });
  await test('UI opens a review without deletion and confirmation removes it', async () => { const f = uiFixture(); await f.run(false); assert.equal(f.globals.review.count, 2); assert.equal(f.memory.has(storageKey()), true); await f.run(true); assert.equal(f.memory.has(storageKey()), false); assert.ok(f.effects.some(e => e[0] === 'notice' && e[1]?.text.includes('are unchanged'))); });
  await test('UI cannot confirm without a review', async () => { const f = uiFixture(); await f.run(true); assert.equal(f.calls.length, 0); });
  await test('UI pending guard prevents double submission', async () => {
    const gate = deferred(), f = uiFixture({ read: () => gate.promise });
    const first = f.run(false); await tick(); await f.run(false); gate.resolve(); await first;
    assert.equal(f.calls.filter(c => c[0] === 'keys').length, 1);
    assert.equal(f.calls.filter(c => c[0] === 'read').length, 2);
    assert.equal(f.effects.filter(e => e[0] === 'review' && e[1] === null).length, 1);
    assert.equal(f.effects.filter(e => e[0] === 'review' && e[1]?.count === 2).length, 1);
    assert.equal(f.calls.filter(c => ['write', 'remove'].includes(c[0])).length, 0);
  });
  await test('UI discards a changed review and displays an error, never success', async () => { const f = uiFixture(); await f.run(false); await f.append(item('new', { reason: 'new' })); await f.run(true); assert.equal(f.globals.review, null); assert.ok(f.effects.some(e => e[0] === 'notice' && e[1]?.error && /changed/.test(e[1].text))); });
  await test('UI ignores late private failure after departure', async () => { const gate = deferred(), f = uiFixture({ read: async () => { await gate.promise; throw new Error('private error'); } }); const pending = f.run(false); await tick(); f.stale(); const count = f.effects.length; gate.resolve(); await pending; assert.equal(f.effects.length, count); });
  await test('UI retains explicit local/focus/foreground boundaries', async () => {
    const code = fs.readFileSync('rork-2026-main/expo/components/DemoRequestCleanup.tsx', 'utf8');
    assert.match(code, /account.mode !== "local" \|\| !focused \|\| !foreground.active/); assert.match(code, /foreground\.revision/); assert.match(code, /mounted\.current && account\.mode === "local" && account\.isCurrent\(\) && foreground\.isCurrent\(\)/);
  });
  const status = results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL'; console.log(JSON.stringify({ status, checks: results.length, results }, null, 2)); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
