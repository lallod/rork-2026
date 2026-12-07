const assert = require('node:assert/strict');
const { loadLocalFeedStore } = require('./lib/draft-encryption-fixture.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { storyLikeUI } = require('./synthetic-activity-safety-check.cjs');
const { ui: commentUI } = require('./synthetic-comment-safety-check.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const copy = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(kind, initial = null, hooks = {}) {
  let raw = initial, reads = 0;
  const writes = [], ids = kind === 'Story' ? ['userId', 'storyId'] : ['userId', 'postId', 'commentId'];
  const row = (values = [], extra = {}) => ({ ...Object.fromEntries(ids.map((id, i) => [id, values[i] ?? `id-${i}`])), liked: true, updatedAt: '2026-09-15T00:00:00.000Z', ...extra });
  const api = loadLocalFeedStore(`rork-2026-main/expo/lib/feed/local${kind}Likes.ts`, { imports: {
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { assert.equal(key, `kurdlove_local_${kind.toLowerCase()}_likes`); const value = raw; await hooks.read?.(++reads); return value; },
      async setItem(key, value) { assert.equal(key, `kurdlove_local_${kind.toLowerCase()}_likes`); writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
    } },
  } });
  const values = ids.map((_, i) => `id-${i}`);
  return { api, ids, values, row, writes, reads: () => reads, raw: () => raw, rows: () => JSON.parse(raw), replace: value => { raw = value; },
    fetch: (v = values) => kind === 'Story' ? api.fetchLocalStoryLike(...v) : api.fetchLocalCommentLikes(...v.slice(0, 2)),
    save: (v = values, liked = true) => api[`saveLocal${kind}Like`](...v, liked),
  };
}
async function main() {
  for (const kind of ['Story', 'Comment']) {
    const base = fixture(kind);
    const badRows = [null, [], {}, { liked: 'true' }, { updatedAt: '' }, { updatedAt: 'bad' }, { updatedAt: 1 },
      ...base.ids.flatMap(id => ['', ' id ', 1, null].map(value => ({ [id]: value })))];
    const malformed = ['', ' ', '{broken', 'null', '{}', 'false', '1', '"text"',
      ...badRows.map(patch => JSON.stringify([patch && !Array.isArray(patch) && Object.keys(patch).length ? base.row([], patch) : patch])),
      JSON.stringify([base.row(), base.row()]), JSON.stringify([base.row(), base.row(['other-owner'], { liked: 0 })])];
    for (const [i, raw] of malformed.entries()) await check(`${kind}: malformed store ${i} preserved byte-for-byte`, async () => {
      const f = fixture(kind, raw); await assert.rejects(f.fetch()); await assert.rejects(f.save());
      assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
    });
    for (const initial of [null, '[]']) await check(`${kind}: missing/empty store ${initial} and repeat-safe like/unlike`, async () => {
      const f = fixture(kind, initial);
      assert.deepEqual(copy(await f.fetch()), kind === 'Story' ? false : []);
      await f.save(); await f.save(); assert.equal(f.rows().length, 1);
      await f.save(undefined, false); assert.equal(f.rows()[0].liked, false);
    });
    for (const [index, id] of base.ids.entries()) for (const bad of ['', ' ', ' a ', 1, null, undefined, {}, []]) await check(`${kind}: invalid ${id} ${JSON.stringify(bad)} before I/O`, async () => {
      const f = fixture(kind), values = [...f.values]; values[index] = bad;
      await assert.rejects(f.save(values));
      if (index < 2) await assert.rejects(f.fetch(values));
      assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
    });
    for (const bad of [null, 0, 1, 'true', {}, []]) await check(`${kind}: invalid liked ${JSON.stringify(bad)}`, async () => {
      const f = fixture(kind); await assert.rejects(f.save(undefined, bad)); assert.equal(f.reads(), 0);
    });
    await check(`${kind}: unknown metadata and other owners preserved in original row order`, async () => {
      const rows = [base.row(['other-owner'], { extra: [1, 2] }), base.row([], { extra: false }), base.row(['third-owner'])];
      const f = fixture(kind, JSON.stringify(rows)); await f.save(undefined, false);
      assert.deepEqual(f.rows()[0], rows[0]); assert.deepEqual(f.rows()[2], rows[2]); assert.equal(f.rows()[1].extra, false);
      assert.deepEqual(copy(await f.fetch(['missing-owner', ...f.values.slice(1)])), kind === 'Story' ? false : []);
    });
    await check(`${kind}: separator-containing and profile-photo IDs remain distinct`, async () => {
      const f = fixture(kind), a = ['a:b', 'c', 'comment'], b = ['a', 'b:c', 'comment'];
      await f.save(a.slice(0, f.ids.length)); await f.save(b.slice(0, f.ids.length));
      await f.save(['owner', 'profile-photo:owner:https://example.com/photo.jpg?x=1', 'comment'].slice(0, f.ids.length));
      assert.equal(f.rows().length, 3); await f.fetch();
    });
    for (const variant of ['same', 'owner', 'target']) await check(`${kind}: concurrent ${variant} writes serialized`, async () => {
      const start = deferred(), resume = deferred();
      const f = fixture(kind, null, { async read(count) { if (count === 1) { start.resolve(); await resume.promise; } } });
      const a = f.save(); await start.promise; const values = [...f.values];
      if (variant !== 'same') values[variant === 'owner' ? 0 : values.length - 1] = 'different';
      const b = f.save(values, false); await tick(); assert.equal(f.reads(), 1);
      resume.resolve(); await Promise.all([a, b]);
      assert.equal(f.rows().length, variant === 'same' ? 1 : 2); assert.equal(f.writes.length, 2);
      assert.equal(f.rows().find(r => f.ids.every((id, i) => r[id] === f.values[i])).liked, variant !== 'same');
    });
    await check(`${kind}: reads wait for accepted writes`, async () => {
      const start = deferred(), resume = deferred();
      const f = fixture(kind, null, { async beforeWrite() { start.resolve(); await resume.promise; } });
      const save = f.save(); await start.promise; let done = false;
      const read = f.fetch().then(value => { done = true; return value; }); await tick(); assert.equal(done, false);
      resume.resolve(); await save; const value = await read; assert.equal(kind === 'Story' ? value : value[0].liked, true);
    });
    for (const phase of ['read', 'beforeWrite', 'afterWrite']) await check(`${kind}: ${phase} failure does not replay/rollback or poison queue`, async () => {
      const original = JSON.stringify([base.row(['other-owner'])]);
      const f = fixture(kind, original, { [phase]: async n => { if (n === 1) throw Error('isolated failure'); } });
      await assert.rejects(f.save()); assert.equal(f.writes.length, phase === 'read' ? 0 : 1);
      if (phase !== 'afterWrite') assert.equal(f.raw(), original);
      else assert.equal(f.rows().length, 2);
      await f.save(['third-owner', ...f.values.slice(1)]);
      assert.deepEqual(f.rows().find(r => r.userId === 'other-owner'), base.row(['other-owner']));
    });
    await check(`${kind}: retry only after external restoration, no automatic destructive repair`, async () => {
      const f = fixture(kind, '{broken'); await assert.rejects(f.save()); f.replace('[]'); await f.save(); assert.equal(f.rows().length, 1);
    });
  }
  for (const kind of ['Story', 'Comment']) {
    const make = globals => kind === 'Story' ? storyLikeUI({ local: true, globals }) : commentUI('like', { local: true, globals });
    await check(`${kind} actual handler: blocked read cannot write`, async () => {
      const f = make(kind === 'Story' ? { storyLikeReadBlocked: true } : { isLikeReadBlocked: true }); await f.run(); assert.equal(f.writes.length, 0);
    });
    await check(`${kind} actual handler: corruption after initial read preserves data and UI`, async () => {
      const storage = fixture(kind, '{broken'), f = make({ [`saveLocal${kind}Like`]: storage.api[`saveLocal${kind}Like`] });
      await f.run(); assert.equal(storage.raw(), '{broken'); assert.equal(storage.writes.length, 0);
      assert.equal(f.effects.some(e => ['liked', 'setLiked'].includes(e[0])), false);
      storage.replace('[]'); await f.run(); assert.equal(storage.rows()[0].liked, true);
    });
    await check(`${kind} actual handler: invalid confirmation cannot appear successful`, async () => {
      const f = make({ [`saveLocal${kind}Like`]: async () => ({ liked: true }) }); await f.run();
      assert.equal(f.effects.some(e => ['liked', 'setLiked'].includes(e[0])), false);
    });
    await check(`${kind} actual handler: double dispatch and stale completion`, async () => {
      const gate = deferred(), storage = fixture(kind), f = make({ [`saveLocal${kind}Like`]: async (...args) => { await gate.promise; return storage.api[`saveLocal${kind}Like`](...args); } });
      const a = f.run(); await tick(); await f.run(); f.stale(); gate.resolve(); await a;
      assert.equal(storage.writes.length, 1); assert.equal(f.effects.some(e => ['liked', 'setLiked', 'cache'].includes(e[0])), false);
    });
    for (const fail of ['cancel-after-write', 'cache']) await check(`${kind} actual handler: ${fail} cannot invalidate confirmed save`, async () => {
      let cancels = 0;
      const f = make({ queryClient: { cancelQueries: async () => { if (++cancels === 2 && fail === 'cancel-after-write') throw Error('cache'); },
        setQueryData: () => { if (fail === 'cache') throw Error('cache'); } } });
      await f.run(); assert.equal(f.effects.some(e => ['liked', 'setLiked'].includes(e[0]) && e[1] === true), true);
      assert.equal(f.effects.some(e => ['notice', 'showAppAlert'].includes(e[0])), false);
    });
  }
  await check('Local comment under live mode uses local persistence and local query key', async () => {
    const f = commentUI('like', { local: true, globals: { dataSourceMode: 'live' } }); await f.run();
    assert.equal(f.writes.length, 1); assert.equal(f.writes[0][2], 'local-comment-fixture');
    assert.ok([...f.cache.keys()].some(key => key.includes('local')));
  });
  await check('Live profile-photo story uses local persistence and local query key', async () => {
    const f = storyLikeUI({ local: true, globals: { isLiveMode: true, isProfilePhotoStory: true } }); await f.run();
    assert.equal(f.writes.length, 1); assert.ok(f.effects.some(e => e[0] === 'cache' && e[1][0] === 'local-like'));
  });
  for (const kind of ['Story', 'Comment']) for (const phase of ['before', 'after']) await check(`${kind} actual query rejects ${phase} account/signal cancellation`, async () => {
    const story = kind === 'Story', file = story ? 'rork-2026-main/expo/app/story-viewer.tsx' : 'rork-2026-main/expo/components/CommentsSheet.tsx';
    const { node, source } = variableInitializer(file, story ? 'storyLikeQuery' : 'localCommentLikesQuery');
    const signal = { aborted: phase === 'before' }; let current = true, reads = 0;
    const account = { isCurrent: () => current };
    const options = evaluate(`module.exports = ${node.getText(source)}`, 'like-query.ts', { globals: {
      useQuery: value => value, queryKeys: loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys,
      liveCurrentUserId: 'owner', storyLikeId: 'story', postId: 'post', hasMissingStory: false, isCurrentUserLoading: false,
      isLiveMode: false, isProfilePhotoStory: false, usingLiveComments: false, visible: true,
      storyInteractionAccount: account, threadAccount: account,
      [story ? 'fetchLocalStoryLike' : 'fetchLocalCommentLikes']: async () => { reads++; current = false; signal.aborted = true; return story ? true : []; },
    } });
    await assert.rejects(options.queryFn({ signal })); assert.equal(reads, phase === 'before' ? 0 : 1);
  });
  const failures = results.filter(r => r.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', tests: results.length, passed: results.length - failures.length,
    boundary: 'Actual source with isolated storage, query and UI dependencies; no real data/network or cross-runtime transaction proof.', failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
