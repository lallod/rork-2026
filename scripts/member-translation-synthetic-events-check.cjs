const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', file = app + 'lib/translation/syntheticEventTranslationSource.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`, plain = v => JSON.parse(JSON.stringify(v));
const results = [], hash = path => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const activity = () => ({ id:'ai:'+uid(2), activityType:'event', parentId:null, isSynthetic:true,
  title:'  Exact event title  ', description:'  Exact event description  ', occurredAt:'2026-10-18T10:00:00Z',
  syntheticDisclosure:'Disclosed AI test', actor:{id:uid(3),isSynthetic:true} });
async function check(name, run) { await run(); results.push({name,status:'PASS'}); }
function setup(options={}) {
  const calls=[], abort=new AbortController(); let current=true, accountCurrent=true;
  const source=loadSource(file,{imports:{'@/lib/api/publicationAccount':{async withPublicationAccount(member,run) {
    calls.push({account:member});return run({assertCurrent(){if(!accountCurrent)throw Error('Account changed');},client:{rpc(name,args){
      calls.push({rpc:name,args});return{async abortSignal(signal){
        assert.equal(signal,abort.signal);options.onRead?.({name,abort,setCurrent:v=>current=v,setAccount:v=>accountCurrent=v});
        const row={...activity(),...options.patch};
        const data=name==='beta_synthetic_public_activities'?(Object.hasOwn(options,'rows')?options.rows:[{activity:row}])
          :name==='beta_synthetic_activity_engagement'?(Object.hasOwn(options,'engagement')?options.engagement:[{activity_id:uid(2),hidden:false}])
          :Object.hasOwn(options,'shares')?options.shares:[{type:'event',id:uid(2),routeId:'ai:'+uid(2),isSynthetic:true,
            title:Array.from('AI test: '+row.title).slice(0,300).join('')}];
        return{data,error:options.error??null};
      }};
    }}});
  }}}});
  return {...source,calls,abort,run:(field='title',mode='display',id='ai:'+uid(2),member=uid(1))=>
    source.readSyntheticEventTranslationSource(id,field,member,mode,abort.signal,()=>current)};
}
function expression(path,name,globals) {
  const {node,source}=variableInitializer(path,name);
  return evaluate('export const value='+node.getText(source),path,{globals:{useCallback:fn=>fn,...globals}}).value;
}
function attributes(path,tag) {
  const source=ts.createSourceFile(path,fs.readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),out=[];
  function walk(n){if((ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n))&&n.tagName.getText(source)===tag)
    out.push(Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(p=>[p.name.getText(source),p.initializer?.getText(source)])));
    ts.forEachChild(n,walk);}walk(source);return out;
}
async function main() {
  await check('Display, saved and shared titles bind distinct exact projections to the same full source',async()=>{
    for(const mode of ['display','saved','shared'])for(const field of mode==='display'?['title','description']:['title']){
      const h=setup(),row=await h.run(field,mode);assert.equal(row.original,activity()[field]);assert.equal(row.kind,'synthetic-event');
      assert.equal(row.ownerId,uid(3));assert.equal(row.preview,mode==='shared'?'AI test: '+row.original:mode==='saved'||field==='description'?row.original:'AI test \u00b7 '+row.original);
      assert.deepEqual(plain(h.calls[1]),{rpc:'beta_synthetic_public_activities',args:{activity_type_value:'event',activity_id_value:uid(2),parent_activity_id_value:null,result_limit:1}});
      assert.equal(h.calls[0].account,uid(1));assert.equal(h.calls.length,mode==='shared'?4:3);
    }
  });
  await check('Invalid/local/ordinary IDs, foreign fields and description previews make no source requests',async()=>{
    for(const args of [['city'],['price'],['title','unknown'],['description','shared'],['description','saved'],['title','display',uid(2)],
      ['title','display','local-event'],['title','display','ai:ai:'+uid(2)],['title','display','ai:'+uid(2),'local-member']]){
      const h=setup();assert.equal(await h.run(...args),null);assert.equal(h.calls.length,0);
    }
  });
  await check('ID, root/type, actor, disclosure, timestamp and text validation fail closed',async()=>{
    for(const patch of [{id:uid(2)},{activityType:'post'},{parentId:'ai:'+uid(9)},{parentId:undefined},{isSynthetic:false},
      {actor:{id:uid(3),isSynthetic:false}},{actor:{id:'ai:'+uid(3),isSynthetic:true}},{syntheticDisclosure:''},{occurredAt:'bad'},
      {title:''},{title:null},{title:'x'.repeat(2001)},{title:'bad\u0000text'}])assert.equal(await setup({patch}).run(),null);
    for(const rows of [[],null,[null],[{}],[{activity:activity()},{activity:activity()}]])assert.equal(await setup({rows}).run(),null);
    assert.equal(await setup({error:{message:'Synthetic denial'}}).run(),null);
  });
  await check('Hidden, missing, duplicated and malformed engagement cannot authorize an event',async()=>{
    for(const engagement of [[],null,[{activity_id:uid(2),hidden:true}],[{activity_id:uid(9),hidden:false}],
      [{activity_id:uid(2),hidden:'false'}],[{activity_id:uid(2),hidden:false},{activity_id:uid(2),hidden:false}]])
      assert.equal(await setup({engagement}).run(),null);
  });
  await check('Shared previews require the current exact route/type/title and disclosed AI projection',async()=>{
    const good={type:'event',id:uid(2),routeId:'ai:'+uid(2),isSynthetic:true,title:'AI test: '+activity().title};
    for(const patch of [{type:'post'},{id:uid(9)},{routeId:uid(2)},{isSynthetic:false},{title:'Old title'},{title:activity().title}])
      assert.equal(await setup({shares:[{...good,...patch}]}).run('title','shared'),null);
    for(const shares of [[],null,[good,good]])assert.equal(await setup({shares}).run('title','shared'),null);
  });
  await check('PostgreSQL code-point truncation retains full raw emoji titles in both preview modes',async()=>{
    const title='\ud83d\ude00'.repeat(310),h=setup({patch:{title}});
    const shared=await h.run('title','shared'),saved=await h.run('title','saved');
    assert.equal(Array.from(shared.preview).length,300);assert.equal(Array.from(saved.preview).length,180);
    assert.equal(shared.original,title);assert.equal(saved.original,title);assert.ok(!shared.preview.endsWith('\ud83d'));
  });
  await check('Every RPC boundary rechecks abort, current account and current route access',async()=>{
    for(const stage of [1,2,3])for(const change of [h=>h.abort.abort(),h=>h.setCurrent(false),h=>h.setAccount(false)]){
      let reads=0;await assert.rejects(setup({onRead:h=>{if(++reads===stage)change(h);}}).run('title','shared'),/TRANSLATION_UNAVAILABLE|Account changed/);
    }
    const h=setup();h.abort.abort();assert.equal(await h.run(),null);assert.equal(h.calls.length,0);
  });
  await check('Matching binds exact text, member, owner, field, preview mode, kind and route',async()=>{
    const h=setup(),row=await h.run(),args=['ai:'+uid(2),'title',uid(1),row.preview,'display',uid(3)];
    assert.equal(h.matchesSyntheticEvent(row,...args),true);
    for(const [index,value]of [[0,'ai:'+uid(9)],[1,'description'],[2,uid(9)],[3,row.original],[4,'saved'],[5,uid(9)]]){
      const changed=[...args];changed[index]=value;assert.equal(h.matchesSyntheticEvent(row,...changed),false);
    }
    for(const patch of [{kind:'event'},{original:'Changed source'},{routeId:'ai:'+uid(9)},{field:'description'},{memberId:uid(9)}])
      assert.equal(h.matchesSyntheticEvent({...row,...patch},...args),false);
  });
  await check('Only two synthetic-event fields with resolved actor context can enter the transport',()=>{
    const {memberFieldInput}=loadSource(app+'lib/translation/memberTranslationField.ts');
    for(const field of ['title','description']){
      const source={kind:'synthetic-event',id:uid(2),parentId:uid(3),field,original:'Original',memberId:uid(1),eligible:true};
      assert.equal(memberFieldInput(source,'ckb').kind,'synthetic-event');
      for(const patch of [{field:'city'},{field:'price'},{parentId:undefined},{parentId:'ai:'+uid(3)},{id:'ai:'+uid(2)},{eligible:false}])
        assert.equal(memberFieldInput({...source,...patch},'ckb'),null);
    }
  });
  const event={id:'ai:'+uid(2),organizerId:uid(3),title:'AI test \u00b7 '+activity().title,description:activity().description,isSynthetic:true,status:'published'};
  const ok={isSuccess:true,isFetching:false},account={isCurrent:()=>true};
  const base={usingLiveEvents:true,eventsFocused:true,translationAccount:account,isCurrentUserLoading:false,isCurrentUserError:false,
    authUserId:uid(1),liveCurrentUserId:uid(1),isSameLiveUserId:(a,b)=>a===b,liveEventsQuery:ok,translationPreferencesQuery:ok,
    isProfileHiddenOrBlocked:(id,hidden,blocked)=>[...hidden,...blocked].includes(id),filteredEvents:[event],sourceEvents:[event]};
  const guard=patch=>expression(app+'app/events.tsx','isEventTranslationAccessible',{...base,...patch});
  await check('Actual list guard binds synthetic identity, exact loaded fields and visible filtered object',()=>{
    assert.equal(guard()(event,true),true);assert.equal(guard()(event),false);assert.equal(guard()({...event},true),false);
    for(const patch of [{usingLiveEvents:false},{eventsFocused:false},{translationAccount:{isCurrent:()=>false}},{authUserId:uid(9)},
      {isCurrentUserError:true},{liveEventsQuery:{...ok,isFetching:true}},{translationPreferencesQuery:{...ok,data:{hiddenProfileIds:[uid(3)]}}},
      {filteredEvents:[]},{sourceEvents:[{...event,title:'Changed'}]},{sourceEvents:[{...event,isSynthetic:false}]}])assert.equal(guard(patch)(event,true),false);
  });
  await check('Actual card/detail/search bindings dispatch AI records and preserve source owner and fields',()=>{
    for(const path of ['app/events.tsx','app/event-detail.tsx']){
      const fields=attributes(app+path,'EventTranslationField');assert.equal(fields.length,path.includes('detail')?2:4);
      fields.forEach(row=>{assert.ok(row.isSynthetic);assert.ok(row.parentId);assert.ok(['"title"','"description"'].includes(row.field));});
    }
    assert.equal(attributes(app+'app/search.tsx','EventTranslationField')[0].isSynthetic,'{item.translation.isSynthetic}');
    assert.match(fs.readFileSync(app+'components/translation/SyntheticEventTranslation.tsx','utf8'),/props.isSynthetic \? <SyntheticEventTranslation/);
  });
  await check('Actual saved guard requires focused same-account visible saved state before canonical owner checks',()=>{
    const saved={entityType:'event',entityId:event.id},common={isLiveMode:true,profileFocused:true,translationAccount:account,
      isCurrentUserLoading:false,isCurrentUserError:false,authUserId:uid(1),liveCurrentUserId:uid(1),isSameLiveUserId:(a,b)=>a===b,
      translationPreferencesQuery:ok,activeTab:'saved',savedItemsQuery:ok,visibleSavedItems:[saved]};
    const run=patch=>expression(app+'app/(tabs)/profile/index.tsx','isSavedTranslationAccessible',{...common,...patch})(saved);
    assert.equal(run(),true);
    for(const patch of [{profileFocused:false},{authUserId:uid(9)},{activeTab:'grid'},{visibleSavedItems:[]},
      {translationPreferencesQuery:{...ok,isFetching:true}},{savedItemsQuery:{...ok,isFetching:true}},{translationAccount:{isCurrent:()=>false}}])assert.equal(run(patch),false);
    const binding=attributes(app+'app/(tabs)/profile/index.tsx','SyntheticEventTranslation')[0];
    assert.equal(binding.isOwnerAccessible,'{isOwnerAccessible}');assert.equal(binding.previewMode,'"saved"');
    assert.equal(attributes(app+'app/(tabs)/profile/index.tsx','ProfileSavedRow')[0].isOwnerAccessible,'{canTranslateOwner}');
  });
  await check('Shared event modes, consent-only sources, original actions and default-off flags remain explicit',()=>{
    const wrapper=fs.readFileSync(app+'components/translation/SyntheticEventTranslation.tsx','utf8');
    assert.match(wrapper,/!consent\?\.granted/);assert.match(wrapper,/staleTime: 0, gcTime: 0, retry: false/);
    assert.match(wrapper,/props.isOwnerAccessible\(row.ownerId\)/);assert.match(wrapper,/t\("AI test"\)/);
    assert.match(fs.readFileSync(app+'components/translation/SharedMemberTranslation.tsx','utf8'),/props.previewMode === "exact" \? "display" : "shared"/);
    assert.match(fs.readFileSync(app+'app/events.tsx','utf8'),/onToggleRsvp\(item.id\)/);
    assert.match(fs.readFileSync(app+'contexts/MemberTranslationContext.tsx','utf8'),/MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app+'app/settings-detail.tsx','utf8'),/COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const paths=[file,...['components/translation/SyntheticEventTranslation.tsx','components/translation/SharedMemberTranslation.tsx',
    'lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts','app/events.tsx','app/event-detail.tsx','app/search.tsx','app/(tabs)/profile/index.tsx'].map(p=>app+p)];
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_SYNTHETIC_EVENTS_BINDINGS_PASS',passedGroups:results.length,results,
    sourceFiles:paths.map(path=>({path,sha256:hash(path)})),testSha256:hash(__filename),activation:false,deployment:false,realMemberData:false,
    limits:['Actual readers, dispatch and route expressions with synthetic ports. Not full-route, hosted or native acceptance.']};
  if(process.argv.includes('--write-receipt'))fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-synthetic-events-bindings-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({status:receipt.status,passedGroups:results.length}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
