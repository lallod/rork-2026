const fs=require('fs'),assert=require('assert/strict'),cp=require('child_process');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/talkback175-20261207/';
const [label,mode,...args]=process.argv.slice(2);assert(/^[a-z0-9-]+$/.test(label));assert(['read','key','tap'].includes(mode));assert(!fs.existsSync(dir+label+'.json'));
const run=(...a)=>cp.execFileSync('tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe',['-s','emulator-5570',...a],{encoding:'utf8',windowsHide:true,timeout:20000}).trim();
assert.equal(run('shell','settings','get','secure','accessibility_enabled'),'1');
const serviceBefore=run('shell','dumpsys','accessibility');assert(serviceBefore.includes('Bound services:{Service[label=TalkBack'));
if(mode==='key'){assert(args.length>0&&args.length<=8);assert(args.every(a=>['4','61','66'].includes(a)));run('shell','input','keyevent',...args)}
if(mode==='tap'){assert.equal(args.length,2);const [x,y]=args.map(Number);assert(x>=0&&x<=1080&&y>=100&&y<=2140);run('shell','input','tap',...args)}
run('shell','screencap','-p','/data/local/tmp/n169-focus.png');run('pull','/data/local/tmp/n169-focus.png',dir+label+'.png');
const out={at:new Date().toISOString(),mode,args,pid:run('shell','pidof','com.kurdlove.app'),serviceBound:true,touchExplorationEnabled:serviceBefore.includes('touchExplorationEnabled=true'),image:dir+label+'.png',boundary:'Screenshot-only focus/action observation; no UIAutomator dump during this step, and no captured speech or certified gesture recognition.'};
fs.writeFileSync(dir+label+'.json',JSON.stringify(out,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(out));
