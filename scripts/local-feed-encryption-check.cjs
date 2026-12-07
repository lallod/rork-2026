const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { draftEncryptionFixture, loadLocalFeedStore } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const MAX = 2_000_000;
const root = 'rork-2026-main/expo/lib/feed/';
const stamp = '2026-10-04T12:00:00.000Z';
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const post = (id = 'post-a', extra = {}) => ({ id, userId: 'owner-a', userName: 'Member', userAvatar: '', userVerified: false,
  userPremium: false, content: 'Private post ' + id, hashtags: [], likes: 0, comments: 0, shares: 0, reactions: [], timeAgo: 'Now', saved: false, liked: false, ...extra });
const story = (id = 'story-a', extra = {}) => ({ id, userId: 'owner-a', userName: 'Member', userAvatar: '', seen: false,
  hasNew: true, isOwn: true, caption: 'Private story ' + id, ...extra });
const comment = (id = 'local-comment-a', extra = {}) => ({ id, postId: 'post-a', userId: 'owner-a', userName: 'Member', userAvatar: '',
  text: 'Private comment', timeAgo: 'Now', likes: 0, liked: false, replies: [], createdAt: stamp, ...extra });
const definitions = [
  { name: 'posts', file: 'localFeed', key: 'kurdlove_local_feed_posts', row: post, original: () => [post()], empty: [],
    read: f => f.api.fetchLocalFeedPosts(), write: f => f.api.prependLocalFeedPost(post('post-b')),
    change: f => f.api.removeLocalFeedPost('post-a', 'owner-a'), noOp: f => f.api.prependLocalFeedPost(post()) },
  { name: 'stories', file: 'localFeed', key: 'kurdlove_local_stories', row: story, original: () => [story()], empty: [],
    read: f => f.api.fetchLocalStories(), write: f => f.api.prependLocalStory(story('story-b')),
    change: f => f.api.removeLocalStory('story-a', 'owner-a'), noOp: f => f.api.prependLocalStory(story()) },
  { name: 'comments', file: 'localComments', key: 'kurdlove_local_post_comments', row: comment, original: () => [comment()], empty: [],
    read: f => f.api.fetchLocalPostComments('post-a'), write: f => f.api.prependLocalPostComment(comment('local-comment-b')),
    change: f => f.api.removeLocalPostComment('post-a', 'local-comment-a', 'owner-a'), noOp: f => f.api.prependLocalPostComment(comment()) },
  { name: 'post likes', file: 'localLikes', key: 'kurdlove_local_post_likes', empty: [],
    original: () => [{ userId: 'owner-a', postId: 'post-a', liked: true, reactionType: 'love', updatedAt: stamp }],
    read: f => f.api.fetchLocalPostLikes('owner-a'), write: f => f.api.saveLocalPostLike('owner-a', 'post-b', true, 'love'),
    change: f => f.api.saveLocalPostLike('owner-a', 'post-a', false), noOp: f => f.api.saveLocalPostLike('owner-a', 'post-a', true, 'love') },
  { name: 'comment likes', file: 'localCommentLikes', key: 'kurdlove_local_comment_likes', empty: [],
    original: () => [{ userId: 'owner-a', postId: 'post-a', commentId: 'comment-a', liked: true, updatedAt: stamp }],
    read: f => f.api.fetchLocalCommentLikes('owner-a', 'post-a'), write: f => f.api.saveLocalCommentLike('owner-a', 'post-a', 'comment-b', true),
    change: f => f.api.saveLocalCommentLike('owner-a', 'post-a', 'comment-a', false), noOp: f => f.api.saveLocalCommentLike('owner-a', 'post-a', 'comment-a', true) },
  { name: 'story likes', file: 'localStoryLikes', key: 'kurdlove_local_story_likes', empty: false,
    original: () => [{ userId: 'owner-a', storyId: 'story-a', liked: true, updatedAt: stamp }],
    read: f => f.api.fetchLocalStoryLike('owner-a', 'story-a'), write: f => f.api.saveLocalStoryLike('owner-a', 'story-b', true),
    change: f => f.api.saveLocalStoryLike('owner-a', 'story-a', false), noOp: f => f.api.saveLocalStoryLike('owner-a', 'story-a', true) },
  { name: 'hidden posts', file: 'localHiddenPosts', key: 'kurdlove_local_hidden_posts', empty: [],
    original: () => [{ userId: 'owner-a', postId: 'post-a', hiddenAt: stamp }],
    read: f => f.api.fetchLocalHiddenPostIds('owner-a'), write: f => f.api.hideLocalFeedPost('owner-a', 'post-b'),
    change: f => f.api.unhideLocalFeedPost('owner-a', 'post-a'), noOp: f => f.api.hideLocalFeedPost('owner-a', 'post-a') },
];
function fixture(d, platform, options = {}) {
  const memory = options.memory ?? new Map(), calls = [], state = { hook: async () => {} };
  const storage = options.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); memory.delete(key); },
    async getAllKeys() { return [...memory.keys()]; },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage, platform);
  const runtime = () => loadLocalFeedStore(root + d.file + '.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.some(v => typeof v === 'string' && v.includes('[hidden-qa]')) },
  } }, protection);
  return { memory, storage, protection, calls, state, runtime, api: runtime(), seed: raw => memory.set(d.key, raw), raw: () => memory.get(d.key),
    decoded: () => protection.api.readDraftRecord(d.key, memory.get(d.key), MAX), value: () => protection.readRecord(d.key, MAX),
    writes: () => calls.filter(x => x[0] === 'set').length };
}
const results = [];
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 15000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
async function main() {
  for (const d of definitions) for (const platform of ['ios', 'android', 'web']) {
    const check = (name, run) => test(`${platform}/${d.name}: ${name}`, run);
    await check('absent data does not create keys or records', async () => {
      const f = fixture(d, platform); f.protection.state.available = false;
      assert.deepEqual(copy(await d.read(f)), d.empty); assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new write is encrypted natively and survives a runtime restart', async () => {
      const f = fixture(d, platform); await d.write(f); assert.deepEqual([...f.memory.keys()], [d.key]);
      if (platform !== 'web') { assert.equal(JSON.parse(f.raw()).format, 'kurdlove.private-draft'); assert.ok(!f.raw().includes('owner-a')); }
      else assert.equal(f.protection.state.calls.length, 0);
      const before = copy(await d.read(f)); f.api = f.runtime(); assert.deepEqual(copy(await d.read(f)), before);
    });
    await check('legacy migration preserves exact bytes and unknown Unicode metadata', async () => {
      const f = fixture(d, platform), rows = d.original(); rows[0].future = { text: '\u0626\u06ce\u0645\u06d5', retained: true };
      const raw = JSON.stringify(rows, null, 2); f.seed(raw); await d.read(f); assert.equal(await f.decoded(), raw);
      const stored = f.raw(), writes = f.writes(); f.api = f.runtime(); await d.read(f); assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    await check('same-state retry preserves original timestamp/metadata and ciphertext', async () => {
      const f = fixture(d, platform), rows = d.original(); rows[0].future = true; const raw = JSON.stringify(rows, null, 2); f.seed(raw);
      await d.noOp(f); assert.equal(await f.decoded(), raw); const stored = f.raw(), writes = f.writes(); await d.noOp(f);
      assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    for (const raw of ['', ' ', 'null', 'false', '1', '{broken', '{}', '[null]', '[{}]']) await check(`corrupt original is not erased: ${raw}`, async () => {
      const f = fixture(d, platform); f.seed(raw); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes() + f.protection.secrets.size, 0);
    });
    for (const phase of ['get', 'set', 'ack']) await check(`${phase} failure preserves data and retry identity`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async current => { if (current === phase) throw Error('disk failed'); };
      await assert.rejects(d.write(f)); if (phase !== 'ack') assert.equal(f.raw(), raw);
      f.state.hook = async () => {}; await d.write(f); assert.equal((await f.value()).length, 2);
      const writes = f.writes(); await d.write(f); assert.equal(f.writes(), writes);
    });
    await check('read migration and later mutation are ordered on the same queue', async () => {
      const f = fixture(d, platform), gate = deferred(), entered = deferred(); f.seed(JSON.stringify(d.original())); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = d.read(f); await entered.promise; const second = d.write(f), third = d.change(f);
      gate.resolve(); await Promise.all([first, second, third]); const value = await f.value();
      assert.equal(value.length, d.name.includes('likes') ? 2 : 1);
      if (d.name.includes('likes')) assert.equal(value.find(x => x.updatedAt === stamp)?.liked, undefined);
    });
    await check('different owner metadata survives mutation', async () => {
      const f = fixture(d, platform), other = { ...d.original()[0], userId: 'other-owner', future: { keep: true } };
      if (other.id) other.id += '-other'; f.seed(JSON.stringify([other])); await d.write(f);
      assert.deepEqual((await f.value()).find(x => x.userId === 'other-owner'), other);
    });
    if (d.name !== 'hidden posts') await check('duplicate stored identity is preserved as an error', async () => {
      const f = fixture(d, platform), rows = d.original(); rows.push({ ...rows[0], future: true }); const raw = JSON.stringify(rows); f.seed(raw);
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
    });
    for (const over of [false, true]) await check(`Unicode payload ${over ? 'over' : 'at'} limit`, async () => {
      const f = fixture(d, platform), rows = d.original(); rows[0].future = ''; rows[0].future = '\u0626'.repeat(MAX - JSON.stringify(rows).length + Number(over));
      const raw = JSON.stringify(rows); f.seed(raw);
      if (over) { await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0); }
      else { await d.read(f); assert.equal(await f.decoded(), raw); }
    });
    if (platform === 'web') continue;
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) await check(`migration failure at ${phase} preserves original`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.protection.state.hook = async current => { if (current === phase) throw Error('secret provider detail'); };
      await assert.rejects(d.read(f), error => !error.message.includes('secret provider detail')); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
      f.protection.state.hook = async () => {}; await d.read(f); assert.equal(await f.decoded(), raw);
    });
    for (const fault of ['missing-key', 'bad-key', 'wrong-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) await check(`${fault} does not authorize reset`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f);
      const key = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(d.key).digest('hex');
      if (fault === 'missing-key') f.protection.secrets.clear();
      if (fault === 'bad-key') f.protection.secrets.set(key, 'bad');
      if (fault === 'wrong-key') f.protection.secrets.set(key, 'ab'.repeat(32));
      if (fault === 'unavailable') f.protection.state.available = false;
      if (fault === 'tampered') { const v = JSON.parse(f.raw()), bytes = Buffer.from(v.combined, 'base64'); bytes[18] ^= 1; v.combined = bytes.toString('base64'); f.seed(JSON.stringify(v)); }
      if (fault === 'truncated') f.seed(f.raw().slice(0, -8));
      if (fault === 'future-envelope') f.seed(JSON.stringify({ ...JSON.parse(f.raw()), version: 99 }));
      const raw = f.raw(), writes = f.writes(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), writes); assert.ok(!f.calls.some(x => x[0] === 'remove'));
    });
    for (const phase of ['encrypt', 'decrypt']) await check(`replacement during ${phase} is not overwritten`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f); const replacement = JSON.stringify(d.original(), null, 2);
      f.protection.state.hook = async current => { if (current === phase) f.seed(replacement); };
      await assert.rejects(phase === 'encrypt' ? d.write(f) : d.read(f)); assert.equal(f.raw(), replacement);
    });
    await check('ciphertext is bound to its address even with copied key', async () => {
      const f = fixture(d, platform), other = d.key + '.other', key = address => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex');
      await f.protection.api.writeDraftRecord(other, null, JSON.stringify(d.original()), MAX, () => {});
      f.seed(f.memory.get(other)); f.protection.secrets.set(key(d.key), f.protection.secrets.get(key(other)));
      const raw = f.raw(); await assert.rejects(d.read(f)); assert.equal(f.raw(), raw);
    });
    await check('authenticated malformed data is not reset', async () => {
      const f = fixture(d, platform); await f.protection.api.writeDraftRecord(d.key, null, '{"unknown":true}', MAX, () => {});
      const raw = f.raw(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
    });
  }
  const [posts, stories, comments, postLikes, commentLikes, storyLikes, hidden] = definitions;
  for (const platform of ['ios', 'android', 'web']) {
    for (const d of [posts, stories]) {
      const adding = (f, row) => d === posts ? f.api.prependLocalFeedPost(row) : f.api.prependLocalStory(row);
      const removing = (f, id, owner) => d === posts ? f.api.removeLocalFeedPost(id, owner) : f.api.removeLocalStory(id, owner);
      await test(`${platform}/${d.name}: hidden, duplicate-display and more than five rows survive publication`, async () => {
        const rows = Array.from({ length: 7 }, (_, i) => d.row('old-' + i, { userId: 'owner-' + i, future: i }));
        rows.push(d.row('[hidden-qa]'), d.row('duplicate', d === posts ? { content: rows[0].content, userId: rows[0].userId } : { caption: rows[0].caption, userId: rows[0].userId }));
        const f = fixture(d, platform); f.seed(JSON.stringify(rows)); assert.equal((await d.read(f)).length, 7);
        await d.write(f); assert.deepEqual((await f.value()).slice(1), rows);
        await removing(f, d === posts ? 'post-b' : 'story-b', 'owner-a'); assert.deepEqual(await f.value(), rows);
      });
      await test(`${platform}/${d.name}: ownership and same-ID conflicts cannot overwrite original`, async () => {
        const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
        await assert.rejects(adding(f, { ...d.original()[0], userId: 'other' }));
        await assert.rejects(removing(f, d.original()[0].id, 'other')); await assert.rejects(removing(f, d.original()[0].id));
        assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
      });
      await test(`${platform}/${d.name}: caller mutation cannot change queued input`, async () => {
        const f = fixture(d, platform), gate = deferred(), entered = deferred(); let once = true;
        f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
        const first = d.write(f); await entered.promise; const row = d.row('snapshot', { future: { keep: true } });
        const second = adding(f, row); row.userId = 'mutated'; row.future.keep = false;
        gate.resolve(); await Promise.all([first, second]); assert.equal((await f.value())[0].userId, 'owner-a'); assert.equal((await f.value())[0].future.keep, true);
      });
    }
    await test(`${platform}: comment parent removal preserves replies and unknown metadata`, async () => {
      const f = fixture(comments, platform), reply = comment('local-comment-reply', { userId: 'other', future: [1, 2] });
      f.seed(JSON.stringify([comment(undefined, { replies: [reply] })])); await comments.change(f); assert.deepEqual(await f.value(), [reply]);
    });
    for (const phase of ['before', 'get', 'encrypt']) await test(`${platform}: comment cancellation at ${phase} never commits migration`, async () => {
      const f = fixture(comments, platform), controller = new AbortController(), raw = JSON.stringify(comments.original()); f.seed(raw);
      if (phase === 'before') controller.abort();
      else if (phase === 'get') f.state.hook = async current => { if (current === 'get') controller.abort(); };
      else f.protection.state.hook = async current => { if (current === 'encrypt') controller.abort(); };
      if (phase === 'encrypt' && platform === 'web') await f.api.fetchLocalPostComments('post-a', controller.signal);
      else await assert.rejects(f.api.fetchLocalPostComments('post-a', controller.signal));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
    });
    await test(`${platform}: hidden-post aliases and ownerless legacy records remain separate`, async () => {
      const f = fixture(hidden, platform), legacy = { userId: '', postId: 'post-a', hiddenAt: stamp, future: true };
      f.seed(JSON.stringify([legacy, { userId: 'other', postId: 'post-a', hiddenAt: stamp }]));
      assert.deepEqual(copy(await hidden.read(f)), []); await f.api.hideLocalFeedPost('owner-a', 'post-a-page-2');
      await f.api.hideLocalFeedPost('owner-a', 'post-a-page-3'); assert.equal((await f.value()).length, 3);
      await f.api.unhideLocalFeedPost('owner-a', 'post-a'); await f.api.clearLocalHiddenPostsForUser('owner-a');
      assert.equal((await f.value()).length, 2); assert.deepEqual((await f.value())[0], legacy);
    });
    for (const d of [postLikes, commentLikes, storyLikes]) await test(`${platform}/${d.name}: delimiter identities and owners are distinct`, async () => {
      const f = fixture(d, platform), field = d === storyLikes ? 'storyId' : 'postId';
      const a = { ...d.original()[0], userId: 'a|b', [field]: 'c', future: true }, b = { ...d.original()[0], userId: 'a', [field]: 'b|c', liked: false };
      if (d === postLikes) b.reactionType = null;
      f.seed(JSON.stringify([a, b])); await d.write(f); assert.deepEqual((await f.value()).slice(1), [a, b]);
    });
    if (platform === 'web') continue;
    await test(`${platform}: shared native image survives post/story/comment encryption and each partial removal`, async () => {
      const c = await coverFixture(platform), p = fixture(posts, platform, c), s = fixture(stories, platform, c), cm = fixture(comments, platform, c);
      await p.api.prependLocalFeedPost(post(undefined, { media: c.uri }));
      await s.api.prependLocalStory(story(undefined, { imageUrl: c.uri }));
      await cm.api.prependLocalPostComment(comment(undefined, { userAvatar: c.uri }));
      await c.lease.release(); assert.equal((await c.collect()).removed, 0);
      await posts.change(p); assert.equal((await c.collect()).removed, 0);
      await stories.change(s); assert.equal((await c.collect()).removed, 0);
      cm.api = cm.runtime(); await comments.read(cm); await comments.change(cm); assert.equal((await c.collect()).removed, 1);
    });
  }
  const sources = [...new Set(definitions.map(d => root + d.file + '.ts')), root + 'localFeedStorage.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/lib/draft-encryption-fixture.cjs', 'scripts/local-feed-encryption-check.cjs'];
  const output = { date: new Date().toISOString(), total: results.length, passed: results.filter(x => x.status === 'PASS').length,
    limitations: 'Actual store/encryption/cover code with simulated OS services. Not physical device, backup, process-death or cross-runtime atomicity acceptance.',
    sources: sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })), results };
  if (process.argv.includes('--save-evidence')) {
    const folder = 'docs/verification/b05-local-feed-2026-10-04'; fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(folder + '/results.json', JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({ total: output.total, passed: output.passed, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (output.total !== output.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, definitions };
