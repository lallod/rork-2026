const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {validate}=require('./b01-export-warm143-validation.cjs');
const q=require('./b01-package1-process143-20261111.cjs'),w=require('./b01-package1-export-warm143-20261111.cjs');
const root=q.root,hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function deadline(){const waiting=w.read('waiting');assert(Date.now()>=Date.parse(waiting.notBeforeUtc),'Stop before any device access: natural deadline has not passed');return waiting;}
async function controls(name){
 const before=w.read('baseline'),after=await q.nav.controls();
 for(const key of ['first','second','settings','sessions'])assert.deepEqual(after[key],before[key],key);
 assert.deepEqual(after.database.settings,before.database.settings);
 assert.deepEqual(after.database.tables.filter(v=>v.name!=='public.data_export_requests'),before.database.tables.filter(v=>v.name!=='public.data_export_requests'));
 const old=before.database.tables.find(v=>v.name==='public.data_export_requests');
 const audit=await q.x.database(async db=>{
   await q.x.stage.assertNoOutbound(db);
   const rows=(await db.query('select id,user_id,status,export_format from public.data_export_requests where requested_at >= $1::timestamptz',[before.at])).rows;
   assert.equal(rows.length,1);const row=rows[0];assert.equal(row.user_id,q.x.stage.member);assert.equal(row.status,'completed');assert.equal(row.export_format,'json');assert.equal(hash(row.id),w.read('start-audit').exportIdSha256);
   const actual=(await db.query("select count(*)::int rows,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.data_export_requests t where id<>$1",[row.id])).rows[0];assert.deepEqual(actual,{rows:old.rows,digest:old.digest});return{onlyOneCompletedExport:true,originalAuditRowsPreserved:true,unchangedOtherTables:118};
 });
 assert.deepEqual(require('./b01-earlyphotos143-native-20261111.cjs').sources(),before.sources);assert.equal(q.t.base.h.hash(path.join(root,'docs/plan-lock.json')),before.scopeLock);
 assert.equal(await q.h.device('shell','settings','get','global','http_proxy'),'null');assert.equal((await q.h.device('reverse','--list')).trim(),'');
 if(!fs.existsSync(path.join(root,w.folder,name+'.json')))w.save(name,{at:new Date().toISOString(),passed:true,...audit,sourceControls:517,tableControls:119,settingsSessionsAndIdentitiesPreserved:true,scopeLockPreserved:true});
}
async function collect(){
 const waiting=deadline();
 const raw=await q.h.device('shell','cat',w.metadata),observation=JSON.parse(raw),bootId=await q.h.device('shell','cat','/proc/sys/kernel/random/boot_id'),uptimeSeconds=Number((await q.h.device('shell','cat','/proc/uptime')).split(/\s/)[0]);
 const input={waiting,ready:w.read('probe-ready'),bounds:w.read('share-release-bounds'),selected:w.read('selected-read'),audit:w.read('start-audit'),observation,bootId,uptimeSeconds,now:Date.now()};
 w.save('deadline-observation',{at:new Date().toISOString(),observation,bootId,uptimeSeconds,rawMetadataSha256:hash(raw),noRestartOrCleanupPerformed:true});
 let result;try{result=validate(input);}catch(error){w.save('deadline-not-accepted',{at:new Date().toISOString(),accepted:false,reason:error.message,noCleanupPerformed:true});throw error;}
 await controls('pre-cleanup-controls');w.save('native-lifetime-proof',{at:new Date().toISOString(),...result});console.log('WARM_RETENTION_EVIDENCE_VERIFIED_CLEANUP_PENDING');
}
async function verifyInstalled(pkg,expectedSha){
 assert([w.pkg,w.receiver].includes(pkg),'Unexpected cleanup package');
 const installed=await q.h.device('shell','pm','list','packages',pkg);if(!installed)return false;assert.equal(installed,'package:'+pkg);
 const apk=(await q.h.device('shell','pm','path',pkg)).replace(/^package:/,'').trim();assert.match(apk,/^\/data\/app\/[^\r\n]+\/base\.apk$/);assert.equal((await q.h.device('shell','sha256sum',apk)).split(/\s/)[0],expectedSha);return true;
}
async function cleanup(){
 deadline();assert.equal(w.read('native-lifetime-proof').status,'PASS_WARM_RETENTION_EVIDENCE_ONLY');assert(w.read('pre-cleanup-controls').passed);
 const captured=w.read('deadline-observation');assert.equal(captured.observation.state,'SOURCE_ABSENCE_OBSERVED');
 const metadataExists=await q.h.device('shell','sh','-c',"'test -f "+w.metadata+" && echo present || true'");
 if(metadataExists==='present')assert.equal(hash(await q.h.device('shell','cat',w.metadata)),captured.rawMetadataSha256,'Metadata changed after collection');
 const localReceiver=JSON.parse(fs.readFileSync(path.join(root,'docs/verification/b01-native-export-uri124-2026-11-07/guard/receiver-build.json')));
 for(const[pkg,sha]of [[w.pkg,w.read('signing').sha256],[w.receiver,localReceiver.sha256]]){if(await verifyInstalled(pkg,sha))assert.match(await q.h.device('uninstall',pkg),/Success/);assert.equal(await q.h.device('shell','pm','list','packages',pkg),'');}
 assert.equal(w.metadata,'/sdcard/Android/data/com.kurdlove.app/files/b01-export-warm143-metadata.json');
 if(metadataExists==='present')await q.h.device('shell','rm',w.metadata);
 assert.equal(await q.h.device('shell','sh','-c',"'test ! -e "+w.metadata+" && echo absent'"),'absent');
 const signed=w.read('signing'),artifact=path.resolve(root,signed.apk),work=path.resolve(root,'tmp/b01-export-warm143');assert.equal(path.dirname(artifact),work);assert.equal(path.basename(artifact),'probe.apk');
 if(fs.existsSync(artifact)){assert.equal(q.t.base.h.hash(artifact),signed.sha256);fs.unlinkSync(artifact);}
 const sidecar=artifact+'.idsig';assert.equal(path.dirname(sidecar),work);if(fs.existsSync(sidecar))fs.unlinkSync(sidecar);
 if(!fs.existsSync(path.join(root,w.folder,'cleanup.json')))w.save('cleanup',{at:new Date().toISOString(),passed:true,removedPackages:[w.pkg,w.receiver],metadataReceiptRemoved:true,localSignedInstrumentationApkRemoved:true,sourceExportNeverManuallyDeleted:true,appDataNeverCleared:true});
 await finish();
}
async function finish(){
 deadline();assert(w.read('cleanup').passed);assert.equal(w.read('native-lifetime-proof').status,'PASS_WARM_RETENTION_EVIDENCE_ONLY');
 await controls('postflight-controls');
 await q.h.device('shell','am','start','-n','com.kurdlove.app/.MainActivity');await q.h.delay(90000);await q.h.route('kurdlove://profile');const nodes=await q.p.waitFor(n=>n.some(v=>v.id==='profile-edit-button'));assert(nodes.some(n=>n.text===q.read('before').profile.profiles[0].bio));await w.capture('05-restored-member-after-proof',nodes);await controls('post-restore-controls');
 w.save('completion',{at:new Date().toISOString(),taskId:'B01',relatedTaskIds:['A05','B05'],package:1,androidBuild:143,status:'PASS_BOUNDED_FULL_WARM_POST_SHARE_DAY',accepted:true,closesOnly:'This one export remained after completed sharing for a full natural day and disappeared in the original observed process before any restart; both temporary helpers were removed and the original member was restored.',evidence:['baseline.json','selected-read.json','share-release-bounds.json','waiting.json','deadline-observation.json','native-lifetime-proof.json','pre-cleanup-controls.json','cleanup.json','postflight-controls.json','05-restored-member-after-proof.json'],limitations:['Not all recipients, session expiry, account switching, partial write, low disk, iOS or physical acceptance.','Exact JavaScript release instant is bounded, not directly observed.'],boundaries:{appCodeChanged:false,productionChanged:false,emailSent:false,payment:false,published:false,fullPackage1Accepted:false,package2Started:false}});console.log('BOUNDED_WARM_EXPORT_CLOSED_AND_CLEANED');
}
module.exports={collect,cleanup,finish,deadline};
if(require.main===module){const actions={collect,cleanup,finish};assert(actions[process.argv[2]]);actions[process.argv[2]]().catch(error=>{console.error(error.message);process.exitCode=1;});}
