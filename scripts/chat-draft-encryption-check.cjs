const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture, loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const SOURCE = 'rork-2026-main/expo/lib/messages/chatDraft.ts';
const P = 'https://fixture.invalid', Q = 'https://other.invalid';
const ROOT = 'kurdlove:chat-draft:v1:', BACKUP = 'kurdlove:chat-draft-backup:v1:';
const scope = (owner = 'owner', peer = 'peer', project = P, mode = 'live', context = 'plain') => JSON.stringify([mode, owner, peer, context, project]);
const S = scope(), K = ROOT + S;
const backupKey = (id, s = S) => BACKUP + JSON.stringify([s, id]);
const marker = 'kurdlove:chat-draft-deletion:v1:' + JSON.stringify(['live', 'owner', P]);
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const privateText = 'Private draft \u0626\u06d5\u0645\u06d5 \u067e\u06d5\u06cc\u0627\u0645\u06ce\u06a9\u06d5';
const current = () => true;
const clone = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; }
function fixture(platform = 'ios', memory = new Map(), secrets = new Map()) {
  const state = { hook: async () => {}, calls: [] };
  async function step(phase, name, value) { state.calls.push([phase, name]); await state.hook(phase, name, value); }
  const storage = {
    async getItem(name) { await step('read', name); return memory.get(name) ?? null; },
    async getAllKeys() { await step('keys'); return [...memory.keys()]; },
    async setItem(name, value) { await step('write', name, value); memory.set(name, value); await step('written', name, value); },
    async removeItem(name) { await step('remove', name); memory.delete(name); await step('removed', name); },
  };
  const protection = draftEncryptionFixture(storage, platform, secrets);
  const runtime = (project = P) => loadChatDraft({ imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { randomUUID: crypto.randomUUID },
    '@/lib/messages/chatDraftProject': projectFixture(project),
    '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
  } }, protection);
  return { memory, secrets, state, storage, protection, runtime, api: runtime(),
    record: (key = K) => protection.readRecord(key, 1_000_000),
    restart: () => fixture(platform, memory, secrets),
  };
}
function seed(f, extra = {}, s = S) {
  const value = { version: 1, scope: s, text: privateText, generation: crypto.randomUUID(), ...extra };
  const raw = JSON.stringify(value); f.memory.set(ROOT + s, raw); return { value, raw };
}
function encrypted(f, key = K) {
  const raw = f.memory.get(key); assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  assert.ok(!raw.includes(privateText)); return raw;
}
async function opened(f, s = S) { const draft = f.api.createChatDraft(s); await draft.start(); return draft; }
async function saved(f, text = privateText) {
  const draft = await opened(f); draft.setText(text); await draft.beforeLeave(); return draft;
}
async function conflict(f) {
  const draft = await saved(f), original = encrypted(f);
  const other = await opened(f.restart()); other.setText('Other window'); await other.beforeLeave();
  const changed = encrypted(f); draft.setText('Keep my newer typing'); await draft.flush();
  assert.match(draft.getSnapshot().error, /another chat/);
  const preview = await draft.inspectRepair(current);
  return { draft, original, changed, preview, key: backupKey(preview.id) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    await check('active draft migrates exact bytes, restarts and saves without replacing generation on read', async () => {
      const f = fixture(platform), old = seed(f, { contextConsumed: true });
      const draft = await opened(f); assert.equal(draft.getSnapshot().text, privateText); encrypted(f);
      assert.equal(await f.protection.api.readDraftRecord(K, f.memory.get(K), 1_000_000), old.raw);
      const raw = f.memory.get(K), next = await opened(f.restart()); assert.equal(f.memory.get(K), raw);
      assert.equal(next.getSnapshot().contextConsumed, true); assert.equal((await f.record()).generation, old.value.generation);
      next.setText('Changed'); await next.beforeLeave(); encrypted(f); assert.equal((await f.record()).text, 'Changed');
    });
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'encrypt', 'decrypt']) await check(`failed migration at ${phase} preserves original bytes and retries`, async () => {
      const f = fixture(platform), old = seed(f); f.protection.state.hook = async name => { if (name === phase) throw Error('interrupted'); };
      const draft = await opened(f); assert.match(draft.getSnapshot().error, /could not be read/); assert.equal(f.memory.get(K), old.raw);
      f.protection.state.hook = async () => {}; await draft.retry(); assert.equal(draft.getSnapshot().error, null); encrypted(f);
      assert.equal((await f.record()).generation, old.value.generation);
    });
    await check('locked key store does not fall back to plaintext for new typing', async () => {
      const f = fixture(platform); f.protection.state.available = false;
      const draft = await opened(f); draft.setText(privateText); await draft.flush();
      assert.ok(draft.getSnapshot().error); assert.equal(draft.getSnapshot().text, privateText); assert.equal(f.memory.has(K), false);
    });
    for (const damage of ['missing-key', 'wrong-key', 'bad-key', 'ciphertext', 'truncated']) await check(`${damage} cannot authorize silent repair or replacement`, async () => {
      const f = fixture(platform); await saved(f); const secret = [...f.secrets.keys()][0];
      if (damage === 'missing-key') f.secrets.clear();
      if (damage === 'wrong-key') f.secrets.set(secret, 'ab'.repeat(32));
      if (damage === 'bad-key') f.secrets.set(secret, 'invalid');
      if (damage === 'ciphertext') { const env = JSON.parse(f.memory.get(K)); env.combined = 'A'.repeat(env.combined.length); f.memory.set(K, JSON.stringify(env)); }
      if (damage === 'truncated') f.memory.set(K, f.memory.get(K).slice(0, 80));
      const raw = f.memory.get(K), next = await opened(f.restart()); next.setText('Do not overwrite'); await next.flush();
      assert.ok(next.getSnapshot().error); await assert.rejects(next.inspectRepair(current)); assert.equal(f.memory.get(K), raw);
      assert.equal([...f.memory.keys()].some(key => key.startsWith(BACKUP)), false);
    });
    await check('address binding rejects copied ciphertext even with the same encryption key', async () => {
      const f = fixture(platform); await saved(f); const raw = encrypted(f), secret = [...f.secrets.values()][0];
      for (const target of [scope('another'), scope('owner', 'other'), scope('owner', 'peer', Q), scope('owner', 'peer', P, 'local'), scope('owner', 'peer', P, 'live', 'story:1')]) {
        const address = ROOT + target; f.memory.set(address, raw);
        f.secrets.set('kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex'), secret);
        const draft = f.runtime(JSON.parse(target)[4]).createChatDraft(target); await draft.start();
        assert.ok(draft.getSnapshot().error); assert.equal(f.memory.get(address), raw);
      }
    });
    for (const raw of ['{broken', JSON.stringify({ version: 2, scope: S, text: privateText }), JSON.stringify({ version: 1, scope: scope('other'), text: privateText })]) await check(`unknown legacy data stays unchanged on ordinary load (${raw.slice(0, 22)})`, async () => {
      const f = fixture(platform); f.memory.set(K, raw); const draft = await opened(f);
      assert.ok(draft.getSnapshot().error); assert.equal(f.memory.get(K), raw); assert.equal(f.secrets.size, 0);
    });
    await check('migration keeps typing that arrives during encryption', async () => {
      const f = fixture(platform); seed(f); const entered = deferred(), release = deferred(); let once = true;
      f.protection.state.hook = async phase => { if (phase === 'encrypt' && once) { once = false; entered.resolve(); await release.promise; } };
      const draft = f.api.createChatDraft(S), pending = draft.start(); await entered.promise;
      draft.setText('Typed during migration'); release.resolve(); await pending; await draft.beforeLeave();
      assert.equal((await f.record()).text, 'Typed during migration'); assert.equal(draft.getSnapshot().text, 'Typed during migration');
    });
    await check('lost save acknowledgement retries the same generation without losing typing', async () => {
      const f = fixture(platform), draft = await opened(f); let once = true;
      f.state.hook = async (phase, key) => { if (phase === 'written' && key === K && once) { once = false; throw Error('lost acknowledgement'); } };
      draft.setText(privateText); await draft.flush(); assert.ok(draft.getSnapshot().error);
      const written = await f.record(); await draft.retry(); await draft.beforeLeave();
      assert.equal((await f.record()).generation, written.generation); assert.equal((await f.record()).text, privateText); encrypted(f);
    });
    await check('receipt clears only its matching generation and protects subsequent typing', async () => {
      const f = fixture(platform), draft = await saved(f); draft.subscribe(() => {});
      const first = await draft.captureSend(privateText).persist(); draft.setText('Newer text'); await draft.beforeLeave();
      assert.equal(await f.api.finalizeChatDraft(first), false); assert.equal(draft.getSnapshot().text, 'Newer text');
      assert.equal(draft.getSnapshot().contextConsumed, true); assert.equal((await f.record()).text, 'Newer text');
      const second = await draft.captureSend('Newer text').persist(); assert.equal(await f.api.finalizeChatDraft(second), true);
      assert.equal(draft.getSnapshot().text, ''); assert.equal((await f.record()).retiredGeneration, second.generation); encrypted(f);
      await f.restart().api.finalizeChatDraft(second); assert.equal((await f.record()).text, '');
    });
    await check('image receipt preserves active text through restart', async () => {
      const f = fixture(platform), draft = await saved(f), binding = await draft.captureSend('', true).persist();
      assert.equal(await f.api.finalizeChatDraft(binding), false); const next = await opened(f.restart());
      assert.equal(next.getSnapshot().text, privateText); assert.equal(next.getSnapshot().contextConsumed, true); encrypted(f);
    });
    await check('captureSend finalization waits for newer typing to become durable', async () => {
      const f = fixture(platform), draft = await saved(f), finish = draft.captureSend(privateText); await finish.persist(); let once = true;
      f.state.hook = async (phase, key) => { if (phase === 'written' && key === K && once) { once = false; draft.setText('After receipt'); } };
      assert.equal(await finish(), false); assert.equal((await f.record()).text, 'After receipt'); encrypted(f);
    });
    await check('repair encrypts backup before replacement, retains exact encrypted original and exports selected text', async () => {
      const f = fixture(platform), c = await conflict(f), before = [...f.memory];
      const review = await f.api.inspectChatDraftData('live', 'owner', S, current); assert.deepEqual([...f.memory], before);
      const start = f.state.calls.length; await c.draft.applyRepair(c.preview.id, 'current', current);
      const writes = f.state.calls.slice(start).filter(([phase]) => phase === 'write').map(([, key]) => key);
      assert.deepEqual(writes, [c.key, K]); encrypted(f, c.key); encrypted(f);
      assert.equal((await f.record(c.key)).original, c.changed); assert.equal((await f.record(c.key)).currentText, 'Keep my newer typing');
      const copies = await f.restart().api.listChatDraftRecoveryCopies(S); assert.equal(copies.copies.length, 2);
      const original = copies.copies.find(row => row.kind === 'saved'); assert.equal(original.text, 'Other window');
      assert.equal(await f.api.readChatDraftRecoveryText(S, original, current), 'Other window');
      assert.deepEqual(clone(f.api.unreadableChatDraftCopies(await f.api.inspectChatDraftData('live', 'owner', S, current))), []);
      await assert.rejects(f.api.readChatDraftDataExport('live', 'owner', review, current));
      const preview = await c.draft.inspectRecoveryCopy(original, current); await c.draft.applyRepair(preview.id, 'saved', current);
      assert.equal((await f.record()).text, 'Other window'); assert.equal(f.memory.has(c.key), true);
    });
    for (const phase of ['backup', 'active']) await check(`interrupted ${phase} repair preserves a durable original and stable retry generation`, async () => {
      const f = fixture(platform), c = await conflict(f); let failReads = false;
      const target = phase === 'backup' ? c.key : K;
      f.state.hook = async (event, key) => { if (key !== target) return; if (event === 'written') { failReads = true; throw Error('lost ack'); } if (event === 'read' && failReads) throw Error('read unavailable'); };
      await assert.rejects(c.draft.applyRepair(c.preview.id, 'current', current)); f.state.hook = async () => {};
      encrypted(f, c.key); assert.equal((await f.record(c.key)).original, c.changed);
      const intermediate = await f.record(); if (phase === 'backup') assert.equal(f.memory.get(K), c.changed);
      await c.draft.applyRepair(c.preview.id, 'current', current); assert.equal((await f.record()).text, 'Keep my newer typing');
      if (phase === 'active') assert.equal((await f.record()).generation, intermediate.generation);
      assert.equal([...f.memory.keys()].filter(key => key.startsWith(BACKUP)).length, 1);
    });
    await check('legacy broken active bytes are preserved inside encrypted repair copy', async () => {
      const f = fixture(platform), raw = '{broken private record'; f.memory.set(K, raw); const draft = await opened(f);
      draft.setText(privateText); await draft.flush(); const review = await draft.inspectRepair(current);
      await draft.applyRepair(review.id, 'current', current); assert.equal((await f.record(backupKey(review.id))).original, raw);
      encrypted(f, backupKey(review.id)); encrypted(f); assert.equal((await f.record()).text, privateText);
    });
    await check('backup listing migrates only valid legacy copies and keeps malformed copies unchanged', async () => {
      const f = fixture(platform), old = seed(f), key = backupKey('legacy'), raw = JSON.stringify({ version: 1, scope: S, id: 'legacy', currentText: 'Current', original: old.raw });
      f.memory.set(key, raw); f.memory.set(backupKey('bad'), '{broken');
      const list = await f.api.listChatDraftRecoveryCopies(S); assert.equal(list.copies.length, 2); assert.equal(list.unreadable, true);
      encrypted(f, key); assert.equal(await f.protection.api.readDraftRecord(key, f.memory.get(key), 1_000_000), raw);
      assert.equal(f.memory.get(backupKey('bad')), '{broken'); assert.equal(f.memory.get(K), old.raw);
    });
    await check('missing active key preserves nested original, still recovers copy text and prohibits disposal', async () => {
      const f = fixture(platform), c = await conflict(f); await c.draft.applyRepair(c.preview.id, 'current', current);
      const activeSecret = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(K).digest('hex'); f.secrets.delete(activeSecret);
      const raw = f.memory.get(c.key), list = await f.api.listChatDraftRecoveryCopies(S);
      assert.equal(list.unreadable, true); assert.equal(list.copies.length, 1);
      assert.equal(await f.api.readChatDraftRecoveryText(S, list.copies[0], current), 'Keep my newer typing');
      await assert.rejects(f.api.deleteChatDraftRecoveryCopy(S, list.copies[0], current));
      const review = await f.api.inspectChatDraftData('live', 'owner', S, current); assert.equal(f.api.unreadableChatDraftCopies(review).length, 0);
      await assert.rejects(f.api.deleteUnreadableChatDraftCopy('live', 'owner', { scope: S, key: c.key, raw }, current));
      assert.equal(f.memory.get(c.key), raw);
    });
    await check('raw recovery archive is read-only ciphertext; key loss does not grant unreadable disposal', async () => {
      const f = fixture(platform), c = await conflict(f); await c.draft.applyRepair(c.preview.id, 'current', current); f.secrets.clear();
      const before = [...f.memory], review = await f.api.inspectChatDraftData('live', 'owner', S, current);
      const exported = JSON.parse(await f.api.readChatDraftDataExport('live', 'owner', review, current));
      assert.deepEqual(exported.records, clone(review.records)); assert.deepEqual([...f.memory], before);
      assert.equal(f.api.unreadableChatDraftCopies(review).length, 0);
      await assert.rejects(f.api.deleteUnreadableChatDraftCopy('live', 'owner', { scope: S, key: c.key, raw: f.memory.get(c.key) }, current));
    });
    await check('encrypted empty recovery copies can be explicitly reviewed and removed', async () => {
      const f = fixture(platform), key = backupKey('empty');
      f.memory.set(key, JSON.stringify({ version: 1, scope: S, id: 'empty', currentText: '', original: null }));
      await f.api.listChatDraftRecoveryCopies(S); encrypted(f, key);
      const review = await f.api.inspectChatDraftData('live', 'owner', S, current), candidates = f.api.unreadableChatDraftCopies(review);
      assert.equal(candidates.length, 1); await f.api.deleteUnreadableChatDraftCopy('live', 'owner', candidates[0], current); assert.equal(f.memory.has(key), false);
    });
    await check('readable copy deletion rejects stale bytes and stale account context', async () => {
      const f = fixture(platform), c = await conflict(f); await c.draft.applyRepair(c.preview.id, 'current', current);
      const row = (await f.api.listChatDraftRecoveryCopies(S)).copies[0], raw = row.raw;
      await assert.rejects(f.api.deleteChatDraftRecoveryCopy(S, row, () => false)); assert.equal(f.memory.get(c.key), raw);
      f.memory.set(c.key, raw + ' '); await assert.rejects(f.api.deleteChatDraftRecoveryCopy(S, row, current));
      f.memory.set(c.key, raw); await f.api.deleteChatDraftRecoveryCopy(S, row, current); await f.api.deleteChatDraftRecoveryCopy(S, row, current);
      assert.equal(f.memory.has(c.key), false); encrypted(f);
    });
    await check('inventory decrypts without mutating storage and validates ownership before resume', async () => {
      const f = fixture(platform); await saved(f); const before = [...f.memory];
      const list = await f.api.listAccountChatDrafts('live', 'owner'); assert.equal(list.drafts[0].text, privateText); assert.deepEqual([...f.memory], before);
      await f.api.validateAccountChatDraft('live', 'owner', list.drafts[0]);
      await assert.rejects(f.api.validateAccountChatDraft('live', 'another', list.drafts[0]));
      assert.equal((await f.api.listAccountChatDrafts('live', 'another')).drafts.length, 0);
    });
    for (const phase of ['encrypt', 'written', 'readback-failure']) await check(`deletion from another runtime during ${phase} removes late migration bytes`, async () => {
      const f = fixture(platform); seed(f); let once = true;
      const remove = async () => { if (!once) return; once = false; await f.restart().api.captureChatDraftDeletion('owner')(); };
      if (phase === 'encrypt') f.protection.state.hook = async event => { if (event === 'encrypt') await remove(); };
      else f.state.hook = async (event, key) => { if (event === 'written' && key === K && once) { await remove(); if (phase === 'readback-failure') throw Error('lost ack'); } };
      const draft = await opened(f); assert.ok(draft.getSnapshot().error); assert.equal(draft.getSnapshot().text, '');
      assert.equal(f.memory.has(K), false); assert.equal(f.memory.get(marker), DELETED);
    });
    await check('same-runtime deletion during crypto cannot revive an account draft', async () => {
      const f = fixture(platform); seed(f); const entered = deferred(), release = deferred();
      f.protection.state.hook = async phase => { if (phase === 'encrypt') { entered.resolve(); await release.promise; } };
      const draft = f.api.createChatDraft(S), pending = draft.start(); await entered.promise;
      const removal = f.api.captureChatDraftDeletion('owner')(); release.resolve(); await pending; await removal;
      assert.equal(f.memory.has(K), false); assert.equal(draft.getSnapshot().text, '');
    });
    await check('account deletion erases encrypted active and backup records without keys but preserves other owner', async () => {
      const f = fixture(platform), c = await conflict(f); await c.draft.applyRepair(c.preview.id, 'current', current);
      const other = seed(f, {}, scope('other')); f.secrets.clear(); await f.api.captureChatDraftDeletion('owner')();
      assert.equal(f.memory.has(K), false); assert.equal(f.memory.has(c.key), false); assert.equal(f.memory.get(ROOT + scope('other')), other.raw);
      assert.equal(await f.restart().api.retryChatDraftDeletions(), true);
    });
    await check('ciphertext copied to another recovery address is rejected, not offered for disposal', async () => {
      const f = fixture(platform), c = await conflict(f); await c.draft.applyRepair(c.preview.id, 'current', current);
      const target = backupKey('copied'), raw = f.memory.get(c.key), prefix = 'kurdlove.private-draft.v1.';
      const hash = key => crypto.createHash('sha256').update(key).digest('hex');
      f.memory.set(target, raw); f.secrets.set(prefix + hash(target), f.secrets.get(prefix + hash(c.key)));
      const list = await f.api.listChatDraftRecoveryCopies(S); assert.equal(list.unreadable, true);
      assert.equal(list.copies.some(row => row.id === 'copied'), false);
      await assert.rejects(f.api.deleteUnreadableChatDraftCopy('live', 'owner', { scope: S, key: target, raw }, current));
      assert.equal(f.memory.get(target), raw);
    });
    for (const targetName of ['backup', 'active']) await check(`deletion during ${targetName} repair write cannot leave an account copy behind`, async () => {
      const f = fixture(platform), c = await conflict(f), target = targetName === 'backup' ? c.key : K; let once = true;
      f.state.hook = async (event, key) => { if (event === 'written' && key === target && once) {
        once = false; await f.restart().api.captureChatDraftDeletion('owner')(); throw Error('lost write acknowledgement');
      } };
      await assert.rejects(c.draft.applyRepair(c.preview.id, 'current', current));
      assert.equal(f.memory.has(K), false); assert.equal(f.memory.has(c.key), false); assert.equal(f.memory.get(marker), DELETED);
    });
    await check('stale recovery context during encryption keeps the original unchanged', async () => {
      const f = fixture(platform), c = await conflict(f); let active = true;
      f.protection.state.hook = async event => { if (event === 'encrypt') active = false; };
      await assert.rejects(c.draft.applyRepair(c.preview.id, 'current', () => active));
      assert.equal(f.memory.get(K), c.changed); assert.equal(f.memory.has(c.key), false);
    });
    await check('an external change while migration encrypts is not overwritten', async () => {
      const f = fixture(platform); seed(f); const replacement = JSON.stringify({ version: 1, scope: S, text: 'External draft', generation: crypto.randomUUID() });
      f.protection.state.hook = async event => { if (event === 'encrypt') f.memory.set(K, replacement); };
      const draft = await opened(f); assert.ok(draft.getSnapshot().error); assert.equal(f.memory.get(K), replacement);
    });
    await check('typing during receipt encryption survives both UI reconciliation and durable storage', async () => {
      const f = fixture(platform), draft = await saved(f); draft.subscribe(() => {});
      const binding = await draft.captureSend(privateText).persist(); let once = true;
      f.protection.state.hook = async event => { if (event === 'encrypt' && once) { once = false; draft.setText('Next message'); } };
      await f.api.finalizeChatDraft(binding); await draft.beforeLeave();
      assert.equal(draft.getSnapshot().text, 'Next message'); assert.equal((await f.record()).text, 'Next message'); encrypted(f);
    });
  }
  await test('web keeps JSON storage and never uses native key APIs', async () => {
    const f = fixture('web'); f.protection.state.hook = async () => { throw Error('native API on web'); };
    const draft = await saved(f); assert.equal(JSON.parse(f.memory.get(K)).text, privateText);
    await f.api.finalizeChatDraft(await draft.captureSend(privateText).persist()); assert.equal(JSON.parse(f.memory.get(K)).text, '');
    assert.equal(f.protection.state.calls.length, 0);
  });
  const output = { date: new Date().toISOString(), scope: 'B05 active chat drafts and recovery copies; actual source/Node AES-GCM with simulated OS stores, not physical-device acceptance',
    total: results.length, passed: results.filter(row => row.status === 'PASS').length, results };
  if (process.argv.includes('--save-evidence')) {
    const folder = path.resolve('docs/verification/b05-chat-drafts-2026-10-03'); fs.mkdirSync(folder, { recursive: true });
    output.sources = [SOURCE, 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/chat-draft-encryption-check.cjs', 'scripts/lib/draft-encryption-fixture.cjs']
      .map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(path.join(folder, 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify(output, null, 2)); if (output.passed !== output.total) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
