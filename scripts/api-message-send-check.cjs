const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { transport } = require('./chat-image-account-safety-check.cjs');
const file = 'apps/api/src/routes/api.ts';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const helpers = loadSource('apps/api/src/lib/message-send.ts', { imports: { 'node:crypto': crypto } });
const names = ['sendMessage', 'trimmedString', 'isTooLong', 'isHttpUrl', 'normalizeLiveUserId', 'normalizeLegacyNumericUserId',
  'normalizeParticipantId', 'participantIdsMatch', 'participantListIncludes', 'normalizeMessageType', 'dbMessageToShared', 'dbMessageToSharedForViewer'];
const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)).map(node => node.getText(source)).join('\n');
const attempt = '00000000-0000-4000-8000-000000000001';
const payload = { clientMessageId: attempt, recipientId: 'peer', text: 'Original', type: 'text' };
const json = value => JSON.parse(JSON.stringify(value));
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }

function fixture(options = {}) {
  const state = { messages: [], notifications: [], conversations: [], userPreferences: [], feedPosts: [{ id: 'share-id' }], reads: 0, writes: 0, demoWrites: 0, rollbacks: 0, fallback: 0, settings: [],
    blocked: options.blocked, missing: options.missing, fail: options.fail, actor: 'owner' };
  const db = {
    user: { async findFirst(query) { const id = query.where.id ?? query.where.AND?.[0]?.id; return id === state.missing ? null : { id }; } },
    userSettings: { async findUnique(query) {
      state.settings.push(query);
      return { blockedProfileIds: state.blocked === query.where.userId ? [state.blocked === 'owner' ? 'peer' : 'owner'] : [], notifications: { 'Read receipts': options.receipts !== false } };
    } },
    message: { async findUnique({ where }) { state.reads++; if (state.fail === 'read') throw Error('Read failed'); return state.messages.find(row => row.id === where.id) ?? null; } },
    async $transaction(run) {
      // Simulate serial transaction commits and unique constraints, not production PostgreSQL.
      const previous = tail; let release; tail = new Promise(resolve => { release = resolve; }); await previous;
      const before = structuredClone({ messages: state.messages, conversations: state.conversations });
      try {
        const result = await run({
          conversation: { async upsert(query) {
            if (state.fail === 'conversation') throw Error('Conversation failed');
            const existing = state.conversations.find(row => row.participantAId === query.create.participantAId && row.participantBId === query.create.participantBId);
            if (existing) { Object.assign(existing, query.update); return existing; }
            const row = { id: `conversation-${state.conversations.length}`, ...query.create }; state.conversations.push(row); return row;
          } },
          message: { async create({ data }) {
            if (state.fail === 'write') throw Error('Write failed');
            if (state.fail === 'unrelated-unique' || state.messages.some(row => row.id === data.id)) throw Object.assign(Error('Unique'), { code: 'P2002' });
            const row = { ...data }; state.messages.push(row); state.writes++; return row;
          } },
        });
        if (state.fail === 'commit') throw Error('Commit failed');
        return result;
      } catch (error) { Object.assign(state, before); state.rollbacks++; throw error; }
      finally { release(); }
    },
  };
  let tail = Promise.resolve();
  for (const table of ['service', 'event', 'post']) db[table] = { async findFirst(query) { const id = query.where.id?.in?.[0] ?? query.where.OR?.[0]?.id?.in?.[0]; return id === state.missing ? null : { id }; } };
  const globals = {
    ...helpers, URL, MAX_LONG_TEXT_LENGTH: 4000, MAX_SHORT_TEXT_LENGTH: 160,
    requireAuthenticatedUser(req, res) { if (!req.actor) { res.status(401).json({ message: 'Not signed in' }); return null; } return { userId: req.actor }; },
    getPrisma: () => options.database === false || options.cooldown ? null : db,
    isDatabaseConfigured: () => options.database !== false || options.cooldown,
    publicDbUserWhere: () => ({ public: true }), publicDbUserRelationWhere: () => ({ public: true }), publicServiceOwnerRelationWhere: () => ({ public: true }),
    getPrefixedEntityLookupIds: id => [id], getFeedPostLookupIds: id => [id], getDbUserByUserOrProfileIdWhere: id => ({ id }),
    dbPostVisibilityWhere: id => ({ visibleTo: id }), dbPostNotHiddenByViewerWhere: id => ({ notHiddenFor: id }), legacyRorkServiceProviderNamesById: new Map(),
    createDatabaseNotification: async (_db, input) => { if (state.fail === 'notification') throw Error('Notification failed'); state.notifications.push(input); },
    areReadReceiptsEnabled: settings => settings.notifications['Read receipts'],
    shouldUseDemoFallbackOnDatabaseError: () => { state.fallback++; return true; },
    getDemoStore: () => state,
    mutateDemoStoreAtomically: run => { state.demoWrites++; if (state.fail === 'write') throw Error('Disk full'); const next = structuredClone(state); const result = run(next); Object.assign(state, next); return result; },
    isPublicDemoProfileId: id => id !== state.missing,
    getCanonicalDemoEntityId: (_kind, id) => id,
    isVisibleDemoEntityRef: (_kind, id) => id !== state.missing,
    canDemoRequesterSeeFeedPost: () => true,
    demoMessageToSharedForViewer: row => ({ ...row, read: row.read && options.receipts !== false }), nowIso: () => new Date().toISOString(),
  };
  const run = evaluate(declarations + '\nmodule.exports = sendMessage;', file, { globals });
  async function call(body = payload, actor = 'owner', required = true) {
    state.userPreferences = ['owner', 'peer'].map(userId => ({ userId, blockedProfileIds: state.blocked === userId ? [userId === 'owner' ? 'peer' : 'owner'] : [] }));
    const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = json(value); return this; } };
    await run({ body, actor }, res, required); return res;
  }
  return { state, db, call };
}

