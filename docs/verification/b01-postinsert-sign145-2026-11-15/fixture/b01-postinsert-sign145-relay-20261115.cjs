const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
let source = fs.readFileSync(path.join(__dirname, 'b01-native-voice-ack-relay-20261026.cjs'), 'utf8');
const replace = (a, b) => { assert(source.includes(a), a); source = source.replaceAll(a, () => b); };
replace("const { device, save } = require('./b01-native-voice-ack-device-20261026.cjs');", "const q=require('./b01-postinsert-sign145-20261115.cjs'); const device=q.h.device, save=(n,v)=>q.save(n.replace(/\\.json$/,''),v); const STAGING_REF='jajzwkfwuoxkvisvznet';");
replace("const { database, STAGING_REF } = require('./b01-native-voice-ack-fixture-20261026.cjs');", '');
replace("const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'b01-native-voice-ack-journal-20261026.json'), 'utf8'));", "const baseline=q.read('before'); let armed=false, responseForwarded=false, cutDone=false, observedState=null, forwardedBytes=0, responseConnection=null, observeChain=Promise.resolve();");
const start = source.indexOf('async function readback() {'), end = source.indexOf('async function finish(', start); assert(start > 0 && end > start);
source = source.slice(0, start) + `
async function inspectResponse(){
 if(!armed||responseForwarded||cutDone)return false;
 const state=await q.x.database(async db=>(await db.query("select (select count(*)::int from public.profile_photos where user_id=$1 and not(id=any($2::uuid[]))) photos,(select count(*)::int from storage.objects where bucket_id='profile-photos' and name like $3 and not(id=any($4::uuid[]))) objects",[q.x.stage.member,baseline.media.photos.map(v=>v.id),q.x.stage.member+'/%',baseline.media.objects.map(v=>v.id)])).rows[0]);
 if(state.photos!==1)return false; assert.equal(state.objects,1); return state;
}
async function loseAcknowledgement(){
 assert.equal(mode,'pass');assert(!armed&&!cutDone);assert(connections.some(c=>c.up>0&&c.down>0&&!c.closedAt),'Observe native relay first');
 const nodes=await q.h.ui(),button=nodes.find(n=>n.id==='edit-profile-save');assert.equal(button?.enabled,'true');
 armed=true;await q.h.tapNode(button);log('nativeSaveArmedForPostInsertSigningInterruption');
}
` + source.slice(end);
replace("else if (command === 'recover') await recover(Number(a), Number(b));", '');
replace("if (this.direction === 'up') { this.item.up += bytes.length; this.push(bytes); }", `if (this.direction === 'up') {
 if(responseForwarded&&!cutDone){
  cutDone=true;armed=false;mode='hold';this.item.droppedUp=bytes.length;
  save('ack-cut.json',{at:new Date().toISOString(),photoRowsAtCut:observedState.photos,objectRowsAtCut:observedState.objects,forwardedAcknowledgementBytes:forwardedBytes,blockedNextRequestBytes:bytes.length,responseConnectionId:responseConnection,nextRequestConnectionId:this.item.id,responseBytesSuppressed:droppedBytes(),tlsTerminated:false,payloadsRecorded:false,sourceBoundNextOperation:'createSignedSupabaseMediaUrl after profile_photos insert',relay:structuredClone(record())});
  log('nextOutboundRequestBlockedAfterForwardedInsertResponse');
  setImmediate(()=>{for(const socket of sockets)socket.destroy();});
  return done(new Error('Bounded post-insert signing network failure'));
 }
 this.item.up+=bytes.length;this.push(bytes);
}`);
replace("else { this.item.down += bytes.length; this.push(bytes); }", `else if(armed&&!responseForwarded&&!cutDone){
 const job=observeChain.then(()=>inspectResponse());observeChain=job.catch(()=>undefined);
 job.then(state=>{
  if(state){observedState=state;forwardedBytes+=bytes.length;responseConnection=this.item.id;responseForwarded=true;log('postInsertResponseForwarded',{bytes:bytes.length,connectionId:this.item.id});}
  this.item.down+=bytes.length;this.push(bytes);done();
 },error=>done(error));return;
 }else { if(responseForwarded&&!cutDone)forwardedBytes+=bytes.length;this.item.down+=bytes.length;this.push(bytes); }`);
if (process.argv[2] === '--check') { new (require('node:vm').Script)(require('node:module').wrap(source)); console.log('POST_INSERT_SIGN_RELAY_SYNTAX_OK'); }
else module._compile(source, __filename);

