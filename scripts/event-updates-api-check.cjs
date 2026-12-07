const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const {A,B,E,T,id}=require('./event-host-checkin-check.cjs'),root='rork-2026-main/expo/';
const ids=loadSource(root+'lib/api/eventHosting.ts',{imports:{'./publicationAccount':{},'expo-crypto':{}}});
const request={id:id(90),message:'Neutral update'},receipt={...request,eventId:E,senderId:A,createdAt:T,recipientCount:1};
const page={eventId:E,viewerId:A,ownerId:A,title:'Event',eligibleCount:1,canSend:true,items:[],nextCursor:null};
function transport(options={}){
  const listeners=new Set(),state={user:A,calls:[],row:null,hook:async()=>{}};
  state.change=user=>{state.user=user;for(const fn of listeners)fn('SIGNED_IN',user?{user:{id:user}}:null);};
  const module={createAccountSupabaseClient:pinned=>({rpc:async(name,args)=>{
    const call={name,args,pinned};state.calls.push(call);await state.hook('before',call);
    if(name==='send_event_update'){
      if(!options.noCommit&&!options.denied)state.row={id:args.p_request_id,eventId:args.p_event_id,senderId:pinned,message:args.p_message,createdAt:T,recipientCount:1};
      await state.hook('after',call);if(options.lostAck)throw Error('Lost reply');return{data:{success:true},error:options.denied?{code:options.denied}:null};
    }
    await state.hook('after',call);if(options.readError)throw Error('Offline');return{data:options.value===undefined?(name==='get_event_updates'?page:state.row):options.value,error:options.readDenied?{code:'42501'}:null};
  }}),supabase:{auth:{getUser:async()=>({data:{user:state.user?{id:state.user}:null},error:null}),getSession:async()=>({data:{session:state.user?{user:{id:state.user},access_token:state.user}:null},error:null}),onAuthStateChange:fn=>{listeners.add(fn);return{data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}};}}}};
  const account=loadSource(root+'lib/supabase/accountScope.ts',{imports:{'@/lib/supabase/client':module}});
  const publication=loadSource(root+'lib/api/publicationAccount.ts',{imports:{'@/lib/supabase/client':module,'@/lib/supabase/accountScope':account}});
  const api=loadSource(root+'lib/api/eventUpdates.ts',{imports:{'./publicationAccount':publication,'./eventHosting':ids}});
  return{state,listeners,api,read:()=>api.fetchEventUpdates(E,A),write:(value=request)=>api.sendEventUpdate(E,A,value)};
}
async function main(){const results=[],test=async(name,work)=>{try{await work();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',message:e.message});}};
  for(const method of ['read','write']){
    await test(method+' pins account and cleans listener',async()=>{const f=transport();await f[method]();assert(f.state.calls.every(c=>c.pinned===A));assert.equal(f.listeners.size,0);});
    for(const user of [null,B])await test(method+' rejects missing/wrong account '+user,async()=>{const f=transport();f.state.user=user;await assert.rejects(f[method]());assert.equal(f.state.calls.length,0);});
    for(const back of [false,true])await test(method+' rejects account switch including ABA '+back,async()=>{const f=transport();f.state.hook=async()=>{f.state.change(B);if(back)f.state.change(A);};await assert.rejects(f[method]());assert.equal(f.state.calls.length,1);assert.equal(f.listeners.size,0);});
    await test(method+' offline read is not success',async()=>await assert.rejects(transport({readError:true})[method]()));
  }
  await test('Lost acknowledgement reads exact persisted receipt, never auto-resends',async()=>{const f=transport({lostAck:true});assert.deepEqual(await f.write(),receipt);assert.deepEqual(f.state.calls.map(c=>c.name),['send_event_update','get_event_update_receipt']);});
  await test('Caller retry preserves original ID and content',async()=>{const f=transport({lostAck:true});await f.write();await f.write();assert.deepEqual(JSON.parse(JSON.stringify(f.state.calls.filter(c=>c.name==='send_event_update').map(c=>c.args))),[1,2].map(()=>({p_event_id:E,p_request_id:request.id,p_message:request.message})));});
  for(const denied of ['42501','22023','PT409','PT429'])await test('Confirmed rejection is distinct from uncertain delivery '+denied,async()=>{const f=transport({denied});await assert.rejects(f.write(),f.api.EventUpdateRejectedError);});
  for(const options of [{noCommit:true},{noCommit:true,lostAck:true},{readDenied:true}])await test('Unconfirmed send never becomes success '+JSON.stringify(options),async()=>await assert.rejects(transport(options).write()));
  for(const [key,value]of Object.entries({id:id(91),eventId:B,senderId:B,message:'Other',createdAt:'bad',recipientCount:0}))await test('Receipt rejects mismatched '+key,async()=>await assert.rejects(transport({value:{...receipt,[key]:value}}).write()));
  const item={id:request.id,updateId:request.id,message:request.message,createdAt:T,recipientCount:1};
  for(const value of [null,[],{...page,viewerId:B},{...page,eventId:B},{...page,ownerId:'bad'},{...page,eligibleCount:-1},{...page,ownerId:B},{...page,eligibleCount:0},{...page,items:[{...item,message:''}]},{...page,items:[item,item]},{...page,items:[{...item,recipientCount:null}]},{...page,items:[item],nextCursor:{at:T,id:request.id}}])await test('Malformed or private payload rejected '+JSON.stringify(value),async()=>await assert.rejects(transport({value}).read()));
  await test('Participant sees only own announcement text, no recipient counts',async()=>{const f=transport({value:{...page,ownerId:B,eligibleCount:0,canSend:false,items:[{...item,id:id(92),recipientCount:null}]}});assert.equal((await f.read()).items[0].message,request.message);});
  for(const value of [{...request,id:'bad'},{...request,message:''},{...request,message:'  '},{...request,message:'text '},{...request,message:'x'.repeat(1001)}])await test('Invalid request sends no RPC '+JSON.stringify(value).slice(0,100),async()=>{const f=transport();await assert.rejects(f.write(value));assert.equal(f.state.calls.length,0);});
  await test('Invalid cursor/event sends no request',async()=>{const f=transport();await assert.rejects(f.api.fetchEventUpdates('bad',A));await assert.rejects(f.api.fetchEventUpdates(E,A,{at:'bad',id:request.id}));assert.equal(f.state.calls.length,0);});
  await test('Repeated page boundary is rejected',()=>{const f=transport();assert.throws(()=>f.api.validateEventUpdatesPage({...page,items:[item]},E,A,{at:T,id:item.id}));});
  await test('Valid event-update notification opens updates, invalid marker keeps event route',()=>{const calls=[];const nav=loadSource(root+'lib/notifications/navigation.ts',{imports:{'expo-router':{router:{push:x=>calls.push(x)}},'@/lib/routing/chat':{}}});nav.openAppNotification({type:'event',entityType:'event',entityId:E,eventUpdateId:request.id,userId:B});nav.openAppNotification({type:'event',entityType:'event',entityId:E,eventUpdateId:'bad',userId:B});assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{pathname:'/event-updates',params:{eventId:E}},{pathname:'/event-detail',params:{eventId:E}}]);});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',total:results.length,results};const i=process.argv.indexOf('--out');if(i>=0){const file=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
module.exports={transport,page,request,receipt};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
