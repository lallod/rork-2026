const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-ai-reaction-targets.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:baseValidateRequest,appReactions}=require('./a06-stage-reaction-values-check.cjs');
function validateRequest(route,{method,token,body},s){
  if(route==='/rest/v1/rpc/beta_synthetic_activity_engagement'){
    assert.equal(method,'POST');assert.ok(s.fixtures.some(f=>f.token&&f.token===token));assert.notEqual(token,s.service);
    assert.deepEqual(body,{activity_ids:[s.ids.post,s.ids.story,s.ids.comment]});return;
  }
  if(route.startsWith('/rest/v1/')&&!route.startsWith('/rest/v1/rpc/')){
    assert.ok(s.fixtures.some(f=>f.token&&f.token===token));assert.notEqual(token,s.service);
    return baseValidateRequest(route,{method,token,body},s);
  }
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(u.pathname.startsWith('/auth/v1/'))return baseValidateRequest(route,{method,token,body},s);
  assert.ok(typeof token==='string'&&token.length>0&&s.fixtures.some(f=>f.token===token));assert.notEqual(token,s.service);assert.equal(method,'POST');assert.equal(u.search,'');
  if(route==='/rest/v1/rpc/set_beta_synthetic_activity_interaction'){
    assert.ok([s.ids.comment,s.ids.post,s.ids.story].includes(body.activity_id_value));assert.equal(body.interaction_type_value,'like');
    assert.equal(typeof body.enabled_value,'boolean');assert.ok(Object.keys(body).every(k=>['activity_id_value','interaction_type_value','enabled_value','reaction_value'].includes(k)));
    assert.ok(body.reaction_value===undefined||['like','love'].includes(body.reaction_value));return;
  }
  assert.equal(route,'/rest/v1/rpc/set_beta_synthetic_post_comment_reaction');
  assert.deepEqual(Object.keys(body).sort(),['comment_id_value','liked_value','post_activity_id_value']);
  assert.equal(body.comment_id_value,s.ids.realComment);assert.ok([s.ids.post,s.ids.wrongParent].includes(body.post_activity_id_value));assert.equal(typeof body.liked_value,'boolean');
}
const {race,rows,statement,supportsSelection}=require('./lib/reaction-concurrency-probe.cjs');
const {ordinary}=require('./a06-stage-rsvp-capacity-check.cjs');
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const ids = Object.fromEntries(['post','comment','story','wrongParent','realComment','photo_owner','parentActor','childActor','ordinaryPost','ordinaryComment','ordinaryStory','ordinaryQuestion','ordinaryAnswer'].map(k => [k,crypto.randomUUID()]));
  const s = { runId: crypto.randomUUID(), fixtures: [], ids, 
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  s.targets={posts:ids.ordinaryPost,post_reactions:ids.ordinaryPost,post_comment_reactions:ids.ordinaryComment,story_reactions:ids.ordinaryStory,answer_reactions:ids.ordinaryAnswer};
  const directory = path.join('tmp/a06-reaction-concurrency', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION,sha256: SOURCE_SHA },checks: [],races: [],cleanup: [],limits: [
      'Actual Auth JWT, PostgREST and app reaction functions with fixture account wrapper; not native UI or lifecycle testing.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Controlled overlapping ordinary-member PostgreSQL transactions plus actual HTTP repeats; not native gesture acceptance.' ] };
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
    await db.connect(); await observer.connect(); before=await readState(observer); validateApplied(before,fs.readFileSync(FILE,'utf8'));
    result.beforeFingerprint=hash(JSON.stringify(before)); fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    const scan = node => { if(!node||typeof node!=='object')return; for(const [key,value] of Object.entries(node)) {
      if(key==='function_definition'&&typeof value==='string')assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value)); else if(value&&typeof value==='object')scan(value);
    } }; scan(before);
    phase='fixtures';
    for(const label of ['owner','actor','other']) {
      const f={label,email:`a06-reaction-${label}-${s.runId}@qa.invalid`}; s.fixtures.push(f);
      const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 reaction fixture'}}})).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId); result.fixtures=s.fixtures.map(({id,label})=>({id,label})); save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}})); assert.equal(session.user.id,f.id); f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url')); check(label+': ordinary authenticated JWT',claims.role==='authenticated'&&claims.sub===f.id);
      const client=createClient(ORIGIN,s.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${f.token}`},fetch:guardedFetch}});
      f.app=appReactions(client,f);
    }
    const [owner,actor,other]=s.fixtures; result.contentFixtures=ids; save();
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

    for(const label of ['parentActor','childActor'])await db.query(
      "insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1",
      [ids[label],'a06-ai-reaction-http-'+label+'-'+s.runId]);
    for(const [label,type,author,parent]of [['post','post','parentActor',null],['wrongParent','story','parentActor',null],['story','story','childActor',null],['comment','post_comment','childActor',ids.post]])
      await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,$5,'{}',true,'available',now())",[ids[label],'a06-ai-reaction-http-'+label+'-'+s.runId,ids[author],type,parent]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'A06 isolated reaction HTTP fixture','approved')",[ids.realComment,ids.post,owner.id]);

    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 concurrency fixture','approved','public')",[ids.ordinaryPost,owner.id]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.ordinaryComment,ids.ordinaryPost,owner.id]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 fixture','approved')",[ids.ordinaryStory,owner.id]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[ids.ordinaryQuestion,owner.id]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.ordinaryAnswer,ids.ordinaryQuestion,owner.id]);
    const targets=[
      {name:'post',table:'post_reactions',column:'post_id',id:ids.ordinaryPost},
      {name:'comment',table:'post_comment_reactions',column:'comment_id',id:ids.ordinaryComment},
      {name:'story',table:'story_reactions',column:'story_id',id:ids.ordinaryStory},
      {name:'answer',table:'answer_reactions',column:'answer_id',id:ids.ordinaryAnswer},
      ...['post','story','comment'].map(key=>({name:'AI '+key,table:'beta_synthetic_activity_interactions',column:'activity_id',id:ids[key]})),
      {name:'real comment on AI post',table:'beta_synthetic_post_comment_reactions',column:'comment_id',id:ids.realComment,parent:ids.post},
    ];
    const reset=async t=>{
      await db.query('delete from public.'+t.table+' where '+t.column+'=$1 and user_id=any($2::uuid[])',[t.id,[actor.id,other.id]]);
    };
    const single=async(t,user,enabled,reaction='like')=>{
      await ordinary(db,user);
      try{const r=await db.query(statement(t,user,enabled,reaction));await db.query('commit');return r;}catch(e){await db.query('rollback');throw e;}
    };
    phase='controlled-concurrency';
    for(const t of targets){
      for(const mode of ['duplicate-commit','duplicate-rollback','replace','replace-remove','different-users','insert-remove-overlap']){
        await reset(t);
        if(mode==='replace'||mode==='replace-remove')await single(t,actor.id,true);
        result.races.push(await race({options,observer,target:t,first:actor.id,second:other.id,mode,check}));save();
        if(mode==='different-users'&&t.table.startsWith('beta_')){
          const receipt=(await single(t,actor.id,true)).rows[0].receipt;
          check(t.name+': settled idempotent receipt counts both users',(receipt.count??receipt.likes)===2);
        }
        await single(t,actor.id,false);await single(t,other.id,false);
        check(t.name+'/'+mode+': explicit settled unlikes leave zero',(await rows(observer,t)).length===0);
      }
    }
    phase='actual-http-concurrency';
    const http=(t,f,enabled,reaction='like')=>{
      if(t.table==='beta_synthetic_activity_interactions')return request('/rest/v1/rpc/set_beta_synthetic_activity_interaction',{method:'POST',token:f.token,body:{activity_id_value:t.id,interaction_type_value:'like',enabled_value:enabled,reaction_value:reaction}});
      if(t.table==='beta_synthetic_post_comment_reactions')return request('/rest/v1/rpc/set_beta_synthetic_post_comment_reaction',{method:'POST',token:f.token,body:{post_activity_id_value:t.parent,comment_id_value:t.id,liked_value:enabled}});
      return request('/rest/v1/'+t.table+(enabled?'?on_conflict='+t.column+',user_id':'?'+t.column+'=eq.'+t.id+'&user_id=eq.'+f.id),{method:enabled?'POST':'DELETE',token:f.token,body:enabled?{[t.column]:t.id,user_id:f.id,reaction}:undefined});
    };
    for(const t of targets){
      await reset(t);
      const replies=await Promise.all([http(t,actor,true),http(t,actor,true),http(t,other,true)]);
      replies.forEach(must);check(t.name+': overlapping HTTP repeats produce two unique users',(await rows(observer,t)).length===2);
      await http(t,actor,true,supportsSelection(t)?'love':'like').then(must);
      check(t.name+': HTTP replacement cannot increase count',(await rows(observer,t)).length===2);
      await Promise.all([http(t,actor,false),http(t,other,false)]).then(rs=>rs.forEach(must));
      check(t.name+': concurrent HTTP unlikes settle to zero',(await rows(observer,t)).length===0);
    }
    phase='actual-app-concurrency';
    await Promise.all([actor.app.post(ids.ordinaryPost,actor.id,true,'like'),other.app.post(ids.ordinaryPost,other.id,true,'love')]);
    check('App post: two independent users persisted',(await rows(observer,targets[0])).length===2);
    await actor.app.post(ids.ordinaryPost,actor.id,false,'like');await other.app.post(ids.ordinaryPost,other.id,false,'love');
    check('App post: settled unlikes persisted',(await rows(observer,targets[0])).length===0);
    await Promise.all([actor.app.ai.setSyntheticActivityInteraction('ai:'+ids.post,'like',true,actor.id,'like'),other.app.ai.setSyntheticActivityInteraction('ai:'+ids.post,'like',true,other.id,'love')]);
    const engagement=(await actor.app.ai.fetchSyntheticActivityEngagement(['ai:'+ids.post,'ai:'+ids.story,'ai:'+ids.comment],actor.id)).get('ai:'+ids.post);
    check('App AI: settled count and reaction distribution',engagement.likeCount===2&&engagement.reactionCounts.like===1&&engagement.reactionCounts.love===1&&engagement.liked);
    await actor.app.ai.setSyntheticActivityInteraction('ai:'+ids.post,'like',false,actor.id,'like');
    await other.app.ai.setSyntheticActivityInteraction('ai:'+ids.post,'like',false,other.id,'love');
    check('App AI: settled unlikes persisted',(await rows(observer,targets[4])).length===0);
  } catch(error) { result.failure={phase,message:error.message}; }
  finally {
    try {
      for(const f of s.fixtures) {
        const rows=(await identity(f.email)).rows; assert.ok(rows.length<=1);
        if(rows.length) { validateFixture(rows[0],f,s.runId); f.id=rows[0].id; f.cleanupValidated=true; }
      }
      for(const label of ['parentActor','childActor'])await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[ids[label],'a06-ai-reaction-http-'+label+'-'+s.runId]);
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
          (select count(*)::int from public.beta_synthetic_post_comments where id=$3) as ai_comments,
          (select count(*)::int from public.beta_synthetic_activity_interactions where activity_id=any($2::uuid[]) or user_id=$1) as ai_reactions,
          (select count(*)::int from public.beta_synthetic_post_comment_reactions where comment_id=$3 or user_id=$1) as real_comment_reactions,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id,Object.values(ids),ids.realComment])).rows[0];
        assert.ok(Object.values(residue).every(n=>n===0),'Fixture residues remain'); result.cleanup.push({label:f.label,status:'PASS',residue}); save();
      }
    } catch(error) { result.cleanup.push({status:'FAIL',message:error.message}); }
    if(before)try {
      const after=await readState(observer); validateApplied(after,fs.readFileSync(FILE,'utf8'));
      result.afterFingerprint=hash(JSON.stringify(after));
      check('Independent readback: existing data/schema/grants/flags/MFA/ledger unchanged',result.afterFingerprint===result.beforeFingerprint);
      fs.writeFileSync(path.join(directory,'after.json'),JSON.stringify(after,null,2)+'\n');
    } catch(error) { result.afterFailure=error.message; }
    await db.end(); await observer.end(); result.finishedAt=new Date().toISOString();
    result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS'; save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));
    if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
