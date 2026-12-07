const fs=require('fs'),assert=require('assert/strict'),cp=require('child_process');const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedempty174-20261207/',adb='tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe',ordinary='16817400-0000-4000-8000-202612070001';
const [label,mode]=process.argv.slice(2);assert(/^[a-z0-9-]+$/.test(label));assert(['warm','hidden','ordinary','empty'].includes(mode));assert(!fs.existsSync(dir+label+'.json'));
const run=(...a)=>cp.execFileSync(adb,['-s','emulator-5570',...a],{encoding:'utf8',timeout:20000,windowsHide:true}).trim();const startedAt=new Date().toISOString(),pid=run('shell','pidof','com.kurdlove.app'),steps=[];let result='INCONCLUSIVE';
for(let i=0;i<16;i++){
const n=label+'-'+String(i).padStart(2,'0');run('shell','uiautomator','dump','/data/local/tmp/n168.xml');run('pull','/data/local/tmp/n168.xml',dir+n+'.xml');const xml=fs.readFileSync(dir+n+'.xml','utf8');assert(xml.includes('text="lallo.d"'));
const ids=[...xml.matchAll(/resource-id="profile-liked-post-([^"\s]+)"/g)].map(x=>x[1]);assert.equal(ids.length,new Set(ids).size);const ai=ids.filter(x=>x.startsWith('ai:')),hasOrdinary=ids.includes(ordinary),empty=xml.includes('Posts you like will appear here'),end=xml.includes('All liked posts loaded'),continuation=xml.includes('profile-liked-page-continue'),elapsedMs=Date.now()-Date.parse(startedAt);steps.push({label:n,at:new Date().toISOString(),ids,empty,end,continuation});
console.log(JSON.stringify({label,step:i,ai:ai.length,hasOrdinary,empty,end,continuation}));
if(mode==='warm'&&ai.length>0&&!hasOrdinary&&!empty)result='PASS_WARM_AI_FIRST_PAGE';
if(mode==='hidden'&&hasOrdinary&&ai.length===0&&!empty)result='PASS_AUTOMATIC_ORDINARY_RECOVERY';
if(mode==='hidden'&&continuation&&ai.length===0&&!empty)result='PASS_CONTINUATION_AVAILABLE';
if(mode==='hidden'&&elapsedMs>=30000&&empty&&ai.length===0&&!hasOrdinary&&!continuation)result='REPRODUCED_FALSE_EMPTY_WITH_UNREAD_ORDINARY_POST';
if(mode==='ordinary'&&hasOrdinary&&ai.length===0&&!empty&&end)result='PASS_ORDINARY_AND_END';
if(mode==='empty'&&ids.length===0&&empty)result='PASS_EMPTY_AFTER_CLEANUP';
if(result!=='INCONCLUSIVE'||elapsedMs>=45000){run('shell','screencap','-p','/data/local/tmp/n168.png');run('pull','/data/local/tmp/n168.png',dir+label+'.png');fs.copyFileSync(dir+n+'.xml',dir+label+'.xml',fs.constants.COPYFILE_EXCL);break;}
}
assert.equal(run('shell','pidof','com.kurdlove.app'),pid);const receipt={result,mode,startedAt,completedAt:new Date().toISOString(),pid,steps};fs.writeFileSync(dir+label+'.json',JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({result,pid,observations:steps.length}));assert.notEqual(result,'INCONCLUSIVE');
