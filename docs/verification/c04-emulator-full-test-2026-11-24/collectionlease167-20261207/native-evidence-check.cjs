const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionlease167-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const post='15616700-0000-4000-8000-202612070001',body='N156 CACHED COLLECTION TEST. Fictional staging text. Hide this preview when its access check cannot be renewed.';
function verify(){
 const off=read('offline');for(const key of ['wifi','mobile','airplane','appPid'])assert.equal(off.after[key],off.before[key]);assert.equal(off.offline.wifi,'0');assert.equal(off.offline.mobile,'0');assert(off.offline.network.includes('none'));assert(off.beforeNetworkRestore.network.includes('none'));assert(!off.after.network.includes('none'));assert.equal(off.beforeNetworkRestore.appPid,off.before.appPid);assert(off.screens[0].upperBoundMs<30000);
 for(const key of ['savedAfterExpiry','likedAfterExpiry','resumedLiked','resumedSaved'])assert.equal(off[key].containsFixture,false);
 for(const [tab,row]of[['saved','profile-saved-item-post-'],['liked','profile-liked-post-']])for(const phase of ['populated','recovered'])assert(xml(phase+'-'+tab).includes(row+post));
 for(const n of ['offline-saved-expired','offline-liked','offline-resumed-liked','offline-resumed-saved']){assert(!xml(n).includes(post));assert(!xml(n).includes('N156 CACHED'));}
 assert(xml('recovered-detail').includes('text="'+body+'"'));assert(xml('recovered-return').includes('profile-saved-item-post-'+post));
 for(const n of ['granted','offline-server-allowed','recovered']){assert.equal(read(n).viewerVisibleRows,1);assert.equal(read(n).mineFollow[0].deleted_at,null);assert.equal(read(n).mineSaves.length,1);assert.equal(read(n).mineReactions.length,1);}
 for(const key of ['post','mineFollow','mineSaves','mineReactions'])assert.deepEqual(read('granted')[key],read('recovered')[key]);
 assert.equal(read('recovery-process').appPid,off.before.appPid);assert.equal(read('recovery-process').wifi,'1');
 assert.equal(read('cleanup').result,'EXACT_FIXTURE_REMOVED');const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixtureRows,0);assert.equal(final.protectedTablesCompared,120);assert(final.changedTables.every(x=>x==='auth.users'));
 for(const [tab,empty]of[['saved','No saved items yet'],['liked','Posts you like will appear here']]){assert(xml('cleanup-'+tab).includes(empty));assert(xml('cleanup-'+tab).includes('text="lallo.d"'));assert(!xml('cleanup-'+tab).includes(post));}
 const binding=read('source-binding');assert.equal(binding.result,'PASS');assert.equal(binding.candidate,167);for(const f of binding.files)assert.equal(crypto.createHash('sha256').update(fs.readFileSync('rork-2026-main/expo/'+f.file)).digest('hex'),f.sha256);
 return{result:'PASS_SCOPED',caseId:'N156',candidate:167,newBuild:false,language:'en',theme:'light',savedExpiryUpperBoundMs:off.screens[0].upperBoundMs,bothCollectionsHideProtectedText:true,offlineBackgroundResumeKeepsBothHidden:true,bothRecoverAfterNetworkRestored:true,processAndOriginalSessionPreserved:true,serverPermissionAndInteractionsUnchanged:true,correctSavedDetailAndReturn:true,remainingFixtureRows:0,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,counting:'One composite case/one EN-light execution. Two tabs, expiry, background/resume, recovery and cleanup are subphases; only Saved has timed capture, Liked checked afterwards.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));module.exports={dir,read,xml,verify};
