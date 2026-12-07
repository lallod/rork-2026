const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox } = require('./lib/draft-encryption-fixture.cjs');
const { screen } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const project = 'https://fixture.invalid';
const key = 'kurdlove:message-outbox:v3:' + JSON.stringify([project, 'owner', 'peer']);
const unscoped = 'kurdlove:message-outbox:v2:owner:peer';
const legacy = 'kurdlove:message-outbox:v1:owner:peer';
const payload = { recipientId: 'peer', text: 'Keep this message' };
const results = [];
function fixture(memory = new Map()) {
  let next = 0;
  const state = { fail: null, afterWrite: false, calls: [], hook: null };
  async function step(operation, target) {
    state.calls.push([operation, target]);
    await state.hook?.(operation, target);
    if (state.fail === operation) throw Error('Storage unavailable');
  }
  const api = loadOutbox({ globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } }, imports: {
    '@/lib/api/client': { getApiBaseUrl: () => null },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
    '@react-native-async-storage/async-storage': { default: {
      getItem: async target => { await step('read', target); return memory.get(target) ?? null; },
      setItem: async (target, value) => {
        await step('write', target); memory.set(target, value);
        if (state.afterWrite) throw Error('Write acknowledgement lost');
      },
      removeItem: async target => { await step('remove', target); memory.delete(target); },
    } },
    'expo-crypto': { randomUUID: () => `fixed-${++next}` },
    '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
  } });
  return { api, memory, state };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function legacyFixture() {
  const f = fixture();
  const pending = await f.api.preparePendingLiveMessage('owner', payload);
  f.memory.set(legacy, JSON.stringify(pending));
  f.memory.delete(key);
  f.memory.set(unscoped, JSON.stringify({ version: 2, items: [] }));
  f.state.calls = [];
  return { ...f, pending };
}
async function main() {
  for (const departed of [false, true]) await test(`Unreadable queue notice respects current screen: ${!departed}`, async () => {
    const f = screen({ step: async (name, state) => {
      if (name === 'load') {
        state.current = !departed;
        throw Error('Saved messages could not be read. Nothing was deleted.');
      }
    } });
    await f.retry();
    assert.equal(f.state.notices.length, departed ? 0 : 1);
    assert.equal(f.state.calls.includes('send'), false);
  });
  for (const raw of ['', '{broken', 'null', '[]', '{"version":3,"items":[]}', '{"version":3,"project":"https://fixture.invalid","items":[{}]}']) {
    for (const target of [key, legacy]) await test(`Preserve unreadable ${target.includes(':v1:') ? 'legacy' : 'v3'} ${raw}`, async () => {
      const f = fixture(new Map([[target, raw]]));
      const error = target === legacy ? /could not be linked/ : /Nothing was deleted/;
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), error);
      await assert.rejects(f.api.preparePendingLiveMessage('owner', payload), error);
      await assert.rejects(f.api.clearPendingLiveMessage('owner', 'peer', 'unknown'), error);
      assert.equal(f.memory.get(target), raw);
      assert.ok(f.state.calls.every(([operation]) => operation === 'read'));
    });
  }
  for (const [name, mutate] of [
    ['wrong owner', row => { row.userId = 'other'; }],
    ['wrong recipient', row => { row.recipientId = 'other'; }],
    ['payload recipient', row => { row.payload.recipientId = 'other'; }],
    ['fingerprint mismatch', row => { row.payload.text = 'Changed'; }],
    ['empty message ID', row => { row.clientMessageId = ''; }],
    ['invalid date', row => { row.createdAt = 'invalid'; }],
    ['invalid text', row => { row.payload.text = {}; }],
    ['invalid media', row => { row.payload.mediaUri = {}; }],
    ['invalid type', row => { row.payload.type = 'unknown'; }],
    ['invalid synthetic flag', row => { row.payload.recipientIsSynthetic = 'true'; }],
  ]) await test(`Reject and preserve ${name}`, async () => {
    const f = await legacyFixture(); mutate(f.pending);
    const raw = JSON.stringify({ version: 3, project, items: [f.pending] }); f.memory.set(key, raw);
    await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
    assert.equal(f.memory.get(key), raw);
    assert.ok(f.memory.has(legacy));
  });
  await test('Duplicate persisted IDs cannot acknowledge multiple pending messages', async () => {
    const f = await legacyFixture();
    const raw = JSON.stringify({ version: 3, project, items: [f.pending, f.pending] }); f.memory.set(key, raw);
    await assert.rejects(f.api.clearPendingLiveMessage('owner', 'peer', f.pending.clientMessageId), /Nothing was deleted/);
    assert.equal(f.memory.get(key), raw);
  });
  await test('Unproven legacy identity and payload are preserved without migration', async () => {
    const f = await legacyFixture(); f.memory.delete(unscoped); const before = [...f.memory];
    await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /could not be linked/);
    assert.deepEqual([...f.memory], before);
  });
  for (const operation of ['prepare', 'confirm', 'clear']) await test(`Unproven v2 data blocks ${operation} without mutations`, async () => {
    const f = await legacyFixture(); f.memory.set(unscoped, JSON.stringify({ version: 2, items: [f.pending] })); const before = [...f.memory];
    const call = operation === 'prepare' ? f.api.preparePendingLiveMessage('owner', payload)
      : operation === 'confirm' ? f.api.confirmPendingLiveMessage('owner', 'peer', f.pending.clientMessageId)
      : f.api.clearPendingLiveMessage('owner', 'peer', f.pending.clientMessageId);
    await assert.rejects(call, /could not be linked/); assert.deepEqual([...f.memory], before);
  });
  await test('Empty v2 completion marker prevents legacy resurrection without removing evidence', async () => {
    const f = await legacyFixture(), before = [...f.memory];
    assert.equal((await fixture(f.memory).api.loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.deepEqual([...f.memory], before);
  });
  await test('Lost project-bound write acknowledgement recovers the same ID', async () => {
    const f = fixture(); f.state.afterWrite = true;
    await assert.rejects(f.api.preparePendingLiveMessage('owner', payload), /acknowledgement/);
    const pending = JSON.parse(f.memory.get(key)).items[0]; f.state.afterWrite = false;
    assert.equal((await f.api.preparePendingLiveMessage('owner', payload)).clientMessageId, pending.clientMessageId);
  });
  await test('Concurrent duplicate prepares return one persisted identity', async () => {
    const f = fixture();
    const rows = await Promise.all(Array.from({ length: 20 }, () => f.api.preparePendingLiveMessage('owner', payload)));
    assert.equal(new Set(rows.map(row => row.clientMessageId)).size, 1);
    assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer')).length, 1);
  });
  await test('Concurrent clear and append preserve new messages', async () => {
    const f = fixture(), first = await f.api.preparePendingLiveMessage('owner', payload);
    await Promise.all([
      f.api.clearPendingLiveMessage('owner', 'peer', first.clientMessageId),
      ...Array.from({ length: 20 }, (_, i) => f.api.preparePendingLiveMessage('owner', { ...payload, text: `Message ${i}` })),
    ]);
    const rows = await f.api.loadPendingLiveMessages('owner', 'peer');
    assert.equal(rows.length, 20); assert.ok(rows.every(row => row.clientMessageId !== first.clientMessageId));
  });
  await test('Write failure does not poison the mutation chain', async () => {
    const f = fixture(); f.state.fail = 'write';
    await assert.rejects(f.api.preparePendingLiveMessage('owner', payload));
    f.state.fail = null;
    await f.api.preparePendingLiveMessage('owner', payload);
    assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer')).length, 1);
  });
  await test('Clear failure preserves the pending ID for idempotent retry', async () => {
    const f = fixture(), first = await f.api.preparePendingLiveMessage('owner', payload);
    f.state.fail = 'write';
    await assert.rejects(f.api.clearPendingLiveMessage('owner', 'peer', first.clientMessageId));
    f.state.fail = null;
    assert.equal((await f.api.preparePendingLiveMessage('owner', payload)).clientMessageId, first.clientMessageId);
  });
  await test('Capacity failure preserves all existing entries', async () => {
    const f = fixture();
    for (let i = 0; i < 50; i++) await f.api.preparePendingLiveMessage('owner', { ...payload, text: `Message ${i}` });
    const raw = f.memory.get(key);
    await assert.rejects(f.api.preparePendingLiveMessage('owner', payload), /Too many/);
    assert.equal(f.memory.get(key), raw);
  });
  await test('Lost clear acknowledgement remains empty after restart', async () => {
    const f = fixture(), row = await f.api.preparePendingLiveMessage('owner', payload);
    f.state.afterWrite = true;
    await assert.rejects(f.api.clearPendingLiveMessage('owner', 'peer', row.clientMessageId), /acknowledgement/);
    assert.equal((await fixture(f.memory).api.loadPendingLiveMessages('owner', 'peer')).length, 0);
  });
  await test('One blocked conversation does not block another account', async () => {
    const f = fixture(); let release, entered;
    const ready = new Promise(resolve => { entered = resolve; });
    f.state.hook = async (operation, target) => {
      if (operation === 'write' && target === key) { entered(); await new Promise(resolve => { release = resolve; }); }
    };
    const pending = f.api.preparePendingLiveMessage('owner', payload);
    await ready;
    try {
      const other = await f.api.preparePendingLiveMessage('other', payload);
      assert.equal(other.userId, 'other');
    } finally { release(); }
    await pending;
  });
  console.log(JSON.stringify({ scope: 'Actual outbox source, injected local storage failures; one JS runtime, no server or native acceptance.', results }, null, 2));
  console.log(`${results.filter(row => row.status === 'PASS').length}/${results.length} checks passed`);
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
