const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const searchFile = app + 'app/search.tsx', swipeFile = app + 'app/(tabs)/swipe/index.tsx';
const cardFile = app + 'components/SwipeCard.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const plain = value => JSON.parse(JSON.stringify(value));
const parsed = ts.createSourceFile(searchFile, fs.readFileSync(searchFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = ['normalize', 'extractHashtags', 'stripHashtags', 'postPreview', 'getSearchResultScore', 'getResultTypeBoost', 'livePostToResult', 'postToResult', 'getPostHashtags', 'eventToResult'];
const routeCalls = [];
const mappers = evaluate(parsed.statements.filter(node => ts.isFunctionDeclaration(node) && functions.includes(node.name?.text))
  .map(node => 'export ' + node.getText(parsed)).join('\n'), searchFile, { globals: { router: { push: route => routeCalls.push(route) } } });
const post = { id: uid(10), authorId: uid(2), author: { name: 'Original Name', avatar: 'photo' },
  caption: '  A complete original caption for a searchable community post. #community  ', city: 'Stockholm', country: 'Sweden' };
const event = { id: uid(11), title: '  Original event title  ', description: 'Original event description',
  organizerId: uid(3), status: 'published', city: 'Berlin', date: 'Oct 18', price: 'EUR 25', cover: 'cover' };
const items = [mappers.livePostToResult(post), mappers.eventToResult(event, value => value, true)];
const results = [];
function check(name, run) { run(); results.push({ name, status: 'PASS' }); }
function jsxAttributes(file, tag) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), matches = [];
  const visit = node => { if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === tag)
    matches.push(Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(prop => [prop.name.getText(source), prop.initializer?.getText(source)])));
    ts.forEachChild(node, visit); }; visit(source); return matches;
}
check('Search binds the full raw post body to the post ID, never the shortened decorated preview', () => {
  assert.deepEqual(plain(items[0].translation), {kind:'post',id:post.id,field:'body',original:post.caption,ownerId:post.authorId,slot:'subtitle',prefix:'#community - Stockholm, Sweden - '});
  assert.equal(items[0].title,post.author.name); assert.equal(items[0].subtitle, '#community - Stockholm, Sweden - A complete original caption for a searchable community post.');
  const long = 'A'.repeat(110); assert.equal(mappers.livePostToResult({...post,caption:long}).translation.original,long);
  assert.ok(mappers.livePostToResult({...post,caption:long}).subtitle.endsWith('A'.repeat(86)+'...'));
});
check('Post translation changes only the caption preview, keeping hashtags, location and author separate', () => {
  assert.equal(mappers.postPreview(items[0].translation.prefix,'A translated caption #changed'),'#community - Stockholm, Sweden - A translated caption');
  assert.equal(items[0].title, 'Original Name'); assert.ok(items[0].searchableText.includes(post.caption));
});
check('Synthetic and local post previews have no ordinary translation reference', () => {
  assert.equal(mappers.livePostToResult({...post,isSynthetic:true}).translation,undefined);
  assert.equal(mappers.livePostToResult({...post,authorId:''}).translation,undefined);
  assert.equal(mappers.postToResult({id:post.id,userName:'Local',content:'Local content',hashtags:[]}).translation,undefined);
});
check('Published event preview uses raw title and event ID, not description, city, price or organizer', () => {
  assert.deepEqual(plain(items[1].translation),{kind:'event',id:event.id,field:'title',original:event.title,ownerId:event.organizerId,slot:'title',isSynthetic:false});
  assert.equal(items[1].subtitle,'Berlin - Oct 18 - EUR 25');
});
check('Local, unpublished and ownerless events remain original; synthetic events have an explicit separate dispatch flag', () => {
  for(const patch of [{status:'pending'},{status:'hidden'},{status:'reported'},{status:undefined},{organizerId:undefined}])
    assert.equal(mappers.eventToResult({...event,...patch},value=>value,true).translation,undefined);
  assert.equal(mappers.eventToResult(event,value=>value,false).translation,undefined);
  assert.equal(mappers.eventToResult({...event,id:'ai:'+event.id,isSynthetic:true},value=>value,true).translation.isSynthetic,true);
});
check('Navigation and search ranking still use original records', () => {
  items.forEach(item=>item.route()); assert.deepEqual(plain(routeCalls),[
    {pathname:'/post-detail',params:{postId:post.id}},{pathname:'/event-detail',params:{eventId:event.id}},
  ]);
  assert.ok(mappers.getSearchResultScore(items[1],'original')>mappers.getSearchResultScore(items[1],'translated'));
});
const initializer = variableInitializer(searchFile,'isSearchTranslationAccessible');
const base = {usingLiveData:true,translationAccount:{isCurrent:()=>true},isCurrentUserLoading:false,isCurrentUserError:false,
  authUserId:uid(1),liveCurrentUserId:uid(1),isSameLiveUserId:(a,b)=>!!a&&a===b,
  preferencesQuery:{isSuccess:true,isFetching:false},canShowLiveProfileId:()=>true,
  liveFeedQuery:{isSuccess:true,isFetching:false,data:[post]},liveEventsQuery:{isSuccess:true,isFetching:false,data:[event]}};
