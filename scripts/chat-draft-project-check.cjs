const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadOutbox, loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const P = 'https://project-one.invalid', Q = 'https://project-two.invalid';
const ROOT = 'kurdlove:chat-draft:v1:', BACKUP = 'kurdlove:chat-draft-backup:v1:', MARKER = 'kurdlove:chat-draft-deletion:v1:';
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
const results = [];
function fixture(memory = new Map()) {
  const calls = [], state = { hook: null };
  const storage = {
    getAllKeys: async () => [...memory.keys()],
    getItem: async key => { calls.push(['read', key]); await state.hook?.('read', key); return memory.get(key) ?? null; },
    setItem: async (key, raw) => { calls.push(['write', key]); await state.hook?.('write', key, raw); memory.set(key, raw); await state.hook?.('ack', key, raw); },
    removeItem: async key => { calls.push(['remove', key]); await state.hook?.('remove', key); memory.delete(key); },
  };
  const runtime = (url = P, provider = 'supabase') => {
    const project = projectFixture(url, provider);
    const imports = {
      '@/lib/messages/chatDraftProject': project,
      '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
      '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
      '@/lib/api/client': { getApiBaseUrl: () => url },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => provider === 'supabase' },
      'expo-crypto': { randomUUID }, '@react-native-async-storage/async-storage': { default: storage },
    };
    return { ...project, ...loadChatDraft({ imports }),
      outbox: loadOutbox({ imports, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: url } } } }),
    };
  };
  return { calls, state, memory, runtime };
}
async function save(api, text = 'Private text', mode = 'live', owner = 'owner') {
  const scope = api.chatDraftScope(mode, owner, 'peer', 'plain'), draft = api.createChatDraft(scope);
  await draft.start(); draft.setText(text); await draft.flush();
  assert.equal(draft.getSnapshot().error, null);
  return { scope, draft, key: ROOT + scope };
}
const current = () => true;
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  for (const mode of ['live', 'local']) await test(`${mode}: identical account and recipient IDs in two projects remain separate after restart`, async () => {
    const f = fixture(), a = f.runtime(), b = f.runtime(Q);
    const one = await save(a, 'Private one', mode), two = await save(b, 'Private two', mode);
    assert.notEqual(one.scope, two.scope);
    for (const [url, scope, text] of [[P, one.scope, 'Private one'], [Q, two.scope, 'Private two']]) {
      const next = f.runtime(url), draft = next.createChatDraft(scope); await draft.start();
      assert.equal(draft.getSnapshot().text, text);
      assert.equal((await next.listAccountChatDrafts(mode, 'owner')).drafts[0].scope, scope);
    }
  });
  await test('Canonical project, provider, path, port and protocol boundaries', async () => {
    const f = fixture(), saved = await save(f.runtime());
    assert.equal(f.runtime('https://PROJECT-ONE.invalid:443/').chatDraftScope('live', 'owner', 'peer', 'plain'), saved.scope);
    const identities = [[P, 'supabase'], [P, 'api'], [P + '/v1', 'api'], [P + '/v2', 'api'], [P + ':9443', 'supabase'], ['http://project-one.invalid', 'supabase']];
    assert.equal(new Set(identities.map(([url, provider]) => f.runtime(url, provider).getChatDraftProject())).size, identities.length);
    assert.equal(f.runtime(P + '/v1/', 'api').getChatDraftProject(), f.runtime(P + '/v1', 'api').getChatDraftProject());
  });
  for (const url of [null, '', 'invalid', 'file:///tmp', 'https://name:secret@project-one.invalid', P + '/other', P + '?q=1', P + '#fragment']) {
    await test(`Invalid configuration fails without storage: ${url}`, async () => {
      const f = fixture(), api = f.runtime(url), draft = api.createChatDraft(api.chatDraftScope('live', 'owner', 'peer', 'plain'));
      await draft.start(); draft.setText('Unsaved'); await draft.flush();
      assert.equal(draft.getSnapshot().ready, false); assert.ok(draft.getSnapshot().error);
      assert.throws(() => api.captureChatDraftDeletion('owner'));
      await assert.rejects(api.listAccountChatDrafts('live', 'owner'));
      assert.equal(f.calls.length, 0); assert.equal(f.memory.size, 0);
    });
  }
  await test('Inventory never reads foreign draft or recovery payloads', async () => {
    const f = fixture(), a = f.runtime(), b = f.runtime(Q), saved = await save(b);
    const backup = BACKUP + JSON.stringify([saved.scope, 'copy']); f.memory.set(backup, 'foreign private bytes');
    const before = [...f.memory]; f.calls.length = 0;
    const inventory = await a.listAccountChatDrafts('live', 'owner');
    assert.equal(inventory.drafts.length + inventory.targets.length, 0); assert.equal(inventory.unlinked, undefined);
    assert.ok(!f.calls.some(([, key]) => key === saved.key || key === backup)); assert.deepEqual([...f.memory], before);
  });
  for (const operation of ['controller', 'copies', 'read-copy', 'delete-copy', 'inspect-export', 'read-export', 'delete-unreadable', 'validate', 'finalize', 'list-other', 'resume']) {
    await test(`Forged foreign-project candidate denied before reading private storage: ${operation}`, async () => {
      const f = fixture(), a = f.runtime(), saved = await save(f.runtime(Q));
      const raw = f.memory.get(saved.key), scope = saved.scope;
      const candidate = { scope, raw, text: 'Private text', contextConsumed: false };
      const copy = { scope, id: 'copy', raw: JSON.stringify({ version: 1, scope, id: 'copy', currentText: 'Private text', original: null }), text: 'Private text', kind: 'current' };
      const backupKey = BACKUP + JSON.stringify([scope, 'copy']); f.memory.set(backupKey, copy.raw);
      const before = [...f.memory]; f.calls.length = 0;
      const actions = {
        copies: () => a.listChatDraftRecoveryCopies(scope),
        'read-copy': () => a.readChatDraftRecoveryText(scope, copy, current),
        'delete-copy': () => a.deleteChatDraftRecoveryCopy(scope, copy, current),
        'inspect-export': () => a.inspectChatDraftData('live', 'owner', scope, current),
        'read-export': () => a.readChatDraftDataExport('live', 'owner', { scope, records: [{ key: saved.key, raw }] }, current),
        'delete-unreadable': () => a.deleteUnreadableChatDraftCopy('live', 'owner', { scope, key: backupKey, raw: '{private' }, current),
        validate: () => a.validateAccountChatDraft('live', 'owner', candidate),
        finalize: () => a.finalizeChatDraft({ scope, generation: JSON.parse(raw).generation }),
        'list-other': () => a.listOtherChatDrafts(scope),
        resume: () => a.validateChatDraftResume(a.chatDraftScope('live', 'owner', 'peer', 'other'), candidate),
      };
      if (operation === 'controller') {
        const draft = a.createChatDraft(scope); await draft.start(); draft.setText('overwrite'); await draft.flush();
        assert.equal(draft.getSnapshot().ready, false); assert.equal(draft.captureSend('overwrite'), null);
      } else await assert.rejects(actions[operation]());
      assert.equal(f.calls.length, 0); assert.deepEqual([...f.memory], before);
    });
  }
  for (const kind of ['draft', 'copy', 'corrupt-draft', 'corrupt-copy']) await test(`Unproven ${kind}: metadata warning without reading, copying or deleting text`, async () => {
    const f = fixture(), a = f.runtime(), legacy = JSON.stringify(['live', 'owner', 'peer', 'plain']);
    const key = kind.includes('copy') ? BACKUP + JSON.stringify([legacy, 'copy']) : ROOT + legacy;
    const raw = kind.startsWith('corrupt') ? '{private' : JSON.stringify({ version: 1, scope: legacy, text: 'Legacy private text', generation: 'one' });
    f.memory.set(key, raw); f.calls.length = 0;
    const inventory = await a.listAccountChatDrafts('live', 'owner');
    assert.equal(inventory.unlinked, true); assert.equal(inventory.drafts.length + inventory.targets.length, 0);
    await assert.rejects(a.finalizeChatDraft({ scope: legacy, generation: 'one' }));
    assert.ok(!f.calls.some(([, name]) => name === key));
    await save(a, 'New scoped text');
    await assert.rejects(a.captureChatDraftDeletion('owner')());
    assert.equal(await f.runtime().retryChatDraftDeletions(), false);
    assert.equal(f.memory.get(key), raw);
  });
  await test('Legacy deletion marker does not retire or erase a new scoped account', async () => {
    const f = fixture(), a = f.runtime(); f.memory.set(MARKER + JSON.stringify(['live', 'owner']), deleted);
    const saved = await save(a); assert.equal(await a.retryChatDraftDeletions(), false);
    assert.ok(f.memory.has(saved.key)); assert.equal(saved.draft.getSnapshot().text, 'Private text');
  });
  await test('Deletion erases only the captured project, live owner and its copies', async () => {
    const f = fixture(), a = f.runtime(), b = f.runtime(Q);
    const one = await save(a), two = await save(b), local = await save(a, 'Demo', 'local'), other = await save(a, 'Other', 'live', 'other');
    const copy = BACKUP + JSON.stringify([one.scope, 'copy']); f.memory.set(copy, '{private');
    const foreignCopy = BACKUP + JSON.stringify([two.scope, 'copy']); f.memory.set(foreignCopy, '{foreign');
    const remove = a.captureChatDraftDeletion('owner');
    assert.ok(f.memory.has(one.key)); await remove();
    assert.ok(!f.memory.has(one.key) && !f.memory.has(copy));
    for (const key of [two.key, local.key, other.key, foreignCopy]) assert.ok(f.memory.has(key));
    const before = [...f.memory]; f.calls.length = 0;
    assert.equal(await b.retryChatDraftDeletions(), true);
    assert.deepEqual([...f.memory], before); assert.equal(f.calls.length, 0);
    const reopened = b.createChatDraft(two.scope); await reopened.start(); assert.equal(reopened.getSnapshot().text, 'Private text');
    const retired = f.runtime().createChatDraft(one.scope); await retired.start(); assert.equal(retired.getSnapshot().ready, false);
  });
  await test('Partial removal survives restart without touching a second project', async () => {
    const f = fixture(), a = f.runtime(), one = await save(a), two = await save(f.runtime(Q));
    f.state.hook = (phase, key) => { if (phase === 'remove' && key === one.key) throw Error('disk unavailable'); };
    await assert.rejects(a.captureChatDraftDeletion('owner')());
    f.state.hook = null;
    assert.equal(await f.runtime().retryChatDraftDeletions(), true);
    assert.ok(!f.memory.has(one.key)); assert.ok(f.memory.has(two.key));
  });
  await test('An in-flight write cannot resurrect retired data or retire another project', async () => {
    const f = fixture(), a = f.runtime(), one = await save(a), two = await save(f.runtime(Q));
    let entered, release;
    const waiting = new Promise(resolve => { entered = resolve; }), blocked = new Promise(resolve => { release = resolve; });
    f.state.hook = async (phase, key) => { if (phase === 'write' && key === one.key) { entered(); await blocked; } };
    one.draft.setText('Late text'); await waiting;
    const deletion = a.captureChatDraftDeletion('owner')();
    release(); await one.draft.flush(); await deletion;
    assert.ok(!f.memory.has(one.key)); assert.ok(f.memory.has(two.key));
  });
  for (const project of ['legacy', Q, P]) await test(`New outbox binding requires this exact project: ${project}`, async () => {
    const f = fixture(), a = f.runtime();
    const parts = ['live', 'owner', 'peer', 'plain']; if (project !== 'legacy') parts.push(project);
    const binding = { scope: JSON.stringify(parts), generation: 'one' };
    if (project === P) {
      const item = await a.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Text' }, binding);
      assert.equal(item.draft.scope, binding.scope);
    } else {
      await assert.rejects(a.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Text' }, binding));
      assert.equal(f.memory.size, 0);
    }
  });
  for (const project of ['legacy', Q]) await test(`Existing outbox receipt compatibility and foreign rejection: ${project}`, async () => {
    const f = fixture(), a = f.runtime(), saved = await save(a), binding = await saved.draft.captureSend('Private text').persist();
    await a.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Private text' }, binding);
    const key = [...f.memory.keys()].find(key => key.startsWith('kurdlove:message-outbox:v3:'));
    const envelope = JSON.parse(f.memory.get(key)), item = envelope.items[0], parts = JSON.parse(item.draft.scope);
    if (project === 'legacy') parts.pop(); else parts[4] = project;
    item.draft.scope = JSON.stringify(parts); item.fingerprint = JSON.stringify([item.payload, item.draft.scope, item.draft.generation]);
    const raw = JSON.stringify(envelope); f.memory.set(key, raw);
    if (project === 'legacy') assert.equal((await a.outbox.loadPendingLiveMessages('owner', 'peer')).length, 1);
    else await assert.rejects(a.outbox.loadPendingLiveMessages('owner', 'peer'));
    assert.equal(f.memory.get(key), raw); assert.equal(JSON.parse(f.memory.get(saved.key)).text, 'Private text');
  });
  await test('Actual chat retry preserves acknowledged legacy ownership evidence without resending', async () => {
    const { screen, callback } = require('./chat-image-account-safety-check.cjs');
    const f = fixture(), a = f.runtime(), saved = await save(a), binding = await saved.draft.captureSend('Private text').persist();
    await a.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Private text' }, binding);
    const key = [...f.memory.keys()].find(key => key.startsWith('kurdlove:message-outbox:v3:'));
    const envelope = JSON.parse(f.memory.get(key)), item = envelope.items[0];
    item.draft.scope = JSON.stringify(JSON.parse(item.draft.scope).slice(0, 4)); item.confirmed = true;
    item.fingerprint = JSON.stringify([item.payload, item.draft.scope, item.draft.generation]);
    const raw = JSON.stringify(envelope); f.memory.set(key, raw);
    const original = JSON.stringify({ version: 1, scope: item.draft.scope, text: 'Private text', generation: binding.generation });
    f.memory.set(ROOT + item.draft.scope, original);
    const chat = screen(); let sends = 0;
    Object.assign(chat.globals, a.outbox, { finalizeChatDraft: a.finalizeChatDraft, sendLiveMessage: async () => { sends++; } });
    await callback('retryPendingLiveMessage', chat.globals)();
    assert.equal(sends, 0); assert.equal(f.memory.get(key), raw);
    assert.equal(f.memory.get(ROOT + item.draft.scope), original);
    assert.ok(chat.state.notices.some(notice => notice.includes('Nothing was deleted')));
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual draft, project and outbox modules with isolated storage and separate runtimes. No real account deletion or native acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
