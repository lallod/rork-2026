const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ts, evaluate } = require('./lib/isolated-source-test.cjs');
const { callback } = require('./chat-image-account-safety-check.cjs');
const { fixture, prepare } = require('./chat-outbox-draft-recovery-check.cjs');
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const effects = [];
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
    && node.arguments[0].getText(source).includes('void retryPendingLiveMessage();')) effects.push(node);
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(effects.length, 1);
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function recovery(os = 'android') {
  const f = fixture(), p = await prepare(f), chat = f.chat();
  const unsubscribe = p.draft.subscribe(() => {});
  let allowed = false, deps, cleanup;
  const jobs = [], listeners = new Map();
  chat.globals.isMessageCurrent = () => allowed;
  chat.globals.isAttachmentCurrent = () => allowed;
  const retry = callback('retryPendingLiveMessage', chat.globals);
  const invoke = () => { const job = retry(); jobs.push(job); return job; };
  async function render(blocked, revision = 0) {
    allowed = !blocked;
    evaluate(effects[0].getText(source), file, { globals: {
      endedChatBlocked: blocked, messageRecoveryRevision: revision, retryPendingLiveMessage: invoke,
      Platform: { OS: os }, window: {
        addEventListener: (name, fn) => listeners.set(name, fn),
        removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); },
      },
      useEffect: (run, nextDeps) => {
        if (deps && nextDeps.length === deps.length && nextDeps.every((item, index) => Object.is(item, deps[index]))) return;
        cleanup?.(); deps = nextDeps; cleanup = run();
      },
    } });
    await Promise.all(jobs.splice(0));
  }
  return { f, p, render, listeners, chat, close: () => { cleanup?.(); unsubscribe(); } };
}
async function main() {
  for (const os of ['android', 'ios', 'web']) await test(`${os}: access success resumes a saved send exactly once`, async () => {
    const r = await recovery(os);
    await r.render(true);
    assert.equal(r.f.state.sends.length, 0);
    await r.render(false);
    assert.deepEqual(r.f.state.sends, [r.p.item.clientMessageId]);
    assert.equal((await r.f.outbox.loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.equal(r.p.draft.getSnapshot().text, '');
    await r.render(false); await r.render(false, 1);
    assert.equal(r.f.state.sends.length, 1);
    r.close(); assert.equal(r.listeners.size, 0);
  });
  await test('Access failure and ended match never dispatch a saved message', async () => {
    const r = await recovery();
    await r.render(true); await r.render(true, 1); await r.render(true, 2);
    assert.equal(r.f.state.sends.length, 0);
    assert.equal((await r.f.outbox.loadPendingLiveMessages('owner', 'peer')).length, 1);
    assert.equal(r.p.draft.getSnapshot().text, 'Original'); r.close();
  });
  await test('Lost acknowledgement retries the same ID and preserves newer typing', async () => {
    const r = await recovery();
    r.p.draft.setText('New typing'); await r.p.draft.flush();
    r.f.state.hook = phase => { if (phase === 'send') throw Error('Network request failed'); };
    await r.render(true); await r.render(false);
    assert.deepEqual(r.f.state.sends, [r.p.item.clientMessageId]);
    await r.render(true);
    r.f.state.hook = null;
    await r.render(false);
    assert.deepEqual(r.f.state.sends, [r.p.item.clientMessageId, r.p.item.clientMessageId]);
    assert.equal(r.p.draft.getSnapshot().text, 'New typing');
    assert.equal((await r.f.outbox.loadPendingLiveMessages('owner', 'peer')).length, 0); r.close();
  });
  await test('Confirmed saved attempt is finalized without another network send', async () => {
    const r = await recovery();
    await r.f.outbox.confirmPendingLiveMessage('owner', 'peer', r.p.item.clientMessageId);
    await r.render(true); await r.render(false);
    assert.deepEqual(r.f.state.sends, []);
    assert.equal((await r.f.outbox.loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.equal(r.p.draft.getSnapshot().text, ''); r.close();
  });
  const technicalErrors = [
    'canceling statement due to statement timeout',
    'Error: fetch failed: java.net.UnknownHostException: Unable to resolve host "staging.invalid": No address associated with hostname',
    'TypeError: Network request failed',
    'Failed to fetch',
    'The request timed out.',
    'java.net.SocketTimeoutException: timeout',
    'NetworkError when attempting to fetch resource.',
  ];
  for (const message of technicalErrors) await test(`Network notice hides implementation details: ${message.split(':')[0]}`, async () => {
    let actual;
    const notice = callback('showChatNotice', {
      chatNoticeTimeoutRef: { current: null }, clearTimeout() {}, setTimeout() {},
      setChatNotice: value => { actual = value; }, setChatNoticeTone() {},
    });
    notice(message);
    assert.equal(actual, 'Please check your connection and try again.');
  });
  for (const message of ['Saved messages could not be read. Nothing was deleted.', 'This message attempt already belongs to different content', 'Image attached to conversation', 'Unblock this user before sending a message']) {
    await test(`Meaningful action notice is preserved: ${message}`, async () => {
      let actual;
      callback('showChatNotice', { chatNoticeTimeoutRef: { current: null }, clearTimeout() {}, setTimeout() {}, setChatNotice: value => { actual = value; }, setChatNoticeTone() {} })(message);
      assert.equal(actual, message);
    });
  }
  const report = { file, tests: results, passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length };
  console.log(JSON.stringify(report, null, 2));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  if (report.failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
