const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const javaHome = process.env.JAVA_HOME;
const executable = name => javaHome ? path.join(javaHome,'bin',name+(process.platform==='win32'?'.exe':'')) : name;
const probe=spawnSync(executable('javac'),['-version'],{encoding:'utf8',timeout:15000});
if(probe.status!==0){console.error('NOT RUN: JDK 17+ is required. This is not native Android acceptance.');process.exit(2);}
const output=fs.mkdtempSync(path.join(root,'tmp/storage-process-native-'));
const engine='rork-2026-main/expo/modules/storage-process-guard/android/src/main/java/expo/modules/kurdlovestorage/StorageProcessLease.java';
const fixture='scripts/fixtures/storage-process-guard/StorageProcessLeaseCheck.java';
const classes=path.join(output,'classes'),data=path.join(output,'data');fs.mkdirSync(classes);fs.mkdirSync(data);
function run(command,args){const r=spawnSync(command,args,{cwd:root,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});return {exitCode:r.status,output:(r.stdout||'')+(r.stderr||'')+(r.error?.message||'')};}
const compileEngine=run(executable('javac'),['--release','8','-d',classes,path.join(root,engine)]);
const compileFixture=compileEngine.exitCode===0?run(executable('javac'),['--release','17','-cp',classes,'-d',classes,path.join(root,fixture)]):null;
const execution=compileFixture?.exitCode===0?run(executable('java'),['-cp',classes,'expo.modules.kurdlovestorage.StorageProcessLeaseCheck',data]):null;
const result={check:'storage-process-native',at:new Date().toISOString(),result:execution?.exitCode===0?'PASS':'FAIL',host:process.platform,
  scope:'Compiled Java core, real host OS process locks and separate process death. Not Android lifecycle/bridge acceptance.',
  sources:[engine,fixture].map(file=>({file,sha256:createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),
  compileEngine,compileFixture,execution,cases:Number(execution?.output.match(/TOTAL_PASS=(\d+)/)?.[1]||0),androidAcceptance:false};
fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({...result,evidence:path.relative(root,path.join(output,'result.json'))},null,2));
process.exitCode=result.result==='PASS'?0:1;
