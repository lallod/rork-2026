const assert=require('node:assert/strict');
const {fixture,id,OWNER,OTHER}=require('./lib/community-client-fixture.cjs');
const {evaluate,variableInitializer}=require('./lib/isolated-source-test.cjs');
const file='rork-2026-main/expo/app/(tabs)/profile/index.tsx',callback=variableInitializer(file,'loadMoreLikedPosts');
async function setup(count=41){
 const ids=Array.from({length:count},(_,i)=>id(400+i)),at=i=>new Date(Date.UTC(2026,11,7)-i*1000).toISOString();
 const f=fixture({posts:ids.map((value,i)=>({id:value,author_id:OTHER,body:'Private fixture',visibility:'private',status:'approved',deleted_at:null,created_at:at(i)})),post_reactions:ids.map((value,i)=>({post_id:value,user_id:OWNER,reaction:'like',created_at:at(i)})),post_media:[],saved_items:[]});
 const api=f.api('social'),state={posts:await api.fetchLiveFeedPosts({likedOnly:true,limit:20,offset:0}),loading:false,error:false,more:true},request={current:null};let pending;
 async function more(retry=false){
  const globals={useCallback:fn=>fn,isLiveMode:true,activeTab:'liked',profileFocused:true,likedAccount:{isCurrent:()=>true},likedAttempt:request,loadedLikedScope:'current',likedScope:'current',isLoadingMoreLikedPosts:state.loading,likedPaginationError:state.error,hasMoreLikedPosts:state.more,likedPostsQuery:{isFetching:false,isLoading:false,isError:false},liveCurrentUserId:OWNER,liveLikedPosts:state.posts,PROFILE_FEED_PAGE_SIZE:20,setIsLoadingMoreLikedPosts:v=>state.loading=v,setLikedPaginationError:v=>state.error=v,setHasMoreLikedPosts:v=>state.more=v,setLiveLikedPosts:update=>state.posts=update(state.posts),fetchLiveFeedPosts:input=>pending=api.fetchLiveFeedPosts(input)};
  evaluate('module.exports='+callback.node.getText(callback.source),file,{globals})(retry);if(pending)await pending.catch(()=>{});await new Promise(resolve=>setImmediate(resolve));
 }
 return{...f,ids,view:state,more};
}
async function main(){const results=[];const test=async(name,run)=>{try{await run();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',detail:e.message});}};
 // Each scenario runs actual data fetching plus the actual profile paging callback.
 for(const kind of ['rejected','deleted','unliked','denied'])await test('Late '+kind+' first row cannot skip the old next-page boundary',async()=>{
  const f=await setup(21);if(kind==='rejected')f.state.rows.posts[0].status='rejected';
  if(kind==='deleted')f.state.rows.posts[0].deleted_at='2026-12-07';
  if(kind==='unliked')f.state.rows.post_reactions.shift();
  if(kind==='denied')f.state.scopeRows=(table,rows)=>table==='posts'?rows.filter(x=>x.id!==f.ids[0]):rows;
  await f.more();assert.deepEqual(Array.from(f.view.posts,x=>x.id),f.ids.slice(1));assert.equal(f.view.more,false);assert.equal(f.view.error,false);assert.equal(f.state.writes.length,0);
 });
 await test('Inserted newer like is included once and preserves refreshed order',async()=>{const f=await setup();const next=id(999),post={...f.state.rows.posts[0],id:next,created_at:'2026-12-08'},reaction={...f.state.rows.post_reactions[0],post_id:next,created_at:'2026-12-08'};f.state.rows.posts.unshift(post);f.state.rows.post_reactions.unshift(reaction);await f.more();assert.deepEqual(Array.from(f.view.posts,x=>x.id),[next,...f.ids.slice(0,39)]);assert.equal(f.view.more,true);await f.more();assert.deepEqual(Array.from(f.view.posts,x=>x.id),[next,...f.ids]);assert.equal(f.view.more,false);});
 await test('All likes removed before next page clear stale rows on successful refresh',async()=>{const f=await setup();f.state.rows.post_reactions.length=0;await f.more();assert.equal(f.view.posts.length,0);assert.equal(f.view.more,false);});
 await test('Failed refresh retains the current prefix and explicit retry applies the changed source',async()=>{const f=await setup(21);const before=Array.from(f.view.posts,x=>x.id);f.state.rows.posts[0].status='rejected';f.state.fail=q=>q.table==='post_reactions'?Error('offline'):null;await f.more();assert.deepEqual(Array.from(f.view.posts,x=>x.id),before);assert.equal(f.view.error,true);f.state.fail=()=>null;await f.more(true);assert.deepEqual(Array.from(f.view.posts,x=>x.id),f.ids.slice(1));assert.equal(f.view.error,false);});
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({status:failed?'FAIL':'PASS',tests:results.length,passed:results.length-failed,results},null,2));if(failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
