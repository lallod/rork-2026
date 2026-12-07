const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{execFileSync}=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionaccess166-20261207/';
const [version='166']=process.argv.slice(2);assert(['166','167'].includes(version));
const adb=path.resolve('tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
const run=args=>execFileSync(adb,['-s','emulator-5570',...args],{timeout:12000,windowsHide:true,stdio:'pipe'}).toString();
const capture=label=>{run(['shell','screencap','-p','/data/local/tmp/n155.png']);run(['pull','/data/local/tmp/n155.png',dir+label+'.png']);return{file:dir+label+'.png',finishedAt:new Date().toISOString()};};
(async()=>{const report={caseId:'N155',candidate:Number(version),activeTab:'saved',appPidBefore:run(['shell','pidof','com.kurdlove.app']).trim(),before:capture('before-revoke'+version),startedAt:new Date().toISOString(),screens:[]};
 execFileSync(process.execPath,['tmp/c04-collectionaccess166-state.cjs','revoke','revoke'+version],{timeout:15000,windowsHide:true,stdio:'pipe'});report.mutation=JSON.parse(fs.readFileSync(dir+'revoke'+version+'.json'));report.committedAt=report.mutation.finishedAt;
 const output=dir+'timed-revoke'+version+'.json';fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 for(const ms of [24000,34000]){await new Promise(r=>setTimeout(r,Math.max(0,Date.parse(report.startedAt)+ms-Date.now())));const s=capture('revoked-saved'+version+'-'+ms/1000+'s');report.screens.push({...s,upperBoundMs:Date.parse(s.finishedAt)-Date.parse(report.startedAt)});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');}
 run(['shell','uiautomator','dump','/data/local/tmp/n155-revoked.xml']);run(['pull','/data/local/tmp/n155-revoked.xml',dir+'revoked-saved'+version+'.xml']);report.observedRowStillPresent=fs.readFileSync(dir+'revoked-saved'+version+'.xml','utf8').includes('profile-saved-item-post-15516600-0000-4000-8000-202612070001');report.appPidAfter=run(['shell','pidof','com.kurdlove.app']).trim();report.finishedAt=new Date().toISOString();fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({candidate:version,rowStillPresent:report.observedRowStillPresent,upperBounds:report.screens.map(s=>s.upperBoundMs)}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
