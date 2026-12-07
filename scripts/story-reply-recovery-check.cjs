const assert = require('node:assert/strict');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const routes = loadSource('rork-2026-main/expo/lib/messages/chatDraftRoute.ts', { imports: {
  '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
  '@/lib/routing/params': loadSource('rork-2026-main/expo/lib/routing/params.ts'),
} });
const results = [];
const key = saved => 'kurdlove:chat-draft:v1:' + saved.address.scope;
const journalKey = mode => mode === 'live'
  ? 'kurdlove:message-outbox:v3:' + JSON.stringify(['https://fixture.invalid', 'owner', 'peer'])
  : require('./lib/local-message-storage-fixture.cjs').attemptKey();
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  for (const mode of ['live', 'local']) {
    await test(`${mode}: unsent reply survives a fresh runtime`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode, '');
      saved.model.setText('My unsent story reply'); await saved.model.flush();
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, '');
      assert.equal(reopened.model.getSnapshot().text, 'My unsent story reply');
      assert.equal(next.state.sends.length, 0);
    });
    await test(`${mode}: account, recipient, story and mode have separate drafts`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      await saved.model.captureSend('Original').persist();
      for (const options of [{ owner: 'other' }, { recipient: 'other' }, { storyId: 'other' }]) {
        assert.equal((await f.draft(mode, '', options)).model.getSnapshot().text, '');
      }
      assert.equal((await f.draft(mode === 'live' ? 'local' : 'live', '')).model.getSnapshot().text, '');
    });
    await test(`${mode}: lost response keeps its ID after restart and is never auto-delivered`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.step = () => { throw Error('Lost response'); };
      await assert.rejects(f.send(saved));
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, '');
      await next.api.recoverStoryReply(reopened.address);
      assert.equal(next.state.sends.length, 0); assert.equal(reopened.model.getSnapshot().text, 'Original');
      await next.send(reopened);
      assert.equal(next.state.sends[0].clientMessageId, f.state.sends[0].clientMessageId);
      assert.equal(reopened.model.getSnapshot().text, '');
    });
    for (const newer of [false, true]) await test(`${mode}: acknowledged background reply recovers without delivery, newer=${newer}`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.step = async () => {
        if (newer) { saved.model.setText('Next reply'); await saved.model.flush(); }
        f.state.foreground = false;
      };
      assert.equal(await f.send(saved), null);
      assert.equal(saved.model.getSnapshot().text, newer ? 'Next reply' : 'Original');
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, '');
      await next.api.recoverStoryReply(reopened.address);
      assert.equal(next.state.sends.length, 0);
      assert.equal(reopened.model.getSnapshot().text, newer ? 'Next reply' : '');
      const queue = JSON.parse(next.memory.get(journalKey(mode)));
      assert.equal((queue.items ?? queue.messages).length, 0);
    });
    await test(`${mode}: normal acknowledgement preserves newer typing`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.step = async () => { saved.model.setText('New text'); await saved.model.flush(); };
      assert.ok(await f.send(saved));
      assert.equal(saved.model.getSnapshot().text, 'New text');
      assert.equal((await storyReplyFixture(f.memory).draft(mode, '')).model.getSnapshot().text, 'New text');
    });
    await test(`${mode}: intentional identical new reply gets a new identity`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      await f.send(saved); saved.model.setText('Original'); await saved.model.flush(); await f.send(saved);
      assert.notEqual(f.state.sends[0].clientMessageId, f.state.sends[1].clientMessageId);
    });
    for (const phase of ['draft', 'queue']) await test(`${mode}: interruption during ${phase} storage prevents delivery`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.storageHook = (operation, name) => {
        if (operation === 'ack' && name === (phase === 'draft' ? key(saved) : journalKey(mode))) f.state.foreground = false;
      };
      assert.equal(await f.send(saved), null); assert.equal(f.state.sends.length, 0);
      assert.equal(saved.model.getSnapshot().text, 'Original');
      assert.equal(JSON.parse(f.memory.get(key(saved))).text, 'Original');
    });
    await test(`${mode}: account departure leaves the attempt unresolved, not a late UI success`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.step = () => { f.state.current = false; };
      if (mode === 'live') await assert.rejects(f.send(saved)); else assert.equal(await f.send(saved), null);
      assert.equal(saved.model.getSnapshot().text, 'Original');
      const queue = JSON.parse(f.memory.get(journalKey(mode)));
      assert.equal((queue.items ?? queue.receipts)[0].confirmed, undefined);
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, '');
      await next.send(reopened); assert.equal(next.state.sends[0].clientMessageId, f.state.sends[0].clientMessageId);
    });
    for (const damaged of ['draft', 'queue']) await test(`${mode}: corrupted ${damaged} is preserved and prevents delivery`, async () => {
      const f = storyReplyFixture(), address = f.target(mode), name = damaged === 'draft' ? 'kurdlove:chat-draft:v1:' + address.scope : journalKey(mode);
      f.memory.set(name, '{unreadable-private-data');
      const saved = await f.draft(mode);
      if (damaged === 'queue') await assert.rejects(f.send(saved)); else assert.equal(await f.send(saved), null);
      assert.equal(f.memory.get(name), '{unreadable-private-data'); assert.equal(f.state.sends.length, 0);
    });
    await test(`${mode}: failed attempt storage cannot dispatch a reply`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.storageHook = (phase, name) => { if (phase === 'write' && name === journalKey(mode)) throw Error('Disk full'); };
      await assert.rejects(f.send(saved)); assert.equal(f.state.sends.length, 0); assert.equal(saved.model.getSnapshot().text, 'Original');
    });
    await test(`${mode}: failed confirmation storage retries the same identity`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.storageHook = (phase, name, raw) => { if (phase === 'write' && name === journalKey(mode) && raw.includes('"confirmed":true')) throw Error('Disk full'); };
      await assert.rejects(f.send(saved));
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, ''); await next.send(reopened);
      assert.equal(next.state.sends[0].clientMessageId, f.state.sends[0].clientMessageId);
    });
    await test(`${mode}: cleanup failure after draft completion never sends a new reply`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode);
      f.state.storageHook = (phase, name, raw) => {
        if (phase === 'write' && name === journalKey(mode) && (JSON.parse(raw).items ?? JSON.parse(raw).messages).length === 0) throw Error('Disk full');
      };
      await assert.rejects(f.send(saved)); assert.equal(saved.model.getSnapshot().text, '');
      const next = storyReplyFixture(f.memory), reopened = await next.draft(mode, '');
      await next.api.recoverStoryReply(reopened.address);
      assert.equal(next.state.sends.length, 0); assert.equal(reopened.model.getSnapshot().text, '');
    });
    await test(`${mode}: account draft library, export and original chat route include story replies`, async () => {
      const f = storyReplyFixture(), saved = await f.draft(mode); await saved.model.captureSend('Original').persist();
      const inventory = await f.drafts.listAccountChatDrafts(mode, 'owner'); assert.equal(inventory.drafts.length, 1);
      const entry = inventory.drafts[0]; await f.drafts.validateAccountChatDraft(mode, 'owner', entry);
      for (const platform of ['web', 'ios', 'android']) {
        const navigation = routes.chatDraftNavigation(entry.scope, platform);
        assert.equal(navigation.recipientId, 'peer');
        const url = new URL(navigation.route, 'https://fixture.invalid');
        assert.equal(url.searchParams.get('shareIntentId'), 'story-reply:story');
        assert.equal(url.searchParams.get('userId'), 'peer');
        const rebuilt = JSON.stringify([mode, 'owner', 'peer', JSON.stringify([null, 'peer', null, null, null, null, null, url.searchParams.get('shareIntentId')]), 'https://fixture.invalid']);
        assert.equal(rebuilt, saved.address.scope);
      }
      const review = await f.drafts.inspectChatDraftData(mode, 'owner', entry.scope, () => true);
      assert.ok((await f.drafts.readChatDraftDataExport(mode, 'owner', review, () => true)).includes('Original'));
    });
  }
  await test('Synthetic reply retains the source story and target across restart', async () => {
    const f = storyReplyFixture(), saved = await f.draft('live'); f.state.step = () => { throw Error('Lost'); };
    await assert.rejects(f.send(saved, { synthetic: true }));
    const next = storyReplyFixture(f.memory); await next.send(await next.draft('live', ''), { synthetic: true });
    assert.equal(next.state.sends[0].recipientIsSynthetic, true); assert.equal(next.state.sends[0].syntheticSourceActivityId, 'story');
    assert.equal(next.state.sends[0].clientMessageId, f.state.sends[0].clientMessageId);
  });
  await test('Live account deletion includes story drafts without removing another owner', async () => {
    const f = storyReplyFixture(), saved = await f.draft(), foreign = await f.draft('live', 'Other', { owner: 'other' });
    await saved.model.captureSend('Original').persist(); await foreign.model.captureSend('Other').persist();
    await f.drafts.captureChatDraftDeletion('owner')();
    assert.equal(f.memory.has(key(saved)), false); assert.equal(f.memory.has(key(foreign)), true);
    assert.equal(await f.send(saved), null);
  });
  await test('A receipt for another live story does not consume the current reply', async () => {
    const f = storyReplyFixture(), first = await f.draft(), second = await f.draft('live', 'Other story', { storyId: 'other' });
    f.state.step = () => { f.state.foreground = false; }; await f.send(first); f.state.foreground = true;
    await f.api.recoverStoryReply(second.address);
    assert.equal(first.model.getSnapshot().text, 'Original'); assert.equal(second.model.getSnapshot().text, 'Other story');
    assert.equal((await f.outbox.loadPendingLiveMessages('owner', 'peer')).length, 1);
  });
  await test('A mismatched draft scope is refused before preparing an outbox entry', async () => {
    const f = storyReplyFixture(), saved = await f.draft();
    await assert.rejects(f.send(saved, { scope: f.target('live', 'owner', 'peer', 'other').scope }));
    assert.equal(f.state.sends.length, 0); assert.equal(f.memory.has(journalKey('live')), false);
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
