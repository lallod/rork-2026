const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState:readActiveState,validateApplied}=require('./a06-activate-stage-ai-child-read.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:baseValidateRequest}=require('./a06-stage-reaction-values-check.cjs');
const {loadSource,evaluate,ts}=require('./lib/isolated-source-test.cjs');
const RPCS=['beta_synthetic_question_answers','beta_synthetic_question_answer_counts','beta_synthetic_service_reviews','beta_synthetic_service_review_stats'];
const TYPES=[
  {key:'answer',parent:'question',table:'beta_synthetic_question_answers',author:'author_id',field:'question_activity_id',list:RPCS[0],count:RPCS[1],countField:'answer_count'},
  {key:'review',parent:'service',table:'beta_synthetic_service_reviews',author:'reviewer_id',field:'service_activity_id',list:RPCS[2],count:RPCS[3],countField:'review_count'},
];
async function readState(db){
  const active=await readActiveState(db),data={};
  for(const {table}of TYPES)data[table]=(await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by id),'')) as digest from public.${table} t`)).rows[0];
  const functions=(await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname",[RPCS])).rows;
  assert.equal(functions.length,4);
  return {active,data,functions};
}
function validateReadDefinitions(state){
  const source=fs.readFileSync('supabase/migrations/202608290006_keep_member_ai_responses_visible_to_author.sql','utf8').replace(/\r\n/g,'\n');
  for(const name of RPCS){
    const part=source.slice(source.indexOf('create or replace function public.'+name+'('));
    assert.ok(part.startsWith('create or replace function public.'+name+'('));
    const expected=part.slice(part.indexOf('as $$')+5,part.indexOf('$$;',part.indexOf('as $$')+5)).trim();
    const actual=state.functions.find(f=>f.proname===name).definition;
    const match=actual.match(/AS \$function\$([\s\S]*?)\$function\$/);assert.ok(match,name);
    assert.equal(match[1].replace(/\r\n/g,'\n').trim(),expected,name+' deployed body differs from inspected source');
  }
}
function validateRequest(route,{method,token,body},s){
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(u.pathname.startsWith('/auth/v1/'))return baseValidateRequest(route,{method,token,body},s);
  assert.ok(typeof token==='string'&&token.length>0&&(token===s.anon||s.fixtures.some(f=>f.token===token)));
  assert.notEqual(token,s.service);
  if(u.pathname==='/rest/v1/beta_synthetic_question_answers'||u.pathname==='/rest/v1/beta_synthetic_service_reviews'){
    const type=TYPES.find(t=>u.pathname==='/rest/v1/'+t.table);
    assert.equal(method,'GET');assert.equal(body,undefined);assert.deepEqual([...u.searchParams.keys()].sort(),['id','select']);
    assert.deepEqual(u.searchParams.getAll('id'),['eq.'+s.ids[type.key]]);assert.equal(u.searchParams.get('select'),'id');return;
  }
  assert.equal(method,'POST');assert.equal(u.search,'');
  if(route==='/rest/v1/rpc/beta_synthetic_activity_engagement'){
    assert.deepEqual(Object.keys(body),['activity_ids']);assert.ok(Array.isArray(body.activity_ids)&&body.activity_ids.length===1&&[s.ids.question,s.ids.service].includes(body.activity_ids[0]));return;
  }
  const name=route.replace('/rest/v1/rpc/','');assert.equal(route,'/rest/v1/rpc/'+name);
  const type=TYPES.find(t=>[t.list,t.count].includes(name));assert.ok(type);
  if(name===type.list){
    assert.deepEqual(Object.keys(body).sort(),[type.field+'_value','result_limit'].sort());
    assert.equal(body[type.field+'_value'],s.ids[type.parent]);assert.equal(body.result_limit,100);
  }else{
    assert.deepEqual(Object.keys(body),[type.field+'s']);assert.deepEqual(body[type.field+'s'],[s.ids[type.parent]]);
  }
}
function appReads(client,f){
  const root='rork-2026-main/expo/lib/api/',config={isSupabaseAuthEnabled:()=>true,supabase:client};
  const activities=loadSource(root+'syntheticActivity.ts',{imports:{'@/lib/supabase/client':config}});
  const interactions=loadSource(root+'syntheticInteractions.ts',{imports:{
    '@/lib/api/syntheticActivity':activities,'@/lib/supabase/client':config,
    '@/lib/api/publicationAccount':{withPublicationAccount:async(id,run)=>{assert.equal(id,f.id);return run({client,userId:id,assertCurrent(){}});}}}});
  const extract=(file,names)=>{
    const source=ts.createSourceFile(root+file,fs.readFileSync(root+file,'utf8'),ts.ScriptTarget.Latest,true);
    const nodes=source.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text));assert.equal(nodes.length,names.length);
    return evaluate(nodes.map(n=>n.getText(source)).join('\n')+';module.exports={'+names.join(',')+'};',root+file,{globals:{
      supabase:client,rawSyntheticActivityId:activities.rawSyntheticActivityId,fetchSyntheticActivityEngagement:interactions.fetchSyntheticActivityEngagement}});
  };
  return {
    answer:extract('questions.ts',['mapSyntheticQuestion','syntheticMemberAnswerRows','mapSyntheticQuestionsWithMemberState']),
    review:extract('services.ts',['mapSyntheticService','syntheticMemberServiceReviewRows','mapSyntheticServicesWithMemberState']),
  };
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const ids = Object.fromEntries(['post','comment','story','question','answer','service','review','realComment','photo_owner','parentActor','childActor'].map(k => [k,crypto.randomUUID()]));
  const s = { runId: crypto.randomUUID(), fixtures: [], ids, 
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-ai-member-read-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    baselineMigration: { version: VERSION,sha256: SOURCE_SHA },checks: [],cleanup: [],limits: [
      'Actual Auth JWT/PostgREST reads plus isolated app row parsers and aggregate mappers with real engagement RPC; not full UI/author hydration.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Four member answer/review read RPCs and direct-table denial only; no write endpoint, personal AI hide/block or native lifecycle acceptance.' ] };
  const save = () => fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
  const check = (name,pass) => { result.checks.push({name,status:pass?'PASS':'FAIL'}); save(); assert.ok(pass,name); };
  let httpCount = 0;
  const request = async (route, { method='GET',token=s.anon,body }={}) => {
    validateRequest(route,{method,token,body},s); httpCount++;
    const response = await fetch(ORIGIN+route,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{apikey:token===s.service?s.service:s.anon,Authorization:`Bearer ${token}`,'Content-Type':'application/json',Prefer:'return=representation,resolution=merge-duplicates'},body:body?JSON.stringify(body):undefined});
    let data; try { data=await response.json(); } catch { data=null; } return {status:response.status,data};
  };
  const must = r => { assert.ok([200,201,204].includes(r.status),`HTTP ${r.status}: ${r.data?.code??r.data?.error??'unknown'}`); return r.data; };
  const guardedFetch = async (input,init={}) => {
    const u=new URL(typeof input==='string'?input:input.url),headers=new Headers(init.headers); assert.equal(u.origin,ORIGIN);
    validateRequest(u.pathname+u.search,{method:init.method??'GET',token:headers.get('Authorization')?.replace(/^Bearer /,''),body:typeof init.body==='string'?JSON.parse(init.body):undefined},s);
    httpCount++; return fetch(input,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  let before,phase='preflight'; save();
  try {
    await db.connect(); await observer.connect(); before=await readState(observer); validateApplied(before.active,fs.readFileSync(FILE,'utf8'));
    validateReadDefinitions(before);result.beforeFingerprint=hash(JSON.stringify(before)); fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    const scan = node => { if(!node||typeof node!=='object')return; for(const [key,value] of Object.entries(node)) {
      if(key==='function_definition'&&typeof value==='string')assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value)); else if(value&&typeof value==='object')scan(value);
    } }; scan(before);
    phase='fixtures';
    for(const label of ['owner','actor']) {
      const f={label,email:`a06-reaction-${label}-${s.runId}@qa.invalid`}; s.fixtures.push(f);
      const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 reaction fixture'}}})).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId); result.fixtures=s.fixtures.map(({id,label})=>({id,label})); save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}})); assert.equal(session.user.id,f.id); f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url')); check(label+': ordinary authenticated JWT',claims.role==='authenticated'&&claims.sub===f.id);
      const client=createClient(ORIGIN,s.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${f.token}`},fetch:guardedFetch}});
      f.app=appReads(client,f);
    }
    const [owner,actor]=s.fixtures; result.contentFixtures=ids; save();
    for(const publicOwner of [owner]) {
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',about='A06 isolated reaction fixture for HTTP checks.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[publicOwner.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reaction_http')",[publicOwner.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reaction_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[publicOwner.id]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[ids['photo_'+publicOwner.label],publicOwner.id,`${publicOwner.id}/a06-reaction.png`]);
    check(publicOwner.label+': public launch-ready fixture',(await db.query('select public.is_public_dating_profile($1) as ok',[publicOwner.id])).rows[0].ok);
    }

    for(const label of ['parentActor'])await db.query(
      "insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1",
      [ids[label],'a06-ai-member-read-http-'+label+'-'+s.runId]);
    for(const type of TYPES)await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,'{}',true,'available',now())",
      [ids[type.parent],'a06-ai-member-read-http-'+type.parent+'-'+s.runId,ids.parentActor,type.parent]);
    await db.query("insert into public.beta_synthetic_question_answers(id,question_activity_id,author_id,body,status) values($1,$2,$3,'A06 isolated member answer','approved')",[ids.answer,ids.question,owner.id]);
    await db.query("insert into public.beta_synthetic_service_reviews(id,service_activity_id,reviewer_id,rating,body,status) values($1,$2,$3,5,'A06 isolated member review','approved')",[ids.review,ids.service,owner.id]);
    phase='http-ai-member-read-contracts';
    const reset=async()=>{
      await db.query('delete from public.blocks where blocker_id=any($1::uuid[]) and blocked_id=any($1::uuid[])',[s.fixtures.map(f=>f.id)]);
      await db.query("update public.profiles set profile_visibility='everyone' where user_id=$1 and role='member'",[owner.id]);
      await db.query("update public.beta_synthetic_profiles set status='available' where id=$1 and identity_key=$2",[ids.parentActor,'a06-ai-member-read-http-parentActor-'+s.runId]);
      for(const type of TYPES){
        await db.query("update public.beta_synthetic_activities set activity_type=$3,status='available',visible_to_users=true where id=$1 and seed_key=$2",[ids[type.parent],'a06-ai-member-read-http-'+type.parent+'-'+s.runId,type.parent]);
        await db.query(`update public.${type.table} set status='approved',deleted_at=null where id=$1 and ${type.author}=$2`,[ids[type.key],owner.id]);
      }
    };
    const rpc=(name,body,f=actor)=>request('/rest/v1/rpc/'+name,{method:'POST',token:f.token??s.anon,body});
    const listBody=type=>({[type.field+'_value']:ids[type.parent],result_limit:100});
    const countBody=type=>({[type.field+'s']:[ids[type.parent]]});
    const reads=async(type,who,expected,label)=>{
      const raw=must(await rpc(type.list,listBody(type),who));
      check(label+'/raw-bodies',Array.isArray(raw)&&raw.length===expected&&raw.every(r=>r[type.key].id===ids[type.key]&&r[type.key].authorId===owner.id&&r[type.key].body==='A06 isolated member '+type.key));
      const rows=type.key==='answer'?who.app.answer.syntheticMemberAnswerRows(raw):who.app.review.syntheticMemberServiceReviewRows(raw);
      check(label+'/app-parser',rows.length===expected&&rows.every(r=>r.id===ids[type.key]&&r.authorId===owner.id&&(r.questionId??r.serviceId)==='ai:'+ids[type.parent]&&(type.key==='answer'||r.rating===5)));
      const counts=must(await rpc(type.count,countBody(type),who));
      check(label+'/count-or-rating',Array.isArray(counts)&&counts.length===expected&&counts.every(r=>r[type.field]===ids[type.parent]&&Number(r[type.countField])===1&&(type.key==='answer'||Number(r.rating_average)===5)));
      const activity={id:'ai:'+ids[type.parent],actor:{id:ids.parentActor,name:'AI fixture',avatar:'',city:'',country:''},answersCount:2,reviews:2,rating:4};
      const mapped=type.key==='answer'?await who.app.answer.mapSyntheticQuestionsWithMemberState([activity]):await who.app.review.mapSyntheticServicesWithMemberState([activity]);
      check(label+'/app-aggregate',mapped.length===1&&(type.key==='answer'?mapped[0].answersCount===2+expected:mapped[0].reviews===2+expected&&mapped[0].rating===(expected?4.3:4)));
    };
    for(const type of TYPES){
      const cases=[
        ['parent-hidden',0,()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids[type.parent]])],
        ['parent-paused',0,()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids[type.parent]])],
        ['parent-author-paused',0,()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
        ['parent-wrong-type',0,()=>db.query("update public.beta_synthetic_activities set activity_type='story' where id=$1",[ids[type.parent]])],
        ['member-private',1,()=>db.query("update public.profiles set profile_visibility='none' where user_id=$1",[owner.id])],
        ['member-blocks-reader',1,()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[owner.id,actor.id])],
        ['reader-blocks-member',1,()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[actor.id,owner.id])],
        ['member-response-pending',0,()=>db.query(`update public.${type.table} set status='pending' where id=$1`,[ids[type.key]])],
        ['member-response-rejected',0,()=>db.query(`update public.${type.table} set status='rejected' where id=$1`,[ids[type.key]])],
        ['member-response-deleted',0,()=>db.query(`update public.${type.table} set deleted_at=now() where id=$1`,[ids[type.key]])],
      ];
      for(const [scenario,ownExpected,change]of cases){
        await reset();await reads(type,actor,1,type.key+'/'+scenario+'/reader-positive');await reads(type,owner,1,type.key+'/'+scenario+'/own-positive');
        await change();await reads(type,actor,0,type.key+'/'+scenario+'/reader-denied');await reads(type,owner,ownExpected,type.key+'/'+scenario+'/own-expected');
      }
      await reset();
      for(const name of [type.list,type.count]){
        const response=await rpc(name,name===type.list?listBody(type):countBody(type),{});
        check(name+'/anonymous denied',[401,403].includes(response.status)&&response.data?.code==='42501');
      }
      for(const who of [owner,actor,{token:s.anon,label:'anonymous'}]){
        const response=await request('/rest/v1/'+type.table+'?id=eq.'+ids[type.key]+'&select=id',{token:who.token});
        check(type.key+'/'+who.label+'/direct-table denied',[401,403].includes(response.status)&&response.data?.code==='42501');
      }
    }
  } catch(error) { result.failure={phase,message:error.message}; }
  finally {
    try {
      for(const f of s.fixtures) {
        const rows=(await identity(f.email)).rows; assert.ok(rows.length<=1);
        if(rows.length) { validateFixture(rows[0],f,s.runId); f.id=rows[0].id; f.cleanupValidated=true; }
      }
      for(const label of ['parentActor'])await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[ids[label],'a06-ai-member-read-http-'+label+'-'+s.runId]);
      for(const f of s.fixtures) {
        if(!f.cleanupValidated) { result.cleanup.push({label:f.label,status:'NOT_CREATED'}); continue; }
        await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_reaction_http' and evidence='{\"fixture\":true}'::jsonb",[f.id]);
        must(await request(`/auth/v1/admin/users/${f.id}`,{method:'DELETE',token:s.service}));
        const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.posts where author_id=$1) as posts,(select count(*)::int from public.post_comments where author_id=$1) as comments,
          (select count(*)::int from public.stories where author_id=$1) as stories,(select count(*)::int from public.questions where author_id=$1) as questions,
          (select count(*)::int from public.answers where author_id=$1) as answers,(select count(*)::int from public.profile_photos where user_id=$1) as photos,
          (select count(*)::int from public.post_reactions where user_id=$1) as post_reactions,(select count(*)::int from public.post_comment_reactions where user_id=$1) as comment_reactions,
          (select count(*)::int from public.story_reactions where user_id=$1) as story_reactions,(select count(*)::int from public.answer_reactions where user_id=$1) as answer_reactions,
          (select count(*)::int from public.beta_synthetic_profiles where id=any($2::uuid[])) as ai_profiles,
          (select count(*)::int from public.beta_synthetic_activities where id=any($2::uuid[])) as ai_activities,
          (select count(*)::int from public.beta_synthetic_question_answers where id=any($2::uuid[]) or author_id=$1) as ai_answers,
          (select count(*)::int from public.beta_synthetic_service_reviews where id=any($2::uuid[]) or reviewer_id=$1) as ai_reviews,
          (select count(*)::int from public.beta_synthetic_activity_interactions where activity_id=any($2::uuid[]) or user_id=$1) as ai_reactions,
          (select count(*)::int from public.beta_synthetic_post_comment_reactions where comment_id=$3 or user_id=$1) as real_comment_reactions,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id,Object.values(ids),ids.realComment])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residues remain'); result.cleanup.push({label:f.label,status:'PASS',residue}); save();
      }
    } catch(error) { result.cleanup.push({status:'FAIL',message:error.message}); }
    if(before)try {
      const after=await readState(observer); validateApplied(after.active,fs.readFileSync(FILE,'utf8'));
      result.afterFingerprint=hash(JSON.stringify(after));
      check('Independent readback: existing data/schema/grants/flags/MFA/ledger unchanged',result.afterFingerprint===result.beforeFingerprint);
      fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');
    } catch(error) { result.afterFailure=error.message; }
    await db.end(); await observer.end(); result.finishedAt=new Date().toISOString();result.httpRequests=httpCount;
    result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS'; save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));
    if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest,appReads,readState,validateReadDefinitions,TYPES,RPCS};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
