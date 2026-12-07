const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { fixture, id, OWNER, OTHER, POST } = require('./lib/community-client-fixture.cjs');

const sourceFile = 'rork-2026-main/expo/lib/api/social.ts';
const relatedTables = ['profiles', 'post_media', 'post_reactions', 'post_comments', 'saved_items'];
const plain = value => JSON.parse(JSON.stringify(value));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function observe(options = {}) {
  const post = (number, author = OTHER, changes = {}) => ({
    id: number, author_id: author, body: 'Fixture post', hashtags: ['test'], mood: null,
    location_label: null, status: 'approved', deleted_at: null,
    created_at: '2026-11-17T00:00:00Z', ...changes,
  });
  const f = fixture({
    posts: options.empty ? [] : [post(POST), post(id(20), OWNER),
      post(id(21), OTHER, { status: 'pending' }), post(id(22), OTHER, { deleted_at: '2026-11-01' })],
    post_media: [{ post_id: POST, media_asset_id: null, media_url: 'https://fixture.invalid/photo.jpg', sort_order: 0, deleted_at: null }],
    post_reactions: [{ post_id: POST, user_id: OWNER, reaction: 'love', created_at: '2026-11-17' }],
    post_comments: [
      { post_id: POST, status: 'approved', deleted_at: null },
      { post_id: POST, status: 'pending', deleted_at: null },
      { post_id: POST, status: 'approved', deleted_at: '2026-11-01' },
    ],
    saved_items: [{ item_id: POST, user_id: OWNER, item_type: 'post' }],
  });
  if (options.signedOut) f.state.user = null;
  f.state.rows.profiles.find(row => row.user_id === OWNER).status = 'suspended';
  const error = new Error('Fixture read failed');
  f.state.fail = request => options.failTable && request.table === options.failTable ? error : null;

  // Release all outstanding related reads together, in reverse order. No wall-clock
  // or network latency is simulated; each wave is an actual promise dependency.
  const pending = [];
  const waves = [];
  const from = f.supabase.from;
  f.supabase.from = table => {
    const query = from(table);
    if (!relatedTables.includes(table)) return query;
    const then = query.then;
    query.then = (resolve, reject) => pending.push({ table, release() {
      if (table === options.rejectTable) reject(error);
      else then.call(query, resolve, reject);
    } });
    return query;
  };

  let result;
  let failure;
  let settled = false;
  void f.api('social').fetchLiveFeedPosts(options.params).then(
    value => { result = value; settled = true; },
    caught => { failure = caught; settled = true; },
  );
  for (let turn = 0; turn < 30 && (!settled || pending.length); turn++) {
    await new Promise(resolve => setImmediate(resolve));
    if (pending.length) {
      const batch = pending.splice(0);
      waves.push(batch.map(item => item.table));
      for (const item of batch.reverse()) item.release();
    }
  }
  assert.equal(settled, true, 'Feed request must settle');
  assert.equal(pending.length, 0, 'No test reads left pending');
  assert.deepEqual(f.state.writes, [], 'Startup remains read-only');
  if (options.failTable || options.rejectTable) assert.equal(failure, error);
  else if (failure) throw failure;
  return {
    waves, result: result ? plain(result) : null, error: failure?.message ?? null,
    requests: f.state.calls.map(call => JSON.stringify(call)).sort(),
  };
}

async function main({ observeOnly = false } = {}) {
  const cases = [];
  for (const [name, options] of [
    ['first-page', {}],
    ['author', { params: { authorId: OTHER } }],
    ['liked', { params: { likedOnly: true } }],
    ['next-page', { params: { offset: 1 } }],
    ['empty', { empty: true }],
    ['signed-out-liked', { signedOut: true, params: { likedOnly: true } }],
    ...relatedTables.map(failTable => [`error-${failTable}`, { failTable }]),
    ...relatedTables.map(rejectTable => [`rejection-${rejectTable}`, { rejectTable }]),
  ]) {
    const observation = await observe(options);
    if (!observeOnly && observation.waves.length) {
      // likedOnly has one prerequisite reaction lookup before its post query.
      const groups = name === 'liked' ? observation.waves.slice(1) : observation.waves;
      assert.equal(groups.length, 1, `${name}: independent reads must not form a waterfall`);
      assert.deepEqual([...groups[0]].sort(), [...relatedTables].sort());
    }
    cases.push({ name, ...observation });
  }
  const first = cases.find(item => item.name === 'first-page');
  assert.equal(first.result.length, 1, 'Pending/deleted posts and unavailable authors stay excluded');
  assert.equal(first.result[0].id, POST);
  assert.equal(first.result[0].comments, 1);
  assert.equal(first.result[0].likes, 1);
  assert.equal(first.result[0].liked, true);
  assert.equal(first.result[0].saved, true);
  assert.equal(first.result[0].reactionType, 'love');
  assert.equal(first.result[0].mediaUrl, 'https://fixture.invalid/photo.jpg');
  assert.deepEqual(cases.find(item => item.name === 'author').result, first.result);
  assert.deepEqual(cases.find(item => item.name === 'liked').result, first.result);
  assert.deepEqual(cases.find(item => item.name === 'next-page').result, []);
  for (const name of ['empty', 'signed-out-liked']) {
    const row = cases.find(item => item.name === name);
    assert.deepEqual(row.result, []);
    assert.deepEqual(row.waves, []);
  }
  const summary = {
    status: observeOnly ? 'OBSERVED_BEFORE_CHANGE' : 'PASS',
    cases: cases.length,
    sourceSha256: hash(fs.readFileSync(sourceFile)),
    firstPageReadWaves: first.waves,
    behaviorSha256: hash(JSON.stringify(cases.map(({ name, result, error }) => ({ name, result, error })))),
    successfulRequestsSha256: hash(JSON.stringify(cases.filter(item => !item.error).map(({ name, requests }) => ({ name, requests })))),
    scope: 'Actual feed source, isolated deferred query fixtures. Not native timing, backend, or RLS acceptance.',
  };
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (require.main === module) main({ observeOnly: process.argv.includes('--observe-only') }).catch(error => {
  console.error(error); process.exitCode = 1;
});
module.exports = { main };
