const fs=require('fs'),assert=require('assert/strict'),cp=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedmixed174-20261207/',adb='tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,'')),run=(...a)=>cp.execFileSync(adb,['-s','emulator-5570',...a],{encoding:'utf8',timeout:20000,windowsHide:true}).trim();
function capture(label,png=false){run('shell','uiautomator','dump','/data/local/tmp/n167.xml');run('pull','/data/local/tmp/n167.xml',dir+label+'.xml');if(png)shot(label);const xml=fs.readFileSync(dir+label+'.xml','utf8');assert(xml.includes('text="lallo.d"'));return{xml,ids:[...xml.matchAll(/resource-id="profile-liked-post-([^"\s]+)"/g)].map(x=>x[1]),end:xml.includes('text="All liked posts loaded"')};}
function shot(label){run('shell','screencap','-p','/data/local/tmp/n167.png');run('pull','/data/local/tmp/n167.png',dir+label+'.png');}
const [label,mode,server='prepare']=process.argv.slice(2);assert(/^[a-z0-9-]+$/.test(label));assert(['warm','walk','reverse','tail','full','empty'].includes(mode));assert(!fs.existsSync(dir+label+'.json'));const expected=mode==='empty'?[]:read(server).expectedIds,startedAt=new Date().toISOString(),pid=run('shell','pidof','com.kurdlove.app'),steps=[],seen=[];
let pass=false,error;
try{for(let i=0;i<(['walk','reverse'].includes(mode)?18:10);i++){
const n=label+'-'+String(i).padStart(2,'0'),v=capture(n);assert.equal(v.ids.length,new Set(v.ids).size);if(mode!=='empty'){assert(v.ids.every(id=>expected.includes(id)));const positions=v.ids.map(id=>expected.indexOf(id));assert(positions.every((x,j)=>j===0||x>positions[j-1]));}for(const id of v.ids)if(!seen.includes(id))seen.push(id);steps.push({label:n,at:new Date().toISOString(),ids:v.ids,end:v.end});
const ready=mode==='warm'?v.ids.includes(expected[0])&&!v.end:mode==='empty'?v.ids.length===0&&v.xml.includes('Posts you like will appear here'):mode==='tail'?v.ids.includes(expected.at(-1))&&v.end:mode==='reverse'?v.ids.includes(expected[0])&&seen.length===expected.length:mode==='full'?v.ids.join()===expected.join()&&v.end:v.end&&seen.join()===expected.join();
console.log(JSON.stringify({label,step:i,rows:v.ids.length,seen:seen.length,end:v.end,ready}));
if(ready){shot(label);fs.copyFileSync(dir+n+'.xml',dir+label+'.xml',fs.constants.COPYFILE_EXCL);pass=true;break;}
if(mode==='walk')run('shell','input','swipe','1000','1970','1000','900','650');
if(mode==='reverse')run('shell','input','swipe','1000','600','1000','1670','650');
if(Date.now()-Date.parse(startedAt)>55000)break;
}assert(pass,'Expected native state not reached within bounded observation');assert.equal(run('shell','pidof','com.kurdlove.app'),pid);
}catch(e){error=e.message;throw e;}finally{fs.writeFileSync(dir+label+'.json',JSON.stringify({result:pass?'PASS':'FAIL',caseId:'N167',mode,startedAt,completedAt:new Date().toISOString(),pid,expected,seen,steps,error},null,2)+'\n',{flag:'wx'});}
