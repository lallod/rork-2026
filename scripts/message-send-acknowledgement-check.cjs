const assert = require('node:assert/strict');
const fs = require('node:fs');
const { transport, callback } = require('./chat-image-account-safety-check.cjs');
const { fixture, prepare } = require('./chat-outbox-draft-recovery-check.cjs');
const { storyReplyFixture } = require('./lib/story-reply-fixture.cjs');
const results = [];
const sharedId = '33333333-3333-4333-8333-000000000003';
const base = { recipientId: 'peer', text: 'Original', clientMessageId: 'fixed-id' };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function setup(provider, options = {}) {
  const f = transport({ ...options, supabase: provider !== 'api' });
  const payload = { ...base, ...(provider === 'synthetic' ? { recipientIsSynthetic: true } : {}) };
  return { ...f, payload, run: patch => f.send({ ...payload, ...patch }, 'owner', () => f.state.screen) };
}
function change(provider, mutate) {
  return provider === 'api' ? { apiResponse: response => { response.data = mutate(response.data); return response; } }
    : { rpcResponse: row => ({ data: mutate(row), error: null }) };
}
const reject = promise => assert.rejects(promise, /Could not read the saved message/);
async function main() {
  for (const provider of ['supabase', 'synthetic', 'api']) {
    for (const type of ['text', 'image', 'voice', 'gif']) await test(`${provider}: accepts exact ${type} acknowledgement`, async () => {
      const f = setup(provider);
      const row = await f.run({ type, ...(type === 'text' ? {} : { mediaUri: 'https://media.test/item' }) });
      assert.equal(row.id, 'saved'); assert.equal(row.senderId, 'owner'); assert.equal(row.recipientId, 'peer');
      assert.equal(row.text, base.text); assert.equal(row.type, type);
      assert.equal(f.state.calls.filter(x => ['rpc', '/api/messages/send'].includes(x.name)).length, 1);
    });
    for (const value of [null, undefined, false, 'saved', 1, {}, [], [{ id: 'saved' }]]) await test(`${provider}: rejects incomplete shape ${JSON.stringify(value)}`, async () => {
      await reject(setup(provider, change(provider, () => value)).run());
    });
    const names = provider === 'supabase'
      ? { sender: 'sender_id', text: 'body', type: 'message_type', date: 'created_at', media: 'media_uri', shared: 'shared_entity_id' }
      : { sender: 'senderId', text: 'text', type: 'type', date: 'createdAt', media: 'mediaUri', shared: provider === 'synthetic' ? 'sharedEntityId' : 'sharedPostId' };
    for (const [key, value] of [
      ['id', ''], ['id', ' saved '], ['id', 7], [names.sender, 'other'], [names.sender, undefined],
      [names.text, 'different'], [names.text, undefined], [names.text, 1], [names.type, 'voice'], [names.type, undefined],
      [names.date, 'invalid'], [names.date, null], [names.date, 1], [names.media, 'https://media.test/foreign'],
      [names.shared, 'foreign'], ['deleted_at', '2026-09-25T12:00:00Z'], ['clientMessageId', 'other'], ['client_message_id', null],
    ]) await test(`${provider}: rejects ${key}=${String(value)}`, async () => {
      await reject(setup(provider, change(provider, row => ({ ...row, [key]: value }))).run());
    });
    if (provider !== 'supabase') {
      for (const [key, value] of [['recipientId', 'other'], ['recipientId', undefined], ['read', 'false'], ['read', undefined]]) {
        await test(`${provider}: rejects ${key}=${String(value)}`, async () => {
          await reject(setup(provider, change(provider, row => ({ ...row, [key]: value }))).run());
        });
      }
      await test(`${provider}: missing attempt echo follows the provider contract`, async () => {
        const f = setup(provider, change(provider, row => { delete row.clientMessageId; return row; }));
        await reject(f.run());
      });
    }
    for (const kind of ['Service', 'Event', 'Profile', 'Post']) await test(`${provider}: validates shared ${kind}`, async () => {
      const payload = { [`shared${kind}Id`]: sharedId, [`shared${kind}Name`]: 'Preview', [`shared${kind}Image`]: 'https://media.test/preview' };
      const sharing = { shareResponse: [{ type: kind.toLowerCase(), id: sharedId, routeId: sharedId, title: 'Canonical preview',
        image: null, mediaAssetId: null, profilePath: null, isSynthetic: false }] };
      const valid = await setup(provider, sharing).run(payload); assert.equal(valid[`shared${kind}Id`], sharedId);
      const key = provider === 'supabase' ? 'shared_entity_title' : provider === 'synthetic' ? 'sharedEntityTitle' : `shared${kind}Name`;
      await reject(setup(provider, { ...sharing, ...change(provider, row => ({ ...row, [key]: 'Other preview' })) }).run(payload));
    });
    await test(`${provider}: caller mutation during account lookup cannot retarget the send`, async () => {
      const payload = { ...base, recipientIsSynthetic: provider === 'synthetic' };
      const f = setup(provider, { step: name => {
        if (['session', '/api/auth/me'].includes(name)) Object.assign(payload, { text: 'Changed', recipientId: 'other', clientMessageId: 'new' });
      } });
      const row = await f.send(payload, 'owner'); assert.equal(row.text, base.text); assert.equal(row.recipientId, 'peer');
    });
    for (const phase of ['rpc', '/api/messages/send', 'members'].filter(name => provider === 'api' ? name === '/api/messages/send' : provider === 'synthetic' ? name === 'rpc' : name !== '/api/messages/send')) {
      await test(`${provider}: account roundtrip at ${phase} rejects old acknowledgement`, async () => {
        const f = setup(provider, { step: (name, state, changeAccount) => { if (name === phase) { changeAccount('other'); changeAccount('owner'); } } });
        await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
        if (phase === 'rpc') assert.equal(f.state.calls.some(call => call.name === 'members'), false);
      });
    }
  }
  for (const value of [undefined, null, '', 'wrong-id']) await test(`Supabase requires exact client ID: ${String(value)}`, async () => {
    await reject(setup('supabase', change('supabase', row => ({ ...row, client_message_id: value }))).run());
  });
  for (const key of ['conversation_id', 'shared_entity_meta']) for (const value of [undefined, '', {}, []]) {
    if (key === 'shared_entity_meta' && value && !Array.isArray(value) && typeof value === 'object') continue;
    await test(`Supabase rejects malformed ${key}: ${JSON.stringify(value)}`, async () => {
      await reject(setup('supabase', change('supabase', row => ({ ...row, [key]: value }))).run());
    });
  }
  await test('Supabase accepts exactly one array row', async () => {
    assert.equal((await setup('supabase', change('supabase', row => [row])).run()).id, 'saved');
  });
  await test('Supabase rejects two rows even when first matches', async () => {
    await reject(setup('supabase', change('supabase', row => [row, row])).run());
  });
  for (const transform of [
    () => null, () => [], rows => rows.slice(0, 1), rows => [rows[0], rows[0]],
    rows => [...rows, { conversation_id: 'conversation', user_id: 'third' }],
    rows => rows.map(row => ({ ...row, conversation_id: 'other' })),
    rows => rows.map(row => ({ ...row, user_id: row.user_id === 'peer' ? 'other' : row.user_id })),
  ]) await test(`Supabase rejects unproven recipient: ${transform}`, async () => {
    await reject(setup('supabase', { membersResponse: rows => ({ data: transform(rows), error: null }) }).run());
  });
  await test('Supabase membership read failure leaves delivery unconfirmed', async () => {
    await assert.rejects(setup('supabase', { membersResponse: () => ({ data: null, error: Error('offline') }) }).run(), /offline/);
  });
  await test('Supabase participant lookup uses captured token and exact conversation', async () => {
    const f = setup('supabase'); await f.run();
    const call = f.state.calls.find(call => call.name === 'members');
    assert.equal(call.data.token, 'owner'); assert.equal(call.data.filters.conversation_id, 'conversation');
  });
  for (const provider of ['supabase', 'synthetic']) await test(`${provider}: attachment identity checked before using caller preview`, async () => {
    const payload = { type: 'image', mediaAssetId: 'asset', mediaUri: 'https://media.test/preview' };
    assert.equal((await setup(provider).run(payload)).type, 'image');
    const key = provider === 'supabase' ? 'media_asset_id' : 'mediaAssetId';
    await reject(setup(provider, change(provider, row => ({ ...row, [key]: 'foreign' }))).run(payload));
  });
  await test('Synthetic contract normalizes only SQL spaces, preserving internal/newline text', async () => {
    const row = await setup('synthetic').run({ text: '  First\nSecond  ' }); assert.equal(row.text, 'First\nSecond');
    await reject(setup('synthetic', change('synthetic', row => ({ ...row, text: row.text.trim() }))).run({ text: '\nOriginal\n' }));
  });
  await test('Synthetic rejects mismatched conversation even when recipient matches', async () => {
    await reject(setup('synthetic', change('synthetic', row => ({ ...row, conversationId: 'ai-chat:other' }))).run());
  });
  await test('API rejects ID-only response and mismatched envelope ID', async () => {
    await reject(setup('api', { apiResponse: () => ({ messageId: 'saved' }) }).run());
    await reject(setup('api', { apiResponse: row => ({ ...row, messageId: 'other' }) }).run());
  });
  await test('API rejects null envelope without manufacturing a message', async () => {
    await reject(setup('api', { apiResponse: () => null }).run());
  });
  await test('API sends a generated ID when caller has none', async () => {
    const f = setup('api'); await f.run({ clientMessageId: undefined });
    assert.equal(JSON.parse(f.state.calls.find(call => call.name === '/api/messages/send').data.body).clientMessageId, 'new-id');
  });
  for (const provider of ['supabase', 'synthetic', 'api']) for (const newer of [false, true]) await test(`${provider}: invalid receipt preserves queue ID/draft across restart, newer=${newer}`, async () => {
    const f = fixture(), chat = f.chat();
    let p;
    if (provider === 'synthetic') {
      const draft = f.drafts.createChatDraft(JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']), 'Original'); await draft.start();
      const item = await f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', recipientIsSynthetic: true, text: 'Original' }, await draft.captureSend('Original').persist());
      p = { draft, item };
    } else p = await prepare(f);
    if (newer) { p.draft.setText('Newer text'); await p.draft.flush(); }
    const fail = setup(provider, change(provider, row => ({ ...row, id: 7 })));
    chat.globals.sendLiveMessage = fail.send;
    await callback('retryPendingLiveMessage', chat.globals)();
    const queue = await f.outbox.loadPendingLiveMessages('owner', 'peer');
    assert.equal(queue.length, 1); assert.equal(queue[0].clientMessageId, p.item.clientMessageId); assert.equal(queue[0].confirmed, undefined);
    assert.equal(chat.state.cache.length, 0); assert.equal(p.draft.getSnapshot().text, newer ? 'Newer text' : 'Original');
    const next = fixture(f.memory), c = next.chat(), good = setup(provider);
    c.globals.sendLiveMessage = good.send; await callback('retryPendingLiveMessage', c.globals)();
    assert.equal((await next.outbox.loadPendingLiveMessages('owner', 'peer')).length, 0);
    const writes = good.state.calls.filter(call => ['rpc', '/api/messages/send'].includes(call.name)); assert.equal(writes.length, 1);
    const actualId = provider === 'api' ? JSON.parse(writes[0].data.body).clientMessageId
      : provider === 'synthetic' ? writes[0].data.args.client_message_id_value : writes[0].data.args.message_client_id;
    assert.equal(actualId, p.item.clientMessageId);
    const saved = [...next.memory.entries()].find(([key]) => key.startsWith('kurdlove:chat-draft:v1:'));
    assert.equal(JSON.parse(saved[1]).text, newer ? 'Newer text' : '');
  });
  for (const synthetic of [false, true]) await test(`Story reply cannot finalize an invalid receipt, synthetic=${synthetic}`, async () => {
    const f = storyReplyFixture(), draft = await f.draft();
    f.state.transport = setup(synthetic ? 'synthetic' : 'supabase', change(synthetic ? 'synthetic' : 'supabase', row => ({ ...row, id: 7 }))).send;
    await reject(f.send(draft, { synthetic }));
    assert.equal(draft.model.getSnapshot().text, 'Original');
    const queue = await f.outbox.loadPendingLiveMessages('owner', 'peer'); assert.equal(queue.length, 1); assert.equal(queue[0].confirmed, undefined);
    f.state.transport = setup(synthetic ? 'synthetic' : 'supabase').send;
    await f.send(draft, { synthetic }); assert.equal(draft.model.getSnapshot().text, '');
    assert.equal(f.state.sends[0].clientMessageId, f.state.sends[1].clientMessageId);
  });
  // Staging activation remains separate from these local source/contract checks.
  await test('AI send migration returns the attempt and source identity without a no-op update', () => {
    const sql = fs.readFileSync('supabase/migrations/202609250002_synthetic_message_send_receipts.sql', 'utf8');
    const send = sql.split('create or replace function public.send_beta_synthetic_profile_message(')[1].split('$$;')[0];
    assert.ok(send.includes('is distinct from row')); assert.ok(send.includes('do nothing'));
    assert.ok(send.includes("'clientMessageId', saved_message.client_message_id"));
    assert.ok(send.includes("'sourceActivityId', saved_message.source_activity_id"));
  });
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
