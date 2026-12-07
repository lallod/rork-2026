const assert = require('node:assert/strict');
const { fixture } = require('./chat-outbox-draft-recovery-check.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { exportCacheFixture } = require('./lib/personal-data-export-fixture.cjs');
const scope = JSON.stringify(['live', 'owner', 'peer', 'unknown-context', 'https://fixture.invalid']);
const root = 'kurdlove:chat-draft:v1:', backups = 'kurdlove:chat-draft-backup:v1:';
const key = root + scope, backup = backups + JSON.stringify([scope, 'copy']);
function setup() { const f = fixture(); f.memory.set(key, '{private \u0000 ئ'); f.memory.set(backup, '{bad copy'); return f; }
const inspect = f => f.drafts.inspectChatDraftData('live', 'owner', scope, () => true);
const read = (f, review, guard = () => true) => f.drafts.readChatDraftDataExport('live', 'owner', review, guard);
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
function exporter(os) {
  const cache = exportCacheFixture(os), state = { active: true, available: true, read: null, blobs: [], downloads: [], shared: [], revoked: 0, removed: 0, clickError: false };
  const api = loadSource('rork-2026-main/expo/lib/messages/chatDraftDataExport.ts', { imports: {
    'react-native': { Platform: { OS: os } },
    'expo-sharing': { isAvailableAsync: async () => typeof state.available === 'function' ? state.available() : state.available, shareAsync: async (uri, options) => state.shared.push({ uri, options }) },
    '@/lib/privacy/personalDataExportCache': cache.api,
  }, globals: { Blob, URL: { createObjectURL(blob) { state.blobs.push(blob); return 'blob:recovery'; }, revokeObjectURL() { state.revoked++; } },
    document: { body: { appendChild() {} }, createElement() { return { click() { if (state.clickError) throw Error('download'); state.downloads.push(this.download); }, remove() { state.removed++; } }; } },
  } });
  return { state, cache, run: kind => api.saveChatDraftDataExport(async () => state.read ? state.read() : '{"raw":"ئ"}', () => { if (!state.active) throw Error('stale'); }, 'Localized title', kind) };
}
function callback(name, globals) {
  const { node } = variableInitializer('rork-2026-main/expo/components/ChatDraftLibrary.tsx', name);
  return evaluate('module.exports = ' + node.getText(), 'recovery-export-callback.ts', { globals });
}
async function main() {
  await test('Unknown routes and corrupt copies round-trip exactly without storage writes', async () => {
    const f = setup(), before = [...f.memory], review = await inspect(f), payload = JSON.parse(await read(f, review));
    assert.equal(payload.kind, 'chat-draft-recovery'); assert.equal(payload.records.length, 2);
    for (const record of payload.records) assert.equal(record.raw, f.memory.get(record.key));
    assert.deepEqual([...f.memory], before);
  });
  await test('All canonical copies included, other accounts/routes/modes and malformed keys never read', async () => {
    const f = setup(); f.memory.set(backups + JSON.stringify([scope, 'second']), 'second');
    const foreign = [root + JSON.stringify(['live', 'foreign', 'peer', 'unknown-context', 'https://fixture.invalid']), root + JSON.stringify(['local', 'owner', 'peer', 'unknown-context', 'https://fixture.invalid']), root + JSON.stringify(['live', 'owner', 'other', 'unknown-context', 'https://fixture.invalid']), backups + ' ["bad"]'];
    for (const name of foreign) f.memory.set(name, 'secret');
    f.state.hook = (phase, name) => { if (phase === 'read' && foreign.includes(name)) throw Error('Foreign read'); };
    assert.equal((await inspect(f)).records.length, 3);
  });
  for (const change of ['changed', 'removed', 'added']) await test(`Export rejects ${change} data after review`, async () => {
    const f = setup(), review = await inspect(f);
    if (change === 'changed') f.memory.set(key, 'new'); if (change === 'removed') f.memory.delete(backup); if (change === 'added') f.memory.set(backups + JSON.stringify([scope, 'new']), 'new');
    const before = [...f.memory]; await assert.rejects(read(f, review)); assert.deepEqual([...f.memory], before);
  });
  for (const invalid of ['foreign', 'mode', 'duplicate', 'forged-key', 'forged-raw', 'empty']) await test(`Invalid review rejected: ${invalid}`, async () => {
    const f = setup(), review = await inspect(f);
    if (invalid === 'foreign') review.scope = JSON.stringify(['live', 'foreign', 'peer', 'unknown-context', 'https://fixture.invalid']);
    if (invalid === 'mode') review.scope = JSON.stringify(['local', 'owner', 'peer', 'unknown-context', 'https://fixture.invalid']);
    if (invalid === 'duplicate') review.records.push(review.records[0]);
    if (invalid === 'forged-key') review.records[0].key = 'unrelated';
    if (invalid === 'forged-raw') review.records[0].raw += ' ';
    if (invalid === 'empty') review.records = [];
    await assert.rejects(read(f, review));
  });
  for (const when of ['before', 'during', 'deleted']) await test(`No export after account invalidation: ${when}`, async () => {
    const f = setup(), review = await inspect(f); let active = when !== 'before';
    if (when === 'during') f.state.hook = (phase, name) => { if (name === key) active = false; };
    if (when === 'deleted') await f.drafts.captureChatDraftDeletion('owner')();
    await assert.rejects(read(f, review, () => active));
  });
  await test('Read failure never produces a partial archive and can be retried', async () => {
    const f = setup(); f.state.hook = (phase, name) => { if (name === backup) throw Error('disk'); }; await assert.rejects(inspect(f));
    f.state.hook = null; assert.equal((await inspect(f)).records.length, 2);
  });
  for (const reason of ['size', 'count']) await test(`Oversized recovery is retained without truncation: ${reason}`, async () => {
    const f = setup(); if (reason === 'size') f.memory.set(key, 'x'.repeat(1000001));
    else for (let i = 0; i < 64; i++) f.memory.set(backups + JSON.stringify([scope, `copy-${i}`]), 'x');
    const before = [...f.memory]; await assert.rejects(inspect(f)); assert.deepEqual([...f.memory], before);
  });
  for (const os of ['web', 'ios', 'android']) {
    await test(`${os}: private file handed off only after revalidation`, async () => {
      const f = exporter(os); await f.run();
      const json = os === 'web' ? await f.state.blobs[0].text() : f.cache.state.files[0].value; assert.equal(json, '{"raw":"ئ"}');
      if (os === 'web') { assert.match(f.state.downloads[0], /^kurdlove-draft-recovery-\d{4}-\d{2}-\d{2}\.json$/); assert.equal(f.state.revoked, 1); }
      else assert.equal(f.state.shared[0].options.dialogTitle, 'Localized title');
    });
    await test(`${os}: stale result never creates export`, async () => {
      const f = exporter(os); f.state.read = () => { f.state.active = false; return 'private'; }; await assert.rejects(f.run());
      assert.equal(f.state.blobs.length + f.cache.state.files.length + f.state.shared.length, 0);
    });
  }
  for (const os of ['ios', 'android']) {
    await test(`${os}: account change while writing prevents chooser handoff`, async () => {
      const f = exporter(os), proto = f.cache.imports['expo-file-system'].File.prototype, original = proto.write;
      proto.write = function(value) { original.call(this, value); f.state.active = false; };
      await assert.rejects(f.run()); assert.equal(f.state.shared.length, 0);
    });
    await test(`${os}: unavailable sharing or account change before reading creates no file`, async () => {
      for (const changed of [false, true]) { const f = exporter(os); f.state.available = () => { if (changed) f.state.active = false; return changed; }; await assert.rejects(f.run()); assert.equal(f.cache.state.files.length, 0); }
    });
    await test(`${os}: recovery cache expires, unrelated files survive`, async () => {
      const f = exporter(os), unrelated = f.cache.seed('unrelated.json'); await f.run(); const file = f.cache.state.files.find(item => item.name.includes('draft-recovery'));
      assert.equal(file.exists, true); f.cache.state.now += f.cache.api.PERSONAL_DATA_EXPORT_RETENTION_MS + 1; f.cache.api.cleanupPersonalDataExportCache();
      assert.equal(file.exists, false); assert.equal(unrelated.exists, true);
    });
  }
  await test('Web download error releases link and blob', async () => { const f = exporter('web'); f.state.clickError = true; await assert.rejects(f.run()); assert.equal(f.state.revoked, 1); assert.equal(f.state.removed, 1); });
  for (const reason of ['normal', 'stale', 'blocked', 'busy', 'missing', 'changed']) await test(`Actual export callback: ${reason}`, async () => {
    const effects = [], selected = { scope, records: [] }; let allowed = !['stale', 'blocked'].includes(reason);
    const globals = { review: reason === 'missing' ? null : selected, pending: { current: reason === 'busy' }, recoveryAllowed: () => allowed,
      current: () => reason !== 'stale', mode: 'live', ownerId: 'owner', t: s => s, setBusy: v => effects.push(['busy', v]), setFailed: v => effects.push(['failed', v]), setReview: v => effects.push(['review', v]),
      readChatDraftDataExport: async () => { if (reason === 'changed') throw Error('changed'); return 'private'; },
      saveChatDraftDataExport: async (read, guard) => { guard(); await read(); guard(); effects.push(['shared']); },
    };
    await callback('exportRecovery', globals)();
    assert.equal(effects.some(e => e[0] === 'shared'), reason === 'normal');
    if (reason === 'changed') assert.ok(effects.some(e => e[0] === 'failed' && e[1]));
  });
  for (const reason of ['normal', 'late-account', 'read-failure']) await test(`Actual inspection callback: ${reason}`, async () => {
    let active = true; const effects = [], result = { scope, records: [] };
    const globals = { pending: { current: false }, mode: 'live', ownerId: 'owner', current: () => active, recoveryAllowed: () => active,
      setSelectedCopy: v => effects.push(['selected', v]), setDeleteState: v => effects.push(['deleteState', v]),
      setBusy: v => effects.push(['busy', v]), setFailed: v => effects.push(['failed', v]), setReview: v => effects.push(['review', v]),
      inspectChatDraftData: async () => { if (reason === 'late-account') active = false; if (reason === 'read-failure') throw Error('disk'); return result; },
    };
    await callback('inspect', globals)({ scope }); assert.equal(effects.some(e => e[0] === 'review' && e[1] === result), reason === 'normal');
    if (reason === 'read-failure') assert.ok(effects.some(e => e[0] === 'failed' && e[1]));
    assert.equal(globals.pending.current, false);
  });
  const failures = results.filter(r => r.status === 'FAIL'); console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2)); if (failures.length) process.exitCode = 1;
}
module.exports = { exporter };
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
