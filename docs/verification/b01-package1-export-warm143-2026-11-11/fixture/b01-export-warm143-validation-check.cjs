const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {validate,DAY}=require('./b01-export-warm143-validation.cjs');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'docs/verification/b01-package1-export-warm143-2026-11-11');
const read=n=>JSON.parse(fs.readFileSync(path.join(dir,n+'.json'))),waiting=read('waiting'),ready=read('probe-ready'),bounds=read('share-release-bounds'),selected=read('selected-read'),audit=read('start-audit');
const now=Date.parse(waiting.notBeforeUtc)+1000,end=bounds.appReturnedObservedAt+DAY+180000;
const input={waiting,ready,bounds,selected,audit,bootId:waiting.bootId,now,uptimeSeconds:waiting.uptimeSeconds+(now-waiting.shareFinishedAndAppReturnedAt)/1000,observation:{...waiting.observed,state:'SOURCE_ABSENCE_OBSERVED',lastPresentAt:end-1000,lastPresentElapsedMs:ready.startedElapsedMs+(end-1000-ready.startedAt),absentAt:end,absentElapsedMs:ready.startedElapsedMs+(end-ready.startedAt),observedAt:end+10,elapsedMs:ready.startedElapsedMs+(end+10-ready.startedAt),observedBytes:selected.checks[0].bytes}};
const results=[];
assert.equal(validate(input).status,'PASS_WARM_RETENTION_EVIDENCE_ONLY');results.push({case:'synthetic-valid-complete-evidence',passed:true});
const cases=[
 ['before-deadline',v=>v.now=Date.parse(waiting.notBeforeUtc)-1],
 ['different-boot',v=>v.bootId='different'],
 ['wall-clock-jump',v=>v.uptimeSeconds-=60],
 ['still-present',v=>v.observation.state='WATCHING_SAME_PROCESS'],
 ['probe-error',v=>v.observation.errorType='IOException'],
 ['different-process',v=>v.observation.pid++],
 ['different-uid',v=>v.observation.uid++],
 ['different-probe-start',v=>v.observation.startedAt++],
 ['different-file',v=>v.observation.fileNameSha256='0'.repeat(64)],
 ['different-created-time',v=>v.observation.fileCreatedAt++],
 ['missing-safety-marker',v=>delete v.observation.exportFilesModified],
 ['payload-read',v=>v.observation.payloadRead=true],
 ['clock-modified',v=>v.observation.clockModified=true],
 ['network-used',v=>v.observation.networkUsed=true],
 ['wrong-member',v=>v.selected.checks[0].ownAccount=false],
 ['different-export',v=>v.audit.exportIdSha256='0'.repeat(64)],
 ['different-size',v=>v.observation.observedBytes++],
 ['multiple-initial-reads',v=>v.selected.checks.push({...v.selected.checks[0]})],
 ['early-last-presence',v=>v.observation.lastPresentAt=bounds.receiverFinishedAt+DAY-1],
 ['short-monotonic-life',v=>v.observation.absentElapsedMs=v.observation.firstSeenElapsedMs+DAY-1],
 ['future-observation',v=>v.observation.observedAt=v.now+1],
 ['missing-monotonic-time',v=>delete v.observation.absentElapsedMs],
 ['invalid-monotonic-order',v=>v.observation.lastPresentElapsedMs=v.observation.absentElapsedMs+1],
 ['clock-discontinuity',v=>{v.observation.absentElapsedMs+=60000;v.observation.elapsedMs+=60000;}],
 ['wide-absence-window',v=>{v.observation.lastPresentAt-=60000;v.observation.lastPresentElapsedMs-=60000;}],
 ['invalid-share-bounds',v=>v.bounds.receiverFinishedAt=v.bounds.appReturnedObservedAt+1],
];
for(const[name,mutate]of cases){const value=structuredClone(input);mutate(value);assert.throws(()=>validate(value),undefined,name);results.push({case:name,passed:true,rejectedInvalidEvidence:true});}
assert.throws(()=>require('./b01-export-warm143-closeout.cjs').deadline(),/Stop before any device access/);results.push({case:'real-current-deadline-blocks-before-device-access',passed:true});
const controls={};for(const file of ['tmp/b01-export-warm143-validation.cjs','tmp/b01-export-warm143-closeout.cjs','tmp/b01-export-warm143-validation-check.cjs'])controls[file]=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
const report={at:new Date().toISOString(),taskId:'B01',package:1,status:'LOCAL_CLOSEOUT_VALIDATOR_PREPARED_NOT_NATIVE_ACCEPTANCE',tests:results.length,results,sourceControls:controls,syntheticObservationsOnly:true,deviceCommandsExecuted:0,networkRequests:0,appCodeChanged:false,waitingDeadlineUtc:waiting.notBeforeUtc,nativeRetentionAccepted:false,cleanupPerformed:false,fullPackage1Accepted:false};
fs.writeFileSync(path.join(dir,'closeout-preparation.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({passed:results.length,deviceCommands:0,nativeAcceptance:false}));
