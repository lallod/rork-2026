const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {loadSource,evaluate,ts}=require('./lib/isolated-source-test.cjs');
const {A,B,E,T}=require('./event-host-checkin-check.cjs'),root='rork-2026-main/expo/';
const guest={userId:B,name:'Guest',createdAt:T,checkedInAt:null,revision:0,available:true};
const initial={eventId:E,ownerId:A,title:'Neutral event',status:'approved',capacity:50,going:1,checkedIn:0,guests:[guest],nextCursor:null};
const {queryKeys}=loadSource(root+'lib/api/queryKeys.ts');
const api=loadSource(root+'lib/api/eventHosting.ts',{imports:{'./publicationAccount':{},'expo-crypto':{}}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(options={}){
  const slots=[],writes=[],queries=[],events=[];let cursor=0,tree,active=true,reloads=0,next=0;
  const account={isCurrent:()=>active},elements={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})};
  const hooks={...elements,default:elements,useState:start=>{const i=cursor++;if(!(i in slots))slots[i]=start;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},useRef:start=>{const i=cursor++;return slots[i]??(slots[i]={current:start});}};
  const query={isSuccess:true,isFetching:false,isFetchingNextPage:false,hasNextPage:false,data:{pages:[structuredClone(initial)]},refetch:async()=>{reloads++;return{};},fetchNextPage:async()=>{next++;return{};},...options.query};
  const imports={react:hooks,'react-native':{ScrollView:'ScrollView',View:'View',StyleSheet:{create:x=>x,hairlineWidth:1}},'expo-router':{Stack:{Screen:'Screen'},useLocalSearchParams:()=>options.params||{eventId:E}},'expo-router/react-navigation':{useIsFocused:()=>options.focused??true},
    '@tanstack/react-query':{useInfiniteQuery:opts=>{queries.push(opts);return query;}},'lucide-react-native':{Check:'Check',RefreshCw:'RefreshCw',Undo2:'Undo2',Users:'Users'},'@/components/BackIcon':{default:'BackIcon'},
    '@/components/LocalizedText':{LocalizedActivityIndicator:'Indicator',LocalizedText:'Text',LocalizedTouchableOpacity:'Button'},'@/contexts/ThemeContext':{useTheme:()=>({colors:{}})},'@/contexts/LanguageContext':{useLanguage:()=>({isRTL:options.rtl??false,language:'en',t:x=>x})},
    '@/contexts/MobileLayoutContext':{useMobileLayout:()=>({topInset:24,bottomInset:16})},'@/contexts/AppAccessContext':{useAppAccess:()=>({authUserId:A,dataSourceMode:'live',...options.access})},'@/contexts/AppDataContext':{useAppData:()=>({currentUser:{id:A},...options.appData})},
    '@/lib/settings/useSettingsAccount':{useSettingsAccount:()=>account},'@/lib/routing/navigation':{goBackOrReplace:route=>events.push(route)},'@/lib/supabase/client':{isSupabaseAuthEnabled:()=>options.supabase??true},'@/lib/api/queryKeys':{queryKeys},'@/lib/api/userIds':{toLiveUserId:id=>id},'@/lib/i18n':{formatAppDate:x=>x},
    '@/lib/api/eventHosting':{...api,fetchEventHostAttendance:async()=>initial,setEventGuestCheckin:async(...args)=>{writes.push(args);await options.save?.(...args);}}};
  const file=root+'app/event-attendance.tsx';
  const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const loaded=evaluate(compiled,file+'.js',{imports});
  const render=()=>{cursor=0;tree=loaded.default();return tree;};
  function all(node=tree,out=[]){if(!node||typeof node!=='object')return out;out.push(node);for(const child of node.children||[])all(child,out);return out;}
  const find=id=>{const n=all().find(n=>n.props.testID===id);assert(n,id);return n;};render();
  return{render,all,find,query,queries,writes,events,leave:()=>{active=false;},press:id=>find(id).props.onPress(),flush:async()=>{await tick();await tick();render();},get reloads(){return reloads;},get next(){return next;}};
}
const results=[],test=async(name,run)=>{try{await run();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',message:e.message});}};
async function main(){
  await test('Named 48dp guest action and 44dp header actions',()=>{const f=harness();assert.equal(f.find('attendance-checkin-'+B).props.style[0].minHeight,48);assert.equal(f.find('event-attendance-back').props.style.width,44);assert.equal(f.find('event-attendance-refresh').props.style.width,44);});
  await test('Immediate duplicate presses dispatch once before render',async()=>{let release;const pending=new Promise(r=>release=r),f=harness({save:()=>pending});const press=f.find('attendance-checkin-'+B).props.onPress;press();press();assert.equal(f.writes.length,1);f.render();assert(f.find('attendance-checkin-'+B).props.disabled);release();await f.flush();assert.equal(f.reloads,1);});
  await test('Confirmed save rereads actual server count rather than inventing count',async()=>{const f=harness();f.press('attendance-checkin-'+B);await f.flush();assert.equal(f.find('attendance-checked-count').children[0],0);assert.equal(f.reloads,1);});
  for(const conflict of [false,true])await test('Uncertainty blocks another write until read refresh '+conflict,async()=>{const f=harness({save:()=>{throw conflict?new api.EventAttendanceConflictError():Error('offline');}});f.press('attendance-checkin-'+B);await f.flush();assert(f.find('attendance-checkin-'+B).props.disabled);f.press('attendance-checkin-'+B);assert.equal(f.writes.length,1);f.press('event-attendance-refresh');await f.flush();assert.equal(f.reloads,1);assert(!f.find('attendance-checkin-'+B).props.disabled);});
  await test('Departed account cannot receive late success or refresh',async()=>{let release;const f=harness({save:()=>new Promise(r=>release=r)});f.press('attendance-checkin-'+B);f.leave();release();await f.flush();assert.equal(f.reloads,0);assert(!f.all().some(n=>n.props.testID==='attendance-checked-count'));assert(!f.all().some(n=>n.children.includes('Guest checked in')));});
  for(const [name,options]of Object.entries({arrayId:{params:{eventId:[E]}},badId:{params:{eventId:'bad'}},guest:{access:{authUserId:null}},local:{access:{dataSourceMode:'local'}},wrongMember:{appData:{currentUser:{id:B}}},loading:{appData:{isCurrentUserLoading:true}},error:{appData:{isCurrentUserError:true}},blur:{focused:false},backend:{supabase:false}}))await test('Private route gated for '+name,()=>{const f=harness(options);assert.equal(f.queries[0].enabled,false);assert(!f.all().some(n=>n.props.testID==='attendance-guest-'+B));});
  for(const q of [{isSuccess:false},{isFetching:true},{data:{pages:[{...initial,ownerId:B}]}},{data:{pages:[{...initial,eventId:B}]}}])await test('Stale or foreign private data hidden '+JSON.stringify(q),()=>{const f=harness({query:q});assert(!f.all().some(n=>n.props.testID==='attendance-guest-'+B));});
  await test('Pending event can read but never change attendance',async()=>{const f=harness({query:{data:{pages:[{...initial,status:'pending'}]}}});assert(f.find('attendance-checkin-'+B).props.disabled);f.press('attendance-checkin-'+B);await f.flush();assert.equal(f.writes.length,0);});
  await test('Unavailable guest has no actionable check-in',async()=>{const f=harness({query:{data:{pages:[{...initial,guests:[{...guest,name:null,available:false}]}]}}});f.press('attendance-checkin-'+B);await f.flush();assert.equal(f.writes.length,0);});
  await test('Load more is explicit and duplicates are suppressed',async()=>{const f=harness({query:{hasNextPage:true,data:{pages:[initial,initial]}}});assert.equal(f.all().filter(n=>n.props.testID==='attendance-guest-'+B).length,1);f.press('event-attendance-more');await f.flush();assert.equal(f.next,1);});
  await test('Private cache belongs to account/event and is immediately collected',()=>{const f=harness();assert.deepEqual([...f.queries[0].queryKey],[...queryKeys.events.host(A,E)]);assert.equal(f.queries[0].gcTime,0);assert.equal(f.queries[0].retry,false);});
  await test('Checked guest action sends undo, not another check-in',async()=>{const f=harness({query:{data:{pages:[{...initial,guests:[{...guest,checkedInAt:T,revision:1}]}]}}});f.press('attendance-checkin-'+B);await f.flush();assert.equal(f.writes[0][3],false);});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',total:results.length,scope:'Actual isolated TSX behaviour, not native acceptance',results};const i=process.argv.indexOf('--out');if(i>=0){const p=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