async function main() {
  for (const database of [true, false]) {
    const label = database ? 'database' : 'demo';
    await test(`${label}: retry returns the same row and timestamp with one notification`, async () => {
      const f = fixture({ database }); const first = await f.call(), second = await f.call();
      assert.equal(first.statusCode, 201); assert.equal(second.statusCode, 200); assert.deepEqual(second.body, first.body);
      assert.equal(f.state.messages.length, 1); assert.equal(f.state.notifications.length, 1); assert.equal(first.body.data.clientMessageId, attempt);
    });
    await test(`${label}: 16 concurrent attempts create one row and one notification`, async () => {
      const f = fixture({ database }); const responses = await Promise.all(Array.from({ length: 16 }, () => f.call()));
      assert.equal(responses.filter(row => row.statusCode === 201).length, 1); assert.equal(responses.filter(row => row.statusCode === 200).length, 15);
      assert.equal(new Set(responses.map(row => row.body.messageId)).size, 1); assert.equal(f.state.messages.length, 1); assert.equal(f.state.notifications.length, 1);
    });
    for (const [key, value] of [['text', 'Changed'], ['recipientId', 'other'], ['type', 'voice'], ['mediaUri', 'https://media.test/changed'],
      ...['Service', 'Event', 'Profile', 'Post'].flatMap(kind => [[`shared${kind}Name`, 'Changed'], [`shared${kind}Image`, 'https://media.test/image'], [`shared${kind}Id`, 'share-id']])]) {
      await test(`${label}: reused attempt rejects changed ${key}`, async () => {
        const f = fixture({ database }); await f.call(); const before = json(f.state.messages);
        assert.equal((await f.call({ ...payload, [key]: value })).statusCode, 409); assert.deepEqual(json(f.state.messages), before); assert.equal(f.state.notifications.length, 1);
      });
    }
    await test(`${label}: identical text with a new attempt is a deliberate second message`, async () => {
      const f = fixture({ database }); const a = await f.call(), b = await f.call({ ...payload, clientMessageId: crypto.randomUUID() });
      assert.equal(b.statusCode, 201); assert.notEqual(a.body.messageId, b.body.messageId); assert.equal(f.state.notifications.length, 2);
    });
    await test(`${label}: another authenticated sender cannot take over an attempt`, async () => {
      const f = fixture({ database }); const a = await f.call({ ...payload, senderId: 'other' }), b = await f.call(payload, 'other');
      assert.equal(a.body.data.senderId, 'owner'); assert.equal(b.body.data.senderId, 'other'); assert.notEqual(a.body.messageId, b.body.messageId);
    });
    for (const blocked of ['owner', 'peer']) await test(`${label}: retry after ${blocked} blocks does not disclose the saved row`, async () => {
      const f = fixture({ database }); await f.call(); f.state.blocked = blocked;
      const result = await f.call(); assert.equal(result.statusCode, 403); assert.equal(result.body.data, undefined); assert.equal(f.state.notifications.length, 1);
    });
    for (const missing of ['owner', 'peer']) await test(`${label}: unavailable ${missing} cannot replay a saved row`, async () => {
      const f = fixture({ database }); await f.call(); f.state.missing = missing;
      assert.equal((await f.call()).statusCode, 404); assert.equal(f.state.notifications.length, 1);
    });
    await test(`${label}: disabled read receipts remain hidden on retries`, async () => {
      const f = fixture({ database, receipts: false }); await f.call(); f.state.messages[0].isRead = true; f.state.messages[0].read = true;
      assert.equal((await f.call()).body.data.read, false);
      if (database) assert.ok(f.state.settings.some(row => row.where.userId === 'peer' && row.select.notifications));
    });
    await test(`${label}: legacy route still accepts sends without an attempt`, async () => {
      const f = fixture({ database }); const input = { ...payload }; delete input.clientMessageId;
      const first = await f.call(input, 'owner', false), next = await f.call(input, 'owner', false);
      assert.equal(first.statusCode, 201); assert.notEqual(first.body.messageId, next.body.messageId);
    });
    await test(`${label}: old and new endpoint share the same attempt namespace`, async () => {
      const f = fixture({ database }); const first = await f.call(payload, 'owner', false), next = await f.call();
      assert.equal(next.statusCode, 200); assert.deepEqual(next.body, first.body);
    });
    for (const bad of [undefined, null, '', 'bad', ` ${attempt}`, `${attempt} `, 7, {}, [], attempt.replace('-4', '-1')]) await test(`${label}: invalid attempt ${JSON.stringify(bad)} rejected before storage`, async () => {
      const f = fixture({ database }); assert.equal((await f.call({ ...payload, clientMessageId: bad })).statusCode, 400);
      assert.equal(f.state.messages.length, 0); assert.equal(f.state.reads, 0); assert.equal(f.state.demoWrites, 0);
    });
    await test(`${label}: unauthenticated requests never write`, async () => {
      const f = fixture({ database }); assert.equal((await f.call(payload, null)).statusCode, 401); assert.equal(f.state.messages.length, 0);
    });
  }
  await test('UUID casing shares an identity while the acknowledgement echoes the exact supplied ID', async () => {
    const f = fixture(); const input = { ...payload, clientMessageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
    const a = await f.call(input), b = await f.call({ ...input, clientMessageId: input.clientMessageId.toUpperCase() });
    assert.equal(b.body.messageId, a.body.messageId); assert.equal(b.body.data.clientMessageId, input.clientMessageId.toUpperCase());
  });
  for (const fail of ['read', 'conversation', 'write', 'commit', 'unrelated-unique']) await test(`Database ${fail} failure cannot acknowledge or fall back to demo`, async () => {
    const f = fixture({ fail }); assert.equal((await f.call()).statusCode, 500); assert.equal(f.state.messages.length, 0);
    assert.equal(f.state.conversations.length, 0); assert.equal(f.state.notifications.length, 0); assert.equal(f.state.fallback, 0); assert.equal(f.state.demoWrites, 0);
    f.state.fail = null; assert.equal((await f.call()).statusCode, 201); assert.equal(f.state.messages.length, 1);
  });
  await test('Configured database cooldown fails closed', async () => {
    const f = fixture({ cooldown: true }); assert.equal((await f.call()).statusCode, 503); assert.equal(f.state.demoWrites, 0);
  });
  await test('Retry never rewinds conversation activity', async () => {
    const f = fixture(); await f.call(); f.state.conversations[0].lastMessageAt = new Date('2030-01-01T00:00:00Z');
    const before = json(f.state.conversations); await f.call(); assert.deepEqual(json(f.state.conversations), before);
  });
  await test('Concurrent payload conflict rolls back conversation update', async () => {
    const f = fixture(); const results = await Promise.all([f.call(), f.call({ ...payload, text: 'Conflict' })]);
    assert.deepEqual(results.map(row => row.statusCode).sort(), [201, 409]); assert.equal(f.state.messages.length, 1);
    assert.equal(f.state.conversations[0].lastMessageAt.getTime(), f.state.messages[0].createdAt.getTime()); assert.equal(f.state.rollbacks, 1);
  });
  await test('Notification failure does not duplicate a committed message', async () => {
    const f = fixture({ fail: 'notification' }); assert.equal((await f.call()).statusCode, 201); assert.equal((await f.call()).statusCode, 200); assert.equal(f.state.messages.length, 1);
  });
  await test('Actual client retries a lost server reply with the original attempt', async () => {
    const server = fixture(); let first = true;
    const client = transport({ supabase: false, apiResponse: async (_response, input) => {
      const response = await server.call(input); if (first) { first = false; throw Error('Connection lost after commit'); } return response.body;
    } });
    await assert.rejects(client.send(payload, 'owner'), /Connection lost/); const row = await client.send(payload, 'owner');
    assert.equal(row.clientMessageId, attempt); assert.equal(server.state.messages.length, 1); assert.equal(server.state.notifications.length, 1);
    const calls = client.state.calls.filter(call => call.name === '/api/messages/send'); assert.equal(calls.length, 2);
    assert.deepEqual(calls.map(call => JSON.parse(call.data.body).clientMessageId), [attempt, attempt]);
  });
  await test('New client never falls back to unsafe legacy delivery when endpoint is missing', async () => {
    const client = transport({ supabase: false, apiResponse: () => { throw Error('404 endpoint not deployed'); } });
    await assert.rejects(client.send(payload, 'owner'), /404/); assert.equal(client.state.calls.some(call => call.name === '/api/messages'), false);
  });
  await test('Versioned route requires attempts; legacy route remains registered', () => {
    assert.match(source.text, /apiRouter\.post\("\/messages\/send",[^\n]*sendMessage\(req, res, true\)/);
    assert.match(source.text, /apiRouter\.post\("\/messages",[^\n]*sendMessage\(req, res, false\)/);
  });
  for (const fail of ['write', 'rename', null]) await test(`Atomic demo commit preserves disk and memory on ${fail ?? 'success'}`, () => {
    const files = new Map(); let failure = null; let renames = 0;
    const io = { existsSync: name => files.has(name), mkdirSync() {}, readFileSync: name => files.get(name),
      writeFileSync(name, value, options) { if (failure === 'write') throw Error('Disk full'); if (name.endsWith('.tmp')) assert.equal(options.flush, true); files.set(name, value); },
      renameSync(from, to) { if (failure === 'rename') throw Error('Rename failed'); files.set(to, files.get(from)); files.delete(from); renames++; }, rmSync: name => files.delete(name) };
    const store = loadSource('apps/api/src/lib/demo-store.ts', { imports: { 'node:fs': io, 'node:crypto': crypto, 'node:path': { default: require('node:path') }, './mock-data.js': { initialDemoStore: { messages: [], notifications: [] } } }, globals: { process: { cwd: () => '/isolated' } } });
    const before = json(store.getDemoStore()); const diskBefore = files.get(store.getDemoStoreFilePath()); failure = fail;
    const run = () => store.mutateDemoStoreAtomically(data => { data.messages.push({ id: 'one' }); data.notifications.push({ id: 'one' }); });
    if (fail) { assert.throws(run); assert.deepEqual(json(store.getDemoStore()), before); assert.equal(files.get(store.getDemoStoreFilePath()), diskBefore); }
    else { run(); assert.equal(store.getDemoStore().messages.length, 1); assert.equal(JSON.parse(files.get(store.getDemoStoreFilePath())).notifications.length, 1); assert.equal(renames, 1); }
    assert.equal([...files.keys()].some(name => name.endsWith('.tmp')), false);
  });
  const failures = results.filter(row => row.status === 'FAIL'); console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
