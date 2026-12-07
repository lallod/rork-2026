const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {loadSource,variableInitializer,evaluate}=require('./lib/isolated-source-test.cjs');
const app='rork-2026-main/expo/',base='supabase/candidates/b01-member-translation/';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,plain=v=>JSON.parse(JSON.stringify(v));
const results=[],hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const activity=(review=false)=>({id:'ai:'+uid(review?3:2),activityType:review?'service_review':'service',parentId:review?'ai:'+uid(2):null,
  actor:{id:uid(review?5:4),isSynthetic:true},isSynthetic:true,occurredAt:'2026-10-18T12:00:00Z',syntheticDisclosure:'AI test',
  bio:'  Original biography  ',body:'  Original review  ',servicesOffered:[{name:'  Original offering  ',duration:'  Original duration  ',price:'EUR 10'}]});
const memberRow=()=>({id:uid(6),body:'  Real member review  ',author_id:uid(7),service_activity_id:uid(2),created_at:'2026-10-18T12:00:00Z',
  parent_actor_id:uid(4),parent_occurred_at:'2026-10-18T11:00:00Z',parent_disclosure:'AI test'});
function setup(options={}) {
  const calls=[],abort=new AbortController();let current=true,accountCurrent=true;
  const imports={'@/lib/api/publicationAccount':{async withPublicationAccount(member,run){calls.push({account:member});return run({
    assertCurrent(){if(!accountCurrent)throw Error('Account changed');},client:{rpc(name,args){calls.push({name,args});return{async abortSignal(signal){
      assert.equal(signal,abort.signal);options.onRead?.({name,args,abort,setCurrent:v=>current=v,setAccount:v=>accountCurrent=v});
      let data;
      if(name==='beta_synthetic_public_activities') data=Object.hasOwn(options,'rows')?options.rows:[{activity:{...activity(args.activity_type_value==='service_review'),
        ...(args.activity_type_value==='service_review'?options.reviewPatch:options.servicePatch)}}];
      else if(name==='beta_synthetic_activity_engagement')data=Object.hasOwn(options,'engagement')?options.engagement:args.activity_ids.map(id=>({activity_id:id,hidden:false}));
      else if(name==='member_translation_ai_service_review')data=Object.hasOwn(options,'memberRows')?options.memberRows:[{...memberRow(),...options.memberPatch}];
      else throw Error('Unexpected RPC '+name);
      return{data,error:options.error??null};
    }};}}});}}};
  return{...loadSource(app+'lib/translation/syntheticServiceTranslationSource.ts',{imports}),
    ...loadSource(app+'lib/translation/aiServiceMemberReviewSource.ts',{imports}),calls,abort,current:()=>current};
}
const run=(h,kind='synthetic-service',field='bio',id='ai:'+uid(kind==='synthetic-service-review'?3:2),member=uid(1))=>
  h.readSyntheticServiceTranslationSource(kind,id,field,member,h.abort.signal,h.current);
