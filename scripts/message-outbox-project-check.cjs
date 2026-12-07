const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox } = require('./lib/draft-encryption-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const P = 'https://project-one.invalid', Q = 'https://project-two.invalid';
const payload = { recipientId: 'peer', text: 'Private pending text' };
const key = (project, owner = 'owner', peer = 'peer') => 'kurdlove:message-outbox:v3:' + JSON.stringify([project, owner, peer]);
const oldKey = 'kurdlove:message-outbox:v2:owner:peer', legacyKey = 'kurdlove:message-outbox:v1:owner:peer';
const unproven = 'Older saved messages could not be linked to this server. They were kept and will not be sent automatically.';
function fixture(memory = new Map()) {
  const calls = [];
  const runtime = (project = P, apiMode = false) => loadOutbox({
    globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } },
    imports: {
      '@/lib/api/client': { getApiBaseUrl: () => { if (project === 'throws') throw Error('Invalid API configuration'); return project; } },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !apiMode },
      '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
      '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
      'expo-crypto': { randomUUID },
      '@react-native-async-storage/async-storage': { default: {
        getItem: async name => { calls.push(['read', name]); return memory.get(name) ?? null; },
        setItem: async (name, value) => { calls.push(['write', name]); memory.set(name, value); },
        removeItem: async name => { calls.push(['remove', name]); memory.delete(name); },
      } },
    },
  });
  return { memory, calls, runtime };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
