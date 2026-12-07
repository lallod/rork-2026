const assert = require('node:assert/strict');
const { loadLocalFeedStore } = require('./lib/draft-encryption-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { ui } = require('./post-reaction-safety-check.cjs');
const file = 'rork-2026-main/expo/lib/feed/localLikes.ts';
const key = 'kurdlove_local_post_likes';
const results = [];
const row = (userId = 'owner-a', postId = 'post-a', extra = {}) => ({ userId, postId, liked: true,
  reactionType: 'love', updatedAt: '2026-09-14T00:00:00.000Z', ...extra });
const copy = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(initial = null, hooks = {}) {
  let stored = initial, reads = 0;
  const writes = [];
  const api = loadLocalFeedStore(file, { imports: {
    '@react-native-async-storage/async-storage': { default: {
      async getItem(name) { assert.equal(name, key); const value = stored; await hooks.read?.(++reads); return value; },
      async setItem(name, value) {
        assert.equal(name, key); writes.push(value); await hooks.beforeWrite?.(writes.length);
        stored = value; await hooks.afterWrite?.(writes.length);
      },
    } },
  } });
  return { api, writes, reads: () => reads, raw: () => stored, rows: () => JSON.parse(stored), replace(value) { stored = value; } };
}
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  const malformed = ['', ' ', '{broken', 'null', 'false', '1', '"text"', '{}', '[null]', '[[]]',
    JSON.stringify(row()), JSON.stringify({ version: 2, likes: [row()] }),
    ...[{}, { userId: '' }, { postId: ' post-a ' }, { userId: 1 }, { liked: 'true' },
      { reactionType: false }, { reactionType: '' }, { liked: false, reactionType: 'love' },
      { updatedAt: '' }, { updatedAt: null }, { updatedAt: 'not-a-date' }].map(patch => JSON.stringify([Object.keys(patch).length ? row('owner-a', 'post-a', patch) : {}])),
    JSON.stringify([row(), row()]), JSON.stringify([row(), row('owner-b', 'post-b', { liked: 1 })])];
  for (const [index, raw] of malformed.entries()) await check(`Invalid store ${index + 1} never becomes empty or gets overwritten`, async () => {
    const f = fixture(raw);
    await assert.rejects(f.api.fetchLocalPostLikes('owner-a'));
    await assert.rejects(f.api.fetchLocalPostLike('owner-a', 'post-a'));
    await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', true, 'fire'));
    assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
  });
  for (const initial of [null, '[]']) await check(`Missing or empty store ${initial} remains usable`, async () => {
    const f = fixture(initial);
    assert.deepEqual(copy(await f.api.fetchLocalPostLikes('owner-a')), []);
    assert.equal(await f.api.fetchLocalPostLike('owner-a', 'post-a'), null);
    assert.equal(f.writes.length, 0);
    const saved = await f.api.saveLocalPostLike('owner-a', 'post-a', true);
    assert.equal(saved.reactionType, null); assert.equal(f.rows().length, 1);
  });
  for (const invalid of ['', ' a ', ' ', 1, null, undefined, {}, []]) {
    await check(`Invalid owner rejected before I/O: ${JSON.stringify(invalid)}`, async () => {
      const f = fixture();
      await assert.rejects(f.api.fetchLocalPostLikes(invalid));
      await assert.rejects(f.api.fetchLocalPostLike(invalid, 'post-a'));
      await assert.rejects(f.api.saveLocalPostLike(invalid, 'post-a', true));
      assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
    });
    await check(`Invalid post rejected before I/O: ${JSON.stringify(invalid)}`, async () => {
      const f = fixture();
      await assert.rejects(f.api.fetchLocalPostLike('owner-a', invalid));
      await assert.rejects(f.api.saveLocalPostLike('owner-a', invalid, true));
      assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
    });
  }
  for (const liked of [null, undefined, 0, 1, 'true', {}]) await check(`Invalid desired state ${JSON.stringify(liked)}`, async () => {
    const f = fixture(); await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', liked));
    assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const reaction of ['', 'future', ' love ', {}, 1, false]) await check(`Invalid submitted reaction ${JSON.stringify(reaction)}`, async () => {
    const f = fixture(); await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', true, reaction));
    await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', false, reaction));
    assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const reaction of [null, 'like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful']) await check(`Repeat-safe write, read and unlike: ${reaction}`, async () => {
    const f = fixture();
    await f.api.saveLocalPostLike('owner-a', 'post-a', true, reaction);
    await f.api.saveLocalPostLike('owner-a', 'post-a', true, reaction);
    assert.equal(f.rows().length, 1);
    assert.equal((await f.api.fetchLocalPostLike('owner-a', 'post-a')).reactionType, reaction);
    await f.api.saveLocalPostLike('owner-a', 'post-a', false, reaction);
    assert.equal(f.rows()[0].liked, false); assert.equal(f.rows()[0].reactionType, null);
  });
  await check('Other owners, unknown metadata, target metadata and row order survive updates', async () => {
    const rows = [row('owner-b', 'post-a', { future: { keep: [1] } }), row('owner-a', 'post-a', { extra: false }),
      row('owner-a', 'post-b', { reactionType: 'future-reaction' })];
    const f = fixture(JSON.stringify(rows));
    await f.api.saveLocalPostLike('owner-a', 'post-a', false);
    assert.deepEqual(f.rows()[0], rows[0]); assert.deepEqual(f.rows()[2], rows[2]); assert.equal(f.rows()[1].extra, false);
    assert.equal((await f.api.fetchLocalPostLikes('owner-b')).length, 1);
    assert.equal(await f.api.fetchLocalPostLike('owner-c', 'post-a'), null);
  });
  await check('Composite IDs cannot collide through separator characters', async () => {
    const f = fixture(JSON.stringify([row('a:b', 'c'), row('a', 'b:c')]));
    await f.api.saveLocalPostLike('a:b', 'c', false);
    assert.equal(f.rows()[0].liked, false); assert.equal(f.rows()[1].liked, true);
  });
  for (const kind of ['same-pair', 'same-owner', 'other-owner']) await check(`Concurrent writes preserve both operations: ${kind}`, async () => {
    const start = deferred(), resume = deferred();
    const f = fixture(null, { async read(count) { if (count === 1) { start.resolve(); await resume.promise; } } });
    const a = f.api.saveLocalPostLike('owner-a', 'post-a', true, 'fire'); await start.promise;
    const b = f.api.saveLocalPostLike(kind === 'other-owner' ? 'owner-b' : 'owner-a', kind === 'same-owner' ? 'post-b' : 'post-a', false);
    await new Promise(done => setImmediate(done)); assert.equal(f.reads(), 1); assert.equal(f.writes.length, 0);
    resume.resolve(); await Promise.all([a, b]);
    assert.equal(f.rows().length, kind === 'same-pair' ? 1 : 2);
    assert.equal(f.rows().find(r => r.userId === 'owner-a' && r.postId === 'post-a').liked, kind !== 'same-pair');
    assert.equal(f.writes.length, 2);
  });
  await check('Reads begun after accepted writes wait for the queued result', async () => {
    const start = deferred(), resume = deferred();
    const f = fixture(null, { async beforeWrite() { start.resolve(); await resume.promise; } });
    const save = f.api.saveLocalPostLike('owner-a', 'post-a', true, 'fire'); await start.promise;
    let done = false;
    const read = f.api.fetchLocalPostLike('owner-a', 'post-a').then(value => { done = true; return value; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(done, false);
    resume.resolve(); await save; assert.equal((await read).reactionType, 'fire');
  });
  for (const phase of ['read', 'beforeWrite', 'afterWrite']) await check(`Queue recovers after ${phase} failure without replay or rollback`, async () => {
    const original = JSON.stringify([row('owner-b')]);
    const f = fixture(original, { [phase]: async count => { if (count === 1) throw new Error('isolated failure'); } });
    await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', true, 'fire'));
    assert.equal(f.writes.length, phase === 'read' ? 0 : 1);
    if (phase !== 'afterWrite') assert.equal(f.raw(), original);
    else assert.equal((await f.api.fetchLocalPostLike('owner-a', 'post-a')).reactionType, 'fire');
    await f.api.saveLocalPostLike('owner-c', 'post-c', true, 'love');
    assert.deepEqual(f.rows().find(r => r.userId === 'owner-b'), row('owner-b'));
    assert.equal(f.rows().filter(r => r.userId === 'owner-c').length, 1);
  });
  await check('Failed malformed read can be retried after storage is externally restored', async () => {
    const f = fixture('{broken'); await assert.rejects(f.api.saveLocalPostLike('owner-a', 'post-a', true));
    f.replace(JSON.stringify([row()])); await f.api.saveLocalPostLike('owner-a', 'post-a', false);
    assert.equal(f.rows()[0].liked, false);
  });
  await check('Loading/error UI blocks like, emoji and popup even when handlers are called directly', async () => {
    const f = ui({ live: false, globals: { localReactionReadBlocked: true } });
    await f.like(); await f.react('fire'); f.open();
    assert.equal(f.calls.length, 0); assert.equal(f.alerts.length, 0); assert.equal(f.state.liked, false);
  });
  await check('Actual PostCard handler preserves state and malformed bytes when corruption occurs after loading', async () => {
    const storage = fixture('{broken'); const f = ui({ live: false, write: storage.api.saveLocalPostLike });
    await f.like(); assert.equal(f.state.liked, false); assert.equal(f.state.count, 10);
    assert.equal(f.alerts.length, 1); assert.equal(storage.writes.length, 0); assert.equal(storage.raw(), '{broken');
  });
  await check('Actual PostCard handler reaches strict persistence and succeeds on retry', async () => {
    const storage = fixture('{broken'); const f = ui({ live: false, write: storage.api.saveLocalPostLike });
    await f.react('fire'); storage.replace('[]'); await f.react('fire');
    assert.equal(f.state.reaction, 'fire'); assert.equal(f.state.count, 11);
    assert.equal(storage.rows().length, 1); assert.equal(storage.rows()[0].reactionType, 'fire');
    await f.like(); assert.equal(f.state.liked, false); assert.equal(storage.rows()[0].reactionType, null);
  });
  const failures = results.filter(result => result.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', tests: results.length,
    passed: results.length - failures.length, boundary: 'Actual source, isolated AsyncStorage and UI handlers; no real data or network.', failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
