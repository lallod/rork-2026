const fs = require('fs'), vm = require('vm'), assert = require('assert/strict');
const { ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/(tabs)/profile/index.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const branches = {};
function visit(node) {
  if (ts.isJsxExpression(node) && node.expression && ts.isBinaryExpression(node.expression)) {
    for (const tab of ['saved', 'liked']) if (node.expression.left.getText(source) === `activeTab === "${tab}"`) branches[tab] = node.expression.right.getText(source);
  }
  ts.forEachChild(node, visit);
}
visit(source);
const declarations = ['savedReadState', 'likedReadState', 'isSavedItemsLoading', 'savedEmptyTitle', 'savedEmptySubtitle'].map(name => {
  try { const x = variableInitializer(file, name); return `const ${name} = ${x.node.getText(x.source)};`; }
  catch (error) { if (name.endsWith('ReadState')) return ''; throw error; }
}).join('\n');
const compiled = Object.fromEntries(Object.entries(branches).map(([tab, branch]) => [tab, ts.transpileModule(declarations + '\nexports.tree=' + branch, {fileName:'collection.tsx', compilerOptions:{jsx:ts.JsxEmit.React, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}).outputText]));
function render(tab, {query = {}, live = true, loaded = 'current', items = [], localError = false, pageError = false, pageLoading = false, pageMore = false, synthetic = null} = {}) {
  const calls = [], q = {isError:false, isPending:false, isLoading:false, isFetching:false, ...query, refetch:() => calls.push(tab)};
  const context = {exports:{}, isLiveMode:live, dataSourceMode:live?'live':'local', activeTab:tab,
    likedSyntheticReadRequired:synthetic!==null, likedSyntheticIdsQuery:{isError:false,isPending:false,isFetching:false,...synthetic,refetch:()=>calls.push('synthetic')},
    savedItemsQuery:q, likedPostsQuery:q, loadedLikedScope:loaded, likedScope:'current', localPostLikesQuery:{isError:localError, isPending:false, isFetching:false, refetch:() => calls.push('local')},
    localEventsQuery:{}, localEventVisibilityStateQuery:{}, localEventReadError:false, visibleSavedItems:items, likedPosts:items,
    styles:{}, colors:{}, translationScope:'original-A', authUserId:'original-A', openSavedItem:() => calls.push('open'), canTranslateOwner:() => true,
    isSavedTranslationAccessible:() => true, isPostTranslationAccessible:() => true, isLoadingMoreLikedPosts:pageLoading, likedPaginationError:pageError, loadMoreLikedPosts:retry => calls.push(['next-page',retry]), hasMoreLikedPosts:pageMore, router:{push:() => calls.push('explore')}};
  for (const tag of ['View','Text','TouchableOpacity','AlertCircle','RefreshCw','Bookmark','Heart','Search','ProfileSavedRow','ProfileLikedRow']) context[tag] = tag;
  context.React = {createElement:(type, props, ...children) => ({type, props:props||{}, children:children.flat(Infinity)})};
  vm.runInNewContext(compiled[tab], context, {timeout:1000});
  const nodes=[];function walk(x) {if(x&&typeof x==='object'){nodes.push(x);x.children.forEach(walk);}}walk(context.exports.tree);
  return {nodes, calls, texts:nodes.filter(x=>x.type==='Text').flatMap(x=>x.children).join(' '), retry:nodes.find(x=>x.props.testID===`profile-${tab}-read-retry`)};
}
const tests=[];function check(name, run) {try {run();tests.push({name,status:'PASS'});}catch(error){tests.push({name,status:'FAIL',error:error.message});}}
check('liked: AI availability failure is not a successful empty list and retry preserves the ordinary page query',()=>{const r=render('liked',{synthetic:{isError:true},items:[{id:'cached',content:'Cached'}]});assert(r.nodes.some(n=>n.props.accessibilityRole==='alert'));assert(!r.texts.includes('Posts you like will appear here'));assert(!r.nodes.some(n=>n.type==='ProfileLikedRow'));r.retry.props.onPress();assert.deepEqual(r.calls,['synthetic']);});
check('liked: AI first check loads rather than claiming empty and its pending retry is disabled',()=>{const r=render('liked',{synthetic:{isPending:true}});assert(r.texts.includes('Loading liked posts'));assert(!r.texts.includes('Posts you like will appear here'));const busy=render('liked',{synthetic:{isError:true,isFetching:true}});assert(busy.retry.props.disabled);assert(busy.retry.props.accessibilityState.busy);});
for (const tab of ['saved','liked']) {
  const emptyText = tab==='saved'?'No saved items yet':'Posts you like will appear here';
  const row = tab==='saved'?'ProfileSavedRow':'ProfileLikedRow';
  check(`${tab}: failure is an alert and its retry refetches the corresponding query`,()=>{const r=render(tab,{query:{isError:true}});assert(r.nodes.some(n=>n.props.accessibilityRole==='alert'));assert(!r.texts.includes(emptyText));assert(r.retry&&!r.retry.props.disabled);r.retry.props.onPress();assert.deepEqual(r.calls,[tab]);});
  check(`${tab}: pending first read shows loading without empty-list instructions`,()=>{const r=render(tab,{query:{isPending:true,isLoading:true,isFetching:true}});assert(r.texts.includes(tab==='saved'?'Loading saved items':'Loading liked posts'));assert(!r.texts.includes(emptyText));assert(!r.nodes.some(n=>n.props.testID==='profile-empty-explore'));});
  check(`${tab}: failed refresh does not show cached items as successfully fetched`,()=>{const r=render(tab,{query:{isError:true},items:[{id:'old',entityId:'old',entityTitle:'Cached',content:'Cached'}]});assert(r.nodes.some(n=>n.props.accessibilityRole==='alert'));assert(!r.nodes.some(n=>n.type===row));});
  check(`${tab}: retry remains disabled and busy while fetching`,()=>{const r=render(tab,{query:{isError:true,isFetching:true}});assert(r.retry?.props.disabled);assert(r.retry.props.accessibilityState.busy);});
  check(`${tab}: successful populated and empty lists remain distinguishable`,()=>{const empty=render(tab);assert(empty.texts.includes(emptyText));assert(!empty.retry);const filled=render(tab,{items:[{id:'current',entityId:'current',entityTitle:'Current',content:'Current'}]});assert(filled.nodes.some(n=>n.type===row));assert(!filled.texts.includes(emptyText));});
  check(`${tab}: local successful list does not acquire live retry controls`,()=>{const r=render(tab,{live:false,items:[{id:'local',entityId:'local',entityTitle:'Local',content:'Local'}]});assert(r.nodes.some(n=>n.type===row));assert(!r.retry);});
}
check('liked: newly fetched scope waits for its matching applied items',()=>{const r=render('liked',{loaded:'previous'});assert(r.texts.includes('Loading liked posts'));assert(!r.texts.includes('Posts you like will appear here'));});
check('liked: existing local-storage error and local retry are preserved',()=>{const r=render('liked',{live:false,localError:true});assert(r.texts.includes('Could not load your reactions on this device.'));const retry=r.nodes.find(n=>n.props.testID==='profile-local-likes-retry');assert(retry);retry.props.onPress();assert.deepEqual(r.calls,['local']);assert(!r.retry);});
for (const items of [[],[{id:'cached',content:'Cached'}]]) check(`liked: subsequent-page failure remains visible with ${items.length} eligible cached rows`,()=>{const r=render('liked',{items,pageError:true});assert(r.texts.includes('Could not load posts'));assert(!r.texts.includes('All liked posts loaded'));assert(!r.texts.includes('Posts you like will appear here'));assert(r.nodes.some(n=>n.props.accessibilityRole==='alert'));const retry=r.nodes.find(n=>n.props.testID==='profile-liked-page-retry');assert(retry);retry.props.onPress();assert.deepEqual(r.calls,[['next-page',true]]);assert.equal(r.nodes.filter(n=>n.type==='ProfileLikedRow').length,items.length);assert(!r.retry);});
check('liked: next-page recovery remains loading when protected cached rows have expired',()=>{const r=render('liked',{pageLoading:true});assert(r.texts.includes('Loading more liked posts...'));assert(!r.texts.includes('Posts you like will appear here'));assert(!r.nodes.some(n=>n.props.testID==='profile-liked-page-retry'));});
check('liked: an unavailable first page with unread rows exposes continuation instead of a false empty list',()=>{const r=render('liked',{pageMore:true,synthetic:{isSuccess:true,data:[]}});assert(!r.texts.includes('Posts you like will appear here'));assert(!r.texts.includes('All liked posts loaded'));const next=r.nodes.find(n=>n.props.testID==='profile-liked-page-continue');assert(next&&!next.props.disabled);assert.equal(next.props.accessibilityRole,'button');next.props.onPress();assert.deepEqual(r.calls,[['next-page',undefined]]);});
check('liked: empty-page continuation is disabled and busy during a request',()=>{const r=render('liked',{pageMore:true,pageLoading:true});const next=r.nodes.find(n=>n.props.testID==='profile-liked-page-continue');assert(next?.props.disabled);assert(next.props.accessibilityState.busy);assert(r.texts.includes('Loading more liked posts...'));assert(!r.texts.includes('Posts you like will appear here'));});
check('liked: a failed empty-page continuation exposes only explicit retry',()=>{const r=render('liked',{pageMore:true,pageError:true});assert(!r.nodes.some(n=>n.props.testID==='profile-liked-page-continue'));assert(r.nodes.some(n=>n.props.testID==='profile-liked-page-retry'));assert(!r.texts.includes('Posts you like will appear here'));});
check('liked: populated, exhausted and local lists do not gain an empty-page continuation',()=>{for(const options of [{items:[{id:'available',content:'Visible'}],pageMore:true},{pageMore:false},{live:false,pageMore:true}]){const r=render('liked',options);assert(!r.nodes.some(n=>n.props.testID==='profile-liked-page-continue'));}});
const failed=tests.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({status:failed?'FAIL':'PASS',passed:tests.length-failed,failed,tests},null,2));if(failed)process.exitCode=1;
