const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture, loadOutbox } = require('./lib/draft-encryption-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/lib/messages/';
const P = 'https://fixture.invalid', Q = 'https://other.invalid';
const ROOT = 'kurdlove:message-outbox:v3:', MARKER = 'kurdlove:message-outbox-deletion:v1:';
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const MAX = 2_500_000;
const key = (project = P, owner = 'owner', peer = 'peer') => ROOT + JSON.stringify([project, owner, peer]);
const marker = (project = P, owner = 'owner') => MARKER + JSON.stringify([project, owner]);
const payload = { recipientId: 'peer', text: 'Private message: \u0626\u06d5\u0645\u06d5 \u067e\u06d5\u06cc\u0627\u0645\u06ce\u06a9\u06d5' };
const scope = (project = P) => JSON.stringify(['live', 'owner', 'peer', 'plain', project]);
const binding = (project = P) => ({ scope: scope(project), generation: crypto.randomUUID() });
const clone = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; }
function fixture(platform = 'ios', memory = new Map(), secrets = new Map()) {
  const state = { hook: async () => {}, calls: [] };
  async function step(phase, name, raw) { state.calls.push([phase, name]); await state.hook(phase, name, raw); }
  const storage = {
    async getItem(name) { await step('read', name); return memory.get(name) ?? null; },
    async getAllKeys() { await step('keys'); return [...memory.keys()]; },
    async setItem(name, raw) { await step('write', name, raw); memory.set(name, raw); await step('written', name, raw); },
    async removeItem(name) { await step('remove', name); memory.delete(name); await step('removed', name); },
  };
  const protection = draftEncryptionFixture(storage, platform, secrets);
  const runtime = (project = P, apiMode = false) => loadOutbox({
    globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } },
    imports: {
      '@/lib/api/client': { getApiBaseUrl: () => project },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !apiMode },
      '@/lib/messages/chatDraftBinding': loadSource(root + 'chatDraftBinding.ts'),
      '@/lib/messages/messageOutboxQueue': loadSource(root + 'messageOutboxQueue.ts'),
      'expo-crypto': { randomUUID: crypto.randomUUID },
      '@react-native-async-storage/async-storage': { default: storage },
    },
  }, protection);
  return { memory, state, storage, protection, secrets, runtime, api: runtime(),
    record: (address = key()) => protection.readRecord(address, MAX),
    restart: () => fixture(platform, memory, secrets),
  };
}
async function seed(f, { apiMode = false, uncertain = false, confirmed = false, stopped = false, text = payload.text } = {}) {
  const project = apiMode ? 'api:' + P : P, address = key(project), draft = binding(project);
  const row = { version: 1, userId: 'owner', recipientId: 'peer', clientMessageId: crypto.randomUUID(),
    payload: { ...payload, text }, createdAt: '2026-10-03T12:00:00.000Z', draft,
    ...(apiMode && !uncertain ? { apiSendVersion: 1 } : {}), ...(confirmed ? { confirmed: true } : {}) };
  row.fingerprint = JSON.stringify([row.payload, draft.scope, draft.generation]);
  const envelope = { version: 3, project, items: [row], ...(stopped ? { stoppedAttemptIds: [row.clientMessageId] } : {}) };
  const raw = JSON.stringify(envelope); f.memory.set(address, raw);
  return { address, raw, row, envelope, api: f.runtime(P, apiMode) };
}
function encrypted(f, address = key()) {
  const raw = f.memory.get(address); assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  assert.ok(!raw.includes(payload.text)); return raw;
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['ios', 'android']) {
    const testOn = (name, run) => test(`${platform}: ${name}`, run);
    for (const apiMode of [false, true]) await testOn(`prepare/restart/confirm/clear retain identity, content and draft binding (API=${apiMode})`, async () => {
      const f = fixture(platform), project = apiMode ? 'api:' + P : P, api = f.runtime(P, apiMode), draft = binding(project);
      const row = await api.preparePendingLiveMessage('owner', payload, draft); encrypted(f, key(project));
      const next = f.restart().runtime(P, apiMode), rows = await next.loadPendingLiveMessages('owner', 'peer');
      assert.deepEqual(clone(rows), [clone(row)]);
      assert.equal((await next.preparePendingLiveMessage('owner', payload, draft)).clientMessageId, row.clientMessageId);
      await next.confirmPendingLiveMessage('owner', 'peer', row.clientMessageId); encrypted(f, key(project));
      assert.equal((await next.loadPendingLiveMessages('owner', 'peer'))[0].confirmed, true);
      await next.clearPendingLiveMessage('owner', 'peer', row.clientMessageId); encrypted(f, key(project));
      assert.deepEqual(clone((await f.record(key(project))).items), []);
      assert.equal((await f.restart().runtime(P, apiMode).loadPendingLiveMessages('owner', 'peer')).length, 0);
      assert.equal(f.secrets.size, 1);
    });
    await testOn('valid legacy queue migrates in place with identical IDs, metadata and plaintext bytes', async () => {
      const f = fixture(platform), saved = await seed(f, { confirmed: true });
      const rows = await f.api.loadPendingLiveMessages('owner', 'peer'); encrypted(f);
      assert.deepEqual(clone(rows), [saved.row]);
      assert.equal(await f.protection.api.readDraftRecord(saved.address, f.memory.get(saved.address), MAX), saved.raw);
      const raw = f.memory.get(saved.address); await f.restart().api.loadPendingLiveMessages('owner', 'peer');
      assert.equal(f.memory.get(saved.address), raw); assert.equal(f.memory.size, 1);
    });
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'encrypt', 'decrypt']) await testOn(`migration interruption at ${phase} preserves original and retry ID`, async () => {
      const f = fixture(platform), saved = await seed(f);
      f.protection.state.hook = async name => { if (name === phase) throw Error('interrupted'); };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer')); assert.equal(f.memory.get(saved.address), saved.raw);
      f.protection.state.hook = async () => {};
      assert.equal((await f.restart().api.loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, saved.row.clientMessageId); encrypted(f);
    });
    await testOn('locked secure storage cannot create a plaintext queue', async () => {
      const f = fixture(platform); f.protection.state.available = false;
      await assert.rejects(f.api.preparePendingLiveMessage('owner', payload)); assert.equal(f.memory.size, 0);
    });
    for (const damage of ['lost', 'malformed', 'replaced']) await testOn(`${damage} key blocks reads/mutations without data loss or key replacement`, async () => {
      const f = fixture(platform), row = await f.api.preparePendingLiveMessage('owner', payload);
      const name = [...f.secrets.keys()][0];
      if (damage === 'lost') f.secrets.clear(); else f.secrets.set(name, damage === 'malformed' ? 'bad' : crypto.randomBytes(32).toString('hex'));
      const before = [...f.memory], secretBefore = [...f.secrets], next = f.restart().api;
      for (const action of [() => next.loadPendingLiveMessages('owner', 'peer'), () => next.preparePendingLiveMessage('owner', payload),
        () => next.confirmPendingLiveMessage('owner', 'peer', row.clientMessageId), () => next.clearPendingLiveMessage('owner', 'peer', row.clientMessageId)]) {
        await assert.rejects(action, /Nothing was deleted/);
      }
      assert.deepEqual([...f.memory], before); assert.deepEqual([...f.secrets], secretBefore);
    });
    for (const damage of ['version', 'format', 'extra', 'tag', 'truncated', 'oversize']) await testOn(`corrupt ${damage} ciphertext cannot be repaired as plaintext or replayed`, async () => {
      const f = fixture(platform); await f.api.preparePendingLiveMessage('owner', payload);
      const data = JSON.parse(encrypted(f));
      if (damage === 'version') data.version = 2;
      if (damage === 'format') data.format = 'unknown';
      if (damage === 'extra') data.text = payload.text;
      if (damage === 'tag') { const bytes = Buffer.from(data.combined, 'base64'); bytes[bytes.length - 1] ^= 1; data.combined = bytes.toString('base64'); }
      const raw = damage === 'truncated' ? encrypted(f).slice(0, -10) : damage === 'oversize' ? 'x'.repeat(MAX * 4 + 513) : JSON.stringify(data);
      f.memory.set(key(), raw); const before = [...f.secrets];
      await assert.rejects(f.restart().api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
      await assert.rejects(f.api.preparePendingLiveMessage('owner', payload), /Nothing was deleted/);
      assert.equal(f.memory.get(key()), raw); assert.deepEqual([...f.secrets], before);
    });
    for (const invalid of ['project', 'owner', 'recipient', 'fingerprint', 'version', 'duplicate']) await testOn(`unproven ${invalid} plaintext is not encrypted or overwritten`, async () => {
      const f = fixture(platform), saved = await seed(f), value = saved.envelope;
      if (invalid === 'project') value.project = Q;
      if (invalid === 'owner') value.items[0].userId = 'other';
      if (invalid === 'recipient') value.items[0].recipientId = 'other';
      if (invalid === 'fingerprint') value.items[0].fingerprint = 'bad';
      if (invalid === 'version') value.version = 4;
      if (invalid === 'duplicate') value.items.push(value.items[0]);
      const raw = JSON.stringify(value); f.memory.set(key(), raw);
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /Nothing was deleted/);
      assert.equal(f.memory.get(key()), raw); assert.equal(f.secrets.size, 0);
    });
    await testOn('unbound v1/v2 queues remain protected even with a scoped queue present', async () => {
      for (const version of [1, 2]) {
        const f = fixture(platform), saved = await seed(f);
        f.memory.set(`kurdlove:message-outbox:v${version}:owner:peer`, JSON.stringify(version === 1 ? saved.row : { version: 2, items: [saved.row] }));
        const before = [...f.memory]; await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /could not be linked/);
        assert.deepEqual([...f.memory], before); assert.equal(f.secrets.size, 0);
      }
    });
    await testOn('account, recipient and project ciphertext transplantation fails even with the copied key', async () => {
      const f = fixture(platform); await f.api.preparePendingLiveMessage('owner', payload);
      const raw = encrypted(f), secret = [...f.secrets.values()][0];
      for (const [project, owner, peer] of [[Q, 'owner', 'peer'], [P, 'other', 'peer'], [P, 'owner', 'other']]) {
        const address = key(project, owner, peer); f.memory.set(address, raw);
        f.secrets.set('kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex'), secret);
        await assert.rejects(f.runtime(project).loadPendingLiveMessages(owner, peer), /Nothing was deleted/); assert.equal(f.memory.get(address), raw);
      }
    });
    await testOn('lost new-append acknowledgement stops send preparation but restart reuses the durable ID', async () => {
      const f = fixture(platform); f.state.hook = async (phase, name) => { if (phase === 'written' && name === key()) throw Error('lost ack'); };
      await assert.rejects(f.api.preparePendingLiveMessage('owner', payload)); const row = (await f.record()).items[0]; encrypted(f);
      f.state.hook = async () => {};
      assert.equal((await f.restart().api.preparePendingLiveMessage('owner', payload)).clientMessageId, row.clientMessageId);
      assert.equal((await f.record()).items.length, 1);
    });
    await testOn('lost confirmation acknowledgement reconciles ciphertext and never needs a second send', async () => {
      const f = fixture(platform), row = await f.api.preparePendingLiveMessage('owner', payload);
      f.state.hook = async (phase, name) => { if (phase === 'written' && name === key()) throw Error('lost ack'); };
      await f.api.confirmPendingLiveMessage('owner', 'peer', row.clientMessageId);
      assert.equal((await f.restart().api.loadPendingLiveMessages('owner', 'peer'))[0].confirmed, true); encrypted(f);
    });
    await testOn('lost removal acknowledgement leaves encrypted empty completion evidence', async () => {
      const f = fixture(platform), row = await f.api.preparePendingLiveMessage('owner', payload);
      f.state.hook = async (phase, name) => { if (phase === 'written' && name === key()) throw Error('lost ack'); };
      await assert.rejects(f.api.clearPendingLiveMessage('owner', 'peer', row.clientMessageId)); encrypted(f);
      assert.equal((await f.restart().api.loadPendingLiveMessages('owner', 'peer')).length, 0);
    });
    await testOn('disk failure preserves plaintext; retry keeps the original key and attempt', async () => {
      const f = fixture(platform), saved = await seed(f);
      f.state.hook = async (phase, name) => { if (phase === 'write' && name === key()) throw Error('quota'); };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer')); assert.equal(f.memory.get(key()), saved.raw);
      const keys = [...f.secrets]; f.state.hook = async () => {};
      assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, saved.row.clientMessageId);
      assert.deepEqual([...f.secrets], keys); encrypted(f);
    });
    await testOn('silent failed ciphertext persistence cannot report success', async () => {
      const f = fixture(platform), saved = await seed(f);
      f.storage.setItem = async () => {};
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer')); assert.equal(f.memory.get(key()), saved.raw);
    });
    await testOn('snapshot changed during encryption is not overwritten', async () => {
      const f = fixture(platform), saved = await seed(f); let replacement;
      f.protection.state.hook = async phase => {
        if (phase === 'encrypt') { const value = clone(saved.envelope); value.items[0].confirmed = true; replacement = JSON.stringify(value); f.memory.set(key(), replacement); }
      };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /changed/); assert.equal(f.memory.get(key()), replacement);
    });
    for (const phase of ['encrypt', 'write', 'written']) await testOn(`deletion in another JS runtime at ${phase} prevents queue resurrection`, async () => {
      const f = fixture(platform); await seed(f); const other = f.restart().api;
      let once = true;
      const remove = async name => { if (name !== phase || !once) return; once = false; await other.captureMessageOutboxDeletion('owner')(); };
      f.protection.state.hook = remove;
      f.state.hook = async (name, address) => { if (address === key()) await remove(name); };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
      assert.equal(f.memory.has(key()), false); assert.equal(f.memory.get(marker()), DELETED);
      await assert.rejects(f.restart().api.preparePendingLiveMessage('owner', payload), /unavailable/);
    });
    await testOn('confirmed account cleanup works with missing encryption key and preserves other owners/projects', async () => {
      const f = fixture(platform); await f.api.preparePendingLiveMessage('owner', payload);
      await f.api.preparePendingLiveMessage('other', payload); await f.runtime(Q).preparePendingLiveMessage('owner', payload);
      const before = new Map(f.memory); f.secrets.clear(); await f.api.captureMessageOutboxDeletion('owner')();
      assert.equal(f.memory.has(key()), false); assert.equal(f.memory.get(key(P, 'other')), before.get(key(P, 'other')));
      assert.equal(f.memory.get(key(Q)), before.get(key(Q))); assert.equal(await f.restart().api.retryMessageOutboxDeletions(), true);
    });
    await testOn('unknown delivery review/export stays read-only; stop preserves original and encrypts decision', async () => {
      const f = fixture(platform), saved = await seed(f, { apiMode: true, uncertain: true }), api = saved.api;
      await assert.rejects(api.loadPendingLiveMessages('owner', 'peer'), /need review/);
      const review = await api.inspectUncertainApiMessages('owner', 'peer', () => true);
      assert.equal(review.items[0].text, payload.text);
      assert.equal(JSON.parse(await api.readUncertainApiMessageExport('owner', 'peer', review, () => true)).originalQueue, saved.raw);
      assert.equal(f.memory.get(saved.address), saved.raw); assert.equal(f.secrets.size, 0);
      await api.stopUncertainApiMessageAttempts('owner', 'peer', review, () => true); encrypted(f, saved.address);
      const kept = await f.record(saved.address); assert.deepEqual(kept.items, saved.envelope.items);
      assert.deepEqual(kept.stoppedAttemptIds, [saved.row.clientMessageId]);
      const next = f.restart().runtime(P, true), reviewed = await next.inspectUncertainApiMessages('owner', 'peer', () => true);
      const before = f.memory.get(saved.address);
      const exported = JSON.parse(await next.readUncertainApiMessageExport('owner', 'peer', reviewed, () => true));
      assert.deepEqual(JSON.parse(exported.originalQueue), kept); assert.equal(exported.deliveryStatus, 'unknown');
      assert.equal(f.memory.get(saved.address), before);
      await assert.rejects(next.preparePendingLiveMessage('owner', payload), /stopped/);
      assert.equal((await next.loadPendingLiveMessages('owner', 'peer')).length, 0);
    });
    for (const action of ['inspect', 'export', 'stop']) await testOn(`departed account during ${action} cryptography cannot receive data or save a decision`, async () => {
      const f = fixture(platform), saved = await seed(f, { apiMode: true, uncertain: true }), api = saved.api;
      const review = await api.inspectUncertainApiMessages('owner', 'peer', () => true);
      if (action !== 'stop') await f.protection.api.writeDraftRecord(saved.address, saved.raw, saved.raw, MAX, () => {});
      const selected = action === 'export' ? await api.inspectUncertainApiMessages('owner', 'peer', () => true) : review;
      const before = f.memory.get(saved.address); let current = true;
      f.protection.state.hook = async phase => { if (phase === 'decrypt' || phase === 'encrypt') current = false; };
      const call = action === 'inspect' ? () => api.inspectUncertainApiMessages('owner', 'peer', () => current)
        : action === 'export' ? () => api.readUncertainApiMessageExport('owner', 'peer', selected, () => current)
          : () => api.stopUncertainApiMessageAttempts('owner', 'peer', review, () => current);
      await assert.rejects(call, /unavailable/); assert.equal(f.memory.get(saved.address), before);
    });
    await testOn('stale uncertain review cannot overwrite a newer encrypted queue', async () => {
      const f = fixture(platform), saved = await seed(f, { apiMode: true, uncertain: true }), api = saved.api;
      const review = await api.inspectUncertainApiMessages('owner', 'peer', () => true);
      await f.protection.api.writeDraftRecord(saved.address, saved.raw, saved.raw, MAX, () => {});
      const before = f.memory.get(saved.address);
      await assert.rejects(api.stopUncertainApiMessageAttempts('owner', 'peer', review, () => true), /changed/);
      await assert.rejects(api.readUncertainApiMessageExport('owner', 'peer', review, () => true), /changed/);
      assert.equal(f.memory.get(saved.address), before);
    });
    await testOn('same-runtime concurrent duplicate prepares persist one attempt', async () => {
      const f = fixture(platform);
      const rows = await Promise.all(Array.from({ length: 12 }, () => f.api.preparePendingLiveMessage('owner', payload)));
      assert.equal(new Set(rows.map(row => row.clientMessageId)).size, 1); assert.equal((await f.record()).items.length, 1); encrypted(f);
    });
    await testOn('large Sorani queue exceeds encrypted plaintext limit safely without truncation', async () => {
      const f = fixture(platform), saved = await seed(f, { text: '\u0626\u06d5'.repeat(250000) });
      assert.ok(saved.raw.length < MAX); await f.api.loadPendingLiveMessages('owner', 'peer');
      assert.ok(encrypted(f).length > MAX); assert.deepEqual(await f.record(), saved.envelope);
      assert.equal((await f.restart().api.loadPendingLiveMessages('owner', 'peer'))[0].payload.text, saved.row.payload.text);
    });
    await testOn('actual retry callback does not send after key loss', async () => {
      const f = fixture(platform); await f.api.preparePendingLiveMessage('owner', payload); const before = encrypted(f); f.secrets.clear();
      const chat = screen(); Object.assign(chat.globals, f.restart().api); await callback('retryPendingLiveMessage', chat.globals)();
      assert.ok(!chat.state.calls.includes('send')); assert.equal(f.memory.get(key()), before);
      assert.deepEqual(chat.state.notices, ['Saved messages could not be read. Nothing was deleted.']);
    });
    await testOn('post-commit key read failure leaves recoverable ciphertext, never plaintext fallback', async () => {
      const f = fixture(platform), saved = await seed(f);
      f.state.hook = async (phase, address) => { if (phase === 'written' && address === key())
        f.protection.state.hook = async name => { if (name === 'key-read') throw Error('locked'); }; };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer')); const before = encrypted(f);
      assert.equal((await f.restart().api.loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, saved.row.clientMessageId);
      assert.equal(f.memory.get(key()), before);
    });
    await testOn('post-commit crypto failure cannot bypass a concurrent account deletion', async () => {
      const f = fixture(platform); await seed(f); const other = f.restart();
      f.state.hook = async (phase, address) => { if (phase === 'written' && address === key()) {
        await other.api.captureMessageOutboxDeletion('owner')();
        f.protection.state.hook = async name => { if (name === 'key-read') throw Error('locked'); };
      } };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/);
      assert.equal(f.memory.has(key()), false); assert.equal(f.memory.get(marker()), DELETED);
    });
    await testOn('lost secure-key acknowledgement is verified before migration', async () => {
      const f = fixture(platform), saved = await seed(f);
      f.protection.state.hook = async name => { if (name === 'key-written') throw Error('ack lost'); };
      assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer'))[0].clientMessageId, saved.row.clientMessageId); encrypted(f);
      assert.equal(f.secrets.size, 1);
    });
    await testOn('silently lost key persistence preserves original queue', async () => {
      const f = fixture(platform), saved = await seed(f);
      f.protection.state.hook = async (name, address) => { if (name === 'key-written') f.secrets.delete(address); };
      await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer')); assert.equal(f.memory.get(key()), saved.raw);
    });
    await testOn('encrypted unknown-delivery review cannot export or stop after key loss', async () => {
      const f = fixture(platform), saved = await seed(f, { apiMode: true, uncertain: true });
      await f.protection.api.writeDraftRecord(saved.address, saved.raw, saved.raw, MAX, () => {});
      const review = await saved.api.inspectUncertainApiMessages('owner', 'peer', () => true), before = encrypted(f, saved.address);
      f.secrets.clear();
      for (const action of [() => saved.api.inspectUncertainApiMessages('owner', 'peer', () => true),
        () => saved.api.readUncertainApiMessageExport('owner', 'peer', review, () => true),
        () => saved.api.stopUncertainApiMessageAttempts('owner', 'peer', review, () => true)]) await assert.rejects(action, /Nothing was deleted/);
      assert.equal(f.memory.get(saved.address), before); assert.equal(f.secrets.size, 0);
    });
    await testOn('encrypted confirmed receipt reaches actual retry cleanup without resending', async () => {
      const f = fixture(platform), row = await f.api.preparePendingLiveMessage('owner', payload);
      await f.api.confirmPendingLiveMessage('owner', 'peer', row.clientMessageId);
      const chat = screen(); Object.assign(chat.globals, f.restart().api); await callback('retryPendingLiveMessage', chat.globals)();
      assert.ok(!chat.state.calls.includes('send')); assert.equal((await f.record()).items.length, 0); encrypted(f);
    });
    await testOn('interleaved account deletion releases a pending crypto operation without deadlock', async () => {
      const f = fixture(platform); await seed(f); const entered = deferred(), release = deferred();
      f.protection.state.hook = async phase => { if (phase === 'encrypt') { entered.resolve(); await release.promise; } };
      const pending = assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /unavailable/); await entered.promise;
      const removal = f.api.captureMessageOutboxDeletion('owner')(); release.resolve(); await pending; await removal;
      assert.equal(f.memory.has(key()), false); assert.equal(f.memory.get(marker()), DELETED);
    });
  }
  await test('web never accesses native keys and retains the existing JSON contract', async () => {
    const f = fixture('web'); f.protection.state.hook = async () => { throw Error('Native API used on web'); };
    const row = await f.api.preparePendingLiveMessage('owner', payload);
    assert.equal(JSON.parse(f.memory.get(key())).version, 3);
    assert.equal(JSON.parse(f.memory.get(key())).items[0].clientMessageId, row.clientMessageId);
    await f.api.confirmPendingLiveMessage('owner', 'peer', row.clientMessageId);
    await f.api.clearPendingLiveMessage('owner', 'peer', row.clientMessageId);
    assert.equal(f.protection.state.calls.length, 0);
  });
  const output = { date: new Date().toISOString(), scope: 'B05 outbox source with actual Node AES-GCM and simulated OS stores; no native or server acceptance',
    total: results.length, passed: results.filter(result => result.status === 'PASS').length, results };
  if (process.argv.includes('--save-evidence')) {
    const folder = path.resolve('docs/verification/b05-outbox-2026-10-03'); fs.mkdirSync(folder, { recursive: true });
    output.sources = [root + 'messageOutbox.ts', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
      'scripts/message-outbox-encryption-check.cjs', 'scripts/lib/draft-encryption-fixture.cjs'].map(file =>
      ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(path.join(folder, 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify(output, null, 2)); if (output.total !== output.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
