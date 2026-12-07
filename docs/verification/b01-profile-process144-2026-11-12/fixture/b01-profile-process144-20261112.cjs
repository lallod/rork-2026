const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const file=path.join(__dirname,'b01-profile-multitable144-20261112.cjs');
let source=fs.readFileSync(file,'utf8');
const replace=(a,b)=>{assert(source.includes(a),a);source=source.replaceAll(a,()=>b);};
replace('b01-profile-multitable144-2026-11-12','b01-profile-process144-2026-11-12');
replace('B01 partial field recovery.','B01 partial process recovery.');
replace('Neutral staging walk after an explicit retry.','Neutral staging walk after a process restart.');
replace('module.exports={q,root,out,','module.exports={section,fill,q,root,out,');
replace('if(require.main===module)','if(false)');
const mod=new Module(file,module);mod.filename=file;mod.paths=module.paths;mod._compile(source,file);
const base=mod.exports,{q,read,save,capture,section,fill,bio,ideal}=base;
const control=require('./b01-profile-sign144-20261112.cjs');
async function restart(){
  assert(read('process-stopped').noAppProcess);assert(read('ack-cut').withheldBytes>0);
  assert(read('relay-final').androidProxyRestored&&read('relay-final').temporaryReverseRemoved);
  const profile=await q.p.profileState(),before=read('before');assert.equal(profile.profiles[0].bio,bio);
  for(const key of ['user_locations','kurdish_culture_info','dating_preferences','profile_photos'])assert.deepEqual(profile[key],before.profile[key],key);
  assert.deepEqual(await q.photo.mediaState(),before.media);
  save('partial-server-state',{at:new Date().toISOString(),passed:true,profile,differences:q.p.difference(before.profile,profile),firstFieldCommitted:true,laterTablesOriginal:true});
  await q.h.route('kurdlove://edit-profile');await q.h.delay(18000);
  const newPid=await q.h.device('shell','pidof','com.kurdlove.app');assert(newPid);assert.notEqual(newPid,read('process-stopped').previousPid);
  await section('about','edit-profile-bio');const a=await q.h.ui();assert.equal(a.find(n=>n.id==='edit-profile-bio')?.text,bio);await capture('04-restarted-bio',a);
  await section('dating','edit-profile-height');const d=(await q.nav.find('edit-profile-ideal-date')).nodes;assert.equal(d.find(n=>n.id==='edit-profile-ideal-date')?.text??'',before.profile.dating_preferences[0].ideal_date??'');await capture('05-restarted-original-dating',d);
  assert.deepEqual(await q.p.profileState(),profile);
  save('restart-readback',{at:new Date().toISOString(),passed:true,newPid,committedBioVisible:true,unsavedDatingFieldNotFalselyPersisted:true,originalSessionReused:true,draftSurvivalAcrossDeathNotClaimed:true});
}
async function complete(){
  assert(read('restart-readback').passed);await fill('edit-profile-ideal-date',ideal);await capture('06-only-missing-field',await q.h.ui());
  await q.p.tap('edit-profile-save');await q.h.delay(15000);await capture('07-completed-profile');
  const state=await q.p.profileState();assert.equal(state.profiles[0].bio,bio);assert.equal(state.dating_preferences[0].ideal_date,ideal);
  for(const key of Object.keys(state))assert.equal(state[key].length,read('before').profile[key].length,key);
  assert.deepEqual(await q.photo.mediaState(),read('before').media);
  save('complete-readback',{at:new Date().toISOString(),passed:true,onlyMissingFieldReentered:true,noNewRowsOrMedia:true,profile:state});
  await q.h.route('kurdlove://edit-profile');await q.h.delay(5000);
  await section('about','edit-profile-bio');const a=await q.h.ui();assert.equal(a.find(n=>n.id==='edit-profile-bio')?.text,bio);await capture('08-reopened-bio',a);
  await section('dating','edit-profile-height');const d=(await q.nav.find('edit-profile-ideal-date')).nodes;assert.equal(d.find(n=>n.id==='edit-profile-ideal-date')?.text,ideal);await capture('09-reopened-dating',d);
  save('reopened',{passed:true,bothFieldsReopened:true});
}
async function finish(){
  for(const key of ['partial-server-state','restart-readback','complete-readback','reopened','restore-readback'])assert(read(key).passed,key);
  const before=read('before'),after=await control.controls();for(const key of Object.keys(after))assert.deepEqual(after[key],before[key],key);
  assert.equal(await q.h.device('shell','settings','get','global','http_proxy'),'null');assert.equal((await q.h.device('reverse','--list')).trim(),'');
  save('postflight',{at:new Date().toISOString(),...after,allControlsRestored:true});
  save('completion',{at:new Date().toISOString(),taskId:'B01',package:1,status:'PASS_NATIVE_PROFILE_PARTIAL_WRITE_PROCESS_RESTART',accepted:true,androidBuild:144,closesOnly:'Process interruption after the first profile field committed and before its acknowledgement, with later tables unchanged. Normal restart shows the committed field and original unsaved field; re-enter only the missing field, save/reopen and exactly restore without duplicate rows/media.',evidence:['ack-cut.json','process-stopped.json','partial-server-state.json','restart-readback.json','complete-readback.json','reopened.json','restore-readback.json','postflight.json'],limitations:['Does not claim unsaved draft text survives process death.','Only this already-open process boundary; no account switch, further arbitrary combinations, iOS or physical acceptance.'],boundaries:{appCodeChanged:false,backendCodeChanged:false,newBuild:false,productionChanged:false,emailSent:false,payment:false,published:false,fullPackage1Accepted:false}});
  console.log('PASS_NATIVE_PROFILE_PARTIAL_WRITE_PROCESS_RESTART');
}
async function scope(){save('process-scope',{at:new Date().toISOString(),supersedesBaselineScopeTextOnly:true,taskId:'B01',package:1,scope:'Existing uncovered process-death boundary during partial multi-table profile save. Two neutral edits, first server write commits, acknowledgement withheld and source process stopped. Normal restart must show committed bio and original later field; enter only the missing field, save/reopen and restore. No claim that unsaved text survives process death.',ordinaryExistingMemberOnly:true,noAppDataOrSessionClear:true,noNewBuild:true});}
module.exports={...base,scope,restart,complete,finish};
if(require.main===module){const fn=module.exports[process.argv[2]];assert.equal(typeof fn,'function');fn().catch(e=>{console.error(e.stack);process.exitCode=1;});}
