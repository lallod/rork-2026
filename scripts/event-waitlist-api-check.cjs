const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {A,B,E,T,id}=require('./event-host-checkin-check.cjs'),root='rork-2026-main/expo/';
const ids=loadSource(root+'lib/api/eventHosting.ts',{imports:{'./publicationAccount':{},'expo-crypto':{}}});
const guest={userId:B,name:'Guest',createdAt:T,joinedAt:T,revision:1,available:true};
const page={eventId:E,viewerId:A,ownerId:A,title:'Event',status:'approved',capacity:2,going:1,waiting:1,open:true,canJoin:false,own:null,position:null,headId:B,guests:[guest],nextCursor:null};
function transport(options={}) {
  const listeners=new Set(),state={user:A,calls:[],row:null,hook:async()=>{}};
  state.change=user=>{state.user=user;for(const fn of listeners)fn('SIGNED_IN',user?{user:{id:user}}:null);};
  const module={createAccountSupabaseClient:pinned=>({rpc:async(name,args)=>{
    const call={name,args,pinned};state.calls.push(call);await state.hook('before',call);
    if(name==='set_event_waitlist'){
      if(!options.noCommit&&!options.denied)state.row={eventId:args.p_event_id,userId:args.p_user_id,createdAt:args.p_created_at??T,revision:args.p_expected_revision+1,actionId:args.p_action_id,actorId:pinned,action:args.p_action,status:args.p_action==='join'?'waitlisted':args.p_action==='admit'?'going':'not_going',joinedAt:args.p_action==='join'?T:null};
      await state.hook('after',call);if(options.lostAck)throw Error('Lost reply');return{data:{success:true},error:options.denied?{code:options.denied}:null};
    }
    await state.hook('after',call);if(options.readError)throw Error('Offline');return{data:options.value===undefined?(name==='get_event_waitlist'?page:state.row):options.value,error:options.readDenied?{code:'42501'}:null};
  }}),supabase:{auth:{getUser:async()=>({data:{user:state.user?{id:state.user}:null},error:null}),getSession:async()=>({data:{session:state.user?{user:{id:state.user},access_token:state.user}:null},error:null}),onAuthStateChange:fn=>{listeners.add(fn);return{data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}};}}}};
  const account=loadSource(root+'lib/supabase/accountScope.ts',{imports:{'@/lib/supabase/client':module}});
  const publication=loadSource(root+'lib/api/publicationAccount.ts',{imports:{'@/lib/supabase/client':module,'@/lib/supabase/accountScope':account}});
  const api=loadSource(root+'lib/api/eventWaitlist.ts',{imports:{'./publicationAccount':publication,'./eventHosting':ids,'expo-crypto':{randomUUID:()=>id(4)}}});
  return{state,listeners,api,read:()=>api.fetchEventWaitlist(E,A),write:(target=guest,action='admit')=>api.setEventWaitlist(E,A,target,action)};
}
async function main(){const results=[],test=async(name,work)=>{try{await work();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',message:e.message});}};
  for(const method of ['read','write']){
    await test(method+' pins requests and disposes subscription',async()=>{const f=transport();await f[method]();assert(f.state.calls.every(c=>c.pinned===A));assert.equal(f.listeners.size,0);});
    for(const user of [null,B])await test(method+' rejects wrong or missing session '+user,async()=>{const f=transport();f.state.user=user;await assert.rejects(f[method]());assert.equal(f.state.calls.length,0);});
    for(const back of [false,true])await test(method+' invalidates account departure even after return '+back,async()=>{const f=transport();f.state.hook=async()=>{f.state.change(B);if(back)f.state.change(A);};await assert.rejects(f[method]());assert.equal(f.state.calls.length,1);assert.equal(f.listeners.size,0);});
    await test(method+' read failure is never success',async()=>await assert.rejects(transport({readError:true})[method]()));
  }
  for(const action of ['join','leave','admit','remove'])await test(action+' requires exact read-back and never resends after lost acknowledgement',async()=>{const f=transport({lostAck:true});const target=['join','leave'].includes(action)?{userId:A,createdAt:action==='join'?null:T,revision:action==='join'?0:1}:guest;await f.write(target,action);assert.deepEqual(f.state.calls.map(c=>c.name),['set_event_waitlist','get_event_waitlist_entry']);});
  for(const options of [{noCommit:true},{noCommit:true,lostAck:true},{denied:'42501'},{readDenied:true}])await test('Unconfirmed mutation is not success '+JSON.stringify(options),async()=>await assert.rejects(transport(options).write()));
  for(const denied of ['PT409','P0001'])await test('Queue or capacity conflict requires refresh '+denied,async()=>{const f=transport({denied});await assert.rejects(f.write(),f.api.EventWaitlistConflictError);assert.equal(f.state.calls.length,2);});
  const receipt={eventId:E,userId:B,createdAt:T,revision:2,actionId:id(4),actorId:A,action:'admit',status:'going',joinedAt:null};
  for(const [key,value]of Object.entries({eventId:B,userId:A,createdAt:'2099-01-01',actionId:id(5),revision:1,actorId:B,action:'remove',status:'not_going',joinedAt:T}))await test('Wrong receipt '+key+' rejected',async()=>await assert.rejects(transport({value:{...receipt,[key]:value}}).write()));
  for(const value of [null,[],{...page,viewerId:B},{...page,eventId:B},{...page,going:-1},{...page,capacity:0},{...page,status:'hidden'},{...page,nextCursor:{userId:B,joinedAt:T}},{...page,guests:[{...guest,revision:-1}]},{...page,guests:[{...guest,available:false}]},{...page,guests:[guest,guest],waiting:2},{...page,ownerId:B},{...page,canJoin:true},{...page,position:1},{...page,own:{}},{...page,status:'pending',open:true}])await test('Malformed or privacy-violating page rejected '+JSON.stringify(value),async()=>await assert.rejects(transport({value}).read()));
  for(const [key,value]of Object.entries({userId:A,createdAt:'bad',revision:-1}))await test('Bad admission target '+key+' sends no request',async()=>{const f=transport();await assert.rejects(f.write({...guest,[key]:value}));assert.equal(f.state.calls.length,0);});
  await test('Invalid event, action and cursor send no requests',async()=>{const f=transport();await assert.rejects(f.api.fetchEventWaitlist('bad',A));await assert.rejects(f.api.fetchEventWaitlist(E,A,{userId:'bad',joinedAt:T}));await assert.rejects(f.write(guest,'unknown'));assert.equal(f.state.calls.length,0);});
  await test('Guest can read only own position, never host identities',async()=>{const own={...receipt,userId:A,status:'waitlisted',joinedAt:T,action:'join'};const f=transport({value:{...page,ownerId:B,headId:null,guests:[],own,position:1}});assert.equal((await f.read()).position,1);});
  await test('Queue cursor rejects repeated boundary row',()=>{const f=transport();assert.throws(()=>f.api.validateEventWaitlistPage(page,E,A,{joinedAt:T,userId:B}));});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',total:results.length,results};const i=process.argv.indexOf('--out');if(i>=0){const out=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
module.exports={transport,page,guest};
