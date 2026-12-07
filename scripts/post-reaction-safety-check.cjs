const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setup } = require('./synthetic-comment-read-check.cjs');
const { OWNER, OTHER, POST } = require('./lib/community-client-fixture.cjs');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const file = root + 'components/PostCard.tsx';
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
};
const op = args => args.find(item => ['upsert', 'delete'].includes(item.method))?.method ?? 'select';
const row = (reaction = 'like', userId = OWNER) => ({ post_id: POST, user_id: userId, reaction });
const target = () => ({ id: POST, status: 'approved', deleted_at: null });
function api(options = {}) {
  const f = setup(options);
  f.base.state.rows.posts = [target()];
  f.base.state.rows.post_reactions = [];
  return { ...f, run: (liked = true, reaction = 'like', owner = OWNER, post = POST) => f.api.likeLivePost(post, owner, liked, reaction) };
}
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const helpers = ['updateReactionCounts', 'applyPostReaction'].map(name => {
  const node = source.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert.ok(node, name); return node.getText(source);
}).join('\n');
const apply = evaluate(helpers + '\nmodule.exports = applyPostReaction;', 'helpers.ts');
const item = (liked = false, reaction = null) => ({ id: POST, liked, reactionType: reaction, likes: 10,
  reactions: liked ? [{ type: reaction ?? 'like', count: 3 }] : [] });
