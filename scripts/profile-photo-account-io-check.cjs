const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const root='rork-2026-main/expo/lib/';
const original='account-a/original.jpg',base='https://fixture.invalid/storage/v1/object/sign/profile-photos/';
const results=[];
function fixture(options={}){
  let session={user:{id:'account-a'},access_token:'fixture-token-a'},reads=0,disposed=0,signs=0;
  const listeners=new Set(),calls=[],rows=[{storage_path:original,sort_order:0,is_primary:true}],clients=[];
  function emit(id,token='fixture-token-b'){session=id?{user:{id},access_token:token}:null;for(const fn of listeners)fn(id?'SIGNED_IN':'SIGNED_OUT',session);}
  async function step(name,data){calls.push({name,...data});await options.step?.(name,{emit,calls});}
  function api(token){
    const shared=token===undefined;
    const request=async(name,data={})=>{if(shared)reads++;await step(name,{shared,token:shared?session?.access_token:token,...data});};
    return {
      from(table){let action='select',payload;const filters=[];const query={then(resolve,reject){return(async()=>{await request(table+':'+action,{payload,filters});if(options.fail===table+':'+action)throw Error('Expected request failure');if(table==='profile_photos'&&action==='insert'){rows.push(payload);return{data:null,error:null};}return{data:rows,error:null};})().then(resolve,reject);}};for(const method of ['select','eq','is','in','order','update','insert'])query[method]=(...args)=>{if(['update','insert'].includes(method)){action=method;payload=args[0];}else filters.push([method,...args]);return query;};return query;},
      async rpc(name,args){await request(name,{args});if(options.fail===name)return{data:null,error:Error('Expected RPC failure')};if(name==='media_feature_enabled')return{data:!!options.v2,error:null};if(name==='commit_profile_photo_replacement')return{data:args.storage_paths_value.map((storage_path,sort_order)=>({storage_path,sort_order,is_primary:sort_order===0})),error:null};if(name==='finalize_profile_photo_variant_upload')return{data:[{profile_photo_id:'fixture-photo'}],error:null};throw Error('Unexpected RPC '+name);},
      storage:{from(bucket){assert.equal(bucket,'profile-photos');return{async createSignedUrl(storagePath,ttl){signs++;await request('sign',{storagePath,ttl});if(options.fail==='sign')return{data:null,error:Error('Expected signing failure')};return{data:{signedUrl:base+storagePath+'?token=fixture'},error:null};}};}},
    };
  }
  const supabase=api();
  supabase.auth={
    async getSession(){reads++;return{data:{session},error:null};},
    async getUser(token){if(!token)reads++;await step('verify',{explicitToken:token??null});return{data:{user:options.wrongUser?{id:'account-b'}:{id:'account-a'}},error:options.authError?Error('Expected auth failure'):null};},
    onAuthStateChange(fn){listeners.add(fn);return{data:{subscription:{unsubscribe(){listeners.delete(fn);disposed++;}}}};},
  };
  const clientModule={supabase,createAccountSupabaseClient(token){const client=api(token);clients.push(client);return client;}};
  const account=loadSource(root+'supabase/accountScope.ts',{imports:{'@/lib/supabase/client':clientModule}});
  const urls=loadSource(root+'supabase/mediaUrls.ts',{imports:{'@/lib/supabase/client':clientModule},globals:{setTimeout:(fn)=>setTimeout(fn,0)}});
  const flags=loadSource(root+'media/mediaPipelineFlags.ts',{imports:{'@/lib/supabase/client':clientModule}});
  const blob=new Blob([new Uint8Array([1,2,3])],{type:'image/jpeg'});
  const photos=loadSource(root+'supabase/profilePhotos.ts',{globals:{Blob},imports:{
    'expo-crypto':{randomUUID:()=> 'fixture-upload',CryptoDigestAlgorithm:{SHA256:'SHA256'},digest:async()=>new Uint8Array(32).buffer},
    'expo-image-manipulator':{SaveFormat:{JPEG:'jpeg'}},'@/lib/media/manipulateImage':{manipulateImageAsync(){throw Error('Unexpected recompression');}},
    '@/lib/supabase/client':clientModule,'@/lib/supabase/accountScope':account,
    '@/lib/media/uploadMedia':{imageReferenceToBlob:async()=>blob},'@/lib/media/readBlobArrayBuffer':{readBlobArrayBuffer:b=>b.arrayBuffer()},
    '@/lib/media/releaseSanitizedImage':{releaseSanitizedImage(){}},
    '@/lib/media/imagePicker':{prepareProfilePhotoVariants:async()=>['full','card','avatar','blur'].map(kind=>({kind,uri:'file:///fixture/'+kind,width:400,height:400}))},
    '@/lib/media/mediaPipelineFlags':flags,'@/lib/supabase/mediaUrls':urls,
    '@/lib/media/storage':{
      async uploadMediaAsset(request){assert.strictEqual(request.client,clients[0]);request.assertCurrent();await step('upload',{shared:false});return{id:'fixture-asset',path:request.path};},
      async uploadMediaObjectSet(request){assert.strictEqual(request.client,clients[0]);request.assertCurrent();await step('upload',{shared:false});return request.persist();},
    },
  }});
  return{photos,calls,listeners,clients,emit,get counts(){return{sharedSessionReads:reads,disposed,signs};}};
}
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',detail:e.message});}}
function accountOnly(f){assert.equal(f.counts.sharedSessionReads,1,'Only capture may read shared secure session storage');assert(f.calls.filter(c=>c.name!=='verify').every(c=>c.shared===false),'All photo I/O must use the captured client');assert.equal(f.calls.find(c=>c.name==='verify')?.explicitToken,'fixture-token-a');assert.equal(f.listeners.size,0);assert.equal(f.counts.disposed,1);}
async function main(){
  const measurements=[];
  for(const v2 of [false,true])await test((v2?'V2':'Legacy')+' replacement keeps flag, upload, commit and signed URLs on one captured account',async()=>{const f=fixture({v2});const urls=await f.photos.replaceSupabaseProfilePhotos('account-a',[base+original+'?token=old','file:///fixture/new.jpg']);assert.equal(urls.length,2);measurements.push({flow:v2?'v2':'legacy',...f.counts,sharedIo:f.calls.filter(c=>c.shared).map(c=>c.name)});accountOnly(f);});
  await test('Existing-only replacement has no media upload or feature lookup and one shared session read',async()=>{const f=fixture();assert.equal((await f.photos.replaceSupabaseProfilePhotos('account-a',[base+original+'?token=old'])).length,1);assert(!f.calls.some(c=>['upload','media_feature_enabled'].includes(c.name)));accountOnly(f);});
  for(const v2 of [false,true])await test((v2?'V2':'Legacy')+' single upload binds signed URL and feature lookup',async()=>{const f=fixture({v2});assert((await f.photos.uploadSupabaseProfilePhoto('account-a','file:///fixture/new.jpg',1,false)).startsWith(base));accountOnly(f);});
  for(const option of ['wrongUser','authError'])await test(option+' rejects before private read/write and disposes capture',async()=>{const f=fixture({[option]:true});await assert.rejects(f.photos.replaceSupabaseProfilePhotos('account-a',[base+original]),/sign-in session/);assert.deepEqual(f.calls.map(c=>c.name),['verify']);assert.equal(f.listeners.size,0);});
  for(const at of ['verify','media_feature_enabled','upload','commit_profile_photo_replacement','sign'])await test('Account switch at '+at+' never returns old-account photos',async()=>{const f=fixture({step(name,{emit}){if(name===at)emit('account-b');}});await assert.rejects(f.photos.replaceSupabaseProfilePhotos('account-a',[base+original,'file:///fixture/new.jpg']),/Not signed in/);assert.equal(f.listeners.size,0);assert(!f.calls.some(c=>c.token==='fixture-token-b'),'No request may adopt new account credentials');});
  await test('Same-account refresh retains captured token across complete replacement',async()=>{const f=fixture({step(name,{emit}){if(name==='media_feature_enabled')emit('account-a','fixture-refreshed');}});assert.equal((await f.photos.replaceSupabaseProfilePhotos('account-a',[base+original,'file:///fixture/new.jpg'])).length,2);accountOnly(f);assert(!f.calls.some(c=>c.token==='fixture-refreshed'));});
  for(const fail of ['profile_photos:select','media_feature_enabled','commit_profile_photo_replacement','sign'])await test(fail+' failure releases account listener',async()=>{const f=fixture({fail});const refs=fail==='commit_profile_photo_replacement'?['file:///fixture/new.jpg',base+original]:[base+original,'file:///fixture/new.jpg'];await assert.rejects(f.photos.replaceSupabaseProfilePhotos('account-a',refs));assert.equal(f.listeners.size,0);});
  const report={check:'profile-photo-account-io',scope:'Actual photo service, account scope, flags and signed-URL helpers with controlled API fixtures; no network or real tokens. Shared-read count models SDK session lookups, not native milliseconds.',passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,measurements,results};
  const i=process.argv.indexOf('--output');if(i>=0){const file=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}console.log(JSON.stringify(report,null,2));process.exitCode=report.failed?1:0;
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
