const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
let driver=fs.readFileSync(path.join(__dirname,'b01-profile-multitable144-relay-20261112.cjs'),'utf8');
driver=driver.replaceAll('b01-profile-multitable144-20261112.cjs','b01-profile-process144-20261112.cjs')
 .replaceAll('relay-attempt2-','relay-').replaceAll('attempt2-draft-ready','draft-ready');
const marker="log('profileWriteResponseDiscarded');for(const s of sockets)s.destroy();done";assert(driver.includes(marker));
driver=driver.replace(marker,"log('profileWriteResponseDiscarded');for(const s of sockets)s.destroy();q.h.device('shell','pidof','com.kurdlove.app').then(async previousPid=>{assert(previousPid);await q.h.device('shell','am','force-stop','com.kurdlove.app');assert.equal((await q.h.device('shell','sh','-c',\"'pidof com.kurdlove.app || true'\")).trim(),'');save('process-stopped.json',{at:new Date().toISOString(),previousPid,noAppProcess:true,appDataCleared:false,sessionCleared:false});log('nativeProcessStopped');}).catch(error=>{log('processStopFailed',{message:error.message});});done");
module._compile(driver,__filename);
