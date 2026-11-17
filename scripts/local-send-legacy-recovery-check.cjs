const assert = require('node:assert/strict');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
// Unbound payload recovery is scoped to v2; projectless v1 quarantine has its own checks.
const { attemptKey, threadKey } = require('./lib/local-message-storage-fixture.cjs');
const key = attemptKey();
const row = (id = 'old', extra = {}) => ({ id, text: 'Earlier message', type: 'text', read: false, senderId: 'me', timestamp: '12:00', ...extra });
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function prepared(extra = {}) {
  const f = localSendFixture();
  const message = row('old', extra);
  f.memory.set(key, JSON.stringify({ version: 1, owner: 'owner', recipient: 'peer', messages: [message] }));
  return { ...f, message };
}
const deliver = f => message => f.threads.appendLocalChatMessage('owner', 'peer', message);
const retry = f => f.attempts.retryUnbound('owner', 'peer', f.message, deliver(f), () => true);
async function main() {
  for (const stored of [false, true]) await test(`Reviewed old message resumes the original ID; stored=${stored}`, async () => {
    const f = await prepared();
    if (stored) await deliver(f)(f.message);
    const before = f.memory.get(key); const pending = await f.attempts.loadUnbound('owner', 'peer');
    assert.equal(pending[0].id, 'old'); assert.equal(f.memory.get(key), before);
    assert.equal(await retry(f), true);
    const rows = await f.threads.fetchLocalChatMessages('owner', 'peer'); assert.equal(rows.length, 1); assert.equal(rows[0].id, 'old');
    assert.equal((await f.attempts.loadUnbound('owner', 'peer')).length, 0);
  });
  await test('Current draft bytes remain unchanged even with identical text', async () => {
    const f = await prepared(), scope = JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']);
    const draft = f.drafts.createChatDraft(scope); await draft.start(); draft.setText(f.message.text); await draft.flush();
    const draftKey = 'kurdlove:chat-draft:v1:' + scope, before = f.memory.get(draftKey);
    await retry(f); assert.equal(f.memory.get(draftKey), before); assert.equal(draft.getSnapshot().text, f.message.text);
    const binding = await draft.captureSend(f.message.text).persist();
    assert.equal((await f.attempts.prepare('owner', 'peer', row('new'), binding)).id, 'new');
  });
  await test('Listing does not expose mutable references or send anything', async () => {
    const f = await prepared(); const rows = await f.attempts.loadUnbound('owner', 'peer'); rows[0].text = 'Changed';
    assert.equal((await f.attempts.loadUnbound('owner', 'peer'))[0].text, 'Earlier message');
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
  });
  await test('Bound attempts do not appear in legacy recovery or accept its retry API', async () => {
    const f = localSendFixture(), message = row();
    await f.attempts.prepare('owner', 'peer', message, { scope: JSON.stringify(['local', 'owner', 'peer', 'plain', 'https://fixture.invalid']), generation: 'one' });
    assert.equal((await f.attempts.loadUnbound('owner', 'peer')).length, 0);
    await assert.rejects(f.attempts.retryUnbound('owner', 'peer', message, () => { throw Error('must not send'); }, () => true), /Nothing was deleted/);
  });
  for (const field of ['text', 'timestamp', 'mediaUri', 'senderId']) await test(`Changed reviewed payload is refused: ${field}`, async () => {
    const f = await prepared(), expected = { ...f.message, [field]: 'changed' }, before = f.memory.get(key);
    await assert.rejects(f.attempts.retryUnbound('owner', 'peer', expected, () => { throw Error('must not send'); }, () => true), /Nothing was deleted/);
    assert.equal(f.memory.get(key), before);
  });
  await test('A received message cannot be retried as an outgoing legacy message', async () => {
    const f = await prepared({ senderId: 'someone-else' }); await assert.rejects(retry(f), /Nothing was deleted/);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
  });
  for (const phase of ['write', 'ack']) await test(`Message storage ${phase} failure retains the ID for restart`, async () => {
    const f = await prepared();
    f.state.hook = (step, path) => { if (step === phase && path === threadKey) throw Error('disk'); };
    await assert.rejects(retry(f));
    const next = { ...localSendFixture(f.memory), message: f.message }; await retry(next);
    assert.equal((await next.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  for (const phase of ['write', 'ack']) await test(`Receipt ${phase} failure recovers without duplicate delivery`, async () => {
    const f = await prepared();
    f.state.hook = (step, path, value) => { if (step === phase && path === key && JSON.parse(value).messages.length) throw Error('disk'); };
    if (phase === 'write') await assert.rejects(retry(f)); else assert.equal(await retry(f), true);
    const next = { ...localSendFixture(f.memory), message: f.message }; await retry(next);
    assert.equal((await next.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  await test('Cleanup failure retains confirmation and subsequent recovery does not call transport', async () => {
    const f = await prepared();
    f.state.hook = (phase, path, value) => { if (phase === 'write' && path === key && !JSON.parse(value).messages.length) throw Error('disk'); };
    await assert.rejects(retry(f)); assert.equal(JSON.parse(f.memory.get(key)).receipts[0].confirmed, true);
    const next = localSendFixture(f.memory);
    assert.equal(await next.attempts.retryUnbound('owner', 'peer', f.message, () => { throw Error('duplicate delivery'); }, () => true), true);
  });
  await test('Repeat presses in one runtime deliver once', async () => {
    const f = await prepared(); let count = 0;
    await Promise.all(Array.from({ length: 12 }, () => f.api.createLocalSendAttempts().retryUnbound('owner', 'peer', f.message, async msg => { count++; await deliver(f)(msg); }, () => true)));
    assert.equal(count, 1);
  });
  await test('Recovering one item leaves other pending messages untouched', async () => {
    const f = await prepared(); await f.attempts.prepare('owner', 'peer', row('second', { text: 'Second' }));
    await retry(f); const left = await f.attempts.loadUnbound('owner', 'peer'); assert.equal(left.length, 1); assert.equal(left[0].id, 'second');
  });
  await test('Stale recovery does not read, write or deliver', async () => {
    const f = await prepared(); f.state.hook = () => { throw Error('must not access storage'); };
    assert.equal(await f.attempts.retryUnbound('owner', 'peer', f.message, () => { throw Error('send'); }, () => false), false);
  });
  await test('Departure while reading does not deliver', async () => {
    const f = await prepared(); let current = true;
    f.state.hook = phase => { if (phase === 'read') current = false; };
    assert.equal(await f.attempts.retryUnbound('owner', 'peer', f.message, () => { throw Error('send'); }, () => current), false);
  });
  await test('Departure after delivery keeps a stable pending record for later reconciliation', async () => {
    const f = await prepared(); let current = true;
    assert.equal(await f.attempts.retryUnbound('owner', 'peer', f.message, async msg => { await deliver(f)(msg); current = false; }, () => current), false);
    await retry({ ...localSendFixture(f.memory), message: f.message });
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
  });
  for (const raw of ['{broken', 'null', JSON.stringify({ version: 1, owner: 'other', recipient: 'peer', messages: [row()] })]) await test(`Unreadable legacy data is preserved: ${raw}`, async () => {
    const f = await prepared(); f.memory.set(key, raw);
    await assert.rejects(f.attempts.loadUnbound('owner', 'peer')); await assert.rejects(retry(f)); assert.equal(f.memory.get(key), raw);
  });
  await test('An ID collision in the thread preserves both records for explicit resolution', async () => {
    const f = await prepared(); await deliver(f)(row('old', { text: 'Different stored content' }));
    await assert.rejects(retry(f), /Nothing was deleted/);
    assert.equal((await f.attempts.loadUnbound('owner', 'peer')).length, 1);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer'))[0].text, 'Different stored content');
  });
  for (const type of ['image', 'voice']) await test(`Legacy ${type} resumes without replacing its media URI`, async () => {
    const f = await prepared({ type, mediaUri: 'file:///original' }); await retry(f);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer'))[0].mediaUri, 'file:///original');
  });
  function uiFixture(f) {
    const ui = screen({ live: false });
    Object.assign(ui.globals, {
      localRecoveryQuery: { data: [f.message], isError: false }, localSendAttempts: { current: f.attempts },
      setRecoveringLocalMessage: value => ui.state.busy.push(value),
      appendLocalChatMessage: (...args) => f.threads.appendLocalChatMessage(...args),
      fetchLocalEvents: async () => [{ id: 'event', status: 'published' }], fetchLocalEventVisibilityState: async () => ({}),
      getPublicEvents: (events, visibility) => events.filter(event => (visibility[event.id]?.status ?? event.status) === 'published'),
    });
    return ui;
  }
  await test('Actual UI recovery preserves composer and refreshes local data', async () => {
    const f = await prepared(), ui = uiFixture(f);
    ui.globals.setInputText = () => { throw Error('changed draft'); }; ui.globals.captureDraftSend = () => { throw Error('captured draft'); };
    await callback('retrySavedLocalMessage', ui.globals)();
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 1);
    assert.deepEqual(ui.state.busy, [true, false]); assert.equal(ui.state.notices.length, 1);
    assert.equal(ui.state.calls.filter(call => call === 'invalidate').length, 3);
  });
  for (const blocked of ['live', 'missing', 'read-error', 'stale', 'sending', 'recovering']) await test(`Actual UI guard ${blocked}`, async () => {
    const f = await prepared(), ui = uiFixture(f);
    ui.globals.isLiveMode = blocked === 'live'; ui.state.current = blocked !== 'stale';
    ui.globals.localRecoveryQuery.isError = blocked === 'read-error'; if (blocked === 'missing') ui.globals.localRecoveryQuery.data = [];
    ui.globals.sendPending.current = blocked === 'sending'; ui.globals.retryingOutboxRef.current = blocked === 'recovering';
    await callback('retrySavedLocalMessage', ui.globals)(); assert.equal(ui.state.busy.length, 0);
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, 0);
  });
  for (const state of ['published', 'hidden', 'read-failure', 'departure']) await test(`Retry checks the saved event's current visibility: ${state}`, async () => {
    const f = await prepared({ sharedEventId: 'event' }), ui = uiFixture(f);
    ui.globals.fetchLocalEventVisibilityState = async () => {
      if (state === 'read-failure') throw Error('visibility unavailable');
      if (state === 'departure') ui.state.current = false;
      return state === 'hidden' ? { event: { status: 'hidden' } } : {};
    };
    await callback('retrySavedLocalMessage', ui.globals)();
    assert.equal((await f.threads.fetchLocalChatMessages('owner', 'peer')).length, state === 'published' ? 1 : 0);
    assert.equal((await f.attempts.loadUnbound('owner', 'peer')).length, state === 'published' ? 0 : 1);
  });
  const failures = results.filter(item => item.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual legacy journal, thread storage and recovery callback; injected storage only, no native/live acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
