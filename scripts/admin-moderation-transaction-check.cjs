const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const candidate = 'supabase/candidates/c03-moderation-transactions/operations.sql';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = id(1), member = id(2), peer = id(3), target = id(10), report = id(20);
const endpoints = ['admin-moderate-content', 'moderate-report', 'admin-update-safety-data'];
const files = ['supabase/functions/_shared/supabase.ts', 'scripts/admin-moderation-transaction-check.cjs'];
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const contentTables = ['profile_verifications','service_providers','services','service_offerings','service_listings','service_reviews','profile_photos','events','posts','post_comments','stories','questions','answers','conversations','messages'];
const tables = ['profiles',...contentTables,'reports','blocks','profile_hides','post_hides','admin_actions','moderation_status_events','content_moderation_queue'];
const identifier = value => { assert.match(value, /^[a-z_]+$/); return `"${value}"`; };
let db, nextAuth = actor, calls = [], rpcCalls = [], beforeRpc = null;
const globals = { Request, Response, Date, URL, Set, TextEncoder };

function client() {
  return {
    auth: { getUser: async token => ({ data: { user: token === 'fixture-token' ? { id: nextAuth } : null }, error: null }) },
    from(table) {
      assert.ok(tables.includes(table));
      let operation = 'select', fields = '*', payload, filters = [], singular = false;
      const query = {
        select(value) { fields = value; return query; },
        eq(field,value) { filters.push([field,value]); return query; },
        update(value) { operation = 'update'; payload = value; return query; },
        insert(value) { operation = 'insert'; payload = value; return query; },
        maybeSingle() { singular = true; return query; },
        single() { singular = true; return query; },
        async then(resolve,reject) {
          try {
            calls.push({ table, operation });
            const values = [], param = value => { values.push(value); return `$${values.length}`; };
            let sql;
            if (operation === 'insert') {
              const keys = Object.keys(payload);
              sql = `insert into public.${identifier(table)} (${keys.map(identifier)}) values (${keys.map(key => param(payload[key]))}) returning *`;
            } else {
              const select = fields === '*' ? '*' : fields.split(',').map(identifier).join(',');
              sql = operation === 'select' ? `select ${select} from public.${identifier(table)}` :
                `update public.${identifier(table)} set ${Object.entries(payload).map(([key,value]) => `${identifier(key)}=${param(value)}`).join(',')}`;
              if (filters.length) sql += ' where '+filters.map(([key,value]) => `${identifier(key)}=${param(value)}`).join(' and ');
              if (operation === 'update') sql += ' returning '+select;
            }
            const rows = (await db.query(sql, values)).rows;
            resolve({ data: singular ? rows[0] || null : rows, error: null });
          } catch (error) { resolve({ data: null, error: { message: error.message, code: error.code } }); }
        },
      };
      return query;
    },
    async rpc(name,args) {
      rpcCalls.push({ name,args });
      if (name === 'is_visible_moderation_target') return { data: (await db.query('select public.is_visible_moderation_target($1,$2::uuid) value',[args.report_target_type,args.report_target_id])).rows[0].value, error: null };
      if (name === 'admin_moderate_profile_photo_media') return { data: { fixturePhotoDelegated: true }, error: null };
      assert.ok(['admin_moderate_content_atomic','admin_moderate_report_atomic','admin_update_safety_atomic','admin_prepare_moderation','admin_execute_moderation'].includes(name), name);
      if (beforeRpc) { const fn = beforeRpc; beforeRpc = null; await fn(); }
      try {
        await db.exec('begin; set local role service_role;');
        const parameters = name === 'admin_prepare_moderation' ? [args.actor_id_value,args.operation_value,JSON.stringify(args.command_value)]
          : name === 'admin_execute_moderation' ? [args.actor_id_value,args.operation_value,JSON.stringify(args.command_value),args.request_id_value,args.expected_version_value]
          : [args.actor_id_value,JSON.stringify(args.command_value)];
        const signature = name === 'admin_prepare_moderation' ? '$1::uuid,$2::text,$3::jsonb'
          : name === 'admin_execute_moderation' ? '$1::uuid,$2::text,$3::jsonb,$4::uuid,$5::text' : '$1::uuid,$2::jsonb';
        const result = (await db.query(`select public.${identifier(name)}(${signature}) value`,parameters)).rows[0].value;
        await db.exec('commit'); return { data:result,error:null };
      } catch (error) { await db.exec('rollback'); return { data:null,error:{message:error.message,code:error.code} }; }
    },
  };
}

