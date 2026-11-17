const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {A,B,E,T,id}=require('./event-host-checkin-check.cjs'),root='rork-2026-main/expo/';
const guest={userId:B,name:'Guest',createdAt:T,checkedInAt:null,revision:0,available:true};
const page={eventId:E,ownerId:A,title:'Event',status:'approved',capacity:50,going:1,checkedIn:0,guests:[guest],nextCursor:null};
function transport(options={}){
  const listeners=new Set(),state={user:A,calls:[],row:{...guest,eventId:E,ownerId:A,actionId:null},hook:async()=>{}};
  state.change=user=>{state.user=user;for(const fn of listeners)fn('SIGNED_IN',user?{user:{id:user}}:null);};
  const module={createAccountSupabaseClient:pinned=>({rpc:async(name,args)=>{
    const call={name,args,pinned};state.calls.push(call);await state.hook('before',call);
    if(name==='set_event_guest_checkin'){
      if(!options.noCommit&&!options.denied)state.row={...state.row,checkedInAt:args.p_checked_in?T:null,revision:args.p_expected_revision+1,actionId:args.p_action_id};
      await state.hook('after',call);if(options.lostAck)throw Error('Lost reply');return{data:{success:true},error:options.denied?{code:options.denied}:null};
    }
    await state.hook('after',call);if(options.readError)throw Error('Offline');return{data:options.value===undefined?(name==='get_event_host_attendance'?page:state.row):options.value,error:options.readDenied?{code:'42501'}:null};
  }}),supabase:{auth:{getUser:async()=>({data:{user:state.user?{id:state.user}:null},error:null}),getSession:async()=>({data:{session:state.user?{user:{id:state.user},access_token:state.user}:null},error:null}),onAuthStateChange:fn=>{listeners.add(fn);return{data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}};}}}};
  const account=loadSource(root+'lib/supabase/accountScope.ts',{imports:{'@/lib/supabase/client':module}});
  const publication=loadSource(root+'lib/api/publicationAccount.ts',{imports:{'@/lib/supabase/client':module,'@/lib/supabase/accountScope':account}});
  const api=loadSource(root+'lib/api/eventHosting.ts',{imports:{'./publicationAccount':publication,'expo-crypto':{randomUUID:()=>id(4)}}});
  return{state,listeners,api,read:()=>api.fetchEventHostAttendance(E,A),write:(g=guest,checked=true)=>api.setEventGuestCheckin(E,A,g,checked)};
}
const results=[],test=async(name,work)=>{try{await work();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',message:e.message});}};
async function main(){
  for(const action of ['read','write']){
    await test(action+' pins requests and disposes account subscription',async()=>{const f=transport();await f[action]();assert(f.state.calls.every(c=>c.pinned===A));assert.equal(f.listeners.size,0);});
    for(const user of [null,B])await test(action+' rejects wrong/missing session '+user,async()=>{const f=transport();f.state.user=user;await assert.rejects(f[action]());assert.equal(f.state.calls.length,0);});
    for(const back of [false,true])await test(action+' account departure invalidates result even on return '+back,async()=>{const f=transport();f.state.hook=async()=>{f.state.change(B);if(back)f.state.change(A);};await assert.rejects(f[action]());assert.equal(f.state.calls.length,1);assert.equal(f.listeners.size,0);});
    await test(action+' network read failure does not imply success',async()=>{await assert.rejects(transport({readError:true})[action]());});
  }
  await test('Lost committed acknowledgment confirms exact receipt without resend',async()=>{const f=transport({lostAck:true});await f.write();assert.deepEqual(f.state.calls.map(c=>c.name),['set_event_guest_checkin','get_event_host_guest']);});
  await test('Success payload without saved state is not success',async()=>await assert.rejects(transport({noCommit:true}).write()));
  await test('Lost uncommitted reply stays uncertain',async()=>await assert.rejects(transport({noCommit:true,lostAck:true}).write()));
  await test('Stale conflict asks for refresh without second write',async()=>{const f=transport({denied:'PT409'});await assert.rejects(f.write(),f.api.EventAttendanceConflictError);assert.equal(f.state.calls.length,2);});
  await test('Server denial never becomes success',async()=>await assert.rejects(transport({denied:'42501'}).write()));
  for(const [key,value]of Object.entries({eventId:B,ownerId:B,userId:A,createdAt:'2099-01-01',actionId:id(5),revision:0,checkedInAt:'bad'}))await test('Read-back rejects wrong '+key,async()=>{const receipt={...guest,eventId:E,ownerId:A,actionId:id(4),revision:1,checkedInAt:T,[key]:value};await assert.rejects(transport({value:receipt}).write());});
  await test('Undo requires a fresh confirmed empty check-in',async()=>{const f=transport();await f.write({...guest,checkedInAt:T,revision:1},false);assert.equal(f.state.row.revision,2);assert.equal(f.state.row.checkedInAt,null);});
  for(const value of [null,[],{...page,ownerId:B},{...page,eventId:B},{...page,going:-1},{...page,checkedIn:2},{...page,capacity:0},{...page,status:'hidden'},{...page,nextCursor:B},{...page,guests:[{...guest,revision:-1}]},{...page,guests:[{...guest,available:false}]},{...page,guests:[guest,guest],going:2}])await test('Malformed page rejected '+JSON.stringify(value),async()=>await assert.rejects(transport({value}).read()));
  for(const [key,value]of Object.entries({userId:A,createdAt:'bad',revision:-1}))await test('Bad guest '+key+' sends no request',async()=>{const f=transport();await assert.rejects(f.write({...guest,[key]:value}));assert.equal(f.state.calls.length,0);});
  await test('Malformed event and cursor send no requests',async()=>{const f=transport();await assert.rejects(f.api.fetchEventHostAttendance('invalid',A));await assert.rejects(f.api.fetchEventHostAttendance(E,A,'bad'));assert.equal(f.state.calls.length,0);});
  await test('Cursor page rejects IDs before or at prior cursor',async()=>{const f=transport();assert.throws(()=>f.api.validateEventHostPage(page,E,A,B));});
  await test('Unavailable guest has no leaked name',async()=>{const f=transport({value:{...page,guests:[{...guest,name:null,available:false}]}});assert.equal((await f.read()).guests[0].name,null);});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',total:results.length,results};
  const i=process.argv.indexOf('--out');if(i>=0){const target=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
