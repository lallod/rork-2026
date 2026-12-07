const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {loadSource,variableInitializer}=require('./lib/isolated-source-test.cjs');
const base='rork-2026-main/expo/',audience=loadSource(base+'lib/feed/postAudience.ts');
const post='11800000-0000-4000-8000-000000000010',asset='11800000-0000-4000-8000-000000000020';
const ref=audience.protectedPostMediaReference(post,asset),element=(type,props,key)=>({type,props,key});
function compile(file,imports,globals={},source=fs.readFileSync(file,'utf8')){
 const module={exports:{}};const js=ts.transpileModule(source,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(js,{module,exports:module.exports,...globals,require(name){if(name==='react/jsx-runtime')return {jsx:element,jsxs:element};assert.ok(Object.hasOwn(imports,name),name);return imports[name];}},{filename:file});return module.exports;
}
test('Native restricted photo renders authenticated bytes with no disk cache and hides on revocation',()=>{
 let token='fixture-token';const Photo=compile(base+'components/PostImage.tsx',{
  react:{createElement:element},'react-native':{View:'View'},'expo-image':{Image:'Image'},'@/lib/feed/postAudience':audience,
  '@/lib/feed/usePostAccess':{usePostAccessIds:ids=>{assert.deepEqual(Array.from(ids),[post]);return{credential:()=>token};}},
  '@/lib/supabase/client':{postMediaEndpoint:(p,a)=>`https://fixture.invalid/resolve-post-media?postId=${p}&assetId=${a}`},
 }).default;
 let view=Photo({uri:ref});assert.equal(view.type,'Image');assert.equal(view.props.cachePolicy,'none');assert.equal(view.props.transition,0);
 assert.equal(view.props.source.headers.Authorization,'Bearer fixture-token');assert.ok(!view.props.source.uri.includes(token));
 token='';view=Photo({uri:ref});assert.equal(view.type,'View');assert.equal(view.props.source,undefined);
});
test('PostCard removes the entire restricted subtree, including open comments, until authorized',()=>{
 const file=base+'components/PostCard.tsx',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const wrapper=source.statements.find(ts.isExportAssignment).expression.arguments[0].getText(source);let allowed=false;
 const Card=compile(file,{}, {useAppAccess:()=>({authUserId:'A',dataSourceMode:'live'}),useAppData:()=>({currentUser:{id:'A'}}),
  usePostAccessIds:()=>({allowed:()=>allowed}),isRestrictedPost:audience.isRestrictedPost,PostCardContent:'Content'},'export default '+wrapper).default;
 const props={post:{id:post,source:'live',visibility:'followers',content:'Private caption'}};
 assert.equal(Card(props),null);allowed=true;assert.equal(Card(props).type,'Content');allowed=false;assert.equal(Card(props),null);
 assert.equal(Card({post:{...props.post,visibility:'public'}}).type,'Content');
});
test('Restricted share action seeds only a neutral message and ID, preserving public sharing',()=>{
 const file=base+'components/PostCard.tsx',{node,source}=variableInitializer(file,'handleShare');let captured;
 const run=visibility=>compile(file,{}, {useCallback:fn=>fn,isRestrictedPost:audience.isRestrictedPost,
  shareTarget:{id:'B',name:'B'},post:{id:post,visibility,userName:'Owner',media:'private-image',userAvatar:'avatar'},
  contentText:'Secret private text',openChat:value=>{captured=value;}},'export default '+node.getText(source)).default();
 run('followers');assert.equal(captured.sharedPostId,post);assert.equal(captured.sharedPostName,'Post');assert.equal(captured.sharedPostImage,undefined);
 assert.ok(!JSON.stringify(captured).includes('Secret'));assert.ok(!captured.draftMessage.includes('Owner'));
 run('public');assert.ok(captured.draftMessage.includes('Secret private text'));assert.equal(captured.sharedPostImage,'private-image');
});
test('Account-scoped feed/detail/filter keys cannot reuse a different member cache',()=>{
 const {queryKeys}=loadSource(base+'lib/api/queryKeys.ts');
 for(const fn of [id=>queryKeys.feed.account(id),id=>queryKeys.feed.detail(post,id),id=>queryKeys.feed.liveFiltered('same-filter',id)])assert.notDeepEqual(fn('A'),fn('B'));
});
function adminHarness(){
 let cursor=0,slots=[],deps=[],effects=[],cleanup=[],clock=0,serial=0,session={user:{id:'A'},access_token:'token-A'};
 const events=new Map(),listeners=[],timers=new Map(),revoked=[],fetches=[];let respond=async()=>new Response(new Blob(['jpg'],{type:'image/jpeg'}));
 const React={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{slots[i]=value;}];},
  useEffect(fn,next){const i=cursor++;if(!deps[i]||next.some((v,j)=>v!==deps[i][j])){cleanup[i]?.();effects.push(()=>{cleanup[i]=fn();});}deps[i]=next;}};
 const document={visibilityState:'visible',addEventListener:(key,fn)=>events.set(key,fn),removeEventListener:key=>events.delete(key)};
 const client={auth:{getSession:async()=>({data:{session},error:null}),onAuthStateChange:fn=>{listeners.push(fn);return{data:{subscription:{unsubscribe(){}}}};}}};
 const mod=compile('apps/web/app/admin/AdminPostImage.tsx',{react:React,'../../lib/supabase/client':{getSupabaseClient:()=>client}},
  {document,Date:{now:()=>clock},AbortController,URL:{createObjectURL:()=>`blob:local-${++serial}`,revokeObjectURL:url=>revoked.push(url)},
   process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.invalid'}},fetch:async(url,init)=>{fetches.push({url,init});return respond();},
   setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:clock+ms});return id;},clearTimeout:id=>timers.delete(id)});
 const render=()=>{cursor=0;const tree=mod.default({src:ref,alt:'Fixture'});effects.splice(0).forEach(fn=>fn());return tree;};
 return {render,revoked,fetches,reference:mod.adminPostMediaReference,
  async settle(){for(let i=0;i<12;i++)await new Promise(done=>setImmediate(done));},
  visibility(value){document.visibilityState=value;events.get('visibilitychange')?.();},
  auth(value){session=value;listeners.forEach(fn=>fn(value?'SIGNED_IN':'SIGNED_OUT',value));},
  response(fn){respond=fn;},advance(ms){clock+=ms;for(const [id,t]of [...timers])if(t.at<=clock){timers.delete(id);t.fn();}},
  close(){cleanup.forEach(fn=>fn?.());}};
}
test('Admin protected preview uses headers, releases its local blob on background and refetches on resume',async()=>{
 const f=adminHarness();assert.equal(f.render().type,'span');await f.settle();assert.equal(f.render().type,'img');
 assert.equal(f.fetches[0].init.headers.Authorization,'Bearer token-A');assert.equal(f.fetches[0].init.cache,'no-store');assert.ok(!f.fetches[0].url.includes('token-A'));
 f.visibility('hidden');assert.equal(f.render().type,'span');assert.equal(f.revoked.length,1);
 f.visibility('visible');assert.equal(f.render().type,'span');await f.settle();assert.equal(f.render().type,'img');assert.equal(f.fetches.length,2);f.close();
});
test('Admin logout during download discards late bytes',async()=>{
 const f=adminHarness();let release;f.response(()=>new Promise(done=>{release=done;}));f.render();await f.settle();f.auth(null);
 release(new Response(new Blob(['jpg'],{type:'image/jpeg'})));await f.settle();assert.equal(f.render().type,'span');f.close();
});
test('Admin preview expires if authorization renewal does not complete',async()=>{
 const f=adminHarness();f.render();await f.settle();assert.equal(f.render().type,'img');f.response(()=>new Promise(()=>{}));
 f.advance(20000);await f.settle();f.advance(10000);assert.equal(f.render().type,'span');assert.equal(f.revoked.length,1);f.close();
});
test('Restricted admin path must bind valid post/asset IDs; unrelated previews keep their original route',()=>{
 const f=adminHarness(),owner='11800000-0000-4000-8000-000000000001';
 assert.equal(f.reference('post-media',`${owner}/restricted-posts/${post}/${asset}.jpg`),ref);
 assert.equal(f.reference('post-media',`${owner}/restricted-posts/invalid.jpg`),'');assert.equal(f.reference('story-media',`${owner}/photo.jpg`),null);
});