const cors = loadSource('supabase/functions/_shared/cors.ts', { globals });
const auth = loadSource('supabase/functions/_shared/supabase.ts', { globals: { ...globals,Deno:{env:{get:name=>({SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'isolated',SUPABASE_ANON_KEY:'isolated'})[name]}} },
  imports:{'https://esm.sh/@supabase/supabase-js@2':{createClient:client}} });
// Retain the earlier core-transaction regressions before installing the replay guard.
// This adapter is deliberately NOT the current HTTP entry point. The actual Edge
// sources are tested against the installed guard at the end of checkReplay.
async function request(endpoint,body,token='fixture-token',method='POST') {
  const session = await auth.requireActiveAdmin(new Request('https://fixture.invalid/'+endpoint,{method,headers:token?{Authorization:'Bearer '+token}:{}}));
  if(session.error)return {status:session.error.status,body:{message:session.error.message}};
  if(!body||typeof body!=='object'||Array.isArray(body))return {status:400,body:{message:'Invalid core command'}};
  const name = endpoint==='admin-moderate-content'?'admin_moderate_content_atomic':endpoint==='moderate-report'?'admin_moderate_report_atomic':'admin_update_safety_atomic';
  const photo=body.targetType==='profile_photo';
  const result=await session.supabase.rpc(photo?'admin_moderate_profile_photo_media':name,photo?{
    profile_photo_id_value:body.targetId,decision_value:body.status,reason_detail_value:body.reason??null,reviewer_id_value:session.user.id,
  }:{actor_id_value:session.user.id,command_value:body});
  return result.error?{status:result.error.code==='42501'?403:result.error.code==='P0002'?404:400,body:{message:result.error.message}}:{status:200,body:{data:result.data}};
}
async function fingerprint() {
  const values={};for(const table of tables) values[table]=(await db.query(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) value from public.${identifier(table)} t`)).rows[0].value;
  return hash(JSON.stringify(values));
}
async function seed() {
  await db.exec("select set_config('test.fail_table','',false);");
  await db.exec(`truncate ${tables.map(t=>'public.'+identifier(t)).join(',')} cascade;
    insert into profiles(user_id,role,status,is_synthetic_user) values ('${actor}','super_admin','active',false),('${member}','member','active',false),('${peer}','member','active',false);
    insert into posts(id,status) values('${target}','approved');
    insert into reports(id,reporter_id,target_type,target_id,reason,status) values('${report}','${member}','post','${target}','Fixture','pending');
    insert into blocks(id,blocker_id,blocked_id) values('${target}','${member}','${peer}');
    insert into profile_hides(viewer_id,hidden_user_id) values('${member}','${peer}');
    insert into post_hides(user_id,post_id) values('${member}','${target}');
    insert into content_moderation_queue(target_type,target_id) values('post','${target}');`);
  nextAuth=actor;calls=[];rpcCalls=[];beforeRpc=null;
}
async function main({ replay = false } = {}) {
  const native=process.argv.includes('--port'), after=replay||native||process.argv.includes('--after'), results=[];
  let opt, connect;
  if(native){
    opt=require('./admin-language-draft-concurrency-check.cjs').options(process.argv.slice(2));
    connect=async()=>{
      const {Client}=require('pg');
      const connection=new Client({host:'127.0.0.1',port:opt.port,user:'postgres',database:'postgres',password:opt.password,ssl:false,
        connectionTimeoutMillis:5000,query_timeout:20000,options:'-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000'});
      connection.on('error',()=>{});await connection.connect();return connection;
    };
    const connection=await connect();
    db={query:(...args)=>connection.query(...args),exec:sql=>connection.query(sql),close:()=>connection.end()};
  }else{db=new PGlite();await db.waitReady;}
  const block=(file,start,end)=>{const s=fs.readFileSync(path.join(root,file),'utf8'),a=s.indexOf(start),b=s.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return s.slice(a,b);};
  try {
    if(native){
      const identity=(await db.query("select current_setting('data_directory') data,current_setting('cluster_name') cluster,current_setting('listen_addresses') listen,host(inet_server_addr()) host")).rows[0];
      assert.equal(path.resolve(identity.data),opt.data);assert.equal(identity.cluster,'c02_'+opt.run);
      assert.equal(identity.listen,'127.0.0.1');assert.equal(identity.host,'127.0.0.1');
    }
    await db.exec(`set timezone = 'UTC'; create role anon; create role authenticated; create role service_role;
      create type public.moderation_status as enum('pending','approved','rejected','hidden','deleted');
      create table profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean,verification_status text,verified_at timestamptz);`);
    for(const table of contentTables) await db.exec(`create table ${identifier(table)}(id uuid primary key,status ${table==='service_listings'?'text':'public.moderation_status'},deleted_at timestamptz,user_id uuid,reviewed_at timestamptz,reviewed_by uuid,approved_at timestamptz,activated_at timestamptz,cancelled_at timestamptz,expires_at timestamptz);`);
    const initial='supabase/migrations/202606260001_initial_platform.sql', gaps='supabase/migrations/202606270002_master_data_gaps.sql', dashboard='supabase/migrations/202606280012_admin_dashboard_v2.sql';
    await db.exec(block(initial,'create table if not exists public.blocks (','create table if not exists public.posts ('));
    await db.exec(block(initial,'create table if not exists public.admin_actions (','create or replace function public.touch_updated_at()'));
    await db.exec(block(gaps,'create table if not exists public.profile_hides (','alter table public.posts'));
    await db.exec(block(gaps,'create table if not exists public.post_hides (','create table if not exists public.post_comment_reactions'));
    await db.exec(block(gaps,'alter table public.reports\n  add column','create table if not exists public.payment_events (').replace(/\r/g,''));
    await db.exec('alter table public.post_hides add column deleted_at timestamptz;');
    await db.exec(block(dashboard,'create table if not exists public.content_moderation_queue (','create table if not exists public.profile_photo_reviews ('));
    await db.exec(`create function public.is_real_active_profile(value uuid) returns boolean language sql as $$ select exists(select 1 from profiles where user_id=value and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)) $$;
      create function public.is_visible_moderation_target(kind text,value uuid) returns boolean language sql as $$ select kind='post' and exists(select 1 from posts where id=value and status='approved' and deleted_at is null) $$;
      create function public.test_fail() returns trigger language plpgsql as $$ begin if current_setting('test.fail_table',true)=TG_TABLE_NAME then raise exception 'injected write failure'; end if; return new; end $$;`);
    for(const table of tables) await db.exec(`create trigger fault_injection before insert or update on ${identifier(table)} for each row execute function public.test_fail();`);
    if(after)await db.exec(fs.readFileSync(path.join(root,candidate),'utf8'));
    const test=async(name,fn)=>{await seed();try{await fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',detail:e.message});}console.log(results.at(-1).status+' '+name+(results.at(-1).detail?' '+results.at(-1).detail:''));};
    const commands=[['content','admin-moderate-content',{targetType:'post',targetId:target,status:'hidden'}],['report','moderate-report',{reportId:report,status:'hidden'}],['safety','admin-update-safety-data',{action:'deactivate_block',blockId:target}]];
    for(const [label,endpoint,command] of commands){
      for(const denial of ['anonymous','invalid-token','member','suspended','deleted','synthetic','missing-profile','profile-read-error'])await test(`${label}: deny ${denial} before writes`,async()=>{
        let token='fixture-token'; if(denial==='anonymous')token='';if(denial==='invalid-token')token='expired';if(denial==='member')nextAuth=member;
        if(denial==='suspended')await db.query("update profiles set status='suspended' where user_id=$1",[actor]);
        if(denial==='deleted')await db.query('update profiles set deleted_at=now() where user_id=$1',[actor]);
        if(denial==='synthetic')await db.query('update profiles set is_synthetic_user=true where user_id=$1',[actor]);
        if(denial==='missing-profile')nextAuth=id(999);
        if(denial==='profile-read-error')nextAuth='not-a-uuid';
        const before=await fingerprint(),r=await request(endpoint,command,token);assert.equal(r.status,['anonymous','invalid-token'].includes(denial)?401:403);assert.equal(await fingerprint(),before);assert.equal(calls.some(c=>c.operation!=='select'),false);assert.equal(rpcCalls.length,0);
      });
      await test(`${label}: successful write includes audit`,async()=>{const r=await request(endpoint,command);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);});
      await test(`${label}: audit failure rolls back all data`,async()=>{const before=await fingerprint();await db.query("select set_config('test.fail_table','admin_actions',false)");const r=await request(endpoint,command);assert.equal(r.status>=400,true,'audit failure must not be reported as success');assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before,'no partial data write');});
      await test(`${label}: null body is a controlled rejection`,async()=>{const before=await fingerprint();const r=await request(endpoint,null);assert.equal(r.status,400);assert.equal(await fingerprint(),before);});
    }
    for(const [label,endpoint,command]of commands.filter(c=>c[0]!=='safety'))await test(`${label}: timeline failure rolls back all data and audit`,async()=>{const before=await fingerprint();await db.query("select set_config('test.fail_table','moderation_status_events',false)");const r=await request(endpoint,command);assert.equal(r.status>=400,true);assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before);});
    await test('content: queue failure rolls back target',async()=>{const before=await fingerprint();await db.query("select set_config('test.fail_table','content_moderation_queue',false)");const r=await request('admin-moderate-content',commands[0][2]);assert.equal(r.status>=400,true);assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before);});
    await test('report: missing target does not resolve report',async()=>{await db.query('update reports set target_id=$1',[id(999)]);const before=await fingerprint();const r=await request('moderate-report',commands[1][2]);assert.equal(r.status,404);assert.equal(await fingerprint(),before);});
    if(after) await candidateChecks(test,request,fingerprint);
    if(native) await nativeChecks(test,connect);
    if(replay) {
      await require('./admin-moderation-replay-check.cjs').checkReplay({db,test,seed,connect:native?connect:null,actor,member,peer,target,report,id,tables});
      await require('./admin-moderation-protocol-check.cjs').checkProtocol({db,test,auth,cors,globals,actor,member,peer,target,report,id,client,
        setAuth:value=>{nextAuth=value;},beforeRpc:fn=>{beforeRpc=fn;}});
    }
  } finally { await db.close(); }
  const output={task:'C03',scope:'Core SQL regressions use a fixture adapter and actual shared auth with stub Auth SDK. Current actual Edge/client sources tested separately after installing the guarded SQL protocol. No live account or full staging schema. '+(native?'Disposable loopback PostgreSQL with separate TCP sessions and observed blocking locks.':'Portable PostgreSQL engine; no concurrent-server proof.'),mode:native?'native':after?'after':'before',passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,sources:files.concat(after?[candidate]:[]).concat(replay?[...endpoints.map(name=>`supabase/functions/${name}/index.ts`),'supabase/functions/_shared/moderation.ts','apps/web/app/admin/moderationClient.ts','scripts/admin-moderation-protocol-check.cjs','supabase/candidates/c03-moderation-transactions/replay.sql','supabase/candidates/c03-moderation-transactions/photo-queue-type.sql','supabase/migrations/202608190005_profile_photo_moderation_transaction.sql','scripts/admin-moderation-replay-check.cjs']:[]).map(file=>({file,sha256:hash(fs.readFileSync(path.join(root,file)))})),results};
  if(native)fs.writeFileSync(opt.out,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
  if(process.argv.includes('--record')){const folder=path.join(root,'docs/verification/'+(replay?'c03-moderation-protocol-2026-10-09':'c03-moderation-transactions-2026-10-09'));fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,(after?'after':'before')+'.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify({passed:output.passed,failed:output.failed}));if(output.failed)process.exitCode=1;
}
async function nativeChecks(test,connect){
  const commands=[['admin_moderate_content_atomic',{targetType:'post',targetId:target,status:'hidden'}],['admin_moderate_report_atomic',{reportId:report,status:'hidden'}],['admin_update_safety_atomic',{action:'deactivate_block',blockId:target}]];
  const begin=connection=>connection.query('begin; set local role service_role');
  const write=(connection,rpc,command)=>connection.query(`select public.${identifier(rpc)}($1::uuid,$2::jsonb)`,[actor,JSON.stringify(command)]);
  const waitForLock=async(holder,waiter)=>{
    for(let i=0;i<100;i++){
      const ids=(await db.query('select pg_blocking_pids($1) ids',[waiter.processID])).rows[0].ids;
      if(ids.includes(holder.processID))return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.fail('Expected database lock was not observed');
  };
  for(const [rpc,command] of commands){
    await test(`${rpc}: uncommitted write holds actor role lock`,async()=>{
      const a=await connect(),b=await connect();let pending;
      try{
        await begin(a);await write(a,rpc,command);
        assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,0,'uncommitted audit is invisible');
        pending=b.query("update profiles set role='member' where user_id=$1",[actor]).then(value=>({value}),error=>({error}));
        await waitForLock(a,b);await a.query('commit');const outcome=await pending;assert.ok(!outcome.error,outcome.error?.message);
        assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);
      }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
    });
    await test(`${rpc}: prior concurrent role revocation rejects entire write`,async()=>{
      const a=await connect(),b=await connect();let pending;
      try{
        await a.query('begin');await a.query("update profiles set role='member' where user_id=$1",[actor]);await begin(b);
        pending=write(b,rpc,command).then(value=>({value}),error=>({error}));
        await waitForLock(a,b);await a.query('commit');const outcome=await pending;assert.equal(outcome.error?.code,'42501');await b.query('rollback');
        assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,0);
        assert.equal((await db.query('select status from posts')).rows[0].status,'approved');
        assert.equal((await db.query('select status from reports')).rows[0].status,'pending');
        assert.equal((await db.query('select deleted_at from blocks')).rows[0].deleted_at,null);
      }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
    });
    await test(`${rpc}: second target write waits and records committed previous status`,async()=>{
      const a=await connect(),b=await connect();let pending;
      try{
        await begin(a);await write(a,rpc,command);await begin(b);
        const second=rpc==='admin_update_safety_atomic'?{action:'restore_block',blockId:target}:{...command,status:'deleted'};
        pending=write(b,rpc,second).then(value=>({value}),error=>({error}));await waitForLock(a,b);
        await a.query('commit');const outcome=await pending;assert.ok(!outcome.error,outcome.error?.message);await b.query('commit');
        assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,2);
        if(rpc==='admin_update_safety_atomic')assert.equal((await db.query('select deleted_at from blocks')).rows[0].deleted_at,null);
        else{
          const type=rpc==='admin_moderate_content_atomic'?'post':'report';
          const event=(await db.query("select previous_status,next_status from moderation_status_events where target_type=$1 and next_status='deleted'",[type])).rows[0];
          assert.deepEqual(event,{previous_status:'hidden',next_status:'deleted'});
        }
      }finally{await a.query('rollback');if(pending)await pending;await b.query('rollback');await a.end();await b.end();}
    });
  }
}
async function candidateChecks(test,request,fingerprint) {
  const variants={profile_verification:['profile_verifications',['approved','rejected']],service_provider:['service_providers',['approved','rejected','hidden','deleted']],service:['services',['approved','rejected','hidden','deleted']],service_offering:['service_offerings',['approved','rejected','hidden','deleted']],service_listing:['service_listings',['active','rejected','cancelled','expired']],service_review:['service_reviews',['approved','rejected','hidden','deleted']],event:['events',['approved','rejected','hidden','deleted']],post:['posts',['approved','rejected','hidden','deleted']],post_comment:['post_comments',['approved','rejected','hidden','deleted']],story:['stories',['approved','rejected','hidden','deleted']],question:['questions',['approved','rejected','hidden','deleted']],answer:['answers',['approved','rejected','hidden','deleted']]};
  for(const [kind,[table,statuses]]of Object.entries(variants))for(const status of statuses)await test(`content: ${kind} / ${status} commits target, queue and audit`,async()=>{
    await db.query(`insert into ${identifier(table)}(id,status,user_id,activated_at) values($1,'pending',$2,'2026-01-01') on conflict(id) do update set status='pending',user_id=excluded.user_id,activated_at=excluded.activated_at`,[target,member]);
    await db.query('insert into content_moderation_queue(target_type,target_id) values($1,$2) on conflict(target_type,target_id) do update set status=\'pending\'',[kind,target]);
    const r=await request('admin-moderate-content',{targetType:kind,targetId:target,status,reason:'  Fixture reason  '});assert.equal(r.status,200,JSON.stringify(r.body));
    const row=(await db.query(`select * from ${identifier(table)} where id=$1`,[target])).rows[0];assert.equal(row.status,status);
    const queue=(await db.query('select status,reviewed_by from content_moderation_queue where target_type=$1 and target_id=$2',[kind,target])).rows[0];assert.equal(queue.status,status==='active'?'approved':['expired','cancelled'].includes(status)?'hidden':status);assert.equal(queue.reviewed_by,actor);
    assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);const event=(await db.query('select * from moderation_status_events')).rows[0];assert.equal(event.previous_status,'pending');assert.equal(event.next_status,status);assert.equal(event.reason,'Fixture reason');
    if(kind==='profile_verification'){const p=(await db.query('select verification_status,verified_at from profiles where user_id=$1',[member])).rows[0];assert.equal(p.verification_status,status==='approved'?'verified':'rejected');assert.equal(!!p.verified_at,status==='approved');}
    if(kind==='service_provider'&&status==='approved')assert.ok(row.approved_at);
    if(kind==='service_listing'){assert.ok(row.activated_at);if(status!=='active')assert.equal(row.activated_at.toISOString(),'2026-01-01T00:00:00.000Z');if(status==='expired')assert.ok(row.expires_at);if(status==='cancelled')assert.ok(row.cancelled_at);}
  });
  await test('content: verification profile failure rolls back verification, queue and audit',async()=>{
    await db.query("insert into profile_verifications(id,status,user_id) values($1,'pending',$2)",[target,member]);await db.query("insert into content_moderation_queue(target_type,target_id) values('profile_verification',$1)",[target]);const before=await fingerprint();
    await db.query("select set_config('test.fail_table','profiles',false)");const r=await request('admin-moderate-content',{targetType:'profile_verification',targetId:target,status:'approved'});assert.equal(r.status,400);assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before);
  });
  const reportTypes={profile:'profiles',user:'profiles',account:'profiles',service_provider:'service_providers',service:'services',service_review:'service_reviews',event:'events',post:'posts',comment:'post_comments',post_comment:'post_comments',story:'stories',question:'questions',answer:'answers',profile_photo:'profile_photos',conversation:'conversations',message:'messages'};
  for(const [kind,table]of Object.entries(reportTypes))await test(`report: ${kind} hidden and deleted preserve existing target behavior`,async()=>{
    const targetId=table==='profiles'?member:target;
    if(table!=='profiles')await db.query(`insert into ${identifier(table)}(id,status) values($1,'approved') on conflict(id) do nothing`,[targetId]);
    await db.query('update reports set target_type=$1,target_id=$2,target_user_id=$3',[kind,targetId,table==='profiles'?member:null]);
    for(const status of ['hidden','deleted']){const r=await request('moderate-report',{reportId:report,status,resolutionNote:' reviewed '});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.data.moderatedTarget.targetType,['user','account'].includes(kind)?'profile':kind==='comment'?'post_comment':kind);const row=(await db.query(`select * from ${identifier(table)} where ${table==='profiles'?'user_id':'id'}=$1`,[targetId])).rows[0];if(['conversation','message'].includes(kind))assert.ok(row.deleted_at);else assert.equal(row.status,status);}
    assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,2);assert.equal((await db.query('select count(*)::int n from moderation_status_events')).rows[0].n,4);
  });
  await test('report: approved and rejected do not change target; pending clears resolution',async()=>{
    for(const status of ['approved','rejected','pending']){const r=await request('moderate-report',{reportId:report,status});assert.equal(r.status,200);assert.equal(r.body.data.moderatedTarget,null);assert.equal((await db.query('select status from posts where id=$1',[target])).rows[0].status,'approved');}
    const row=(await db.query('select resolved_at,resolved_by,resolution_note from reports')).rows[0];assert.deepEqual(row,{resolved_at:null,resolved_by:null,resolution_note:null});
  });
  await test('report: target-write failure rolls back report and audit',async()=>{const before=await fingerprint();await db.query("select set_config('test.fail_table','posts',false)");const r=await request('moderate-report',{reportId:report,status:'hidden'});assert.equal(r.status,400);assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before);});
  await test('report: unsupported target cannot be silently marked hidden',async()=>{await db.query("update reports set target_type='unknown'");const before=await fingerprint();const r=await request('moderate-report',{reportId:report,status:'hidden'});assert.equal(r.status,400);assert.equal(await fingerprint(),before);});
  const safety={block:{blockId:target},profile_hide:{viewerId:member,hiddenUserId:peer},post_hide:{userId:member,postId:target}};
  for(const [kind,ids]of Object.entries(safety)){
    const table=kind==='block'?'blocks':kind==='profile_hide'?'profile_hides':'post_hides';
    for(const prefix of ['deactivate','restore'])await test(`safety: ${prefix}_${kind} updates exactly one row with audit`,async()=>{await db.query(`update ${table} set deleted_at=${prefix==='restore'?"'2026-01-01'":'null'}`);const r=await request('admin-update-safety-data',{action:prefix+'_'+kind,...ids});assert.equal(r.status,200,JSON.stringify(r.body));const row=(await db.query(`select deleted_at from ${table}`)).rows[0];assert.equal(!!row.deleted_at,prefix==='deactivate');assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,1);});
    await test(`safety: ${kind} audit failure leaves protection unchanged`,async()=>{const before=await fingerprint();await db.query("select set_config('test.fail_table','admin_actions',false)");const r=await request('admin-update-safety-data',{action:'deactivate_'+kind,...ids});assert.equal(r.status,400);assert.match(r.body.message,/injected write failure/);assert.equal(await fingerprint(),before);});
    for(const invalid of ['suspended','deleted','synthetic'])await test(`safety: ${kind} restore refuses ${invalid} profile`,async()=>{await db.query(`update ${table} set deleted_at='2026-01-01'`);await db.query(`update profiles set ${invalid==='suspended'?"status='suspended'":invalid==='deleted'?'deleted_at=now()':'is_synthetic_user=true'} where user_id=$1`,[member]);const before=await fingerprint();const r=await request('admin-update-safety-data',{action:'restore_'+kind,...ids});assert.equal(r.status,400);assert.equal(await fingerprint(),before);});
  }
  await test('safety: post restoration refuses unavailable post',async()=>{await db.query("update posts set status='hidden'");const before=await fingerprint();const r=await request('admin-update-safety-data',{action:'restore_post_hide',userId:member,postId:target});assert.equal(r.status,400);assert.equal(await fingerprint(),before);});
  const commands=[['admin-moderate-content','admin_moderate_content_atomic',{targetType:'post',targetId:target,status:'hidden'}],['moderate-report','admin_moderate_report_atomic',{reportId:report,status:'hidden'}],['admin-update-safety-data','admin_update_safety_atomic',{action:'deactivate_block',blockId:target}]];
  for(const [endpoint,rpc,command]of commands){
    for(const role of ['anon','authenticated'])await test(`${rpc}: direct ${role} has no execute permission`,async()=>{const before=await fingerprint();await db.exec('begin; set local role '+role);try{await assert.rejects(db.query(`select public.${rpc}($1,$2::jsonb)`,[actor,JSON.stringify(command)]),e=>e.code==='42501');}finally{await db.exec('rollback');}assert.equal(await fingerprint(),before);});
    for(const invalid of ['member','suspended','deleted','synthetic','missing','null-role'])await test(`${rpc}: service caller cannot name ${invalid} as actor`,async()=>{let who=actor;if(invalid==='member')who=member;if(invalid==='missing')who=id(999);if(invalid==='null-role')await db.query('update profiles set role=null where user_id=$1',[actor]);if(invalid==='suspended')await db.query("update profiles set status='suspended' where user_id=$1",[actor]);if(invalid==='deleted')await db.query('update profiles set deleted_at=now() where user_id=$1',[actor]);if(invalid==='synthetic')await db.query('update profiles set is_synthetic_user=true where user_id=$1',[actor]);const before=await fingerprint();const r=await client().rpc(rpc,{actor_id_value:who,command_value:command});assert.equal(r.error?.code,'42501');assert.equal(await fingerprint(),before);});
    await test(`${endpoint}: role revoked after Edge check is denied inside transaction`,async()=>{beforeRpc=()=>db.query("update profiles set role='member' where user_id=$1",[actor]);const r=await request(endpoint,command);assert.equal(r.status,403);assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n,0);assert.equal((await db.query('select status from posts')).rows[0].status,'approved');assert.equal((await db.query('select status from reports')).rows[0].status,'pending');assert.equal((await db.query('select deleted_at from blocks')).rows[0].deleted_at,null);});
    await test(`${endpoint}: request actor fields cannot override verified identity`,async()=>{const r=await request(endpoint,{...command,actor_id_value:member,reviewer_id_value:member});assert.equal(r.status,200);assert.equal((await db.query('select admin_id from admin_actions')).rows[0].admin_id,actor);});
    await test(`${endpoint}: malformed and missing IDs reject without writes`,async()=>{for(const value of ['not-a-uuid',id(999)]){const bad={...command,...(command.targetId?{targetId:value}:command.reportId?{reportId:value}:{blockId:value})};const before=await fingerprint();const r=await request(endpoint,bad);assert.equal(r.status,value==='not-a-uuid'?400:404);assert.equal(await fingerprint(),before);}});
  }
  await test('content: profile-photo path still delegates to the existing media transaction',async()=>{const r=await request('admin-moderate-content',{targetType:'profile_photo',targetId:target,status:'hidden'});assert.equal(r.status,200);assert.equal(rpcCalls.length,1);assert.equal(rpcCalls[0].name,'admin_moderate_profile_photo_media');assert.equal(rpcCalls[0].args.reviewer_id_value,actor);});
  await test('content: prototype names and invalid status cannot select a table',async()=>{for(const bad of [{targetType:'__proto__',status:'hidden'},{targetType:'constructor',status:'hidden'},{targetType:'post',status:'active'}]){const before=await fingerprint();const r=await request('admin-moderate-content',{...bad,targetId:target});assert.equal(r.status,400);assert.equal(await fingerprint(),before);}});
}
module.exports = { main };
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
