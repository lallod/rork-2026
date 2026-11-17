const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { exportCacheFixture } = require('./lib/personal-data-export-fixture.cjs');
const scope = JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const root = 'kurdlove:chat-draft-backup:v1:', key = root + JSON.stringify([scope, 'copy']);
const activeKey = 'kurdlove:chat-draft:v1:' + scope;
const current = () => true;
function fixture() {
  const raw = JSON.stringify({ version: 1, scope, id: 'copy', currentText: 'Unsaved current text', original: JSON.stringify({ version: 1, scope, text: 'Stored old text', generation: 42 }) });
  const memory = new Map([[key, raw], [activeKey, 'active draft bytes'], ['unrelated', 'keep']]);
  const state = { hook: null, removes: [] };
  const storage = {
    getItem: async key => { await state.hook?.('read', key); return memory.get(key) ?? null; },
    setItem: async (key, value) => { memory.set(key, value); },
    getAllKeys: async () => [...memory.keys()],
    removeItem: async key => { await state.hook?.('remove', key); memory.delete(key); state.removes.push(key); await state.hook?.('remove-ack', key); },
  };
  const api = loadChatDraft({ imports: {
    '@react-native-async-storage/async-storage': { default: storage }, 'expo-crypto': { randomUUID },
    '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
  } });
  return { api, memory, state, raw, candidate: { scope, id: 'copy', raw, kind: 'saved', text: 'Stored old text' } };
}
function exporter(os) {
  const cache = exportCacheFixture(os);
  const state = { active: true, read: null, availability: null, shared: [], blobs: [], revoked: [], downloads: [], removed: 0, clickFailure: false };
  const api = loadSource('rork-2026-main/expo/lib/messages/chatDraftCopyExport.ts', { imports: {
    'react-native': { Platform: { OS: os } },
    'expo-sharing': { isAvailableAsync: async () => state.availability ? state.availability() : true, shareAsync: async (uri, options) => { state.shared.push({ uri, options }); } },
    '@/lib/privacy/personalDataExportCache': cache.api,
  }, globals: {
    Blob,
    URL: { createObjectURL(blob) { state.blobs.push(blob); return 'blob:copy'; }, revokeObjectURL(url) { state.revoked.push(url); } },
    document: { body: { appendChild() {} }, createElement() { return { click() { if (state.clickFailure) throw Error('download'); state.downloads.push(this.download); }, remove() { state.removed++; } }; } },
  } });
  return { cache, state, run: () => api.saveChatDraftTextExport(async () => state.read ? state.read() : 'ئەمە دەقی تایبەتە', () => { if (!state.active) throw Error('stale'); }, 'Localized export title') };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Export reads only selected text without changing any storage', async () => {
    const f = fixture(), before = [...f.memory]; assert.equal(await f.api.readChatDraftRecoveryText(scope, f.candidate, current), 'Stored old text'); assert.deepEqual([...f.memory], before);
  });
  await test('Delete removes the entire selected copy but leaves active draft and unrelated records', async () => {
    const f = fixture(); await f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current);
    assert.deepEqual([...f.memory], [[activeKey, 'active draft bytes'], ['unrelated', 'keep']]); assert.deepEqual(f.state.removes, [key]);
    await f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current); assert.equal(f.state.removes.length, 1);
  });
  for (const operation of ['readChatDraftRecoveryText', 'deleteChatDraftRecoveryCopy']) {
    for (const change of [{ scope: JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']) }, { id: 'another' }, { text: 'forged' }, { kind: '__proto__' }, { raw: '{broken' }]) {
      await test(`${operation} refuses a forged selection: ${Object.keys(change)[0]}`, async () => {
        const f = fixture(), before = [...f.memory]; await assert.rejects(f.api[operation](scope, { ...f.candidate, ...change }, current)); assert.deepEqual([...f.memory], before);
      });
    }
    await test(`${operation} refuses changed source bytes`, async () => {
      const f = fixture(); f.memory.set(key, f.raw + ' '); await assert.rejects(f.api[operation](scope, f.candidate, current)); assert.equal(f.memory.get(key), f.raw + ' ');
    });
    for (const duringRead of [false, true]) await test(`${operation} stops on stale account/screen ${duringRead ? 'during read' : 'before read'}`, async () => {
      const f = fixture(); let active = !duringRead ? false : true;
      f.state.hook = (phase, name) => { if (duringRead && phase === 'read' && name === key) active = false; };
      await assert.rejects(f.api[operation](scope, f.candidate, () => active)); assert.equal(f.memory.get(key), f.raw);
    });
    await test(`${operation} rejects after account deletion`, async () => {
      const f = fixture(); await f.api.captureChatDraftDeletion('owner')(); await assert.rejects(f.api[operation](scope, f.candidate, current));
    });
  }
  for (const phase of ['remove', 'remove-ack']) await test(`Removal ${phase} failure preserves data or reconciles deletion`, async () => {
    const f = fixture(); f.state.hook = (action, name) => { if (action === phase && name === key) throw Error('disk'); };
    if (phase === 'remove') { await assert.rejects(f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current)); assert.equal(f.memory.get(key), f.raw); }
    else { await f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current); assert.equal(f.memory.has(key), false); }
    assert.equal(f.memory.get(activeKey), 'active draft bytes');
  });
  await test('Lost removal acknowledgement plus failed reread supports explicit idempotent retry', async () => {
    const f = fixture(); let removed = false;
    f.state.hook = (phase, name) => { if (name !== key) return; if (phase === 'remove-ack') { removed = true; throw Error('ack'); } if (removed && phase === 'read') throw Error('read'); };
    await assert.rejects(f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current)); f.state.hook = null;
    await f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current); assert.equal(f.state.removes.length, 1);
  });
  await test('Deletion invalidates an already reviewed restore ticket', async () => {
    const f = fixture(); f.memory.delete(activeKey); const draft = f.api.createChatDraft(scope); await draft.start(); draft.setText('New draft'); await draft.flush();
    const preview = await draft.inspectRecoveryCopy(f.candidate, current); await f.api.deleteChatDraftRecoveryCopy(scope, f.candidate, current);
    await assert.rejects(draft.applyRepair(preview.id, 'saved', current)); assert.equal(draft.getSnapshot().text, 'New draft');
  });
  for (const os of ['web', 'ios', 'android']) {
    await test(`${os} exports UTF-8 text only, never raw backup identifiers`, async () => {
      const f = exporter(os); await f.run();
      const json = os === 'web' ? await f.state.blobs[0].text() : f.cache.state.files[0].value;
      assert.deepEqual(JSON.parse(json), { version: 1, kind: 'chat-draft-text', text: 'ئەمە دەقی تایبەتە' });
      if (os === 'web') { assert.match(f.state.downloads[0], /^kurdlove-draft-text-\d{4}-\d{2}-\d{2}\.json$/); assert.equal(f.state.revoked.length, 1); assert.equal(f.state.removed, 1); }
      else { assert.equal(f.state.shared[0].options.dialogTitle, 'Localized export title'); assert.equal(f.state.shared[0].options.mimeType, 'application/json'); }
    });
    await test(`${os} stops export when account changes during text validation`, async () => {
      const f = exporter(os); f.state.read = () => { f.state.active = false; return 'private'; }; await assert.rejects(f.run());
      assert.equal(f.state.blobs.length, 0); assert.equal(f.cache.state.files.length, 0); assert.equal(f.state.shared.length, 0);
    });
    await test(`${os} refuses invalid export text`, async () => {
      const f = exporter(os); f.state.read = () => 'x'.repeat(4001); await assert.rejects(f.run()); assert.equal(f.state.shared.length + f.state.downloads.length, 0);
    });
  }
  await test('Web download errors still release the private blob URL and link', async () => {
    const f = exporter('web'); f.state.clickFailure = true; await assert.rejects(f.run()); assert.equal(f.state.revoked.length, 1); assert.equal(f.state.removed, 1);
  });
  for (const os of ['ios', 'android']) {
    await test(`${os} unavailable sharing creates no private file`, async () => {
      const f = exporter(os); f.state.availability = () => false; await assert.rejects(f.run()); assert.equal(f.cache.state.files.length, 0);
    });
    await test(`${os} rejects changed account while checking share availability`, async () => {
      const f = exporter(os); f.state.availability = () => { f.state.active = false; return true; }; await assert.rejects(f.run()); assert.equal(f.cache.state.files.length, 0);
    });
    await test(`${os} keeps handed-off files briefly, then cleans only its expired exports`, async () => {
      const f = exporter(os); const unrelated = f.cache.seed('unrelated.json'); await f.run(); const file = f.cache.state.files.find(file => file.name.includes('draft-text'));
      assert.equal(file.exists, true); f.cache.state.now += f.cache.api.PERSONAL_DATA_EXPORT_RETENTION_MS + 1;
      f.cache.api.cleanupPersonalDataExportCache(); assert.equal(file.exists, false); assert.equal(unrelated.exists, true);
    });
  }
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2)); if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
