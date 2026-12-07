const fs=require('fs'),assert=require('assert/strict'),cp=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/aiavailability172-20261207/',adb='tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe';
const [label,expected]=process.argv.slice(2);assert(/^[a-z0-9-]+$/.test(label));assert(['present','absent'].includes(expected));assert(!fs.existsSync(dir+label+'.json'));
const run=(...args)=>cp.execFileSync(adb,['-s','emulator-5570',...args],{encoding:'utf8',windowsHide:true}).trim(),row='resource-id="profile-saved-item-event-ai:eb302989-953a-4f9e-9405-7fb8f3bd073c"';
const start=Date.now(),pid=run('shell','pidof','com.kurdlove.app'),observations=[];
for(let i=0;i<10;i++){
 const name=label+'-'+String(i+1).padStart(2,'0');run('shell','uiautomator','dump','/data/local/tmp/n164-observe.xml');run('pull','/data/local/tmp/n164-observe.xml',dir+name+'.xml');const x=fs.readFileSync(dir+name+'.xml','utf8');
 const present=x.includes(row),ready=x.includes('text="lallo.d"')&&x.includes('resource-id="profile-tab-saved"')&&(present||x.includes('No saved items yet'));
 observations.push({at:new Date().toISOString(),xml:dir+name+'.xml',present,ready});
 if(ready&&present===(expected==='present')){run('shell','screencap','-p','/data/local/tmp/n164-observe.png');run('pull','/data/local/tmp/n164-observe.png',dir+label+'.png');fs.copyFileSync(dir+name+'.xml',dir+label+'.xml',fs.constants.COPYFILE_EXCL);assert.equal(run('shell','pidof','com.kurdlove.app'),pid);const result={result:'PASS',expected,startedAt:new Date(start).toISOString(),completedAt:new Date().toISOString(),elapsedMs:Date.now()-start,pid,observations};fs.writeFileSync(dir+label+'.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));process.exit(0);}
 if(Date.now()-start>45000)break;
}
fs.writeFileSync(dir+label+'.json',JSON.stringify({result:'FAIL',expected,pid,observations},null,2)+'\n',{flag:'wx'});throw Error('Expected saved availability not observed within bounded attempts');
