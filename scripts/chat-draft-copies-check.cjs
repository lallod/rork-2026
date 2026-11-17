const assert = require('node:assert/strict');
const { fixture } = require('./chat-outbox-draft-recovery-check.cjs');
const target = JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const draftKey = 'kurdlove:chat-draft:v1:' + target;
const root = 'kurdlove:chat-draft-backup:v1:';
const copyKey = root + JSON.stringify([target, 'original-copy']);
const active = () => true;
const record = text => JSON.stringify({ version: 1, scope: target, text, generation: 42 });
const envelope = (changes = {}) => JSON.stringify({ version: 1, scope: target, id: 'original-copy', original: record('Older stored text'), currentText: 'Text before repair', ...changes });
async function setup() {
  const f = fixture(); f.memory.set(copyKey, envelope());
  const draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText('My newer draft'); await draft.flush();
  const listed = await f.drafts.listChatDraftRecoveryCopies(target);
  return { ...f, draft, listed, candidate: listed.copies.find(copy => copy.kind === 'saved') };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Listing reads both distinct text versions without writing', async () => {
    const f = await setup(), before = [...f.memory];
    const listed = await f.drafts.listChatDraftRecoveryCopies(target);
    assert.equal(listed.copies.length, 2); assert.equal(listed.unreadable, false); assert.deepEqual([...f.memory], before);
  });
  await test('Copies are isolated by account, mode, conversation and context', async () => {
    const f = await setup();
    for (let i = 0; i < 4; i++) {
      const parts = JSON.parse(target); parts[i] = ['local', 'another-owner', 'another-peer', 'shared-context'][i];
      f.memory.set(root + JSON.stringify([JSON.stringify(parts), 'foreign']), envelope({ currentText: 'foreign' }));
    }
    f.state.hook = (phase, key) => { if (phase === 'read' && key.startsWith(root) && key !== copyKey) throw Error('Read foreign data'); };
    const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.copies.length, 2); assert.equal(listed.unreadable, false);
  });
  for (const changes of [{ version: 2 }, { scope: 'foreign' }, { id: 'another' }, { currentText: 42 }, { currentText: 'x'.repeat(4001) }, { original: {} }]) {
    await test(`Unsupported copy envelope is preserved: ${Object.keys(changes)[0]}`, async () => {
      const f = await setup(), raw = envelope(changes); f.memory.set(copyKey, raw);
      const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.copies.length, 0); assert.equal(listed.unreadable, true); assert.equal(f.memory.get(copyKey), raw);
    });
  }
  await test('Unreadable original still permits independently saved current text', async () => {
    const f = await setup(); f.memory.set(copyKey, envelope({ original: '{broken' }));
    const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.copies.length, 1); assert.equal(listed.copies[0].kind, 'current');
  });
  await test('Foreign original text inside an owned copy is never exposed', async () => {
    const f = await setup(); f.memory.set(copyKey, envelope({ original: JSON.stringify({ version: 1, scope: 'foreign', text: 'Private foreign text' }) }));
    const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.copies.length, 1); assert.equal(listed.copies[0].text, 'Text before repair');
  });
  await test('Invalid scope cannot authorize copy reads', async () => {
    const f = await setup(); f.state.hook = () => { throw Error('Unexpected storage access'); };
    await assert.rejects(f.drafts.listChatDraftRecoveryCopies('invalid'), /Saved draft could not be read/);
  });
  await test('Empty or unreadable copies are reported without guessing text', async () => {
    const f = await setup(); f.memory.set(copyKey, envelope({ currentText: '', original: '{broken' }));
    const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.copies.length, 0); assert.equal(listed.unreadable, true);
  });
  await test('Identical versions appear only once per copy', async () => {
    const f = await setup(); f.memory.set(copyKey, envelope({ currentText: 'Older stored text' }));
    assert.equal((await f.drafts.listChatDraftRecoveryCopies(target)).copies.length, 1);
  });
  await test('Individual copy read failures remain visible', async () => {
    const f = await setup(); f.state.hook = (phase, key) => { if (phase === 'read' && key === copyKey) throw Error('disk'); };
    const listed = await f.drafts.listChatDraftRecoveryCopies(target); assert.equal(listed.unreadable, true); assert.equal(f.memory.get(copyKey), envelope());
  });
  await test('Review keeps current text and source unchanged until explicit repair', async () => {
    const f = await setup(), before = [...f.memory]; const preview = await f.draft.inspectRecoveryCopy(f.candidate, active);
    assert.equal(preview.currentText, 'My newer draft'); assert.equal(preview.savedText, 'Older stored text'); assert.deepEqual([...f.memory], before);
    await f.draft.applyRepair(preview.id, 'saved', active);
    assert.equal(f.draft.getSnapshot().text, 'Older stored text'); assert.equal(f.draft.getSnapshot().contextConsumed, true);
    assert.equal(f.memory.get(copyKey), envelope());
    const copies = await f.drafts.listChatDraftRecoveryCopies(target); assert.ok(copies.copies.some(copy => copy.text === 'My newer draft'));
    assert.equal(f.state.sends.length, 0);
  });
  await test('Newer draft can be recovered after restart from the additional copy', async () => {
    const f = await setup(), preview = await f.draft.inspectRecoveryCopy(f.candidate, active);
    await f.draft.applyRepair(preview.id, 'saved', active);
    const next = fixture(f.memory), draft = next.drafts.createChatDraft(target); await draft.start();
    const candidate = (await next.drafts.listChatDraftRecoveryCopies(target)).copies.find(copy => copy.text === 'My newer draft');
    const restore = await draft.inspectRecoveryCopy(candidate, active); await draft.applyRepair(restore.id, 'saved', active);
    assert.equal(draft.getSnapshot().text, 'My newer draft'); assert.equal(next.state.sends.length, 0);
  });
  for (const changes of [{ scope: 'foreign' }, { id: 'other' }, { text: 'forged text' }, { raw: 'changed' }, { kind: '__proto__' }]) {
    await test(`Forged selection is refused: ${Object.keys(changes)[0]}`, async () => {
      const f = await setup(), before = [...f.memory]; await assert.rejects(f.draft.inspectRecoveryCopy({ ...f.candidate, ...changes }, active)); assert.deepEqual([...f.memory], before);
    });
  }
  for (const when of ['before review', 'before apply', 'during backup']) await test(`Changed source copy is refused: ${when}`, async () => {
    const f = await setup(), before = f.memory.get(draftKey);
    if (when === 'before review') { f.memory.set(copyKey, envelope({ currentText: 'Changed' })); await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, active)); }
    else {
      const preview = await f.draft.inspectRecoveryCopy(f.candidate, active);
      if (when === 'before apply') f.memory.delete(copyKey);
      else f.state.hook = (phase, key) => { if (phase === 'ack' && key.startsWith(root)) f.memory.delete(copyKey); };
      await assert.rejects(f.draft.applyRepair(preview.id, 'saved', active));
    }
    assert.equal(f.memory.get(draftKey), before);
  });
  await test('New typing invalidates a reviewed copy without overwriting newer text', async () => {
    const f = await setup(), preview = await f.draft.inspectRecoveryCopy(f.candidate, active);
    f.draft.setText('Typed later'); await f.draft.flush(); await assert.rejects(f.draft.applyRepair(preview.id, 'saved', active));
    assert.equal(JSON.parse(f.memory.get(draftKey)).text, 'Typed later');
  });
  await test('Typing during source reading refuses a stale preview', async () => {
    const f = await setup(); let once = false;
    f.state.hook = (phase, key) => { if (!once && phase === 'read' && key === copyKey) { once = true; f.draft.setText('Typed during review'); } };
    await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, active)); await f.draft.flush(); assert.equal(f.draft.getSnapshot().text, 'Typed during review');
  });
  await test('Unreadable active draft must be repaired before restoring a copy', async () => {
    const f = await setup(); f.memory.set(draftKey, '{broken'); await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, active)); assert.equal(f.memory.get(draftKey), '{broken');
  });
  await test('Backup failure cannot overwrite current text when restoring an older copy', async () => {
    const f = await setup(), preview = await f.draft.inspectRecoveryCopy(f.candidate, active), before = f.memory.get(draftKey);
    f.state.hook = (phase, key) => { if (phase === 'write' && key.startsWith(root)) throw Error('disk'); };
    await assert.rejects(f.draft.applyRepair(preview.id, 'saved', active)); assert.equal(f.memory.get(draftKey), before); assert.equal(f.memory.get(copyKey), envelope());
  });
  await test('Stale screen receives neither preview nor restored text', async () => {
    const f = await setup(); let current = true;
    f.state.hook = (phase, key) => { if (phase === 'read' && key === copyKey) current = false; };
    await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, () => current)); assert.equal(f.draft.getSnapshot().text, 'My newer draft');
  });
  await test('Account deletion during listing refuses returning private text', async () => {
    const f = await setup(); let deleting;
    f.state.hook = (phase, key) => { if (!deleting && phase === 'read' && key === copyKey) deleting = f.drafts.captureChatDraftDeletion('owner')(); };
    await assert.rejects(f.drafts.listChatDraftRecoveryCopies(target)); await deleting;
    assert.equal(f.memory.has(copyKey), false); await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, active));
  });
  await test('Old send receipts do not retire text restored from a copy', async () => {
    const f = await setup(), binding = await f.draft.captureSend('My newer draft').persist();
    const preview = await f.draft.inspectRecoveryCopy(f.candidate, active); await f.draft.applyRepair(preview.id, 'saved', active); await f.drafts.finalizeChatDraft(binding);
    assert.equal(f.draft.getSnapshot().text, 'Older stored text');
  });
  await test('Unfinished confirmed-send cleanup cannot be bypassed through copies', async () => {
    const f = await setup(), finish = f.draft.captureSend('My newer draft');
    f.state.hook = (phase, key) => { if (phase === 'write' && key === draftKey) throw Error('disk'); };
    await assert.rejects(finish()); f.state.hook = null;
    await assert.rejects(f.draft.inspectRecoveryCopy(f.candidate, active)); assert.equal(f.draft.getSnapshot().text, 'My newer draft');
  });
  const failures = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
