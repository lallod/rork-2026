const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const socialFile = path.join(root, 'rork-2026-main/expo/lib/api/social.ts');
const mediaFile = path.join(root, 'rork-2026-main/expo/lib/supabase/mediaUrls.ts');

function loadSocial(client, source = fs.readFileSync(socialFile, 'utf8')) {
  const clientImport = { supabase: client, isSupabaseAuthEnabled: () => true };
  const media = evaluate(fs.readFileSync(mediaFile, 'utf8'), mediaFile, {
    imports: { '@/lib/supabase/client': clientImport }, globals: { setTimeout },
  });
  const imports = {
    '@/lib/api/client': {}, '@/lib/messages/messageAccount': {}, '@/lib/messages/messageAcknowledgement': {},
    '@/lib/messages/messageHistory': {}, 'expo-crypto': {}, './publicationAccount': {}, './syntheticComments': {},
    './postComments': {}, './postCommentMutations': {}, './postReactions': {}, './postPublication': {},
    '@/lib/api/userIds': {}, '@/lib/supabase/client': clientImport, '@/lib/supabase/mediaUrls': media,
    '@/lib/api/syntheticActivity': { fetchSyntheticActivities: async () => [], isSyntheticActivityId: () => false },
    '@/lib/api/syntheticInteractions': {}, '@/lib/supabase/messageMedia': {},
  };
  return evaluate(source, socialFile, { imports });
}

function fixture(options = {}) {
  const state = { queries: [], signed: [], hashtagSearches: [] };
  const tables = {
    posts: [1,2].map(id => ({ id: `post-${id}`, author_id: 'owner', body: `Post ${id}`, status: 'approved',
      deleted_at: null, hashtags: ['test'], created_at: `2026-10-0${id}T12:00:00Z` })),
    profiles: [{ user_id: 'owner', display_name: 'Fixture', status: 'active', profile_completed_at: '2026-01-01',
      completion_score: 81, is_synthetic_user: false, deleted_at: null }],
    post_media: options.noMedia ? [] : [1,2].map(id => ({ post_id: `post-${id}`, media_asset_id: options.legacy ? null : 'asset',
      media_url: options.legacy ? 'https://fixture.invalid/legacy.jpg' : null, deleted_at: null, sort_order: 0 })),
    media_assets: options.denied ? [] : [{ id: 'asset', bucket: 'post-media', storage_path: 'owner/photo.jpg',
      external_url: options.external ? 'https://fixture.invalid/external.jpg' : null, deleted_at: options.deleted ? '2026-01-01' : null }],
    post_reactions: [{ post_id: 'post-1', user_id: 'owner', reaction: 'like', created_at: '2026-01-01' }],
    post_comments: [], saved_items: [],
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: options.signedOut ? null : { id: 'owner' } }, error: null }) },
    rpc(name, params) {
      assert.equal(name, 'search_post_hashtags');
      state.hashtagSearches.push({ p_tag: params.p_tag, p_exact: params.p_exact });
      const needle = params.p_tag.replace(/^#+/, '').trim().toLowerCase();
      const ids = tables.posts.filter(post => post.hashtags.some(tag => params.p_exact
        ? tag.toLowerCase() === needle : tag.toLowerCase().includes(needle))).map(post => post.id);
      return client.from('posts').in('id', ids);
    },
    from(name) {
      assert.ok(Object.hasOwn(tables, name), name);
      let rows = tables[name]; state.queries.push(name);
      const result = single => ({ data: single ? rows[0] ?? null : rows, error: options.failTable === name ? Error('Fixture query failure') : null });
      const q = {
        select() { return q; }, eq(k,v) { rows = rows.filter(x => x[k] === v); return q; },
        is(k,v) { rows = rows.filter(x => x[k] === v); return q; },
        not(k,op,v) { assert.equal(op,'is'); rows = rows.filter(x => x[k] !== v); return q; },
        gte(k,v) { rows = rows.filter(x => x[k] >= v); return q; },
        in(k,v) { rows = rows.filter(x => v.includes(x[k])); return q; },
        contains(k,v) { rows = rows.filter(x => v.every(item => x[k].includes(item))); return q; },
        order() { return q; }, range(a,b) { rows = rows.slice(a,b+1); return q; },
        limit(n) { rows = rows.slice(0,n); return q; },
        single() { return Promise.resolve(result(true)); }, maybeSingle() { return Promise.resolve(result(true)); },
        then(resolve,reject) { return Promise.resolve(result(false)).then(resolve,reject); },
      }; return q;
    },
    storage: { from(bucket) { return { async createSignedUrl(storagePath, ttl) {
      state.signed.push({ bucket, storagePath, ttl });
      return options.failSign ? { data: null, error: Error('Fixture signing failure') }
        : { data: { signedUrl: 'https://fixture.invalid/signed.jpg?test-only' }, error: null };
    } }; } },
  };
  return { api: loadSocial(client, options.source), state };
}

