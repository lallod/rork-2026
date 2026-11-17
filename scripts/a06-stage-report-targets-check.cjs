const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {isDeepStrictEqual}=require('node:util');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied,schemaOnly}=require('./a06-activate-stage-report-targets.cjs');
const {loadSource,evaluate,ts}=require('./lib/isolated-source-test.cjs');
const PURPOSE='a06_private_reports_http',ORIGIN=`https://${STAGING_REF}.supabase.co`;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateRun(env,args){packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.deepEqual(args,['--disposable-fixtures','--confirm-cleanup']);}
function validateFixture(row,f,runId){
  assert.ok(row&&UUID.test(row.id)&&UUID.test(runId));assert.ok(!f.id||row.id===f.id);assert.equal(row.email,f.email);
  assert.equal(row.purpose,PURPOSE);assert.equal(row.run_id,runId);assert.ok(!row.role||row.role==='member','Never touch an administrator');
}
function validateRequest(route,{method,token,body},s){
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(token===s.service){
    if(route==='/auth/v1/admin/users'&&method==='POST'){
      assert.ok(s.fixtures.some(f=>f.email===body.email));
      assert.match(body.email,new RegExp(`^a06-report-(sender|recipient|outsider)-${s.runId}@qa\\.invalid$`));
      assert.equal(body.email_confirm,true);assert.equal(body.app_metadata,undefined);
      assert.deepEqual(body.user_metadata,{purpose:PURPOSE,run_id:s.runId,display_name:'A06 report fixture'});return;
    }
    const id=route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method==='DELETE'&&UUID.test(id||'')&&s.fixtures.some(f=>f.id===id&&f.cleanupValidated));return;
  }
  if(route==='/auth/v1/token?grant_type=password'){
    assert.equal(method,'POST');assert.equal(token,s.anon);assert.ok(s.fixtures.some(f=>f.email===body.email));return;
  }
  assert.ok(token===s.anon||s.fixtures.some(f=>f.token===token));
  if(route==='/auth/v1/user'){assert.equal(method,'GET');return;}
  assert.ok(['/rest/v1/reports','/rest/v1/messages','/rest/v1/conversations'].includes(u.pathname));
  assert.ok(['GET','POST','PATCH'].includes(method));
  if(method==='POST'){
    assert.equal(u.pathname,'/rest/v1/reports');assert.ok(s.fixtures.some(f=>f.id===body.reporter_id));
    assert.ok(s.ids.has(body.target_id?.replace(/^ai:/,'')));assert.ok(['message','conversation'].includes(body.target_type));
    assert.ok(!body.id||s.ids.has(body.id));assert.ok(!body.evidence_media_asset_ids?.length);
    assert.ok(Object.keys(body).every(k=>['id','reporter_id','target_type','target_id','target_user_id','reason','category','severity','details','status','evidence_media_asset_ids'].includes(k)));
    assert.ok(body.target_user_id==null);return;
  }
  const filter=u.searchParams.get('id');assert.ok(filter?.startsWith('eq.')&&s.ids.has(filter.slice(3)),'Exact registered record required');
  if(method==='PATCH'){assert.equal(u.pathname,'/rest/v1/reports');assert.ok(Object.keys(body).every(k=>['target_id','details'].includes(k)));if(body.target_id)assert.ok(s.ids.has(body.target_id));}
}
function appReporter(client,f){
  const root='rork-2026-main/expo/lib/api/',file=root+'syntheticActivity.ts';
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes=source.statements.filter(n=>ts.isFunctionDeclaration(n)&&['isSyntheticActivityId','rawSyntheticActivityId'].includes(n.name?.text));
  assert.equal(nodes.length,2);
  const aliases=evaluate(`const SYNTHETIC_ACTIVITY_PREFIX='ai:';${nodes.map(n=>n.getText(source)).join('\n')};module.exports={rawSyntheticActivityId};`,file);
  return loadSource(root+'reports.ts',{imports:{
    '@/lib/api/client':{apiClient:{post(){throw Error('API-only path excluded');}}},
    '@/lib/supabase/client':{isSupabaseAuthEnabled:()=>true,supabase:{auth:{getUser:()=>client.auth.getUser(f.token)}}},
    '@/lib/api/syntheticActivity':aliases,
    './publicationAccount':{withPublicationAccount:async(userId,run)=>{assert.equal(userId,f.id);return run({userId,client,assertCurrent(){assert.equal(userId,f.id);}});}},
  }}).createLiveReport;
}
async function main(){
  validateRun(process.env,process.argv.slice(2));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const {createClient}=createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret=k=>{const value=new Entry(k,STAGING_REF).getPassword();assert.ok(value);return value;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),fixtures:[],ids:new Set(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const fresh=()=>{const id=crypto.randomUUID();s.ids.add(id);return id;};
  const ids={conversation:fresh(),message:fresh(),missing:fresh()};
  const directory=path.join('tmp/a06-report-target-http',s.runId);fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06',projectRef:STAGING_REF,runId:s.runId,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),
    migration:{version:VERSION,sha256:SOURCE_SHA},checks:[],cleanup:[],limits:['Actual Auth JWT/HTTP and app createLiveReport/alias function; fixture account wrapper, not native UI.',
      'Three new ordinary hidden fixture profiles. Only their reports/conversation/message and block/account state tested.',
      'No Storage files, existing admin/MFA, production, flags, workers, schedules or external providers modified.']};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  const check=(name,pass)=>{report.checks.push({name,status:pass?'PASS':'FAIL'});save();assert.ok(pass,name);};
  const record=(route,data)=>{if(route.startsWith('/rest/v1/reports'))for(const row of Array.isArray(data)?data:[data])if(UUID.test(row?.id||''))s.ids.add(row.id);};
  const request=async(route,{method='GET',token=s.anon,body}={})=>{
    validateRequest(route,{method,token,body},s);
    const response=await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{apikey:token===s.service?s.service:s.anon,Authorization:`Bearer ${token}`,'Content-Type':'application/json',Prefer:'return=representation'},
      body:body?JSON.stringify(body):undefined});
    let data;try{data=await response.json();}catch{data=null;}
    if(response.ok)record(route,data);return {status:response.status,data};
  };
  const must=r=>{assert.ok([200,201,204].includes(r.status),`HTTP ${r.status}: ${r.data?.code??r.data?.error??'unknown'}`);return r.data;};
  const guardedFetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url),headers=new Headers(init.headers);
    assert.equal(url.origin,ORIGIN);
    validateRequest(url.pathname+url.search,{method:init.method??'GET',token:headers.get('Authorization')?.replace(/^Bearer /,''),body:typeof init.body==='string'?JSON.parse(init.body):undefined},s);
    const response=await fetch(input,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(response.ok&&url.pathname==='/rest/v1/reports')record(url.pathname,await response.clone().json());return response;
  };
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const direct=(who,type,target,patch={})=>request('/rest/v1/reports',{method:'POST',token:who?.token,body:{id:fresh(),reporter_id:who?.id??s.fixtures[0].id,target_type:type,target_id:target,category:'other',reason:'A06 fixture',severity:'medium',...patch}});
  const app=(who,type,target)=>who.report({entityType:type,entityId:target,category:'other',reason:'A06 fixture'},who.id);
  const rejected=async(name,run)=>{let error;try{await run();}catch(e){error=e;}check(name,!!error&&/Report target is not available to this reporter/.test(error.message));};
  let before,phase='preflight';save();
  try{
    await db.connect();await observer.connect();before=await readState(observer);validateApplied(before,fs.readFileSync(FILE,'utf8'));
    report.beforeFingerprint=hash(JSON.stringify(before));fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    assert.ok(!before.core.triggers.some(row=>/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)));
    phase='fixtures';
    for(const label of ['sender','recipient','outsider']){
      const f={label,email:`a06-report-${label}-${s.runId}@qa.invalid`};s.fixtures.push(f);
      const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 report fixture'}}})).id;
      assert.ok(UUID.test(f.id));s.ids.add(f.id);validateFixture((await identity(f.email)).rows[0],f,s.runId);
      report.fixtures=s.fixtures.map(({id,label})=>({id,label}));save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));assert.equal(session.user.id,f.id);f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));
      check(`${label}: ordinary authenticated JWT`,claims.role==='authenticated'&&claims.sub===f.id);
      const client=createClient(ORIGIN,s.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${f.token}`},fetch:guardedFetch}});
      f.report=appReporter(client,f);
    }
    const [sender,recipient,outsider]=s.fixtures;
    await db.query('insert into public.conversations(id) values($1)',[ids.conversation]);
    await db.query('insert into public.conversation_members(conversation_id,user_id) values($1,$2),($1,$3)',[ids.conversation,sender.id,recipient.id]);
    await db.query("insert into public.messages(id,conversation_id,sender_id,body) values($1,$2,$3,'A06 private report fixture')",[ids.message,ids.conversation,sender.id]);
    phase='http-contracts';
    for(const type of ['conversation','message']){
      const target=ids[type];
      for(const f of [sender,recipient]){
        const id=await app(f,type,target);s.ids.add(id);
        const row=(await observer.query('select reporter_id,target_type,target_id from public.reports where id=$1',[id])).rows[0];
        check(`${type}: ${f.label} app submission binds exact target`,isDeepStrictEqual(row,{reporter_id:f.id,target_type:type,target_id:target}));
        check(`${type}: ${f.label} reads own receipt`,must(await request(`/rest/v1/reports?id=eq.${id}&select=id`,{token:f.token})).length===1);
        check(`${type}: outsider cannot read report`,must(await request(`/rest/v1/reports?id=eq.${id}&select=id`,{token:outsider.token})).length===0);
        const anon=await request(`/rest/v1/reports?id=eq.${id}&select=id`);
        check(`${type}: anonymous cannot read report`,[401,403].includes(anon.status)||(anon.status===200&&anon.data.length===0));
        const patch=await request(`/rest/v1/reports?id=eq.${id}`,{method:'PATCH',token:f.token,body:{target_id:ids.missing}});
        check(`${type}: member cannot retarget stored report`,[401,403].includes(patch.status)||(patch.status===200&&patch.data.length===0));
        check(`${type}: original report target retained`,(await observer.query('select target_id from public.reports where id=$1',[id])).rows[0].target_id===target);
      }
      check(`${type}: outsider cannot read private original`,must(await request(`/rest/v1/${type==='message'?'messages':'conversations'}?id=eq.${target}&select=id`,{token:outsider.token})).length===0);
      await rejected(`${type}: app rejects outsider`,()=>app(outsider,type,target));
      const bad=await direct(outsider,type,target);check(`${type}: direct nonmember insert denied`,bad.status===403&&bad.data?.code==='42501');
      const forged=await direct(outsider,type,target,{reporter_id:sender.id});check(`${type}: reporter impersonation denied`,forged.status===403&&forged.data?.code==='42501');
      const anon=await direct(null,type,target);check(`${type}: anonymous insert denied`,[401,403].includes(anon.status));
      for(const invalid of [ids.missing,ids[type==='message'?'conversation':'message']]){
        const r=await direct(sender,type,invalid);check(`${type}: nonexistent/wrong-kind target denied`,[400,403].includes(r.status)&&['P0001','42501'].includes(r.data?.code));
      }
      const alias=await direct(sender,type,`ai:${target}`);check(`${type}: raw prefixed UUID denied`,alias.status===400&&alias.data?.code==='22P02');
      await db.query('delete from public.conversation_members where conversation_id=$1 and user_id=$2',[ids.conversation,recipient.id]);
      try{await rejected(`${type}: removed member denied`,()=>app(recipient,type,target));}
      finally{await db.query('insert into public.conversation_members(conversation_id,user_id) values($1,$2)',[ids.conversation,recipient.id]);}
      for(const [blocker,blocked] of [[sender.id,recipient.id],[recipient.id,sender.id]]){
        await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[blocker,blocked]);
        try{
          check(`${type}: member reports after ${blocker===sender.id?'sender':'recipient'} block`,UUID.test(await app(recipient,type,target)));
          await rejected(`${type}: block does not admit outsider`,()=>app(outsider,type,target));
        }finally{await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2',[blocker,blocked]);}
      }
    }
    check('No unauthorized reporter rows persisted',(await observer.query('select count(*)::int as n from public.reports where reporter_id=$1',[outsider.id])).rows[0].n===0);
  }catch(error){report.failure={phase,message:error.message};}
  finally{
    try{
      for(const f of s.fixtures){const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(rows.length){validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;}}
      const users=s.fixtures.filter(f=>f.cleanupValidated).map(f=>f.id);
      if(users.length){
        await db.query('delete from public.reports where reporter_id=any($1::uuid[])',[users]);
        const found=(await observer.query('select id from public.conversations where id=$1',[ids.conversation])).rows;
        if(found.length){
          const members=(await observer.query('select user_id from public.conversation_members where conversation_id=$1',[ids.conversation])).rows;
          assert.ok(members.every(row=>users.includes(row.user_id)),'Conversation contains nonfixture participant');
          const messages=(await observer.query('select sender_id from public.messages where conversation_id=$1',[ids.conversation])).rows;
          assert.ok(messages.every(row=>users.includes(row.sender_id)));
          await db.query('delete from public.conversations where id=$1',[ids.conversation]);
        }
      }
      for(const f of s.fixtures){
        if(!f.cleanupValidated){report.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.reports where reporter_id=$1) as reports,(select count(*)::int from public.messages where sender_id=$1) as messages,
          (select count(*)::int from public.conversations where id=$2) as conversations,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id,ids.conversation])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residues remain');report.cleanup.push({label:f.label,status:'PASS',residue});save();
      }
    }catch(error){report.cleanup.push({status:'FAIL',message:error.message});}
    if(before)try{
      const after=await readState(observer);validateApplied(after,fs.readFileSync(FILE,'utf8'));
      report.afterFingerprint=hash(JSON.stringify(after));
      check('Activated schema, grants, flags and ledger unchanged by tests',isDeepStrictEqual(schemaOnly(after.core),schemaOnly(before.core))&&isDeepStrictEqual(after.ledger,before.ledger));
      check('Existing data, reports, identities, MFA and queues unchanged after cleanup',isDeepStrictEqual(after,before));
      fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');
    }catch(error){report.afterFailure=error.message;}
    await db.end();await observer.end();report.finishedAt=new Date().toISOString();
    report.status=report.failure||report.afterFailure||report.cleanup.some(x=>x.status==='FAIL')||report.checks.some(x=>x.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({status:report.status,runId:s.runId,checks:report.checks.length,failure:report.failure,cleanup:report.cleanup,evidence:directory},null,2));
    if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest,appReporter};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
