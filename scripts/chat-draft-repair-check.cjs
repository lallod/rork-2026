const assert = require('node:assert/strict');
const { fixture } = require('./chat-outbox-draft-recovery-check.cjs');
const { callback } = require('./chat-image-account-safety-check.cjs');
const scope = (owner = 'owner', mode = 'live') => JSON.stringify([mode, owner, 'peer', JSON.stringify([null, 'peer', null, null, null, null, null]), 'https://fixture.invalid']);
const target = scope(), key = 'kurdlove:chat-draft:v1:' + target, backupRoot = 'kurdlove:chat-draft-backup:v1:';
const stored = text => JSON.stringify({ version: 1, scope: target, text, generation: 42 });
const current = () => true;
async function broken(raw = stored('Readable saved text')) {
  const f = fixture(); f.memory.set(key, raw); const draft = f.drafts.createChatDraft(target, 'Route seed'); await draft.start();
  assert.equal(draft.canRepair(), true); return { ...f, draft, preview: await draft.inspectRepair(current), raw };
}
const backups = f => [...f.memory].filter(([k]) => k.startsWith(backupRoot));
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Review is read-only and does not mistake a route seed for authored text', async () => {
    const f = await broken(); assert.equal(f.preview.currentText, ''); assert.equal(f.preview.savedText, 'Readable saved text');
    assert.equal(f.memory.size, 1); assert.equal(f.memory.get(key), f.raw); assert.equal(f.draft.getSnapshot().ready, false);
  });
  for (const choice of ['saved', 'empty']) await test(`Explicit ${choice} repair preserves original bytes before replacement`, async () => {
    const f = await broken(); const phases = []; f.state.hook = (phase, name) => { if (phase === 'write') phases.push(name); };
    assert.equal(await f.draft.applyRepair(f.preview.id, choice, current), true);
    assert.ok(phases[0].startsWith(backupRoot)); assert.equal(phases[1], key);
    assert.equal(JSON.parse(backups(f)[0][1]).original, f.raw); const record = JSON.parse(f.memory.get(key));
    assert.equal(record.text, choice === 'saved' ? 'Readable saved text' : ''); assert.equal(record.contextConsumed, true);
    assert.equal(f.draft.getSnapshot().text, record.text); assert.equal(f.draft.getSnapshot().ready, true); assert.equal(f.draft.canRepair(), false);
    const next = fixture(f.memory).drafts.createChatDraft(target, 'Original prompt'); await next.start();
    assert.equal(next.getSnapshot().text, record.text); assert.equal(next.getSnapshot().contextConsumed, true);
  });
  await test('Conflicting current and saved text both remain in the recovery copy', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText('First'); await draft.flush();
    f.memory.set(key, JSON.stringify({ version: 1, scope: target, text: 'Other window text' })); draft.setText('My current text'); await draft.flush();
    const preview = await draft.inspectRepair(current); assert.equal(preview.currentText, 'My current text'); assert.equal(preview.savedText, 'Other window text');
    await draft.applyRepair(preview.id, 'current', current); assert.equal(draft.getSnapshot().text, 'My current text');
    const backup = JSON.parse(backups(f)[0][1]); assert.equal(backup.currentText, 'My current text'); assert.equal(JSON.parse(backup.original).text, 'Other window text');
  });
  for (const raw of ['{broken', 'null', '[]', JSON.stringify({ version: 2, scope: target, text: 'future text' }), JSON.stringify({ version: 1, scope: scope('foreign'), text: 'private foreign text' }), stored('x'.repeat(4001))]) await test(`Does not guess text from unsupported envelope: ${raw.slice(0, 65)}`, async () => {
    const f = await broken(raw); assert.equal(f.preview.savedText, null); await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current));
    assert.equal(f.memory.get(key), raw); assert.equal(backups(f).length, 0);
    await f.draft.applyRepair(f.preview.id, 'empty', current); assert.equal(JSON.parse(backups(f)[0][1]).original, raw);
  });
  await test('Backup write failure prevents replacing the original and can retry', async () => {
    const f = await broken(); f.state.hook = (phase, name) => { if (phase === 'write' && name.startsWith(backupRoot)) throw Error('disk'); };
    await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current)); assert.equal(f.memory.get(key), f.raw);
    f.state.hook = null; await f.draft.applyRepair(f.preview.id, 'saved', current); assert.equal(backups(f).length, 1);
  });
  await test('Lost backup acknowledgement reconciles exact bytes', async () => {
    const f = await broken(); f.state.hook = (phase, name) => { if (phase === 'ack' && name.startsWith(backupRoot)) throw Error('ack'); };
    await f.draft.applyRepair(f.preview.id, 'saved', current); assert.equal(backups(f).length, 1); assert.equal(f.draft.getSnapshot().error, null);
  });
  for (const phase of ['write', 'ack']) await test(`Active repair ${phase} failure keeps a durable original and stable retry`, async () => {
    const f = await broken(); f.state.hook = (operation, name) => { if (operation === phase && name === key) throw Error('disk'); };
    if (phase === 'write') await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current));
    else await f.draft.applyRepair(f.preview.id, 'saved', current);
    assert.equal(backups(f).length, 1); assert.equal(JSON.parse(backups(f)[0][1]).original, f.raw);
    f.state.hook = null;
    if (phase === 'write') await f.draft.applyRepair(f.preview.id, 'saved', current);
    assert.equal(JSON.parse(f.memory.get(key)).text, 'Readable saved text');
  });
  await test('Ambiguous active-write acknowledgement retries without creating a new generation', async () => {
    const f = await broken(); let written = false;
    f.state.hook = (phase, name) => { if (name !== key) return; if (phase === 'ack') { written = true; throw Error('ack'); } if (phase === 'read' && written) throw Error('read'); };
    await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current)); const after = f.memory.get(key);
    f.state.hook = null; await f.draft.applyRepair(f.preview.id, 'saved', current); assert.equal(f.memory.get(key), after); assert.equal(backups(f).length, 1);
  });
  for (const change of ['typing', 'storage', 'ticket', 'choice']) await test(`Changed review is refused: ${change}`, async () => {
    const f = await broken();
    if (change === 'typing') { f.draft.setText('New typing'); await f.draft.flush(); }
    if (change === 'storage') f.memory.set(key, stored('Changed'));
    if (change === 'ticket') await f.draft.inspectRepair(current);
    if (change === 'choice') {
      f.state.hook = (phase, name) => { if (phase === 'write' && name === key) throw Error('disk'); };
      await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current)); f.state.hook = null;
    }
    const before = f.memory.get(key); await assert.rejects(f.draft.applyRepair(f.preview.id, change === 'choice' ? 'empty' : 'saved', current)); assert.equal(f.memory.get(key), before);
  });
  for (const when of ['before', 'backup', 'after']) await test(`Stale screen guard: ${when}`, async () => {
    const f = await broken(); let active = when !== 'before';
    f.state.hook = (phase, name) => { if (phase === 'ack' && ((when === 'backup' && name.startsWith(backupRoot)) || (when === 'after' && name === key))) active = false; };
    const operation = f.draft.applyRepair(f.preview.id, 'saved', () => active);
    if (when === 'after') assert.equal(await operation, false); else await assert.rejects(operation);
    assert.equal(f.draft.getSnapshot().ready, false);
    if (when !== 'after') assert.equal(f.memory.get(key), f.raw);
  });
  await test('Two taps cannot create two repairs or recovery copies', async () => {
    const f = await broken(); const results = await Promise.allSettled([f.draft.applyRepair(f.preview.id, 'saved', current), f.draft.applyRepair(f.preview.id, 'saved', current)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(backups(f).length, 1);
  });
  await test('Typing during active repair write is retained by the queued normal save', async () => {
    const f = await broken(); let changed = false;
    f.state.hook = (phase, name) => { if (!changed && phase === 'ack' && name === key) { changed = true; f.draft.setText('Typed during repair'); } };
    await f.draft.applyRepair(f.preview.id, 'saved', current); await f.draft.flush();
    assert.equal(f.draft.getSnapshot().text, 'Typed during repair'); assert.equal(JSON.parse(f.memory.get(key)).text, 'Typed during repair');
  });
  await test('An old send receipt cannot clear a repaired generation', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText('Original'); await draft.flush();
    const binding = await draft.captureSend('Original').persist(); f.memory.set(key, stored('Recovered text')); draft.setText('Current'); await draft.flush();
    const preview = await draft.inspectRepair(current); await draft.applyRepair(preview.id, 'saved', current); await f.drafts.finalizeChatDraft(binding);
    assert.equal(JSON.parse(f.memory.get(key)).text, 'Recovered text'); assert.equal(draft.getSnapshot().text, 'Recovered text');
  });
  await test('Already confirmed text cleanup is not offered as a new repaired message', async () => {
    const f = fixture(), draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText('Sent text'); await draft.flush(); const finish = draft.captureSend('Sent text');
    f.memory.set(key, '{broken'); await assert.rejects(finish()); assert.equal(draft.canRepair(), false); await assert.rejects(draft.inspectRepair(current));
  });
  await test('Account deletion also removes only its owned recovery copies', async () => {
    const f = await broken(); await f.draft.applyRepair(f.preview.id, 'saved', current);
    const foreign = backupRoot + JSON.stringify([scope('other'), 'copy']); const local = backupRoot + JSON.stringify([scope('owner', 'local'), 'copy']);
    f.memory.set(foreign, 'foreign'); f.memory.set(local, 'local'); await f.drafts.captureChatDraftDeletion('owner')();
    assert.equal(f.memory.has(key), false); assert.equal(backups(f).length, 2); assert.equal(f.memory.get(foreign), 'foreign'); assert.equal(f.memory.get(local), 'local');
    await assert.rejects(f.draft.inspectRepair(current));
  });
  for (const phase of ['read', 'write']) await test(`Deletion during ${phase} cannot resurrect owned drafts/backups`, async () => {
    const f = await broken(); let removing;
    f.state.hook = (operation, name) => { if (!removing && operation === phase && name.startsWith(backupRoot)) removing = f.drafts.captureChatDraftDeletion('owner')(); };
    await assert.rejects(f.draft.applyRepair(f.preview.id, 'saved', current)); await removing;
    assert.equal(f.memory.has(key), false); assert.equal(backups(f).length, 0);
  });
  function ui(overrides = {}) {
    const state = { active: true, calls: 0 }, globals = {
      isAttachmentCurrent: () => state.active, sendPending: { current: false }, retryingOutboxRef: { current: false }, imagePending: { current: false }, voicePending: { current: false },
      isVoiceUploading: false, isPreparingVoice: false, audioRecorderState: { isRecording: false }, openingSavedDraft: false, recoveringLocalMessage: false,
      composerDraft: { applyRepair: async (_id, _choice, guard) => { assert.equal(guard(), true); state.calls++; return true; } }, ...overrides,
    }; return { state, globals };
  }
  for (const flag of ['sendPending', 'retryingOutboxRef', 'imagePending', 'voicePending', 'isVoiceUploading', 'isPreparingVoice', 'openingSavedDraft', 'recoveringLocalMessage']) await test(`Actual repair callback respects ${flag}`, async () => {
    const f = ui(); if (typeof f.globals[flag] === 'object') f.globals[flag].current = true; else f.globals[flag] = true;
    assert.equal(await callback('repairChatDraft', f.globals)('id', 'empty'), false); assert.equal(f.state.calls, 0);
  });
  await test('Actual repair callback releases its send lock after errors', async () => {
    const f = ui({ composerDraft: { applyRepair: async () => { throw Error('disk'); } } });
    await assert.rejects(callback('repairChatDraft', f.globals)('id', 'empty')); assert.equal(f.globals.sendPending.current, false);
  });
  const failures = results.filter(r => r.status === 'FAIL'); console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
