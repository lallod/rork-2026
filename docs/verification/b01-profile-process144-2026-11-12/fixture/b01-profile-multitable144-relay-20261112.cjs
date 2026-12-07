const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
let source=fs.readFileSync(path.join(__dirname,'b01-native-voice-ack-relay-20261026.cjs'),'utf8');
function replace(a,b){assert(source.includes(a),a);source=source.replaceAll(a,()=>b);}
replace('remote.setTimeout(120000, close);','remote.setTimeout(600000, close);');
replace("save('relay-start.json'", "save('relay-attempt2-start.json'");
replace("save('relay-final.json'", "save('relay-attempt2-final.json'");
replace("const { device, save } = require('./b01-native-voice-ack-device-20261026.cjs');","const test=require('./b01-profile-multitable144-20261112.cjs'); const q=test.q, device=q.h.device, save=(n,v)=>test.save(n.replace(/\\.json$/,''),v); const STAGING_REF='jajzwkfwuoxkvisvznet';");
replace("const { database, STAGING_REF } = require('./b01-native-voice-ack-fixture-20261026.cjs');",'');
replace("const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'b01-native-voice-ack-journal-20261026.json'), 'utf8'));","const baseline=test.read('before'); let armed=false, cutDone=false, observeChain=Promise.resolve();");
const start=source.indexOf('async function readback() {'),end=source.indexOf('async function finish(',start);assert(start>0&&end>start);
source=source.slice(0,start)+`
async function inspectResponse(){
 if(!armed||cutDone)return false;
 const state=await q.x.database(async db=>(await db.query("select (select bio from public.profiles where user_id=$1) bio,(select ideal_date from public.dating_preferences where user_id=$1) ideal",[q.x.stage.member])).rows[0]);
 if(state.bio!==test.bio)return false;
 assert.equal(state.ideal,baseline.profile.dating_preferences[0].ideal_date);cutDone=true;armed=false;return state;
}
async function loseAcknowledgement(){
 assert.equal(mode,'pass');assert(!armed&&!cutDone);assert(test.read('attempt2-draft-ready').backendUnchanged);
 assert(connections.some(c=>c.up>0&&c.down>0&&!c.closedAt),'Observe active native staging relay first');
 const nodes=await q.h.ui(),button=nodes.find(n=>n.id==='edit-profile-save');assert.equal(button?.enabled,'true');
 armed=true;await q.h.tapNode(button);log('nativeSaveArmedForProfileWrite');
}
`+source.slice(end);
replace("else if (command === 'recover') await recover(Number(a), Number(b));",'');
replace("else { this.item.down += bytes.length; this.push(bytes); }",`else if(armed&&!cutDone){
 const job=observeChain.then(()=>inspectResponse());observeChain=job.catch(()=>undefined);
 job.then(state=>{if(state){this.item.droppedDown+=bytes.length;mode='hold';save('ack-cut.json',{at:new Date().toISOString(),firstFieldCommitted:true,laterDatingFieldOriginal:true,withheldBytes:bytes.length,tlsTerminated:false,payloadsRecorded:false,recoveryReadAvailable:false,relay:structuredClone(record())});log('profileWriteResponseDiscarded');for(const s of sockets)s.destroy();done(new Error('Bounded profile write response loss'));}else{this.item.down+=bytes.length;this.push(bytes);done();}},error=>done(error));return;
 }else { this.item.down += bytes.length; this.push(bytes); }`);
if(process.argv[2]==='--check'){new(require('node:vm').Script)(require('node:module').wrap(source));console.log('MULTITABLE_RELAY_SYNTAX_OK');}
else module._compile(source,__filename);
