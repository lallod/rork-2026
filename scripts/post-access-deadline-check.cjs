const assert=require('node:assert/strict'),test=require('node:test');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const root='rork-2026-main/expo/';
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
function fixture(stalledPhase){
 let now=1000,sessionCalls=0,rpcCalls=0,serial=0,stall=true;
 const timers=new Map(),listeners=new Set(),late=deferred(),signals=[];
 const session={user:{id:'A'},access_token:'fixture-A-token'};
 const auth={onAuthStateChange(fn){listeners.add(fn);return {data:{subscription:{unsubscribe(){listeners.delete(fn);}}}};},getSession(){
  sessionCalls++;
  if(stall&&((stalledPhase==='initial-session'&&sessionCalls===1)||(stalledPhase==='final-session'&&sessionCalls===2)))return late.promise;
  return Promise.resolve({data:{session},error:null});
 }};
 const {captureSupabaseAccount}=loadSource(root+'lib/supabase/accountScope.ts',{imports:{'@/lib/supabase/client':{supabase:{auth}}}});
 const {PostAccessStore}=loadSource(root+'lib/feed/postAccessStore.ts');
 class ClockStore extends PostAccessStore{constructor(read){super(read,()=>now);}}
 const {postAccess:store}=loadSource(root+'lib/feed/postAccess.ts',{imports:{
  '@/lib/supabase/accountScope':{captureSupabaseAccount},
  '@/lib/supabase/client':{createAccountSupabaseClient(token,signal){signals.push(signal);return {async rpc(){rpcCalls++;if(stall&&stalledPhase==='rpc'&&rpcCalls===1)return late.promise;return {data:[{id:'one',visibility:'followers'}],error:null};}};}},
  './postAccessStore':{PostAccessStore:ClockStore}
 },globals:{AbortController,setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,at:now+ms});return id;},clearTimeout(id){timers.delete(id);}}});
 store.configure('A',true);store.watch('A',['one']);
 return {store,signals,listeners,timers,get rpcCalls(){return rpcCalls;},advance(value){now=value;for(const [id,t]of [...timers])if(t.at<=now){timers.delete(id);t.fn();}},recover(){stall=false;},finishLate(){late.resolve(stalledPhase==='rpc'?{data:[{id:'one',visibility:'followers'}],error:null}:{data:{session},error:null});},switchAccount(){for(const listener of [...listeners])listener('SIGNED_IN',{user:{id:'B'}});store.configure('B',true);}};
}
for(const phase of ['initial-session','rpc','final-session']){
 test(`A stalled ${phase} releases the read at the deadline and permits recovery`,async()=>{
  const f=fixture(phase);let settled=false;const first=f.store.tick().then(()=>{settled=true;});await flush();
  f.advance(10999);await flush();assert.equal(settled,false,'must not time out early');
  f.advance(11000);await flush();assert.equal(settled,true,'10second deadline must settle even if the dependency ignores abort');await first;
  assert.equal(f.store.allowed('A','one'),false);assert.equal(f.store.credential('A','one'),'');assert.equal(f.listeners.size,0);
  f.recover();f.advance(21000);await f.store.tick();assert.equal(f.store.allowed('A','one'),true);assert.equal(f.store.credential('A','one'),'fixture-A-token');
  f.store.configure('A',false);f.finishLate();await flush();assert.equal(f.store.allowed('A','one'),false);assert.equal(f.store.credential('A','one'),'');assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);
 });
}
test('Successful reads retain the existing30second privacy bound and clean timers/listeners',async()=>{
 const f=fixture();await f.store.tick();assert.equal(f.store.allowed('A','one'),true);assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);assert(f.signals.every(s=>s.aborted));f.advance(31000);assert.equal(f.store.allowed('A','one'),false);
});
test('Late final session verification cannot authorize a different account after timeout',async()=>{
 const f=fixture('final-session');let settled=false;const first=f.store.tick().then(()=>{settled=true;});await flush();f.advance(11000);await flush();assert(settled,'deadline must release in-flight read');await first;
 f.switchAccount();f.finishLate();await flush();assert.equal(f.store.allowed('B','one'),false);assert.equal(f.store.credential('A','one'),'');assert.equal(f.listeners.size,0);
});