const guard = patch => evaluate('export const check = '+initializer.node.getText(initializer.source),searchFile,{globals:{...base,...patch}}).check;
check('Actual search access expression rejects wrong member, stale account and missing safety preferences', () => {
  for(const item of items){assert.equal(guard({})(item),true);
    for(const patch of [{usingLiveData:false},{translationAccount:{isCurrent:()=>false}},{isCurrentUserLoading:true},{isCurrentUserError:true},
      {authUserId:uid(90)},{preferencesQuery:{isSuccess:false}},{preferencesQuery:{isSuccess:true,isFetching:true}},{canShowLiveProfileId:()=>false}])
      assert.equal(guard(patch)(item),false);
  }
});
check('Actual search access rejects replaced, edited, synthetic and moved-author post results', () => {
  for(const patch of [{id:uid(99)},{caption:'Changed text'},{authorId:uid(99)},{isSynthetic:true}])
    assert.equal(guard({liveFeedQuery:{isSuccess:true,isFetching:false,data:[{...post,...patch}]}})(items[0]),false);
  for(const query of [{isSuccess:false},{isSuccess:true,isFetching:true,data:[post]},{isSuccess:true,data:[]}])
    assert.equal(guard({liveFeedQuery:query})(items[0]),false);
});
check('Actual search access rejects edited, hidden or moved-organizer event results and refetching', () => {
  for(const patch of [{id:uid(99)},{title:'Changed title'},{organizerId:uid(99)},{isSynthetic:true},{status:'hidden'}])
    assert.equal(guard({liveEventsQuery:{isSuccess:true,isFetching:false,data:[{...event,...patch}]}})(items[1]),false);
  for(const query of [{isSuccess:false},{isSuccess:true,isFetching:true,data:[event]},{isSuccess:true,data:[]}])
    assert.equal(guard({liveEventsQuery:query})(items[1]),false);
});
const searchBindings = jsxAttributes(searchFile,'SearchResultRow');
check('Changing the query/filter remounts the field; source-owner identity is part of its access key', () => {
  assert.equal(searchBindings.length,1);
  assert.equal(searchBindings[0].key,'{JSON.stringify([searchQuery, effectiveActiveFilter, item.id])}');
  const binding=jsxAttributes(searchFile,'MemberTranslationField')[0];
  assert.equal(binding.parentId,'{item.translation.ownerId}'); assert.equal(binding.original,'{item.translation.original}');
});
const topBinding = jsxAttributes(swipeFile,'SwipeCard').find(props=>props.translation);
const profile = {id:uid(20),bio:'Original biography'};
const swipeBase = {authUserId:uid(1),liveCurrentUserId:uid(1),isLiveMode:true,currentProfile:profile,
  swipeAccount:{isCurrent:()=>true},isSwiping:false,swipePending:{current:false},isCurrentUserLoading:false,isCurrentUserError:false,
  isSameLiveUserId:(a,b)=>!!a&&a===b,liveProfilesQuery:{isSuccess:true,isFetching:false,data:[profile]},
  preferencesQuery:{isSuccess:true,isFetching:false},filteredProfiles:[profile],currentIndex:0};
