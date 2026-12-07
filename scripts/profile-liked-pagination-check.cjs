const assert=require('node:assert/strict');
const {evaluate,variableInitializer}=require('./lib/isolated-source-test.cjs');
const file='rork-2026-main/expo/app/(tabs)/profile/index.tsx';
const {node,source}=variableInitializer(file,'loadMoreLikedPosts'),results=[];
function fixture(options={}){
 let current=true,resolve,reject;const request=new Promise((res,rej)=>{resolve=res;reject=rej;});
 const state={calls:[],posts:[{id:'first',liked:true}],loading:false,error:false,more:true,updates:[]};
 const set=key=>value=>{state.calls.push([key,value]);state[key]=value;};
 const globals={useCallback:fn=>fn,isLiveMode:true,activeTab:'liked',profileFocused:true,likedAccount:{isCurrent:()=>current},likedAttempt:{current:null},
  loadedLikedScope:'current',likedScope:'current',isLoadingMoreLikedPosts:false,likedPaginationError:false,hasMoreLikedPosts:true,
  likedPostsQuery:{isFetching:false,isLoading:false,isError:false},liveCurrentUserId:'viewer',liveLikedPosts:state.posts,PROFILE_FEED_PAGE_SIZE:20,
  setIsLoadingMoreLikedPosts:set('loading'),setLikedPaginationError:set('error'),setHasMoreLikedPosts:set('more'),
  setLiveLikedPosts(update){if(options.deferState)state.updates.push(update);else state.posts=update(state.posts);},
  fetchLiveFeedPosts(input){state.calls.push(['fetch',input]);return request;},...options.globals};
 const run=evaluate('module.exports='+node.getText(source),file,{globals});
 return{state,globals,run,resolve,reject,leave(){current=false;},flush(){for(const u of state.updates.splice(0))state.posts=u(state.posts);},async settle(){await new Promise(r=>setImmediate(r));}};
}
async function check(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.message});}}
(async()=>{
 await check('Failed subsequent page retains rows/progress, exposes error and releases request lock',async()=>{const f=fixture();f.run();f.reject(Error('offline'));await f.settle();assert.equal(f.state.error,true);assert.equal(f.state.loading,false);assert.equal(f.state.more,true);assert.equal(f.state.posts[0].id,'first');assert.equal(f.globals.likedAttempt.current,null);});
 await check('Failed-page automatic scroll is suppressed; explicit retry refreshes the expanded prefix',async()=>{const f=fixture({globals:{likedPaginationError:true}});f.run();assert.equal(f.state.calls.length,0);f.run(true);const calls=f.state.calls.filter(x=>x[0]==='fetch');assert.equal(calls.length,1);assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])),{likedOnly:true,limit:21,offset:0});assert.equal(f.state.error,false);f.resolve([{id:'first',liked:true},{id:'next',liked:true}]);await f.settle();assert.deepEqual(Array.from(f.state.posts,x=>x.id),['first','next']);assert.equal(f.state.more,false);});
 await check('Repeated synchronous retry taps issue only one request',async()=>{const f=fixture();f.run(true);f.run(true);assert.equal(f.state.calls.filter(x=>x[0]==='fetch').length,1);f.resolve([]);await f.settle();});
 for(const action of ['resolve','reject'])await check('Account departure discards '+action,async()=>{const f=fixture();f.run();f.leave();const count=f.state.calls.length;f[action](action==='resolve'?[{id:'other'}]:Error('offline'));await f.settle();assert.equal(f.state.calls.length,count);assert.equal(f.state.posts.length,1);});
 await check('Success applies the refreshed prefix once without duplicate rows',async()=>{const f=fixture();f.run();f.resolve([{id:'first',liked:true},{id:'first',liked:true},{id:'next',liked:true}]);await f.settle();assert.deepEqual(Array.from(f.state.posts,x=>x.id),['first','next']);assert.equal(f.state.error,false);assert.equal(f.state.loading,false);});
 for(const depart of [false,true])await check('Deferred React update '+(depart?'rejects new account':'survives cleanup'),async()=>{const f=fixture({deferState:true});f.run();f.resolve([{id:'first'},{id:'next'}]);await f.settle();if(depart)f.leave();f.flush();assert.equal(f.state.posts.length,depart?1:2);});
 for(const globals of [{isLiveMode:false},{activeTab:'saved'},{profileFocused:false},{loadedLikedScope:'old'},{isLoadingMoreLikedPosts:true},{hasMoreLikedPosts:false},{likedPostsQuery:{isError:true}},{likedPostsQuery:{isFetching:true}},{liveCurrentUserId:''}])await check('Explicit retry respects '+JSON.stringify(globals),async()=>{const f=fixture({globals});f.run(true);assert.equal(f.state.calls.length,0);});
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({status:failed?'FAIL':'PASS',passed:results.length-failed,failed,results},null,2));if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