const member=h=>h.readAiServiceMemberReviewSource(uid(6),'ai:'+uid(2),uid(1),h.abort.signal,h.current);
async function test(name,fn){await fn();results.push({name,status:'PASS'});}
async function main(){
  await test('AI biography and indexed offering fields bind exact raw values, provider and member',async()=>{
    for(const [field,text]of [['bio',activity().bio],['offering_0_name',activity().servicesOffered[0].name],['offering_0_duration',activity().servicesOffered[0].duration]]){
      const h=setup(),row=await run(h,'synthetic-service',field);assert.equal(row.original,text);assert.equal(row.preview,text);assert.equal(row.ownerId,uid(4));
      assert.equal(row.providerId,'ai:'+uid(2));assert.equal(row.providerOwnerId,uid(4));assert.equal(row.memberId,uid(1));
      assert.deepEqual(plain(h.calls[1]),{name:'beta_synthetic_public_activities',args:{activity_type_value:'service',activity_id_value:uid(2),parent_activity_id_value:null,result_limit:1}});
    }
  });
  await test('Generated review binds its separate author, exact root service and both engagement rows',async()=>{
    const h=setup(),row=await run(h,'synthetic-service-review','body');assert.equal(row.preview,'AI test \u00b7 '+activity(true).body);
    assert.equal(row.ownerId,uid(5));assert.equal(row.providerOwnerId,uid(4));assert.equal(h.calls.length,4);
    assert.deepEqual(plain(h.calls[3].args.activity_ids),[uid(3),uid(2)]);
  });
  await test('Invalid route/member/kind/index/field cannot issue a source RPC',async()=>{
    for(const args of [['synthetic-service','businessName'],['synthetic-service','price'],['synthetic-service','offering_0_price'],['synthetic-service','offering_00_name'],
      ['synthetic-service','offering_100_name'],['synthetic-service','offering_-1_name'],['service','bio'],['synthetic-service-review','bio'],
      ['synthetic-service','bio',uid(2)],['synthetic-service','bio','ai:bad'],['synthetic-service','bio','ai:'+uid(2),'local']]){
      const h=setup();assert.equal(await run(h,...args),null);assert.equal(h.calls.length,0);
    }
  });
  await test('Missing/out-of-range/malformed offerings cannot fall back to unrelated bio or fields',async()=>{
    for(const servicePatch of [{servicesOffered:null},{servicesOffered:[]},{servicesOffered:[null]},{servicesOffered:[{name:99}]},
      {servicesOffered:[{name:''}]},{servicesOffered:[{name:'a'.repeat(2001)}]},{servicesOffered:[{name:'bad\u0000text'}]}])assert.equal(await run(setup({servicePatch}),'synthetic-service','offering_0_name'),null);
    assert.equal(await run(setup(),'synthetic-service','offering_99_name'),null);
  });
  await test('AI source root/type/disclosure/actor/date and exact IDs fail closed',async()=>{
    for(const servicePatch of [{id:uid(2)},{activityType:'event'},{parentId:'ai:'+uid(3)},{parentId:undefined},{isSynthetic:false},
      {actor:{id:uid(4),isSynthetic:false}},{actor:{id:'ai:'+uid(4),isSynthetic:true}},{occurredAt:'bad'},{syntheticDisclosure:''},{bio:null}])assert.equal(await run(setup({servicePatch})),null);
    for(const rows of [null,[],[{}],[{activity:activity()},{activity:activity()}]])assert.equal(await run(setup({rows})),null);
    assert.equal(await run(setup({error:{message:'Denied'}})),null);
  });
  await test('Generated review cannot attach to missing/self/wrong/ordinary parent or stale engagement',async()=>{
    for(const reviewPatch of [{parentId:null},{parentId:uid(2)},{parentId:'ai:'+uid(3)},{parentId:'ai:'+uid(99)},{activityType:'post_comment'}])assert.equal(await run(setup({reviewPatch}),'synthetic-service-review','body'),null);
    for(const engagement of [null,[],[{activity_id:uid(2),hidden:false}],[{activity_id:uid(2),hidden:false},{activity_id:uid(3),hidden:true}],
      [{activity_id:uid(2),hidden:false},{activity_id:uid(2),hidden:false}]])assert.equal(await run(setup({engagement}),'synthetic-service-review','body'),null);
  });
  await test('Generated source matching rejects changed owner, provider owner, parent, kind, field, text and member',async()=>{
    const h=setup(),row=await run(h,'synthetic-service-review','body'),args=['synthetic-service-review','ai:'+uid(3),'body',uid(1),row.preview,uid(5),'ai:'+uid(2),uid(4)];
    assert.equal(h.matchesSyntheticService(row,...args),true);
    for(const [i,value]of [[0,'synthetic-service'],[1,'ai:'+uid(9)],[2,'bio'],[3,uid(9)],[4,row.original],[5,uid(9)],[6,'ai:'+uid(9)],[7,uid(9)]]){
      const changed=[...args];changed[i]=value;assert.equal(h.matchesSyntheticService(row,...changed),false);
    }
    assert.equal(h.matchesSyntheticService({...row,original:'Changed'},...args),false);
  });
  await test('Each AI read boundary rechecks abort/account/current access and rejects late source replies',async()=>{
    for(const stage of [1,2,3])for(const change of [x=>x.abort.abort(),x=>x.setCurrent(false),x=>x.setAccount(false)]){
      let reads=0;const h=setup({onRead:x=>{if(++reads===stage)change(x);}});await assert.rejects(run(h,'synthetic-service-review','body'),/TRANSLATION_UNAVAILABLE|Account changed/);
    }
    const h=setup();h.abort.abort();assert.equal(await run(h),null);assert.equal(h.calls.length,0);
  });
  await test('Real review reads only the consent-gated exact review UUID and never gains an AI prefix',async()=>{
    const h=setup(),row=await member(h);assert.equal(row.original,memberRow().body);assert.equal(row.kind,'ai-service-member-review');
    assert.equal(row.ownerId,uid(7));assert.equal(row.providerOwnerId,uid(4));assert.equal(row.parentId,uid(2));
    assert.deepEqual(plain(h.calls),[{account:uid(1)},{name:'member_translation_ai_service_review',args:{review_id_value:uid(6)}}]);
    assert.equal(h.matchesAiServiceMemberReview(row,uid(6),'ai:'+uid(2),uid(7),uid(1),memberRow().body,uid(4)),true);
    assert.equal(h.matchesAiServiceMemberReview(row,uid(6),'ai:'+uid(2),uid(7),uid(1),memberRow().body,uid(9)),false);
  });
  await test('Real review projection rejects parent/author/actor/date/text/extra-column mismatches and denied rows',async()=>{
    for(const memberPatch of [{id:uid(9)},{service_activity_id:uid(9)},{author_id:'ai:'+uid(7)},{parent_actor_id:null},{created_at:'bad'},
      {parent_occurred_at:'bad'},{parent_disclosure:''},{body:null},{body:'a'.repeat(2001)},{body:'bad\u0000text'},{private_email:'not allowed'}])assert.equal(await member(setup({memberPatch})),null);
    for(const memberRows of [[],null,[memberRow(),memberRow()]])assert.equal(await member(setup({memberRows})),null);
    for(const change of [x=>x.abort.abort(),x=>x.setCurrent(false),x=>x.setAccount(false)])await assert.rejects(member(setup({onRead:change})),/TRANSLATION_UNAVAILABLE|Account changed/);
  });
  await test('App field, text and server registries agree on all bounded service/review fields and preserve reference-only transport',()=>{
    const h=setup(),appFields=loadSource(app+'lib/translation/memberTranslationField.ts'),server=loadSource(base+'contentFields.ts');
    for(const [kind,fields]of [['synthetic-service',h.syntheticServiceFields],['synthetic-service-review',['body']],['ai-service-member-review',['body']]])for(const field of fields){
      assert.ok(server.translationField(kind,field));const value=appFields.memberFieldInput({kind,id:uid(2),field,memberId:uid(1),parentId:uid(4),original:'Original',eligible:true},'ckb');
      assert.equal(value.kind,kind);assert.equal(value.field,field);
      assert.equal(appFields.memberFieldInput({...value,memberId:uid(1),eligible:true},'ckb'),null);
    }
    assert.equal(h.syntheticServiceFields.length,201);
  });
  await test('Actual route eligibility allows verified ordinary services or disclosed live AI services, never local/unpublished content',()=>{
    const file=app+'app/service-profile.tsx',{node,source}=variableInitializer(file,'serviceTranslation');
    const guard=patch=>evaluate('export const value='+node.getText(source),file,{globals:{authUserId:uid(1),usingLiveProviders:true,providerUsesLiveApi:true,
      isSyntheticProvider:true,provider:{id:'ai:'+uid(2),ownerId:uid(4),listingStatus:'active',verified:false},...patch}}).value.eligible;
    assert.equal(guard(),true);assert.equal(guard({usingLiveProviders:false}),false);assert.equal(guard({providerUsesLiveApi:false}),false);
    assert.equal(guard({isSyntheticProvider:false}),false);assert.equal(guard({provider:{listingStatus:'pending_payment'}}),false);
    assert.equal(guard({isSyntheticProvider:false,provider:{id:uid(2),ownerId:uid(4),listingStatus:'active',verified:true,translationSource:{id:uid(2),ownerId:uid(4)}}}),true);
  });
  await test('Route preserves raw request names, pricing, tags and review metadata with explicit AI dispatch',()=>{
    const text=fs.readFileSync(app+'app/service-profile.tsx','utf8');
    assert.match(text,/onSelect\(service.name\)/);assert.match(text,/\{service.price\}/);assert.match(text,/onSearch\(tag\)/);
    assert.match(text,/isSynthetic: review.isSynthetic === true/);assert.match(text,/serviceId: review.serviceId/);
    assert.match(text,/isSyntheticProvider=\{isSyntheticProvider\}/);assert.match(text,/liveReviews.includes\(review\)/);
    for(const file of ['SyntheticServiceTranslation.tsx','AiServiceMemberReviewTranslation.tsx'])assert.match(fs.readFileSync(app+'components/translation/'+file,'utf8'),/!consent\?\.granted/);
    assert.match(fs.readFileSync(app+'contexts/MemberTranslationContext.tsx','utf8'),/MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
  });
  const files=['lib/translation/syntheticServiceTranslationSource.ts','lib/translation/aiServiceMemberReviewSource.ts','lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts',
    'components/translation/SyntheticServiceTranslation.tsx','components/translation/AiServiceMemberReviewTranslation.tsx','components/translation/ServiceOfferingTranslation.tsx','components/translation/ServiceDurationText.tsx','app/service-profile.tsx'].map(p=>app+p);
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_SYNTHETIC_SERVICES_BINDINGS_PASS',passedGroups:results.length,results,
    sourceFiles:files.map(path=>({path,sha256:hash(path)})),testSha256:hash(__filename),activation:false,deployment:false,realMemberData:false,
    limits:['Actual source readers and route expressions with synthetic ports. Not hosted, complete-route or native acceptance.']};
  if(process.argv.includes('--write-receipt'))fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-synthetic-services-bindings-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({status:receipt.status,passedGroups:results.length}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
