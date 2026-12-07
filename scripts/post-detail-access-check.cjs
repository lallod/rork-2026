const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const {evaluate,ts}=require('./lib/isolated-source-test.cjs');
const file='rork-2026-main/expo/lib/api/social.ts';
const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='fetchLiveFeedPost');
function fixture(response){
 const calls=[];
 const supabase={from(table){calls.push(table);const q={select(){return q;},eq(){return q;},is(){return q;},not(){return q;},gte(){return q;},order(){return q;},
   maybeSingle:async()=>table==='posts'?response:{data:{user_id:'author'},error:null},then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject);}};return q;}};
 const {fetchLiveFeedPost}=evaluate(fn.getText(source),file,{globals:{Error,supabase,isSupabaseAuthEnabled:()=>true,isSyntheticActivityId:()=>false,
   getOptionalSupabaseSocialUserId:async()=>null,fetchSupabaseMediaAssetMap:async()=>new Map(),mapSupabasePostToLivePost:(post)=>post,isRestrictedPost:()=>false}});
 return {run:()=>fetchLiveFeedPost('fixture-post','viewer'),calls};
}
test('Hidden or deleted post yields neutral not-found and does not request child content',async()=>{
 const f=fixture({data:null,error:null});await assert.rejects(f.run,/Post not found or unavailable/);assert.deepEqual(f.calls,['posts']);
});
test('Network and backend failures remain errors instead of being labeled missing',async()=>{
 for(const error of [{code:'FETCH_ERROR',message:'offline'},{code:'PGRST116',message:'multiple rows'}]){
   const f=fixture({data:null,error});await assert.rejects(f.run,e=>e===error);assert.deepEqual(f.calls,['posts']);
 }
});
test('Malformed nonempty payload still fails validation',async()=>{
 const f=fixture({data:{},error:null});await assert.rejects(f.run,/Invalid live feed post payload/);assert.deepEqual(f.calls,['posts']);
});
test('An authorized post still returns its content and loads child data',async()=>{
 const post={id:'fixture-post',author_id:'author',body:'Allowed content',visibility:'followers'};
 const f=fixture({data:post,error:null});assert.equal(await f.run(),post);assert.deepEqual(f.calls,['posts','profiles','post_media','post_reactions','post_comments']);
});
