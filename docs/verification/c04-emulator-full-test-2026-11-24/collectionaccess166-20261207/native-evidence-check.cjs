const fs=require('fs'),assert=require('assert/strict');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionaccess166-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const post='15516600-0000-4000-8000-202612070001',saved='profile-saved-item-post-'+post,liked='profile-liked-post-'+post;
function verify(){
 assert(read('timed-revoke166').observedRowStillPresent);assert(read('timed-revoke166').screens[1].upperBoundMs>30000);assert.equal(read('denied166').viewerVisibleRows,0);assert(xml('revoked-saved166').includes(saved));assert(!xml('revoked-liked166').includes(liked));
 for(const version of [166,167])for(const [tab,row]of[['saved',saved],['liked',liked]])assert(xml('granted-'+tab+version).includes(row));
 assert.equal(read('timed-revoke167').observedRowStillPresent,false);assert(read('timed-revoke167').screens[0].upperBoundMs<30000);assert.equal(read('denied167').viewerVisibleRows,0);
 for(const [tab,row]of[['saved',saved],['liked',liked]]){assert(!xml('revoked-'+tab+'167').includes(row));assert(!xml('revoked-'+tab+'167').includes('N155 FOLLOWERS'));assert(xml('recovered-'+tab+'167').includes(row));assert(!xml('cleanup-'+tab+'167').includes(row));assert(xml('cleanup-'+tab+'167').includes('text="lallo.d"'));}
 assert.equal(read('recovered167').viewerVisibleRows,1);assert(xml('recovered-detail167').includes('N155 FOLLOWERS COLLECTION TEST. Fictional staging text. This preview must disappear when access is removed.'));assert(xml('recovered-return167').includes(saved));
 assert(read('timed-revoke167').appPidBefore);assert.equal(read('timed-revoke167').appPidBefore,read('timed-revoke167').appPidAfter);assert.equal(read('recovery-process').appPid,read('timed-revoke167').appPidBefore);assert.equal(read('recovery-process').wifi,'1');
 assert(xml('cleanup-saved167').includes('No saved items yet'));assert(xml('cleanup-liked167').includes('Posts you like will appear here'));
 assert.equal(read('checks').total,55);assert.equal(read('checks').result,'PASS');
 const build='tmp/c04-collectionaccess167-20261207/';const binding=JSON.parse(fs.readFileSync(build+'bundle-check.json')),install=JSON.parse(fs.readFileSync(build+'installation.json'));
 assert.equal(binding.result,'PASS');assert.deepEqual(binding.scopedFiles,['app/(tabs)/profile/index.tsx']);assert.equal(install.after.versionCode,167);assert(install.dataPreservingUpgrade);assert.equal(install.clearData,false);
 const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixtureRows,0);assert.equal(final.protectedTablesCompared,120);assert(final.changedTables.every(x=>x==='auth.users'));assert.equal(read('cleanup').result,'EXACT_FIXTURE_REMOVED');
 return{result:'PASS_SCOPED',caseId:'N155',candidateBefore:166,candidateAfter:167,language:'en',theme:'light',originalFailureRetained:true,savedRevocationUpperBoundMs:read('timed-revoke167').screens[0].upperBoundMs,savedCaptionAbsentAfterRevocation:true,likedAbsentAfterRevocation:true,regrantRestoresBoth:true,correctSavedDetailAndReturn:true,fixtureRemoved:true,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,counting:'One composite case,166 failing execution plus167 successful aftertest. Setup and cleanup subphases are not extra cases. Liked absence checked after the timed Saved sequence; no independent Liked latency claim.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));module.exports={dir,read,xml,verify};
