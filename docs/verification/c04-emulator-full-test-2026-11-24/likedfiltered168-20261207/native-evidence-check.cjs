const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedfiltered168-20261207/',build='tmp/c04-likedfiltered169-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
function verify(){
 const before=xml('filtered-before168');assert(before.includes('Posts you like will appear here'));assert(!before.includes('profile-liked-post-'));
 const prepared=read('prepare'),failed=read('failed-readback'),walk=read('recovery-walk'),expected=Array.from({length:21},(_,i)=>'15916800-0000-4000-8000-20261207'+String(i+21).padStart(4,'0'));
 assert.equal(prepared.rawReactionIds.length,41);assert.deepEqual(prepared.eligibleIds,expected);assert.deepEqual(failed.eligibleIds,expected);assert.equal(failed.memberBVisibleRows,0);
 assert.equal(walk.result,'PASS_EXACT_ORDER_AND_END');assert.deepEqual(walk.seen,expected);
 for(const step of walk.steps){const screen=xml(step.label),rows=[...screen.matchAll(/resource-id="profile-liked-post-([^"\s]+)"/g)].map(m=>m[1]);assert.deepEqual(rows,step.visible);assert.equal(rows.length,new Set(rows).size);for(let i=1;i<=20;i++)assert(!screen.includes('N159 FILTERED '+String(i).padStart(2,'0')+'.'));}
 assert(xml('recovery-end').includes('All liked posts loaded'));assert(xml('recovered-detail169').includes('text="N159 FILTERED 41. Fictional private staging content. Complete detail for item 41."'));assert(xml('recovered-return169').includes('profile-liked-post-'+expected.at(-1)));
 assert.deepEqual(read('recovered-readback').eligibleIds,expected);assert.equal(read('recovered-readback').postCount,41);
 for(const [n,empty]of[['cleanup-liked','Posts you like will appear here'],['cleanup-grid','No posts yet']]){assert(xml(n).includes(empty));assert(xml(n).includes('text="lallo.d"'));assert(!xml(n).includes('N159 FILTERED'));}
 const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixtureRows,0);assert.equal(final.protectedTablesCompared,120);assert(final.changedTables.every(x=>x==='auth.users'));
 const manifest=JSON.parse(fs.readFileSync(build+'candidate.json'));assert.equal(manifest.versionCode,169);assert.deepEqual(manifest.changedProductSources,['lib/api/social.ts']);for(const [f,hash]of Object.entries(manifest.sourceControls))assert.equal(crypto.createHash('sha256').update(fs.readFileSync('rork-2026-main/expo/'+f)).digest('hex'),hash);
 const install=JSON.parse(fs.readFileSync(build+'installation.json')),sign=JSON.parse(fs.readFileSync(build+'signing.json'));assert.equal(install.after.versionCode,169);assert(install.dataPreservingUpgrade);assert.equal(install.installedApkSha256,sign.sha256);
 for(const n of ['filtered-after','liked-feed-after','pagination-after','feed-read-after'])assert.equal(read(n).status,'PASS');assert.equal(read('validation').total,64);
 return{result:'PASS_SCOPED',caseId:'N159',candidateBefore:168,candidateAfter:169,language:'en',theme:'light',reproducedFalseEmptyList:true,rejectedLeadingRowsSkipped:20,eligibleRowsReachedExactlyOnce:21,correctEnd:true,lastItemDetailAndReturn:true,originalSessionPreserved:true,remainingFixtureRows:0,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,counting:'One case, two native executions:168 reproduced failure and169 aftertest. Filtered first window, next visible page, detail and cleanup are subphases. No general concurrent mutation/language/theme/fulltest acceptance.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));module.exports={dir,build,read,xml,verify};
