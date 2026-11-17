const assert = require('node:assert/strict');
async function check({test,loadSource,globals,actor,member,journal}) {
  const {createDataEditClient}=loadSource('apps/web/app/admin/dataEditClient.ts',{globals});
  const body={table:'event_categories',id:null,values:{label:'Private fixture'}};
  const setup=(invoke,store=journal(),user=actor,timeout=1000)=>{
    let count=0;const client=createDataEditClient({auth:{getSession:async()=>({data:{session:{user:{id:user},access_token:'synthetic-token'}},error:null})},functions:{invoke:async(name,options)=>{count++;return invoke(options);}}},actor,store,'https://fixture.invalid',timeout);
    return {client,store,count:()=>count};
  };
  const ok=options=>({data:{data:{format:'kurdlove.data-edit-receipt.v1',operation:'master',requestId:options.body.requestId,outcome:'applied',result:{saved:true,id:actor}}},error:null});
  await test('client: storage failure prevents transport',async()=>{
    const store=journal();store.setItem=()=>{throw new Error();};const s=setup(ok,store);await assert.rejects(s.client.execute('master',body),/C03_EDIT_STORAGE/);assert.equal(s.count(),0);s.client.close();
  });
  await test('client: corrupt receipt prevents a new edit',async()=>{
    const store=journal();store.map.set(`kurdlove.data-edit.v1:${encodeURIComponent('https://fixture.invalid')}:${actor}:broken`,'{}');const s=setup(ok,store);await assert.rejects(s.client.execute('master',body),/C03_EDIT_STORAGE/);assert.equal(s.count(),0);s.client.close();
  });
  await test('client: changed account never sends request and preserves pending ID',async()=>{
    const s=setup(ok,journal(),member);await assert.rejects(s.client.execute('master',body),/C03_EDIT_DENIED/);assert.equal(s.count(),0);assert.equal(s.client.pending().length,1);s.client.close();
  });
  await test('client: pending receipt isolated by account and project',async()=>{
    const s=setup(()=>{throw new Error('lost');});await assert.rejects(s.client.execute('master',body));const transport={auth:{getSession:async()=>({data:{session:null},error:null})},functions:{invoke:async()=>{throw new Error();}}};
    const other=createDataEditClient(transport,member,s.store,'https://fixture.invalid'),project=createDataEditClient(transport,actor,s.store,'https://other.invalid');assert.equal(other.pending().length,0);assert.equal(project.pending().length,0);assert.equal(s.client.pending().length,1);s.client.close();other.close();project.close();
  });
  for(const code of ['C03_EDIT_DENIED','C03_EDIT_REPLAY_CONFLICT'])await test(`client: ${code} retains pending receipt`,async()=>{
    const s=setup(()=>({data:null,error:{context:new Response(JSON.stringify({code}),{status:403})}}));await assert.rejects(s.client.execute('master',body),new RegExp(code));assert.equal(s.client.pending().length,1);s.client.close();
  });
  for(const code of ['C03_EDIT_INVALID','C03_EDIT_NOT_FOUND','C03_EDIT_NOT_EDITABLE'])await test(`client: ${code} is not reported as saved`,async()=>{
    const s=setup(()=>({data:null,error:{context:new Response(JSON.stringify({code}),{status:400})}}));await assert.rejects(s.client.execute('master',body),new RegExp(code));assert.equal(s.client.pending().length,0);s.client.close();
  });
  await test('client: legacy success without receipt stays uncertain',async()=>{
    const s=setup(()=>({data:{data:{saved:true}},error:null}));await assert.rejects(s.client.execute('master',body),/C03_EDIT_UNCONFIRMED/);assert.equal(s.client.pending().length,1);s.client.close();
  });
  await test('client: timeout retains ID and blocks second submit',async()=>{
    const s=setup(()=>new Promise(()=>{}),journal(),actor,10);await assert.rejects(s.client.execute('master',body),/C03_EDIT_UNCONFIRMED/);await assert.rejects(s.client.execute('master',body),/C03_EDIT_PENDING/);assert.equal(s.count(),1);s.client.close();
  });
  await test('client: close aborts outstanding request without clearing receipt',async()=>{
    let reached;const ready=new Promise(resolve=>{reached=resolve;});const s=setup(()=>{reached();return new Promise(()=>{});});const pending=s.client.execute('master',body);await ready;s.client.close();await assert.rejects(pending,/C03_EDIT_UNCONFIRMED/);assert.equal(s.client.pending().length,1);
  });
  await test('client: repeated click cannot create second ID during send',async()=>{
    let finish,reached;const ready=new Promise(resolve=>{reached=resolve;});const s=setup(options=>{reached();return new Promise(resolve=>{finish=()=>resolve(ok(options));});});
    const pending=s.client.execute('master',body);await ready;await assert.rejects(s.client.execute('master',body),/C03_EDIT_BUSY/);finish();assert.equal((await pending).applied,true);assert.equal(s.count(),1);assert.equal(s.client.pending().length,0);s.client.close();
  });
  await test('client: settled absence permits new save only after receipt',async()=>{
    let first=true;const s=setup(options=>{if(first){first=false;throw new Error();}return {data:{data:{format:'kurdlove.data-edit-receipt.v1',operation:'master',requestId:options.body.requestId,outcome:'not_applied',result:null}},error:null};});
    await assert.rejects(s.client.execute('master',body));assert.equal((await s.client.resolve(s.client.pending()[0].requestId)).applied,false);assert.equal(s.client.pending().length,0);s.client.close();
  });
  await test('client: failed journal removal retains uncertainty after saved receipt',async()=>{
    const store=journal();store.removeItem=()=>{};const s=setup(ok,store);await assert.rejects(s.client.execute('master',body),/C03_EDIT_UNCONFIRMED/);assert.equal(s.client.pending().length,1);s.client.close();
  });
}
module.exports={check};
