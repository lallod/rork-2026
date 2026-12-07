const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const { messageStorageFixture } = require('./lib/local-message-storage-fixture.cjs');
const { draftEncryptionFixture, loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const root = 'rork-2026-main/expo/lib/messages/', P = 'https://fixture.invalid', Q = 'https://other.invalid';
const text = 'Private message \u0626\u06d5\u0645\u06d5 \u067e\u06d5\u06cc\u0627\u0645\u06ce\u06a9\u06d5';
const row = (id = 'message', content = text) => ({ id, text: content, senderId: 'me', timestamp: '2026-10-03T12:00:00Z', read: false, type: 'text' });
const request = (id = 'request', owner = 'owner') => ({ id, recipientId: owner, requesterId: 'peer', name: 'Member', avatar: '', message: text, time: '1h' });
const binding = () => ({ scope: JSON.stringify(['local','owner','peer','plain',P]), generation: crypto.randomUUID() });
const clone = value => JSON.parse(JSON.stringify(value));
const current = () => true;
function fixture(platform = 'ios', memory = new Map(), secrets = new Map(), options = {}) {
  const state = { hook: async () => {}, calls: [] };
  const step = async (event,key,value) => { state.calls.push([event,key]); await state.hook(event,key,value); };
  const storage = options.storage ?? {
    getItem: async key => { await step('read',key); return memory.get(key) ?? null; },
    getAllKeys: async () => { await step('keys'); return [...memory.keys()]; },
    setItem: async (key,value) => { await step('write',key,value); memory.set(key,value); await step('written',key,value); },
    removeItem: async key => { await step('remove',key); memory.delete(key); },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage,platform,secrets);
  const runtime = (project = P) => {
    const backend = projectFixture(project), namespace = messageStorageFixture(storage,backend,{platform,protection,
      globals: { navigator: { locks: { request: async (_key,_options,run) => run({}) } } } });
    const imports = {
      '@react-native-async-storage/async-storage': { default: storage },
      '@/lib/messages/chatDraftProject': backend, '@/lib/messages/localMessageStorage': namespace,
      '@/lib/messages/chatDraftBinding': loadSource(root+'chatDraftBinding.ts'),
      '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
      '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
      'expo-crypto': { randomUUID: crypto.randomUUID },
    };
    const threads = loadSource(root+'localThreads.ts',{imports}); imports['@/lib/messages/localThreads']=threads;
    return {threads,requests:loadSource(root+'localRequests.ts',{imports}),attempts:loadSource(root+'localSendAttempts.ts',{imports}).createLocalSendAttempts(),
      drafts:loadChatDraft({imports},protection),namespace,key:(kind,owner='owner',peer='peer')=>namespace.localMessageStorageKey(kind,owner,peer)};
  };
  return {...runtime(),memory,secrets,state,storage,protection,runtime,restart:()=>fixture(platform,memory,secrets),
    record: async key => protection.readRecord(key,4_000_000)};
}
function seed(f,kind) {
  const value = kind === 'threads' ? [{userId:'owner',recipientId:'peer',messages:[row()],updatedAt:'2026-10-03T12:00:00Z'}]
    : kind === 'requests' ? {version:1,requests:[request()],seededRecipientIds:['owner']}
    : {version:1,owner:'owner',recipient:'peer',messages:[row()],receipts:[{id:'message',draft:binding(),confirmed:true}]};
  const raw=JSON.stringify(value);f.memory.set(f.key(kind),raw);return {raw,value};
}
const load = (f,kind) => kind==='threads' ? f.threads.fetchLocalChatMessages('owner','peer') : kind==='requests' ? f.requests.fetchLocalMessageRequests('owner') : f.attempts.loadUnbound('owner','peer');
function encrypted(f,key) {const raw=f.memory.get(key);assert.equal(JSON.parse(raw).format,'kurdlove.private-draft');assert.ok(!raw.includes(text));return raw;}
const results=[];
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.stack});}}
async function main(){
  for(const platform of ['ios','android']){
    const check=(name,run)=>test(`${platform}: ${name}`,run);
    for(const kind of ['threads','requests','attempts']){
      await check(`${kind}: validated legacy bytes migrate exactly and restart without rewriting`,async()=>{
        const f=fixture(platform),old=seed(f,kind);await load(f,kind);const raw=encrypted(f,f.key(kind));
        assert.equal(await f.protection.api.readDraftRecord(f.key(kind),raw,4_000_000),old.raw);
        await load(f.restart(),kind);assert.equal(f.memory.get(f.key(kind)),raw);
      });
      for(const phase of ['available','key-read','generate','key-write','encrypt','decrypt'])await check(`${kind}: ${phase} interruption preserves original and retry identity`,async()=>{
        const f=fixture(platform),old=seed(f,kind);f.protection.state.hook=async event=>{if(event===phase)throw Error('interrupted');};
        await assert.rejects(load(f,kind));assert.equal(f.memory.get(f.key(kind)),old.raw);f.protection.state.hook=async()=>{};
        await load(f.restart(),kind);assert.deepEqual(clone(await f.record(f.key(kind))),old.value);
      });
      for(const damage of ['missing-key','wrong-key','ciphertext','truncated'])await check(`${kind}: ${damage} cannot silently reset or seed an unreadable record`,async()=>{
        const f=fixture(platform);seed(f,kind);await load(f,kind);const key=f.key(kind);
        if(damage==='missing-key')f.secrets.clear();
        if(damage==='wrong-key')for(const id of f.secrets.keys())f.secrets.set(id,'cd'.repeat(32));
        if(damage==='ciphertext'){const e=JSON.parse(f.memory.get(key));e.combined='A'.repeat(e.combined.length);f.memory.set(key,JSON.stringify(e));}
        if(damage==='truncated')f.memory.set(key,f.memory.get(key).slice(0,100));
        const before=[...f.memory];await assert.rejects(load(f.restart(),kind));assert.deepEqual([...f.memory],before);
      });
      await check(`${kind}: authenticated address rejects cross-project ciphertext with transplanted key`,async()=>{
        const f=fixture(platform);seed(f,kind);await load(f,kind);const other=f.runtime(Q),key=other.key(kind),raw=f.memory.get(f.key(kind));
        f.memory.set(key,raw);f.secrets.set('kurdlove.private-draft.v1.'+crypto.createHash('sha256').update(key).digest('hex'),[...f.secrets.values()][0]);
        await assert.rejects(load(other,kind));assert.equal(f.memory.get(key),raw);
      });
      await check(`${kind}: malformed and unproven legacy storage stays unopened or unchanged`,async()=>{
        const f=fixture(platform),key=f.key(kind);f.memory.set(key,'{broken');await assert.rejects(load(f,kind));assert.equal(f.memory.get(key),'{broken');assert.equal(f.secrets.size,0);
        seed(f,kind);const legacy=kind==='threads'?'kurdlove_local_chat_threads':kind==='requests'?'kurdlove_local_message_requests':'kurdlove:local-send-attempts:v1:'+JSON.stringify(['owner','peer']);
        f.memory.set(legacy,'UNPROVEN');const before=[...f.memory];f.state.calls.length=0;await assert.rejects(load(f,kind));
        assert.deepEqual([...f.memory],before);assert.ok(!f.state.calls.some(([event,name])=>event==='read'&&name===legacy));
      });
      await check(`${kind}: legacy guard is rechecked after asynchronous encryption`,async()=>{
        const f=fixture(platform),old=seed(f,kind),legacy=kind==='threads'?'kurdlove_local_chat_threads':kind==='requests'?'kurdlove_local_message_requests':'kurdlove:local-send-attempts:v1:'+JSON.stringify(['owner','peer']);
        f.protection.state.hook=async event=>{if(event==='encrypt')f.memory.set(legacy,'UNPROVEN');};await assert.rejects(load(f,kind));assert.equal(f.memory.get(f.key(kind)),old.raw);
      });
    }
    await check('send attempt to thread to confirmed draft recovery preserves identity across restart',async()=>{
      const f=fixture(platform),draft=f.drafts.createChatDraft(binding().scope);await draft.start();draft.setText(text);await draft.beforeLeave();
      const receipt=await draft.captureSend(text).persist(),message=await f.attempts.prepare('owner','peer',row(),receipt);encrypted(f,f.key('attempts'));
      await f.threads.appendLocalChatMessage('owner','peer',message);await f.attempts.confirm('owner','peer',message.id);
      const next=f.restart();let finalized=0;await next.attempts.recoverConfirmed('owner','peer',async captured=>{finalized++;await next.drafts.finalizeChatDraft(captured);},current);
      assert.equal(finalized,1);assert.equal((await next.threads.fetchLocalChatMessages('owner','peer')).length,1);
      assert.equal((await f.record(f.key('attempts'))).messages.length,0);encrypted(f,f.key('threads'));
      const restored=next.drafts.createChatDraft(receipt.scope);await restored.start();assert.equal(restored.getSnapshot().text,'');
    });
    await check('lost attempt acknowledgement reuses the stored ID and confirmation',async()=>{
      const f=fixture(platform);let once=true;f.state.hook=async(event,key)=>{if(event==='written'&&key===f.key('attempts')&&once){once=false;throw Error('lost ack');}};
      const a=await f.attempts.prepare('owner','peer',row('original'));const b=await f.restart().attempts.prepare('owner','peer',row('replacement'));
      assert.equal(a.id,b.id);await f.attempts.confirm('owner','peer',a.id);assert.equal((await f.record(f.key('attempts'))).receipts[0].confirmed,true);
    });
    await check('unbound retry is explicit, does not gain draft authority and does not redeliver a confirmed receipt',async()=>{
      const f=fixture(platform);await f.attempts.prepare('owner','peer',row());let deliveries=0;const expected=(await f.attempts.loadUnbound('owner','peer'))[0];
      await f.attempts.confirm('owner','peer',expected.id);await f.restart().attempts.retryUnbound('owner','peer',expected,async()=>{deliveries++;},current);
      assert.equal(deliveries,0);assert.equal((await f.record(f.key('attempts'))).messages.length,0);
    });
    for(const failAt of ['prepared','thread','completed'])await check(`request acceptance retries after ${failAt} acknowledgement loss without duplicate messages`,async()=>{
      const f=fixture(platform);seed(f,'requests');await load(f,'requests');let n=0,once=true;
      f.state.hook=async(event,key)=>{if(event!=='written')return;if(key===f.key('requests'))n++;if(once&&((failAt==='prepared'&&key===f.key('requests')&&n===1)||(failAt==='completed'&&key===f.key('requests')&&n===2)||(failAt==='thread'&&key===f.key('threads')))){once=false;throw Error('lost ack');}};
      await assert.rejects(f.requests.resolveLocalMessageRequest('owner',request(),'accept',current));const next=f.restart();
      await next.requests.resolveLocalMessageRequest('owner',request(),'accept',current);const messages=await next.threads.fetchLocalChatMessages('owner','peer');
      assert.equal(messages.length,1);assert.equal(messages[0].id,'accepted-request');assert.equal((await f.record(f.key('requests'))).requests[0].resolution.stage,'completed');
      encrypted(f,f.key('threads'));encrypted(f,f.key('requests'));
    });
    await check('cleanup review is payload-read-only and cleanup preserves foreign rows and accepted history',async()=>{
      const f=fixture(platform),a={...request(),resolution:{action:'decline',stage:'completed'}},b={...a,id:'foreign',recipientId:'other'};
      const raw=JSON.stringify({version:1,requests:[a,b],seededRecipientIds:['owner','other']});f.memory.set(f.key('requests'),raw);
      const review=await f.requests.reviewCompletedLocalMessageRequests('owner',current);assert.equal(review.count,1);assert.equal(f.memory.get(f.key('requests')),raw);assert.equal(f.secrets.size,0);
      await review.clear();encrypted(f,f.key('requests'));assert.deepEqual(clone((await f.record(f.key('requests'))).requests),[b]);
      await assert.rejects(review.clear());
    });
    await check('stale context during encrypted cleanup never commits',async()=>{
      const f=fixture(platform),r={...request(),resolution:{action:'decline',stage:'completed'}};f.memory.set(f.key('requests'),JSON.stringify({requests:[r],seededRecipientIds:['owner']}));
      let active=true;const review=await f.requests.reviewCompletedLocalMessageRequests('owner',()=>active),before=f.memory.get(f.key('requests'));
      f.protection.state.hook=async event=>{if(event==='encrypt')active=false;};await assert.rejects(review.clear());assert.equal(f.memory.get(f.key('requests')),before);
    });
    await check('thread append and read receipts preserve other owners and timestamps',async()=>{
      const f=fixture(platform);await f.threads.appendLocalChatMessage('owner','peer',{...row(),senderId:'peer'});await f.threads.appendLocalChatMessage('other','peer',row('other'));
      const before=await f.record(f.key('threads'));await f.threads.markLocalChatMessagesRead('owner','peer',['message'],current);
      const after=await f.record(f.key('threads'));assert.equal(after.find(t=>t.userId==='owner').messages[0].read,true);
      assert.deepEqual(after.find(t=>t.userId==='other'),before.find(t=>t.userId==='other'));assert.equal(after.find(t=>t.userId==='owner').updatedAt,before.find(t=>t.userId==='owner').updatedAt);
    });
    await check('large Sorani record crosses ciphertext size boundary without truncation',async()=>{
      const f=fixture(platform),content='\u0626\u06d5\u0645\u06d5'.repeat(400000);await f.threads.appendLocalChatMessage('owner','peer',row('large',content));
      assert.ok(encrypted(f,f.key('threads')).length>4_000_000);assert.equal((await f.restart().threads.fetchLocalChatMessages('owner','peer'))[0].text,content);
    });
    await check('oversized plaintext record is retained rather than truncated during migration',async()=>{
      const f=fixture(platform);const old=seed(f,'threads');old.value[0].messages[0].text='x'.repeat(4_000_000);const raw=JSON.stringify(old.value);f.memory.set(f.key('threads'),raw);
      await assert.rejects(load(f,'threads'));assert.equal(f.memory.get(f.key('threads')),raw);
    });
  }
  await test('web retains JSON and never invokes native secure storage',async()=>{const f=fixture('web');f.protection.state.hook=async()=>{throw Error('native API');};await f.threads.appendLocalChatMessage('owner','peer',row());await f.attempts.prepare('owner','peer',row());seed(f,'requests');await f.requests.resolveLocalMessageRequest('owner',request(),'decline',current);assert.ok(Array.isArray(JSON.parse(f.memory.get(f.key('threads')))));assert.equal(f.protection.state.calls.length,0);});
  const output={date:new Date().toISOString(),scope:'Actual local/demo message source and authenticated Node AES-GCM; simulated native stores, not device acceptance',total:results.length,passed:results.filter(r=>r.status==='PASS').length,results};
  if(process.argv.includes('--save-evidence')){const folder='docs/verification/b05-local-messages-2026-10-03';fs.mkdirSync(folder,{recursive:true});output.sources=['localMessageStorage','localSendAttempts','localThreads','localRequests','chatDraft'].map(name=>root+name+'.ts').concat(['rork-2026-main/expo/lib/onboarding/draftEncryption.ts','scripts/local-message-encryption-check.cjs']).map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify(output,null,2)+'\n');}
  console.log(JSON.stringify(output,null,2));if(output.total!==output.passed)process.exitCode=1;
}
module.exports={fixture};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
