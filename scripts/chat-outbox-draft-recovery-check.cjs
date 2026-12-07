const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox, loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const scope = JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const draftKey = 'kurdlove:chat-draft:v1:' + scope;
const queueKey = 'kurdlove:message-outbox:v3:' + JSON.stringify(['https://fixture.invalid', 'owner', 'peer']);
const results = [];
function fixture(memory = new Map()) {
  const state = { hook: null, sends: [] };
  const storage = {
    getItem: async key => { await state.hook?.('read', key); return memory.get(key) ?? null; },
    setItem: async (key, raw) => { await state.hook?.('write', key, raw); memory.set(key, raw); await state.hook?.('ack', key, raw); },
    removeItem: async key => memory.delete(key), getAllKeys: async () => [...memory.keys()],
  };
  const imports = {
    '@/lib/api/client': { getApiBaseUrl: () => null },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { randomUUID },
    '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
    '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
  };
  const drafts = loadChatDraft({ imports });
  const outbox = loadOutbox({ imports, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid' } } } });
  function chat() {
    const f = screen();
    Object.assign(f.globals, outbox, {
      finalizeChatDraft: drafts.finalizeChatDraft,
      sendLiveMessage: async payload => { state.sends.push(payload.clientMessageId); await state.hook?.('send'); return { id: payload.clientMessageId }; },
    });
    return { ...f, retry: callback('retryPendingLiveMessage', f.globals) };
  }
  return { memory, state, drafts, outbox, chat };
}
async function prepare(f, target = scope, text = 'Original') {
  const draft = f.drafts.createChatDraft(target, text);
  await draft.start();
  const finish = draft.captureSend(text);
  const binding = await finish.persist();
  const item = await f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', recipientIsSynthetic: false, text }, binding);
  return { draft, finish, binding, item };
}
function storedDraft(f, target = draftKey) { return JSON.parse(f.memory.get(target)); }
function queue(f) { return JSON.parse(f.memory.get(queueKey)).items; }
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Automatic retry after a fresh runtime clears only its persisted draft generation', async () => {
    const f = fixture(), p = await prepare(f), next = fixture(f.memory);
    await next.chat().retry();
    assert.deepEqual(next.state.sends, [p.item.clientMessageId]); assert.equal(queue(next).length, 0);
    assert.equal(storedDraft(next).text, '');
    const reopened = next.drafts.createChatDraft(scope, 'Original'); await reopened.start(); assert.equal(reopened.getSnapshot().text, '');
  });
  await test('The same unchanged generation keeps its attempt ID after restart', async () => {
    const f = fixture(), first = await prepare(f), second = await prepare(fixture(f.memory));
    assert.equal(second.binding.generation, first.binding.generation);
    assert.equal(second.item.clientMessageId, first.item.clientMessageId);
  });
  await test('New intentional identical text gets a different ID even while old cleanup is pending', async () => {
    const f = fixture(), p = await prepare(f);
    await f.outbox.confirmPendingLiveMessage('owner', 'peer', p.item.clientMessageId);
    await p.finish(); p.draft.setText('Original'); await p.draft.flush();
    const binding = await p.draft.captureSend('Original').persist();
    const next = await f.outbox.preparePendingLiveMessage('owner', p.item.payload, binding);
    assert.notEqual(next.clientMessageId, p.item.clientMessageId); assert.equal(queue(f).length, 2);
    await fixture(f.memory).chat().retry(); assert.equal(queue(f).length, 0);
  });
  for (const text of ['Next message', 'Original']) await test(`Old acknowledgement preserves edits after restart: ${text}`, async () => {
    const f = fixture(), p = await prepare(f);
    p.draft.setText('Intermediate'); p.draft.setText(text); await p.draft.flush();
    const next = fixture(f.memory); await next.chat().retry();
    assert.equal(storedDraft(next).text, text); assert.equal(queue(next).length, 0);
  });
  await test('Confirmed attempts are cleaned without invoking transport again', async () => {
    const f = fixture(), p = await prepare(f);
    await f.outbox.confirmPendingLiveMessage('owner', 'peer', p.item.clientMessageId);
    const next = fixture(f.memory); await next.chat().retry();
    assert.deepEqual(next.state.sends, []); assert.equal(storedDraft(next).text, ''); assert.equal(queue(next).length, 0);
  });
  for (const phase of ['write', 'ack']) await test(`Draft cleanup ${phase} failure can restart without retransmission`, async () => {
    const f = fixture(); await prepare(f);
    f.state.hook = (operation, key, raw) => { if (operation === phase && key === draftKey && JSON.parse(raw).text === '') throw Error('disk'); };
    await f.chat().retry(); assert.equal(f.state.sends.length, 1);
    if (phase === 'write') { assert.equal(queue(f)[0].confirmed, true); assert.equal(storedDraft(f).text, 'Original'); }
    const next = fixture(f.memory); await next.chat().retry();
    assert.deepEqual(next.state.sends, []); assert.equal(queue(next).length, 0); assert.equal(storedDraft(next).text, '');
  });
  for (const phase of ['write', 'ack']) await test(`Queue cleanup ${phase} failure keeps receipt or empty queue across restart`, async () => {
    const f = fixture(); await prepare(f);
    f.state.hook = (operation, key, raw) => { if (operation === phase && key === queueKey && !JSON.parse(raw).items.length) throw Error('disk'); };
    await f.chat().retry(); assert.equal(f.state.sends.length, 1); assert.equal(storedDraft(f).text, '');
    const next = fixture(f.memory); await next.chat().retry(); assert.deepEqual(next.state.sends, []); assert.equal(queue(next).length, 0);
  });
  for (const phase of ['write', 'ack']) await test(`Receipt ${phase} failure retains original identity across restart`, async () => {
    const f = fixture(), p = await prepare(f);
    f.state.hook = (operation, key, raw) => { if (operation === phase && key === queueKey && JSON.parse(raw).items[0]?.confirmed) throw Error('disk'); };
    await f.chat().retry();
    const next = fixture(f.memory); await next.chat().retry();
    assert.deepEqual(next.state.sends, phase === 'write' ? [p.item.clientMessageId] : []);
    assert.equal(storedDraft(next).text, ''); assert.equal(queue(next).length, 0);
  });
  await test('Transport failure never clears text or records a receipt', async () => {
    const f = fixture(); await prepare(f); f.state.hook = operation => { if (operation === 'send') throw Error('offline'); };
    await f.chat().retry(); assert.equal(storedDraft(f).text, 'Original'); assert.equal(queue(f)[0].confirmed, undefined);
  });
  await test('Mounted composer reconciles automatic finalization and can save again', async () => {
    const f = fixture(), p = await prepare(f), stop = p.draft.subscribe(() => {});
    await f.chat().retry(); assert.equal(p.draft.getSnapshot().text, '');
    p.draft.setText('Next'); await p.draft.flush(); assert.equal(p.draft.getSnapshot().error, null); assert.equal(storedDraft(f).text, 'Next'); stop();
  });
  await test('Typing during automatic clear is not overwritten or made a stale writer', async () => {
    const f = fixture(), p = await prepare(f), stop = p.draft.subscribe(() => {});
    let release, enter;
    const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
    f.state.hook = async (phase, key, raw) => { if (phase === 'write' && key === draftKey && JSON.parse(raw).text === '') { enter(); await gate; } };
    const retry = f.chat().retry(); await entered; p.draft.setText('Typed during cleanup'); release(); await retry; await p.draft.flush();
    assert.equal(p.draft.getSnapshot().error, null); assert.equal(storedDraft(f).text, 'Typed during cleanup'); stop();
  });
  await test('Other share context, recipient and owner drafts are not cleared', async () => {
    const f = fixture(); await prepare(f);
    const scopes = [['live', 'owner', 'peer', 'other-share'], ['live', 'other', 'peer', 'plain'], ['local', 'owner', 'peer', 'plain'], ['live', 'owner', 'other', 'plain']].map(JSON.stringify);
    for (const target of scopes) { const draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText('Original'); await draft.flush(); }
    const before = scopes.map(target => f.memory.get('kurdlove:chat-draft:v1:' + target));
    await f.chat().retry(); assert.deepEqual(scopes.map(target => f.memory.get('kurdlove:chat-draft:v1:' + target)), before);
  });
  await test('A legacy unbound outbox item cannot erase matching text', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(scope); await draft.start(); draft.setText('Original'); await draft.flush();
    await f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Original' });
    const before = f.memory.get(draftKey); await f.chat().retry(); assert.equal(f.memory.get(draftKey), before);
  });
  await test('A bound send cannot duplicate an unresolved legacy item with identical payload', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(scope, 'Original'); await draft.start();
    const payload = { recipientId: 'peer', text: 'Original' };
    await f.outbox.preparePendingLiveMessage('owner', payload); const before = f.memory.get(queueKey);
    await assert.rejects(f.outbox.preparePendingLiveMessage('owner', payload, await draft.captureSend('Original').persist()), /previous message/);
    assert.equal(f.memory.get(queueKey), before);
  });
  await test('Legacy draft is upgraded before a bound send is enqueued', async () => {
    const f = fixture(new Map([[draftKey, JSON.stringify({ version: 1, scope, text: 'Original' })]]));
    const p = await prepare(f); assert.equal(storedDraft(f).generation, p.item.draft.generation);
  });
  await test('Malformed draft remains untouched and confirmed attempt remains recoverable', async () => {
    const f = fixture(); await prepare(f); f.memory.set(draftKey, '{broken'); await f.chat().retry();
    assert.equal(f.memory.get(draftKey), '{broken'); assert.equal(queue(f)[0].confirmed, true);
  });
  for (const mutate of [
    row => { row.draft.scope = JSON.stringify(['live', 'other', 'peer', 'plain', 'https://fixture.invalid']); },
    row => { row.draft.scope = JSON.stringify(['live', 'owner', 'other', 'plain', 'https://fixture.invalid']); },
    row => { row.draft.generation = ''; }, row => { row.confirmed = 'true'; },
  ]) await test(`Malformed/foreign binding is preserved (${mutate.toString()})`, async () => {
    const f = fixture(); await prepare(f); const rows = queue(f); mutate(rows[0]);
    const raw = JSON.stringify({ version: 3, project: 'https://fixture.invalid', items: rows }); f.memory.set(queueKey, raw);
    await assert.rejects(f.outbox.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
    await f.chat().retry(); assert.deepEqual(f.state.sends, []); assert.equal(f.memory.get(queueKey), raw);
  });
  await test('Confirmed account deletion prevents late finalization from recreating a draft', async () => {
    const f = fixture(), p = await prepare(f); await f.drafts.captureChatDraftDeletion('owner')();
    await assert.rejects(f.drafts.finalizeChatDraft(p.binding), /unavailable/); assert.equal(f.memory.has(draftKey), false);
  });
  await test('Binding input is snapshotted before asynchronous queue storage', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(scope, 'Original'); await draft.start();
    const binding = await draft.captureSend('Original').persist(), expected = { ...binding };
    const prepared = f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Original' }, binding);
    binding.generation = 'changed'; const item = await prepared; assert.deepEqual(JSON.parse(JSON.stringify(item.draft)), expected);
  });
  await test('Manual live send stops before transport when draft persistence fails', async () => {
    const f = fixture(), p = await prepare(f), c = f.chat();
    f.state.hook = (phase, key) => { if (phase === 'write' && key === draftKey) throw Error('disk'); };
    Object.assign(c.globals, { inputText: 'Original', isSendingMessage: false, setIsSendingMessage() {}, captureDraftSend: text => p.draft.captureSend(text),
      sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { timing() {}, sequence: () => ({ start() {} }) } });
    await callback('handleSend', c.globals)(); assert.deepEqual(f.state.sends, []); assert.equal(storedDraft(f).text, 'Original');
  });
  await test('Manual retry of a confirmed attempt only finalizes its draft and queue', async () => {
    const f = fixture(), p = await prepare(f); await f.outbox.confirmPendingLiveMessage('owner', 'peer', p.item.clientMessageId);
    const next = fixture(f.memory), draft = next.drafts.createChatDraft(scope); await draft.start(); const c = next.chat();
    Object.assign(c.globals, { inputText: 'Original', isSendingMessage: false, setIsSendingMessage() {}, captureDraftSend: text => draft.captureSend(text),
      clearSentComposerContext() {}, sendScale: {}, USE_NATIVE_DRIVER: false, Animated: { timing() {}, sequence: () => ({ start() {} }) } });
    await callback('handleSend', c.globals)(); assert.deepEqual(next.state.sends, []); assert.equal(storedDraft(next).text, ''); assert.equal(queue(next).length, 0);
  });
  await test('A failed post-write account check reconciles mounted text on the next retry', async () => {
    const f = fixture(), p = await prepare(f), stop = p.draft.subscribe(() => {});
    let committed = false;
    f.state.hook = (phase, key, raw) => {
      if (phase === 'ack' && key === draftKey && JSON.parse(raw).text === '') committed = true;
      if (phase === 'read' && committed && key.startsWith('kurdlove:chat-draft-deletion:')) throw Error('temporary storage error');
    };
    await f.chat().retry(); assert.equal(storedDraft(f).text, ''); assert.equal(p.draft.getSnapshot().text, 'Original');
    f.state.hook = null; await f.chat().retry(); assert.equal(p.draft.getSnapshot().text, '');
    p.draft.setText('Next'); await p.draft.flush(); assert.equal(p.draft.getSnapshot().error, null);
    assert.equal(storedDraft(f).text, 'Next'); assert.equal(f.state.sends.length, 1); stop();
  });
  await test('Finalization snapshots binding before awaiting storage', async () => {
    const f = fixture(), p = await prepare(f), binding = { ...p.binding };
    const pending = f.drafts.finalizeChatDraft(binding); binding.scope = JSON.stringify(['live', 'other', 'peer', 'plain', 'https://fixture.invalid']); binding.generation = 'changed';
    await pending; assert.equal(storedDraft(f).text, ''); assert.equal(f.memory.has('kurdlove:chat-draft:v1:' + binding.scope), false);
  });
  for (const generation of ['', {}, 'with spaces']) await test(`Malformed persisted generation stays untouched: ${JSON.stringify(generation)}`, async () => {
    const raw = JSON.stringify({ version: 1, scope, text: 'Original', generation });
    const f = fixture(new Map([[draftKey, raw]])), draft = f.drafts.createChatDraft(scope); await draft.start();
    assert.equal(draft.getSnapshot().ready, false); assert.match(draft.getSnapshot().error, /Nothing was deleted/); assert.equal(f.memory.get(draftKey), raw);
  });
  await test('Service conversation binds to its owner without clearing an ordinary chat', async () => {
    const f = fixture(), serviceScope = JSON.stringify(['live', 'owner', 'service:provider:peer', 'share', 'https://fixture.invalid']);
    await prepare(f, serviceScope);
    const plain = f.drafts.createChatDraft(scope); await plain.start(); plain.setText('Unrelated'); await plain.flush();
    await f.chat().retry(); assert.equal(storedDraft(f).text, 'Unrelated');
    assert.equal(storedDraft(f, 'kurdlove:chat-draft:v1:' + serviceScope).text, '');
  });
  await test('Confirmed image attempt is not retransmitted by the attachment button', async () => {
    const f = fixture(), payload = { recipientId: 'peer', recipientIsSynthetic: false, text: 'Image', type: 'image' };
    const item = await f.outbox.preparePendingLiveMessage('owner', payload);
    await f.outbox.confirmPendingLiveMessage('owner', 'peer', item.clientMessageId);
    assert.equal(await callback('appendDraftAttachment', f.chat().globals)('image', 'Image'), true);
    assert.deepEqual(f.state.sends, []); assert.equal(queue(f).length, 0);
  });
  await test('Wrong owner, mode or recipient binding is rejected before writing an outbox', async () => {
    for (const parts of [['live', 'other', 'peer', 'plain'], ['local', 'owner', 'peer', 'plain'], ['live', 'owner', 'other', 'plain']]) {
      const f = fixture();
      await assert.rejects(f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Original' }, { scope: JSON.stringify(parts), generation: randomUUID() }), /Nothing was deleted/);
      assert.equal(f.memory.size, 0);
    }
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ scope: 'Actual draft/outbox modules and screen callbacks, injected storage and simulated fresh runtimes; no real transport or physical-device acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, prepare };
