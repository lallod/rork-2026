const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {isDeepStrictEqual}=require('node:util');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied,schemaOnly}=require('./a06-activate-stage-report-parent.cjs');
const {appReporter}=require('./a06-stage-report-targets-check.cjs');
const PURPOSE='a06_report_parent_http',ORIGIN=`https://${STAGING_REF}.supabase.co`;
const TYPES=['comment','post_comment','answer','service_review'];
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
      assert.match(body.email,new RegExp(`^a06-parent-report-(sender|recipient|outsider)-${s.runId}@qa\\.invalid$`));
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
  assert.equal(u.pathname,'/rest/v1/reports');
  assert.ok(['GET','POST'].includes(method));
  if(method==='POST'){
    assert.equal(u.pathname,'/rest/v1/reports');assert.ok(s.fixtures.some(f=>f.id===body.reporter_id));
    assert.ok(s.targets.has(body.target_id?.replace(/^ai:/,'')));assert.ok(TYPES.includes(body.target_type));
    assert.ok(!body.id||s.ids.has(body.id));assert.ok(!body.evidence_media_asset_ids?.length);
    assert.ok(Object.keys(body).every(k=>['id','reporter_id','target_type','target_id','target_user_id','reason','category','severity','details','evidence_media_asset_ids'].includes(k)));
    assert.ok(body.target_user_id==null||s.fixtures.some(f=>f.id===body.target_user_id));
    return;
  }
  const filter=u.searchParams.get('id');assert.ok(filter?.startsWith('eq.')&&s.ids.has(filter.slice(3)),'Exact registered record required');
}
async function main(){
  validateRun(process.env,process.argv.slice(2));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const {createClient}=createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret=k=>{const value=new Entry(k,STAGING_REF).getPassword();assert.ok(value);return value;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),fixtures:[],ids:new Set(),targets:new Set(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role')};
  const fresh=()=>{const id=crypto.randomUUID();s.ids.add(id);return id;};
  const ids={actor:fresh(),parentActor:fresh(),wrong:fresh()};
  const fixtures=['post_comment','answer','service_review'].map(kind=>({kind,parent:fresh(),child:fresh()}));
  for(const f of fixtures)s.targets.add(f.child);
  const directory=path.join('tmp/a06-report-parent-http',s.runId);fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06',projectRef:STAGING_REF,runId:s.runId,startedAt:new Date().toISOString(),sourceSha256:hash(fs.readFileSync(__filename)),
    migration:{version:VERSION,sha256:SOURCE_SHA},checks:[],cleanup:[],limits:['Actual Auth JWT/HTTP and app createLiveReport/alias function; fixture account wrapper, not native UI.',
      'Two ordinary Auth accounts and two synthetic fixture actors with their own parent/child activities. No existing AI records modified.',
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
  const app=(who,type,target)=>who.report({entityType:type,entityId:target,isSyntheticTarget:true,category:'other',reason:'A06 fixture'},who.id);
  
  let before,phase='preflight';save();
  try{
    await db.connect();await observer.connect();before=await readState(observer);validateApplied(before,fs.readFileSync(FILE,'utf8'));
    report.beforeFingerprint=hash(JSON.stringify(before));fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    assert.ok(!before.core.core.core.core.previous.core.triggers.some(row=>/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)));
    phase='fixtures';
    for(const label of ['sender','outsider']){
      const f={label,email:`a06-parent-report-${label}-${s.runId}@qa.invalid`};s.fixtures.push(f);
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
    const [sender,outsider]=s.fixtures;
    phase='synthetic-fixtures';
    report.syntheticFixtures={...ids,activities:fixtures};save();
    for(const [label,id]of [['child',ids.actor],['parent',ids.parentActor]]){
      await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||
        jsonb_build_object('id',$1::text,'identity_key',$2::text,'display_name','A06 AI report fixture'))).*
        from public.beta_synthetic_profiles p where status='available' and not (id=any($3::uuid[])) order by id limit 1`,
        [id,'a06-report-'+s.runId+'-'+label,[ids.actor,ids.parentActor]]);
    }
    await db.query(`insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at)
      values($1,$2,$3,'story','{}',false,'available',now())`,[ids.wrong,'a06-report-'+s.runId+'-wrong',ids.parentActor]);
    for(const f of fixtures){
      const parentType={post_comment:'post',answer:'question',service_review:'service'}[f.kind];
      await db.query(`insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at)
        values($1,$2,$3,$4,'{}',true,'available',now())`,[f.parent,'a06-report-'+s.runId+'-'+parentType,ids.parentActor,parentType]);
      await db.query(`insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at)
        values($1,$2,$3,$4,$5,'{}',true,'available',now())`,[f.child,'a06-report-'+s.runId+'-'+f.kind,ids.actor,f.kind,f.parent]);
    }
    phase='http-contracts';
    const deniedApp=async(name,type,id)=>{
      let error;try{await app(sender,type,id);}catch(e){error=e;}
      check(name,!!error&&/Pending report target is not visible/.test(error.message));
    };
    for(const type of TYPES){
      const f=fixtures.find(x=>x.kind===(type==='comment'?'post_comment':type));
      const reportIds=[];
      for(const prefix of ['', 'ai:']){
        const recordId=await app(sender,type,prefix+f.child);reportIds.push(recordId);
        const row=(await observer.query('select reporter_id,target_type,target_id,target_user_id from public.reports where id=$1',[recordId])).rows[0];
        check(type+': '+(prefix?'alias':'raw')+' submission targets exact child',isDeepStrictEqual(row,{reporter_id:sender.id,target_type:type,target_id:f.child,target_user_id:null}));
        check(type+': own receipt readable',must(await request('/rest/v1/reports?id=eq.'+recordId+'&select=id',{token:sender.token})).length===1);
      }
      const beforeCount=(await observer.query('select count(*)::int as n from public.reports where reporter_id=$1',[sender.id])).rows[0].n;
      for(const mode of ['parent-paused','parent-hidden','parent-actor-paused','no-parent','wrong-parent','child-hidden','child-paused']){
        try{
          if(mode==='parent-paused')await db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[f.parent]);
          if(mode==='parent-hidden')await db.query("update public.beta_synthetic_activities set visible_to_users=false where id=$1",[f.parent]);
          if(mode==='parent-actor-paused')await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor]);
          if(mode==='no-parent'||mode==='wrong-parent')await db.query('update public.beta_synthetic_activities set parent_activity_id=$1 where id=$2',[mode==='no-parent'?null:ids.wrong,f.child]);
          if(mode==='child-hidden')await db.query("update public.beta_synthetic_activities set visible_to_users=false where id=$1",[f.child]);
          if(mode==='child-paused')await db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[f.child]);
          const denied=await direct(sender,type,f.child);
          check(type+': '+mode+' direct write denied',[400,403].includes(denied.status)&&['P0001','42501'].includes(denied.data?.code)&&/Pending report target is not visible/.test(denied.data.message));
          await deniedApp(type+': '+mode+' app surfaces failure',type,'ai:'+f.child);
          if(mode==='parent-paused'){
            await db.query('begin');
            try{
              await db.query("select set_config('request.jwt.claim.sub',$1,true)",[sender.id]);
              await db.query("update public.reports set target_id=target_id,resolution_note='Fixture review' where id=$1",[reportIds[0]]);
              await db.query('commit');
            }catch(error){await db.query('rollback');throw error;}
            check(type+': historical case still reviewable',(await observer.query('select resolution_note from public.reports where id=$1',[reportIds[0]])).rows[0].resolution_note==='Fixture review');
          }
        }finally{
          await db.query("update public.beta_synthetic_activities set status='available',visible_to_users=true where id=$1",[f.parent]);
          await db.query("update public.beta_synthetic_activities set status='available',visible_to_users=true,parent_activity_id=$1 where id=$2",[f.parent,f.child]);
          await db.query("update public.beta_synthetic_profiles set status='available' where id=$1",[ids.parentActor]);
        }
      }
      check(type+': rejected attempts stored no new reports',(await observer.query('select count(*)::int as n from public.reports where reporter_id=$1',[sender.id])).rows[0].n===beforeCount);
      check(type+': reporting works after parent restored',UUID.test(await app(sender,type,f.child)));
      check(type+': outsider cannot read receipt',must(await request('/rest/v1/reports?id=eq.'+reportIds[0]+'&select=id',{token:outsider.token})).length===0);
      const anon=await request('/rest/v1/reports?id=eq.'+reportIds[0]+'&select=id');
      check(type+': anonymous cannot read receipt',[401,403].includes(anon.status)||(anon.status===200&&anon.data.length===0));
      const forged=await direct(outsider,type,f.child,{reporter_id:sender.id});
      check(type+': impersonation denied',forged.status===403&&forged.data?.code==='42501');
    }
  }catch(error){report.failure={phase,message:error.message};}
  finally{
    try{
      for(const f of s.fixtures){const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(rows.length){validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;}}
      const users=s.fixtures.filter(f=>f.cleanupValidated).map(f=>f.id);
      if(users.length){
        await db.query('delete from public.reports where reporter_id=any($1::uuid[])',[users]);
      }
      for(const [label,id]of [['child',ids.actor],['parent',ids.parentActor]]){
        const row=(await observer.query('select identity_key from public.beta_synthetic_profiles where id=$1',[id])).rows[0];
        if(row){
          assert.equal(row.identity_key,'a06-report-'+s.runId+'-'+label,'Only own synthetic fixture may be removed');
          await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[id,row.identity_key]);
        }
      }
      const aiResidue=(await observer.query(`select
        (select count(*)::int from public.beta_synthetic_profiles where id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.beta_synthetic_activities where id=any($2::uuid[])) as activities`,
        [[ids.actor,ids.parentActor],[ids.wrong,...fixtures.flatMap(f=>[f.parent,f.child])]])).rows[0];
      check('All synthetic fixture rows removed',Object.values(aiResidue).every(n=>n===0));
      for(const f of s.fixtures){
        if(!f.cleanupValidated){report.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.reports where reporter_id=$1) as reports,(select count(*)::int from public.messages where sender_id=$1) as messages,
          (select count(*)::int from public.posts where author_id=$1) as posts,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id])).rows[0];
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
module.exports={PURPOSE,ORIGIN,TYPES,validateRun,validateFixture,validateRequest,appReporter};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
