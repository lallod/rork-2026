const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const results = [];
const scope = JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
const key = value => `kurdlove:chat-draft:v1:${value}`;
const record = (value, text) => JSON.stringify({ version: 1, scope: value, text });
function fixture() {
  const memory = new Map();
  const state = { fail: null, afterWrite: false, hook: null, writes: 0 };
  const api = loadChatDraft({ imports: {
    'expo-crypto': { randomUUID: require('node:crypto').randomUUID },
    '@/lib/messages/chatDraftProject': require('./lib/chat-draft-project-fixture.cjs').projectFixture(),
    '@/lib/messages/chatDraftBinding': loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
    '@react-native-async-storage/async-storage': { default: {
      getItem: async k => { await state.hook?.('read', k); if (state.fail === 'read') throw Error('storage'); return memory.get(k) ?? null; },
      setItem: async (k, value) => { await state.hook?.('write', k); if (state.fail === 'write') throw Error('storage'); memory.set(k, value); state.writes++; if (state.afterWrite) throw Error('ack lost'); },
    } },
  } });
  return { memory, state, create: api.createChatDraft };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Typed text survives a new controller and initialization seed', async () => {
    const f = fixture(), first = f.create(scope, 'Prompt'); await first.start();
    first.setText('My draft'); await first.flush();
    const second = f.create(scope, 'Other prompt'); await second.start(); second.syncSeed('Translated prompt');
    assert.equal(second.getSnapshot().text, 'My draft'); assert.equal(second.getSnapshot().ready, true);
  });
  await test('Empty saved draft does not revive a route prompt', async () => {
    const f = fixture(), draft = f.create(scope, 'Prompt'); await draft.start(); draft.setText('Typed'); await draft.flush();
    draft.setText(''); await draft.flush();
    const next = f.create(scope, 'Prompt'); await next.start(); next.syncSeed('Translated prompt'); assert.equal(next.getSnapshot().text, '');
  });
  await test('Untouched seed translates without saving it as user text', async () => {
    const f = fixture(), draft = f.create(scope, 'Prompt'); await draft.start(); draft.syncSeed('Translated');
    assert.equal(draft.getSnapshot().text, 'Translated'); assert.equal(f.state.writes, 0);
  });
  await test('Identical saved prompt remains user-owned on locale change', async () => {
    const f = fixture(); f.memory.set(key(scope), record(scope, 'Prompt'));
    const draft = f.create(scope, 'Prompt'); await draft.start(); draft.syncSeed('Translated'); assert.equal(draft.getSnapshot().text, 'Prompt');
  });
  for (const other of [JSON.stringify(['live', 'other', 'peer', 'plain', 'https://fixture.invalid']), JSON.stringify(['live', 'owner', 'other', 'plain', 'https://fixture.invalid']),
    JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']), JSON.stringify(['live', 'owner', 'peer', 'event', 'https://fixture.invalid'])]) {
    await test(`Scope isolation ${other}`, async () => {
      const f = fixture(), first = f.create(scope), second = f.create(other);
      await first.start(); await second.start(); first.setText('Private A'); second.setText('Private B'); await first.flush(); await second.flush();
      const a = f.create(scope), b = f.create(other); await a.start(); await b.start();
      assert.equal(a.getSnapshot().text, 'Private A'); assert.equal(b.getSnapshot().text, 'Private B');
    });
  }
  await test('Typing before hydration cannot be overwritten by saved text', async () => {
    const f = fixture(); f.memory.set(key(scope), record(scope, 'Older'));
    const draft = f.create(scope); const start = draft.start(); draft.setText('Newer'); await start; await draft.flush();
    assert.equal(draft.getSnapshot().text, 'Newer'); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Newer');
  });
  await test('Fast edits and functional updates persist in order', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start();
    for (let i = 0; i < 20; i++) draft.setText(current => current + 'x');
    await draft.flush(); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'x'.repeat(20)); assert.equal(draft.getSnapshot().saving, false);
  });
  await test('Reopen waits for already queued writes in the same runtime', async () => {
    const f = fixture(), first = f.create(scope); await first.start(); first.setText('Last keystroke');
    const second = f.create(scope); await second.start(); assert.equal(second.getSnapshot().text, 'Last keystroke');
  });
  for (const raw of ['', '{broken', 'null', '[]', JSON.stringify({ version: 2, scope, text: 'future' }), record('other', 'secret'), record(scope, 'x'.repeat(4001))]) {
    await test(`Unreadable record remains untouched ${raw.slice(0, 50)}`, async () => {
      const f = fixture(); f.memory.set(key(scope), raw); const draft = f.create(scope, 'Prompt');
      await draft.start(); assert.equal(draft.getSnapshot().ready, false); draft.setText('New typing'); await draft.flush(); await draft.retry();
      assert.equal(f.memory.get(key(scope)), raw); assert.equal(draft.getSnapshot().text, 'New typing'); assert.ok(draft.getSnapshot().error); assert.equal(f.state.writes, 0);
    });
  }
  await test('Transient read failure can retry without losing typed text', async () => {
    const f = fixture(); f.state.fail = 'read'; const draft = f.create(scope); await draft.start(); draft.setText('Keep me'); await draft.flush();
    f.state.fail = null; await draft.retry(); assert.equal(draft.getSnapshot().ready, true); assert.equal(draft.getSnapshot().error, null);
    assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Keep me');
  });
  await test('Write failure retains text and retries explicitly', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start(); f.state.fail = 'write'; draft.setText('Keep'); await draft.flush();
    assert.equal(draft.getSnapshot().text, 'Keep'); assert.ok(draft.getSnapshot().error);
    f.state.fail = null; await draft.retry(); assert.equal(draft.getSnapshot().error, null); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Keep');
  });
  await test('Lost write acknowledgement can retry without false conflict', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start(); f.state.afterWrite = true; draft.setText('Keep'); await draft.flush();
    f.state.afterWrite = false; await draft.retry(); assert.equal(draft.getSnapshot().error, null); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Keep');
  });
  await test('Failed clear is reported and never claims the old record was removed', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start(); draft.setText('Before'); await draft.flush();
    f.state.fail = 'write'; draft.setText(''); await draft.flush(); assert.ok(draft.getSnapshot().error); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Before');
    f.state.fail = null; await draft.retry(); assert.equal(JSON.parse(f.memory.get(key(scope))).text, '');
  });
  await test('A stale second view cannot overwrite another view', async () => {
    const f = fixture(), a = f.create(scope), b = f.create(scope); await a.start(); await b.start();
    a.setText('First'); await a.flush(); b.setText('Second'); await b.flush();
    assert.match(b.getSnapshot().error, /another chat/); assert.equal(b.getSnapshot().text, 'Second');
    await b.retry(); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'First');
  });
  await test('Listener removal does not cancel already queued persistence', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start(); let events = 0;
    const remove = draft.subscribe(() => events++); draft.setText('Keep after close'); remove(); const before = events; await draft.flush();
    assert.equal(events, before); assert.equal(JSON.parse(f.memory.get(key(scope))).text, 'Keep after close');
  });
  await test('Missing owner/recipient scope never writes a draft', async () => {
    const f = fixture(), draft = f.create(null, 'Prompt'); await draft.start(); draft.setText('Secret'); await draft.flush();
    assert.equal(draft.getSnapshot().ready, false); assert.equal(f.memory.size, 0);
  });
  await test('Draft length follows composer limit', async () => {
    const f = fixture(), draft = f.create(scope); await draft.start(); draft.setText('x'.repeat(5000)); await draft.flush();
    assert.equal(draft.getSnapshot().text.length, 4000);
  });
  await test('Sending is blocked until the correct draft is loaded', async () => {
    const f = screen(); Object.assign(f.globals, { isComposerReady: false, sendPending: { current: false }, isSendingMessage: false });
    await callback('handleSend', f.globals)(); assert.equal(f.state.calls.length, 0);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual draft storage controller; injected device storage, one JS runtime, no physical restart acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
