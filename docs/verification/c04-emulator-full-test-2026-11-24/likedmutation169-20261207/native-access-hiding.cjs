const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{execFileSync}=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedmutation169-20261207/',version=process.argv[2];assert(['169','170'].includes(version));
const adb=path.resolve('tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'),call=args=>execFileSync(adb,['-s','emulator-5570',...args],{windowsHide:true,timeout:20000,stdio:'pipe'}).toString().trim();
const id=n=>'profile-liked-post-16016900-0000-4000-8000-20261207'+String(n).padStart(4,'0'),warm=fs.readFileSync(dir+'warm'+version+'.xml','utf8');assert(warm.includes(id(1)));assert(!warm.includes(id(21)));
const change=JSON.parse(fs.readFileSync(dir+'reject'+version+'.json')),started=Date.parse(change.finishedAt);assert.equal(change.changedStatus,'rejected');const r={at:new Date().toISOString(),candidate:Number(version),caseId:'N160',appPid:call(['shell','pidof','com.kurdlove.app']),changedAt:change.finishedAt,observations:[]};
(async()=>{for(let i=0;i<8;i++){
 const label='hidden'+version+'-'+i;call(['shell','uiautomator','dump','/data/local/tmp/n160-hidden.xml']);call(['pull','/data/local/tmp/n160-hidden.xml',dir+label+'.xml']);const x=fs.readFileSync(dir+label+'.xml','utf8');assert(x.includes('text="lallo.d"'));
 const first=x.includes(id(1)),second=x.includes(id(2)),last=x.includes(id(21));r.observations.push({at:new Date().toISOString(),label,first,second,last});
 if(!first&&second&&!last){r.result='CACHED_FIRST_POST_HIDDEN_WITH_NEXT_PAGE_UNLOADED';r.observedAfterSeconds=(Date.now()-started)/1000;call(['shell','screencap','-p','/data/local/tmp/n160-hidden.png']);call(['pull','/data/local/tmp/n160-hidden.png',dir+'hidden'+version+'.png']);fs.copyFileSync(dir+label+'.xml',dir+'hidden'+version+'.xml');break;}
 if(i<7)await new Promise(resolve=>setTimeout(resolve,1500));
 }assert(r.result);r.finishedAt=new Date().toISOString();fs.writeFileSync(dir+'hidden'+version+'.json',JSON.stringify(r,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({result:r.result,observedAfterSeconds:r.observedAfterSeconds}));})().catch(e=>{console.error(e);process.exitCode=1;});
