const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{execFileSync}=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedmutation169-20261207/',[phase,countText]=process.argv.slice(2),count=Number(countText);assert(['before169','after170'].includes(phase));assert(count===20);assert(!fs.existsSync(dir+phase+'-walk.json'));
const adb=path.resolve('tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'),call=args=>execFileSync(adb,['-s','emulator-5570',...args],{windowsHide:true,timeout:20000,stdio:'pipe'}).toString().trim();
const expected=Array.from({length:20},(_,i)=>'16016900-0000-4000-8000-20261207'+String(i+2).padStart(4,'0'));
const result={at:new Date().toISOString(),caseId:'N160',phase,expectedCount:count,appPid:call(['shell','pidof','com.kurdlove.app']),steps:[],seen:[]};
function capture(n){call(['shell','screencap','-p','/data/local/tmp/c04-likedpages.png']);call(['pull','/data/local/tmp/c04-likedpages.png',dir+n+'.png']);}
let unchanged=0,endPending=0;
try{for(let i=0;i<18;i++){
 const label=phase+'-walk-'+String(i).padStart(2,'0');call(['shell','uiautomator','dump','/data/local/tmp/c04-likedpages.xml']);call(['pull','/data/local/tmp/c04-likedpages.xml',dir+label+'.xml']);const xml=fs.readFileSync(dir+label+'.xml','utf8');
 assert(xml.includes('text="lallo.d"'),'Original own-profile header missing');
 const visible=[...xml.matchAll(/resource-id="profile-liked-post-([^"\s]+)"/g)].map(m=>m[1]);assert.equal(visible.length,new Set(visible).size,'Duplicate visible row');assert(visible.every(id=>expected.includes(id)),'Unexpected liked row');
 const positions=visible.map(id=>expected.indexOf(id));assert(positions.every((v,j)=>j===0||positions[j-1]<v),'Rows out of expected order');
 const before=result.seen.length;for(const id of visible)if(!result.seen.includes(id))result.seen.push(id);
 const end=xml.includes('text="All liked posts loaded"');result.steps.push({label,at:new Date().toISOString(),visible,end,loading:xml.includes('Loading more liked posts...')});console.log(JSON.stringify({step:i,visible:positions.map(n=>n+1),seen:result.seen.length,end}));
 if(i===0)capture(phase+'-first');
 if(end && phase==='after170' && expected.some(id=>!result.seen.includes(id)) && endPending++<2) continue;
 if(end){capture(phase+'-end');fs.copyFileSync(dir+label+'.xml',dir+phase+'-end.xml');result.missing=expected.filter(id=>!result.seen.includes(id));assert.deepEqual(result.seen,expected,'Missing/repeated/out-of-order coverage at end');result.result='PASS_EXACT_ORDER_AND_END';break;}
 unchanged=before===result.seen.length?unchanged+1:0;assert(unchanged<3,'No new rows after bounded repeated scroll');
 call(['shell','input','swipe','1000','1970','1000','900','650']);
 }
 assert.equal(result.result,'PASS_EXACT_ORDER_AND_END');
}catch(e){result.result='FAILED';result.error=e.message;throw e;}finally{result.finishedAt=new Date().toISOString();fs.writeFileSync(dir+phase+'-walk.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});}