async function main() {
  await test('Two projects with identical account and recipient IDs retain separate queues and retries', async () => {
    const f = fixture(), a = f.runtime(P), b = f.runtime(Q);
    const one = await a.preparePendingLiveMessage('owner', payload), two = await b.preparePendingLiveMessage('owner', payload);
    assert.notEqual(one.clientMessageId, two.clientMessageId);
    assert.equal((await f.runtime(P).loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, one.clientMessageId);
    assert.equal((await f.runtime(Q).loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, two.clientMessageId);
    await a.confirmPendingLiveMessage('owner', 'peer', one.clientMessageId);
    assert.equal((await b.loadPendingLiveMessages('owner', 'peer'))[0].confirmed, undefined);
    await a.clearPendingLiveMessage('owner', 'peer', one.clientMessageId);
    assert.equal((await b.loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, two.clientMessageId);
  });
  await test('Foreign project payload is never read when the current queue is absent', async () => {
    const f = fixture(); await f.runtime(Q).preparePendingLiveMessage('owner', payload); const before = [...f.memory]; f.calls.length = 0;
    assert.equal((await f.runtime(P).loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.ok(!f.calls.some(([, name]) => name === key(Q))); assert.deepEqual([...f.memory], before);
  });
  await test('Canonical origin shares a queue across hostname case and default port', async () => {
    const f = fixture(), one = await f.runtime('https://PROJECT-ONE.invalid:443/').preparePendingLiveMessage('owner', payload);
    assert.equal((await f.runtime(P).preparePendingLiveMessage('owner', payload)).clientMessageId, one.clientMessageId);
  });
  await test('Distinct ports and protocols do not share pending messages', async () => {
    const f = fixture(); await f.runtime(P).preparePendingLiveMessage('owner', payload);
    for (const project of ['https://project-one.invalid:9443', 'http://project-one.invalid']) assert.equal((await f.runtime(project).loadPendingLiveMessages('owner', 'peer')).length, 0);
  });
  for (const project of [undefined, '', 'invalid', 'file:///tmp', 'https://name:secret@project-one.invalid', P + '/other', P + '?other=1', P + '#other']) await test(`Invalid Supabase identity rejects before storage: ${project}`, async () => {
    const f = fixture(), api = f.runtime(project === undefined ? null : project);
    await assert.rejects(api.preparePendingLiveMessage('owner', payload));
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'));
    await assert.rejects(api.confirmPendingLiveMessage('owner', 'peer', 'id'));
    await assert.rejects(api.clearPendingLiveMessage('owner', 'peer', 'id'));
    assert.equal(f.calls.length, 0);
  });
  for (const change of ['project', 'version', 'missing-project', 'owner', 'recipient']) await test(`Forged scoped envelope is preserved: ${change}`, async () => {
    const f = fixture(), api = f.runtime(); await api.preparePendingLiveMessage('owner', payload);
    const value = JSON.parse(f.memory.get(key(P)));
    if (change === 'project') value.project = Q;
    if (change === 'missing-project') delete value.project;
    if (change === 'version') value.version = 2;
    if (change === 'owner') value.items[0].userId = 'foreign';
    if (change === 'recipient') value.items[0].recipientId = 'foreign';
    const raw = JSON.stringify(value); f.memory.set(key(P), raw);
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
    await assert.rejects(api.preparePendingLiveMessage('owner', payload), /Nothing was deleted/);
    assert.equal(f.memory.get(key(P)), raw);
  });
  for (const target of [oldKey, legacyKey]) await test(`Unproven older data never replay through the actual screen callback: ${target}`, async () => {
    const f = fixture(); const item = await f.runtime().preparePendingLiveMessage('owner', payload); f.memory.delete(key(P));
    f.memory.set(target, JSON.stringify(target === oldKey ? { version: 2, items: [item] } : item)); const before = [...f.memory];
    const chat = screen(); Object.assign(chat.globals, f.runtime()); await callback('retryPendingLiveMessage', chat.globals)();
    assert.deepEqual(chat.state.notices, [unproven]); assert.ok(!chat.state.calls.includes('send'));
    assert.deepEqual([...f.memory], before);
  });
  await test('Unproven legacy data also blocks an already existing scoped queue', async () => {
    const f = fixture(), api = f.runtime(); const item = await api.preparePendingLiveMessage('owner', payload);
    f.memory.set(oldKey, JSON.stringify({ version: 2, items: [item] })); const before = [...f.memory];
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /could not be linked/); assert.deepEqual([...f.memory], before);
  });
  await test('Empty v2 completion evidence preserves but does not replay a stale v1 item', async () => {
    const f = fixture(new Map([[oldKey, JSON.stringify({ version: 2, items: [] })], [legacyKey, 'old private text']]));
    assert.equal((await f.runtime().loadPendingLiveMessages('owner', 'peer')).length, 0);
    await f.runtime().preparePendingLiveMessage('owner', payload);
    assert.equal(f.memory.get(legacyKey), 'old private text'); assert.ok(f.memory.has(oldKey));
  });
  for (const id of ['', ' owner', 'owner ', 'a:b', 'a'.repeat(257)]) await test(`Ambiguous account or recipient ID rejects before storage: ${id.slice(0, 12)}`, async () => {
    const f = fixture(), api = f.runtime();
    await assert.rejects(api.loadPendingLiveMessages(id, 'peer')); await assert.rejects(api.preparePendingLiveMessage('owner', { ...payload, recipientId: id }));
    assert.equal(f.calls.length, 0);
  });
  await test('API and Supabase providers with the same origin do not share queues', async () => {
    const f = fixture(); const a = await f.runtime(P).preparePendingLiveMessage('owner', payload), b = await f.runtime(P, true).preparePendingLiveMessage('owner', payload);
    assert.notEqual(a.clientMessageId, b.clientMessageId); assert.ok(f.memory.has(key(P))); assert.ok(f.memory.has(key('api:' + P)));
  });
  await test('New API attempts persist their idempotent delivery contract across restart', async () => {
    const f = fixture(), api = f.runtime(P, true); const item = await api.preparePendingLiveMessage('owner', payload);
    assert.equal(item.apiSendVersion, 1); assert.equal((await f.runtime(P, true).loadPendingLiveMessages('owner', 'peer'))[0].apiSendVersion, 1);
  });
  for (const operation of ['load', 'prepare', 'confirm', 'clear', 'screen']) await test(`Unproven pre-upgrade API attempt blocks ${operation} without deleting or resending`, async () => {
    const f = fixture(), api = f.runtime(P, true); const item = await api.preparePendingLiveMessage('owner', payload);
    const target = key('api:' + P), envelope = JSON.parse(f.memory.get(target)); delete envelope.items[0].apiSendVersion;
    f.memory.set(target, JSON.stringify(envelope)); const before = [...f.memory];
    const message = 'Some older messages need review before retrying. Your saved messages were kept.';
    if (operation === 'screen') {
      const chat = screen(); Object.assign(chat.globals, f.runtime(P, true)); await callback('retryPendingLiveMessage', chat.globals)();
      assert.deepEqual(chat.state.notices, [message]); assert.ok(!chat.state.calls.includes('send'));
    } else {
      const run = operation === 'load' ? api.loadPendingLiveMessages('owner', 'peer')
        : operation === 'prepare' ? api.preparePendingLiveMessage('owner', { ...payload, text: 'New text' })
          : operation === 'confirm' ? api.confirmPendingLiveMessage('owner', 'peer', item.clientMessageId)
            : api.clearPendingLiveMessage('owner', 'peer', item.clientMessageId);
      await assert.rejects(run, { message });
    }
    assert.deepEqual([...f.memory], before);
  });
  await test('Already confirmed old API attempts can finalize without another send', async () => {
    const f = fixture(), api = f.runtime(P, true); const item = await api.preparePendingLiveMessage('owner', payload);
    const target = key('api:' + P), envelope = JSON.parse(f.memory.get(target)); delete envelope.items[0].apiSendVersion; envelope.items[0].confirmed = true;
    f.memory.set(target, JSON.stringify(envelope));
    assert.equal((await f.runtime(P, true).loadPendingLiveMessages('owner', 'peer'))[0].confirmed, true);
    assert.equal(await api.clearPendingLiveMessage('owner', 'peer', item.clientMessageId), true);
    assert.equal((await api.loadPendingLiveMessages('owner', 'peer')).length, 0);
  });
  await test('Unsupported API contract markers remain unreadable and untouched', async () => {
    const f = fixture(), api = f.runtime(P, true); await api.preparePendingLiveMessage('owner', payload);
    const target = key('api:' + P), envelope = JSON.parse(f.memory.get(target)); envelope.items[0].apiSendVersion = 2;
    f.memory.set(target, JSON.stringify(envelope)); const before = [...f.memory];
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/); assert.deepEqual([...f.memory], before);
  });
  await test('Separate API base paths retain independent queues', async () => {
    const f = fixture(); await f.runtime(P + '/one', true).preparePendingLiveMessage('owner', payload);
    assert.equal((await f.runtime(P + '/two', true).loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.equal((await f.runtime(P + '/one/', true).loadPendingLiveMessages('owner', 'peer')).length, 1);
  });
  await test('Invalid API configuration does not crash module import but blocks storage', async () => {
    const f = fixture(), api = f.runtime('throws', true);
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/); assert.equal(f.calls.length, 0);
  });
  await test('Project configuration is captured for the module lifetime', async () => {
    const f = fixture(), api = f.runtime(P); await api.preparePendingLiveMessage('owner', payload);
    const other = f.runtime(Q); await other.preparePendingLiveMessage('owner', { ...payload, text: 'Other' });
    assert.equal((await api.loadPendingLiveMessages('owner', 'peer'))[0].payload.text, payload.text);
  });
  await test('Late account change hides the legacy warning and never sends', async () => {
    const f = screen({ step: async (name, state) => { if (name === 'load') { state.current = false; throw Error(unproven); } } });
    await f.retry(); assert.equal(f.state.notices.length, 0); assert.ok(!f.state.calls.includes('send'));
  });
  const failures = results.filter(r => r.status !== 'PASS');
  console.log(JSON.stringify({ scope: 'Actual outbox and screen callbacks with isolated storage; no live transport, browser or physical acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