async function main() {
  let passed = 0;
  async function check(name, run) { await run(); passed++; console.log(`PASS ${name}`); }
  for (const params of [{ authorId:'owner' }, { offset:1 }, { tag:'#test' }, { likedOnly:true }]) {
    await check(`feed resolves private media: ${JSON.stringify(params)}`, async () => {
      const f = fixture(); const rows = await f.api.fetchLiveFeedPosts(params);
      assert.ok(rows.length > 0); assert.ok(rows.every(x => x.mediaUrl === 'https://fixture.invalid/signed.jpg?test-only' && x.type === 'image'));
      assert.equal(f.state.signed.length,1); assert.deepEqual(f.state.signed[0], {bucket:'post-media',storagePath:'owner/photo.jpg',ttl:3600});
      assert.deepEqual(f.state.hashtagSearches, params.tag ? [{ p_tag: params.tag, p_exact: true }] : []);
    });
  }
  await check('detail and feed use the same signed-media contract', async () => {
    const f = fixture(); const list = await f.api.fetchLiveFeedPosts({authorId:'owner'}), detail = await f.api.fetchLiveFeedPost('post-1');
    assert.equal(list[0].mediaUrl, detail.mediaUrl);
  });
  for(const [key,url] of [['external','https://fixture.invalid/external.jpg'],['legacy','https://fixture.invalid/legacy.jpg']]) {
    await check(`${key} image reference remains intact without signing`, async () => {
      const f=fixture({[key]:true});const rows=await f.api.fetchLiveFeedPosts({authorId:'owner'});
      assert.ok(rows.every(x=>x.mediaUrl===url));assert.equal(f.state.signed.length,0);
    });
  }
  for(const key of ['noMedia','deleted','denied'])await check(`${key}: no invented public URL or unauthorized media`, async () => {
    const f=fixture({[key]:true});const rows=await f.api.fetchLiveFeedPosts({authorId:'owner'});
    assert.ok(rows.every(x=>x.mediaUrl===undefined&&x.type==='status'));assert.equal(f.state.signed.length,0);
  });
  await check('media query failure propagates', async () => {
    const f=fixture({failTable:'media_assets'});await assert.rejects(()=>f.api.fetchLiveFeedPosts({authorId:'owner'}),/query failure/);assert.equal(f.state.signed.length,0);
  });
  await check('signing failure is not presented as a successful text-only post', async () => {
    const f=fixture({failSign:true});await assert.rejects(()=>f.api.fetchLiveFeedPosts({authorId:'owner'}),/signing failure/);assert.equal(f.state.signed.length,3);
  });
  await check('signed-out liked filter does not read or sign media',async()=>{
    const f=fixture({signedOut:true});const rows=await f.api.fetchLiveFeedPosts({likedOnly:true});assert.equal(rows.length,0);assert.equal(f.state.queries.length,0);
  });
  await check('counterfactual reproduces missing image when signing step is removed',async()=>{
    const source=fs.readFileSync(socialFile,'utf8');const call='const mediaAssetById = await fetchSupabaseMediaAssetMap(postMediaAssetIds);';
    assert.equal(source.split(call).length,2);
    const prior=source.replace(call,`const result = await supabase.from("media_assets").select("id,bucket,storage_path,external_url").in("id", postMediaAssetIds).is("deleted_at", null); const mediaAssetById = new Map((result.data ?? []).map(asset => [asset.id, asset]));`);
    const f=fixture({source:prior});const rows=await f.api.fetchLiveFeedPosts({authorId:'owner'});assert.ok(rows.every(x=>x.mediaUrl===undefined));assert.equal(f.state.signed.length,0);
  });
  console.log(JSON.stringify({passed,failed:0,scope:'actual feed and media-url source, isolated query fixtures; not native or RLS acceptance'}));
  await require('./feed-media-gallery-check.cjs').main();
  require('./post-gallery-ui-check.cjs');
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={loadSocial};
