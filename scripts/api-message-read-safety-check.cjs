const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const file = 'apps/api/src/routes/api.ts';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const results = [];
const json = value => JSON.parse(JSON.stringify(value));
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function handler(method, path) {
  const statement = source.statements.find(node => ts.isExpressionStatement(node)
    && ts.isCallExpression(node.expression) && node.expression.expression.getText(source) === `apiRouter.${method}`
    && node.expression.arguments[0]?.text === path);
  assert.ok(statement, `${method} ${path}`);
  return statement.expression.arguments[1].getText(source);
}
const helpers = ['normalizeParticipantId', 'normalizeLegacyNumericUserId', 'participantIdsMatch', 'participantListIncludes',
  'canRequesterSeeProfile', 'canDemoRequesterInteractWithProfileOwner', 'canDbRequesterInteractWithProfileOwner', 'parseListLimit'];
const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && helpers.includes(node.name?.text)).map(node => node.getText(source)).join('\n');
function fixture(options = {}) {
  const state = { calls: [], demoWrites: 0, updates: 0, fallback: 0, messages: [
    { id: 'old', senderId: 'peer', recipientId: 'owner', read: false, isRead: false, createdAt: '2026-09-21T10:00:00Z' },
    { id: 'm1', senderId: 'peer', recipientId: 'owner', read: false, isRead: false, createdAt: '2026-09-22T10:00:00Z' },
    { id: 'outgoing', senderId: 'owner', recipientId: 'peer', read: false, isRead: false, createdAt: '2026-09-22T11:00:00Z' },
    { id: 'other-owner', senderId: 'peer', recipientId: 'other', read: false, isRead: false, createdAt: '2026-09-22T12:00:00Z' },
    { id: 'other-peer', senderId: 'other', recipientId: 'owner', read: false, isRead: false, createdAt: '2026-09-22T12:00:00Z' },
  ], userPreferences: [
    { userId: 'owner', blockedProfileIds: options.block === 'owner' ? ['peer'] : [], hiddenProfileIds: options.hidden ? ['peer'] : [] },
    { userId: 'peer', blockedProfileIds: options.block === 'peer' ? ['owner'] : [] },
  ] };
  function matching(message, where) {
    return (!where.OR || where.OR.some(clause => matching(message, clause)))
      && (!where.AND || where.AND.every(clause => matching(message, clause)))
      && (!where.id || (typeof where.id === 'string' ? where.id === message.id : where.id.in ? where.id.in.includes(message.id) : message.id < where.id.lt))
      && (!where.createdAt || (where.createdAt.lt ? Date.parse(message.createdAt) < Number(where.createdAt.lt) : Date.parse(message.createdAt) === Number(where.createdAt)))
      && (!where.senderId || where.senderId === message.senderId)
      && (!where.recipientId || where.recipientId === message.recipientId)
      && (where.isRead === undefined || where.isRead === message.isRead);
  }
  const db = {
    user: { async findFirst(query) {
      state.calls.push({ table: 'user', query });
      if (options.fail === 'user') throw Error('Database failed');
      if (query.where.id === options.missingUser) return null;
      return { id: query.where.id, settings: state.userPreferences.find(row => row.userId === query.where.id) };
    } },
    userSettings: { async findUnique(query) { return state.userPreferences.find(row => row.userId === query.where.userId); } },
    message: {
      async updateMany(query) {
        state.calls.push({ table: 'update', query }); state.updates++;
        if (options.fail === 'update') throw Error('Write failed');
        state.messages.filter(message => matching(message, query.where)).forEach(message => { message.isRead = query.data.isRead; });
        if (options.newMessage) state.messages.push({ ...state.messages[1], id: 'arrived-later', isRead: false });
      },
      async findMany(query) {
        state.calls.push({ table: 'read', query });
        if (options.fail === 'read') throw Error('Read failed');
        let rows = state.messages.filter(message => matching(message, query.where));
        if (query.orderBy) rows = rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
          || (Array.isArray(query.orderBy) ? a.id < b.id ? 1 : a.id > b.id ? -1 : 0 : 0));
        return rows.slice(0, query.take).map(row => query.select ? { id: row.id } : { ...row });
      },
    },
  };
  const globals = {
    console: { error() {} },
    requireAuthenticatedUser(req, res) { if (options.unauthenticated) { res.status(401).json({ message: 'Not signed in' }); return null; } return { userId: 'owner' }; },
    getPrisma: () => options.database ? db : null,
    publicDbUserWhere: () => ({ isActive: true }),
    isPublicDemoProfileId: id => id !== options.missingUser,
    getDemoStore: () => state,
    mutateDemoStore(fn) { state.demoWrites++; return fn(state); },
    shouldUseDemoFallbackOnDatabaseError() { state.fallback++; return false; },
    areReadReceiptsEnabled: () => true,
    getVisibleDbEntityPreviewKeys: async () => { if (options.fail === 'previews') throw Error('Preview lookup failed'); return new Set(); }, getVisibleDemoMessageSharedEntityKeys: () => new Set(),
    getMessageSharedEntityRefs: () => [], stripHiddenMessageSharedPreviews: row => row,
    dbMessageToSharedForViewer: row => row, demoMessageToSharedForViewer: row => row,
  };
  const routes = evaluate(declarations + `\nmodule.exports = { get: ${handler('get', '/messages/:recipientId')}, history: ${handler('get', '/messages/:recipientId/history')}, post: ${handler('post', '/messages/:recipientId/read')} };`, file, { globals });
  async function call(method = 'post', body = { messageIds: ['m1'] }, recipient = 'peer', query = {}) {
    const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = json(value); return this; } };
    await routes[method]({ params: { recipientId: recipient }, body, query }, response);
    return response;
  }
  return { state, call };
}
async function main() {
  for (const database of [false, true]) {
    const label = database ? 'database' : 'demo';
    await test(`${label}: fetching a limited page has no read side effects`, async () => {
      const f = fixture({ database }); const before = json(f.state.messages);
      const response = await f.call('get', {}, 'peer', { limit: '1', userId: 'other' });
      assert.equal(response.statusCode, 200); assert.equal(response.body.data.length, 1);
      assert.deepEqual(f.state.messages, before); assert.equal(f.state.updates, 0); assert.equal(f.state.demoWrites, 0);
    });
    await test(`${label}: only named incoming owner messages are acknowledged`, async () => {
      const f = fixture({ database, newMessage: true });
      const response = await f.call('post', { userId: 'other', messageIds: ['m1', 'outgoing', 'other-owner', 'other-peer', 'missing', 'm1'] });
      assert.deepEqual(response.body, { data: { userId: 'owner', recipientId: 'peer', messageIds: ['m1'] } });
      assert.deepEqual(f.state.messages.filter(row => database ? row.isRead : row.read).map(row => row.id), ['m1']);
    });
    await test(`${label}: retry confirms the same IDs without widening the request`, async () => {
      const f = fixture({ database }); const first = await f.call(); const second = await f.call();
      assert.deepEqual(first.body, second.body);
      assert.equal(f.state.messages.find(row => row.id === 'old')[database ? 'isRead' : 'read'], false);
    });
    for (const method of ['get', 'post']) {
      for (const block of ['owner', 'peer']) await test(`${label}: ${method} rejects ${block} block before message access`, async () => {
        const f = fixture({ database, block }); const response = await f.call(method);
        assert.equal(response.statusCode, 404); assert.equal(f.state.updates, 0); assert.equal(f.state.demoWrites, 0);
        assert.ok(!f.state.calls.some(call => call.table === 'read'));
      });
      for (const missingUser of ['owner', 'peer']) await test(`${label}: ${method} rejects unavailable ${missingUser}`, async () => {
        const f = fixture({ database, missingUser }); assert.equal((await f.call(method)).statusCode, 404); assert.equal(f.state.updates, 0);
      });
      await test(`${label}: unauthenticated ${method} has no storage access`, async () => {
        const f = fixture({ database, unauthenticated: true }); assert.equal((await f.call(method)).statusCode, 401);
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.demoWrites, 0);
      });
    }
    for (const messageIds of [null, {}, [''], [' x'], [1], Array(1), ['a'.repeat(161)], Array(201).fill('m1')]) {
      await test(`${label}: malformed IDs are rejected before storage ${JSON.stringify(messageIds).slice(0, 25)}`, async () => {
        const f = fixture({ database }); assert.equal((await f.call('post', { messageIds })).statusCode, 400);
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.demoWrites, 0);
      });
    }
    await test(`${label}: empty acknowledgement changes no message`, async () => {
      const f = fixture({ database }); const before = json(f.state.messages);
      assert.deepEqual((await f.call('post', { messageIds: [] })).body.data.messageIds, []);
      assert.deepEqual(f.state.messages, before);
    });
    await test(`${label}: self recipient is rejected`, async () => {
      const f = fixture({ database }); assert.equal((await f.call('post', { messageIds: ['m1'] }, 'owner')).statusCode, 400);
    });
  }
  for (const fail of ['user', 'update', 'read']) await test(`Database ${fail} failure cannot fall through to demo or report success`, async () => {
    const f = fixture({ database: true, fail }); assert.equal((await f.call()).statusCode, 500);
    assert.equal(f.state.demoWrites, 0); assert.equal(f.state.fallback, 0);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(row => row.status === 'PASS').length, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
