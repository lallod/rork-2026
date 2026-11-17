const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const root = 'kurdlove:chat-draft-backup:v1:', activeRoot = 'kurdlove:chat-draft:v1:';
const scope = JSON.stringify(['live', 'owner', 'peer', 'unknown-context', 'https://fixture.invalid']), key = root + JSON.stringify([scope, 'copy']);
const activeKey = activeRoot + scope, secondKey = root + JSON.stringify([scope, 'second']);
function fixture(raw = '{broken private data') {
  const memory = new Map([[key, raw], [activeKey, 'preserve consumed send receipt'], [secondKey, 'other copy'], ['messages', 'unchanged']]);
  const state = { hook: null, removes: [], reads: [] };
  const api = loadChatDraft({ imports: {
    '@react-native-async-storage/async-storage': { default: {
      getItem: async name => { state.reads.push(name); await state.hook?.('read', name); return memory.get(name) ?? null; },
      setItem: async (name, value) => memory.set(name, value), getAllKeys: async () => [...memory.keys()],
      removeItem: async name => { await state.hook?.('remove', name); state.removes.push(name); memory.delete(name); await state.hook?.('ack', name); },
    } }, 'expo-crypto': { randomUUID }, '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(), '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
  } });
  const candidate = { scope, key, raw };
  return { api, memory, state, candidate, remove: (entry = candidate, guard = () => true) => api.deleteUnreadableChatDraftCopy('live', 'owner', entry, guard) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
function callback(globals) {
  const { node } = variableInitializer('rork-2026-main/expo/components/ChatDraftLibrary.tsx', 'removeCopy');
  return evaluate('module.exports = ' + node.getText(), 'copy-disposal-callback.ts', { globals });
}
async function main() {
  await test('Only selected unreadable copy removed; active draft, other copies and messages preserved', async () => {
    const f = fixture(), before = [...f.memory].filter(([name]) => name !== key); await f.remove();
    assert.deepEqual([...f.memory], before); assert.deepEqual(f.state.removes, [key]); await f.remove(); assert.equal(f.state.removes.length, 1);
  });
  for (const raw of ['', 'null', '[]', '{}', '{bad', JSON.stringify({ version: 2, scope, id: 'copy', currentText: 'unsupported', original: null }), JSON.stringify({ version: 1, scope, id: 'copy', currentText: '', original: null })]) await test(`Unreadable or empty envelope can be explicitly discarded: ${raw.slice(0, 35)}`, async () => {
    const f = fixture(raw); assert.equal(f.api.unreadableChatDraftCopies({ scope, records: [f.candidate] }).length, 1); await f.remove(); assert.equal(f.memory.has(key), false);
  });
  for (const raw of [JSON.stringify({ version: 1, scope, id: 'copy', currentText: 'Keep readable', original: null }), JSON.stringify({ version: 1, scope, id: 'copy', currentText: '', original: JSON.stringify({ version: 1, scope, text: 'Saved readable text' }) })]) await test('Readable copies keep their existing separate review flow', async () => {
    const f = fixture(raw); assert.equal(f.api.unreadableChatDraftCopies({ scope, records: [f.candidate] }).length, 0); await assert.rejects(f.remove()); assert.equal(f.memory.get(key), raw);
  });
  for (const forged of [{ key: activeKey }, { key: 'messages' }, { key: root + ' ' + JSON.stringify([scope, 'copy']) }, { key: root + JSON.stringify([scope, '']) }, { scope: JSON.stringify(['live', 'foreign', 'peer', 'unknown-context', 'https://fixture.invalid']) }, { scope: JSON.stringify(['local', 'owner', 'peer', 'unknown-context', 'https://fixture.invalid']) }, { raw: 7 }]) await test(`Forged disposal denied: ${JSON.stringify(forged)}`, async () => {
    const f = fixture(), before = [...f.memory]; await assert.rejects(f.remove({ ...f.candidate, ...forged })); assert.deepEqual([...f.memory], before); assert.equal(f.state.removes.length, 0);
  });
  await test('Review filter ignores active records and noncanonical or foreign copy keys', () => {
    const f = fixture(); const copies = f.api.unreadableChatDraftCopies({ scope, records: [...f.memory].map(([key, raw]) => ({ key, raw })) });
    assert.deepEqual(copies.map(item => item.key), [key, secondKey]);
  });
  await test('Newer contents at selected address cannot be removed', async () => {
    const f = fixture(); f.memory.set(key, 'changed'); await assert.rejects(f.remove()); assert.equal(f.memory.get(key), 'changed'); assert.equal(f.state.removes.length, 0);
  });
  for (const moment of ['before', 'read', 'queued']) await test(`Account/policy change stops removal: ${moment}`, async () => {
    const f = fixture(); let current = moment !== 'before';
    if (moment === 'read') f.state.hook = (phase, name) => { if (phase === 'read' && name === key) current = false; };
    const operation = f.remove(f.candidate, () => current); if (moment === 'queued') current = false;
    await assert.rejects(operation); assert.equal(f.state.removes.length, 0);
  });
  await test('Deletion marker prevents disposal after account deletion', async () => {
    const f = fixture(); await f.api.captureChatDraftDeletion('owner')(); const before = f.state.removes.length; await assert.rejects(f.remove()); assert.equal(f.state.removes.length, before);
  });
  await test('Selected record is captured before awaiting the queue', async () => {
    const f = fixture(), candidate = { ...f.candidate }, operation = f.remove(candidate); candidate.key = secondKey; candidate.raw = 'other copy';
    await operation; assert.equal(f.memory.get(secondKey), 'other copy'); assert.deepEqual(f.state.removes, [key]);
  });
  for (const failure of ['read', 'remove', 'ack', 'reread']) await test(`Storage ${failure} failure is preserved or explicitly reconciled`, async () => {
    const f = fixture(); let removed = false;
    f.state.hook = (phase, name) => { if (name !== key) return; if (phase === 'ack') removed = true;
      if (phase === failure || (failure === 'reread' && removed && phase === 'read')) throw Error('disk'); };
    if (failure === 'ack') await f.remove(); else await assert.rejects(f.remove());
    assert.equal(f.memory.has(key), ['read', 'remove'].includes(failure));
    f.state.hook = null; await f.remove(); assert.equal(f.state.removes.length, 1);
  });
  await test('Changed data reappearing after removal are not silently deleted again', async () => {
    const f = fixture(); f.state.hook = (phase, name) => { if (phase === 'ack' && name === key) f.memory.set(key, 'newer'); };
    await assert.rejects(f.remove()); assert.equal(f.memory.get(key), 'newer'); assert.equal(f.state.removes.length, 1);
  });
  await test('Concurrent duplicate deletion is idempotent within one runtime', async () => {
    const f = fixture(); const first = f.remove(), second = f.remove(); await first; await second; assert.equal(f.state.removes.length, 1);
  });
  for (const reason of ['success', 'stale', 'blocked', 'busy', 'missing', 'delete-error', 'refresh-error', 'late-account']) await test(`Actual confirm callback: ${reason}`, async () => {
    let active = reason !== 'stale'; const effects = [], selection = { scope, key, raw: 'broken' };
    const globals = { selectedCopy: reason === 'missing' ? null : selection, pending: { current: reason === 'busy' }, current: () => active,
      recoveryAllowed: () => active && reason !== 'blocked', mode: 'live', ownerId: 'owner',
      setBusy: v => effects.push(['busy', v]), setFailed: v => effects.push(['failed', v]), setDeleteState: v => effects.push(['state', v]),
      setReview: v => effects.push(['review', v]), setSelectedCopy: v => effects.push(['selection', v]), setInventory: v => effects.push(['inventory', v]),
      deleteUnreadableChatDraftCopy: async () => { effects.push(['remove']); if (reason === 'delete-error') throw Error('uncertain'); if (reason === 'late-account') active = false; },
      listAccountChatDrafts: async () => { if (reason === 'refresh-error') throw Error('refresh'); return 'fresh'; },
    };
    await callback(globals)();
    if (['stale', 'blocked', 'busy', 'missing'].includes(reason)) assert.equal(effects.length, 0);
    if (reason === 'success') assert.ok(effects.some(e => e[0] === 'inventory' && e[1] === 'fresh'));
    if (reason === 'delete-error') { assert.ok(effects.some(e => e[0] === 'state' && e[1] === 'uncertain')); assert.ok(!effects.some(e => e[1] === 'deleted')); }
    if (reason === 'refresh-error') assert.ok(effects.some(e => e[0] === 'state' && e[1] === 'refresh'));
    if (reason === 'late-account') assert.ok(!effects.some(e => e[1] === 'deleted' || e[1] === 'fresh'));
  });
  const failures = results.filter(r => r.status === 'FAIL'); console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2)); if (failures.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
