const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture } = require('./message-history-account-check.cjs');
const root = 'rork-2026-main/expo/';
const userIds = loadSource(root + 'lib/api/userIds.ts');
const history = loadSource(root + 'lib/messages/messageHistory.ts', { imports: { '@/lib/api/userIds': userIds } });
const results = [];
const error = /Could not load messages/;
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (failure) { results.push({ name, status: 'FAIL', detail: failure.stack }); }
}
const time = '2026-09-25T12:00:00Z';
const examples = {
  supabase: { id: 'a', conversation_id: 'conversation', sender_id: 'owner', body: 'Hello', created_at: time, message_type: 'text' },
  synthetic: { id: 'a', conversationId: 'ai-chat:peer', senderId: 'owner', recipientId: 'peer', text: 'Hello', createdAt: time, type: 'text', read: true },
  api: { id: 'a', senderId: 'peer', recipientId: 'owner', text: 'Hello', createdAt: time, type: 'text', read: false },
};
const readers = {
  supabase: rows => history.requireSupabaseHistoryRows(rows, 'owner', 'peer', 'conversation', 200),
  synthetic: rows => history.requireSyntheticHistoryRows(rows, 'owner', 'peer', 200),
  api: rows => history.requireApiHistoryRows(rows, 'owner', 'peer', 200),
};
async function main() {
  for (const kind of Object.keys(readers)) {
    const read = readers[kind], row = examples[kind], raw = kind === 'supabase';
    for (const [label, value] of Object.entries({ null: null, object: {}, string: '[]', sparse: Array(1), overflow: Array(201).fill(row) })) {
      await test(`${kind} rejects ${label} list`, () => assert.throws(() => read(value), error));
    }
    await test(`${kind} accepts an empty list`, () => assert.equal(read([]).length, 0));
    const changes = {
      'missing id': { id: undefined }, 'blank id': { id: '' }, 'padded id': { id: ' a' },
      'non-string text': { [raw ? 'body' : 'text']: {} },
      'missing text': { [raw ? 'body' : 'text']: undefined },
      'invalid date': { [raw ? 'created_at' : 'createdAt']: 'yesterday' },
      'numeric date': { [raw ? 'created_at' : 'createdAt']: 123 },
      'missing type': { [raw ? 'message_type' : 'type']: undefined },
      'unknown type': { [raw ? 'message_type' : 'type']: 'video' },
      'deleted row': { deleted_at: time },
      'deleted camel row': { deletedAt: time },
      'foreign sender': { [raw ? 'sender_id' : 'senderId']: 'stranger' },
      'bad media': { [raw ? 'media_uri' : 'mediaUri']: {} },
      'padded client id': { [raw ? 'client_message_id' : 'clientMessageId']: ' attempt ' },
      ...(kind === 'api' ? {
        'foreign target': { recipientId: 'stranger' }, 'nonboolean read': { read: 1 },
        'placeholder sender': { senderId: 'me' }, 'prefixed placeholder': { senderId: 'api-person-self' },
        'orphan preview': { sharedEventName: 'Event' }, 'invalid share id': { sharedPostId: '' },
        'multiple shares': { sharedEventId: 'event', sharedPostId: 'post' },
      } : {
        'wrong conversation': { [raw ? 'conversation_id' : 'conversationId']: 'another' },
        'orphan preview': { [raw ? 'shared_entity_title' : 'sharedEntityTitle']: 'Event' },
        'unknown share': { [raw ? 'shared_entity_type' : 'sharedEntityType']: 'unknown', [raw ? 'shared_entity_id' : 'sharedEntityId']: 'entity' },
        'share without id': { [raw ? 'shared_entity_type' : 'sharedEntityType']: 'post' },
        'invalid metadata': { [raw ? 'shared_entity_meta' : 'sharedEntityMeta']: [] },
      }),
      ...(kind === 'synthetic' ? { 'wrong recipient': { recipientId: 'stranger' }, 'unread synthetic': { read: false } } : {}),
    };
    for (const [label, patch] of Object.entries(changes)) await test(`${kind} rejects ${label}`, () => assert.throws(() => read([{ ...row, ...patch }]), error));
    await test(`${kind} rejects identical duplicate rows`, () => assert.throws(() => read([row, { ...row }]), error));
    await test(`${kind} sorts copied rows with stable tie break`, () => {
      const input = Object.freeze([Object.freeze({ ...row, id: 'z' }), Object.freeze({ ...row, id: 'b', [raw ? 'created_at' : 'createdAt']: '2026-09-24T12:00:00Z' }), Object.freeze(row)]);
      assert.deepEqual(Array.from(read(input), item => item.id), ['b', 'a', 'z']);
      assert.deepEqual(input.map(item => item.id), ['z', 'b', 'a']);
      assert.notEqual(read([row])[0], row);
    });
    for (const type of ['text', 'image', 'voice', 'gif']) await test(`${kind} accepts ${type}`, () => assert.equal(read([{ ...row, [raw ? 'message_type' : 'type']: type }]).length, 1));
    for (const share of ['service', 'event', 'profile', 'post']) await test(`${kind} accepts ${share} preview`, () => {
      const fields = kind === 'api' ? { [`shared${share[0].toUpperCase() + share.slice(1)}Id`]: 'entity' }
        : raw ? { shared_entity_type: share, shared_entity_id: 'entity', shared_entity_title: '', shared_entity_meta: {} }
          : { sharedEntityType: share, sharedEntityId: 'entity', sharedEntityTitle: '', sharedEntityMeta: {} };
      assert.equal(read([{ ...row, ...fields }]).length, 1);
    });
  }
  await test('Synthetic RPC envelopes and bare rows agree', () => assert.deepEqual(readers.synthetic([{ message: examples.synthetic }]), readers.synthetic([examples.synthetic])));
  await test('Null RPC envelope cannot fall through to outer row', () => assert.throws(() => readers.synthetic([{ ...examples.synthetic, message: null }]), error));
  await test('API aliases identify the same requested participants', () => {
    const [row] = readers.api([{ ...examples.api, senderId: 'api-person-peer', recipientId: 'api-person-owner' }]);
    assert.equal(row.senderId, 'peer'); assert.equal(row.recipientId, 'owner');
    assert.equal(history.requireApiHistoryRows([{ ...examples.api, senderId: userIds.toLiveUserId('1'), recipientId: 'peer' }], '1', 'peer', 200).length, 1);
  });
  const members = [{ conversation_id: 'conversation', user_id: 'owner' }, { conversation_id: 'conversation', user_id: 'peer' }];
  for (const [label, rows] of Object.entries({ missing: members.slice(0, 1), duplicate: [members[0], members[0]], group: [...members, { conversation_id: 'conversation', user_id: 'third' }], foreign: members.map(row => ({ ...row, conversation_id: 'other' })), sparse: Array(2), wrongPeer: [members[0], { ...members[1], user_id: 'other' }] })) {
    await test(`Participants reject ${label}`, () => assert.throws(() => history.requireHistoryParticipants(rows, 'conversation', 'owner', 'peer'), error));
  }
  await test('Participants resolve exact peer regardless of ordering', () => assert.equal(history.requireHistoryParticipants(members.slice().reverse(), 'conversation', 'owner'), 'peer'));
  for (const rows of [[{ conversation_id: 'outside' }], [{ conversation_id: 'conversation' }, { conversation_id: 'conversation' }], [{}]]) {
    await test(`Membership scope rejects ${JSON.stringify(rows)}`, () => assert.throws(() => history.requireHistoryConversationIds(rows, 80, ['conversation']), error));
  }
  const receipt = { message_id: 'a', user_id: 'peer', read_at: time };
  await test('Only recipient receipt marks sent message read', () => {
    assert.deepEqual([...history.requireHistoryReadReceipts([receipt], [examples.supabase], 'owner', 'peer')], ['a']);
    assert.equal(history.requireHistoryReadReceipts([{ ...receipt, user_id: 'owner' }], [examples.supabase], 'owner', 'peer').size, 0);
  });
  for (const rows of [[{ ...receipt, message_id: 'unknown' }], [{ ...receipt, user_id: 'other' }], [{ ...receipt, read_at: null }], [receipt, receipt], null, Array(1)]) {
    await test(`Receipts reject ${JSON.stringify(rows)}`, () => assert.throws(() => history.requireHistoryReadReceipts(rows, [examples.supabase], 'owner', 'peer'), error));
  }
  for (const conversation of [false, true]) for (const patch of [{ sender_id: 'other' }, { conversation_id: 'other' }, { message_type: null }, { body: null }]) {
    await test(`Transport validates before private media work ${conversation} ${JSON.stringify(patch)}`, async () => {
      const f = fixture({ conversation, transform: (name, rows) => name === 'messages' ? rows.map(row => ({ ...row, ...patch })) : rows });
      await assert.rejects(f.run(), error);
      assert.ok(!f.state.calls.some(call => ['media_assets', 'sign', 'message_read_receipts'].includes(call.name)));
      assert.equal(f.state.listeners.size, 0);
    });
  }
  for (const options of [{}, { synthetic: true }, { api: true }]) await test(`Transport rejects duplicate history ${JSON.stringify(options)}`, async () => {
    const phase = options.api ? 'api-messages' : options.synthetic ? 'rpc' : 'messages';
    const f = fixture({ ...options, transform: (name, rows) => name === phase ? [...rows, ...rows] : rows });
    await assert.rejects(f.run(), error); assert.equal(f.state.listeners.size, 0);
  });
  const failures = results.filter(row => row.status !== 'PASS');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
