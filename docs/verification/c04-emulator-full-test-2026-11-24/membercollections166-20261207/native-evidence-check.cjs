const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/membercollections166-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,''));
const xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const POST='15416600-0000-4000-8000-202612070001',B='40684b8a-e94a-4bfc-94c1-9501d48b98c3';
const BODY='N154 PRIVATE COLLECTION TEST. Fictional staging content for Saved and Liked. Only test account A may read this post. Remove after testing.';
const saved=['profile-saved-item-post-'+POST,'profile-saved-item-profile-'+B].sort(),liked=['profile-liked-post-'+POST];
const rows=(x,type)=>[...x.matchAll(new RegExp('resource-id="(profile-'+type+'-[^"]+)"','g'))].map(m=>m[1]).sort();
function verify(){
 for(const n of ['saved-populated','saved-post-return','saved-profile-return','restart-saved']){assert.deepEqual(rows(xml(n),'saved-item'),saved,n);assert(xml(n).includes('text="lallo.d"'));}
 for(const n of ['liked-populated','liked-post-return','restart-liked']){assert.deepEqual(rows(xml(n),'liked-post'),liked,n);assert(xml(n).includes('All liked posts loaded'));}
 for(const n of ['saved-post-ready','liked-post-ready']){const x=xml(n);assert(x.includes('text="'+BODY+'"'));assert(x.includes('resource-id="like-'+POST+'"'));assert(x.includes('content-desc="Unlike Lallo D'));assert(x.includes('content-desc="Remove saved Lallo D'));}
 assert(xml('saved-profile-ready').includes('text="Halabjayi Peshawa, 31"'));assert(xml('saved-profile-ready').includes('STAGING TEST B. This is a fictional adult profile'));
 for(const [n,actions] of [['post-saved',['savepost']],['post-liked',['likepost','savepost']],['all-actions',['likepost','savepost','saveprofile']],['restart-readback',['likepost','savepost','saveprofile']],['unliked',['savepost','saveprofile']],['post-unsaved',['saveprofile']],['all-undone',[]]]){const r=read(n);assert.equal(r.result,'PASS');assert.deepEqual(r.actions,actions);assert.equal(r.memberBVisibleRows,0);assert(r.otherSavesAndReactionsUnchanged);}
 for(const key of ['mineSaves','mineReactions'])assert.deepEqual(read('restart-readback')[key],read('all-actions')[key]);
 assert(xml('cleanup-unliked').includes('content-desc="Like Lallo D'));assert(xml('cleanup-post-unsaved').includes('content-desc="Save Lallo D'));assert(xml('cleanup-profile-unsaved').includes('Profile removed from saved'));
 assert.deepEqual(rows(xml('cleanup-post-return'),'saved-item'),[saved.find(x=>x.includes('-profile-'))]);
 for(const n of ['cleanup-saved-empty','restored-saved']){assert.deepEqual(rows(xml(n),'saved-item'),[]);assert(xml(n).includes('No saved items yet'));assert(xml(n).includes('text="lallo.d"'));}
 for(const n of ['cleanup-liked-empty','restored-liked']){assert.deepEqual(rows(xml(n),'liked-post'),[]);assert(xml(n).includes('Posts you like will appear here'));assert(xml(n).includes('text="lallo.d"'));}
 assert(!xml('restored-grid').includes(POST));assert(xml('restored-grid').includes('No posts yet'));
 const restart=read('restart');assert.equal(restart.wifi,'1');assert.equal(restart.appDataCleared,false);assert(restart.beforeProcess&&restart.afterProcess&&restart.beforeProcess!==restart.afterProcess);
 assert.equal(read('cleanup').result,'EXACT_PRIVATE_FIXTURE_REMOVED');
 const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixturePosts,0);assert.equal(final.remainingActions,0);assert.equal(final.protectedTablesCompared,120);assert(final.changedTables.every(x=>x==='auth.users'));assert(final.changedAuthFields.every(x=>x.id==='c2741ba3-9008-4a59-8e74-8c493faf8521'&&x.column_name==='updated_at'));
 const binding=read('source-binding');assert.equal(binding.result,'PASS');for(const f of binding.files)assert.equal(crypto.createHash('sha256').update(fs.readFileSync('rork-2026-main/expo/'+f.file)).digest('hex'),f.sha256);
 return {result:'PASS_SCOPED',caseId:'N154',candidate:166,language:'en',theme:'light',savedTypes:['ordinary own private post','ordinary existing staging profile B'],likedType:'ordinary own private post',correctDetailAndReturn:true,persistedAfterOneOnlineRestart:true,originalSessionRetained:true,nativeUndoConfirmed:true,privatePostDeniedToB:true,remainingFixturePosts:0,remainingActions:0,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,counting:'One composite case/one EN-light execution. Setup and cleanup cache restarts are separate from the single persistence acceptance restart.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));
module.exports={dir,read,xml,verify};
