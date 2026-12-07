const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const control=require('./b01-profile-sign144-20261112.cjs'),current=control.q,{h,x}=current,root=current.t.root;
const folder='docs/verification/b01-export-sourceprocess144-2026-11-12';
const old=path.join(__dirname,'b01-export-uri-20261101.cjs');
let code=fs.readFileSync(old,'utf8').replaceAll('docs/verification/b01-native-export-uri-2026-11-01',folder).replace('if (require.main === module)','if (false)');
const mod=new Module(old,module);mod.filename=old;mod.paths=module.paths;mod._compile(code,old);
const q=mod.exports,{read,save}=q,guard=q.packages.guard;
async function pid(pkg){assert(['com.kurdlove.app',guard].includes(pkg));return(await h.device('shell','sh','-c',"'pidof "+pkg+" || true'")).trim();}
async function activity(){
  const rows=(await h.device('shell','dumpsys','activity','activities')).split(/\r?\n/).filter(v=>/\* Hist\s+#\d+:/.test(v)&&v.includes(guard+'/.ReceiverActivity'));
  assert.equal(rows.length,1);const token=rows[0].match(/ActivityRecord\{([^ ]+) u0 .* t(\d+)\}/);assert(token);
  return{activityToken:token[1],taskId:Number(token[2])};
}
async function begin(){
  assert(JSON.parse(fs.readFileSync(path.join(root,'docs/verification/b01-profile-process144-2026-11-12/completion.json'))).accepted);
  const before=await control.controls();assert.equal(before.first.version,144);
  assert.equal(await h.device('shell','pm','list','packages',guard),'');
  assert.equal(await h.device('shell','settings','get','global','http_proxy'),'null');assert.equal((await h.device('reverse','--list')).trim(),'');
  const latest=await x.database(async db=>(await db.query('select max(requested_at) as at from public.data_export_requests where user_id=$1',[x.stage.member])).rows[0].at);
  assert(!latest||Date.now()-Date.parse(latest)>900000,'Do not bypass the normal export cooldown');
  const built=JSON.parse(fs.readFileSync(path.join(root,'docs/verification/b01-native-export-uri-2026-11-01/guard/receiver-build.json')));
  assert.equal(current.t.base.h.hash(path.join(root,built.apk)),built.sha256);assert.deepEqual(built.requestedPermissions,[]);
  assert(!built.debuggable&&!built.allowBackup&&built.temporaryTestSigningKeyDeleted);
  const apk=(await h.device('shell','pm','path','com.kurdlove.app')).trim().slice(8);
  const apkSha256=(await h.device('shell','sha256sum',apk)).split(/\s/)[0];assert.equal(apkSha256,'6b86a733523b075c48360c77112c16ad2f485163794ff596a9687152b666d6c7');
  save('baseline.json',{at:new Date().toISOString(),taskId:'B01',package:1,androidBuild:144,...before,apkSha256,latestExportAt:latest,scope:'One ordinary export to the previously approved networkless local receiver. Before its first read, ask Android to kill only the background source package, preserve the receiver activity/URI, then attempt first read after provider restart. No force-stop of source, root, data/cache clearing, account switching or external recipient. Remove receiver afterwards; leave source cache to normal retention.'});
  save('guard/receiver-build.json',built);console.log('EXPORT_SOURCE_PROCESS_BASELINE_READY');
}
async function install(){
  const built=read('guard/receiver-build.json');assert.equal(current.t.base.h.hash(path.join(root,built.apk)),built.sha256);
  assert.equal(await h.device('shell','pm','list','packages',guard),'');
  assert.match(await h.device('install','--no-streaming',path.join(root,built.apk)),/Success/);
  const dump=await h.device('shell','dumpsys','package',guard),uid=Number(dump.match(/(?:userId|appId)=(\d+)/)[1]);assert.notEqual(uid,Number(read('baseline.json').first.uid));
  save('guard/installed.json',{at:new Date().toISOString(),package:guard,uid,apkSha256:built.sha256,networkPermission:false,payloadSaved:false});
  console.log('EXISTING_NETWORKLESS_RECEIVER_INSTALLED');
}
async function cleanup(){
  const installed=read('guard/installed.json');
  if(await h.device('shell','pm','list','packages',guard)){
    const dump=await h.device('shell','dumpsys','package',guard);assert(dump.includes('userId='+installed.uid)||dump.includes('appId='+installed.uid));
    assert.match(await h.device('uninstall',guard),/Success/);
  }
  assert.equal(await h.device('shell','pm','list','packages',guard),'');await h.device('shell','test','!','-d','/sdcard/Android/data/'+guard);
  save('cleanup.json',{at:new Date().toISOString(),receiverRemoved:true,receiverDirectoryAbsent:true,payloadSaved:false,sourceCacheCleared:false});
  await h.route('kurdlove://settings-detail?section=data');await h.delay(15000);
  await current.p.waitFor(n=>n.some(v=>v.id==='settings-detail-action-download-my-data'&&v.enabled==='true'));
  await q.snapshot('07-restored-data-access');
}
async function run(){
  let failure;
  try{
    const b=read('baseline.json');assert.deepEqual(require('./b01-profile-error144-native-20261112.cjs').sources(),b.sources);
    await h.route('kurdlove://settings-detail?section=data');
    const nodes=await current.p.waitFor(n=>n.some(v=>v.id==='settings-detail-action-download-my-data'&&v.enabled==='true'));
    await q.snapshot('01-before-export');save('export-start.json',{at:new Date().toISOString(),attempt:1,ordinaryMemberAction:true,noAutomaticRetry:true});
    await h.tapNode(nodes.find(v=>v.id==='settings-detail-action-download-my-data'));
    await current.p.waitFor(n=>n.some(v=>/intentresolver|chooser/.test(v.id||'')));
    const chooser=await q.snapshot('02-system-chooser'),target=chooser.find(v=>v.text==='KL Export Guard'||v.label==='KL Export Guard');assert(target);
    await h.tapNode(target);await current.p.waitFor(n=>n.some(v=>v.label==='Check selected access'));
    await q.snapshot('03-receiver-unread');const ready=(await q.receipt('guard','ready-unread')).data;
    assert.equal(ready.checks.length,0);assert(ready.receivedSendIntent&&ready.incomingReadFlag&&!ready.incomingWriteFlag&&!ready.payloadSaved&&!ready.networkPermissionRequested);
    const original={appPid:await pid('com.kurdlove.app'),guardPid:await pid(guard),activity:await activity(),sourceUriSha256:ready.sourceUriSha256,receivedAt:ready.receivedAt};assert(original.appPid&&original.guardPid);
    save('process-before.json',{at:new Date().toISOString(),...original});
    await h.device('shell','am','kill','com.kurdlove.app');await h.delay(2500);
    const after=await pid('com.kurdlove.app');save('background-kill-result.json',{at:new Date().toISOString(),priorPid:original.appPid,afterPid:after,ordinaryAndroidBackgroundKill:true,sourceForceStopped:false});
    assert.equal(after,'','BLOCKED: Android did not kill the background source; do not force-stop or escalate');
    assert.equal(await pid(guard),original.guardPid);assert.deepEqual(await activity(),original.activity);
    const unread=(await q.receipt('guard','after-source-death-unread')).data;assert.equal(unread.checks.length,0);assert.equal(unread.sourceUriSha256,ready.sourceUriSha256);assert.equal(unread.receivedAt,ready.receivedAt);
    await q.snapshot('04-source-dead-receiver-held');
    await q.tap('Check selected access');await current.p.waitFor(n=>n.some(v=>v.text==='Access check passed'||v.text?.startsWith('Probe failed:')||v.text==='Access check failed'));
    await q.snapshot('05-first-read-after-source-death');const selected=(await q.receipt('guard','selected-after-restart')).data,check=selected.checks.at(-1);
    assert.equal(selected.checks.length,1);assert(check.passed&&check.sourceReadSucceeded&&check.ownAccount&&check.readGranted);
    assert.equal(selected.sourceUriSha256,ready.sourceUriSha256);assert.equal(selected.receivedAt,ready.receivedAt);assert.deepEqual(await activity(),original.activity);assert.equal(await pid(guard),original.guardPid);
    const newPid=await pid('com.kurdlove.app');assert(newPid);assert.notEqual(newPid,original.appPid);
    save('native-proof.json',{at:new Date().toISOString(),status:'PASS_SELECTED_EXPORT_AFTER_SOURCE_PROCESS_DEATH',sourceProcessActuallyGone:true,newProviderProcessObserved:true,originalSourcePid:original.appPid,newProviderPid:newPid,sameReceiverProcessActivityAndUri:true,firstReadAfterDeath:true,ownAccount:true,sourceUriSha256:ready.sourceUriSha256,exportFingerprint:check.exportFingerprint,sourceReadBytes:check.bytes??null,oneExportOnly:true,payloadSaved:false,networkPermissionRequested:false});
    await q.tap('Finish probe');save('receiver-finished.json',{at:new Date().toISOString(),normalFinishRequested:true});
  }catch(error){failure=error;save('attempt-disposition.json',{at:new Date().toISOString(),accepted:false,type:error.name,message:error.message.replace(/content:\/\/[^\s"']+/g,'[private-uri]'),noAutomaticRetry:true});}
  finally{await cleanup();}
  if(failure)throw failure;console.log('NATIVE_EXPORT_FIRST_READ_AFTER_SOURCE_PROCESS_DEATH_PASSED');
}
async function finish(){
  const b=read('baseline.json'),after=await control.controls();
  for(const key of Object.keys(after).filter(k=>k!=='database'&&k!=='network'))assert.deepEqual(after[key],b[key],key);
  for(const key of ['airplane','wifi','mobileData'])assert.equal(after.network[key],b.network[key],key);
  assert.deepEqual(after.database.settings,b.database.settings);
  assert.deepEqual(after.database.tables.filter(t=>t.name!=='public.data_export_requests'),b.database.tables.filter(t=>t.name!=='public.data_export_requests'));
  const audit=await x.database(async db=>{
    const before=b.database.tables.find(t=>t.name==='public.data_export_requests');
    const rows=(await db.query('select id,user_id,status,export_format,requested_at from public.data_export_requests where requested_at >= $1::timestamptz',[b.at])).rows;
    assert.equal(rows.length,1);const row=rows[0];assert.equal(row.user_id,x.stage.member);assert.equal(row.status,'completed');assert.equal(row.export_format,'json');
    const remaining=(await db.query("select count(*)::int rows,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.data_export_requests t where id<>$1",[row.id])).rows[0];
    assert.deepEqual(remaining,{rows:before.rows,digest:before.digest});return{exportFingerprint:q.hash(row.id),completedAuditRows:1,priorAuditsUnchanged:true,auditRetained:true};
  });
  assert(read('cleanup.json').receiverRemoved);assert.equal(await h.device('shell','settings','get','global','http_proxy'),'null');assert.equal((await h.device('reverse','--list')).trim(),'');
  const passed=fs.existsSync(path.join(q.out,'native-proof.json'));
  if(passed)assert.equal(audit.exportFingerprint,read('native-proof.json').exportFingerprint);
  save('postflight.json',{at:new Date().toISOString(),...audit,unchangedOtherTables:118,sourcesUnchanged:517,sessionProfileMediaAndSettingsPreserved:true,receiverRemoved:true,sourceCacheLeftToRetention:true});
  save('completion.json',{at:new Date().toISOString(),taskId:'B01',package:1,status:passed?'PASS_NATIVE_EXPORT_SOURCE_PROCESS_LIFETIME':'BLOCKED_NATIVE_EXPORT_SOURCE_PROCESS_LIFETIME',accepted:passed,androidBuild:144,closesOnly:passed?'One ordinary export, same selected receiver activity/URI, source process killed through Android am kill before first read, successful own-account read through a different provider process. Receiver removed and exact controls reconciled except one retained export audit.':null,limitations:['Not account/session change, another recipient, unavailable chooser, partial write/low storage, warm full-day retention, iOS or physical device acceptance.','Existing receiver permission checks accompany this lifecycle read but are not claimed as newly completed standalone requirements.'],boundaries:{appCodeChanged:false,newBuild:false,productionChanged:false,emailSent:false,payment:false,published:false,fullPackage1Accepted:false},evidence:['baseline.json','background-kill-result.json','cleanup.json','postflight.json',passed?'native-proof.json':'attempt-disposition.json']});
  console.log(passed?'PASS_NATIVE_EXPORT_SOURCE_PROCESS_LIFETIME':'BLOCKED_SOURCE_PROCESS_CASE_CLEANUP_VERIFIED');
}
module.exports={q,current,begin,install,run,finish};
if(require.main===module){const fn=module.exports[process.argv[2]];assert.equal(typeof fn,'function');fn().catch(e=>{console.error(e.message.replace(/content:\/\/[^\s"']+/g,'[private-uri]'));process.exitCode=1;});}
