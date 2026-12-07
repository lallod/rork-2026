const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSocial } = require('./feed-signed-media-check.cjs');
const root = path.resolve(__dirname, '..');
function fixture(options = {}) {
  const state = { signed: [] };
  const tables = {
    posts: [{ id: 'post', author_id: 'owner', body: 'Six neutral images', status: 'approved', deleted_at: null, created_at: '2026-11-04' }],
    profiles: [{ user_id: 'owner', display_name: 'Test member', status: 'active', profile_completed_at: '2026-01-01', completion_score: 80, is_synthetic_user: false, deleted_at: null }],
    post_media: options.empty ? [] : [4, 2, 5, 0, 3, 1].map(i => ({ post_id: 'post', media_asset_id: options.legacy ? null : `asset-${i}`, media_url: options.legacy ? `https://fixture.invalid/${i}.png` : null, deleted_at: options.removed === i ? '2026-01-01' : null, sort_order: i })),
    media_assets: [0,1,2,3,4,5].filter(i => options.denied !== i).map(i => ({ id: `asset-${i}`, bucket: 'post-media', storage_path: `owner/${i}.png`, deleted_at: options.deleted === i ? '2026-01-01' : null, external_url: null })),
    post_reactions: [], post_comments: [], saved_items: [],
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
    from(name) {
      assert(Object.hasOwn(tables, name), name); let rows = [...tables[name]];
      const result = single => ({ data: single ? rows[0] ?? null : rows, error: null });
      const q = {
        select() { return q; }, eq(k,v) { rows = rows.filter(r => r[k] === v); return q; },
        is(k,v) { rows = rows.filter(r => r[k] === v); return q; },
        not(k,op,v) { assert.equal(op,'is'); rows = rows.filter(r => r[k] !== v); return q; },
        gte(k,v) { rows = rows.filter(r => r[k] >= v); return q; },
        in(k,v) { rows = rows.filter(r => v.includes(r[k])); return q; },
        order(k,{ascending}) { rows.sort((a,b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (ascending ? 1 : -1)); return q; },
        range(a,b) { rows = rows.slice(a,b+1); return q; }, limit(n) { rows = rows.slice(0,n); return q; },
        single() { return Promise.resolve(result(true)); }, maybeSingle() { return Promise.resolve(result(true)); },
        then(resolve,reject) { return Promise.resolve(result(false)).then(resolve,reject); },
      }; return q;
    },
    storage: { from(bucket) { return { async createSignedUrl(storagePath, ttl) {
      state.signed.push({ bucket, storagePath, ttl });
      if (options.fail === storagePath) return { data: null, error: Error('Test signing failure') };
      return { data: { signedUrl: `https://fixture.invalid/${storagePath.split('/')[1]}` }, error: null };
    } }; } },
  };
  return { api: loadSocial(client), state };
}
async function actual(options = {}) {
  const f = fixture(options);
  return { feed: (await f.api.fetchLiveFeedPosts({authorId:'owner'}))[0], detail: await f.api.fetchLiveFeedPost('post'), state:f.state };
}
async function main() {
  let passed = 0; const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
  await check('feed and detail preserve all six ordered signed images and the legacy preview',async()=>{
    const {feed,detail,state}=await actual(); const expected=[0,1,2,3,4,5].map(i=>`https://fixture.invalid/${i}.png`);
    assert.deepEqual([...feed.mediaUrls],expected); assert.deepEqual([...detail.mediaUrls],expected);
    assert.equal(feed.mediaUrl,expected[0]);assert.equal(detail.mediaUrl,expected[0]);assert.equal(feed.type,'image');
    assert.equal(state.signed.length,12);assert(state.signed.every(s=>s.bucket==='post-media'&&s.ttl===3600));
  });
  for(const option of ['denied','deleted','removed']) await check(`${option} media excluded without losing other image order`,async()=>{
    const {feed,detail}=await actual({[option]:2}); const expected=[0,1,3,4,5].map(i=>`https://fixture.invalid/${i}.png`);
    assert.deepEqual([...feed.mediaUrls],expected);assert.deepEqual([...detail.mediaUrls],expected);
  });
  await check('legacy image arrays retain all images without storage signing',async()=>{
    const {feed,detail,state}=await actual({legacy:true});assert.equal(feed.mediaUrls.length,6);assert.deepEqual([...feed.mediaUrls],[...detail.mediaUrls]);assert.equal(state.signed.length,0);
  });
  await check('text-only posts keep empty galleries and no media preview',async()=>{
    const {feed,detail,state}=await actual({empty:true});for(const post of [feed,detail]){assert.equal(post.mediaUrl,undefined);assert.equal(post.type,'status');assert.equal(post.mediaUrls.length,0);}assert.equal(state.signed.length,0);
  });
  await check('a later image signing failure is not silently shown as a complete gallery',async()=>{
    await assert.rejects(()=>fixture({fail:'owner/4.png'}).api.fetchLiveFeedPost('post'),/signing failure/);
  });
  const {fixture:localFixture,definitions}=require('./local-feed-encryption-check.cjs');
  for(const platform of ['android','ios','web'])await check(`${platform}: local galleries survive restart and keep distinct later photos`,async()=>{
    const definition=definitions.find(d=>d.name==='posts'), f=localFixture(definition,platform);
    const first=definition.row('first',{content:'Same caption',media:'one',mediaUrls:['one','two']});
    const second=definition.row('second',{content:'Same caption',media:'one',mediaUrls:['one','three']});
    await f.api.prependLocalFeedPost(first);await f.api.prependLocalFeedPost(second);f.api=f.runtime();
    const rows=await f.api.fetchLocalFeedPosts();assert.equal(rows.length,2);assert.deepEqual([...rows[0].mediaUrls],['one','three']);
    await assert.rejects(()=>f.api.prependLocalFeedPost({...first,mediaUrls:['one','changed']}),/LOCAL_POST_ID_CONFLICT/);
    await assert.rejects(()=>f.api.prependLocalFeedPost(definition.row('invalid',{mediaUrls:'not an array'})),/LOCAL_FEED_COLLECTION_INVALID/);
    assert.equal((await f.api.fetchLocalFeedPosts()).length,2);
  });
  console.log(JSON.stringify({passed,failed:0,scope:'actual social API source with isolated six-image fixtures; no native or backend-write acceptance'}));
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={fixture,actual,main};
