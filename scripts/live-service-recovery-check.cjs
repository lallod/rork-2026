const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture } = require('./lib/live-service-recovery-fixture.cjs');
const { api } = require('./service-creation-idempotency-check.cjs');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const { ts, evaluate } = require('./lib/isolated-source-test.cjs');
const { randomUUID } = require('node:crypto');
const results = [], clone = value => JSON.parse(JSON.stringify(value));
const navigate = f => f.effects.filter(([kind]) => kind === 'navigate');
const screen = ts.createSourceFile('service.tsx', fs.readFileSync('rork-2026-main/expo/app/create-service-profile.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function connect(store, server, recovery = null) {
  const f = formFixture('service'), g = f.globals;
  Object.assign(g, store.api, { liveCurrentUserId: server.user, authUserId: server.user, recovery,
    useState: initial => [initial], useRef: current => ({ current }), publicationAttemptId: () => server.id,
    DEFAULT_SERVICE_CATEGORY_ID: 'wellness', DEFAULT_SERVICE_SUBCATEGORIES: ['Hair'],
    createLiveServiceProfile: server.create,
    fetchLiveServiceProvider: async id => { assert.equal(id, server.id); return { ...server.payload, id, ownerId: server.user }; } });
  g.liveServiceAttempt = expression('service', 'liveServiceAttempt', g);
  g.servicePendingImages = expression('service', 'servicePendingImages', g);
  g.serviceSubmission = expression('service', 'serviceSubmission', g);
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer) {
      const name = node.name.elements[0]?.name?.getText(screen);
      if (['businessName','location','bio','price','profileImageUrl','coverImageUrl','galleryUrls','servicesOffered','selectedCategory','selectedSubcategories','selectedPeriod','isServicePending','activeStep'].includes(name)) {
        g[name] = evaluate('module.exports = ' + node.initializer.getText(screen), 'state.ts', { globals: g })[0];
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(screen);
  if (!recovery) Object.assign(g, { businessName: server.payload.businessName, location: server.payload.location,
    bio: server.payload.bio, price: server.payload.priceIndication, servicesOffered: server.payload.servicesOffered.map((service,index)=>({...service,id:`service-${index}`,duration:service.duration??''})),
    selectedCategory: server.payload.category, selectedSubcategories: server.payload.subcategories, selectedPeriod: server.payload.listingPeriod });
  return f;
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['web','ios','android']) {
    await test(`${platform}: encrypted native journal survives a fresh runtime without a new write`, async () => {
      const f=fixture(platform), s=api(), input={ownerId:s.user,submission:s.payload};
      const saved=await f.api.retainLiveServiceRecovery(input,()=>true), next=f.fork();
      assert.deepEqual(clone(await next.api.readLiveServiceRecovery(s.user)),clone(saved)); assert.equal(next.writes.length,0);
      if(platform!=='web')assert(![...f.disk.values()].join('').includes(s.payload.businessName));
      await next.api.retainLiveServiceRecovery(input,()=>true);assert.equal(next.writes.length,0);
    });
    await test(`${platform}: owner/project isolation and conflicting submissions fail closed`, async()=>{
      const f=fixture(platform),s=api(),input={ownerId:s.user,submission:s.payload};const saved=await f.api.retainLiveServiceRecovery(input,()=>true);
      assert.equal(await f.api.readLiveServiceRecovery(randomUUID()),null);f.state.project='https://other.test';assert.equal(await f.api.readLiveServiceRecovery(s.user),null);f.state.project='https://project.test';
      const before=[...f.disk];await assert.rejects(f.api.retainLiveServiceRecovery({...input,submission:{...s.payload,businessName:'Changed'}},()=>true));
      await assert.rejects(f.api.clearLiveServiceRecovery(randomUUID(),saved));await assert.rejects(f.api.requireLiveServiceRecovery(saved,()=>false));assert.deepEqual([...f.disk],before);
    });
    for(const committed of [false,true])await test(`${platform}: full form and journal cold recovery ${committed?'after':'before'} server commit`,async()=>{
      const options=committed?{lost:true,readError:true}:{unavailable:true,readError:true},s=api(options),f=fixture(platform),first=connect(f,s);
      await first.save();assert.equal(navigate(first).length,0);assert(first.globals.isServicePending);assert.equal(s.records.size,committed?1:0);
      const nextStore=f.fork(),saved=await nextStore.api.readLiveServiceRecovery(s.user),before=s.calls.length,next=connect(nextStore,s,saved);
      assert.equal(s.calls.length,before,'Hydration must not submit');assert.equal(next.globals.activeStep,5);
      assert.equal(expression('service','formLocked',next.globals),true);assert.equal(next.globals.businessName,s.payload.businessName);
      next.globals.businessName='Must not replace original';options.lost=false;options.readError=false;options.unavailable=false;
      await next.save();assert.equal(navigate(next).length,1);assert.equal(s.records.size,1);assert.equal(s.calls.at(-1).values.p_client_action_id,s.id);
      assert.equal(s.records.get(s.id).values.p_business_name,s.payload.businessName);assert.equal(await nextStore.fork().api.readLiveServiceRecovery(s.user),null);
      assert(next.globals.savedExitPending.current);assert(next.globals.submitPending.current);
    });
    await test(`${platform}: failed persistence blocks dispatch; same frozen draft retries after repair`,async()=>{
      const s=api(),f=fixture(platform),form=connect(f,s);f.state.hook=async phase=>{if(phase==='write')throw Error('Disk unavailable');};
      await form.save();assert.equal(s.calls.length,0);assert.equal(navigate(form).length,0);assert(form.globals.isServicePending);
      form.globals.businessName='Edited after failure';f.state.hook=async()=>{};await form.save();assert.equal(s.records.get(s.id).values.p_business_name,s.payload.businessName);
    });
    await test(`${platform}: discard compares exact saved record and cannot erase newer draft`,async()=>{
      const f=fixture(platform),s=api(),saved=await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true);
      await f.api.clearLiveServiceRecovery(s.user,saved);assert.equal(await f.fork().api.readLiveServiceRecovery(s.user),null);
      const newer={...s.payload,clientActionId:randomUUID()};await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:newer},()=>true);
      await assert.rejects(f.api.clearLiveServiceRecovery(s.user,saved));assert.equal((await f.api.readLiveServiceRecovery(s.user)).submission.clientActionId,newer.clientActionId);
    });
    await test(`${platform}: account deletion resumes after runtime restart without touching other owner`,async()=>{
      const f=fixture(platform),s=api(),b=api();await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true);await f.api.retainLiveServiceRecovery({ownerId:b.user,submission:b.payload},()=>true);
      const before=[...f.disk],remove=f.api.captureLiveServiceRecoveryDeletion(s.user);assert.deepEqual([...f.disk],before);
      f.state.hook=async phase=>{if(phase==='remove')throw Error('Disk unavailable');};await assert.rejects(remove);
      const next=f.fork();assert.equal(await next.api.retryLiveServiceRecoveryDeletions(),true);await assert.rejects(next.api.readLiveServiceRecovery(s.user));assert.equal((await next.api.readLiveServiceRecovery(b.user)).ownerId,b.user);
    });
    for(const raw of ['{broken','null','{}'])await test(`${platform}: corrupt journal is preserved: ${raw}`,async()=>{
      const f=fixture(platform),s=api(),input={ownerId:s.user,submission:s.payload};await f.api.retainLiveServiceRecovery(input,()=>true);const key=f.writes[0];f.disk.set(key,raw);
      await assert.rejects(f.api.readLiveServiceRecovery(s.user));await assert.rejects(f.api.retainLiveServiceRecovery(input,()=>true));assert.equal(f.disk.get(key),raw);
    });
  }
  for(const phase of ['read','write'])await test(`Account switch during ${phase} stops dispatch`,async()=>{
    const f=fixture(),s=api(),form=connect(f,s);f.state.hook=async p=>{if(p===phase)form.stale();};await form.save();assert.equal(s.calls.length,0);assert.equal(navigate(form).length,0);
  });
  for(const phase of ['encrypt','key-write'])await test(`${phase} failure cannot fall back to plaintext`,async()=>{
    const f=fixture(),s=api();f.protection.state.hook=async p=>{if(p===phase)throw Error('Secure storage unavailable');};await assert.rejects(f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true));assert.equal(f.disk.size,0);
  });
  await test('Lost local write/remove acknowledgement reconciles',async()=>{
    const f=fixture(),s=api();f.state.hook=async p=>{if(p==='written'||p==='removed')throw Error('Lost acknowledgement');};const saved=await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true);await f.api.clearLiveServiceRecovery(s.user,saved);assert.equal(f.disk.size,0);
  });
  await test('Recovered logo, cover and eight gallery IDs are reused without upload',async()=>{
    const f=fixture(),s=api();Object.assign(s.payload,{profileMediaAssetId:randomUUID(),coverMediaAssetId:randomUUID(),galleryMediaAssetIds:Array.from({length:8},()=>randomUUID()),profileImageUrl:'https://fixture.test/logo.jpg',coverImageUrl:'https://fixture.test/cover.jpg',galleryImageUrls:Array.from({length:8},(_,i)=>`https://fixture.test/gallery${i}.jpg`)});
    const saved=await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true),form=connect(f.fork(),s,saved);form.globals.uploadComposerImage=()=>assert.fail('Unexpected reupload');
    await form.save();assert.equal(navigate(form).length,1);assert.deepEqual(clone(s.calls[0].values.p_gallery_media_asset_ids),s.payload.galleryMediaAssetIds);
  });
  for(const change of [p=>p.clientActionId='bad',p=>p.servicesOffered=[],p=>p.bio='x'.repeat(4001),p=>p.profileImageUrl='file:///private.jpg',p=>p.galleryImageUrls=['https://fixture.test/a.jpg'],p=>p.extra='private',p=>p.listingPeriod='forever'])await test('Malformed recovery payload cannot be persisted',async()=>{
    const f=fixture(),s=api();change(s.payload);await assert.rejects(f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true));assert.equal(f.disk.size,0);
  });
  await test('Actual uploader empty display URLs do not block durable asset-ID recovery',async()=>{
    const f=fixture(),s=api();Object.assign(s.payload,{profileMediaAssetId:randomUUID(),coverMediaAssetId:randomUUID(),galleryMediaAssetIds:[randomUUID(),randomUUID()],galleryImageUrls:['','']});
    const saved=await f.api.retainLiveServiceRecovery({ownerId:s.user,submission:s.payload},()=>true),form=connect(f.fork(),s,saved);
    assert.equal(form.globals.galleryUrls.length,0);form.globals.uploadComposerImage=()=>assert.fail('Unexpected reupload');await form.save();assert.equal(navigate(form).length,1);
    assert.equal(s.calls[0].values.p_gallery_media_asset_ids.length,2);
  });
  for(const phase of ['clear','read','cache'])await test(`Confirmed service survives ${phase} failure without a new attempt`,async()=>{
    const f=fixture(),s=api(),form=connect(f,s);
    if(phase==='clear')form.globals.clearLiveServiceRecovery=async()=>{throw Error('Unavailable');};
    if(phase==='read')form.globals.fetchLiveServiceProvider=async()=>{throw Error('Unavailable');};
    if(phase==='cache')form.globals.queryClient.setQueryData=()=>{throw Error('Unavailable');};
    await form.save();assert.equal(navigate(form).length,1);assert.equal(navigate(form)[0][1].params.providerId,s.id);assert.equal(s.records.size,1);
  });
  for(const accepted of [false,true])await test(`Account deletion ${accepted?'accepted':'rejected'} gates service cleanup`,async()=>{
    let removed=0;const user=randomUUID(),f=authFixture({userId:user,liveServiceRecovery:{captureLiveServiceRecoveryDeletion:()=>async()=>{removed++;}}});
    const pending=f.api.deleteLiveAccount(user,()=>true);const result=accepted?pending:assert.rejects(pending);
    f.response.resolve({data:{data:accepted?deletionReceipt():{}},error:null});await result;assert.equal(removed,accepted?1:0);
  });
  console.log(JSON.stringify({taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',checks:results.length,results},null,2));if(results.some(r=>r.status==='FAIL'))process.exitCode=1;
}
module.exports={connect};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
