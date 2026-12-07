const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {evaluate,variableInitializer,ts}=require('./lib/isolated-source-test.cjs');
const profile='rork-2026-main/expo/app/(tabs)/profile/index.tsx',events='rork-2026-main/expo/app/my-events.tsx',social='rork-2026-main/expo/lib/api/social.ts';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const results=[];
async function check(name,run){await run();results.push({name,status:'PASS'});}
function expression(file,name,globals){const {node,source}=variableInitializer(file,name);return evaluate('export const value = '+(ts.isCallExpression(node)?node.arguments[0]:node).getText(source),file,{globals}).value;}
function declaration(file,name){const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);return source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(source);}
const same=(a,b)=>Boolean(a)&&a===b,hidden=(id,a,b)=>[...a,...b].includes(id),ok={isSuccess:true,isFetching:false};
const raw={id:uid(2),authorId:uid(1),caption:'  Complete original post, never a shortened preview.  ',liked:true};
const post={id:raw.id,content:raw.caption,sourcePost:raw};
const common={isLiveMode:true,profileFocused:true,translationAccount:{isCurrent:()=>true},isCurrentUserLoading:false,isCurrentUserError:false,
  authUserId:uid(1),liveCurrentUserId:uid(1),isSameLiveUserId:same,isProfileHiddenOrBlocked:hidden,
  translationPreferencesQuery:{...ok,data:{hiddenProfileIds:[],blockedProfileIds:[]}}};
function owner(patch={}){return expression(profile,'canTranslateOwner',{...common,...patch});}
const base={activeTab:'grid',ownAccount:{isCurrent:()=>true},likedAccount:{isCurrent:()=>true},loadedOwnScope:'own',ownScope:'own',loadedLikedScope:'liked',likedScope:'liked',
  liveOwnPostsQuery:ok,likedPostsQuery:ok,isLoadingMoreOwnPosts:false,isLoadingMoreLikedPosts:false,liveOwnPostsSource:[raw],liveLikedPosts:[raw],liveCurrentUserId:uid(1),isSameLiveUserId:same};
function postGuard(patch={}){return expression(profile,'isPostTranslationAccessible',{...base,canTranslateOwner:owner(),...patch});}
const event={id:uid(4),organizerId:uid(1),title:'Original event',status:'published'};
const eventBase={...common,translationRuntime:{},eventsFocused:true,liveEventsQuery:{...ok,data:[event]},ownedEvents:[event],
  eventRemoval:{isPending:()=>false,isRemoved:()=>false}};
