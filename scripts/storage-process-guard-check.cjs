const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { lockFixture, sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const results = [];
async function check(name, run) { try { await run(); results.push({name,status:'PASS'}); } catch(error) {results.push({name,status:'FAIL',detail:error.stack});} }
function guard(module, throws=false, executionEnvironment='standalone') {
  return loadSource('rork-2026-main/expo/lib/events/storageProcessGuard.android.ts', {imports:{expo:{requireOptionalNativeModule(name){
    assert.equal(name,'KurdLoveStorageProcessGuard');if(throws)throw Error('native unavailable');return module;
  }},'expo-constants':{default:{executionEnvironment},ExecutionEnvironment:{StoreClient:'storeClient'}}}});
}
async function main(){
  await check('Expo Go retains conservative locking without native recovery',()=>guard(null,false,'storeClient').assertStorageProcessReady());
  for(const environment of ['standalone','bare',undefined,'unexpected'])await check('missing guard fails closed in '+environment,()=>assert.throws(()=>guard(null,false,environment).assertStorageProcessReady()));
  await check('native process with exact policy and ownership permits lock acquisition',()=>guard({policyVersion:1,isReady:()=>true}).assertStorageProcessReady());
  for(const module of [undefined,{}, {policyVersion:0,isReady:()=>true},{policyVersion:2,isReady:()=>true},{policyVersion:'1',isReady:()=>true},{policyVersion:1},{policyVersion:1,isReady:()=>false},{policyVersion:1,isReady:()=>1},{policyVersion:1,isReady:()=>Promise.resolve(true)},{policyVersion:1,isReady(){throw Error('native denied');}}]) {
    await check('uncertain native capability fails closed '+results.length,()=>assert.throws(()=>guard(module).assertStorageProcessReady()));
  }
  await check('bridge errors do not fall back to unguarded writes',()=>assert.throws(()=>guard(null,true).assertStorageProcessReady()));
  await check('iOS/web unchanged no-op performs no native call',()=>loadSource('rork-2026-main/expo/lib/events/storageProcessGuard.ts').assertStorageProcessReady());
  await check('native denial prevents hashing, mkdir and callback',async()=>{
    const f=lockFixture('android',sharedLocks(),{assertProcessReady(){throw Error('unavailable');}});
    await assert.rejects(()=>f.api.withLocalEventStorageLock('kurdlove_local_events',async()=>assert.fail('callback')),e=>e.name==='LocalEventStorageAccessError');
    assert.equal(f.shared.log.length,0);
  });
  await check('lost process ownership while hashing prevents all filesystem access',async()=>{
    let checks=0;const f=lockFixture('android',sharedLocks(),{assertProcessReady(){if(++checks===2)throw Error('lease lost');}});
    await assert.rejects(()=>f.api.withLocalEventStorageLock('kurdlove_local_events',async()=>assert.fail('callback')));
    assert.equal(checks,2);assert.equal(f.shared.log.length,0);
  });
  await check('native bridge cannot initiate recovery or release the process lease',()=>{
    const root='rork-2026-main/expo/modules/storage-process-guard/';
    const module=fs.readFileSync(root+'android/src/main/java/expo/modules/kurdlovestorage/StorageProcessGuardModule.kt','utf8');
    assert.deepEqual([...module.matchAll(/Function\("(\w+)"\)/g)].map(m=>m[1]),['isReady','recoverySummary']);
    assert.doesNotMatch(module,/start\(|release\(|close\(|OnDestroy/);
    const listener=fs.readFileSync(root+'android/src/main/java/expo/modules/kurdlovestorage/StorageProcessGuardPackage.kt','utf8');
    assert.match(listener,/onCreate\(application: Application\)/);assert.match(listener,/lease\.start\(application\.filesDir\)/);assert.match(listener,/Os\.lstat/);
    const core=fs.readFileSync(root+'android/src/main/java/expo/modules/kurdlovestorage/StorageProcessLease.java','utf8');
    assert.doesNotMatch(core,/\.delete\(|deleteRecursively|\.release\(|System\.currentTimeMillis|lastModified/);
    const config=JSON.parse(fs.readFileSync(root+'expo-module.config.json','utf8'));assert.deepEqual(config.platforms,['android']);
    assert.deepEqual(config.android.modules,['expo.modules.kurdlovestorage.StorageProcessGuardModule']);
  });
  console.log(JSON.stringify({check:'storage-process-guard',total:results.length,passed:results.filter(x=>x.status==='PASS').length,results},null,2));
  if(results.some(x=>x.status!=='PASS'))process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
