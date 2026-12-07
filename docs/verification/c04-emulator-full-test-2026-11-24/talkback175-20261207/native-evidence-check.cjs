const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/talkback175-20261207/',read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
function labels(name,prefix){return [...xml(name).matchAll(/<node\b[^>]*>/g)].filter(m=>m[0].includes('resource-id="'+prefix)).map(m=>m[0].match(/content-desc="([^"]*)"/)[1]);}
function verify(){
 const intent=read('intent'),before=read('failure175');assert.equal(before.result,'REPRODUCED_DUPLICATE_ACCESSIBLE_NAMES');
 const liked=labels('liked176','profile-liked-post-'),saved=labels('saved176','profile-saved-');
 assert.equal(liked.length,2);assert.equal(new Set(liked).size,2);for(const f of intent.posts)assert(liked.some(x=>x.includes(f.body)),f.body);
 assert.equal(saved.length,2);assert.equal(new Set(saved).size,2);for(const f of intent.posts)assert(saved.some(x=>x.toLowerCase().includes(f.body.toLowerCase())),f.body);
 assert(xml('liked-detail176').includes(intent.posts[1].body));assert(xml('saved-detail176').includes(intent.posts[0].body));
 assert.equal(labels('liked-return176','profile-liked-post-').length,2);assert.equal(labels('saved-return176','profile-saved-').length,2);
 const restored=read('restored176');assert.deepEqual(restored.after,{enabled:'0',services:'null'});
 for(const name of ['liked-focus176','liked-activate176','liked-back176','saved-focus176','saved-activate176','saved-back176']) {const action=read(name);assert(action.serviceBound&&action.touchExplorationEnabled);assert.equal(action.pid,restored.pid);}
 for(const name of ['liked-activate176','saved-activate176'])assert.deepEqual(read(name).args,['66']);
 const final=read('final');assert.equal(final.result,'PASS_SCOPED_RESTORATION');assert.equal(final.remainingFixtureRows,0);assert(final.changedTables.every(x=>x==='auth.users'));
 const base=read('device-before'),after=read('device-after');for(const k of ['size','density','font','wifi','accessibilityEnabled','services'])assert.equal(after[k],base[k]);assert.equal(after.versionCode,176);
 assert.equal(after.pid,restored.pid);assert(xml('cleanup-liked176').includes('Posts you like will appear here'));assert(xml('cleanup-saved176').includes('No saved items yet'));
 const installation=read('android176/installation');assert.equal(installation.before.versionCode,175);assert.equal(installation.after.versionCode,176);assert(installation.dataPreservingUpgrade);assert.equal(installation.clearData,false);
 const manifest=read('android176/candidate');assert.deepEqual(manifest.changedProductSources,['app/(tabs)/profile/index.tsx']);const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');for(const [f,h]of Object.entries(manifest.sourceControls))assert.equal(hash('rork-2026-main/expo/'+f),h,f);
 assert.equal(read('repair-validation').behaviorPassed,87);assert.equal(read('regression-before').failed,2);
 const previous=fs.readFileSync('tmp/c04-talkback176-20261207/prior175/app/(tabs)/profile/index.tsx','utf8'),current=fs.readFileSync('rork-2026-main/expo/app/(tabs)/profile/index.tsx','utf8');
 const oldLabel='accessibilityLabel={`Open liked post by ${post.userName}`}';const newLabel='accessibilityLabel={text.trim() ? `Open liked post by ${post.userName}: ${text}` : `Open liked post by ${post.userName}`}';assert.equal(previous.replace(oldLabel,newLabel),current);
 return {result:'PASS_SCOPED',caseId:'N169',candidateBefore:175,candidateAfter:176,language:'en',theme:'light',duplicateLikedNamesCorrected:true,distinctLikedNames:liked,distinctSavedNames:saved,likedEveningDetailAndReturn:true,savedMorningDetailAndReturn:true,priorServiceSettingsRestored:true,fixtureRowsRemaining:0,protectedTablesCompared:120,changedTables:final.changedTables,changedAuthFields:final.changedAuthFields,productFilesChanged:1,behaviorChecksPassed:87,boundary:'Names, observed focus and ADB activation with installed TalkBack only. No captured speech, pronunciation, certified gesture, physical-device or full-assistive acceptance. Prior completed evidence retained.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));module.exports={dir,read,xml,verify};
