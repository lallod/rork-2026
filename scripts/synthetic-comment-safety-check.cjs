const assert = require('node:assert/strict');
const { fixture, OWNER, OTHER, POST, COMMENT } = require('./lib/community-client-fixture.cjs');
const { transport } = require('./synthetic-profile-safety-check.cjs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};
const postId = `ai:${POST}`;
const created = () => ({ id: COMMENT, postId, authorId: OWNER, body: 'Hello', likes: 0, liked: false, createdAt: '2026-09-14T00:00:00Z' });
const operations = {
  create: { rpc: 'create_beta_synthetic_post_comment', response: created, run: (api, owner) => api.createLivePostComment(postId, ' Hello ', owner) },
  delete: { rpc: 'delete_beta_synthetic_post_comment', response: () => true, run: (api, owner) => api.deleteLivePostComment(postId, COMMENT, owner) },
  like: { rpc: 'set_beta_synthetic_post_comment_reaction', response: () => ({ liked: true, likes: 1 }), run: (api, owner) => api.likeLivePostComment(postId, COMMENT, owner, true) },
};
function setup(action, options = {}) {
  const f = fixture();
  const response = Object.hasOwn(options, 'response') ? options.response : operations[action].response();
  f.state.rpc.set(operations[action].rpc, async args => {
    await options.write?.(f);
    return { data: response, error: options.error ? new Error('private backend detail') : null };
  });
  return f;
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function ui(action, options = {}) {
  let current = true;
  const effects = [], writes = [], cache = new Map();
  const comment = { id: COMMENT, userId: OWNER, text: 'Hello', likes: 0, liked: false };
  const globals = {
    useCallback: callback => callback,
    threadAccount: { isCurrent: () => current }, commentAccount: { isCurrent: () => current },
    sendPending: { current: null }, deletePending: { current: new Set() }, likePending: { current: false },
    pendingCommentSubmissionRef: { current: null },
    pendingLocalCommentRef: { current: null },
    findLocalPostComment: (rows, id) => { for (const row of rows) { if (row.id === id) return row; const found = globals.findLocalPostComment(row.replies || [], id); if (found) return found; } },
    visible: true, isSending: false, isCurrentUserLoading: false, isCurrentUserError: false,
    liveCurrentUserId: OWNER, currentUser: { id: OWNER, name: 'Fixture', avatar: '' },
    inputText: 'Hello', replyTo: null, usingLiveComments: !options.local, dataSourceMode: options.local ? 'demo' : 'live',
    canUseLiveIdentity: true, usesLiveDeletion: !options.local, isLikeReadBlocked: false, liked: false, likeCount: 0, postId, comment,
    Crypto: { randomUUID: () => COMMENT }, isSameLiveUserId: (a, b) => a === b,
    queryKeys: loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys,
    incrementPostCommentCount: post => ({ ...post, comments: post.comments + 1 }),
    queryClient: {
      cancelQueries: async () => { await options.cancel?.(); },
      setQueryData: (key, value) => { const id = JSON.stringify(key); const next = typeof value === 'function' ? value(cache.get(id)) : value; cache.set(id, next); effects.push(['cache', key, next]); },
      invalidateQueries: () => options.invalidateFails ? Promise.reject(new Error('private refetch detail')) : Promise.resolve(),
    },
    Animated: { timing: () => ({}), sequence: () => ({ start: () => effects.push(['animation']) }) },
    scaleAnim: {}, Platform: { OS: 'web' }, reducedMotion: false,
  };
  for (const name of ['setIsLocalSending', 'setIsLiking', 'setLiked', 'setLikeCount', 'setSendNotice', 'setInputText', 'setReplyTo', 'onCommentCountChange', 'showAppAlert']) globals[name] = (...args) => effects.push([name, ...args]);
  const write = async (...args) => { writes.push(args); await options.write?.(); };
  Object.assign(globals, {
    createLivePostComment: async (...args) => { await write(...args); return created(); },
    deleteLivePostComment: write,
    likeLivePostComment: async (...args) => { await write(...args); return { liked: args[3], likes: args[3] ? 1 : 0 }; },
    prependLocalPostComment: async (...args) => { await write(...args); return args; },
    removeLocalPostComment: async (...args) => { await write(...args); return []; },
    saveLocalCommentLike: async (...args) => { await write(...args); return { userId: args[0], postId: args[1], commentId: args[2], liked: args[3] }; },
    ...options.globals,
  });
  if (options.local) comment.id = 'local-comment-fixture';
  const { node, source } = variableInitializer('rork-2026-main/expo/components/CommentsSheet.tsx', { create: 'handleSend', delete: 'deleteCommentAfterConfirmation', like: 'handleLike' }[action]);
  const callback = evaluate(`module.exports = ${node.getText(source)}`, 'comment-callback.ts', { globals });
  return { globals, effects, writes, cache, stale: () => { current = false; }, run: () => callback(comment) };
}
async function main() {
  for (const [action, operation] of Object.entries(operations)) {
    await test(`${action}: valid acknowledgement succeeds`, async () => {
      const f = setup(action); await operation.run(f.api('social'), OWNER);
      assert.equal(f.state.calls.filter(x => x.rpc === operation.rpc).length, 1);
    });
    for (const owner of ['', undefined, OTHER]) await test(`${action}: invalid initiating owner ${owner} cannot dispatch`, async () => {
      const f = setup(action); await assert.rejects(() => operation.run(f.api('social'), owner));
      assert.equal(f.state.calls.filter(x => x.rpc === operation.rpc).length, 0);
    });
    for (const next of [OTHER, null]) await test(`${action}: changed current account ${next} cannot dispatch`, async () => {
      const f = setup(action); f.state.user = next;
      await assert.rejects(() => operation.run(f.api('social'), OWNER));
      assert.equal(f.state.calls.filter(x => x.rpc === operation.rpc).length, 0);
    });
    await test(`${action}: late response after account change is rejected`, async () => {
      const f = setup(action, { write: f => { f.state.user = OTHER; } });
      await assert.rejects(() => operation.run(f.api('social'), OWNER));
    });
    await test(`${action}: transport error never automatically replays`, async () => {
      const f = setup(action, { error: true });
      await assert.rejects(() => operation.run(f.api('social'), OWNER));
      assert.equal(f.state.calls.filter(x => x.rpc === operation.rpc).length, 1);
    });
    for (const phase of ['valid', 'session', 'rpc', 'signout-back']) await test(`${action}: actual fixed-token account transport ${phase}`, async () => {
      const response = operation.response();
      const f = transport({ response,
        session: phase === 'session' ? change => change(OTHER) : undefined,
        rpc: phase === 'rpc' ? change => change(OTHER) : phase === 'signout-back' ? change => { change(null); change(OWNER); } : undefined,
      });
      f.change(OWNER);
      const base = fixture();
      // Actual account scope and publication transport, with network replaced by an identity-recording RPC.
      const api = loadSource('rork-2026-main/expo/lib/api/social.ts', { imports: {
        ...base.imports, '@/lib/supabase/client': f.client, './publicationAccount': f.publication,
      } });
      if (phase === 'valid') await operation.run(api, OWNER);
      else await assert.rejects(() => operation.run(api, OWNER));
      assert.equal(f.calls.length, phase === 'session' ? 0 : 1);
      if (f.calls.length) assert.equal(f.calls[0].identity, OWNER);
      assert.equal(f.listeners.size, 0);
    });
  }
  for (const response of [null, {}, [], { ...created(), id: 1 }, { ...created(), id: `ai:${COMMENT}` }, { ...created(), postId: `ai:${OTHER}` }, { ...created(), authorId: OTHER }, { ...created(), body: 'Other body' }, { ...created(), createdAt: 'invalid' }, { ...created(), liked: 'false' }, { ...created(), liked: true }, { ...created(), likes: -1 }, { ...created(), likes: 2 }, { ...created(), likes: '0' }]) {
    await test(`Create rejects malformed or unrelated acknowledgement: ${JSON.stringify(response)}`, async () => {
      const f = setup('create', { response }); await assert.rejects(() => operations.create.run(f.api('social'), OWNER));
    });
  }
  for (const response of [null, {}, [], false, 'true', 1]) await test(`Delete requires exact true: ${JSON.stringify(response)}`, async () => {
    const f = setup('delete', { response }); await assert.rejects(() => operations.delete.run(f.api('social'), OWNER));
  });
  for (const response of [null, {}, [], { liked: 'true', likes: 1 }, { liked: false, likes: 1 }, { liked: true }, { liked: true, likes: '1' }, { liked: true, likes: null }, { liked: true, likes: -1 }, { liked: true, likes: 1.2 }, { liked: true, likes: Infinity }, { liked: true, likes: Number.MAX_SAFE_INTEGER + 1 }]) {
    await test(`Reaction rejects malformed or mismatched acknowledgement: ${JSON.stringify(response)}`, async () => {
      const f = setup('like', { response }); await assert.rejects(() => operations.like.run(f.api('social'), OWNER));
    });
  }
  await test('Explicit unlike with zero count is accepted', async () => {
    const f = setup('like', { response: { liked: false, likes: 0 } });
    const value = await f.api('social').likeLivePostComment(postId, COMMENT, OWNER, false);
    assert.equal(value.liked, false); assert.equal(value.likes, 0);
  });
  for (const body of ['', '   ', 'x'.repeat(1001)]) await test(`Invalid body (${body.length} characters) cannot dispatch`, async () => {
    const f = setup('create'); await assert.rejects(() => f.api('social').createLivePostComment(postId, body, OWNER));
    assert.equal(f.state.calls.filter(x => x.rpc === operations.create.rpc).length, 0);
  });
  await test('1000 Unicode code points follow SQL character length', async () => {
    const body = '\u{1F44B}'.repeat(1000);
    const f = setup('create', { response: { ...created(), body } });
    assert.equal((await f.api('social').createLivePostComment(postId, body, OWNER)).body, body);
  });
  await test('Seeded AI comments remain undeletable', async () => {
    const f = setup('delete'); await assert.rejects(() => f.api('social').deleteLivePostComment(postId, `ai:${COMMENT}`, OWNER));
    assert.equal(f.state.calls.length, 0);
  });
  for (const action of Object.keys(operations)) for (const local of [false, true]) {
    const name = `${action}/${local ? 'local' : 'live'}`;
    await test(`${name}: stale callback does nothing`, async () => {
      const f = ui(action, { local }); f.stale(); await f.run();
      assert.equal(f.writes.length, 0); assert.equal(f.effects.length, 0);
    });
    await test(`${name}: double press sends once and confirms only after storage`, async () => {
      const gate = deferred(), f = ui(action, { local, write: () => gate.promise });
      const pending = f.run(); await tick(); await f.run();
      assert.equal(f.writes.length, 1);
      assert.equal(f.effects.some(x => ['cache', 'setLiked', 'setLikeCount', 'setInputText', 'onCommentCountChange'].includes(x[0])), false);
      gate.resolve(); await pending;
      assert.ok(f.effects.some(x => x[0] === 'cache'));
      if (action === 'create') assert.equal(f.effects.filter(x => x[0] === 'onCommentCountChange').length, local ? 0 : 1);
    });
    for (const fails of [false, true]) await test(`${name}: late ${fails ? 'error' : 'success'} cannot touch departed thread`, async () => {
      const gate = deferred(), f = ui(action, { local, write: async () => { await gate.promise; if (fails) throw new Error('private detail'); } });
      const pending = f.run(); await tick(); const before = f.effects.length;
      f.stale(); gate.resolve(); await pending; assert.equal(f.effects.length, before);
    });
    await test(`${name}: failure preserves confirmed state and draft; explicit retry works`, async () => {
      let fail = true; const f = ui(action, { local, write: async () => { if (fail) throw new Error('private detail'); } });
      await f.run();
      assert.equal(f.effects.some(x => ['cache', 'setLiked', 'setLikeCount', 'setInputText', 'onCommentCountChange'].includes(x[0])), false);
      assert.equal(JSON.stringify(f.effects).includes('private detail'), false);
      fail = false; await f.run(); assert.equal(f.writes.length, 2); assert.ok(f.effects.some(x => x[0] === 'cache'));
    });
    await test(`${name}: account departure during query cancellation prevents dispatch`, async () => {
      const gate = deferred(), f = ui(action, { local, cancel: () => gate.promise });
      const pending = f.run(); await tick(); f.stale(); gate.resolve(); await pending;
      assert.equal(f.writes.length, 0);
    });
  }
  for (const action of ['create', 'delete']) await test(`${action}: background refetch failure does not reverse confirmed mutation`, async () => {
    const f = ui(action, { invalidateFails: true }); await f.run(); await tick();
    assert.ok(f.effects.some(x => x[0] === 'onCommentCountChange'));
    assert.equal(f.effects.some(x => x[0] === 'setSendNotice' && x[1]?.startsWith('Could not')), false);
  });
  await test('Delete confirmation from another owner does nothing', async () => {
    const f = ui('delete', { globals: { liveCurrentUserId: OTHER } }); await f.run(); assert.equal(f.writes.length, 0);
  });
  await test('Send rejects a stale loaded profile', async () => {
    const f = ui('create', { globals: { currentUser: { id: OTHER } } }); await f.run(); assert.equal(f.writes.length, 0);
  });
  await test('Reply containing only a mention is not sent', async () => {
    const f = ui('create', { globals: { replyTo: { userName: 'Fixture' }, inputText: '@Fixture' } }); await f.run(); assert.equal(f.writes.length, 0);
  });
  await test('Thread identity includes initiating account, post and data source', async () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/components/CommentsSheet.tsx', 'threadKey');
    const key = globals => evaluate(`module.exports = ${node.getText(source)}`, 'thread-key.ts', { globals });
    const base = { authUserId: OWNER, dataSourceMode: 'live', currentUser: { id: OWNER }, props: { postId, postSource: 'live' } };
    for (const next of [{ ...base, authUserId: OTHER }, { ...base, dataSourceMode: 'demo' }, { ...base, props: { ...base.props, postId: 'other' } }]) assert.notEqual(key(base), key(next));
    assert.match(source.text, /<CommentsThread key=\{threadKey\}/);
  });
  console.log(JSON.stringify({ scope: 'Actual-source isolated dependencies; no network or database writes', passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { ui };
