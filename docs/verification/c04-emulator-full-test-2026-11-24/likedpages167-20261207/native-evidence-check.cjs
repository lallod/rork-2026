const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedpages167-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const id=i=>'15716700-0000-4000-8000-20261207'+String(i).padStart(4,'0');
function verify(){
 for(const [phase,count]of[['full',41],['exact',20]]){
  const walk=read(phase+'-walk'),expected=Array.from({length:count},(_,i)=>id(i+1));assert.equal(walk.result,'PASS_EXACT_ORDER_AND_END');assert.deepEqual(walk.seen,expected);assert.equal(walk.steps.at(-1).end,true);
  for(const step of walk.steps){const observed=[...xml(step.label).matchAll(/resource-id="profile-liked-post-([^"\s]+)"/g)].map(m=>m[1]);assert.deepEqual(observed,step.visible);assert.equal(observed.length,new Set(observed).size);assert(observed.every(i=>expected.includes(i)));}
  assert(xml(phase+'-end').includes('text="All liked posts loaded"'));assert(xml(phase+'-end').includes('profile-liked-post-'+id(count)));
  const db=read(phase+'-readback');assert.equal(db.result,'PASS_EXACT_ROWS_UNCHANGED');assert.equal(db.postCount,count);assert.equal(db.reactionCount,count);assert.equal(db.memberBVisibleRows,0);
 }
 assert(xml('full-detail-initial').includes('text="N157 LIKED PAGE 41. Fictional private staging content. Complete detail for item 41."'));
 assert(xml('full-return').includes('profile-liked-post-'+id(41)));assert(xml('full-return').includes('All liked posts loaded'));
 assert.equal(read('trim').removedLikeCount,21);assert.equal(read('trim').remainingFixturePosts,20);assert.equal(read('cleanup').removedLikeCount,20);assert.equal(read('cleanup').remainingFixturePosts,0);
 for(const [name,empty]of[['cleanup-liked','Posts you like will appear here'],['cleanup-grid','No posts yet']]){assert(xml(name).includes(empty));assert(xml(name).includes('text="lallo.d"'));assert(!xml(name).includes('N157 LIKED PAGE'));}
 const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixtureRows,0);assert.equal(final.protectedTablesCompared,120);assert(final.changedTables.every(x=>x==='auth.users'));
 const binding=read('source-binding');assert.equal(binding.result,'PASS');assert.equal(binding.candidate,167);for(const f of binding.files)assert.equal(crypto.createHash('sha256').update(fs.readFileSync('rork-2026-main/expo/'+f.file)).digest('hex'),f.sha256);
 return{result:'PASS_SCOPED',caseId:'N157',candidate:167,newBuild:false,language:'en',theme:'light',uniqueOrderedRowsAcrossThreePages:41,exactPageBoundaryRows:20,endMarkerCorrectForBothDatasets:true,lastItemDetailAndReturn:true,originalSessionPreserved:true,memberBVisibleRows:0,remainingFixtureRows:0,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,counting:'One composite case/one EN-light execution.41-item paging, last detail/return,20-item boundary and cleanup are subphases. Only ordinary eligible private own text posts; mixed-source/filter/error/concurrent page transitions remain open.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));module.exports={dir,read,xml,verify};
