const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fixture: filesFixture } = require('./native-event-cover-check.cjs');
const { fixture: recoveryFixture, event } = require('./local-event-recovery-check.cjs');
const { sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const results = [], root = 'rork-2026-main/expo/';
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Unsettled operation')), 5000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
async function fixture(options = {}) {
  const metadata = new Map(), f = filesFixture({ metadata, ...options }); let lease;
  const uri = await f.prepareLocalEventCover('file:///cache/original.jpg', { ...f.scope, onPrepared: value => { lease = value; } });
  metadata.set(uri, { created: Date.now() - 14 * 86400000, modified: Date.now() - 14 * 86400000 });
  const disk = new Map(), state = {}, calls = [];
  const raw = {
    getAllKeys: async () => [...disk.keys()],
    getItem: async key => { if (state.readError) throw Error('read failed'); return disk.get(key) ?? null; },
    setItem: async (key, value) => {
      calls.push(['write', key]); await state.beforeWrite?.(); if (state.fail === 'before') throw Error('write failed');
      disk.set(key, value); if (state.fail === 'after') throw Error('lost write acknowledgement');
    },
    removeItem: async key => { calls.push(['remove', key]); if (state.fail === 'before') throw Error('remove failed'); disk.delete(key); if (state.fail === 'after') throw Error('lost remove acknowledgement'); },
  };
  const storage = f.storage.createLocalEventCoverStorage(raw);
  const cleaner = filesFixture({ files: f.files, locks: f.locks, metadata });
  const collect = () => cleaner.cleanupLocalEventCovers(cleaner.scope);
  const imports = {
    '@/lib/onboarding/draftEncryption': draftEncryptionFixture(raw, 'web', new Map(), { coverStorage: f.storage }).api,
    '@react-native-async-storage/async-storage': { default: raw },
    '@/lib/events/localEventCoverStorage': f.storage,
    '@/lib/messages/chatDraftProject': projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource(root + 'lib/messages/chatDraftBinding.ts'),
    '@/lib/messages/messageOutboxQueue': loadSource(root + 'lib/messages/messageOutboxQueue.ts'),
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/api/client': { getApiBaseUrl: () => 'https://fixture.invalid' },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
    'expo-crypto': { randomUUID: crypto.randomUUID }, 'react-native': { Platform: { OS: 'ios' } },
  };
  imports['@/lib/messages/localMessageStorage'] = loadSource(root + 'lib/messages/localMessageStorage.ts', { imports });
  const module = name => loadSource(root + 'lib/messages/' + name + '.ts', { imports, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid' } } } });
  return { ...f, uri, lease, raw, disk, state, calls, storage, adapter: f.storage, collect, module, metadata };
}
async function main() {
  await test('Two events sharing one cover keep it until the last stored event is removed', async () => {
    const f = await fixture(), s = recoveryFixture('ios', { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: f.adapter });
    const a = { ...event(), cover: f.uri, organizerId: f.scope.ownerId }, b = { ...a, id: 'local-event-other' };
    await s.events.prependLocalEvent(a); await s.events.prependLocalEvent(b); await f.lease.release();
    await s.events.removeLocalEvent(a.id, f.scope.ownerId); assert.equal((await f.collect()).removed, 0);
    await s.events.removeLocalEvent(b.id, f.scope.ownerId); assert.equal((await f.collect()).removed, 1);
  });
  for (const platform of ['ios', 'android']) await test(`${platform}: encrypted recovery remains an independent reference until exact discard`, async () => {
    const f = await fixture(), disk = new Map();
    const s = recoveryFixture(platform, { disk, secrets: new Map(), locks: sharedLocks(), coverStorage: f.adapter });
    const row = { ...event(), cover: f.uri, organizerId: f.scope.ownerId };
    await s.api.retainLocalEventRecovery(f.scope.ownerId, row, '2099-12-12', '12:30'); await f.lease.release();
    assert.ok([...disk.values()].every(value => !value.includes(f.uri))); assert.equal((await f.collect()).removed, 0);
    await s.api.clearLocalEventRecovery(f.scope.ownerId, row); assert.equal((await f.collect()).removed, 1);
  });
  await test('Actual event to outbox to local thread handoff survives removal of the source event', async () => {
    const f = await fixture(), outbox = f.module('messageOutbox'), threads = f.module('localThreads');
    const s = recoveryFixture('ios', { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: f.adapter });
    const row = { ...event(), cover: f.uri, organizerId: f.scope.ownerId }; await s.events.prependLocalEvent(row);
    const pending = await outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Shared event', sharedEventId: row.id, sharedEventImage: f.uri });
    await f.lease.release(); await s.events.removeLocalEvent(row.id, f.scope.ownerId); assert.equal((await f.collect()).removed, 0);
    await threads.appendLocalChatMessage('owner', 'peer', { id: 'message-1', senderId: 'owner', text: 'Shared event', timestamp: '2026-09-28T12:00:00Z', read: false, type: 'text', sharedEventId: row.id, sharedEventImage: f.uri });
    await outbox.confirmPendingLiveMessage('owner', 'peer', pending.clientMessageId);
    await outbox.clearPendingLiveMessage('owner', 'peer', pending.clientMessageId); assert.equal((await f.collect()).removed, 0);
    assert.equal((await threads.fetchLocalChatMessages('owner', 'peer'))[0].sharedEventImage, f.uri);
    const key = [...f.disk.keys()].find(key => key.startsWith('kurdlove:local-message-threads:'));
    await f.storage.removeItem(key); assert.equal((await f.collect()).removed, 1);
  });
  await test('Actual chat draft and nested serialized scope hold the cover until account cleanup', async () => {
    const f = await fixture(), draft = f.module('chatDraft');
    const scope = projectFixture().chatDraftScope('live', 'owner', 'peer', JSON.stringify(['', 'local-event-fixture-1', f.uri]));
    const controller = draft.createChatDraft(scope, ''); await controller.start(); controller.setText('Meet here'); await controller.flush();
    await f.lease.release(); assert.equal((await f.collect()).removed, 0);
    assert.ok([...f.disk.keys()].some(key => key.includes('chat-draft')));
    await draft.captureChatDraftDeletion('owner')();
    assert.equal((await f.collect()).removed, 1);
  });
  await test('Open native reader outlives removal of every stored reference', async () => {
    const f = await fixture(); await f.storage.setItem('events', JSON.stringify({ cover: f.uri })); await f.lease.release();
    const reader = await f.ownership.acquireLocalEventCover(f.uri);
    await f.storage.removeItem('events'); assert.equal((await f.collect()).removed, 0);
    await reader.release(); assert.equal((await f.collect()).removed, 1);
  });
  for (const kind of ['plain', 'nested', 'key-only', 'backup']) await test(`Structured references: ${kind}`, async () => {
    const f = await fixture(); const scope = JSON.stringify(['mock', 'owner', 'peer', JSON.stringify([f.uri]), 'project']);
    const key = kind === 'key-only' ? 'kurdlove:chat-draft:v1:' + scope : 'record';
    const value = kind === 'plain' ? { cover: f.uri } : kind === 'nested' ? { scope } : kind === 'backup' ? { raw: JSON.stringify({ cover: f.uri }) } : { text: 'draft' };
    await f.storage.setItem(key, JSON.stringify(value)); await f.lease.release(); assert.equal((await f.collect()).removed, 0);
    await f.storage.removeItem(key); assert.equal((await f.collect()).removed, 1);
  });
  for (const phase of ['before', 'after']) for (const operation of ['set', 'remove']) await test(`${operation}: ${phase}-write failure never releases unconfirmed references`, async () => {
    const f = await fixture(); await f.storage.setItem('a', JSON.stringify([f.uri])); await f.lease.release(); f.state.fail = phase;
    await assert.rejects(() => operation === 'set' ? f.storage.setItem('a', '[]') : f.storage.removeItem('a'));
    assert.equal((await f.collect()).removed, phase === 'before' ? 0 : 1);
    f.state.fail = null; if (phase === 'before') { await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1); }
  });
  await test('Readback failure retains claims after a successful write; later confirmed mutation repairs them', async () => {
    const f = await fixture(); await f.storage.setItem('a', JSON.stringify([f.uri])); await f.lease.release();
    f.state.readError = true; await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 0);
    f.state.readError = false; await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1);
  });
  await test('Failed new write keeps its new cover until the same store is reconciled', async () => {
    const f = await fixture(); f.state.fail = 'before'; await assert.rejects(() => f.storage.setItem('a', JSON.stringify([f.uri])));
    await f.lease.release(); assert.equal((await f.collect()).removed, 0);
    f.state.fail = null; await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1);
  });
  await test('Replacing content releases only the exact store, not a second store using the same file', async () => {
    const f = await fixture(); await f.storage.setItem('a', JSON.stringify([f.uri])); await f.storage.setItem('b', JSON.stringify([f.uri])); await f.lease.release();
    await f.storage.setItem('a', '[]'); assert.equal((await f.collect()).removed, 0);
    await f.storage.setItem('b', '[]'); assert.equal((await f.collect()).removed, 1);
  });
  for (const malformed of ['{invalid', 'broken copy', '']) await test(`Malformed recovery copy keeps existing claims until explicit confirmed removal: ${JSON.stringify(malformed)}`, async () => {
    const f = await fixture(); await f.storage.setItem('a', JSON.stringify([f.uri])); await f.lease.release();
    await f.storage.setItem('a', malformed); assert.equal((await f.collect()).removed, 0);
    await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1);
  });
  await test('Unknown/nonempty store marker is not automatically removed', async () => {
    const f = await fixture(); await f.storage.setItem('a', JSON.stringify([f.uri])); await f.lease.release();
    const marker = [...f.files.keys()].find(key => key.includes('.store-')); f.files.set(marker, new Uint8Array([1]));
    await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 0); assert.ok(f.files.has(marker));
  });
  await test('Legacy durable marker stays protected after all new known stores release', async () => {
    const f = await fixture(); await f.ownership.preserveLocalEventCovers([f.uri]); await f.storage.setItem('a', JSON.stringify([f.uri]));
    await f.lease.release(); await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 0);
  });
  await test('Collected files cannot be reintroduced as broken new persisted references', async () => {
    const f = await fixture(); await f.lease.release(); assert.equal((await f.collect()).removed, 1);
    await assert.rejects(() => f.storage.setItem('a', JSON.stringify([f.uri]))); assert.equal(f.disk.size, 0);
  });
  await test('Paused storage write blocks another runtime cleanup until it actually settles', async () => {
    const f = await fixture(); let resume; f.state.beforeWrite = () => new Promise(resolve => { resume = resolve; });
    const pending = f.storage.setItem('a', JSON.stringify([f.uri])); await tick();
    assert.ok(resume); assert.equal((await f.collect()).status, 'skipped'); resume(); await pending;
    await f.lease.release(); assert.equal((await f.collect()).removed, 0);
    f.state.beforeWrite = null; await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1);
  });
  await test('Store cleanup failure cannot turn a confirmed write into a failure', async () => {
    let denied = true; const f = await fixture({ failDelete: uri => denied && uri.includes('.store-') });
    await f.storage.setItem('a', JSON.stringify([f.uri])); await f.lease.release(); await f.storage.removeItem('a');
    assert.equal((await f.collect()).removed, 0); denied = false; await f.storage.removeItem('a'); assert.equal((await f.collect()).removed, 1);
  });
  await test('Concurrent same-store save and remove preserve invocation order', async () => {
    const f = await fixture(); await Promise.all([f.storage.setItem('a', JSON.stringify([f.uri])), f.storage.removeItem('a')]);
    assert.equal(f.disk.has('a'), false); await f.lease.release(); assert.equal((await f.collect()).removed, 1);
  });
  console.log(JSON.stringify({ check: 'event-durable-cover-ownership', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
