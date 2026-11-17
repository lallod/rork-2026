const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const { messageStorageFixture } = require('./lib/local-message-storage-fixture.cjs');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const P = 'https://fixture.invalid', Q = 'https://other.fixture.invalid';
const row = (id = 'message', text = 'Private text') => ({ id, text, senderId: 'me', timestamp: '12:00', read: true, type: 'text' });
const request = { id: 'request', recipientId: 'owner', requesterId: 'peer', name: 'Member', avatar: '', message: 'Private request', time: '1h' };
const binding = (project = P, extra = {}) => ({ scope: JSON.stringify(['local', 'owner', 'peer', 'plain', project]), generation: 'one', ...extra });
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(memory = new Map(), url = P, provider = 'supabase', options = {}) {
  const state = { calls: [], hook: null };
  const storage = {
    async getAllKeys() { state.calls.push(['keys']); await state.hook?.('keys'); return [...memory.keys()]; },
    async getItem(key) { state.calls.push(['read', key]); await state.hook?.('read', key); return memory.get(key) ?? null; },
    async setItem(key, value) { state.calls.push(['write', key]); await state.hook?.('write', key); memory.set(key, value); await state.hook?.('ack', key); },
    async removeItem(key) { state.calls.push(['remove', key]); memory.delete(key); },
  };
  const backend = projectFixture(url, provider);
  const namespace = messageStorageFixture(storage, backend, options);
  const imports = {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/messages/chatDraftProject': backend,
    '@/lib/messages/localMessageStorage': namespace,
    '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
    '@/lib/i18n': { formatAppTime: () => '12:00' },
  };
  const threads = loadSource(root + 'localThreads.ts', { imports });
  imports['@/lib/messages/localThreads'] = threads;
  const requests = loadSource(root + 'localRequests.ts', { imports });
  const attempts = loadSource(root + 'localSendAttempts.ts', { imports }).createLocalSendAttempts();
  return { memory, state, backend, namespace, threads, requests, attempts,
    key: (kind, owner = 'owner', peer = 'peer') => namespace.localMessageStorageKey(kind, owner, peer),
    seedRequest() { memory.set(namespace.localMessageStorageKey('requests'), JSON.stringify({ requests: [request], seededRecipientIds: ['owner'] })); },
  };
}
async function main() {
  for (const [url, provider] of [[Q, 'supabase'], [P, 'api'], [P + '/v1', 'api'], [P + '/v2', 'api']]) {
    await test(`Identical account and peer stay separated: ${provider} ${url}`, async () => {
      const a = fixture(), b = fixture(a.memory, url, provider);
      await a.threads.appendLocalChatMessage('owner', 'peer', row());
      await a.attempts.prepare('owner', 'peer', row()); a.seedRequest();
      const original = new Map(a.memory);
      assert.equal((await b.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
      assert.equal((await b.threads.fetchLocalChatThreads('owner')).length, 0);
      assert.equal((await b.attempts.loadUnbound('owner', 'peer')).length, 0);
      assert.equal((await b.requests.fetchLocalMessageRequests('owner')).length, 0);
      assert.ok(!b.state.calls.some(([op, key]) => op === 'read' && original.has(key)));
      await b.threads.appendLocalChatMessage('owner', 'peer', row('other', 'Other environment'));
      await b.attempts.prepare('owner', 'peer', row('other'), binding(b.backend.getChatDraftProject()));
      for (const [key, raw] of original) assert.equal(b.memory.get(key), raw);
      assert.equal((await fixture(a.memory).threads.fetchLocalChatMessages('owner', 'peer'))[0].text, 'Private text');
    });
  }
  await test('Canonical Supabase origin reopens the same stored data', async () => {
    const a = fixture(); await a.threads.appendLocalChatMessage('owner', 'peer', row());
    const b = fixture(a.memory, 'HTTPS://FIXTURE.INVALID:443/');
    assert.equal((await b.threads.fetchLocalChatMessages('owner', 'peer'))[0].id, 'message');
  });
  await test('Current project still separates accounts and recipients', async () => {
    const f = fixture(); await f.threads.appendLocalChatMessage('owner', 'peer', row());
    await f.attempts.prepare('owner', 'peer', row()); f.seedRequest();
    assert.equal((await f.threads.fetchLocalChatMessages('other', 'peer')).length, 0);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'other')).length, 0);
    assert.equal((await f.requests.fetchLocalMessageRequests('other')).length, 0);
    assert.equal((await f.attempts.loadUnbound('other', 'peer')).length, 0);
    assert.equal((await f.attempts.loadUnbound('owner', 'other')).length, 0);
  });
  for (const draft of [binding(Q), binding('api:' + P), binding(P, { scope: JSON.stringify(['local', 'owner', 'peer', 'plain']) }),
    binding(P, { scope: JSON.stringify(['live', 'owner', 'peer', 'plain', P]) }),
    binding(P, { scope: JSON.stringify(['local', 'other', 'peer', 'plain', P]) }),
    binding(P, { scope: JSON.stringify(['local', 'owner', 'other', 'plain', P]) })]) {
    await test(`Wrong draft authority is refused: ${draft.scope}`, async () => {
      const f = fixture(); await assert.rejects(f.attempts.prepare('owner', 'peer', row(), draft), /Nothing was deleted/);
      assert.equal(f.state.calls.length, 0); assert.equal(f.memory.size, 0);
      const raw = JSON.stringify({ version: 1, owner: 'owner', recipient: 'peer', messages: [row()], receipts: [{ id: 'message', confirmed: true, draft }] });
      f.memory.set(f.key('attempts'), raw); let finalized = 0;
      await assert.rejects(f.attempts.recoverConfirmed('owner', 'peer', async () => { finalized++; }, () => true));
      assert.equal(finalized, 0); assert.equal(f.memory.get(f.key('attempts')), raw);
    });
  }
  for (const [kind, oldKey] of [['threads', 'kurdlove_local_chat_threads'], ['requests', 'kurdlove_local_message_requests'],
    ['attempts', 'kurdlove:local-send-attempts:v1:' + JSON.stringify(['owner', 'peer'])]]) {
    for (const hasCurrent of [false, true]) await test(`Unlinked ${kind}, current=${hasCurrent}: untouched, unopened, not silently replaced`, async () => {
      const f = fixture();
      if (hasCurrent) {
        await f.threads.appendLocalChatMessage('owner', 'peer', row());
        await f.attempts.prepare('owner', 'peer', row()); f.seedRequest();
      }
      f.memory.set(oldKey, 'UNPROVEN PRIVATE CONTENT'); const before = new Map(f.memory); f.state.calls.length = 0;
      if (kind === 'threads') {
        await assert.rejects(f.threads.fetchLocalChatMessages('owner', 'peer'));
        await assert.rejects(f.threads.fetchLocalChatThreads('owner'));
        await assert.rejects(f.threads.appendLocalChatMessage('owner', 'peer', row('new')));
        await assert.rejects(f.threads.markLocalChatMessagesRead('owner', 'peer', ['message'], () => true));
      } else if (kind === 'requests') {
        await assert.rejects(f.requests.fetchLocalMessageRequests('owner'));
        for (const action of ['accept', 'decline']) await assert.rejects(f.requests.resolveLocalMessageRequest('owner', request, action, () => true));
      } else {
        for (const run of [() => f.attempts.loadUnbound('owner', 'peer'), () => f.attempts.prepare('owner', 'peer', row()),
          () => f.attempts.confirm('owner', 'peer', 'message'), () => f.attempts.complete('owner', 'peer', 'message'),
          () => f.attempts.recoverConfirmed('owner', 'peer', () => { throw Error('must not finalize'); }, () => true),
          () => f.attempts.retryUnbound('owner', 'peer', row(), () => { throw Error('must not deliver'); }, () => true)]) await assert.rejects(run());
      }
      assert.deepEqual(f.memory, before);
      assert.ok(!f.state.calls.some(([op, key]) => op === 'read' && key === oldKey));
      assert.ok(!f.state.calls.some(([op]) => ['write', 'remove'].includes(op)));
    });
  }
  await test('Another legacy local conversation is neither opened nor assigned to this conversation', async () => {
    const f = fixture(), oldKey = 'kurdlove:local-send-attempts:v1:' + JSON.stringify(['other', 'peer']);
    f.memory.set(oldKey, 'OTHER PRIVATE CONTENT'); await f.attempts.prepare('owner', 'peer', row());
    assert.equal(f.memory.get(oldKey), 'OTHER PRIVATE CONTENT'); assert.ok(!f.state.calls.some(([op, key]) => op === 'read' && key === oldKey));
  });
  for (const suffix of ['{broken', '[]', '["owner","peer",true]', '["owner",null]']) await test(`Ambiguous legacy journal address blocks replay: ${suffix}`, async () => {
    const f = fixture(), key = 'kurdlove:local-send-attempts:v1:' + suffix;
    f.memory.set(key, 'PRIVATE'); await assert.rejects(f.attempts.prepare('owner', 'peer', row()));
    assert.ok(!f.state.calls.some(([op]) => op === 'read' || op === 'write')); assert.equal(f.memory.get(key), 'PRIVATE');
  });
  for (const url of ['', 'not a URL', 'https://user:password@fixture.invalid', P + '?x=1', P + '/not-origin']) {
    await test(`Invalid build identity never falls back to shared storage: ${url}`, async () => {
      const f = fixture(new Map(), url);
      await assert.rejects(f.threads.fetchLocalChatMessages('owner', 'peer'));
      await assert.rejects(f.requests.fetchLocalMessageRequests('owner'));
      await assert.rejects(f.attempts.prepare('owner', 'peer', row())); assert.equal(f.state.calls.length, 0);
    });
  }
  for (const id of ['', ' ', ' owner', 'owner ', null, 5, 'x'.repeat(257)]) await test(`Invalid journal owner rejected before storage: ${String(id).slice(0, 15)}`, async () => {
    const f = fixture(); await assert.rejects(f.attempts.prepare(id, 'peer', row())); assert.equal(f.state.calls.length, 0);
  });
  for (const kind of ['threads', 'requests', 'attempts']) await test(`Failed storage inventory prevents ${kind} writes and recovers`, async () => {
    const f = fixture(); f.seedRequest(); const before = new Map(f.memory);
    f.state.hook = op => { if (op === 'keys') throw Error('Inventory failed'); };
    const run = () => kind === 'threads' ? f.threads.appendLocalChatMessage('owner', 'peer', row())
      : kind === 'requests' ? f.requests.resolveLocalMessageRequest('owner', request, 'accept', () => true)
      : f.attempts.prepare('owner', 'peer', row());
    await assert.rejects(run); assert.deepEqual(f.memory, before); f.state.hook = null; await run();
  });
  for (const kind of ['threads', 'requests']) await test(`Account changes during final ${kind} address check prevent writes`, async () => {
    const f = fixture(); f.seedRequest(); let current = true, inventories = 0;
    // The request path also reads thread storage before preparing its decision.
    f.state.hook = op => { if (op === 'keys' && ++inventories === (kind === 'threads' ? 2 : 3)) current = false; };
    const before = new Map(f.memory);
    await assert.rejects(kind === 'threads' ? f.threads.appendLocalChatMessage('owner', 'peer', row(), [], () => current)
      : f.requests.resolveLocalMessageRequest('owner', request, 'accept', () => current));
    assert.deepEqual(f.memory, before); assert.ok(!f.state.calls.some(([op]) => op === 'write'));
  });
  await test('Old journal appearing before a new write prevents replacement send preparation', async () => {
    const f = fixture(); let checks = 0; const key = 'kurdlove:local-send-attempts:v1:' + JSON.stringify(['owner', 'peer']);
    f.state.hook = op => { if (op === 'keys' && ++checks === 2) f.memory.set(key, 'OLDER UNKNOWN CONTENT'); };
    await assert.rejects(f.attempts.prepare('owner', 'peer', row())); assert.equal(f.memory.has(f.key('attempts')), false);
    assert.equal(f.memory.get(key), 'OLDER UNKNOWN CONTENT');
  });
  for (const phase of ['read', 'address']) await test(`Story reply departure during queued ${phase} keeps draft and attempt, without appending`, async () => {
    const f = storyReplyFixture(), saved = await f.draft('local');
    const threadKey = 'kurdlove:local-message-threads:v2:' + JSON.stringify([P]);
    if (phase === 'read') f.state.storageHook = (op, key) => { if (op === 'read' && key === threadKey) f.state.current = false; };
    else f.state.storageHook = (op, key) => { if (op === 'ack' && key.startsWith('kurdlove:local-send-attempts:v2:')) f.state.current = false; };
    if (phase === 'read') await assert.rejects(f.send(saved)); else assert.equal(await f.send(saved), null);
    assert.equal(f.memory.has(threadKey), false); assert.equal(saved.model.getSnapshot().text, 'Original');
    const key = 'kurdlove:local-send-attempts:v2:' + JSON.stringify([P, 'owner', 'peer']);
    const journal = JSON.parse(f.memory.get(key)); assert.equal(journal.messages.length, 1); assert.equal(journal.receipts[0].confirmed, undefined);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual local/demo modules with isolated stores; no real account, server or native OS changes.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
