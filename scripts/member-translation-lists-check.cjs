const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const basePath = 'rork-2026-main/expo/';
const eventsFile = basePath + 'app/events.tsx', postsFile = basePath + 'app/social-list.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const event = { id: uid(10), organizerId: uid(2), title: '  Original title  ', description: 'Full original description', status: 'published' };
const post = { id: uid(11), authorId: uid(3), caption: '  Full original caption  ' };
const results = [];
function check(name, run) { run(); results.push({ name, status: 'PASS' }); }
const isSameLiveUserId = (a,b) => Boolean(a) && a === b;
const isProfileHiddenOrBlocked = (id,hidden,blocked) => [...hidden,...blocked].includes(id);
const common = { authUserId: uid(1), liveCurrentUserId: uid(1), isCurrentUserLoading: false, isCurrentUserError: false,
  isSameLiveUserId, isProfileHiddenOrBlocked, translationPreferencesQuery: {isSuccess:true,isFetching:false,data:{hiddenProfileIds:[],blockedProfileIds:[]}} };
const eventBase = {...common,usingLiveEvents:true,eventsFocused:true,translationAccount:{isCurrent:()=>true},
  liveEventsQuery:{isSuccess:true,isFetching:false},filteredEvents:[event],sourceEvents:[event]};
const postBase = {...common,isLiveMode:true,mode:'posts',postsFocused:true,postsAccount:{isCurrent:()=>true},
  loadedPostsScope:'scope',postsScope:'scope',liveOwnerProfileId:post.authorId,liveOwnerPosts:[post],
  livePostsQuery:{isSuccess:true,isFetching:false},isLoadingMorePosts:false,postsPaginationError:false};