function ui(options = {}) {
  let current = true, cancels = 0;
  const calls = [], alerts = [], state = { liked: options.liked ?? false, count: 10, reaction: options.reaction ?? null, pending: false, popup: true };
  const initial = item(state.liked, state.reaction);
  const cache = { feed: [initial, { ...initial, id: OTHER }], detail: initial, local: undefined };
  const queryKeys = loadSource(root + 'lib/api/queryKeys.ts').queryKeys;
  const globals = {
    useCallback: fn => fn, post: { id: POST }, liveCurrentUserId: OWNER, canUseLiveIdentity: true,
    useLivePostInteractions: options.live ?? true, localReactionReadBlocked: false, reactionAccount: { isCurrent: () => current },
    pendingReactionRef: { current: null },
    reactionStateRef: { current: { liked: state.liked, reaction: state.reaction, count: state.count } },
    setLiked: value => { state.liked = value; }, setLikeCount: value => { state.count = value; },
    setSelectedReaction: value => { state.reaction = value; }, setIsLikePending: value => { state.pending = value; },
    setShowReactions: value => { state.popup = value; },
    showAppAlert: (...args) => alerts.push(args), applyPostReaction: apply, queryKeys,
    scaleAnim: {}, USE_NATIVE_DRIVER: false, reducedMotion: false,
    Haptics: { impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' } },
    Animated: { sequence: () => ({ start() {} }), timing: () => ({}), spring: () => ({ start() {} }) },
    reactionAnims: Array.from({ length: 7 }, () => ({ setValue() {} })),
    CLEAN_REACTION_EMOJIS: evaluate('module.exports = ' + variableInitializer(file, 'CLEAN_REACTION_EMOJIS').node.getText(source), 'emojis.ts'),
    likeLivePost: async (...args) => { calls.push(args); return options.write ? options.write(...args) : args[2]; },
    saveLocalPostLike: async (...args) => { calls.push(args); return options.write ? options.write(...args) : { userId: args[0], postId: args[1], liked: args[2], reactionType: args[3] }; },
    queryClient: {
      cancelQueries: async config => { cancels++; await options.cancel?.(cancels, () => { current = false; }, config); },
      setQueriesData: (_config, update) => { options.cache?.('feed'); cache.feed = update(cache.feed); },
      setQueryData: (key, update) => {
        const target = JSON.stringify(key) === JSON.stringify(queryKeys.feed.account(OWNER)) ? 'feed'
          : JSON.stringify(key) === JSON.stringify(queryKeys.feed.detail(POST, OWNER)) ? 'detail' : 'local';
        options.cache?.(target);
        if (target === 'feed') cache.feed = update(cache.feed);
        else if (target === 'detail') cache.detail = update(cache.detail);
        else cache.local = update;
      },
      invalidateQueries: async () => { await options.invalidate?.(); },
    },
    ...options.globals,
  };
  for (const name of ['updatePostReaction', 'handleLike', 'selectReaction', 'openReactions']) {
    const { node, source: actual } = variableInitializer(file, name);
    globals[name] = evaluate('module.exports = ' + node.getText(actual), file, { globals });
  }
  return { state, cache, calls, alerts, globals, like: globals.handleLike, react: globals.selectReaction,
    stale: () => { current = false; }, open: globals.openReactions, cancels: () => cancels };
}
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function tick() { for (let i = 0; i < 12; i++) await Promise.resolve(); }

async function main() {
  for (const reaction of ['like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful']) {
    await test('Confirmed and repeat-safe reaction: ' + reaction, async () => {
      const f = api();
      f.base.state.rows.post_reactions = [row('love', OTHER)];
      assert.equal(await f.run(true, reaction), true);
      assert.equal(await f.run(true, reaction), true);
      assert.equal(f.base.state.rows.post_reactions.length, 2);
      assert.equal(f.base.state.rows.post_reactions.find(r => r.user_id === OTHER).reaction, 'love');
      assert.equal(f.base.state.rows.post_reactions.find(r => r.user_id === OWNER).reaction, reaction);
      assert.ok(f.calls.every(call => call.identity === OWNER));
      assert.equal(f.listeners.size, 0);
      assert.equal(f.base.state.writes.length, 2);
      assert.ok(f.base.state.calls.filter(q => q.operation === 'upsert').every(q => q.options.onConflict === 'post_id,user_id'));
    });
  }
  await test('Switch, unlike and repeat unlike preserve other owners', async () => {
    const f = api(); f.base.state.rows.post_reactions = [row('like'), row('sad', OTHER)];
    await f.run(true, 'fire'); assert.equal(f.base.state.rows.post_reactions[0].reaction, 'fire');
    assert.equal(await f.run(false), false); assert.equal(await f.run(false), false);
    assert.equal(f.base.state.rows.post_reactions.length, 1); assert.equal(f.base.state.rows.post_reactions[0].user_id, OTHER);
  });
  for (const owner of ['', OTHER, null]) await test('Invalid owner rejected: ' + owner, async () => {
    const f = api(); await assert.rejects(() => f.run(true, 'like', owner)); assert.equal(f.calls.length, 0);
  });
  for (const post of ['', 'not-a-uuid', POST + 'x']) await test('Invalid target rejected: ' + post, async () => {
    const f = api(); await assert.rejects(() => f.run(true, 'like', OWNER, post)); assert.equal(f.calls.length, 0);
  });
  for (const liked of [null, 0, 'false']) await test('Invalid liked rejected: ' + liked, async () => {
    const f = api(); await assert.rejects(() => f.run(liked)); assert.equal(f.calls.length, 0);
  });
  for (const reaction of ['', 'LIKE', 'other', null, {}, 1]) await test('Invalid reaction rejected: ' + JSON.stringify(reaction), async () => {
    const f = api(); await assert.rejects(() => f.run(true, reaction)); assert.equal(f.calls.length, 0);
  });
  for (const data of [null, [], {}, { ...target(), id: OTHER }, { ...target(), status: 'pending' }, { ...target(), deleted_at: '2026-09-14' }]) {
    await test('Unavailable or malformed target: ' + JSON.stringify(data), async () => {
      const f = api({ responses: { posts: data } }); await assert.rejects(() => f.run()); assert.equal(f.base.state.writes.length, 0);
    });
  }
  for (const liked of [true, false]) {
    for (const phase of ['target-before', 'write', 'own-read', 'target-after', 'final-session']) {
      for (const back of [false, true]) await test('Account changes at ' + phase + ', liked=' + liked + ', returns=' + back, async () => {
        let reads = 0, sessions = 0;
        const leave = change => { change(back ? null : OTHER); if (back) change(OWNER); };
        const f = api({
          session: change => { sessions++; if (phase === 'final-session' && sessions === 2) leave(change); },
          onRequest: (name, change, args) => {
            if (name === 'posts') reads++;
            if ((phase === 'target-before' && name === 'posts' && reads === 1)
              || (phase === 'target-after' && name === 'posts' && reads === 2)
              || (phase === 'write' && name === 'post_reactions' && op(args) !== 'select')
              || (phase === 'own-read' && name === 'post_reactions' && op(args) === 'select')) leave(change);
          },
        });
        f.base.state.rows.post_reactions = liked ? [] : [row()];
        await assert.rejects(() => f.run(liked));
        assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
        if (phase === 'target-before') assert.equal(f.base.state.writes.length, 0);
      });
    }
    for (const throws of [false, true]) await test('Lost write acknowledgement reconciled, liked=' + liked + ', throws=' + throws, async () => {
      const f = api({ onResult: ({ name, args, response }) => {
        if (name === 'post_reactions' && op(args) !== 'select') {
          if (throws) throw new Error('lost acknowledgement'); return { data: null, error: new Error('lost acknowledgement') };
        } return response;
      } });
      f.base.state.rows.post_reactions = liked ? [] : [row()];
      assert.equal(await f.run(liked), liked); assert.equal(f.base.state.writes.length, 1);
    });
    await test('Rejected write without desired state fails, liked=' + liked, async () => {
      const f = api(); f.base.state.rows.post_reactions = liked ? [] : [row()];
      f.base.state.fail = q => q.operation !== 'select' ? new Error('write rejected') : null;
      await assert.rejects(() => f.run(liked)); assert.equal(f.base.state.writes.length, 0);
    });
    await test('Already desired state after write rejection is confirmed, liked=' + liked, async () => {
      const f = api(); f.base.state.rows.post_reactions = liked ? [row()] : [];
      f.base.state.fail = q => q.operation !== 'select' ? new Error('write rejected') : null;
      assert.equal(await f.run(liked), liked); assert.equal(f.base.state.writes.length, 0);
    });
    for (const data of [undefined, [], {}, { ...row(), user_id: OTHER }, { ...row(), post_id: OTHER }, { ...row(), reaction: 'sad' }]) {
      await test('Malformed own state fails, liked=' + liked + ': ' + JSON.stringify(data), async () => {
        const f = api({ onResult: ({ name, args, response }) => name === 'post_reactions' && op(args) === 'select' ? { data, error: null } : response });
        f.base.state.rows.post_reactions = liked ? [] : [row()];
        await assert.rejects(() => f.run(liked)); assert.equal(f.base.state.writes.length, 1);
      });
    }
    await test('Lost own-state read does not replay write, liked=' + liked, async () => {
      const f = api({ onResult: ({ name, args, response }) => name === 'post_reactions' && op(args) === 'select' ? { data: null, error: new Error('read failed') } : response });
      await assert.rejects(() => f.run(liked)); assert.equal(f.base.state.writes.length, 1);
    });
    await test('Post removed after write is not confirmed, liked=' + liked, async () => {
      let reads = 0;
      const f = api({ onResult: ({ name, response }) => name === 'posts' && ++reads === 2 ? { data: null, error: null } : response });
      await assert.rejects(() => f.run(liked)); assert.equal(f.base.state.writes.length, 1);
    });
  }
  await test('No session is rejected without data requests', async () => {
    const f = api(); f.change(null); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0);
  });
  for (const live of [true, false]) {
    for (const action of ['like', 'react']) await test('Shared immediate lock and confirmed UI, live=' + live + ', ' + action, async () => {
      const d = deferred(), f = ui({ live, write: () => d.promise });
      const promise = action === 'like' ? f.like() : f.react('fire');
      await f.like(); await f.react('love'); f.open(); await tick();
      assert.equal(f.calls.length, 1); assert.equal(f.state.liked, false); assert.equal(f.state.count, 10);
      assert.equal(f.state.reaction, null); assert.equal(f.state.pending, true); assert.equal(f.state.popup, false);
      const reaction = action === 'like' ? 'like' : 'fire';
      d.resolve(live ? true : { userId: OWNER, postId: POST, liked: true, reactionType: reaction });
      await promise; assert.equal(f.state.liked, true); assert.equal(f.state.count, 11);
      assert.equal(f.state.reaction, reaction); assert.equal(f.state.pending, false);
      assert.equal(f.globals.pendingReactionRef.current, null);
    });
    await test('Rapid sequential actions use confirmed ref, live=' + live, async () => {
      const f = ui({ live }); await f.like(); await f.like(); assert.equal(f.calls[1][2], false);
      assert.equal(f.state.count, 10); assert.equal(f.state.liked, false); assert.equal(f.state.reaction, null);
      await f.react('fire'); await f.react('love'); assert.equal(f.state.count, 11);
    });
    for (const failure of [false, true]) await test('Departed card ignores response/error, live=' + live + ', error=' + failure, async () => {
      const d = deferred(), f = ui({ live, write: () => d.promise }); const before = JSON.stringify(f.cache);
      const promise = f.react('fire'); await tick(); f.stale();
      if (failure) d.reject(new Error('private detail')); else d.resolve(live ? true : { userId: OWNER, postId: POST, liked: true, reactionType: 'fire' });
      await promise; assert.equal(f.state.liked, false); assert.equal(f.alerts.length, 0); assert.equal(JSON.stringify(f.cache), before);
    });
    for (const phase of (live ? [1, 2, 3, 4] : [1, 2])) await test('Departed during query cancellation ' + phase + ', live=' + live, async () => {
      const f = ui({ live, cancel: (count, stale) => { if (count === phase) stale(); } });
      const before = JSON.stringify(f.cache); await f.like();
      assert.equal(JSON.stringify(f.cache), before); assert.equal(f.alerts.length, 0); assert.equal(f.state.liked, false);
      assert.equal(f.calls.length, phase <= (live ? 2 : 1) ? 0 : 1);
    });
    await test('Failure preserves confirmed UI and permits retry, live=' + live, async () => {
      let fail = true;
      const f = ui({ live, liked: true, reaction: 'love', write: (...args) => {
        if (fail) throw new Error('private backend details');
        return live ? args[2] : { userId: args[0], postId: args[1], liked: args[2], reactionType: args[3] };
      } });
      await f.react('fire'); assert.equal(f.state.reaction, 'love'); assert.equal(f.state.count, 10);
      assert.equal(f.alerts.length, 1); assert.doesNotMatch(JSON.stringify(f.alerts), /private backend/);
      assert.equal(f.state.pending, false); fail = false; await f.react('fire');
      assert.equal(f.state.reaction, 'fire'); assert.equal(f.state.count, 10);
    });
  }
  for (const result of [false, undefined, null, 'true', {}]) await test('Invalid live acknowledgement leaves state intact: ' + JSON.stringify(result), async () => {
    const f = ui({ write: () => result }); await f.react('fire'); assert.equal(f.state.liked, false); assert.equal(f.alerts.length, 1);
  });
  for (const value of [null, {}, { userId: OTHER }, { postId: OTHER }, { liked: false }, { reactionType: 'love' }]) await test('Invalid local acknowledgement leaves state intact: ' + JSON.stringify(value), async () => {
    const f = ui({ live: false, write: () => value === null || Object.keys(value).length === 0 ? value : { userId: OWNER, postId: POST, liked: true, reactionType: 'fire', ...value } });
    await f.react('fire');
    assert.equal(f.state.liked, false); assert.equal(f.alerts.length, 1);
  });
  await test('Background invalidation error does not undo confirmed state', async () => {
    const f = ui({ live: false, invalidate: () => { throw new Error('refresh failed'); } });
    await f.like(); await tick(); assert.equal(f.state.liked, true); assert.equal(f.alerts.length, 0);
  });
  for (const phase of ['feed', 'detail', 'local']) await test('Cache failure preserves successful persistence: ' + phase, async () => {
    const f = ui({ live: phase !== 'local', cache: name => { if (name === phase) throw new Error('cache failed'); } });
    await f.react('fire'); assert.equal(f.state.liked, true); assert.equal(f.state.reaction, 'fire');
    assert.equal(f.state.count, 11); assert.equal(f.state.pending, false); assert.equal(f.alerts.length, 0);
  });
  for (const live of [true, false]) await test('Post-write read cancellation failure preserves confirmed state, live=' + live, async () => {
    const f = ui({ live, cancel: count => { if (count === (live ? 3 : 2)) throw new Error('cancel failed'); } });
    await f.like(); assert.equal(f.state.liked, true); assert.equal(f.state.count, 11); assert.equal(f.alerts.length, 0);
  });
  for (const globals of [{ liveCurrentUserId: '' }, { canUseLiveIdentity: false }]) await test('Missing identity never writes: ' + JSON.stringify(globals), async () => {
    const f = ui({ globals }); await f.like(); assert.equal(f.calls.length, 0); assert.equal(f.alerts.length, 1);
  });
  await test('Unmounted card and unknown emoji never dispatch', async () => {
    const f = ui(); await f.react('unknown'); assert.equal(f.calls.length, 0);
    f.stale(); await f.like(); f.open(); assert.equal(f.calls.length, 0); assert.equal(f.alerts.length, 0);
  });
  await test('Each cached entry uses its own state and repeated confirmation is idempotent', async () => {
    for (const liked of [true, false]) {
      const before = item(!liked, 'love'), after = apply(before, POST, liked, liked ? 'fire' : null);
      assert.equal(after.likes, before.likes + (liked ? 1 : -1));
      assert.deepEqual(JSON.parse(JSON.stringify(apply(after, POST, liked, liked ? 'fire' : null))), JSON.parse(JSON.stringify(after)));
      assert.equal(apply(before, OTHER, liked, null), before);
    }
    const f = ui(); await f.react('fire'); assert.equal(f.cache.feed[0].likes, 11); assert.equal(f.cache.detail.likes, 11); assert.equal(f.cache.feed[1].likes, 10);
  });
  await test('UI key includes authenticated owner, profile, source and post', async () => {
    const key = variableInitializer(file, 'cardKey').node.getText(source);
    for (const expected of ['authUserId', 'currentUser.id', 'dataSourceMode', 'props.post.id', 'props.post.source']) assert.ok(key.includes(expected));
    assert.match(source.text, /if \(!pendingReactionRef\.current && !localReactionReadBlocked\)/);
  });
  await test('Actual PostCard action reaches account-bound regular post API', async () => {
    const a = api(), f = ui({ write: (...args) => a.api.likeLivePost(...args) });
    await f.react('fire'); assert.equal(f.state.reaction, 'fire'); assert.equal(a.base.state.rows.post_reactions[0].reaction, 'fire');
    assert.ok(a.calls.every(call => call.identity === OWNER)); assert.equal(f.alerts.length, 0);
  });
  const failed = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ status: failed.length ? 'FAIL' : 'PASS', tests: results.length, passed: results.length - failed.length,
    boundary: 'Actual client functions and PostCard handlers with isolated transport/storage. No network, SQL/RLS execution or native device.', failures: failed }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}
module.exports = { ui };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
