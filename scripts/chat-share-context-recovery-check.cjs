const assert = require('node:assert/strict');
const { fixture, prepare } = require('./chat-outbox-draft-recovery-check.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { callback } = require('./chat-image-account-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const context = loadSource(root + 'lib/messages/chatComposerContext.ts');
const parts = ['Original', 'peer', undefined, undefined, undefined, undefined, 'post'];
const scope = id => JSON.stringify(['live', 'owner', 'peer', context.chatComposerContextKey(parts, id), 'https://fixture.invalid']);
const key = target => 'kurdlove:chat-draft:v1:' + target;
const record = (f, target) => JSON.parse(f.memory.get(key(target)));
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function reopen(f, target) { const draft = f.drafts.createChatDraft(target, 'Original'); await draft.start(); return draft; }
async function main() {
  await test('Successful text send persists consumed context and does not restore its prompt', async () => {
    const f = fixture(), target = scope('first'), p = await prepare(f, target); await p.finish();
    const draft = await reopen(fixture(f.memory), target);
    assert.equal(draft.getSnapshot().text, ''); assert.equal(draft.getSnapshot().contextConsumed, true);
  });
  await test('A new share of the same content is a different context; legacy scopes keep their exact key', async () => {
    assert.equal(context.chatComposerContextKey(parts), JSON.stringify(parts));
    const f = fixture(), p = await prepare(f, scope('first')); await p.finish();
    const next = await reopen(f, scope('second')); assert.equal(next.getSnapshot().contextConsumed, false); assert.equal(next.getSnapshot().text, 'Original');
  });
  for (const platform of ['web', 'ios', 'android']) await test(`Navigation assigns one fresh intent per explicit share on ${platform}`, () => {
    const routes = []; let id = 0;
    const api = loadSource(root + 'lib/routing/chat.ts', { imports: {
      'expo-router': { router: { push: route => routes.push(route), replace: route => routes.push(route) } },
      'react-native': { Platform: { OS: platform } }, 'expo-crypto': { randomUUID: () => `intent-${++id}` },
      '@/lib/routing/params': loadSource(root + 'lib/routing/params.ts'), '@/lib/messages/chatComposerContext': context,
    } });
    const params = { userId: 'peer', sharedPostId: 'post', draftMessage: 'Original' };
    api.openChat(params); api.openChat(params, { replace: true }); api.openChat({ userId: 'peer' });
    assert.match(routes[0], /shareIntentId=intent-1/); assert.match(routes[1], /shareIntentId=intent-2/);
    assert.doesNotMatch(routes[2], /shareIntentId/); assert.equal(params.shareIntentId, undefined);
    assert.equal(routes[0].startsWith('/messages/chat?'), true);
  });
  for (const field of context.ONE_TIME_CHAT_PARAM_KEYS) await test(`Context detector covers ${field}`, () => {
    assert.equal(context.hasChatComposerContext({ userId: 'peer', [field]: 'value' }), true);
  });
  await test('New typing during send remains durable but does not repeat the shared item', async () => {
    const f = fixture(), target = scope('first'), p = await prepare(f, target);
    p.draft.setText('New text'); await p.finish();
    const next = await reopen(fixture(f.memory), target); assert.equal(next.getSnapshot().text, 'New text'); assert.equal(next.getSnapshot().contextConsumed, true);
    next.setText('Another message'); await next.flush(); assert.equal(record(f, target).contextConsumed, true);
  });
  await test('Automatic acknowledgement consumes context even when a newer generation is stored', async () => {
    const f = fixture(), target = scope('first'), p = await prepare(f, target);
    p.draft.setText('New text'); await p.draft.flush(); const generation = record(f, target).generation;
    await fixture(f.memory).chat().retry(); const next = await reopen(fixture(f.memory), target);
    assert.equal(next.getSnapshot().contextConsumed, true); assert.equal(next.getSnapshot().text, 'New text'); assert.equal(record(f, target).generation, generation);
  });
  await test('Failed context persistence does not change the payload of a manual retry', async () => {
    const f = fixture(), target = scope('first'), p = await prepare(f, target);
    f.state.hook = (phase, name) => { if (phase === 'write' && name === key(target)) throw Error('disk'); };
    await assert.rejects(p.finish()); assert.equal(p.draft.getSnapshot().contextConsumed, false); assert.equal(p.draft.getSnapshot().text, 'Original');
    f.state.hook = null; await p.draft.retry(); assert.equal(p.draft.getSnapshot().contextConsumed, true); assert.equal(p.draft.getSnapshot().text, '');
  });
  for (const newer of [false, true]) await test(`Image/voice context receipt preserves composer text, newer=${newer}`, async () => {
    const f = fixture(), target = scope('first'), draft = await reopen(f, target);
    const finish = draft.captureSend('', true), binding = await finish.persist();
    assert.equal(binding.preserveText, true);
    if (newer) { draft.setText('New text'); await draft.flush(); }
    await f.drafts.finalizeChatDraft(binding);
    const next = await reopen(fixture(f.memory), target); assert.equal(next.getSnapshot().text, newer ? 'New text' : 'Original'); assert.equal(next.getSnapshot().contextConsumed, true);
  });
  await test('A context-only receipt is persisted in the outbox and honored after restart', async () => {
    const f = fixture(), target = scope('first'), draft = await reopen(f, target);
    const binding = await draft.captureSend('', true).persist();
    const item = await f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Image', type: 'image' }, binding);
    assert.equal(item.draft.preserveText, true); await fixture(f.memory).chat().retry();
    const next = await reopen(fixture(f.memory), target); assert.equal(next.getSnapshot().text, 'Original'); assert.equal(next.getSnapshot().contextConsumed, true);
  });
  await test('Malformed context metadata cannot silently reactivate a share', async () => {
    const f = fixture(), target = scope('first');
    const raw = JSON.stringify({ version: 1, scope: target, text: 'Original', contextConsumed: 'true' }); f.memory.set(key(target), raw);
    const next = await reopen(f, target); assert.equal(next.getSnapshot().ready, false); assert.equal(f.memory.get(key(target)), raw);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`Successful sending leaves the draft address stable on ${platform}`, () => {
    const effects = [];
    callback('clearSentComposerContext', { hasOneTimeComposerContext: true, setHasConsumedComposerContext: value => effects.push(value),
      Platform: { OS: platform }, router: { replace() { throw Error('Orphaned draft'); } }, window: { history: { replaceState() { throw Error('Orphaned draft'); } } } })(false);
    assert.deepEqual(effects, [true]);
  });
  await test('Persisted consumption suppresses all four outbound entity types in the actual component', () => {
    const { node, source } = variableInitializer(root + 'app/(tabs)/messages/chat.tsx', 'outboundSharedContext');
    const common = { hasConsumedComposerContext: true, canShowSharedEvent: true, canShowSharedProfile: true, sharedId: 'service', sharedEventId: 'event', sharedPostId: 'post', sharedProfileId: 'profile' };
    for (const kind of ['Service', 'Event', 'Post', 'Profile']) { common[`resolvedShared${kind}Name`] = 'name'; common[`resolvedShared${kind}Image`] = 'image'; }
    const make = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'context.ts', { globals: common });
    assert.ok(Object.values(make()).every(value => value === undefined));
  });
  for (const type of ['image', 'voice']) await test(`Actual ${type} send stores context before releasing the confirmed attempt`, async () => {
    const f = fixture(), target = scope(type), draft = await reopen(f, target), c = f.chat();
    const shared = { sharedPostId: 'post' };
    Object.assign(c.globals, { hasOneTimeComposerContext: true, hasConsumedComposerContext: false,
      captureContextSend: () => draft.captureSend('', true), outboundSharedContext: shared,
      eventSendScopeRef: { current: { blocked: false, context: shared } }, clearSentComposerContext() {} });
    assert.equal(await callback('appendDraftAttachment', c.globals)(type, type), true);
    assert.equal(record(f, target).contextConsumed, true); assert.equal(record(f, target).text, 'Original');
    assert.equal(c.globals.sendPending.current, false);
  });
  await test('Attachment cannot race an ongoing manual send or recovery', async () => {
    for (const ref of ['sendPending', 'retryingOutboxRef']) {
      const f = fixture(), c = f.chat(); c.globals[ref].current = true;
      assert.equal(await callback('appendDraftAttachment', c.globals)('image', 'Image'), false); assert.equal(f.state.sends.length, 0);
    }
  });
  await test('Failed attachment context write retains receipt and restart does not erase typed text', async () => {
    const f = fixture(), target = scope('failed-image'), draft = await reopen(f, target), c = f.chat();
    const shared = { sharedPostId: 'post' };
    Object.assign(c.globals, { hasOneTimeComposerContext: true, hasConsumedComposerContext: false,
      captureContextSend: () => draft.captureSend('', true), outboundSharedContext: shared,
      eventSendScopeRef: { current: { blocked: false, context: shared } }, clearSentComposerContext() {} });
    f.state.hook = (phase, name, raw) => { if (phase === 'write' && name === key(target) && JSON.parse(raw).contextConsumed) throw Error('disk'); };
    assert.equal(await callback('appendDraftAttachment', c.globals)('image', 'Image'), false);
    assert.equal(draft.getSnapshot().contextConsumed, false); assert.equal(draft.getSnapshot().text, 'Original');
    const queued = JSON.parse(f.memory.get('kurdlove:message-outbox:v3:' + JSON.stringify(['https://fixture.invalid', 'owner', 'peer']))).items[0];
    assert.equal(queued.confirmed, true); assert.equal(queued.draft.preserveText, true);
    const next = fixture(f.memory); await next.chat().retry();
    assert.equal(next.state.sends.length, 0); const restored = await reopen(next, target);
    assert.equal(restored.getSnapshot().text, 'Original'); assert.equal(restored.getSnapshot().contextConsumed, true);
  });
  await test('Context-only receipt and text receipt cannot reuse the same pending identity', async () => {
    const f = fixture(), target = scope('first'), draft = await reopen(f, target), payload = { recipientId: 'peer', text: 'Original' };
    const text = await draft.captureSend('Original').persist(), attachment = await draft.captureSend('', true).persist();
    const a = await f.outbox.preparePendingLiveMessage('owner', payload, text), b = await f.outbox.preparePendingLiveMessage('owner', payload, attachment);
    assert.notEqual(a.clientMessageId, b.clientMessageId);
  });
  await test('Deleted account cannot consume or recreate retained context', async () => {
    const f = fixture(), target = scope('first'), draft = await reopen(f, target), finish = draft.captureSend('', true);
    const binding = await finish.persist(); await f.drafts.captureChatDraftDeletion('owner')();
    await assert.rejects(f.drafts.finalizeChatDraft(binding), /unavailable/); assert.equal(f.memory.has(key(target)), false);
  });
  await test('Repeated context acknowledgement does not clear a later message', async () => {
    const f = fixture(), target = scope('first'), draft = await reopen(f, target), stop = draft.subscribe(() => {});
    const binding = await draft.captureSend('', true).persist(); await f.drafts.finalizeChatDraft(binding);
    draft.setText('Later'); await draft.flush(); await f.drafts.finalizeChatDraft(binding);
    assert.equal(draft.getSnapshot().text, 'Later'); assert.equal(record(f, target).text, 'Later'); assert.equal(record(f, target).contextConsumed, true); stop();
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ scope: 'Actual context, routing, draft, outbox and screen callbacks with isolated transport/storage. No live account or native acceptance.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
