const assert=require('node:assert/strict');
const {loadSource}=require('./lib/isolated-source-test.cjs');
const crypto=require('node:crypto');
async function checkProtocol(f) {
  const {db,auth,cors,globals,actor,member,peer,target,report,id}=f;
  const shared=loadSource('supabase/functions/_shared/moderation.ts',{globals,imports:{'./cors.ts':cors,'./supabase.ts':auth}});
  const endpoints={content:'admin-moderate-content',report:'moderate-report',safety:'admin-update-safety-data'};
  const handlers={};
  for(const [op,name]of Object.entries(endpoints))loadSource(`supabase/functions/${name}/index.ts`,{globals:{...globals,Deno:{serve:fn=>{handlers[op]=fn;}}},imports:{'../_shared/moderation.ts':shared}});
  const request=async(op,body,token='fixture-token',method='POST')=>{
    const response=await handlers[op](new Request('https://fixture.invalid',{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})}));
    return {status:response.status,body:await response.json().catch(()=>null)};
  };
  const test=(name,fn)=>f.test('HTTP protocol: '+name,async()=>{
    await db.exec('truncate c03_moderation.receipts,media_assets,media_moderation_decisions,profile_photo_reviews');
    await db.query("insert into profile_photos(id,status,user_id) values($1,'approved',$2)",[target,member]);
    await fn();
  });
  const states=[['content',{targetType:'post',targetId:target,status:'hidden'}],['report',{reportId:report,status:'hidden'}],['safety',{action:'deactivate_block',blockId:target}],['content',{targetType:'profile_photo',targetId:target,status:'hidden'}]];
  let seq=5000;
  const counts=async()=>(await db.query('select (select count(*)::int from admin_actions) audit,(select count(*)::int from c03_moderation.receipts) receipts')).rows[0];
  for(const [op,command]of states){
    const label=command.targetType==='profile_photo'?'photo':op;
    await test(`${label} prepare/execute/retry use actual SQL and one audit`,async()=>{
      const before=await counts(),p=await request(op,{phase:'prepare',command});assert.equal(p.status,200,JSON.stringify(p.body));assert.deepEqual(await counts(),before);
      const body={phase:'execute',command,requestId:id(seq++),expectedVersion:p.body.data.version};
      const a=await request(op,body),b=await request(op,body);assert.equal(a.status,200,JSON.stringify(a.body));assert.deepEqual(a,b);assert.deepEqual(await counts(),{audit:1,receipts:1});
    });
    await test(`${label} changed state produces explicit 409 without audit`,async()=>{
      const p=await request(op,{phase:'prepare',command});
      if(op==='safety')await db.query('update blocks set deleted_at=now()');else await db.query(`update ${op==='report'?'reports':label==='photo'?'profile_photos':'posts'} set status='rejected'`);
      const r=await request(op,{phase:'execute',command,requestId:id(seq++),expectedVersion:p.body.data.version});assert.equal(r.status,409);assert.equal(r.body.code,'C03_STATE_CONFLICT');assert.deepEqual(await counts(),{audit:0,receipts:0});
    });
    for(const mode of ['anonymous','expired','member','suspended','deleted','synthetic','missing','revoked-at-rpc'])await test(`${label} denies ${mode} on actual handler`,async()=>{
      let token='fixture-token';
      if(mode==='anonymous')token='';if(mode==='expired')token='invalid';if(mode==='member')f.setAuth(member);if(mode==='missing')f.setAuth(id(999));
      if(mode==='suspended')await db.query("update profiles set status='suspended' where user_id=$1",[actor]);
      if(mode==='deleted')await db.query('update profiles set deleted_at=now() where user_id=$1',[actor]);
      if(mode==='synthetic')await db.query('update profiles set is_synthetic_user=true where user_id=$1',[actor]);
      if(mode==='revoked-at-rpc')f.beforeRpc(()=>db.query("update profiles set role='member' where user_id=$1",[actor]));
      const r=await request(op,{phase:'prepare',command},token);assert.equal(r.status,['anonymous','expired'].includes(mode)?401:403);assert.equal(r.body.code,'C03_DENIED');assert.deepEqual(await counts(),{audit:0,receipts:0});
    });
    await test(`${label} rollback failure is unconfirmed and exact retry succeeds`,async()=>{
      const p=await request(op,{phase:'prepare',command}),body={phase:'execute',command,requestId:id(seq++),expectedVersion:p.body.data.version};
      await db.exec("select set_config('test.fail_table','admin_actions',false)");
      const r=await request(op,body);assert.equal(r.status,503);assert.equal(r.body.code,'C03_UNCONFIRMED');assert.ok(!JSON.stringify(r).includes('injected'));assert.deepEqual(await counts(),{audit:0,receipts:0});
      await db.exec("select set_config('test.fail_table','',false)");assert.equal((await request(op,body)).status,200);assert.deepEqual(await counts(),{audit:1,receipts:1});
    });
  }
  for(const op of Object.keys(endpoints))await test(`${op} rejects old flat/extra/spoofed/invalid envelopes`,async()=>{
    const command=states.find(s=>s[0]===op)[1];
    for(const body of [null,[],command,{phase:'prepare',command,actor_id_value:peer},{phase:'prepare',command:{...command,actor_id_value:peer}},
      {phase:'prepare',command:{...command,reason:'x'.repeat(9000)}},{phase:'execute',command,requestId:'bad',expectedVersion:'a'.repeat(64)},
      {phase:'execute',command,requestId:id(seq++),expectedVersion:'bad'},{phase:'other',command}])assert.equal((await request(op,body)).status,400,JSON.stringify(body).slice(0,100));
    assert.deepEqual(await counts(),{audit:0,receipts:0});
    assert.equal((await request(op,null,'','GET')).status,405);assert.equal((await request(op,null,'','OPTIONS')).status,200);
  });
  await test('changed command same ID is explicit replay conflict',async()=>{
    const command=states[0][1],p=await request('content',{phase:'prepare',command}),body={phase:'execute',command,requestId:id(seq++),expectedVersion:p.body.data.version};
    await request('content',body);const r=await request('content',{...body,command:{...command,status:'approved'}});assert.equal(r.status,409);assert.equal(r.body.code,'C03_REPLAY_CONFLICT');assert.deepEqual(await counts(),{audit:1,receipts:1});
  });
  const clientApi=loadSource('apps/web/app/admin/moderationClient.ts',{globals:{Error,URL,Response,AbortController,setTimeout,clearTimeout,crypto}});
  for(const [op,command]of states)await test(`${command.targetType||op} actual client -> Edge -> SQL survives a lost committed response`,async()=>{
    const values=new Map(),journal={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
    let lose=true;const bodies=[];
    const transport={auth:{getSession:async()=>({data:{session:{user:{id:actor},access_token:'fixture-token'}},error:null})},functions:{invoke:async(endpoint,args)=>{
      assert.equal(args.headers.Authorization,'Bearer fixture-token');assert.equal(endpoint,endpoints[op]);bodies.push(args.body);
      const reply=await request(op,args.body);
      if(reply.status>=400)return {data:null,error:{context:Response.json(reply.body,{status:reply.status})}};
      if(args.body.phase==='execute'&&lose)throw new Error('reply lost after SQL commit');
      return {data:reply.body,error:null};
    }}};
    const first=clientApi.createModerationClient(transport,actor,journal,'https://fixture.invalid');
    const p=await first.prepare(op,command);await assert.rejects(first.execute(op,command,p),/C03_UNCONFIRMED/);const intent=first.pending()[0];first.close();
    assert.deepEqual(await counts(),{audit:1,receipts:1});lose=false;
    const second=clientApi.createModerationClient(transport,actor,journal,'https://fixture.invalid');await second.retry(intent.requestId);second.close();
    assert.equal(journal.length,0);assert.equal(bodies.length,3);assert.equal(bodies[1].requestId,bodies[2].requestId);assert.deepEqual(await counts(),{audit:1,receipts:1});
  });
}
module.exports={checkProtocol};
