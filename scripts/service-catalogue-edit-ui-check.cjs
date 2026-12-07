const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {evaluate,loadSource,ts}=require('./lib/isolated-source-test.cjs');
const root='rork-2026-main/expo/',file=root+'app/edit-service-catalogue.tsx';
const id=n=>'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),A=id(1),P=id(3),O=id(5),time='2026-11-04T00:00:00Z';
const initial={id:P,ownerId:A,serviceId:id(4),category:'food',subcategories:['Catering'],offerings:[{id:O,name:'Original offer',price:'100 NOK',duration:'30 min'}],revision:{provider:time,service:time,offerings:{[O]:time}}};
const categories=[{id:'food',label:'Food',subcategories:['Catering','Bakery']},{id:'wellness',label:'Wellness',subcategories:['Massage']}];
const {queryKeys}=loadSource(root+'lib/api/queryKeys.ts');
const basics=loadSource(root+'lib/api/serviceEditing.ts',{imports:{'./publicationAccount':{}}});
const api=loadSource(root+'lib/api/serviceCatalogueEditing.ts',{imports:{'./publicationAccount':{},'./serviceEditing':basics}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(yes=>resolve=yes);return{promise,resolve};}
const results=[],unhandled=[];process.on('unhandledRejection',e=>unhandled.push(String(e)));
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',message:error.message});}}
function harness(options={}){
  const slots=[],writes=[],alerts=[],prompts=[],events=[],queries=[];let cursor=0,tree,active=true,reloads=0;
  const props={initial:structuredClone(initial),categories:structuredClone(categories),userId:A,scope:'account-a',enabled:true,reload:async()=>{reloads++;await options.reload?.();}};
  const elements={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})};
  const hooks={...elements,default:elements,useState:start=>{const index=cursor++;if(!(index in slots))slots[index]=typeof start==='function'?start():start;return[slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];},useRef:start=>{const index=cursor++;return slots[index]??(slots[index]={current:start});}};
  const query={isSuccess:true,isFetching:false,data:props.initial,refetch:async()=>{reloads++;return{};},...options.query};
  const imports={react:hooks,'react-native':{ScrollView:'ScrollView',View:'View',StyleSheet:{create:x=>x,hairlineWidth:1}},
    'expo-router':{Stack:{Screen:'Stack.Screen'},useLocalSearchParams:()=>options.params||{providerId:P}},'expo-router/react-navigation':{useIsFocused:()=>options.focused??true},
    '@tanstack/react-query':{useQueryClient:()=>({invalidateQueries:key=>{events.push('invalidate');return options.invalidate?.()??Promise.resolve();}}),useQuery:opts=>{queries.push(opts);return opts.queryKey===queryKeys.services.categories?{isSuccess:true,isFetching:false,data:categories,refetch:async()=>({}),...options.categoriesQuery}:query;}},
    'lucide-react-native':Object.fromEntries(['Check','ChevronDown','Plus','RefreshCw','Trash2'].map(x=>[x,x])),
    '@/components/BackIcon':{default:'BackIcon'},'@/components/KeyboardAvoidingFrame':{default:'KeyboardAvoidingFrame'},
    '@/components/LocalizedText':{LocalizedActivityIndicator:'ActivityIndicator',LocalizedText:'Text',LocalizedTextInput:'TextInput',LocalizedTouchableOpacity:'TouchableOpacity'},
    '@/contexts/ThemeContext':{useTheme:()=>({colors:{}})},'@/contexts/MobileLayoutContext':{useMobileLayout:()=>({topInset:24,bottomInset:16})},
    '@/contexts/AppAccessContext':{useAppAccess:()=>({authUserId:A,dataSourceMode:'live',...options.access})},
    '@/contexts/AppDataContext':{useAppData:()=>({currentUser:{id:A},isCurrentUserLoading:false,isCurrentUserError:false,...options.appData})},
    '@/lib/settings/useSettingsAccount':{useSettingsAccount:()=>({isCurrent:()=>active})},
    '@/lib/ui/useUnsavedChanges':{useUnsavedChanges:(dirty,busy,current,guards)=>({allowSavedExit:()=>events.push('saved'),requestLeave:fn=>{if(!current()||busy||guards.isBusy())return;if(dirty)prompts.push(fn);else fn();}})},
    '@/lib/ui/alerts':{confirmAppAction:(...args)=>prompts.push(args[3]),showAppAlert:(...args)=>alerts.push(args)},
    '@/lib/routing/navigation':{goBackOrReplace:route=>events.push('exit:'+route)},'@/lib/supabase/client':{isSupabaseAuthEnabled:()=>options.supabase??true},
    '@/lib/api/queryKeys':{queryKeys},'@/lib/api/userIds':{toLiveUserId:id=>id},'@/lib/ui/webInput':{WEB_TEXT_INPUT_RESET:{}},
    '@/lib/api/publicationAttempt':{publicationAttemptId:(map,key)=>{if(!map.has(key))map.set(key,id(100+map.size));return map.get(key);}},
    '@/lib/api/services':{fetchLiveServiceCategories:async()=>categories},'@/lib/api/serviceEditing':basics,
    '@/lib/api/serviceCatalogueEditing':{...api,fetchPendingServiceCatalogue:async()=>props.initial,savePendingServiceCatalogue:async(original,value)=>{writes.push({original,value});return options.save?options.save(original,value):{...original,...value};}},
  };
  const source=fs.readFileSync(file,'utf8')+'\nexport { ServiceCatalogueForm };',compiled=ts.transpileModule(source,{fileName:file,compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const loaded=evaluate(compiled,file+'.js',{imports});
  function render(){cursor=0;tree=options.outer?loaded.default():loaded.ServiceCatalogueForm(props);return tree;}
  function all(node=tree,out=[]){if(!node||typeof node!=='object')return out;out.push(node);for(const child of node.children||[])all(child,out);return out;}
  const find=id=>{const node=all().find(n=>n.props.testID===id);assert(node,id);return node;};render();
  return{render,find,all,writes,alerts,prompts,events,props,queries,get reloads(){return reloads;},leave:()=>{active=false;},press:id=>{find(id).props.onPress();render();},change:(id,text)=>{find(id).props.onChangeText(text);render();},flush:async()=>{await tick();await tick();render();}};
}
async function main(){
  await test('Clean editor has named fixed-size actions and last offer cannot be removed',()=>{const f=harness();assert(f.find('catalogue-save').props.disabled);assert(f.find('catalogue-remove-0').props.disabled);f.press('catalogue-remove-0');assert.equal(f.find('catalogue-name-0').props.value,'Original offer');for(const key of ['catalogue-back','catalogue-save'])assert.equal(f.find(key).props.style[0]?.width??f.find(key).props.style.width,44);});
  await test('Category choice replaces incompatible subcategories',()=>{const f=harness();f.press('catalogue-category-toggle');f.press('catalogue-category-wellness');assert.equal(f.find('catalogue-subcategory-0').props.accessibilityLabel,'Massage');assert(f.find('catalogue-subcategory-0').props.accessibilityState.checked);});
  await test('Multiple subcategories retained and zero selection cannot save',async()=>{const f=harness();f.press('catalogue-subcategory-1');assert(f.find('catalogue-subcategory-1').props.accessibilityState.checked);f.press('catalogue-subcategory-0');f.press('catalogue-subcategory-1');f.press('catalogue-save');await f.flush();assert.equal(f.writes.length,0);assert.equal(f.alerts.length,1);});
  await test('Adding, editing and removing offers preserves retained IDs',async()=>{const f=harness();f.press('catalogue-add');f.change('catalogue-name-1','Added');f.change('catalogue-price-1','200 NOK');f.change('catalogue-duration-1','60 min');f.press('catalogue-remove-0');f.press('catalogue-save');await f.flush();assert.equal(f.writes[0].value.offerings[0].id,id(100));assert.equal(f.writes[0].value.offerings[0].name,'Added');assert(f.events.includes('exit:/my-services'));});
  await test('20-offering limit holds even on immediate repeated add calls',()=>{const f=harness();for(let i=0;i<30;i++)f.press('catalogue-add');assert(f.find('catalogue-add').props.disabled);assert.equal(f.all().filter(n=>String(n.props.testID).startsWith('catalogue-name-')).length,20);});
  await test('Unnamed new offer prevents all writes',async()=>{const f=harness();f.press('catalogue-add');f.press('catalogue-save');await f.flush();assert.equal(f.writes.length,0);assert.equal(f.alerts.length,1);});
  await test('Duplicate save presses dispatch once and lock all edits/back',async()=>{const wait=deferred(),f=harness({save:()=>wait.promise});f.change('catalogue-name-0','Changed');f.press('catalogue-save');f.press('catalogue-save');f.press('catalogue-add');f.press('catalogue-back');f.change('catalogue-name-0','Too late');assert.equal(f.writes.length,1);assert.equal(f.find('catalogue-name-0').props.value,'Changed');assert.equal(f.find('catalogue-name-0').props.editable,false);assert.equal(f.events.length,0);wait.resolve(initial);await f.flush();});
  await test('Failure preserves new offering ID for explicit retry',async()=>{let fail=true;const f=harness({save:(old,value)=>{if(fail)throw Error('offline');return{...old,...value};}});f.press('catalogue-add');f.change('catalogue-name-1','Added');f.press('catalogue-save');await f.flush();const first=f.writes[0].value.offerings[1].id;fail=false;f.press('catalogue-save');await f.flush();assert.equal(f.writes[1].value.offerings[1].id,first);assert(f.events.includes('saved'));});
  await test('Conflict preserves draft, blocks writes and requires confirmed reload',async()=>{const f=harness({save:()=>{throw new basics.ServiceEditConflictError();}});f.change('catalogue-name-0','Draft');f.press('catalogue-save');await f.flush();assert(f.find('catalogue-save').props.disabled);assert.equal(f.find('catalogue-name-0').props.value,'Draft');f.press('catalogue-save');assert.equal(f.writes.length,1);f.press('catalogue-reload');assert.equal(f.reloads,0);f.prompts[0]();f.prompts[0]();await f.flush();assert.equal(f.reloads,1);});
  await test('Back asks before discarding unsaved catalogue',()=>{const f=harness();f.change('catalogue-name-0','Draft');f.press('catalogue-back');assert.equal(f.events.length,0);assert.equal(f.prompts.length,1);f.prompts[0]();assert.deepEqual(f.events,['exit:/my-services']);});
  await test('Departed account cannot add/edit or complete old save',async()=>{const wait=deferred(),f=harness({save:()=>wait.promise});f.change('catalogue-name-0','Draft');f.press('catalogue-save');f.leave();wait.resolve(initial);await f.flush();assert.equal(f.events.length,0);assert.equal(f.alerts.length,0);});
  await test('Failed cache refresh cannot invalidate a confirmed save',async()=>{const f=harness({invalidate:()=>{throw Error('refresh');}});f.change('catalogue-name-0','Draft');f.press('catalogue-save');await f.flush();assert.equal(f.alerts.length,0);assert(f.events.includes('exit:/my-services'));});
  for(const [name,options]of Object.entries({arrayId:{params:{providerId:[P]}},badId:{params:{providerId:'bad'}},guest:{access:{authUserId:null}},local:{access:{dataSourceMode:'local'}},wrongMember:{appData:{currentUser:{id:id(2)}}},loading:{appData:{isCurrentUserLoading:true}},error:{appData:{isCurrentUserError:true}},blur:{focused:false},backend:{supabase:false}}))await test('Route disables both requests for '+name,()=>{const f=harness({...options,outer:true});assert(f.queries.every(q=>q.enabled===false));});
  await test('Fresh account-scoped edit cache is nonpersistent',()=>{const f=harness({outer:true});assert.deepEqual([...f.queries[0].queryKey],[...queryKeys.services.editCatalogue(A,P)]);assert.equal(f.queries[0].gcTime,0);assert.equal(f.queries[0].refetchOnWindowFocus,false);});
  await test('Failed categories cannot reveal an editable stale form',()=>{const f=harness({outer:true,categoriesQuery:{isSuccess:false}});assert(!f.all().some(n=>typeof n.type==='function'&&n.type.name==='ServiceCatalogueForm'));assert(f.all().some(n=>n.props.accessibilityLabel==='Try again'));});
  await test('Member display reads offerings in their persisted order',()=>{const source=fs.readFileSync(root+'lib/api/services.ts','utf8');assert.match(source,/from\("service_offerings"\)[^\n]+\.order\("sort_order", \{ ascending: true \}\)\.order\("id", \{ ascending: true \}\)/);});
  await test('No unhandled background refresh rejection',async()=>{await tick();assert.deepEqual(unhandled,[]);});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',passed:results.filter(r=>r.status==='PASS').length,total:results.length,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),scope:'Actual TSX isolated component behaviour; not native-device evidence.',results};
  const at=process.argv.indexOf('--out');if(at>=0){const target=path.resolve(process.argv[at+1]);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
