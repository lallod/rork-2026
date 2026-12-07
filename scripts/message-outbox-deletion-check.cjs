const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox } = require('./lib/draft-encryption-fixture.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const P = 'https://fixture.invalid', Q = 'https://other.invalid';
const ROOT = 'kurdlove:message-outbox:v3:', MARKER = 'kurdlove:message-outbox-deletion:v1:';
const DRAFT_MARKER = 'kurdlove:chat-draft-deletion:v1:';
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const key = (project = P, owner = 'owner', peer = 'peer') => ROOT + JSON.stringify([project, owner, peer]);
const marker = (project = P, owner = 'owner') => MARKER + JSON.stringify([project, owner]);
const draftMarker = (project = P, owner = 'owner') => DRAFT_MARKER + JSON.stringify(['live', owner, project]);
const payload = { recipientId: 'peer', text: 'Private pending message' };
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; }
function fixture() {
  const memory = new Map(), calls = [], state = { hook: async () => {} };
  const runtime = (project = P, api = false) => loadOutbox({
    globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } },
    imports: {
      '@/lib/api/client': { getApiBaseUrl: () => project },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !api },
      '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
      '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
      'expo-crypto': { randomUUID },
      '@react-native-async-storage/async-storage': { default: {
        async getItem(name) { calls.push(['read', name]); await state.hook('read', name); return memory.get(name) ?? null; },
        async getAllKeys() { calls.push(['keys']); await state.hook('keys'); return [...memory.keys()]; },
        async setItem(name, raw) { calls.push(['write', name]); await state.hook('write', name); memory.set(name, raw); await state.hook('write-ack', name); },
        async removeItem(name) { calls.push(['remove', name]); await state.hook('remove', name); memory.delete(name); await state.hook('remove-ack', name); },
      } },
    },
  });
  return { memory, calls, state, runtime, api: runtime() };
}
async function oldApiAttempt(f) {
  const api = f.runtime(P, true), item = await api.preparePendingLiveMessage('owner', payload);
  const queue = JSON.parse(f.memory.get(key('api:' + P))); delete queue.items[0].apiSendVersion;
  f.memory.set(key('api:' + P), JSON.stringify(queue));
  return { api, item, review: await api.inspectUncertainApiMessages('owner', 'peer', () => true) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Capture is inert; accepted cleanup removes only current project and sender across conversations', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    await f.api.preparePendingLiveMessage('owner', { ...payload, recipientId: 'second' });
    await f.api.preparePendingLiveMessage('other', payload);
    await f.runtime(Q).preparePendingLiveMessage('owner', payload);
    await f.runtime(P, true).preparePendingLiveMessage('owner', payload);
    f.memory.set('local_messages', 'Local messages stay outside this change');
    const before = [...f.memory], remove = f.api.captureMessageOutboxDeletion('owner');
    assert.deepEqual([...f.memory], before); f.calls.length = 0; await remove();
    assert.equal(f.memory.has(key()), false); assert.equal(f.memory.has(key(P, 'owner', 'second')), false);
    for (const name of [key(P, 'other'), key(Q), key('api:' + P), 'local_messages']) {
      assert.equal(f.memory.get(name), new Map(before).get(name));
      assert.ok(!f.calls.some(([, target]) => target === name));
    }
    assert.equal(f.memory.get(marker()), DELETED);
  });
  for (const raw of ['{bad', '', 'null', JSON.stringify({ version: 99 })]) await test(`Confirmed deletion erases unreadable payload at a canonical owned address: ${raw}`, async () => {
    const f = fixture(); f.memory.set(key(), raw); await f.api.captureMessageOutboxDeletion('owner')();
    assert.equal(f.memory.has(key()), false);
  });
  for (const apiMode of [false, true]) await test(`Restart blocks every public queue operation after deletion: API=${apiMode}`, async () => {
    const f = fixture(), api = f.runtime(P, apiMode), item = await api.preparePendingLiveMessage('owner', payload);
    await api.captureMessageOutboxDeletion('owner')(); const before = [...f.memory], next = f.runtime(P, apiMode);
    const operations = [
      () => next.loadPendingLiveMessages('owner', 'peer'), () => next.preparePendingLiveMessage('owner', payload),
      () => next.confirmPendingLiveMessage('owner', 'peer', item.clientMessageId), () => next.clearPendingLiveMessage('owner', 'peer', item.clientMessageId),
    ];
    if (apiMode) operations.push(() => next.inspectUncertainApiMessages('owner', 'peer', () => true));
    for (const operation of operations) await assert.rejects(operation, /unavailable/);
    assert.deepEqual([...f.memory], before);
  });
  await test('Preexisting project-bound draft deletion marker retires and cleans the old outbox', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.memory.set(draftMarker(), DELETED);
    await assert.rejects(f.runtime().loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    assert.equal(await f.runtime().retryMessageOutboxDeletions(), true);
    assert.equal(f.memory.size, 1); assert.equal(f.memory.get(draftMarker()), DELETED);
  });
  await test('Projectless draft deletion markers cannot authorize outbox erasure', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.memory.set(DRAFT_MARKER + JSON.stringify(['live', 'owner']), DELETED); const before = [...f.memory];
    assert.equal(await f.runtime().retryMessageOutboxDeletions(), false);
    assert.equal((await f.runtime().loadPendingLiveMessages('owner', 'peer')).length, 1);
    assert.deepEqual([...f.memory], before);
  });
  for (const prefix of [MARKER, DRAFT_MARKER]) for (const raw of ['', '{bad', '{}', JSON.stringify({ version: 1, accountDeleted: false })]) await test(`Corrupt ${prefix} marker blocks access but does not erase payload: ${raw}`, async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.memory.set(prefix === MARKER ? marker() : draftMarker(), raw); const before = [...f.memory];
    await assert.rejects(f.runtime().loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
    assert.equal(await f.runtime().retryMessageOutboxDeletions(), false); assert.deepEqual([...f.memory], before);
  });
  await test('Foreign project deletion markers are not opened or applied', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.memory.set(marker(Q), DELETED); f.memory.set(draftMarker(Q), DELETED); const before = [...f.memory]; f.calls.length = 0;
    assert.equal(await f.api.retryMessageOutboxDeletions(), true); assert.deepEqual([...f.memory], before);
    assert.ok(!f.calls.some(([, name]) => name === marker(Q) || name === draftMarker(Q)));
  });
  for (const version of [1, 2]) await test(`Projectless v${version} queue is preserved and cleanup stays incomplete`, async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    const old = `kurdlove:message-outbox:v${version}:owner:peer`; f.memory.set(old, 'Unproven private data'); f.calls.length = 0;
    await assert.rejects(f.api.captureMessageOutboxDeletion('owner')());
    assert.equal(f.memory.has(key()), false); assert.equal(f.memory.get(old), 'Unproven private data');
    assert.equal(await f.runtime().retryMessageOutboxDeletions(), false);
    assert.ok(!f.calls.some(([, name]) => name === old));
  });
  for (const address of [JSON.stringify([P, 'owner', 'peer'], null, 1), JSON.stringify([P, 'owner', 'peer', 'extra']), '{bad']) await test(`Ambiguous v3 address remains untouched and pending: ${address}`, async () => {
    const f = fixture(), name = ROOT + address; f.memory.set(name, 'Private');
    await assert.rejects(f.api.captureMessageOutboxDeletion('owner')());
    assert.equal(f.memory.get(name), 'Private'); assert.equal(await f.runtime().retryMessageOutboxDeletions(), false);
  });
  for (const id of [null, '', ' owner', 'owner ', 'a:b', 'a'.repeat(257)]) await test(`Invalid deletion owner never touches storage: ${String(id).slice(0, 20)}`, () => {
    const f = fixture(); assert.throws(() => f.api.captureMessageOutboxDeletion(id)); assert.equal(f.calls.length, 0);
  });
  for (const project of ['', 'invalid', 'file:///tmp', P + '?x', 'https://' + 'x'.repeat(2050) + '.invalid']) await test(`Invalid backend never authorizes deletion: ${project.slice(0, 25)}`, () => {
    const f = fixture(); assert.throws(() => f.runtime(project).captureMessageOutboxDeletion('owner')); assert.equal(f.calls.length, 0);
  });
  for (const phase of ['write', 'keys', 'remove']) await test(`Failed ${phase} leaves blocked account and retries on recovery`, async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.state.hook = async stage => { if (stage === phase) throw Error('disk'); };
    await assert.rejects(f.api.captureMessageOutboxDeletion('owner')());
    await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    if (phase !== 'keys') assert.equal(await f.api.retryMessageOutboxDeletions(), false);
    f.state.hook = async () => {};
    assert.equal(await (phase === 'write' ? f.api : f.runtime()).retryMessageOutboxDeletions(), true);
    assert.equal(f.memory.size, 1); assert.equal(f.memory.get(marker()), DELETED);
  });
  for (const phase of ['write-ack', 'remove-ack']) await test(`Lost ${phase} reconciles exact durable result`, async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    f.state.hook = async stage => { if (stage === phase) throw Error('lost acknowledgement'); };
    await f.api.captureMessageOutboxDeletion('owner')(); assert.equal(f.memory.size, 1);
  });
  await test('Silent marker write failure cannot erase a queue or report completion', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    const set = f.memory.set.bind(f.memory); f.memory.set = (name, value) => name === marker() ? f.memory : set(name, value);
    await assert.rejects(f.api.captureMessageOutboxDeletion('owner')()); assert.equal(f.memory.has(key()), true);
    await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    assert.equal(await f.api.retryMessageOutboxDeletions(), false);
    f.memory.set = set; assert.equal(await f.api.retryMessageOutboxDeletions(), true); assert.equal(f.memory.has(key()), false);
  });
  await test('Silent removal failure stays pending until actual erasure', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    const remove = f.memory.delete.bind(f.memory); f.memory.delete = () => false;
    await assert.rejects(f.api.captureMessageOutboxDeletion('owner')()); assert.equal(f.memory.has(key()), true);
    assert.equal(await f.runtime().retryMessageOutboxDeletions(), false);
    f.memory.delete = remove; assert.equal(await f.runtime().retryMessageOutboxDeletions(), true);
  });
  await test('Non-Error storage rejection cannot imply a successful new attempt', async () => {
    const f = fixture(); f.state.hook = async phase => { if (phase === 'write') throw null; };
    let rejected = false; try { await f.api.preparePendingLiveMessage('owner', payload); } catch { rejected = true; }
    assert.equal(rejected, true); assert.equal(f.memory.has(key()), false);
  });
  for (const separateRuntime of [false, true]) for (const operation of ['prepare', 'confirm', 'clear', 'stop']) await test(`Delayed ${operation} cannot recreate a retired queue: other runtime=${separateRuntime}`, async () => {
    const f = fixture(), old = operation === 'stop' ? await oldApiAttempt(f) : null;
    const api = old?.api ?? f.api, item = old?.item ?? await api.preparePendingLiveMessage('owner', payload);
    const project = old ? 'api:' + P : P, target = key(project), gate = deferred(), entered = deferred(); let held = false;
    f.state.hook = async (phase, name) => { if (!held && phase === 'write' && name === target) { held = true; entered.resolve(); await gate.promise; } };
    const write = operation === 'prepare' ? api.preparePendingLiveMessage('owner', { ...payload, text: 'Newer text' })
      : operation === 'confirm' ? api.confirmPendingLiveMessage('owner', 'peer', item.clientMessageId)
        : operation === 'clear' ? api.clearPendingLiveMessage('owner', 'peer', item.clientMessageId)
          : api.stopUncertainApiMessageAttempts('owner', 'peer', old.review, () => true);
    const rejected = assert.rejects(write, /unavailable/); await entered.promise;
    const cleanup = (separateRuntime ? f.runtime(P, Boolean(old)) : api).captureMessageOutboxDeletion('owner')();
    await tick(); assert.equal(f.memory.get(marker(project)), DELETED);
    if (separateRuntime) await cleanup;
    gate.resolve(); await rejected; await cleanup; assert.equal(f.memory.has(target), false);
    assert.equal(await f.runtime(P, Boolean(old)).retryMessageOutboxDeletions(), true);
  });
  await test('Retirement while a read waits prevents returning message text', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload);
    const gate = deferred(), entered = deferred(); let held = false;
    f.state.hook = async (phase, name) => { if (!held && phase === 'read' && name === key()) { held = true; entered.resolve(); await gate.promise; } };
    const rejected = assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    await entered.promise; await f.runtime().captureMessageOutboxDeletion('owner')(); gate.resolve(); await rejected;
  });
  await test('Retirement revokes previously captured export and stop reviews', async () => {
    const f = fixture(), { api, review } = await oldApiAttempt(f);
    await api.captureMessageOutboxDeletion('owner')();
    await assert.rejects(api.readUncertainApiMessageExport('owner', 'peer', review, () => true), /unavailable/);
    await assert.rejects(api.stopUncertainApiMessageAttempts('owner', 'peer', review, () => true), /unavailable/);
    assert.equal(f.memory.size, 1);
  });
  await test('Delayed write residue after remove failure remains blocked and is removed on restart', async () => {
    const f = fixture(), gate = deferred(), entered = deferred(); let held = false;
    f.state.hook = async (phase, name) => { if (!held && phase === 'write' && name === key()) { held = true; entered.resolve(); await gate.promise; } };
    const rejected = assert.rejects(f.api.preparePendingLiveMessage('owner', payload)); await entered.promise;
    await f.runtime().captureMessageOutboxDeletion('owner')();
    f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
    gate.resolve(); await rejected; assert.equal(f.memory.has(key()), true);
    await assert.rejects(f.runtime().loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    f.state.hook = async () => {}; assert.equal(await f.runtime().retryMessageOutboxDeletions(), true); assert.equal(f.memory.has(key()), false);
  });
  await test('Repeated deletion and maintenance are idempotent', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload); const remove = f.api.captureMessageOutboxDeletion('owner');
    await Promise.all([remove(), remove(), f.api.retryMessageOutboxDeletions()]); assert.equal(f.memory.size, 1);
  });
  await test('Actual retry callback cannot send a retired account queue', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload); await f.api.captureMessageOutboxDeletion('owner')();
    const chat = screen(); Object.assign(chat.globals, f.runtime()); await callback('retryPendingLiveMessage', chat.globals)();
    assert.ok(!chat.state.calls.includes('send')); assert.equal(f.memory.size, 1);
  });
  for (const live of [true, false]) for (const outcome of ['accepted', 'invalid', 'error', 'switched', 'cleanup-failed']) await test(`Actual auth/outbox integration: Supabase=${live}, ${outcome}`, async () => {
    const f = fixture(), api = f.runtime(P, !live), project = live ? P : 'api:' + P;
    await api.preparePendingLiveMessage('owner', payload); await api.preparePendingLiveMessage('other', payload);
    const auth = authFixture({ live, userId: 'owner', messageOutbox: api });
    const request = auth.api.deleteLiveAccount('owner', () => true), done = ['invalid', 'error'].includes(outcome) ? assert.rejects(request) : request;
    await tick(); if (outcome === 'switched') auth.switchUser('other');
    if (outcome === 'cleanup-failed') f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
    const receipt = outcome === 'invalid' ? { deleted: 'true' } : live ? deletionReceipt() : { deleted: true, userId: 'owner' };
    if (outcome === 'error' && !live) auth.response.reject(Error('offline'));
    else auth.response.resolve(outcome === 'error' ? { error: Error('offline') } : live ? { data: { data: receipt } } : { data: receipt });
    await done;
    if (['invalid', 'error'].includes(outcome)) assert.equal((await api.loadPendingLiveMessages('owner', 'peer')).length, 1);
    else await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
    assert.equal((await api.loadPendingLiveMessages('other', 'peer')).length, 1); assert.equal(auth.listeners.size, 0);
    if (outcome === 'switched') assert.ok(!auth.calls.some(call => ['logout', 'clear'].includes(call[0])));
    if (outcome === 'cleanup-failed') {
      assert.ok(auth.calls.some(call => ['logout', 'clear'].includes(call[0])));
      f.state.hook = async () => {}; assert.equal(await f.runtime(P, !live).retryMessageOutboxDeletions(), true); assert.equal(f.memory.has(key(project)), false);
    }
  });
  await test('Ordinary logout does not erase or retire the outbox', async () => {
    const f = fixture(); await f.api.preparePendingLiveMessage('owner', payload); const before = [...f.memory];
    const auth = authFixture({ userId: 'owner', messageOutbox: f.api }); await auth.api.logoutLiveUser('owner', () => true);
    assert.deepEqual([...f.memory], before);
  });
  await test('Hung outbox cleanup does not prevent accepted deletion sign-out', async () => {
    const gate = deferred(), status = loadSource('rork-2026-main/expo/lib/privacy/localCleanupStatus.ts');
    const auth = authFixture({ cleanupStatus: status, setTimeout: fn => setTimeout(fn, 0), messageOutbox: { captureMessageOutboxDeletion: () => () => gate.promise } });
    const pending = auth.api.deleteLiveAccount('fixture-a', () => true); await tick(); auth.response.resolve({ data: { data: deletionReceipt() } });
    assert.equal(await pending, true); assert.equal(status.getLocalCleanupStatus(), 'checking');
    assert.ok(auth.calls.some(call => call[0] === 'logout')); gate.resolve(); await tick(); assert.equal(status.getLocalCleanupStatus(), 'idle');
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ scope: 'Actual outbox/auth code with isolated storage. No live accounts deleted, no native or production acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