const eventGuard=patch=>expression(events,'isEventTranslationAccessible',{...eventBase,...patch});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function main(){
  await check('Exact current grid and liked source records are accepted',()=>{assert.equal(postGuard()(post,'grid'),true);assert.equal(postGuard({activeTab:'liked'})(post,'liked'),true);});
  await check('Owner access requires matching live account, current scope, focus and successful safety read',()=>{
    for(const patch of [{isLiveMode:false},{profileFocused:false},{translationAccount:{isCurrent:()=>false}},{authUserId:uid(99)},
      {isCurrentUserLoading:true},{isCurrentUserError:true},{translationPreferencesQuery:{isSuccess:false}},
      {translationPreferencesQuery:{...ok,isFetching:true}}])assert.equal(owner(patch)(uid(1)),false);
    for(const key of ['hiddenProfileIds','blockedProfileIds'])assert.equal(owner({translationPreferencesQuery:{...ok,data:{[key]:[uid(1)]}}})(uid(1)),false);
    assert.equal(owner()(''),false);
  });
  await check('Grid/liked guards reject changed text, wrong IDs, synthetic and local previews',()=>{
    for(const changed of [{...post,content:'Edited'},{...post,id:uid(99)},{...post,sourcePost:{...raw,isSynthetic:true}},{...post,sourcePost:undefined}])
      assert.equal(postGuard()(changed,'grid'),false);
  });
  await check('Grid/liked guards reject stale page records, scope changes, fetching and obsolete operations',()=>{
    for(const tab of ['grid','liked']){
      const own=tab==='grid';
      for(const patch of [{activeTab:'saved'},{[own?'loadedOwnScope':'loadedLikedScope']:'old'},
        {[own?'ownAccount':'likedAccount']:{isCurrent:()=>false}},{[own?'liveOwnPostsQuery':'likedPostsQuery']:{isSuccess:false}},
        {[own?'liveOwnPostsQuery':'likedPostsQuery']:{...ok,isFetching:true}},{[own?'isLoadingMoreOwnPosts':'isLoadingMoreLikedPosts']:true},
        {[own?'liveOwnPostsSource':'liveLikedPosts']:[]},{canTranslateOwner:()=>false}])
        assert.equal(postGuard({activeTab:tab,...patch})(post,tab),false);
    }
    assert.equal(postGuard({liveCurrentUserId:uid(99)})(post,'grid'),false);
    const unliked={...raw,liked:false};assert.equal(postGuard({activeTab:'liked',liveLikedPosts:[unliked]})({...post,sourcePost:unliked},'liked'),false);
  });
  const saved={id:'post:'+raw.id,translationSource:{memberId:uid(1),ownerId:uid(1)}};
  const savedGuard=patch=>expression(profile,'isSavedTranslationAccessible',{activeTab:'saved',authUserId:uid(1),canTranslateOwner:owner(),savedItemsQuery:ok,visibleSavedItems:[saved],...patch});
  await check('Saved sources require exact visible record, reader identity, active tab and current data',()=>{
    assert.equal(savedGuard()(saved),true);
    for(const patch of [{activeTab:'grid'},{authUserId:uid(99)},{canTranslateOwner:()=>false},{savedItemsQuery:{isSuccess:false}},
      {savedItemsQuery:{...ok,isFetching:true}},{visibleSavedItems:[]}])assert.equal(savedGuard(patch)(saved),false);
    assert.equal(savedGuard()({...saved}),false);assert.equal(savedGuard()({id:'synthetic'}),false);
  });
  await check('My Events accepts only actual published events owned by the current member',()=>{
    assert.equal(eventGuard()(event),true);assert.equal(eventGuard()({...event}),false);
    for(const patch of [{isSynthetic:true},{status:'pending'},{status:'hidden'},{organizerId:uid(99)}]){
      const changed={...event,...patch};assert.equal(eventGuard({ownedEvents:[changed],liveEventsQuery:{...ok,data:[changed]}})(changed),false);
    }
  });
  await check('My Events stops on removal, pending deletion, focus/account changes and unconfirmed source',()=>{
    for(const patch of [{translationRuntime:null},{isLiveMode:false},{eventsFocused:false},{translationAccount:{isCurrent:()=>false}},
      {authUserId:uid(99)},{isCurrentUserLoading:true},{isCurrentUserError:true},{liveEventsQuery:{isSuccess:false}},
      {liveEventsQuery:{...ok,isFetching:true}},{ownedEvents:[]},{eventRemoval:{isPending:()=>true,isRemoved:()=>false}},
      {eventRemoval:{isPending:()=>false,isRemoved:()=>true}}])assert.equal(eventGuard(patch)(event),false);
  });
  await check('Translation-off performs no additional safety preference query',()=>{
    const {node,source}=variableInitializer(profile,'translationPreferencesQuery');
    const enabled=node.arguments[0].properties.find(p=>p.name.getText(source)==='enabled').initializer.getText(source);
    const get=patch=>evaluate('export const enabled = '+enabled,profile,{globals:{...common,translationRuntime:{},isSupabaseAuthEnabled:()=>true,getApiBaseUrl:()=>'',...patch}}).enabled;
    assert.equal(get({}),true);
    for(const patch of [{translationRuntime:null},{isLiveMode:false},{profileFocused:false},{authUserId:uid(99)},
      {isCurrentUserLoading:true},{isCurrentUserError:true},{isSupabaseAuthEnabled:()=>false},{getApiBaseUrl:()=> 'https://unsupported.invalid'}])assert.equal(get(patch),false);
  });
  for(const tab of ['grid','liked']){
    const own=tab==='grid',name=own?'loadMoreOwnPosts':'loadMoreLikedPosts';
    function paging(patch={}){
      const state={rows:[raw],more:true,busy:false,current:true,calls:0},attempt={current:null};let resolve;
      const promise=new Promise(r=>{resolve=r});
      const globals={...base,isLiveMode:true,profileFocused:true,activeTab:tab,PROFILE_FEED_PAGE_SIZE:20,hasMoreLikedPosts:true,hasMoreOwnPosts:true,
        [own?'ownAttempt':'likedAttempt']:attempt,[own?'ownAccount':'likedAccount']:{isCurrent:()=>state.current},
        [own?'setLiveOwnPostsSource':'setLiveLikedPosts']:f=>{state.rows=f(state.rows)},
        [own?'setIsLoadingMoreOwnPosts':'setIsLoadingMoreLikedPosts']:v=>{state.busy=v},
        [own?'setHasMoreOwnPosts':'setHasMoreLikedPosts']:v=>{state.more=v},
        fetchLiveFeedPosts:options=>{state.calls++;state.options=options;return promise},...patch};
      return{state,attempt,resolve,run:expression(profile,name,globals)};
    }
    await check(tab+' paging deduplicates synchronous scroll calls and merges only current rows',async()=>{
      const p=paging();p.run();p.run();assert.equal(p.state.calls,1);assert.equal(p.state.options.offset,1);
      p.resolve([raw,{...raw,id:uid(10)}]);await tick();assert.equal(p.state.rows.length,2);assert.equal(p.state.busy,false);assert.equal(p.state.more,false);
    });
    await check(tab+' delayed paging cannot write after account, tab, focus or first-page scope is invalidated',async()=>{
      const p=paging();p.run();p.state.current=false;p.resolve([{...raw,id:uid(10)}]);await tick();assert.equal(p.state.rows.length,1);assert.equal(p.state.more,true);
      const q=paging();q.run();q.attempt.current={};q.resolve([{...raw,id:uid(11)}]);await tick();assert.equal(q.state.rows.length,1);
    });
    await check(tab+' paging cannot begin for blurred/stale/refetching contexts',()=>{
      for(const patch of [{profileFocused:false},{activeTab:'saved'},{[own?'loadedOwnScope':'loadedLikedScope']:'old'},
        {[own?'liveOwnPostsQuery':'likedPostsQuery']:{...ok,isFetching:true}}]){const p=paging(patch);p.run();assert.equal(p.state.calls,0);}
    });
  }
  const selects=[];const fullBody='  '+('Complete sentence. '.repeat(10))+'  ';
  const tables={saved_items:[['post',uid(2)],['event',uid(4)],['profile',uid(3)],['service',uid(5)],['service',uid(6)],['question',uid(8)]].map(([item_type,item_id])=>({item_type,item_id,created_at:'2026-10-18T10:00:00Z'})),
    profiles:[{user_id:uid(3),display_name:'Original name',bio:'  Original biography  '}],posts:[{id:uid(2),body:fullBody,author_id:uid(3)}],
    events:[{id:uid(4),title:'  Original event  ',organizer_id:uid(3),city:'Stockholm',country:'Sweden'}],
    service_providers:[{id:uid(6),business_name:'Original business',category:'Events',city:'Stockholm'}],
    services:[{id:uid(5),provider_id:uid(6),title:'  Original service  ',price_label:'EUR 25',location_label:'Stockholm',provider:{id:uid(6),owner_id:uid(3),status:'approved',deleted_at:null}}],
    questions:[{id:uid(8),title:'Question title',body:'Question body'}]};
  async function savedRows(){
    const supabase={from(table){const q={then(resolve){return Promise.resolve({data:tables[table],error:null}).then(resolve)}};
      for(const method of ['select','eq','not','gte','is','in','order','limit'])q[method]=(...args)=>{if(method==='select')selects.push([table,args[0]]);return q};return q;},
      rpc:async()=>({data:[{item:{id:'synthetic',entityType:'post',entityId:uid(7),createdAt:'2026-10-18T10:00:00Z',entityTitle:'AI test'}}],error:null})};
    const fetch=evaluate(declaration(social,'fetchLiveSavedItems'),social,{globals:{supabase,isSupabaseAuthEnabled:()=>true,getSupabaseSocialUserId:async()=>uid(1),SAVED_ITEM_LIMIT:100}}).fetchLiveSavedItems;
    return fetch(uid(1));
  }
  await check('Saved post mapper preserves exact full original separately from the 80-character display',async()=>{
    const row=(await savedRows()).find(r=>r.entityType==='post'&&r.id!=='synthetic');assert.equal(row.entityTitle,fullBody.slice(0,80));
    assert.equal(row.translationSource.original,fullBody);assert.equal(row.translationSource.memberId,uid(1));assert.equal(row.translationSource.ownerId,uid(3));
  });
  await check('Saved event, profile bio and service title retain distinct IDs, fields, parents and slots',async()=>{
    const rows=await savedRows(),service=rows.find(r=>r.id==='service:'+uid(5)),bio=rows.find(r=>r.entityType==='profile'),eventRow=rows.find(r=>r.entityType==='event');
    assert.equal(service.entityId,uid(6));assert.equal(service.translationSource.id,uid(5));assert.equal(service.translationSource.parentId,uid(6));
    assert.equal(service.entityMeta,'EUR 25 · Stockholm');assert.equal(service.translationSource.original,'  Original service  ');
    assert.equal(bio.entityTitle,'Original name');assert.equal(bio.translationSource.field,'bio');assert.equal(bio.translationSource.slot,'meta');
    assert.equal(eventRow.translationSource.field,'title');assert.equal(eventRow.translationSource.parentId,uid(3));assert.equal(eventRow.entityMeta,'Stockholm, Sweden');
    assert.ok(selects.some(([table,select])=>table==='events'&&select.includes('organizer_id')));
  });
  await check('Business names, Q&A and synthetic saved rows gain no ordinary member field',async()=>{
    const rows=await savedRows();for(const id of ['service:'+uid(6),'question:'+uid(8),'synthetic'])assert.equal(rows.find(r=>r.id===id).translationSource,undefined);
  });
  await check('Saved service requires its actual approved undeleted provider owner',async()=>{
    const original=tables.services[0].provider;
    for(const change of [{id:uid(99)},{owner_id:null},{status:'hidden'},{deleted_at:'2026-10-18'}]){
      tables.services[0].provider={...original,...change};assert.equal((await savedRows()).find(r=>r.id==='service:'+uid(5)).translationSource,undefined);
    }tables.services[0].provider=original;
  });
  await check('Saved raw words that collide with UI labels remain originals; system fallbacks are marked separately',async()=>{
    tables.profiles[0].display_name='Student';tables.profiles[0].bio='Profile';tables.events[0].city='Post';tables.events[0].country='';
    tables.services[0].title='Service';const rows=await savedRows();
    for(const type of ['profile','event']){const row=rows.find(r=>r.entityType===type);assert.equal(row.entityTitleIsOriginal,true);assert.equal(row.entityMetaIsOriginal,true);}
    assert.equal(rows.find(r=>r.entityType==='post'&&r.id!=='synthetic').entityMetaIsOriginal,false);
    assert.equal(rows.find(r=>r.id==='service:'+uid(5)).entityTitleIsOriginal,true);
    const source=ts.createSourceFile(profile,declaration(profile,'ProfileSavedRow'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),flags=[];
    const visit=node=>{if(ts.isJsxAttribute(node)&&node.name.text==='translate')flags.push(node.initializer.expression.getText(source));ts.forEachChild(node,visit);};visit(source);
    assert.equal(flags.length,4);
    assert.equal(flags.filter(flag=>flag==='false').length,2);
    for(const row of rows.filter(r=>['profile','event'].includes(r.entityType)))for(const flag of flags)
      assert.equal(evaluate('export const translated = '+flag,profile,{globals:{item:row,source:row.translationSource}}).translated,false);
  });
  await check('Real component bindings preserve stored text and fixed grid dimensions',()=>{
    const card=declaration(events,'MyEventCard'),grid=declaration(profile,'ProfileGridPost'),liked=declaration(profile,'ProfileLikedRow'),saved=declaration(profile,'ProfileSavedRow');
    assert.match(card,/field="title" original=\{event.title\}/);assert.match(liked,/field="body" original=\{post.content\}/);
    assert.match(grid,/width: size, height: size/);assert.match(grid,/visible=\{previewOpen && canPreview\}/);assert.match(grid,/if \(!canPreview\) setPreviewOpen\(false\)/);
    assert.match(saved,/displayText=\{source.slot === "title" \? item.entityTitle : item.entityMeta\}/);
    assert.match(fs.readFileSync(profile,'utf8'),/sourcePost: post/);
  });
  const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_PROFILE_BINDINGS_PASS',passedGroups:results.length,results,
    sourceFiles:[profile,events,social].map(path=>({path,sha256:crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')})),
    testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),activation:false,deployment:false,realMemberData:false,
    limits:['Actual source mappers, route guards and pagination callbacks executed with synthetic data, not a full authenticated route or live PostgREST acceptance.',
      'Saved service relation is schema-backed but still requires hosted acceptance. Synthetic/Q&A remain separate B01 surfaces.']};
  if(process.argv.includes('--write-receipt'))fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-profile-bindings-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt,null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1});