const swipeGuard = patch => evaluate('export const guard = ('+topBinding.translation.slice(1,-1)+');',swipeFile,{globals:{...swipeBase,...patch}}).guard;
check('Actual swipe access requires the current visible live record, matching member and settled safety reads', () => {
  assert.equal(swipeGuard({}).isAccessible(),true);
  for(const patch of [{authUserId:uid(99)},{swipeAccount:{isCurrent:()=>false}},{isSwiping:true},{swipePending:{current:true}},
    {isCurrentUserLoading:true},{isCurrentUserError:true},{liveProfilesQuery:{isSuccess:false}},
    {liveProfilesQuery:{isSuccess:true,isFetching:true}},{liveProfilesQuery:{isSuccess:true,isFetching:false,data:[]}},
    {preferencesQuery:{isSuccess:false}},{preferencesQuery:{isSuccess:true,isFetching:true}},
    {filteredProfiles:[]},{currentIndex:1}]) assert.equal(swipeGuard(patch).isAccessible(),false);
  assert.equal(swipeGuard({isLiveMode:false}).eligible,false);
  assert.equal(swipeGuard({currentProfile:{...profile,isSynthetic:true}}).eligible,false);
});
check('Only the top nonsynthetic swipe biography is eligible; background cards get no translation context', () => {
  assert.equal(jsxAttributes(swipeFile,'SwipeCard').filter(props=>props.translation).length,1);
  const binding=jsxAttributes(cardFile,'MemberTranslationField')[0];
  assert.equal(binding.kind,'"profile"');assert.equal(binding.field,'"bio"');assert.equal(binding.original,'{profile.bio}');
  const eligible=patch=>evaluate('export const value = ('+binding.eligible.slice(1,-1)+');',cardFile,{globals:{translation:{eligible:true},isTop:true,profile,...patch}}).value;
  assert.equal(eligible({}),true);assert.equal(eligible({isTop:false}),false);
  assert.equal(eligible({profile:{...profile,isSynthetic:true}}),false);assert.equal(eligible({translation:undefined}),false);
});
check('Card keeps the two-line bio limit, compact-height fallback and original full-profile/photo actions', () => {
  const source=fs.readFileSync(cardFile,'utf8');
  assert.match(source,/!compactDetails && <MemberTranslationField/);
  assert.match(source,/style=\{styles.bio\} numberOfLines=\{2\}>\{text\}/);
  assert.match(source,/pathname: "\/user-profile", params: \{ userId: profile.id, source: "swipe" \}/);
  assert.match(source,/onPress=\{\(\) => handlePhotoTap\("right"\)\}/);
});
const sources=[searchFile,swipeFile,cardFile,app+'components/translation/MemberTranslationField.tsx',app+'components/translation/MemberTranslationControls.tsx'];
const receipt={recordedAt:new Date().toISOString(),taskId:'B01',status:'LOCAL_PREVIEW_BINDINGS_PASS',passedGroups:results.length,results,
  sourceFiles:sources.map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')})),
  testSha256:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),activation:false,deployment:false,realMemberData:false,
  limits:['Actual mapping and route access expressions with synthetic data; not full authenticated routes or physical acceptance.',
    'Search post excerpts/event titles and top swipe bio only; event lists, other previews, synthetic records and other named B01 surfaces remain separate.']};
if(process.argv.includes('--write-receipt'))fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-preview-bindings-2026-10-18.json',JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
