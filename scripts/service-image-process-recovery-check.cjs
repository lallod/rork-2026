const assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {fixture}=require('./lib/live-service-recovery-fixture.cjs');
const {api}=require('./service-creation-idempotency-check.cjs');
const {connect}=require('./live-service-recovery-check.cjs');
const {fixture:uploads}=require('./composer-image-upload-recovery-check.cjs');
const {fixture:filesFixture}=require('./native-event-cover-check.cjs');
const {sharedLocks}=require('./lib/event-storage-lock-fixture.cjs');
const root='rork-2026-main/expo/',results=[],clone=x=>JSON.parse(JSON.stringify(x));
const hash=x=>createHash('sha256').update(x).digest('hex');
const uri=(owner,source='neutral',project='https://project.test')=>`file:///fixture/kurdlove-event-covers-v1/${hash(JSON.stringify(['kurdlove.event-cover.v1',project,owner]))}/${hash(source)}.jpg`;
const attempts=loadSource(root+'lib/api/publicationAttempt.ts',{imports:{'expo-crypto':{randomUUID}}});
const navigation=f=>f.effects.filter(x=>x[0]==='navigate').length;
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',detail:e.stack});}}
function attach(store,server,uploader,saved=null,platform='android'){
  const form=connect(store,server,saved),g=form.globals,prepared=[];
  g.Platform.OS=platform;g.retryLiveServiceProfile=server.retry;
  if(!saved)Object.assign(g,{profileImageUrl:'file:///cache/logo.jpg',coverImageUrl:'file:///cache/cover.jpg',galleryUrls:['file:///cache/gallery.jpg']});
  g.prepareLocalEventCover=async(source,scope)=>{assert(scope.isCurrent());prepared.push(source);scope.onPrepared?.({uri:source,release:async()=>{}});return source.includes('/kurdlove-event-covers-v1/')?source:uri(server.user,source);};
  g.uploadComposerImage=uploader.form('service').globals.uploadComposerImage;
  Object.assign(g,loadSource(root+'lib/services/serviceImageRecovery.ts',{imports:{
    '@/lib/api/publicationAttempt':attempts,
    '@/lib/events/localEventCover':{prepareLocalEventCover:(...args)=>g.prepareLocalEventCover(...args)},
    '@/lib/events/localEventCoverOwnership':{isManagedLocalEventCover:value=>value.startsWith('file:///fixture/kurdlove-event-covers-v1/')},
    '@/lib/media/composerImageUpload':{uploadComposerImage:(...args)=>g.uploadComposerImage(...args)},
    './liveServiceRecovery':store.api,
  }}));
  return Object.assign(form,{prepared});
}
function input(server){const assetId=randomUUID();return{ownerId:server.user,submission:{...server.payload,profileMediaAssetId:assetId},pendingImages:[{slot:'logo',assetId,uri:uri(server.user)}]};}
async function main(){
  for(const platform of ['ios','android']){
    for(const phase of ['file-before','file-ack','metadata-ack','service-before','service-after'])await test(`${platform}: ${phase} full restart resumes identical photos and one service`,async()=>{
      const options=phase==='service-before'?{unavailable:true}:phase==='service-after'?{lost:true}:{};
      const server=api(options),store=fixture(platform),uploader=uploads('service-media');uploader.state.owner=server.user;
      let broken=true,interrupted=false;
      uploader.state.hook=async name=>{if(broken&&name===phase)interrupted=true;if(interrupted)throw Error('Process stopped');if(name==='capture')assert((await store.api.readLiveServiceRecovery(server.user)).pendingImages.length===3);};
      if(phase==='service-after'){const create=server.account.client.rpc;server.account.client.rpc=async(...args)=>{const response=await create(...args);options.readError=true;return response;};}
      const first=attach(store,server,uploader,null,platform);await first.save();assert.equal(navigation(first),0);
      const nextStore=store.fork(),saved=await nextStore.api.readLiveServiceRecovery(server.user);assert(saved);assert.equal(saved.pendingImages.length,3);
      assert(![...store.disk.values()].join('').includes(saved.pendingImages[0].uri));const before=uploader.calls.length,creates=server.calls.length;
      const next=attach(nextStore,server,uploader,saved,platform);assert.equal(uploader.calls.length,before);assert.equal(server.calls.length,creates);
      assert.equal(next.globals.profileImageUrl,saved.pendingImages[0].uri);next.globals.businessName='Must not replace saved draft';
      broken=false;interrupted=false;options.unavailable=false;options.lost=false;options.readError=false;
      await next.save();assert.equal(navigation(next),1);assert.equal(server.records.size,1);assert.equal(uploader.assets.size,3);assert.equal(uploader.objects.size,3);
      assert.equal(server.records.get(server.id).values.p_business_name,server.payload.businessName);
      assert.deepEqual([...uploader.assets.keys()].sort(),clone(saved.pendingImages.map(x=>x.assetId).sort()));assert.equal(await nextStore.fork().api.readLiveServiceRecovery(server.user),null);
      assert.equal(uploader.count('file-before'),phase==='file-before'?4:3);if(phase==='service-after')assert.equal(server.calls.length,creates);
    });
    for(const failure of ['prepare','journal','lookup'])await test(`${platform}: ${failure} failure cannot upload or create`,async()=>{
      const server=api({readError:failure==='lookup'}),store=fixture(platform),uploader=uploads('service-media');uploader.state.owner=server.user;
      const form=attach(store,server,uploader,null,platform);
      if(failure==='prepare')form.globals.prepareLocalEventCover=async()=>{throw Error('Disk full');};
      if(failure==='journal')store.state.hook=async phase=>{if(phase==='write')throw Error('Disk full');};
      await form.save();assert.equal(uploader.calls.length,0);assert.equal(server.calls.length,0);assert.equal(navigation(form),0);
    });
    for(const where of ['prepare','file-ack'])await test(`${platform}: account departure at ${where} stops publication`,async()=>{
      const server=api(),store=fixture(platform),uploader=uploads('service-media');uploader.state.owner=server.user;
      const form=attach(store,server,uploader,null,platform),prepare=form.globals.prepareLocalEventCover;
      if(where==='prepare')form.globals.prepareLocalEventCover=async(...args)=>{const value=await prepare(...args);form.stale();return value;};
      else uploader.state.hook=async phase=>{if(phase===where)form.stale();};
      await form.save();assert.equal(server.calls.length,0);assert.equal(navigation(form),0);
    });
    for(const remove of ['clear','account'])await test(`${platform}: encrypted photo claims protect files until confirmed ${remove}`,async()=>{
      const server=api(),metadata=new Map(),options={owner:server.user,platform,env:{EXPO_PUBLIC_SUPABASE_URL:'https://project.test'},metadata};
      const files=filesFixture(options);let lease;
      const image=await files.prepareLocalEventCover('file:///cache/neutral.jpg',{...files.scope,onPrepared:value=>{lease=value;}});
      metadata.set(image,{created:Date.now()-14*86400000,modified:Date.now()-14*86400000});
      const store=fixture(platform,{disk:new Map(),secrets:new Map(),locks:sharedLocks(),coverStorage:files.storage,coverOwnership:files.ownership});
      const value=input(server);value.pendingImages[0].uri=image;const saved=await store.api.retainLiveServiceRecovery(value,()=>true);await lease.release();
      const cleaner=filesFixture({...options,files:files.files,locks:files.locks});assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed,0);
      const next=store.fork();assert.deepEqual(clone(await next.api.readLiveServiceRecovery(server.user)),clone(saved));
      if(remove==='clear')await next.api.clearLiveServiceRecovery(server.user,saved);else await next.api.captureLiveServiceRecoveryDeletion(server.user)();
      assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed,1);
    });
  }
  for(const stage of ['absent','uploaded','created','deleted'])await test(`Missing local source when service is ${stage}`,async()=>{
    const server=api(),store=fixture(),uploader=uploads('service-media');uploader.state.owner=server.user;
    const saved=await store.api.retainLiveServiceRecovery(input(server),()=>true),form=attach(store,server,uploader,saved);
    if(stage==='uploaded')await form.globals.resumeServiceImages(saved,()=>true);
    if(stage==='created'||stage==='deleted'){await server.create(saved.submission);if(stage==='deleted')server.records.get(server.id).deleted_at=new Date().toISOString();}
    const uploadsBefore=uploader.count('file-before');form.globals.prepareLocalEventCover=async()=>{throw Error('Missing local file');};await form.save();
    assert.equal(navigation(form),['uploaded','created'].includes(stage)?1:0);assert.equal(uploader.count('file-before'),uploadsBefore);
    if(stage==='absent'||stage==='deleted')assert(await store.api.readLiveServiceRecovery(server.user));
  });
  await test('Logo, cover and eight identical-content gallery sources retain ten distinct IDs in order',async()=>{
    const server=api(),store=fixture(),uploader=uploads('service-media');uploader.state.owner=server.user;const form=attach(store,server,uploader);
    form.globals.galleryUrls=Array.from({length:8},(_,i)=>`file:///cache/gallery${i}.jpg`);form.globals.prepareLocalEventCover=async()=>uri(server.user);
    await form.save();assert.equal(navigation(form),1);assert.equal(uploader.assets.size,10);assert.equal(new Set(uploader.assets.keys()).size,10);
    assert.equal(server.calls[0].values.p_gallery_media_asset_ids.length,8);
  });
  for(const change of [v=>v.pendingImages[0].uri=uri(randomUUID()),v=>v.pendingImages[0].uri=uri(v.ownerId,'neutral','https://other.test'),v=>v.pendingImages[0].uri='file:///cache/private.jpg',v=>v.pendingImages[0].assetId=randomUUID(),v=>v.pendingImages[0].slot='gallery',v=>v.pendingImages[0].extra=true,v=>v.pendingImages=[],v=>v.submission.profileImageUrl='https://example.test/a.jpg'])await test('Malformed/foreign photo descriptor fails closed',async()=>{
    const store=fixture(),server=api(),value=input(server);change(value);await assert.rejects(store.api.retainLiveServiceRecovery(value,()=>true));assert.equal(store.disk.size,0);
  });
  await test('Web cannot claim durable native source recovery',async()=>{const store=fixture('web'),server=api();await assert.rejects(store.api.retainLiveServiceRecovery(input(server),()=>true));});
  console.log(JSON.stringify({taskId:'B01',status:results.every(x=>x.status==='PASS')?'PASS':'FAIL',checks:results.length,results},null,2));if(results.some(x=>x.status==='FAIL'))process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
