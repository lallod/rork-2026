const assert = require('node:assert/strict');
const path = require('node:path');
const { QueryClient } = require(path.resolve(__dirname, '../rork-2026-main/expo/node_modules/@tanstack/react-query'));
const { screen, callback } = require('./chat-image-account-safety-check.cjs');
const { localSendFixture } = require('./lib/local-send-fixture.cjs');
const createLocalSendAttempts = () => localSendFixture().attempts;
const row = (id, text = 'Message', extra = {}) => ({ id, text, timestamp: '12:00', type: 'text', senderId: 'me', read: false, ...extra });
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Retry retains original identity/time and snapshots caller values', async () => {
    const attempts = createLocalSendAttempts(), source = row('one');
    const pending = attempts.prepare('owner', 'peer', source); source.text = 'changed';
    const first = await pending;
    const retry = await attempts.prepare('owner', 'peer', row('two', 'Message', { timestamp: '13:00' }));
    assert.equal(retry.id, 'one'); assert.equal(retry.timestamp, '12:00'); assert.equal(retry.text, 'Message');
    // Hydration returns JSON records from the isolated fixture realm.
    assert.deepEqual(JSON.parse(JSON.stringify(retry)), JSON.parse(JSON.stringify(first)));
  });
  for (const [name, owner, peer, change] of [
    ['owner', 'other', 'peer', {}], ['recipient', 'owner', 'other', {}],
    ['text', 'owner', 'peer', { text: 'Different' }], ['type', 'owner', 'peer', { type: 'voice' }],
    ['media', 'owner', 'peer', { mediaUri: 'file:///other' }], ['share', 'owner', 'peer', { sharedEventId: 'event' }],
  ]) await test(`Different ${name} does not reuse identity`, async () => {
    const attempts = createLocalSendAttempts(); await attempts.prepare('owner', 'peer', row('one'));
    assert.equal((await attempts.prepare(owner, peer, row('two', 'Message', change))).id, 'two');
  });
  await test('Property order and undefined optional fields do not change operation', async () => {
    const attempts = createLocalSendAttempts(); await attempts.prepare('owner', 'peer', row('one'));
    const candidate = Object.fromEntries(Object.entries(row('two', 'Message', { mediaUri: undefined })).reverse());
    assert.equal((await attempts.prepare('owner', 'peer', candidate)).id, 'one');
  });
  await test('Acknowledgement releases only its owner/recipient/ID', async () => {
    const attempts = createLocalSendAttempts(); await attempts.prepare('owner', 'peer', row('one'));
    for (const args of [['other', 'peer', 'one'], ['owner', 'other', 'one'], ['owner', 'peer', 'wrong']]) await attempts.complete(...args);
    assert.equal((await attempts.prepare('owner', 'peer', row('two'))).id, 'one');
    await attempts.complete('owner', 'peer', 'one');
    assert.equal((await attempts.prepare('owner', 'peer', row('three'))).id, 'three');
  });
  await test('Capacity preserves pending identities and still allows their retries', async () => {
    const attempts = createLocalSendAttempts();
    for (let i = 0; i < 50; i++) await attempts.prepare('owner', 'peer', row(`id-${i}`, `Text ${i}`));
    await assert.rejects(attempts.prepare('owner', 'peer', row('extra')), /Too many/);
    assert.equal((await attempts.prepare('owner', 'peer', row('new', 'Text 0'))).id, 'id-0');
    await attempts.complete('owner', 'peer', 'id-0');
    assert.equal((await attempts.prepare('owner', 'peer', row('extra'))).id, 'extra');
  });
  for (const kind of ['text', 'image', 'voice']) await test(`${kind}: ambiguous local write retry keeps same ID and avoids cache duplicates`, async () => {
    const f = screen({ live: false }), cache = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = ['owner', 'peer'], persisted = new Map(), ids = []; let next = 0, calls = 0, clears = 0;
    Object.assign(f.globals, {
      queryClient: cache, inputText: 'Message', isSendingMessage: false, sendPending: { current: false },
      setIsSendingMessage() {}, setInputText() { clears++; }, clearSentComposerContext() {}, sendScale: {}, USE_NATIVE_DRIVER: false,
      Animated: { sequence: () => ({ start() {} }), timing() {} },
      createLocalMessage: (text, type, shared, mediaUri) => row(`id-${++next}`, text, { type, mediaUri, ...shared }),
      appendLocalChatMessage: async (owner, peer, message) => {
        ids.push(message.id); persisted.set(message.id, { ...message });
        if (++calls === 1) throw Error('acknowledgement lost');
      },
    });
    const run = kind === 'text' ? callback('handleSend', f.globals) : () => callback('appendDraftAttachment', f.globals)(kind, 'Message', 'file:///media');
    await run(); assert.equal(clears, 0);
    cache.setQueryData(key, [...persisted.values()]);
    await run(); assert.equal(ids[0], ids[1]); assert.equal(persisted.size, 1); assert.equal(cache.getQueryData(key).length, 1);
    await run(); assert.notEqual(ids[2], ids[1]); assert.equal(persisted.size, 2); cache.clear();
  });
  for (const kind of ['text', 'image', 'voice']) await test(`${kind}: exhausted attempts leaves composer intact`, async () => {
    const f = screen({ live: false });
    for (let i = 0; i < 50; i++) await f.globals.localSendAttempts.current.prepare('owner', 'peer', row(`id-${i}`, `Text ${i}`));
    Object.assign(f.globals, { inputText: 'Message', isSendingMessage: false, sendPending: { current: false }, setIsSendingMessage() {},
      setInputText() { throw Error('Cleared draft'); }, clearSentComposerContext() {}, sendScale: {}, USE_NATIVE_DRIVER: false,
      Animated: { sequence: () => ({ start() {} }), timing() {} }, createLocalMessage: () => row('extra'),
    });
    if (kind === 'text') await callback('handleSend', f.globals)(); else assert.equal(await callback('appendDraftAttachment', f.globals)(kind, 'Message'), false);
    assert.equal(f.state.calls.includes('local'), false); assert.equal(f.state.notices.length, 1);
  });
  for (const [name, text, consumed, nextContext, expectedText, resets] of [
    ['untouched seed translates', 'Seed', false, 'same', 'Translated', 0],
    ['custom typing survives language change', 'My own words', false, 'same', 'My own words', 0],
    ['sent draft stays empty', '', true, 'same', '', 0],
    ['consumed context never revives', 'Seed', true, 'same', 'Seed', 0],
    ['edited text survives changed share context', 'My own words', false, 'next', 'My own words', 1],
    ['untouched new context updates seed', 'Seed', false, 'next', 'Translated', 1],
    ['manually cleared seed stays empty', '', false, 'same', '', 0],
  ]) await test(name, () => {
    let current = text, resetCount = 0;
    const globals = { composerSeedRef: { current: { context: 'same', text: 'Seed' } }, composerContextKey: nextContext,
      initialDraft: 'Seed', t: value => value, hasConsumedComposerContext: consumed, localizeKnownSystemDraft: () => 'Translated',
      syncDraftSeed: next => { if (current === 'Seed') current = next; }, setHasConsumedComposerContext: () => resetCount++,
      setChatNotice() {}, setActiveCall() {}, setShowChatActions() {},
    };
    callback('syncComposerSeed', globals)();
    assert.equal(current, expectedText); assert.equal(resetCount, resets);
    callback('syncComposerSeed', globals)(); assert.equal(current, expectedText);
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ scope: 'Actual composer/send callbacks and QueryClient with persistent local attempt storage.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
