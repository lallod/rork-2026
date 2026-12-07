const test=require('node:test'),assert=require('node:assert/strict');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {PostAccessStore}=loadSource('rork-2026-main/expo/lib/feed/postAccessStore.ts');
function fixture(){let now=1000;const calls=[];const f={};const store=new PostAccessStore(async(userId,ids)=>{calls.push({userId,ids:[...ids]});return f.read(userId,ids);},()=>now);
 f.read=async(userId,ids)=>({ids,accessToken:userId+'-token'});return Object.assign(f,{store,calls,time:value=>{now=value;}});}
test('One shared batch grants only the requesting account and expires within 30 seconds',async()=>{
 const f=fixture();f.store.configure('A',true);f.store.watch('A',['one','two']);f.store.watch('A',['one']);await f.store.tick();
 assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].ids,['one','two']);assert.equal(f.store.allowed('A','one'),true);assert.equal(f.store.allowed('B','one'),false);
 f.time(31000);assert.equal(f.store.allowed('A','one'),false);assert.equal(f.store.credential('A','one'),'');
});
test('Unfollow/block invalidation and background hide bytes and content immediately',async()=>{
 const f=fixture();f.store.configure('A',true);f.store.watch('A',['one']);await f.store.tick();f.store.invalidate();assert.equal(f.store.allowed('A','one'),false);
 await f.store.tick();f.store.configure('A',false);assert.equal(f.store.credential('A','one'),'');f.store.configure('A',true);assert.equal(f.store.allowed('A','one'),false);
 await f.store.tick();assert.equal(f.store.allowed('A','one'),true);
});
test('Old-account and old-epoch responses cannot restore a revoked lease',async()=>{
 const f=fixture();let release;f.read=()=>new Promise(done=>{release=done;});f.store.configure('A',true);f.store.watch('A',['one']);const pending=f.store.tick();
 f.store.configure('B',true);release({ids:['one'],accessToken:'A-secret'});await pending;assert.equal(f.store.allowed('B','one'),false);assert.equal(f.store.credential('A','one'),'');
 f.store.configure('A',true);assert.equal(f.store.allowed('A','one'),false);
});
test('Expiry uses request start, so delayed success cannot extend the display bound',async()=>{
 const f=fixture();let release;f.read=()=>new Promise(done=>{release=done;});f.store.configure('A',true);f.store.watch('A',['one']);const pending=f.store.tick();
 f.time(31001);release({ids:['one'],accessToken:'A-token'});await pending;assert.equal(f.store.allowed('A','one'),false);
});
test('Errors and server omissions revoke formerly allowed posts',async()=>{
 const f=fixture();f.store.configure('A',true);f.store.watch('A',['one','two']);await f.store.tick();
 f.read=async()=>({ids:['one'],accessToken:'A-token'});f.time(21000);await f.store.tick();assert.equal(f.store.allowed('A','two'),false);
 f.read=async()=>{throw Error('offline');};f.time(41000);await f.store.tick();assert.equal(f.store.allowed('A','one'),false);
});
test('More than 100 references use bounded batches and no per-card loop',async()=>{
 const f=fixture(),ids=Array.from({length:207},(_,i)=>String(i));f.store.configure('A',true);f.store.watch('A',ids);await f.store.tick();
 assert.deepEqual(f.calls.map(x=>x.ids.length),[100,100,7]);assert.ok(ids.every(id=>f.store.allowed('A',id)));await f.store.tick();assert.equal(f.calls.length,3);
});
test('Extra response IDs and empty credentials fail closed',async()=>{
 const f=fixture();f.store.configure('A',true);f.store.watch('A',['one']);f.read=async()=>({ids:['foreign'],accessToken:'A-token'});await f.store.tick();assert.equal(f.store.allowed('A','foreign'),false);
 f.store.invalidate();f.read=async()=>({ids:['one'],accessToken:''});await f.store.tick();assert.equal(f.store.allowed('A','one'),false);
});
test('Removing one of two consumers retains the shared lease; removing both erases it',async()=>{
 const f=fixture();f.store.configure('A',true);const a=f.store.watch('A',['one']),b=f.store.watch('A',['one']);await f.store.tick();a();assert.equal(f.store.allowed('A','one'),true);b();assert.equal(f.store.allowed('A','one'),false);
});
test('An in-flight local unfollow/block cannot reauthorize its old relationship',async()=>{
 const f=fixture();f.store.configure('A',true);f.store.watch('A',['one']);await f.store.tick();const release=f.store.pause('A');
 assert.equal(f.store.allowed('A','one'),false);f.time(21000);await f.store.tick();assert.equal(f.calls.length,1);
 release();assert.equal(f.store.allowed('A','one'),false);f.read=async()=>({ids:[],accessToken:'A-token'});await f.store.tick();assert.equal(f.store.allowed('A','one'),false);
});
test('Old-account pause releases cannot affect a later session or another pending action',async()=>{
 const f=fixture();f.store.configure('A',true);const old=f.store.pause('A');f.store.configure('',false);f.store.configure('A',true);
 f.store.watch('A',['one']);await f.store.tick();assert.equal(f.store.allowed('A','one'),true);const current=f.store.pause('A');
 old();await f.store.tick();assert.equal(f.store.allowed('A','one'),false);current();await f.store.tick();assert.equal(f.store.allowed('A','one'),true);
});