function extractedGuard(file,name,globals) {
  const {node,source}=variableInitializer(file,name);
  const expression=ts.isCallExpression(node)?node.arguments[0]:node;
  return patch=>evaluate('export const guard = '+expression.getText(source),file,{globals:{...globals,...patch}}).guard;
}
const eventGuard=extractedGuard(eventsFile,'isEventTranslationAccessible',eventBase);
const postGuard=extractedGuard(postsFile,'isPostTranslationAccessible',postBase);
check('Event list accepts the exact visible published source',()=>assert.equal(eventGuard({})(event),true));
check('RSVP clones do not break source identity when title, description and organizer are unchanged',()=>{
  const displayed={...event,isRsvp:true,attendees:8};
  assert.equal(eventGuard({filteredEvents:[displayed]})(displayed),true);
});
check('Event guard rejects offline/local mode, focus loss, obsolete account, wrong member and unread identity',()=>{
  for(const patch of [{usingLiveEvents:false},{eventsFocused:false},{translationAccount:{isCurrent:()=>false}},
    {authUserId:uid(99)},{isCurrentUserLoading:true},{isCurrentUserError:true}])assert.equal(eventGuard(patch)(event),false);
});
check('Event guard rejects loading/failed/refetching source and safety preferences',()=>{
  for(const key of ['liveEventsQuery','translationPreferencesQuery'])
    for(const query of [{isSuccess:false},{isSuccess:true,isFetching:true}])assert.equal(eventGuard({[key]:query})(event),false);
});
check('Event guard rejects hidden and blocked organizers',()=>{
  for(const key of ['hiddenProfileIds','blockedProfileIds']) assert.equal(eventGuard({translationPreferencesQuery:{isSuccess:true,isFetching:false,data:{[key]:[event.organizerId]}}})(event),false);
});
check('Event guard rejects removed/filtered cards and source edits, ownership changes or withdrawn publication',()=>{
  assert.equal(eventGuard({filteredEvents:[]})(event),false);assert.equal(eventGuard({sourceEvents:[]})(event),false);
  for(const patch of [{id:uid(99)},{title:'Edited'},{description:'Edited'},{organizerId:uid(99)},{status:'hidden'},{isSynthetic:true}])
    assert.equal(eventGuard({sourceEvents:[{...event,...patch}]})(event),false);
});
check('Synthetic, unpublished and ownerless event cards never gain ordinary member translation',()=>{
  for(const patch of [{isSynthetic:true},{status:'draft'},{status:undefined},{organizerId:undefined}]){
    const changed={...event,...patch};assert.equal(eventGuard({filteredEvents:[changed],sourceEvents:[changed]})(changed),false);
  }
});
check('Profile post list accepts the actual current accumulated-page record',()=>assert.equal(postGuard({})(post),true));
check('Profile post list rejects local content, synthetic content and same-ID objects outside loaded pages',()=>{
  assert.equal(postGuard({})( {...post} ),false);
  for(const changed of [{...post,isSynthetic:true},{id:post.id,userId:post.authorId,content:post.caption}])
    assert.equal(postGuard({liveOwnerPosts:[changed]})(changed),false);
});
check('Post guard rejects mode/focus/account changes, stale page scopes and member mismatch',()=>{
  for(const patch of [{isLiveMode:false},{mode:'followers'},{postsFocused:false},{postsAccount:{isCurrent:()=>false}},
    {loadedPostsScope:'previous'},{authUserId:uid(99)},{isCurrentUserLoading:true},{isCurrentUserError:true}])assert.equal(postGuard(patch)(post),false);
});
check('Post guard rejects refetching, pagination failure/in-flight pages and safety read failures',()=>{
  for(const patch of [{isLoadingMorePosts:true},{postsPaginationError:true},{livePostsQuery:{isSuccess:false}},
    {livePostsQuery:{isSuccess:true,isFetching:true}},{translationPreferencesQuery:{isSuccess:false}},
    {translationPreferencesQuery:{isSuccess:true,isFetching:true}}])assert.equal(postGuard(patch)(post),false);
});
check('Post guard rejects owner changes and hidden/blocked authors',()=>{
  assert.equal(postGuard({liveOwnerProfileId:uid(99)})(post),false);
  for(const key of ['hiddenProfileIds','blockedProfileIds'])assert.equal(postGuard({translationPreferencesQuery:{isSuccess:true,isFetching:false,data:{[key]:[post.authorId]}}})(post),false);
});
function queryEnabled(file) {
  const {node,source}=variableInitializer(file,'translationPreferencesQuery');
  const enabled=node.arguments[0].properties.find(property=>property.name.getText(source)==='enabled').initializer;
  return patch=>evaluate('export const enabled = '+enabled.getText(source),file,{globals:{...common,translationRuntime:{},usingLiveEvents:true,isLiveMode:true,
    mode:'posts',eventsFocused:true,postsFocused:true,isSupabaseAuthEnabled:()=>true,getApiBaseUrl:()=>'',...patch}}).enabled;
}
check('New safety preference queries are inert while runtime is disabled, including cached-account states',()=>{
  for(const file of [eventsFile,postsFile])assert.equal(queryEnabled(file)({translationRuntime:null}),false);
});
check('New queries require the supported backend, matching live member, visible route and healthy identity',()=>{
  for(const file of [eventsFile,postsFile]){
    const enabled=queryEnabled(file);assert.equal(enabled({}),true);
    for(const patch of [{isSupabaseAuthEnabled:()=>false},{getApiBaseUrl:()=> 'https://custom.invalid'},
      {authUserId:uid(99)},{isCurrentUserLoading:true},{isCurrentUserError:true},{eventsFocused:false,postsFocused:false},
      {usingLiveEvents:false,isLiveMode:false}])assert.equal(enabled(patch),false);
  }
  assert.equal(queryEnabled(postsFile)({mode:'following'}),false);
});
function attributes(file,tag){
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),matches=[];
  const visit=node=>{if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(source)===tag)
    matches.push(Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(prop=>[prop.name.getText(source),prop.initializer?.getText(source)])));
    ts.forEachChild(node,visit);};visit(source);return matches;
}
check('Both event card variants bind raw title/description to event ID and organizer; compact controls are outside buttons',()=>{
  const fields=attributes(eventsFile,'EventTranslationField');assert.equal(fields.length,4);
  assert.deepEqual(fields.map(field=>field.field),['"title"','"description"','"title"','"description"']);
  fields.forEach(field=>{assert.equal(field.kind,'"event"');assert.equal(field.id,'{item.id}');assert.equal(field.parentId,'{item.organizerId}');
    assert.equal(field.original,field.field==='"title"'?'{item.title}':'{item.description}');assert.ok(Object.hasOwn(field,'compact'));
    assert.equal(field.isSynthetic,'{item.isSynthetic}');});
});
check('Scope changes remount regular and featured fields without changing event IDs used by navigation/RSVP',()=>{
  assert.equal(attributes(eventsFile,'EventCard')[0].key,'{JSON.stringify([translationScope, item.id])}');
  assert.equal(attributes(eventsFile,'FeaturedEventCard')[0].key,'{JSON.stringify([translationScope, featuredEvent.id])}');
  const {node,source}=variableInitializer(eventsFile,'translationScope');
  assert.match(node.getText(source),/authUserId, dataSourceMode, liveEventsFiltersKey, searchQuery, eventsFocused/);
});
check('Profile post field binds full raw caption and author independently from metadata and navigation',()=>{
  const field=attributes(postsFile,'MemberTranslationField')[0];assert.equal(field.kind,'"post"');assert.equal(field.field,'"body"');
  assert.equal(field.id,'{post.id}');assert.equal(field.parentId,'{isLivePost ? post.authorId : undefined}');assert.equal(field.original,'{body}');
  assert.equal(field.eligible,'{translation.eligible && isLivePost && !post.isSynthetic}');
  assert.equal(attributes(postsFile,'PostRow')[0].key,'{JSON.stringify([postsScope, post.id])}');
  assert.match(fs.readFileSync(postsFile,'utf8'),/translate=\{false\} style=\{\[styles.postText[^\n]+numberOfLines=\{3\}>\{text\}/);
});
check('Existing feed/detail PostCard mappers already preserve raw captions and remain unchanged by this delivery',()=>{
  for(const file of ['app/(tabs)/(feed)/index.tsx','app/post-detail.tsx'])assert.match(fs.readFileSync(basePath+file,'utf8'),/translationBody:\s*post.caption/);
});
const sources=[eventsFile,postsFile,basePath+'components/translation/MemberTranslationField.tsx',basePath+'components/translation/MemberTranslationControls.tsx'];
const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_LIST_BINDINGS_PASS',passedGroups:results.length,results,
  sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')})),
  testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),activation:false,deployment:false,realMemberData:false,
  limits:['Actual component bindings, query enable expressions and route access guards evaluated with synthetic data.',
    'This is not full authenticated route, hosted provider or physical native acceptance. Other named B01 surfaces remain separate.']};
if(process.argv.includes('--write-receipt'))fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-list-bindings-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