test('Admin post list resolves post-only assets, preserves shared media, deduplicates and fails closed', async()=>{
const {evaluate}=require('./lib/isolated-source-test.cjs');
const adminSource=fs.readFileSync('apps/web/app/admin/page.tsx','utf8');
const start=adminSource.indexOf('  const contentOwnerById ='),end=adminSource.indexOf('  const enrichedQuestions =',start);assert(start>0&&end>start);
const part=adminSource.slice(start,end);
const post='11815600-0000-4000-8000-202612070011',asset='11815600-0000-4000-8000-202612070012',owner='40684b8a-e94a-4bfc-94c1-9501d48b98c3';
const protectedAsset={id:asset,bucket:'post-media',storage_path:owner+'/restricted-posts/'+post+'/'+asset+'.jpg',external_url:null};
async function scenario({preloaded=false,failed=false,empty=false}={}){
 const calls=[];const query={select(){return this},in(column,ids){calls.push({column,ids:Array.from(ids)});return Promise.resolve({data:failed?null:[protectedAsset],error:failed?{message:'controlled unavailable'}:null});}};
 const globals={client:{from(table){assert.equal(table,'media_assets');return query;}},contentMediaIds:preloaded?[asset,'story-asset']:['story-asset'],
 contentOwnerProfiles:{data:[{user_id:owner,display_name:'Fixture owner'}]},contentMediaRows:{data:[{id:'story-asset',bucket:'story-media',storage_path:'existing-story.jpg'},...(preloaded?[protectedAsset]:[])]},
 postMediaRows:{data:empty?[]:[{post_id:post,media_asset_id:asset},{post_id:post,media_asset_id:asset}]},rawPosts:empty?[]:[{id:post,author_id:owner}],rawStories:[{id:'story',author_id:owner,media_asset_id:'story-asset'}],rawEvents:[{id:'event',organizer_id:owner,cover_media_asset_id:'story-asset'}],
 stringValue:v=>typeof v==='string'?v:'',getAdminStoragePreviewUrl:async(_client,bucket,path,external)=>{if(bucket==='post-media'&&path===protectedAsset.storage_path)return 'kurd-love-post:'+post+'/'+asset;return external||((bucket&&path)?'fixture:'+bucket+'/'+path:null);}};
 const run=evaluate('export async function run(){'+part+'return {enrichedPosts,enrichedStories,enrichedEvents};}','admin-preview-slice.ts',{globals}).run;
 const result=JSON.parse(JSON.stringify(await run()));assert.equal(result.enrichedStories[0].preview_url,'fixture:story-media/existing-story.jpg');assert.equal(result.enrichedEvents[0].cover_image_url,'fixture:story-media/existing-story.jpg');
 if(!empty)assert.equal(result.enrichedPosts[0].preview_url,failed?null:'kurd-love-post:'+post+'/'+asset);
 if(preloaded||empty)assert.equal(calls.length,0);else{assert.equal(calls.length,1);assert.deepEqual(calls[0].ids,[asset]);}
 return {preloaded,failed,empty,status:'PASS'};
}
for(const config of [{},{preloaded:true},{failed:true},{empty:true}]) await scenario(config);
});
