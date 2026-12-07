const assert = require('node:assert/strict');
const { fixture, id, OWNER, OTHER, POST } = require('./lib/community-client-fixture.cjs');
const { ui } = require('./post-reaction-safety-check.cjs');
const aiIds = [id(71), id(72), id(73)].map(value => `ai:${value}`);
function setup({ synthetic = aiIds, regular = [POST, id(74)], signedOut = false } = {}) {
  const f = fixture({
    posts: regular.map((value, index) => ({ id: value, author_id: OTHER, body: 'Member post', status: 'approved', deleted_at: null, visibility: 'public', created_at: `2026-11-${20-index}T00:00:00Z` })),
    post_reactions: regular.map((value, index) => ({ post_id: value, user_id: OWNER, reaction: 'like', created_at: `2026-11-${20-index}T00:00:00Z` })),
    post_media: [], saved_items: [],
  });
  if (signedOut) f.state.user = null;
  f.state.rpc.set('beta_synthetic_user_activity_ids', args => {
    assert.equal(args.interaction_type_value, 'like'); assert.equal(args.activity_type_value, 'post');
    return { data: synthetic.map(activity_id => ({ activity_id })), error: null };
  });
  f.state.rpc.set('beta_synthetic_public_activities', args => ({ data: synthetic.filter(value => value === `ai:${args.activity_id_value}`).map(value => ({ activity: {
    id: value, activityType: 'post', occurredAt: '2026-11-19T00:00:00Z', isSynthetic: true, syntheticDisclosure: 'AI test',
    actor: { id: OTHER, name: 'Disclosed fixture', avatar: '', isSynthetic: true, syntheticDisclosure: 'AI test' }, caption: 'Fixture', likes: 3, comments: 2,
  } })), error: null }));
  f.state.rpc.set('beta_synthetic_post_comment_counts', () => ({ data: [], error: null }));
  f.state.rpc.set('beta_synthetic_activity_engagement', args => ({ data: args.activity_ids.map(activity_id => ({ activity_id, liked: true, saved: true, hidden: false, viewed: false, rsvp: false, reaction: 'like', like_count: 1, reaction_counts: { like: 1 }, rsvp_count: 0 })), error: null }));
  return { ...f, run: params => f.api('social').fetchLiveFeedPosts({ likedOnly: true, ...params }) };
}
async function main() {
  const results=[];
  async function test(name, run) { try { await run(); results.push({name,status:'PASS'}); } catch(error) { results.push({name,status:'FAIL',detail:error.stack}); } }
  await test('Synthetic-only likes survive fresh query and retain disclosure/engagement', async()=>{
    const f=setup({regular:[]}); const rows=await f.run({limit:2}); assert.deepEqual(Array.from(rows,x=>x.id),aiIds.slice(0,2));
    assert(rows.every(x=>x.isSynthetic&&x.liked&&x.saved&&x.likes===4&&x.comments===2)); assert.equal(f.state.writes.length,0);
  });
  await test('Mixed pages cross source boundary without duplicates, skipped rows or oversize pages', async()=>{
    const f=setup(); const pages=[]; for(const offset of [0,2,4,6]) pages.push(await f.run({offset,limit:2}));
    assert.deepEqual(pages.map(x=>x.length),[2,2,1,0]); assert.deepEqual(pages.flatMap(x=>Array.from(x,y=>y.id)),[...aiIds,POST,id(74)]);
    assert.equal(f.state.writes.length,0);
  });
  await test('Regular-only likes preserve existing page order', async()=>{
    const f=setup({synthetic:[]}); assert.deepEqual(Array.from(await f.run({offset:1,limit:1}),x=>x.id),[id(74)]);
  });
  await test('No likes and no session stay empty', async()=>{
    assert.equal((await setup({synthetic:[],regular:[]}).run()).length,0);
    const f=setup({signedOut:true}); assert.equal((await f.run()).length,0); assert.equal(f.state.calls.length,0);
  });
  await test('AI lookup failure is surfaced rather than reporting a successful empty list', async()=>{
    const f=setup({regular:[]}); f.state.fail=q=>q.rpc==='beta_synthetic_user_activity_ids'?new Error('lookup failed'):null;
    await assert.rejects(()=>f.run(),/lookup failed/);
  });
  await test('Failed identity read is not a successful empty liked list', async()=>{
    const f=setup(); f.supabase.auth.getUser=async()=>({data:{user:null},error:new Error('identity read offline')});
    await assert.rejects(()=>f.run(),/identity read offline/); assert.equal(f.state.calls.length,0); assert.equal(f.state.writes.length,0);
  });
  await test('Identity error cannot use a simultaneously returned stale user', async()=>{
    const f=setup(); f.supabase.auth.getUser=async()=>({data:{user:{id:OWNER}},error:new Error('identity not verified')});
    await assert.rejects(()=>f.run(),/identity not verified/); assert.equal(f.state.calls.length,0); assert.equal(f.state.writes.length,0);
  });
  await test('Account departure during AI read discards response', async()=>{
    const f=setup({regular:[]}); const prior=f.state.rpc.get('beta_synthetic_public_activities');
    f.state.rpc.set('beta_synthetic_public_activities',args=>{f.state.user=OTHER;return prior(args);}); await assert.rejects(()=>f.run());
  });
  await test('Confirmed like and unlike refresh only this account liked list', async()=>{
    const keys=[]; const f=ui(); f.globals.queryClient.invalidateQueries=async config=>{keys.push(config.queryKey);};
    await f.like(); await f.like(); assert.equal(keys.length,2);
    assert.deepEqual(JSON.parse(JSON.stringify(keys)),Array(2).fill(['feed','live','account',OWNER,'liked']));
  });
  await test('Rejected reaction does not refresh or change liked state', async()=>{
    const f=ui({write:()=>{throw new Error('reject');}}); let refresh=0; f.globals.queryClient.invalidateQueries=async()=>{refresh++;};
    await f.like(); assert.equal(refresh,0); assert.equal(f.state.liked,false);
  });
  const failed=results.filter(x=>x.status==='FAIL'); console.log(JSON.stringify({status:failed.length?'FAIL':'PASS',tests:results.length,passed:results.length-failed.length,results},null,2)); process.exitCode=failed.length?1:0;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
