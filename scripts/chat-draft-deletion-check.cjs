const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const ROOT = 'kurdlove:chat-draft:v1:', MARKER = 'kurdlove:chat-draft-deletion:v1:';
const scope = (owner = 'owner', peer = 'peer', mode = 'live', context = 'plain') => JSON.stringify([mode, owner, peer, context, 'https://fixture.invalid']);
const marker = (owner = 'owner') => MARKER + JSON.stringify(['live', owner, 'https://fixture.invalid']);
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture() {
  const memory = new Map(), state = { hook: async () => {} };
  const runtime = () => loadChatDraft({ imports: {
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { await state.hook('read', key); return memory.get(key) ?? null; },
      async getAllKeys() { await state.hook('keys'); return [...memory.keys()]; },
      async setItem(key, value) { await state.hook('write', key); memory.set(key, value); await state.hook('write-ack', key); },
      async removeItem(key) { await state.hook('remove', key); memory.delete(key); await state.hook('remove-ack', key); },
    } },
  } });
  return { memory, state, runtime, api: runtime() };
}
async function save(api, value = scope(), text = 'Private text') {
  const draft = api.createChatDraft(value); await draft.start(); draft.setText(text); await draft.flush();
  assert.equal(draft.getSnapshot().error, null); return draft;
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Capture is inert; deletion removes only this live owner across peers and contexts', async () => {
    const f = fixture(); await save(f.api); await save(f.api, scope('owner', 'other', 'live', 'shared'));
    await save(f.api, scope('other')); await save(f.api, scope('owner', 'peer', 'local'));
    const before = [...f.memory], remove = f.api.captureChatDraftDeletion('owner'); assert.deepEqual([...f.memory], before);
    await remove(); assert.equal(f.memory.has(ROOT + scope()), false);
    assert.equal(f.memory.has(ROOT + scope('owner', 'other', 'live', 'shared')), false);
    assert.equal(f.memory.has(ROOT + scope('other')), true); assert.equal(f.memory.has(ROOT + scope('owner', 'peer', 'local')), true);
    assert.equal(f.memory.get(marker()), DELETED);
  });
  await test('Subscribed composer is concealed immediately; observer failures cannot abort cleanup', async () => {
    const f = fixture(), d = await save(f.api), gate = deferred(), entered = deferred();
    const stop = d.subscribe(() => { throw Error('observer'); });
    f.state.hook = async (phase, key) => { if (phase === 'write' && key === marker()) { entered.resolve(); await gate.promise; } };
    const removing = f.api.captureChatDraftDeletion('owner')(); await entered.promise;
    assert.equal(d.getSnapshot().text, ''); assert.equal(d.getSnapshot().ready, false);
    assert.equal(d.getSnapshot().error, 'This account is unavailable.');
    d.setText('late'); d.syncSeed('late prompt'); await d.retry(); assert.equal(d.getSnapshot().text, '');
    gate.resolve(); await removing; stop();
  });
  await test('Deletion marker blocks seed hydration, edits and retry after restart', async () => {
    const f = fixture(); await save(f.api); await f.api.captureChatDraftDeletion('owner')();
    const d = f.runtime().createChatDraft(scope(), 'seed'); await d.start(); d.setText('late'); await d.flush(); await d.retry();
    assert.equal(d.getSnapshot().ready, false); assert.equal(d.getSnapshot().text, ''); assert.equal(f.memory.size, 1);
  });
  await test('Retirement during hydration notification cannot re-enable or reveal the composer', async () => {
    const f = fixture(); await save(f.api); const d = f.api.createChatDraft(scope()); let removing;
    const stop = d.subscribe(() => { if (d.getSnapshot().text && !removing) removing = f.api.captureChatDraftDeletion('owner')(); });
    await d.start(); await removing; stop();
    assert.equal(d.getSnapshot().text, ''); assert.equal(d.getSnapshot().ready, false); assert.equal(f.memory.size, 1);
  });
  for (const phase of ['write', 'keys', 'remove']) await test(`Failed ${phase} reports incomplete and retries safely`, async () => {
    const f = fixture(); await save(f.api);
    f.state.hook = async stage => { if (stage === phase) throw Error('storage'); };
    await assert.rejects(f.api.captureChatDraftDeletion('owner')());
    const d = f.api.createChatDraft(scope()); await d.start(); assert.equal(d.getSnapshot().ready, false);
    await assert.rejects(save(f.api));
    if (phase !== 'keys') assert.equal(await f.api.retryChatDraftDeletions(), false);
    f.state.hook = async () => {}; assert.equal(await f.api.retryChatDraftDeletions(), true);
    assert.equal(f.memory.size, 1); assert.equal(f.memory.get(marker()), DELETED);
  });
  for (const phase of ['keys', 'remove']) await test(`Durable marker resumes ${phase} failure after restart`, async () => {
    const f = fixture(); await save(f.api); await save(f.api, scope('owner', 'other'));
    f.state.hook = async stage => { if (stage === phase) throw Error('storage'); };
    await assert.rejects(f.api.captureChatDraftDeletion('owner')());
    f.state.hook = async () => {}; assert.equal(await f.runtime().retryChatDraftDeletions(), true); assert.equal(f.memory.size, 1);
  });
  for (const phase of ['write-ack', 'remove-ack']) await test(`Lost ${phase} reconciles completed storage`, async () => {
    const f = fixture(); await save(f.api); f.state.hook = async stage => { if (stage === phase) throw Error('lost'); };
    await f.api.captureChatDraftDeletion('owner')(); assert.equal(f.memory.size, 1);
  });
  for (const otherRuntime of [false, true]) await test(`Pending payload cannot resurrect deleted draft: separate runtime=${otherRuntime}`, async () => {
    const f = fixture(), d = await save(f.api), gate = deferred(), entered = deferred(); let held = false;
    f.state.hook = async (phase, key) => { if (!held && phase === 'write' && key.startsWith(ROOT)) { held = true; entered.resolve(); await gate.promise; } };
    d.setText('Delayed payload'); await entered.promise;
    const removing = (otherRuntime ? f.runtime() : f.api).captureChatDraftDeletion('owner')();
    if (otherRuntime) await removing;
    gate.resolve(); await d.flush(); await removing;
    assert.equal(d.getSnapshot().ready, false); assert.equal(d.getSnapshot().text, '');
    assert.equal(f.memory.has(ROOT + scope()), false); assert.equal(f.memory.get(marker()), DELETED);
  });
  await test('Late payload removal failure stays blocked and maintenance removes the residue', async () => {
    const f = fixture(), d = await save(f.api), gate = deferred(), entered = deferred(); let held = false;
    f.state.hook = async (phase, key) => { if (!held && phase === 'write' && key.startsWith(ROOT)) { held = true; entered.resolve(); await gate.promise; } };
    d.setText('Delayed'); await entered.promise; await f.runtime().captureChatDraftDeletion('owner')();
    f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
    gate.resolve(); await d.flush(); assert.equal(d.getSnapshot().text, ''); assert.equal(d.getSnapshot().ready, false);
    f.state.hook = async () => {}; assert.equal(await f.runtime().retryChatDraftDeletions(), true); assert.equal(f.memory.size, 1);
  });
  await test('Durable deletion intent does not wait for a hung same-runtime payload write', async () => {
    const f = fixture(), d = await save(f.api), gate = deferred(), entered = deferred(), marked = deferred(); let held = false;
    f.state.hook = async (phase, key) => {
      if (!held && phase === 'write' && key.startsWith(ROOT)) { held = true; entered.resolve(); await gate.promise; }
      if (phase === 'write-ack' && key === marker()) marked.resolve();
    };
    d.setText('Delayed'); await entered.promise; const removing = f.api.captureChatDraftDeletion('owner')();
    await marked.promise; assert.equal(f.memory.get(marker()), DELETED);
    const reopened = f.runtime().createChatDraft(scope()); await reopened.start(); assert.equal(reopened.getSnapshot().ready, false);
    gate.resolve(); await d.flush(); await removing; assert.equal(f.memory.size, 1);
  });
  await test('Unreadable known marker fails closed without erasing draft bytes', async () => {
    const f = fixture(); await save(f.api); f.memory.set(marker(), '{bad'); const before = [...f.memory];
    const d = f.runtime().createChatDraft(scope()); await d.start(); assert.equal(d.getSnapshot().ready, false);
    d.setText('new'); await d.flush(); assert.ok(d.getSnapshot().error);
    assert.equal(await f.runtime().retryChatDraftDeletions(), false); assert.deepEqual([...f.memory], before);
  });
  await test('Malformed owned payload is removed; unidentifiable keys and unrelated records remain', async () => {
    const f = fixture(); f.memory.set(ROOT + scope(), '{bad'); f.memory.set(ROOT + 'unidentifiable', 'keep');
    f.memory.set(ROOT + JSON.stringify(['live', 'owner', 'peer', 'plain', 'extra']), 'keep'); f.memory.set('other-store', 'keep');
    await f.api.captureChatDraftDeletion('owner')(); assert.equal(f.memory.has(ROOT + scope()), false);
    assert.equal([...f.memory.values()].filter(value => value === 'keep').length, 3);
  });
  for (const suffix of ['bad', '["live",""]', '["local","owner"]', '["live","owner","extra"]', '[ "live", "owner" ]']) {
    await test(`Unknown deletion scope is preserved: ${suffix}`, async () => {
      const f = fixture(); await save(f.api); f.memory.set(MARKER + suffix, DELETED); const before = [...f.memory];
      assert.equal(await f.api.retryChatDraftDeletions(), false); assert.deepEqual([...f.memory], before);
    });
  }
  for (const owner of [null, undefined, '', ' ', 42, 'x'.repeat(257)]) await test(`Invalid owner is rejected: ${String(owner).slice(0, 25)}`, () => {
    const f = fixture(); assert.throws(() => f.api.captureChatDraftDeletion(owner)); assert.equal(f.memory.size, 0);
  });
  await test('Repeated deletion and maintenance are idempotent', async () => {
    const f = fixture(); await save(f.api); const remove = f.api.captureChatDraftDeletion('owner');
    await Promise.all([remove(), remove(), f.api.retryChatDraftDeletions()]); assert.equal(f.memory.size, 1);
  });
  for (const live of [true, false]) for (const outcome of ['accepted', 'invalid', 'error', 'switched', 'cleanup-failed']) {
    await test(`Actual auth integration live=${live}, ${outcome}`, async () => {
      const f = fixture(); await save(f.api); await save(f.api, scope('other'));
      const auth = authFixture({ live, userId: 'owner', chatDrafts: f.api });
      const request = auth.api.deleteLiveAccount('owner', () => true);
      const done = ['invalid', 'error'].includes(outcome) ? assert.rejects(request) : request;
      await tick(); if (outcome === 'switched') auth.switchUser('other');
      if (outcome === 'cleanup-failed') f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
      if (outcome === 'error' && !live) auth.response.reject(Error('offline'));
      else auth.response.resolve(outcome === 'error' ? { error: Error('offline') }
        : live ? { data: { data: outcome === 'invalid' ? { deleted: true } : deletionReceipt() } }
          : { data: outcome === 'invalid' ? { deleted: true, userId: 'other' } : { deleted: true, userId: 'owner' } });
      await done; f.state.hook = async () => {};
      assert.equal(f.memory.has(marker()), !['invalid', 'error'].includes(outcome));
      assert.equal(f.memory.has(ROOT + scope('other')), true);
      if (outcome === 'cleanup-failed') { assert.ok(auth.calls.some(c => ['logout', 'clear'].includes(c[0]))); await f.runtime().retryChatDraftDeletions(); }
      if (outcome === 'switched') assert.ok(!auth.calls.some(c => ['logout', 'clear'].includes(c[0])));
      assert.equal(auth.listeners.size, 0);
    });
  }
  await test('Ordinary logout preserves drafts and does not mark account deleted', async () => {
    const f = fixture(); await save(f.api); const before = [...f.memory];
    await authFixture({ userId: 'owner', chatDrafts: f.api }).api.logoutLiveUser('owner', () => true);
    assert.deepEqual([...f.memory], before);
  });
  for (const live of [true, false]) await test(`Hung draft cleanup does not block accepted sign-out: live=${live}`, async () => {
    const gate = deferred(), auth = authFixture({ live, userId: 'owner', chatDrafts: { captureChatDraftDeletion: () => () => gate.promise }, setTimeout: fn => setTimeout(fn, 10) });
    const request = auth.api.deleteLiveAccount('owner', () => true); await tick();
    auth.response.resolve(live ? { data: { data: deletionReceipt() } } : { data: { deleted: true, userId: 'owner' } });
    assert.equal(await request, true); assert.ok(auth.calls.some(c => c[0] === 'clear')); gate.resolve(); await tick();
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual source, isolated storage/auth and separate-runtime simulation. No real account deletion or physical-device acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
