const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture } = require('./lib/live-event-recovery-fixture.cjs');
const { setup } = require('./own-event-reads-check.cjs');
const { OWNER: A, OTHER: B, id } = require('./lib/community-client-fixture.cjs');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const { ts, evaluate } = require('./lib/isolated-source-test.cjs');
const results = [], clone = value => JSON.parse(JSON.stringify(value));
const payload = () => ({ userId: A, clientActionId: id(90), title: 'Recovery fixture', description: 'Private neutral draft', city: 'Oslo', country: 'Norway', category: 'Cultural', startsAt: '2099-12-12T12:30:00.000Z', capacity: 7 });
const input = () => ({ ownerId: A, dateInput: '2099-12-12', timeInput: '12:30', cityInput: 'Oslo, Norway', coverPreview: '', submission: payload() });
const isInsert = call => call.name === 'events' && call.args.some(arg => arg.method === 'insert');
const inserts = f => f.calls.filter(isInsert).length;
const navigate = f => f.effects.filter(([kind]) => kind === 'navigate');
const screen = ts.createSourceFile('event.tsx', fs.readFileSync('rork-2026-main/expo/app/create-event.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function connect(store, server, recovery = null) {
  const f = formFixture('event'), g = f.globals;
  Object.assign(g, store.api, server.api, { liveCurrentUserId: A, authUserId: A, liveRecovery: recovery, recovery: null,
    useState: initial => [initial], useRef: current => ({ current }), publicationAttemptId: () => id(90) });
  g.liveEventAttempt = expression('event', 'liveEventAttempt', g);
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer) {
      const name = node.name.elements[0]?.name?.getText(screen);
      if (['title','description','city','date','time','capacity','coverImageUrl','category','isLiveEventPending'].includes(name)) {
        g[name] = evaluate('module.exports = ' + node.initializer.getText(screen), 'state.ts', { globals: g })[0];
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(screen);
  if (!recovery) Object.assign(g, { title: payload().title, description: payload().description, city: 'Oslo, Norway', date: '2099-12-12', time: '12:30', category: 'Cultural', capacity: '7' });
  g.startsAt = payload().startsAt; g.capacityValue = Number(g.capacity); return f;
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: exact submitted attempt survives a new module without another write`, async () => {
      const f = fixture(platform), first = await f.api.retainLiveEventRecovery(input(), () => true), next = f.fork();
      assert.deepEqual(clone(await next.api.readLiveEventRecovery(A)), clone(first)); assert.equal(next.writes.length, 0);
      if (platform !== 'web') assert.ok(![...f.disk.values()].join('').includes('Private neutral draft'));
      assert.deepEqual(clone(await next.api.retainLiveEventRecovery(input(), () => true)), clone(first)); assert.equal(next.writes.length, 0);
    });
    await test(`${platform}: owner and project isolation; conflicting attempt is preserved`, async () => {
      const f = fixture(platform), saved = await f.api.retainLiveEventRecovery(input(), () => true);
      assert.equal(await f.api.readLiveEventRecovery(B), null); f.state.project = 'https://different.test'; assert.equal(await f.api.readLiveEventRecovery(A), null);
      f.state.project = 'https://project.test'; const before = [...f.disk];
      await assert.rejects(() => f.api.retainLiveEventRecovery({ ...input(), submission: { ...payload(), clientActionId: id(91) } }, () => true));
      await assert.rejects(() => f.api.clearLiveEventRecovery(B, saved)); assert.deepEqual([...f.disk], before);
      await assert.rejects(() => f.api.requireLiveEventRecovery(saved, () => false));
    });
    for (const commit of [false, true]) await test(`${platform}: actual form, encrypted journal and API recover ${commit ? 'after' : 'before'} commit from a new form`, async () => {
      let broken = true;
      const server = setup({ before: call => { if (broken && !commit && isInsert(call)) throw Error('Interrupted before commit'); },
        after: (call, response) => { if (broken && call.name === 'events') throw Error('Lost response'); return response; } });
      const store = fixture(platform), first = connect(store, server); await first.save();
      assert.equal(navigate(first).length, 0); assert.equal(first.globals.isLiveEventPending, true);
      const nextStore = store.fork(), retained = await nextStore.api.readLiveEventRecovery(A), before = inserts(server);
      broken = false; const next = connect(nextStore, server, retained);
      assert.equal(inserts(server), before, 'Opening the form is read-only');
      assert.equal(expression('event', 'formLocked', next.globals), true); assert.equal(expression('event', 'eventSubmitLabel', next.globals), 'Try again');
      assert.equal(next.globals.title, payload().title); assert.equal(next.globals.city, 'Oslo, Norway');
      await next.save(); assert.equal(navigate(next).length, 1);
      assert.equal(inserts(server) - before, commit ? 0 : 1);
      assert.equal(server.base.state.rows.events.filter(row => row.id === id(90)).length, 1);
      assert.equal(await nextStore.fork().api.readLiveEventRecovery(A), null); assert.equal(server.listeners.size, 0);
    });
    await test(`${platform}: retention failure prevents network dispatch and preserves current fields`, async () => {
      const store = fixture(platform), server = setup(), form = connect(store, server);
      store.state.hook = async phase => { if (phase === 'write') throw Error('Disk unavailable'); };
      await form.save(); assert.equal(server.calls.length, 0); assert.equal(form.globals.title, payload().title);
      assert.equal(form.globals.isLiveEventPending, false); assert.equal(navigate(form).length, 0);
    });
    await test(`${platform}: discard removes only exact journal; a newer journal survives old cleanup`, async () => {
      const f = fixture(platform), saved = await f.api.retainLiveEventRecovery(input(), () => true);
      await f.api.clearLiveEventRecovery(A, saved); assert.equal(await f.fork().api.readLiveEventRecovery(A), null);
      await f.api.retainLiveEventRecovery({ ...input(), submission: { ...payload(), clientActionId: id(91) } }, () => true);
      await assert.rejects(() => f.api.clearLiveEventRecovery(A, saved)); assert.equal((await f.api.readLiveEventRecovery(A)).submission.clientActionId, id(91));
    });
    await test(`${platform}: deletion is inert until accepted; retry after process restart removes only this owner's journal`, async () => {
      const f = fixture(platform); await f.api.retainLiveEventRecovery(input(), () => true);
      await f.api.retainLiveEventRecovery({ ...input(), ownerId: B, submission: { ...payload(), userId: B } }, () => true);
      const before = [...f.disk], remove = f.api.captureLiveEventRecoveryDeletion(A); assert.deepEqual([...f.disk], before);
      f.state.hook = async phase => { if (phase === 'remove') throw Error('Disk unavailable'); };
      await assert.rejects(remove); const next = f.fork(); assert.equal(await next.api.retryLiveEventRecoveryDeletions(), true);
      await assert.rejects(() => next.api.readLiveEventRecovery(A)); assert.equal((await next.api.readLiveEventRecovery(B)).ownerId, B);
      assert.equal(f.disk.size, 2);
    });
    for (const raw of ['{broken', 'null', '{}']) await test(`${platform}: damaged journal is preserved and cannot be replaced`, async () => {
      const f = fixture(platform); await f.api.retainLiveEventRecovery(input(), () => true); const key = f.writes[0]; f.disk.set(key, raw);
      await assert.rejects(() => f.api.readLiveEventRecovery(A)); await assert.rejects(() => f.api.retainLiveEventRecovery(input(), () => true)); assert.equal(f.disk.get(key), raw);
    });
  }
  for (const phase of ['read', 'write']) await test(`Late account change during ${phase} prevents first publication`, async () => {
    const store = fixture(), server = setup(), form = connect(store, server); store.state.hook = async p => { if (p === phase) form.stale(); };
    await form.save(); assert.equal(server.calls.length, 0); assert.equal(navigate(form).length, 0);
  });
  for (const phase of ['encrypt','key-write']) await test(`Native ${phase} failure never falls back to plaintext`, async () => {
    const f = fixture(); f.protection.state.hook = async p => { if (p === phase) throw Error('Secure store unavailable'); };
    await assert.rejects(() => f.api.retainLiveEventRecovery(input(), () => true)); assert.equal(f.disk.size, 0);
  });
  await test('Lost local write/remove acknowledgement is reconciled', async () => {
    const f = fixture(); f.state.hook = async p => { if (p === 'written' || p === 'removed') throw Error('Lost acknowledgement'); };
    const saved = await f.api.retainLiveEventRecovery(input(), () => true); await f.api.clearLiveEventRecovery(A, saved); assert.equal(f.disk.size, 0);
  });
  for (const data of [undefined, {}, [], { id: id(90), organizer_id: B, deleted_at: null }, { id: id(90), organizer_id: A, deleted_at: '2099-01-01' }]) await test(`Uncertain or foreign retry lookup cannot insert: ${JSON.stringify(data)}`, async () => {
    const f = setup({ after: () => ({ data, error: data === undefined ? Error('Offline') : null }) });
    await assert.rejects(() => f.api.retryLiveEventPublication(payload())); assert.equal(inserts(f), 0); assert.equal(f.listeners.size, 0);
  });
  for (const owner of [null, B, A]) await test(`Account changes during retry lookup, destination ${owner}`, async () => {
    const f = setup({ after: (call, response, change) => { change(null); if (owner) change(owner); return response; } });
    await assert.rejects(() => f.api.retryLiveEventPublication(payload())); assert.equal(inserts(f), 0); assert.equal(f.listeners.size, 0);
  });
  await test('An absent event whose time has passed cannot be newly published', async () => {
    const f = setup(); await assert.rejects(() => f.api.retryLiveEventPublication({ ...payload(), startsAt: '2000-01-01T00:00:00.000Z' })); assert.equal(inserts(f), 0);
  });
  await test('An already saved past event can be recovered read-only', async () => {
    const f = setup(), old = { ...payload(), startsAt: '2000-01-01T00:00:00.000Z' }; await f.api.createLiveEvent(old); const before = inserts(f);
    assert.equal((await f.api.retryLiveEventPublication(old)).id, id(90)); assert.equal(inserts(f), before);
  });
  for (const phase of ['clear', 'cache']) await test(`Confirmed recovery survives ${phase} failure without inviting a second submission`, async () => {
    const store = fixture(), server = setup(); await server.api.createLiveEvent(payload());
    const saved = await store.api.retainLiveEventRecovery(input(), () => true), form = connect(store, server, saved), before = inserts(server);
    if (phase === 'clear') form.globals.clearLiveEventRecovery = async () => { throw Error('Disk unavailable'); };
    else form.globals.queryClient.setQueryData = () => { throw Error('Display cache unavailable'); };
    await form.save(); assert.equal(navigate(form).length, 1); assert.equal(inserts(server), before);
    assert.equal(navigate(form)[0][1].params.eventId, id(90));
  });
  await test('Recovered uploaded cover is reused, never uploaded again', async () => {
    const store = fixture(), server = setup();
    const saved = await store.api.retainLiveEventRecovery({ ...input(), coverPreview: 'https://fixture.test/cover.jpg', submission: { ...payload(), coverMediaAssetId: id(70) } }, () => true);
    const form = connect(store, server, saved); form.globals.uploadComposerImage = async () => assert.fail('Unexpected upload');
    await form.save(); assert.equal(navigate(form).length, 1); assert.equal(inserts(server), 1);
    assert.equal(server.base.state.rows.events.find(row => row.id === id(90)).cover_media_asset_id, id(70));
  });
  await test('Stale restored form never checks or publishes', async () => {
    const store = fixture(), server = setup(), saved = await store.api.retainLiveEventRecovery(input(), () => true);
    const form = connect(store, server, saved); form.stale(); await form.save(); assert.equal(server.calls.length, 0);
    assert.equal((await store.api.readLiveEventRecovery(A)).submission.clientActionId, id(90));
  });
  for (const accepted of [false, true]) await test(`Account deletion receipt ${accepted ? 'accepted' : 'rejected'} controls live draft cleanup`, async () => {
    let removed = 0;
    const f = authFixture({ userId: A, liveEventRecovery: { captureLiveEventRecoveryDeletion: () => async () => { removed++; } } });
    const pending = f.api.deleteLiveAccount(A, () => true), result = accepted ? pending : assert.rejects(pending);
    f.response.resolve({ data: { data: accepted ? deletionReceipt() : {} }, error: null }); await result;
    assert.equal(removed, accepted ? 1 : 0);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
module.exports = { connect, payload, input };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
