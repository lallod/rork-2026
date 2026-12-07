const assert=require('node:assert/strict');
const fs=require('node:fs');
const {evaluate,ts}=require('./lib/isolated-source-test.cjs');
const filename='rork-2026-main/expo/components/CameraInterruptionNotice.tsx';
const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(options={}) {
  let cursor=0,slots=[],effects=[],mounted=true,identity={id:'A'},tree;
  const listeners=new Set(),changes=new Set(),calls=[];
  const state={session:options.session??null,fail:false,readHook:async()=>{},ackHook:async()=>{}};
  const access={authUserId:'A',dataSourceMode:'live',hasLoadedStoredAccess:true,hasLiveAuthSession:true,hasSessionRestoreError:false,requiresLegalConsent:false,...options.access};
  const accountFor=value=>({userId:value.id,mode:'live',isCurrent:()=>mounted&&identity===value});
  let account=accountFor(identity);
  const react={
    createElement:(type,props,...children)=>({type,props:{...props,children}}),
    useRef:initial=>{const i=cursor++;if(!slots[i])slots[i]={value:{current:initial}};return slots[i].value;},
    useState:initial=>{const i=cursor++;if(!slots[i])slots[i]={value:initial};return[slots[i].value,next=>{slots[i].value=typeof next==='function'?next(slots[i].value):next;}];},
    useCallback:(fn,deps)=>{const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j]))slots[i]={value:fn,deps};return slots[i].value;},
    useEffect:(setup,deps)=>{const i=cursor++,old=slots[i];if(old&&deps.every((v,j)=>v===old.deps[j]))return;slots[i]={deps,cleanup:null};effects.push(()=>{old?.cleanup?.();slots[i].cleanup=setup();});},
  };
  const AppState={currentState:options.background?'background':'active',addEventListener:(_,fn)=>{changes.add(fn);return{remove:()=>changes.delete(fn)};}};
  const api=evaluate(source,filename,{imports:{
    react,'react-native':{AppState,Platform:{OS:options.os??'android'},StyleSheet:{create:v=>v},View:'View'},
    'lucide-react-native':{RefreshCw:'RefreshCw',X:'X'},'react-native-safe-area-context':{useSafeAreaInsets:()=>({bottom:24})},
    '@/components/LocalizedText':{LocalizedText:'Text',LocalizedTouchableOpacity:'Button'},
    '@/contexts/AppAccessContext':{useAppAccess:()=>access},'@/contexts/ThemeContext':{useTheme:()=>({colors:{}})},
    '@/lib/settings/useSettingsAccount':{useSettingsAccount:()=>account},
    '@/lib/media/cameraInterruption':{
      subscribeCameraInterruption:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
      readInterruptedCameraSession:async a=>{calls.push(['read',a.userId]);await state.readHook();if(state.fail)throw Error('unavailable');return state.session;},
      acknowledgeCameraInterruption:async(a,s)=>{calls.push(['ack',a.userId,s]);await state.ackHook();if(state.fail)throw Error('busy');state.session=null;},
    },
  }});
  const render=()=>{cursor=0;tree=api.default();for(const effect of effects.splice(0))effect();return tree;};
  const nodes=value=>!value||typeof value!=='object'?[]:[value,...(value.props?.children??[]).flatMap(v=>Array.isArray(v)?v.flatMap(nodes):nodes(v))];
  return {state,calls,access,render,settle:async()=>{await tick();return render();},nodes:()=>nodes(tree),
    press:()=>nodes(tree).find(v=>v.props?.testID==='camera-interruption-dismiss').props.onPress(),
    change:id=>{identity={id};account=accountFor(identity);access.authUserId=id;render();},
    foreground:()=>{AppState.currentState='active';for(const fn of changes)fn('active');},
    notify:()=>{for(const fn of listeners)fn();},
    unmount:()=>{mounted=false;for(const s of slots)s?.cleanup?.();},listeners,changes};
}
const results=[];async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.stack});}}
async function main(){
  await test('no marker produces no notice',async()=>{const f=fixture();f.render();assert.equal(await f.settle(),null);});
  await test('interruption has accessible dismiss and text without navigation',async()=>{const f=fixture({session:{key:'k',raw:'r'}});f.render();await f.settle();const b=f.nodes().find(v=>v.props?.testID==='camera-interruption-dismiss');assert.equal(b.props.accessibilityLabel,'Dismiss camera notice');assert.equal(b.props.disabled,false);assert(f.nodes().some(v=>v.props?.accessibilityLiveRegion==='polite'));f.press();await f.settle();assert.equal(f.render(),null);assert.equal(f.calls.filter(v=>v[0]==='ack').length,1);});
  for(const access of [{hasLiveAuthSession:false},{authUserId:null},{requiresLegalConsent:true},{hasSessionRestoreError:true},{hasLoadedStoredAccess:false}])await test('hidden outside verified account: '+JSON.stringify(access),async()=>{const f=fixture({session:{key:'k',raw:'r'},access});assert.equal(f.render(),null);await f.settle();assert.equal(f.calls.length,0);});
  for(const os of ['ios','web'])await test(os+' unaffected',async()=>{const f=fixture({os,session:{key:'k',raw:'r'}});f.render();assert.equal(await f.settle(),null);assert.equal(f.calls.length,0);});
  await test('background waits for real foreground',async()=>{const f=fixture({background:true,session:{key:'k',raw:'r'}});f.render();await f.settle();assert.equal(f.calls.length,0);f.foreground();assert(await f.settle());});
  await test('late old-account read cannot show notice for next account',async()=>{const f=fixture({session:{key:'k',raw:'r'}});let finish;f.state.readHook=()=>new Promise(resolve=>{finish=resolve;});f.render();await tick();const oldFinish=finish;f.state.readHook=async()=>{};f.state.session=null;f.change('B');oldFinish();assert.equal(await f.settle(),null);});
  await test('captured old dismiss cannot affect next account',async()=>{const f=fixture({session:{key:'k',raw:'r'}});f.render();await f.settle();const old=f.nodes().find(v=>v.props?.testID==='camera-interruption-dismiss').props.onPress;f.state.session=null;f.change('B');old();await f.settle();assert.equal(f.calls.filter(v=>v[0]==='ack').length,0);});
  await test('cleanup error remains retryable',async()=>{const f=fixture({session:{key:'k',raw:'r'}});f.render();await f.settle();f.state.fail=true;f.press();await f.settle();const b=f.nodes().find(v=>v.props?.testID==='camera-interruption-dismiss');assert.equal(b.props.accessibilityLabel,'Try again');f.state.fail=false;f.press();assert.equal(await f.settle(),null);});
  await test('rapid dismiss presses share one acknowledgement',async()=>{const f=fixture({session:{key:'k',raw:'r'}});f.render();await f.settle();let release;f.state.ackHook=()=>new Promise(resolve=>{release=resolve;});f.press();f.press();assert.equal(f.calls.filter(v=>v[0]==='ack').length,1);release();assert.equal(await f.settle(),null);});
  await test('read error does not claim an actual interruption',async()=>{const f=fixture();f.state.fail=true;f.render();await f.settle();assert(f.nodes().some(v=>v.props?.children?.includes('Camera status unavailable')));f.state.fail=false;f.press();assert.equal(await f.settle(),null);});
  await test('session completion notification refreshes without another foreground',async()=>{const f=fixture();f.render();await f.settle();f.state.session={key:'k',raw:'r'};f.notify();assert(await f.settle());f.unmount();assert.equal(f.listeners.size,0);assert.equal(f.changes.size,0);});
  console.log(JSON.stringify({suite:'camera-interruption-ui',total:results.length,passed:results.filter(v=>v.status==='PASS').length,results},null,2));if(results.some(v=>v.status!=='PASS'))process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
