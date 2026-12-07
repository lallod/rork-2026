const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let driver = fs.readFileSync(path.join(__dirname, 'b01-package1-earlyphotos141-relay-20261111.cjs'), 'utf8');
driver = driver.replaceAll('b01-package1-earlyphotos141-20261111.cjs', 'b01-package1-process143retry-20261112.cjs')
  .replace('recoveryReadAvailable:true', 'recoveryReadAvailable:false');
const marker = "log('firstPhotoResponseDiscarded');done";
assert(driver.includes(marker));
driver = driver.replace(marker, "mode='hold';for(const s of sockets)s.destroy();log('firstPhotoResponseDiscarded');q.h.device('shell','pidof','com.kurdlove.app').then(async previousPid=>{assert(previousPid);await q.h.device('shell','am','force-stop','com.kurdlove.app');const check=await q.h.device('shell','sh','-c',\"'pidof com.kurdlove.app || true'\");assert.equal(check.trim(),'');save('process-stopped.json',{at:new Date().toISOString(),previousPid,noAppProcess:true,appDataCleared:false,sessionCleared:false});log('nativeProcessStopped');}).catch(error=>{log('processStopFailed',{message:error.message});});done");
assert(driver.includes("connections.some(c=>c.up>0&&c.down>0&&!c.closedAt)"));
assert(!driver.includes("q.read('relay'+'-final')"));
module._compile(driver, __filename);
