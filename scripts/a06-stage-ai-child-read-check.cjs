const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-ai-child-read.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:baseValidateRequest}=require('./a06-stage-reaction-values-check.cjs');
const {loadSource,evaluate,ts}=require('./lib/isolated-source-test.cjs');
const CHILDREN=[['comment','post_comment','post'],['answer','answer','question'],['review','service_review','service']];
const ACTIVITIES=[['post','post',null,'parentActor'],['question','question',null,'parentActor'],['service','service',null,'parentActor'],
  ['story','story',null,'childActor'],...CHILDREN.map(([key,type,parent])=>[key,type,parent,'childActor'])];
function validateRequest(route,{method,token,body},s){
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(u.pathname.startsWith('/auth/v1/'))return baseValidateRequest(route,{method,token,body},s);
  assert.ok(typeof token==='string'&&token.length>0&&(token===s.anon||s.fixtures.some(f=>f.token===token)));
  assert.notEqual(token,s.service);assert.equal(method,'POST');assert.equal(u.search,'');
  const exact=keys=>assert.deepEqual(Object.keys(body).sort(),keys.sort());
  switch(route){
    case '/rest/v1/rpc/beta_synthetic_public_activities':{
      exact(['activity_type_value','parent_activity_id_value','activity_id_value','result_limit']);
      assert.equal(body.result_limit,100);
      const row=ACTIVITIES.find(([key,type])=>s.ids[key]===body.activity_id_value&&type===body.activity_type_value);
      const child=CHILDREN.find(([,type,parent])=>type===body.activity_type_value&&s.ids[parent]===body.parent_activity_id_value);
      assert.ok((row&&body.parent_activity_id_value===null)||(child&&body.activity_id_value===null));return;
    }
    case '/rest/v1/rpc/beta_synthetic_activity_engagement':
      exact(['activity_ids']);assert.ok(Array.isArray(body.activity_ids)&&body.activity_ids.length===1&&ACTIVITIES.some(([key])=>s.ids[key]===body.activity_ids[0]));return;
    case '/rest/v1/rpc/beta_synthetic_user_activity_ids':
      exact(['interaction_type_value','activity_type_value']);assert.equal(body.interaction_type_value,'like');assert.ok(CHILDREN.some(([,type])=>type===body.activity_type_value));return;
    case '/rest/v1/rpc/beta_synthetic_post_comments':
      exact(['post_activity_id_value','result_limit']);assert.equal(body.post_activity_id_value,s.ids.post);assert.equal(body.result_limit,100);return;
    case '/rest/v1/rpc/beta_synthetic_post_comment_counts':
      exact(['post_activity_ids']);assert.deepEqual(body.post_activity_ids,[s.ids.post]);return;
    default:throw Error('Unapproved read endpoint');
  }
}
function appReads(client,f){
  const root='rork-2026-main/expo/lib/api/';
  const account={userId:f.id,client,assertCurrent(){assert.ok(f.token);}};
  const wrapper={withPublicationAccount:async(userId,run)=>{assert.equal(userId,f.id);return run(account);}};
  const config={isSupabaseAuthEnabled:()=>true,supabase:client};
  const activities=loadSource(root+'syntheticActivity.ts',{imports:{'@/lib/supabase/client':config}});
  const interactions=loadSource(root+'syntheticInteractions.ts',{imports:{
    '@/lib/api/syntheticActivity':activities,'@/lib/api/publicationAccount':wrapper,'@/lib/supabase/client':config}});
  const file=root+'social.ts',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes=source.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='addRealCommentCountsToSyntheticPosts');assert.equal(nodes.length,1);
  const counts=evaluate(nodes[0].getText(source)+';module.exports={addRealCommentCountsToSyntheticPosts};',file,{globals:{
    supabase:client,rawSyntheticActivityId:activities.rawSyntheticActivityId,isUuid:v=>/^[0-9a-f-]{36}$/i.test(v)}});
  return {activities,interactions,counts,account};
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
  const directory = path.join('tmp/a06-ai-child-read-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION,sha256: SOURCE_SHA },checks: [],cleanup: [],limits: [
      'Actual Auth JWT/PostgREST, app activity/engagement/own-ID reads and isolated count helper; fixture account scope, not native UI.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Five read RPC parent guards only. Member comment RPC tested directly; complete comments UI/author hydration and personal hide/block remain outside this check.' ] };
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

    for(const label of ['parentActor','childActor'])await db.query(
      "insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1",
      [ids[label],'a06-ai-read-http-'+label+'-'+s.runId]);
    for(const [label,type,parent,author]of ACTIVITIES)
      await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,$5,'{}',true,'available',now())",
        [ids[label],'a06-ai-read-http-'+label+'-'+s.runId,ids[author],type,parent?ids[parent]:null]);
    for(const [key]of CHILDREN)await db.query("insert into public.beta_synthetic_activity_interactions(activity_id,user_id,interaction_type,reaction) values($1,$2,'like','like')",[ids[key],actor.id]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'A06 isolated read fixture','approved')",[ids.realComment,ids.post,owner.id]);
    phase='http-ai-read-contracts';
    const reset=async()=>{
      await db.query('delete from public.blocks where blocker_id=any($1::uuid[]) and blocked_id=any($1::uuid[])',[s.fixtures.map(f=>f.id)]);
      for(const label of ['parentActor','childActor'])await db.query("update public.beta_synthetic_profiles set status='available' where id=$1 and identity_key=$2",[ids[label],'a06-ai-read-http-'+label+'-'+s.runId]);
      for(const [key,type,parent]of ACTIVITIES)await db.query("update public.beta_synthetic_activities set activity_type=$3,parent_activity_id=$4,status='available',visible_to_users=true where id=$1 and seed_key=$2",
        [ids[key],'a06-ai-read-http-'+key+'-'+s.runId,type,parent?ids[parent]:null]);
    };
    const readChild=async(key,type,parent,expected,label)=>{
      const byId=await actor.app.activities.fetchSyntheticActivities(type,{activityId:'ai:'+ids[key]},actor.app.account);
      check(label+'/app-by-id',byId.length===expected&&byId.every(row=>row.id==='ai:'+ids[key]));
      const byParent=await actor.app.activities.fetchSyntheticActivities(type,{parentId:'ai:'+ids[parent]},actor.app.account);
      check(label+'/app-by-parent',byParent.length===expected&&byParent.every(row=>row.id==='ai:'+ids[key]&&row.parentId==='ai:'+ids[parent]));
      const engagement=await actor.app.interactions.fetchSyntheticActivityEngagement(['ai:'+ids[key]],actor.id);
      check(label+'/app-engagement',engagement.size===expected&&(!expected||(engagement.get('ai:'+ids[key])?.liked===true&&engagement.get('ai:'+ids[key])?.likeCount===1)));
      const own=await actor.app.interactions.fetchSyntheticUserActivityIds('like',actor.id,type);
      check(label+'/app-own-ids',own.length===expected&&own.every(id=>id==='ai:'+ids[key]));
    };
    for(const [key,type,parent]of CHILDREN){
      const cases=[
        ['parent-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids[parent]])],
        ['parent-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids[parent]])],
        ['parent-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
        ['child-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids[key]])],
        ['child-paused',()=>db.query("update public.beta_synthetic_activities set status='paused' where id=$1",[ids[key]])],
        ['child-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.childActor])],
        ['parent-missing',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=null where id=$1',[ids[key]])],
        ['parent-wrong-type',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=$2 where id=$1',[ids[key],ids.story])],
        ['parent-self',()=>db.query('update public.beta_synthetic_activities set parent_activity_id=id where id=$1',[ids[key]])],
      ];
      for(const [scenario,change]of cases){
        await reset();await readChild(key,type,parent,1,key+'/'+scenario+'/positive');
        await change();await readChild(key,type,parent,0,key+'/'+scenario+'/denied');
      }
      await reset();check(key+'/own-IDs cannot expose another users reactions',(await owner.app.interactions.fetchSyntheticUserActivityIds('like',owner.id,type)).length===0);
    }
    const rpc=async(name,body,token=actor.token)=>request('/rest/v1/rpc/'+name,{method:'POST',token,body});
    const memberReads=async(expected,label)=>{
      const comments=must(await rpc('beta_synthetic_post_comments',{post_activity_id_value:ids.post,result_limit:100}));
      check(label+'/member-comments',Array.isArray(comments)&&comments.length===expected&&comments.every(row=>row.comment.id===ids.realComment&&row.comment.authorId===owner.id&&row.comment.body==='A06 isolated read fixture'));
      const counts=must(await rpc('beta_synthetic_post_comment_counts',{post_activity_ids:[ids.post]}));
      check(label+'/member-counts',Array.isArray(counts)&&counts.length===expected&&counts.every(row=>row.post_activity_id===ids.post&&Number(row.comment_count)===1));
      const enriched=await actor.app.counts.addRealCommentCountsToSyntheticPosts([{id:'ai:'+ids.post,comments:2}]);
      check(label+'/app-count-helper',enriched.length===1&&enriched[0].comments===2+expected);
    };
    for(const [scenario,change]of [
      ['post-hidden',()=>db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1',[ids.post])],
      ['post-author-paused',()=>db.query("update public.beta_synthetic_profiles set status='paused' where id=$1",[ids.parentActor])],
      ['post-wrong-type',()=>db.query("update public.beta_synthetic_activities set activity_type='story' where id=$1",[ids.post])],
      ['member-blocks-reader',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[owner.id,actor.id])],
      ['reader-blocks-member',()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[actor.id,owner.id])],
    ]){await reset();await memberReads(1,scenario+'/positive');await change();await memberReads(0,scenario+'/denied');}
    await reset();
    for(const key of ['post','question','service','story']){
      const rows=await actor.app.activities.fetchSyntheticActivities(key,{activityId:'ai:'+ids[key]},actor.app.account);
      check('Top-level '+key+' remains readable',rows.length===1&&rows[0].id==='ai:'+ids[key]);
    }
    for(const [name,body]of [
      ['beta_synthetic_public_activities',{activity_type_value:'post_comment',parent_activity_id_value:null,activity_id_value:ids.comment,result_limit:100}],
      ['beta_synthetic_activity_engagement',{activity_ids:[ids.comment]}],
      ['beta_synthetic_user_activity_ids',{interaction_type_value:'like',activity_type_value:'post_comment'}],
      ['beta_synthetic_post_comments',{post_activity_id_value:ids.post,result_limit:100}],
      ['beta_synthetic_post_comment_counts',{post_activity_ids:[ids.post]}],
    ]){
      const response=await rpc(name,body,s.anon);
      check(name+'/anonymous denied',[401,403].includes(response.status)&&response.data?.code==='42501');
    }
  } catch(error) { result.failure={phase,message:error.message}; }
  finally {
    try {
      for(const f of s.fixtures) {
        const rows=(await identity(f.email)).rows; assert.ok(rows.length<=1);
        if(rows.length) { validateFixture(rows[0],f,s.runId); f.id=rows[0].id; f.cleanupValidated=true; }
      }
      for(const label of ['parentActor','childActor'])await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[ids[label],'a06-ai-read-http-'+label+'-'+s.runId]);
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
    await db.end(); await observer.end(); result.finishedAt=new Date().toISOString();result.httpRequests=httpCount;
    result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS'; save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));
    if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest,appReads,CHILDREN,ACTIVITIES};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
