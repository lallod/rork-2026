const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture: filesFixture } = require('./native-event-cover-check.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: localFixture } = require('./local-message-encryption-check.cjs');
const { loadOutbox, loadChatDraft } = require('./lib/draft-encryption-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const crypto = require('node:crypto');
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function fixture(platform) {
  const metadata = new Map(), files = filesFixture({ metadata }), memory = new Map(); let lease;
  const uri = await files.prepareLocalEventCover('file:///cache/original.jpg', { ...files.scope, onPrepared: value => { lease = value; } });
  metadata.set(uri, { created: Date.now() - 14 * 86400000, modified: Date.now() - 14 * 86400000 });
  const storage = { getItem: async key => memory.get(key) ?? null, getAllKeys: async () => [...memory.keys()],
    setItem: async (key, value) => { memory.set(key, value); }, removeItem: async key => { memory.delete(key); } };
  const protection = draftEncryptionFixture(storage, platform, new Map(), { coverStorage: files.storage });
  const cleaner = filesFixture({ files: files.files, locks: files.locks, metadata });
  return { files, uri, memory, storage, protection, lease, collect: () => cleaner.cleanupLocalEventCovers(cleaner.scope) };
}
async function main() {
  for (const platform of ['ios', 'android']) await test(`${platform}: encrypted payload retains durable cover ownership until its reference is cleared`, async () => {
    const f = await fixture(platform), key = 'encrypted-cover-owner', value = JSON.stringify({ sharedEventImage: f.uri });
    const raw = await f.protection.api.writeDraftRecord(key, null, value, 10000, () => {});
    assert.ok(!raw.includes(f.uri)); await f.lease.release();
    assert.equal((await f.collect()).removed, 0, 'Encrypted message must retain its managed image');
    await f.protection.api.writeDraftRecord(key, raw, '{}', 10000, () => {});
    assert.equal((await f.collect()).removed, 1);
  });
  for (const platform of ['ios', 'android']) {
    const importsFor = f => ({'@react-native-async-storage/async-storage':{default:f.storage},'@/lib/events/localEventCoverStorage':f.files.storage,
      '@/lib/messages/chatDraftProject':projectFixture(),'@/lib/messages/chatDraftBinding':loadSource('rork-2026-main/expo/lib/messages/chatDraftBinding.ts'),
      '@/lib/messages/messageOutboxQueue':loadSource('rork-2026-main/expo/lib/messages/messageOutboxQueue.ts'),
      '@/lib/api/client':{getApiBaseUrl:()=> 'https://fixture.invalid'},'@/lib/supabase/client':{isSupabaseAuthEnabled:()=>true},'expo-crypto':{randomUUID:crypto.randomUUID}});
    await test(`${platform}: actual encrypted outbox-to-thread handoff keeps the cover`,async()=>{
      const f=await fixture(platform),imports=importsFor(f),outbox=loadOutbox({imports,globals:{URL,process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://fixture.invalid'}}}},f.protection);
      const local=localFixture(platform,f.memory,f.protection.secrets,{storage:f.storage,protection:f.protection});
      const sent=await outbox.preparePendingLiveMessage('owner',{recipientId:'peer',text:'Event',sharedEventImage:f.uri});await f.lease.release();assert.equal((await f.collect()).removed,0);
      await local.threads.appendLocalChatMessage('owner','peer',{id:sent.clientMessageId,senderId:'me',text:'Event',type:'text',timestamp:'12:00',read:false,sharedEventImage:f.uri});
      await outbox.confirmPendingLiveMessage('owner','peer',sent.clientMessageId);await outbox.clearPendingLiveMessage('owner','peer',sent.clientMessageId);assert.equal((await f.collect()).removed,0);
      await f.files.storage.createLocalEventCoverStorage(f.storage).removeItem(local.key('threads'));assert.equal((await f.collect()).removed,1);
    });
    await test(`${platform}: encrypted original in a backup holds its own claim after active replacement`,async()=>{
      const f=await fixture(platform),imports=importsFor(f),api=loadChatDraft({imports},f.protection),scope=JSON.stringify(['live','owner','peer','plain','https://fixture.invalid']);
      const a=api.createChatDraft(scope);await a.start();a.setText('My text');await a.beforeLeave();
      const b=loadChatDraft({imports},f.protection).createChatDraft(scope);await b.start();b.setText(f.uri);await b.beforeLeave();
      a.setText('Keep my text');await a.flush();const preview=await a.inspectRepair(()=>true);await a.applyRepair(preview.id,'current',()=>true);
      await f.lease.release();assert.equal((await f.collect()).removed,0);
      const copy=(await api.listChatDraftRecoveryCopies(scope)).copies.find(row=>row.kind==='saved');assert.equal(copy.text,f.uri);
      await api.deleteChatDraftRecoveryCopy(scope,copy,()=>true);assert.equal((await f.collect()).removed,1);
    });
    await test(`${platform}: reading an older encrypted record restores a missing claim without rewriting payload`,async()=>{
      const f=await fixture(platform),old=draftEncryptionFixture(f.storage,platform,f.protection.secrets),key='old-encrypted-owner';
      const raw=await old.api.writeDraftRecord(key,null,JSON.stringify({cover:f.uri}),10000,()=>{});
      await f.protection.api.readDraftRecord(key,raw,10000);assert.equal(f.memory.get(key),raw);await f.lease.release();assert.equal((await f.collect()).removed,0);
      await f.protection.api.writeDraftRecord(key,raw,'{}',10000,()=>{});assert.equal((await f.collect()).removed,1);
    });
    await test(`${platform}: listing an older encrypted backup retains the nested original after active replacement`,async()=>{
      const f=await fixture(platform),old=draftEncryptionFixture(f.storage,platform,f.protection.secrets);
      const scope=JSON.stringify(['live','owner','peer','plain','https://fixture.invalid']),active='kurdlove:chat-draft:v1:'+scope;
      const backup='kurdlove:chat-draft-backup:v1:'+JSON.stringify([scope,'older-copy']);
      const original=await old.api.writeDraftRecord(active,null,JSON.stringify({version:1,scope,text:f.uri}),10000,()=>{});
      const raw=await old.api.writeDraftRecord(backup,null,JSON.stringify({version:1,scope,id:'older-copy',currentText:'Keep my text',original}),20000,()=>{});
      await old.api.writeDraftRecord(active,original,JSON.stringify({version:1,scope,text:'Current text'}),10000,()=>{});
      const api=loadChatDraft({imports:importsFor(f)},f.protection),copy=(await api.listChatDraftRecoveryCopies(scope)).copies.find(row=>row.kind==='saved');
      assert.equal(copy.text,f.uri);assert.equal(f.memory.get(backup),raw);await f.lease.release();assert.equal((await f.collect()).removed,0);
      await api.deleteChatDraftRecoveryCopy(scope,copy,()=>true);assert.equal((await f.collect()).removed,1);
    });
    await test(`${platform}: candidate authentication does not revive the old claim during a clearing write`,async()=>{
      const f=await fixture(platform),key='old-claim';const raw=await f.protection.api.writeDraftRecord(key,null,JSON.stringify({cover:f.uri}),10000,()=>{});
      await f.lease.release();assert.equal((await f.collect()).removed,0);await f.protection.api.writeDraftRecord(key,raw,'{}',10000,()=>{});assert.equal((await f.collect()).removed,1);
    });
  }
  const output = { date: new Date().toISOString(), total: results.length, passed: results.filter(row => row.status === 'PASS').length, results };
  if (process.argv.includes('--baseline')) { const folder = 'docs/verification/b05-local-messages-2026-10-03'; fs.mkdirSync(folder,{recursive:true}); fs.writeFileSync(path.join(folder,'cover-baseline.json'),JSON.stringify(output,null,2)+'\n'); }
  if (process.argv.includes('--save-evidence')) { const folder='docs/verification/b05-local-messages-2026-10-03';fs.mkdirSync(folder,{recursive:true});output.sources=['rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts','rork-2026-main/expo/lib/events/localEventCoverStorage.ts','rork-2026-main/expo/lib/onboarding/draftEncryption.ts','rork-2026-main/expo/lib/messages/chatDraft.ts','scripts/draft-cover-encryption-check.cjs'].map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));fs.writeFileSync(path.join(folder,'cover-results.json'),JSON.stringify(output,null,2)+'\n'); }
  console.log(JSON.stringify(output,null,2)); if(output.total!==output.passed) process.exitCode=1;
}
if (require.main === module) main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports = { fixture };
