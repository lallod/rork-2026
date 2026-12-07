const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
async function checkReplay(fixture) {
  const {db,test,seed,connect,actor,member,peer,target,report,id,tables} = fixture;
  let sequence=1000;
  const command = {targetType:'post',targetId:target,status:'hidden'};
  await test('baseline: old atomic entry point repeats audit for the same request ID',async()=>{
    const body=JSON.stringify({...command,requestId:id(sequence++),expectedVersion:'a'.repeat(64)});
    for(let i=0;i<2;i++)await db.query('select public.admin_moderate_content_atomic($1,$2::jsonb)',[actor,body]);
    assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,2);
  });
  await test('baseline: old atomic entry point overwrites a changed target despite old expected state',async()=>{
    await db.query("update posts set status='rejected' where id=$1",[target]);
    await db.query('select public.admin_moderate_content_atomic($1,$2::jsonb)',[actor,JSON.stringify({...command,expectedVersion:'a'.repeat(64)})]);
    assert.equal((await db.query('select status from posts')).rows[0].status,'hidden');
  });
  // Use the existing actual photo transaction, with its dependent fixture tables.
  await db.exec(`alter table profile_photos add column media_asset_id uuid, add column rejection_reason text;
    create table media_assets(id uuid primary key,status public.moderation_status);
    create table media_moderation_decisions(id uuid primary key default gen_random_uuid(),media_asset_id uuid,profile_photo_id uuid,
      decision public.moderation_status,reason_code text,reason_detail text,reviewer_id uuid);
    create table profile_photo_reviews(id uuid primary key default gen_random_uuid(),profile_photo_id uuid,status public.moderation_status,
      reviewed_at timestamptz,reviewed_by uuid);`);
  await db.exec(fs.readFileSync(path.join(root,'supabase/migrations/202608190005_profile_photo_moderation_transaction.sql'),'utf8'));
  await test('baseline: actual photo transaction rejects text queue status before the narrow type fix',async()=>{
    await db.query("insert into profile_photos(id,status,user_id) values($1,'approved',$2)",[target,member]);
    await assert.rejects(db.query("select public.admin_moderate_profile_photo_media($1,'hidden',null,$2)",[target,actor]),e=>e.code==='42804'&&/moderation_status/.test(e.message));
    assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,0);
    assert.equal((await db.query('select status from profile_photos')).rows[0].status,'approved');
  });
  await db.exec(fs.readFileSync(path.join(root,'supabase/candidates/c03-moderation-transactions/photo-queue-type.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(root,'supabase/candidates/c03-moderation-transactions/replay.sql'),'utf8'));
  for(const table of ['media_assets','media_moderation_decisions','profile_photo_reviews'])await db.exec(`create trigger fault_injection before insert or update on ${table} for each row execute function public.test_fail()`);
  await db.exec('create trigger fault_injection before insert on c03_moderation.receipts for each row execute function public.test_fail()');
  const states=[
    ['content',{targetType:'post',targetId:target,status:'hidden'},'posts'],
    ['report',{reportId:report,status:'hidden'},'reports'],
    ['safety',{action:'deactivate_block',blockId:target},'blocks'],
    ['photo',{targetType:'profile_photo',targetId:target,status:'hidden'},'profile_photos'],
  ];
  const operation=kind=>kind==='photo'?'content':kind;
  const scopedTest=(name,fn)=>test(name,async()=>{
    await db.exec('truncate c03_moderation.receipts,media_assets,media_moderation_decisions,profile_photo_reviews');
    await db.query("insert into profile_photos(id,status,user_id,media_asset_id) values($1,'approved',$2,$3)",[target,member,id(50)]);
    await db.query("insert into media_assets values($1,'approved')",[id(50)]);
    await db.query("insert into profile_photo_reviews(profile_photo_id,status) values($1,'pending')",[target]);
    await fn();
  });
  const fingerprint=async()=>{
    const rows={};
    for(const table of [...tables,'media_assets','media_moderation_decisions','profile_photo_reviews','c03_moderation.receipts'])rows[table]=(await db.query(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) value from ${table} t`)).rows[0].value;
    return JSON.stringify(rows);
  };
  const service=async(fn,who='service_role')=>{
    await db.exec('begin; set local role '+who);
    try{const value=await fn();await db.exec('commit');return value;}catch(error){await db.exec('rollback');throw error;}
  };
  const prepare=(kind,body,who=actor)=>service(async()=>(await db.query('select public.admin_prepare_moderation($1,$2,$3::jsonb) value',[who,operation(kind),JSON.stringify(body)])).rows[0].value);
  const execute=(kind,body,request,version,who=actor)=>service(async()=>(await db.query('select public.admin_execute_moderation($1,$2,$3::jsonb,$4,$5) value',[who,operation(kind),JSON.stringify(body),request,version])).rows[0].value);
  const receipts=async()=>(await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n;
  for(const [kind,body,table]of states){
    await scopedTest(`${kind}: preparation is read-only and exposes only status/version`,async()=>{
      const before=await fingerprint(),state=await prepare(kind,body);assert.match(state.version,/^[a-f0-9]{64}$/);
      assert.deepEqual(Object.keys(state).sort(),['currentStatus','format','operation','targetStatus','version']);
      assert.equal(state.format,'kurdlove.moderation-preparation.v1');assert.equal(await fingerprint(),before);
    });
    await scopedTest(`${kind}: lost reply can be replayed without extra data/audit/media writes`,async()=>{
      const state=await prepare(kind,body),request=id(sequence++),first=await execute(kind,body,request,state.version),before=await fingerprint();
      const second=await execute(kind,body,request,state.version);assert.deepEqual(second,first);assert.equal(await fingerprint(),before);
      assert.equal(await receipts(),1);assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);
      if(kind==='photo'){
        assert.equal((await db.query('select count(*)::int n from media_moderation_decisions')).rows[0].n,1);
        assert.equal((await db.query('select status from media_assets')).rows[0].status,'hidden');
        assert.equal((await db.query('select status from profile_photo_reviews')).rows[0].status,'hidden');
      }
    });
    await scopedTest(`${kind}: stale state rejects without changing data or audit`,async()=>{
      const state=await prepare(kind,body);
      await db.query(`update ${table} set ${kind==='safety'?'deleted_at=now()':"status='rejected'"}`);
      const before=await fingerprint();await assert.rejects(execute(kind,body,id(sequence++),state.version),e=>e.code==='40001'&&e.message==='C03_STATE_CONFLICT');assert.equal(await fingerprint(),before);
    });
    await scopedTest(`${kind}: same-value update still invalidates the older tuple version`,async()=>{
      const state=await prepare(kind,body);await db.query(`update ${table} set ${kind==='safety'?'deleted_at=deleted_at':'status=status'}`);
      const before=await fingerprint();await assert.rejects(execute(kind,body,id(sequence++),state.version),e=>e.message==='C03_STATE_CONFLICT');assert.equal(await fingerprint(),before);
    });
    await scopedTest(`${kind}: changed body or version cannot reuse a successful request ID`,async()=>{
      const state=await prepare(kind,body),request=id(sequence++);await execute(kind,body,request,state.version);
      const before=await fingerprint(),changed=kind==='safety'?{...body,action:'restore_block'}:{...body,status:'approved'};
      await assert.rejects(execute(kind,changed,request,state.version),e=>e.message==='C03_REPLAY_CONFLICT');
      await assert.rejects(execute(kind,body,request,'0'.repeat(64)),e=>e.message==='C03_REPLAY_CONFLICT');assert.equal(await fingerprint(),before);
    });
    await scopedTest(`${kind}: receipt failure rolls back data, audit and photo decisions`,async()=>{
      const state=await prepare(kind,body),request=id(sequence++),before=await fingerprint();await db.exec("select set_config('test.fail_table','receipts',false)");
      await assert.rejects(execute(kind,body,request,state.version),e=>/injected write failure/.test(e.message));assert.equal(await fingerprint(),before);
      await db.exec("select set_config('test.fail_table','',false)");await execute(kind,body,request,state.version);assert.equal(await receipts(),1);
    });
    await scopedTest(`${kind}: receipt replay still requires current admin access`,async()=>{
      const state=await prepare(kind,body),request=id(sequence++);await execute(kind,body,request,state.version);
      await db.query("update profiles set role='member' where user_id=$1",[actor]);const before=await fingerprint();
      await assert.rejects(execute(kind,body,request,state.version),e=>e.code==='42501');assert.equal(await fingerprint(),before);
    });
    await scopedTest(`${kind}: a second request ID cannot silently repeat the old confirmed state`,async()=>{
      const state=await prepare(kind,body);await execute(kind,body,id(sequence++),state.version);const before=await fingerprint();
      await assert.rejects(execute(kind,body,id(sequence++),state.version),e=>e.message==='C03_STATE_CONFLICT');assert.equal(await fingerprint(),before);
    });
  }
  await scopedTest('report: changing the reported target invalidates report confirmation',async()=>{
    const body=states[1][1],state=await prepare('report',body);await db.query("update posts set status='rejected'");const before=await fingerprint();
    await assert.rejects(execute('report',body,id(sequence++),state.version),e=>e.message==='C03_STATE_CONFLICT');assert.equal(await fingerprint(),before);
  });
  await scopedTest('content: editing row content without a status change invalidates confirmation',async()=>{
    const state=await prepare('content',command);await db.query('update posts set user_id=$1',[peer]);const before=await fingerprint();
    await assert.rejects(execute('content',command,id(sequence++),state.version),e=>e.message==='C03_STATE_CONFLICT');assert.equal(await fingerprint(),before);
  });
  await scopedTest('replay returns original outcome even after a later legitimate action',async()=>{
    const one=await prepare('content',command),request=id(sequence++),first=await execute('content',command,request,one.version);
    const other={...command,status:'approved'},two=await prepare('content',other);await execute('content',other,id(sequence++),two.version);const before=await fingerprint();
    assert.deepEqual(await execute('content',command,request,one.version),first);assert.equal(await fingerprint(),before);
  });
  await scopedTest('JSON key ordering does not turn an identical retry into a conflict',async()=>{
    const state=await prepare('content',command),request=id(sequence++),first=await execute('content',command,request,state.version);
    const reordered={status:command.status,targetId:command.targetId,targetType:command.targetType},before=await fingerprint();
    assert.deepEqual(await execute('content',reordered,request,state.version),first);assert.equal(await fingerprint(),before);
  });
  await scopedTest('a request ID cannot be reused for a different operation',async()=>{
    const state=await prepare('content',command),request=id(sequence++);await execute('content',command,request,state.version);
    const other=states[2][1],prepared=await prepare('safety',other),before=await fingerprint();
    await assert.rejects(execute('safety',other,request,prepared.version),e=>e.message==='C03_REPLAY_CONFLICT');assert.equal(await fingerprint(),before);
  });
  await scopedTest('a removed target rejects an uncommitted intent but not an existing receipt',async()=>{
    const state=await prepare('content',command),request=id(sequence++);await db.query('delete from posts');const before=await fingerprint();
    await assert.rejects(execute('content',command,request,state.version),e=>e.message==='C03_NOT_FOUND');assert.equal(await fingerprint(),before);
    await db.query("insert into posts(id,status) values($1,'approved')",[target]);const fresh=await prepare('content',command),result=await execute('content',command,request,fresh.version);
    await db.query('delete from posts');const after=await fingerprint();assert.deepEqual(await execute('content',command,request,fresh.version),result);assert.equal(await fingerprint(),after);
  });
  await scopedTest('private receipts cannot be read, inserted or deleted by service/anon/member roles',async()=>{
    for(const role of ['anon','authenticated','service_role'])for(const sql of ['select * from c03_moderation.receipts','delete from c03_moderation.receipts',`insert into c03_moderation.receipts values('${actor}','${id(sequence++)}',decode(repeat('00',32),'hex'),'{}',now())`])await assert.rejects(service(()=>db.query(sql),role),e=>e.code==='42501');
  });
  await scopedTest('ordinary roles cannot prepare or execute commands',async()=>{
    for(const role of ['anon','authenticated']){
      await assert.rejects(service(()=>db.query('select public.admin_prepare_moderation($1,$2,$3::jsonb)',[actor,'content',JSON.stringify(command)]),role),e=>e.code==='42501');
      await assert.rejects(service(()=>db.query('select public.admin_execute_moderation($1,$2,$3::jsonb,$4,$5)',[actor,'content',JSON.stringify(command),id(sequence++),'0'.repeat(64)]),role),e=>e.code==='42501');
    }
  });
  await scopedTest('unguarded service RPCs cannot bypass the new protocol',async()=>{
    for(const name of ['admin_moderate_content_atomic','admin_moderate_report_atomic','admin_update_safety_atomic'])await assert.rejects(service(()=>db.query(`select public.${name}($1,$2::jsonb)`,[actor,JSON.stringify(command)])),e=>e.code==='42501');
    await assert.rejects(service(()=>db.query("select public.admin_moderate_profile_photo_media($1,'hidden',null,$2)",[target,actor])),e=>e.code==='42501');
  });
  await scopedTest('invalid envelopes and extra actor fields fail without receipts',async()=>{
    const state=await prepare('content',command);
    for(const request of [null,id(9).replace('-4000-','-1000-')])await assert.rejects(execute('content',command,request,state.version),e=>e.message==='C03_INVALID');
    for(const version of [null,'',true,'x'.repeat(64)])await assert.rejects(execute('content',command,id(sequence++),version),e=>e.message==='C03_INVALID');
    for(const body of [null,[],{},'string',{...command,actor_id_value:member},{...command,reason:'x'.repeat(1001)},{...command,targetType:'__proto__'},{...command,status:'active'}])await assert.rejects(prepare('content',body),e=>e.message==='C03_INVALID');
    assert.equal(await receipts(),0);
  });
  await scopedTest('preparation itself rejects member, disabled, deleted and synthetic actors',async()=>{
    await assert.rejects(prepare('content',command,member),e=>e.code==='42501');
    for(const change of ["status='suspended'",'deleted_at=now()','is_synthetic_user=true']){
      await db.query("update profiles set status='active',deleted_at=null,is_synthetic_user=false where user_id=$1",[actor]);
      await db.query(`update profiles set ${change} where user_id=$1`,[actor]);
      await assert.rejects(prepare('content',command),e=>e.code==='42501');
    }
  });
  const contentVariants={profile_verification:['profile_verifications',['approved','rejected']],profile_photo:['profile_photos',['approved','rejected','hidden']],service_provider:['service_providers',['approved','rejected','hidden','deleted']],service:['services',['approved','rejected','hidden','deleted']],service_offering:['service_offerings',['approved','rejected','hidden','deleted']],service_listing:['service_listings',['active','rejected','cancelled','expired']],service_review:['service_reviews',['approved','rejected','hidden','deleted']],event:['events',['approved','rejected','hidden','deleted']],post:['posts',['approved','rejected','hidden','deleted']],post_comment:['post_comments',['approved','rejected','hidden','deleted']],story:['stories',['approved','rejected','hidden','deleted']],question:['questions',['approved','rejected','hidden','deleted']],answer:['answers',['approved','rejected','hidden','deleted']]};
  for(const [kind,[table,statuses]]of Object.entries(contentVariants))await scopedTest(`guarded content: all ${kind} decisions preserve core behavior`,async()=>{
    await db.query(`insert into ${table}(id,status,user_id) values($1,'pending',$2) on conflict(id) do update set user_id=excluded.user_id`,[target,member]);
    for(const status of statuses){const body={targetType:kind,targetId:target,status},state=await prepare('content',body);const receipt=await execute('content',body,id(sequence++),state.version);assert.equal(receipt.result.moderated,true);assert.equal((await db.query(`select status from ${table} where id=$1`,[target])).rows[0].status,status);}
    assert.equal(await receipts(),statuses.length);
  });
  const reportTypes={profile:'profiles',user:'profiles',account:'profiles',service_provider:'service_providers',service:'services',service_review:'service_reviews',event:'events',post:'posts',comment:'post_comments',post_comment:'post_comments',story:'stories',question:'questions',answer:'answers',profile_photo:'profile_photos',conversation:'conversations',message:'messages'};
  for(const [kind,table]of Object.entries(reportTypes))await scopedTest(`guarded report: ${kind} resolves the same target as the core transaction`,async()=>{
    const targetId=table==='profiles'?member:target;
    if(table!=='profiles')await db.query(`insert into ${table}(id,status) values($1,'approved') on conflict(id) do nothing`,[targetId]);
    await db.query('update reports set target_type=$1,target_id=$2,target_user_id=$3',[kind,targetId,table==='profiles'?member:null]);
    for(const status of ['hidden','deleted']){const body={reportId:report,status},state=await prepare('report',body),result=await execute('report',body,id(sequence++),state.version);assert.equal(result.result.moderatedTarget.targetId,targetId);}
    assert.equal(await receipts(),2);
  });
  const safety={block:{blockId:target},profile_hide:{viewerId:member,hiddenUserId:peer},post_hide:{userId:member,postId:target}};
  for(const [kind,ids]of Object.entries(safety))await scopedTest(`guarded safety: deactivate and restore ${kind}`,async()=>{
    for(const prefix of ['deactivate','restore']){const body={action:prefix+'_'+kind,...ids},state=await prepare('safety',body);const result=await execute('safety',body,id(sequence++),state.version);assert.equal(result.result.updated,true);}
    assert.equal(await receipts(),2);
  });
  await scopedTest('photo repair is baseline-bound and changes only the queue variable type',async()=>{
    const original=fs.readFileSync(path.join(root,'supabase/migrations/202608190005_profile_photo_moderation_transaction.sql'),'utf8').replace(/\r\n/g,'\n').split('as $$')[1].split('$$;')[0];
    const actual=(await db.query("select prosrc from pg_proc where oid='public.admin_moderate_profile_photo_media(uuid,public.moderation_status,text,uuid)'::regprocedure")).rows[0].prosrc.replace(/\r\n/g,'\n');
    assert.equal(actual,original.replace('  queue_status text;','  queue_status public.moderation_status;'));
    await assert.rejects(db.exec(fs.readFileSync(path.join(root,'supabase/candidates/c03-moderation-transactions/photo-queue-type.sql'),'utf8')),e=>e.message==='C03_PHOTO_BASELINE_MISMATCH');await db.exec('rollback');
  });
  if(connect)await concurrencyChecks({db,connect,scopedTest,prepare,execute,fingerprint,states,actor,id,nextId:()=>id(sequence++),operation});
}

async function concurrencyChecks({db,connect,scopedTest,prepare,execute,fingerprint,states,actor,id,nextId,operation}){
  const waiting=async(a,b)=>{for(let i=0;i<100;i++){const blockers=(await db.query('select pg_blocking_pids($1) ids',[b.processID])).rows[0].ids;if(blockers.includes(a.processID))return;await new Promise(r=>setTimeout(r,20));}assert.fail('No expected blocking lock');};
  const write=(c,kind,body,request,version)=>c.query('select public.admin_execute_moderation($1,$2,$3::jsonb,$4,$5) value',[actor,operation(kind),JSON.stringify(body),request,version]);
  for(const [kind,body]of states)for(const sameId of [true,false])await scopedTest(`${kind}: concurrent ${sameId?'same ID replays one receipt':'different IDs reject stale intent'}`,async()=>{
    const state=await prepare(kind,body),request=nextId(),a=await connect(),b=await connect();let pending;
    try{
      await a.query('begin; set local role service_role');const first=(await write(a,kind,body,request,state.version)).rows[0].value;
      await b.query('begin; set local role service_role');pending=write(b,kind,body,sameId?request:nextId(),state.version).then(value=>({value}),error=>({error}));
      await waiting(a,b);assert.equal((await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n,0);await a.query('commit');const second=await pending;
      if(sameId){assert.ok(!second.error,second.error?.message);assert.deepEqual(second.value.rows[0].value,first);await b.query('commit');}
      else{assert.equal(second.error?.message,'C03_STATE_CONFLICT');await b.query('rollback');}
      assert.equal((await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n,1);
      assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);
    }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
  await scopedTest('native: a new TCP session retrieves the same durable receipt',async()=>{
    const [kind,body]=states[0],state=await prepare(kind,body),request=nextId(),first=await execute(kind,body,request,state.version),before=await fingerprint();
    const c=await connect();try{await c.query('set role service_role');assert.deepEqual((await write(c,kind,body,request,state.version)).rows[0].value,first);}finally{await c.end();}
    assert.equal(await fingerprint(),before);
  });
  for(const commit of [false,true])await scopedTest(`native: waiting same-ID ${commit?'changed command is rejected after commit':'retry succeeds after original rollback'}`,async()=>{
    const [kind,body]=states[0],state=await prepare(kind,body),request=nextId(),a=await connect(),b=await connect();let pending;
    try{
      await a.query('begin; set local role service_role');await write(a,kind,body,request,state.version);
      await b.query('begin; set local role service_role');const next=commit?{...body,status:'approved'}:body;
      pending=write(b,kind,next,request,state.version).then(value=>({value}),error=>({error}));await waiting(a,b);
      await a.query(commit?'commit':'rollback');const outcome=await pending;
      if(commit){assert.equal(outcome.error?.message,'C03_REPLAY_CONFLICT');await b.query('rollback');}
      else{assert.ok(!outcome.error,outcome.error?.message);await b.query('commit');}
      assert.equal((await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n,1);
      assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);
    }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
  });
}
module.exports={checkReplay};
if(require.main===module)require('./admin-moderation-transaction-check.cjs').main({replay:true}).catch(error=>{console.error(error);process.exitCode=1;});
