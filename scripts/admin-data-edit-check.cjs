const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { catalog, sources } = require('./admin-data-edit-catalog.cjs');
const root = path.resolve(__dirname, '..');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor = id(1), member = id(2), target = id(20), configs = catalog();
const candidate = 'supabase/candidates/c03-data-edit-transactions/';
const sqlFiles = ['storage.sql','catalog.sql','operations.sql'].map(name => candidate + name);
const scalarTypes = { text:'text', integer:'integer', float:'double precision', boolean:'boolean', text_array:'text[]', json:'jsonb', date:'date', date_time:'timestamptz' };
const q = name => { assert.match(name,/^[a-z_]+$/); return `"${name}"`; };
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const globals = { Request, Response, TextEncoder, URL, AbortController, setTimeout, clearTimeout, crypto:crypto.webcrypto };
const rows = Object.entries(configs).flatMap(([operation, entries]) => Object.entries(entries).map(([key, config]) => ({ operation, key, config })));
let db, authUser = actor, calls = [], beforeRpc = null, counter = 100;
const requestId = () => id(counter++);
const columns = new Map();
for (const {operation,config} of rows) {
  const fields = columns.get(config.table) || new Map();
  fields.set(operation === 'profile' ? 'user_id' : 'id','uuid primary key default gen_random_uuid()');
  for (const [field,type] of Object.entries(config.fields)) fields.set(field,scalarTypes[type]);
  columns.set(config.table,fields);
}
for (const [field,type] of Object.entries({role:'text',status:'text',deleted_at:'timestamptz',is_synthetic_user:'boolean'})) columns.get('profiles').set(field,type);
for (const {config} of rows.filter(r=>r.operation==='content')) {
  for (const [field,type] of Object.entries({status:'text',deleted_at:'timestamptz',owner_id:'uuid',organizer_id:'uuid',author_id:'uuid',user_id:'uuid',reviewer_id:'uuid',reporter_id:'uuid',provider_id:'uuid',service_id:'uuid',question_id:'uuid',post_id:'uuid',target_user_id:'uuid',target_type:'text',target_id:'uuid'})) columns.get(config.table).set(field,type);
}
const tables = [...columns.keys()];
async function rpc(args, role='service_role') {
  try {
    await db.exec(`begin; set local role ${role};`);
    const value = (await db.query('select public.admin_execute_data_edit($1::uuid,$2::text,$3::uuid,$4::jsonb) value',
      [args.actor_id_value,args.operation_value,args.request_id_value,args.command_value === null ? null : JSON.stringify(args.command_value)])).rows[0].value;
    await db.exec('commit'); return {data:value,error:null};
  } catch(error) { await db.exec('rollback'); return {data:null,error:{code:error.code,message:error.message}}; }
}
const adapter = {
  auth:{getUser:async token=>({data:{user:token==='fixture-token'?{id:authUser}:null},error:null})},
  from(table) {
    assert.equal(table,'profiles','No non-transactional data/audit access');
    let value;
    const chain={select(){return chain;},eq(key,id){assert.equal(key,'user_id');value=id;return chain;},async maybeSingle(){
      calls.push('read-actor');
      return {data:(await db.query('select role,status,deleted_at,is_synthetic_user from profiles where user_id=$1',[value])).rows[0]||null,error:null};
    }};
    return chain;
  },
  async rpc(name,args) { assert.equal(name,'admin_execute_data_edit'); calls.push('atomic-rpc'); if(beforeRpc){const fn=beforeRpc;beforeRpc=null;await fn();} return rpc(args); },
};
const cors = loadSource('supabase/functions/_shared/cors.ts',{globals});
const auth = loadSource('supabase/functions/_shared/supabase.ts',{globals:{...globals,Deno:{env:{get:()=> 'fixture'}}},imports:{'https://esm.sh/@supabase/supabase-js@2':{createClient:()=>adapter}}});
const shared = loadSource('supabase/functions/_shared/admin-data-edit.ts',{globals,imports:{'./cors.ts':cors,'./supabase.ts':auth}});
const handlers={};
for (const [operation,endpoint] of sources) loadSource(`supabase/functions/${endpoint}/index.ts`,{
  globals:{...globals,Deno:{serve:handler=>{handlers[operation]=handler;}}},imports:{'../_shared/admin-data-edit.ts':shared},
});
const dataClient = loadSource('apps/web/app/admin/dataEditClient.ts',{globals});
function input(row,values,recordId) {
  return row.operation==='master'?{table:row.key,id:recordId===undefined?target:recordId,values}
    :row.operation==='profile'?{section:row.key,userId:recordId||member,values}:{targetType:row.key,targetId:recordId||target,values};
}
const sample = type=>({text:'Fixture edit',integer:12,float:12.5,boolean:true,text_array:['Fixture'],json:{fixture:true},date:'2000-01-02',date_time:'2026-10-22T12:00:00.000Z'})[type];
const values = row=>Object.fromEntries(Object.entries(row.config.fields).map(([field,type])=>[field,sample(type)]));
async function request(operation,body,token='fixture-token',method='POST') {
  const response=await handlers[operation](new Request('https://fixture.invalid/edit',{method,headers:token?{Authorization:`Bearer ${token}`}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})}));
  return {status:response.status,body:await response.json().catch(()=>null),response};
}
async function seed() {
  await db.exec("select set_config('test.fail_table','',false)");
  await db.exec('begin');
  await db.exec(`truncate ${tables.map(q).join(',')},admin_actions,c03_data_edits.receipts;`);
  await db.query("insert into profiles(user_id,role,status,is_synthetic_user) values($1,'super_admin','active',false),($2,'member','active',false)",[actor,member]);
  for (const {operation,config} of rows) {
    if(config.table==='profiles')continue;
    if(operation==='profile')await db.query(`insert into ${q(config.table)}(user_id) values($1)`,[member]);
    else if(operation==='master')await db.query(`insert into ${q(config.table)}(id) values($1)`,[target]);
    else await db.query(`insert into ${q(config.table)}(id,status,owner_id,organizer_id,author_id,user_id,reviewer_id,reporter_id,provider_id,service_id,question_id,post_id,target_user_id,target_type,target_id) values($1,'approved',$2,$2,$2,$2,$2,$2,$1,$1,$1,$1,$2,'post',$1)`,[target,member]);
  }
  await db.exec('commit');
  authUser=actor;calls=[];beforeRpc=null;
}
async function fingerprint() {
  const data={};
  for(const name of [...tables,'admin_actions','c03_data_edits.receipts'])data[name]=(await db.query(`select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') value from ${name.includes('.')?name:q(name)} r`)).rows[0].value;
  return hash(JSON.stringify(data));
}
const count=async table=>(await db.query(`select count(*)::int n from ${table}`)).rows[0].n;
function journal() {
  const map=new Map();return {map,get length(){return map.size;},key:index=>[...map.keys()][index]??null,getItem:key=>map.get(key)??null,setItem:(key,value)=>{map.set(key,value);},removeItem:key=>{map.delete(key);}};
}
async function main() {
  const native=process.argv.includes('--port');let opt,connect;
  if(native){
    opt=require('./admin-language-draft-concurrency-check.cjs').options(process.argv.slice(2));
    connect=async()=>{const {Client}=require('pg');const connection=new Client({host:'127.0.0.1',port:opt.port,user:'postgres',database:'postgres',password:opt.password,ssl:false,
      connectionTimeoutMillis:5000,query_timeout:20000,options:'-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000'});connection.on('error',()=>{});await connection.connect();return connection;};
    const connection=await connect();db={query:(...args)=>connection.query(...args),exec:sql=>connection.query(sql),close:()=>connection.end()};
    const identity=(await db.query("select current_setting('data_directory') data,current_setting('cluster_name') cluster,current_setting('listen_addresses') listen,host(inet_server_addr()) host")).rows[0];
    assert.equal(path.resolve(identity.data),opt.data);assert.equal(identity.cluster,'c02_'+opt.run);assert.equal(identity.listen,'127.0.0.1');assert.equal(identity.host,'127.0.0.1');
  }else{db=new PGlite();await db.waitReady;}
  const results=[];
  const test=async(name,fn)=>{await seed();try{await fn();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.message});}console.log(`${results.at(-1).status} ${name}${results.at(-1).detail?' '+results.at(-1).detail:''}`);};
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    for(const [table,fields]of columns)await db.exec(`create table ${q(table)}(${[...fields].map(([field,type])=>`${q(field)} ${type}`).join(',')});`);
    await db.exec(`create table admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid not null,action text,target_type text,target_id uuid,metadata jsonb);
      create function public.is_visible_moderation_target(kind text,target uuid) returns boolean language sql as $$ select kind='post' and exists(select 1 from posts where id=target and status='approved' and deleted_at is null) $$;`);
    for(const file of sqlFiles)await db.exec(fs.readFileSync(path.join(root,file),'utf8'));
    await db.exec(`create function public.fail_fixture() returns trigger language plpgsql as $$ begin if current_setting('test.fail_table',true)=TG_TABLE_NAME then raise exception 'injected failure'; end if; return new; end; $$;
      create trigger injected_failure before insert on admin_actions for each row execute function public.fail_fixture();
      create trigger injected_failure before insert on c03_data_edits.receipts for each row execute function public.fail_fixture();`);
    for(const row of rows){
      const label=`${row.operation}/${row.key}`,command=input(row,values(row));
      await test(`${label}: whitelisted typed edit and actor-bound audit`,async()=>{
        const rid=requestId(),r=await request(row.operation,{...command,phase:'execute',requestId:rid});
        assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.data.outcome,'applied');assert.equal(await count('admin_actions'),1);assert.equal(await count('c03_data_edits.receipts'),1);
        const audit=(await db.query('select * from admin_actions')).rows[0];assert.equal(audit.admin_id,actor);assert.equal(audit.metadata.requestId,rid);assert.deepEqual(audit.metadata.fields,Object.keys(values(row)).sort());assert.equal(audit.metadata.values,undefined);
        const saved=(await db.query(`select to_jsonb(r) value from ${q(row.config.table)} r where ${row.operation==='profile'?'user_id':'id'}=$1`,[row.operation==='profile'?member:target])).rows[0].value;
        for(const[field,type]of Object.entries(row.config.fields)) { if(type==='date_time'||type==='date')assert.equal(new Date(saved[field]).toISOString(),new Date(sample(type)).toISOString());else assert.deepEqual(saved[field],sample(type),field); }
      });
      for(const fault of ['admin_actions','receipts'])await test(`${label}: ${fault} failure rolls back all writes`,async()=>{
        const before=await fingerprint();await db.query("select set_config('test.fail_table',$1,false)",[fault]);const r=await request(row.operation,{...command,phase:'execute',requestId:requestId()});
        assert.equal(r.status,503);assert.equal(r.body.code,'C03_EDIT_UNCONFIRMED');assert.equal(await fingerprint(),before);
      });
      await test(`${label}: replay and opaque receipt lookup do not duplicate`,async()=>{
        const rid=requestId(),body={...command,phase:'execute',requestId:rid};const first=await request(row.operation,body);assert.equal(first.status,200);
        const before=await fingerprint();const second=await request(row.operation,body);assert.deepEqual(second.body,first.body);
        const lookup=await request(row.operation,{phase:'receipt',requestId:rid});assert.deepEqual(lookup.body,first.body);assert.equal(await fingerprint(),before);
      });
      await test(`${label}: SQL rejects non-whitelisted fields`,async()=>{
        const before=await fingerprint();const r=await rpc({actor_id_value:actor,operation_value:row.operation,request_id_value:requestId(),command_value:{key:row.key,targetId:row.operation==='profile'?member:target,values:{role:'super_admin'}}});
        assert.equal(r.error?.message,'C03_EDIT_INVALID');assert.equal(await fingerprint(),before);
      });
    }
    const mainRows=['master','profile','content'].map(operation=>rows.find(r=>r.operation===operation&&r.key===({master:'event_categories',profile:'location',content:'event'})[operation]));
    for(const row of mainRows){
      for(const denial of ['anonymous','invalid-token','member','suspended','deleted','synthetic','missing-profile'])await test(`${row.operation}: ${denial} denied before transaction`,async()=>{
        let token='fixture-token';if(denial==='anonymous')token='';if(denial==='invalid-token')token='expired';if(denial==='member')authUser=member;if(denial==='missing-profile')authUser=id(99);
        if(denial==='suspended')await db.query("update profiles set status='suspended' where user_id=$1",[actor]);
        if(denial==='deleted')await db.query('update profiles set deleted_at=now() where user_id=$1',[actor]);
        if(denial==='synthetic')await db.query('update profiles set is_synthetic_user=true where user_id=$1',[actor]);
        const before=await fingerprint(),r=await request(row.operation,{...input(row,values(row)),phase:'execute',requestId:requestId()},token);
        assert.equal(r.status,['anonymous','invalid-token'].includes(denial)?401:403);assert.equal(await fingerprint(),before);assert.equal(calls.includes('atomic-rpc'),false);
      });
      await test(`${row.operation}: role revoked between Edge check and SQL is denied`,async()=>{
        beforeRpc=()=>db.query("update profiles set role='member' where user_id=$1",[actor]);const r=await request(row.operation,{...input(row,values(row)),phase:'execute',requestId:requestId()});
        assert.equal(r.status,403);assert.equal(await count('admin_actions'),0);assert.equal(await count('c03_data_edits.receipts'),0);
      });
      await test(`${row.operation}: receipt settles absent attempt and fences late original`,async()=>{
        const rid=requestId(),lookup=await request(row.operation,{phase:'receipt',requestId:rid});assert.equal(lookup.body.data.outcome,'not_applied');
        const before=await fingerprint(),late=await request(row.operation,{...input(row,values(row)),phase:'execute',requestId:rid});assert.deepEqual(late.body,lookup.body);assert.equal(await fingerprint(),before);assert.equal(await count('admin_actions'),0);
      });
      await test(`${row.operation}: changed payload cannot reuse receipt`,async()=>{
        const rid=requestId(),command=input(row,values(row));assert.equal((await request(row.operation,{...command,phase:'execute',requestId:rid})).status,200);
        const field=Object.keys(command.values).find(field=>row.config.fields[field]==='text');command.values[field]='Different';const before=await fingerprint();
        const changed=await request(row.operation,{...command,phase:'execute',requestId:rid});assert.equal(changed.status,409);assert.equal(changed.body.code,'C03_EDIT_REPLAY_CONFLICT');assert.equal(await fingerprint(),before);
      });
      for(const body of [null,[],{phase:'execute'}, {...input(row,{}),phase:'execute',requestId:id(7)}, {...input(row,[]),phase:'execute',requestId:id(7)}, {phase:'receipt',requestId:id(7),actorId:member}])await test(`${row.operation}: invalid envelope ${JSON.stringify(body).slice(0,80)}`,async()=>{
        const before=await fingerprint(),r=await request(row.operation,body);assert.equal(r.status,400);assert.equal(await fingerprint(),before);assert.equal(calls.includes('atomic-rpc'),false);
      });
    }
    for(const key of ['membership_plans','feature_flags'])await test(`${key}: admin cannot edit super-admin-only data`,async()=>{
      const row=rows.find(r=>r.key===key);await db.query("update profiles set role='admin' where user_id=$1",[actor]);const before=await fingerprint();const r=await request('master',{...input(row,values(row)),phase:'execute',requestId:requestId()});assert.equal(r.status,403);assert.equal(await fingerprint(),before);
    });
    for(const role of ['anon','authenticated'])await test(`${role}: RPC and receipt tables remain private`,async()=>{
      const r=await rpc({actor_id_value:actor,operation_value:'master',request_id_value:requestId(),command_value:null},role);assert.equal(r.error?.code,'42501');
      await db.exec(`begin;set local role ${role}`);try{await assert.rejects(db.query('select * from c03_data_edits.receipts'),e=>e.code==='42501');}finally{await db.exec('rollback');}
    });
    for(const row of rows.filter(r=>r.operation!=='master'))for(const lifecycle of ['suspended','synthetic','deleted'])await test(`${row.operation}/${row.key}: owner ${lifecycle} blocks edit`,async()=>{
      await db.query(lifecycle==='suspended'?"update profiles set status='suspended' where user_id=$1":lifecycle==='synthetic'?'update profiles set is_synthetic_user=true where user_id=$1':'update profiles set deleted_at=now() where user_id=$1',[member]);
      const before=await fingerprint();const r=await request(row.operation,{...input(row,values(row)),phase:'execute',requestId:requestId()});assert.equal(r.status,409);assert.equal(await fingerprint(),before);
    });
    for(const [kind,parent]of [['service','service_providers'],['service_offering','service_providers'],['service_review','services'],['answer','questions'],['post_comment','posts']])await test(`${kind}: deleted parent blocks edit`,async()=>{
      await db.query(`update ${q(parent)} set deleted_at=now()`);const row=rows.find(r=>r.key===kind&&r.operation==='content'),before=await fingerprint();const r=await request('content',{...input(row,values(row)),phase:'execute',requestId:requestId()});assert.equal(r.status,409);assert.equal(await fingerprint(),before);
    });
    await test('report: invisible target is not editable',async()=>{
      await db.exec("update posts set status='hidden'");const row=rows.find(r=>r.key==='report'),before=await fingerprint();assert.equal((await request('content',{...input(row,values(row)),phase:'execute',requestId:requestId()})).status,409);assert.equal(await fingerprint(),before);
    });
    for(const row of mainRows)await test(`${row.operation}: missing target is never a false success`,async()=>{
      const before=await fingerprint(),r=await request(row.operation,{...input(row,values(row),id(99)),phase:'execute',requestId:requestId()});assert.equal(r.status,404);assert.equal(await fingerprint(),before);
    });
    await test('master create: exactly one row/audit after replay',async()=>{
      const row=mainRows[0],body={...input(row,values(row),null),phase:'execute',requestId:requestId()};const first=await request('master',body);assert.equal(first.status,200);assert.equal(first.body.data.result.saved,true);
      assert.deepEqual((await request('master',body)).body,first.body);assert.equal(await count('event_categories'),2);assert.equal(await count('admin_actions'),1);
    });
    await test('profile upsert: absent child is inserted once',async()=>{
      await db.exec('truncate user_locations');const row=mainRows[1],body={...input(row,values(row)),phase:'execute',requestId:requestId()};assert.equal((await request('profile',body)).status,200);assert.equal((await request('profile',body)).status,200);assert.equal(await count('user_locations'),1);assert.equal(await count('admin_actions'),1);
    });
    for(const row of mainRows)await test(`${row.operation}: actual client lost response, reload, private receipt recovery`,async()=>{
      const store=journal();let dropped=false;
      const transport={auth:{getSession:async()=>({data:{session:{user:{id:actor},access_token:'fixture-token'}},error:null})},functions:{invoke:async(name,options)=>{
        assert.equal(name,sources.find(([operation])=>operation===row.operation)[1]);const r=await request(row.operation,options.body);
        if(!dropped){dropped=true;throw new Error('Lost result after commit');}
        return r.status===200?{data:r.body,error:null}:{data:null,error:{context:r.response}};
      }}};
      const first=dataClient.createDataEditClient(transport,actor,store,'https://fixture.invalid');
      await assert.rejects(first.execute(row.operation,input(row,values(row),row.operation==='master'?null:undefined)),/C03_EDIT_UNCONFIRMED/);
      assert.equal(first.pending().length,1);const saved=[...store.map.values()][0];assert.equal(saved.includes('Fixture'),false);assert.equal(saved.includes('values'),false);assert.equal(saved.includes('fixture-token'),false);
      first.close();const second=dataClient.createDataEditClient(transport,actor,store,'https://fixture.invalid');const rid=second.pending()[0].requestId;
      await assert.rejects(second.execute(row.operation,input(row,values(row))),/C03_EDIT_PENDING/);
      const outcome=await second.resolve(rid);assert.equal(outcome.applied,true);assert.equal(second.pending().length,0);assert.equal(await count('admin_actions'),1);second.close();
    });
    await require('./admin-data-edit-client-check.cjs').check({test,loadSource,globals,actor,member,journal});
    if(native)await require('./admin-data-edit-concurrency-check.cjs').check({test,connect,db,actor,member,target,requestId,count});
  } finally { await db.close(); }
  const files=[...sqlFiles,...sources.map(([,endpoint])=>`supabase/functions/${endpoint}/index.ts`),'supabase/functions/_shared/admin-data-edit.ts','supabase/functions/_shared/supabase.ts','apps/web/app/admin/dataEditClient.ts','apps/web/app/admin/useDataEdits.tsx','apps/web/app/admin/page.tsx','scripts/admin-data-edit-check.cjs','scripts/admin-data-edit-client-check.cjs','scripts/admin-data-edit-catalog.cjs',...(native?['scripts/admin-data-edit-concurrency-check.cjs','scripts/admin-language-draft-concurrency-check.ps1']:[])];
  const report={taskId:'C03',observedAt:new Date().toISOString(),status:results.some(r=>r.status==='FAIL')?'FAIL':'PASS',passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,
    scope:'Actual three Edge handlers, shared active-admin gate, SQL candidate and client executed with a synthetic Auth/transport adapter and 28 typed editor configurations. '+(native?'Disposable loopback PostgreSQL with separate TCP sessions and observed blocking locks.':'Portable PostgreSQL; no concurrent-server lock proof.')+' No live access or data.',
    limits:['Not a full hosted schema or Edge-runtime test.','Not a real Auth role transition.','No browser/physical-device acceptance, deployment, account or production changes.'],
    sources:files.map(file=>({file,sha256:hash(fs.readFileSync(path.join(root,file)))})),results};
  if(process.argv.includes('--record')){const folder=path.join(root,'docs/verification/rea-admin-edit-2026-10-22');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'local-check.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  if(native){fs.mkdirSync(path.dirname(opt.out),{recursive:true});fs.writeFileSync(opt.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
