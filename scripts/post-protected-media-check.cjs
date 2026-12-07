const test=require('node:test'),assert=require('node:assert/strict');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {createPostMediaHandler}=loadSource('supabase/functions/resolve-post-media/handler.ts',{globals:{Request,Response,URL,Blob}});
const id=n=>`11800000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),postId=id(10),assetId=id(20),url=`https://fixture.invalid/functions/v1/resolve-post-media?postId=${postId}&assetId=${assetId}`;
function fixture(change={}){
 const calls=[];let resolves=0;
 const ref={bucket:'post-media',storage_path:`${owner}/restricted-posts/${postId}/${assetId}.jpg`,mime_type:'image/jpeg',byte_size:3};
 const handler=createPostMediaHandler({
  async authenticate(){calls.push('auth');return change.noAuth?null:{id:owner};},
  async contract(){calls.push('contract');return change.contract??1;},
  async resolve(){calls.push('resolve');resolves++;return change.denied||(change.revoke&&resolves===2)?null:{...ref,...change.ref};},
  async download(){calls.push('download');if(change.storageError)throw Error('secret-storage-path');return new Blob([change.body??'jpg'],{type:change.mime??'image/jpeg'});},
 });
 return {calls,handler,get:()=>handler(new Request(url,{headers:{Authorization:'Bearer fixture-token'}}))};
}
test('Protected image bytes require current auth twice and never produce a bearer redirect',async()=>{
 const f=fixture(),res=await f.get();assert.equal(res.status,200);assert.equal(await res.text(),'jpg');
 assert.deepEqual(f.calls,['auth','resolve','download','resolve']);
 assert.match(res.headers.get('cache-control'),/no-store/);assert.equal(res.headers.get('vary'),'Authorization');
 assert.equal(res.headers.get('location'),null);assert.equal(res.headers.get('content-type'),'image/jpeg');
});
test('Signed out or denied parent never reaches storage',async()=>{
 for(const change of [{noAuth:true},{denied:true}]){const f=fixture(change),res=await f.get();assert.equal(res.status,change.noAuth?401:404);assert.equal(f.calls.includes('download'),false);}
});
test('Revocation during download withholds the already downloaded bytes',async()=>{
 const f=fixture({revoke:true}),res=await f.get();assert.equal(res.status,404);assert.equal(await res.text(),JSON.stringify({message:'Media unavailable'}));
});
test('Foreign bucket/path, raw URL and oversized metadata cannot reach storage',async()=>{
 for(const ref of [{bucket:'profile-photos'},{storage_path:'https://example.invalid/private.jpg'},{storage_path:`${owner}/restricted-posts/${id(99)}/${assetId}.jpg`},{storage_path:`${owner}/restricted-posts/${postId}/${assetId}.jpg/extra`},{byte_size:5242881},{mime_type:'image/svg+xml'}]){
  const f=fixture({ref});assert.equal((await f.get()).status,404);assert.equal(f.calls.includes('download'),false);
 }
});
test('Corrupt storage response is closed and private provider errors are sanitized',async()=>{
 for(const change of [{body:'wrong size'},{mime:'text/html'},{storageError:true}]){const f=fixture(change),res=await f.get();assert.ok([404,503].includes(res.status));assert.equal((await res.text()).includes('secret-storage-path'),false);}
});
test('Publication capability is bound to the signed-in user and exact server contract',async()=>{
 const request=()=>new Request('https://fixture.invalid/functions/v1/resolve-post-media',{method:'POST',body:JSON.stringify({operation:'capabilities'})});
 const f=fixture(),res=await f.handler(request());assert.deepEqual(await res.json(),{contract:1,userId:owner,delivery:'authenticated-bytes'});
 assert.equal((await fixture({contract:0}).handler(request())).status,503);
 assert.equal((await fixture({noAuth:true}).handler(request())).status,401);
});
test('Malformed/duplicate query and arbitrary methods cannot select storage objects',async()=>{
 for(const value of [url+'&assetId='+assetId,url+'&url=https://example.invalid',url.replace(assetId,'invalid')]){
  const f=fixture();assert.equal((await f.handler(new Request(value))).status,400);assert.equal(f.calls.includes('resolve'),false);
 }
 const f=fixture();assert.equal((await f.handler(new Request(url,{method:'DELETE'}))).status,405);assert.deepEqual(f.calls,[]);
});
