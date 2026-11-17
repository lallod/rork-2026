const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-child-content-read.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:baseValidateRequest}=require('./a06-stage-reaction-values-check.cjs');
const {loadSource,evaluate,ts}=require('./lib/isolated-source-test.cjs');
const TARGETS={post_comments:['comment','post_id','post'],answers:['answer','question_id','question']};
function validateRequest(route,{method,token,body},s){
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(u.pathname.startsWith('/auth/v1/'))return baseValidateRequest(route,{method,token,body},s);
  assert.notEqual(token,s.service);assert.ok(token===s.anon||s.fixtures.some(f=>f.token===token));
  const p=u.searchParams;for(const key of p.keys())assert.equal(p.getAll(key).length,1);
  const table=u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  if(table==='post_comment_reactions'){
    assert.equal(method,'GET');assert.equal(body,undefined);
    assert.ok([...p.keys()].every(k=>['select','comment_id','order','offset','limit'].includes(k)));
    assert.equal(p.get('comment_id'),'in.('+s.ids.comment+')');assert.equal(p.get('select'),'comment_id,user_id');
    assert.equal(p.get('order'),'comment_id.asc,user_id.asc');assert.equal(p.get('offset'),'0');assert.equal(p.get('limit'),'500');return;
  }
  assert.ok(Object.hasOwn(TARGETS,table??''));const [key,parent,pkey]=TARGETS[table];
  assert.ok(['GET','HEAD','PATCH'].includes(method));
  assert.ok([...p.keys()].every(k=>['select','id',parent,'author_id','status','deleted_at','order','limit'].includes(k)));
  assert.ok(p.get('id')==='eq.'+s.ids[key]||p.get(parent)==='eq.'+s.ids[pkey]);
  if(p.has('id'))assert.equal(p.get('id'),'eq.'+s.ids[key]);
  if(p.has(parent))assert.equal(p.get(parent),'eq.'+s.ids[pkey]);
  if(p.has('author_id'))assert.ok(s.fixtures.some(f=>p.get('author_id')==='eq.'+f.id));
  if(p.has('status'))assert.ok(['eq.approved','eq.pending'].includes(p.get('status')));
  if(p.has('deleted_at'))assert.equal(p.get('deleted_at'),'is.null');
  if(p.has('limit'))assert.equal(p.get('limit'),'100');
  if(p.has('order'))assert.ok(['created_at.asc,id.asc','created_at.asc','is_best_answer.desc,created_at.asc'].includes(p.get('order')));
  const columns=['id',parent,'author_id','body','created_at','status','deleted_at',...(table==='answers'?['is_best_answer']:[])];
  assert.ok(p.get('select')&&p.get('select').split(',').every(c=>columns.includes(c)));
  if(method==='PATCH'){
    assert.ok(s.fixtures.some(f=>f.token===token));assert.equal(p.get('id'),'eq.'+s.ids[key]);
    assert.ok(body&&Object.keys(body).length===1);
    if(Object.hasOwn(body,'body'))assert.equal(body.body,'A06 edited own child');
    else{assert.deepEqual(Object.keys(body),['deleted_at']);assert.ok(typeof body.deleted_at==='string'&&Number.isFinite(Date.parse(body.deleted_at)));}
  }else assert.equal(body,undefined);
}
function appReads(client,f,fixtures){
  const root='rork-2026-main/expo/lib/api/';
  const account={withPublicationAccount:async(userId,run)=>{assert.equal(userId,f.id);return run({userId,client,assertCurrent(){assert.equal(userId,f.id);}});}};
  const post=loadSource(root+'postComments.ts',{imports:{
    './publicationAccount':account,
    './commentAuthors':{fetchCommentAuthors:async ids=>new Map(ids.map(id=>{assert.ok(fixtures.some(u=>u.id===id));return[id,{id,name:'A06 fixture'}];}))},
  }});
  const file=root+'questions.ts',source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  const nodes=source.statements.filter(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='fetchLiveQuestionAnswers');assert.equal(nodes.length,1);
  const answer=evaluate(nodes[0].getText(source),file,{globals:{
    isSupabaseAuthEnabled:()=>true,isSyntheticActivityId:()=>false,supabase:client,getCurrentUserId:async()=>f.id,
    mapAnswerRows:async rows=>rows,
  }});
  return {comments:id=>post.fetchSupabasePostComments(id,f.id),answers:answer.fetchLiveQuestionAnswers};
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const ids = Object.fromEntries(['post','comment','question','answer','photo_owner','photo_other'].map(k => [k,crypto.randomUUID()]));
  const s = { runId: crypto.randomUUID(), fixtures: [], ids, 
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-child-content-read-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION,sha256: SOURCE_SHA },checks: [],cleanup: [],limits: [
      'Actual Auth JWT/PostgREST and source app reads. Fixture account and author presentation/answer mapper are isolated; not full UI/native testing.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Only ordinary comment/answer reads and own management; anonymous permission denial is recorded, not relaxed. AI projections remain open.' ] };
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
      f.app=appReads(client,f,s.fixtures);
    }
    const [owner,actor,other]=s.fixtures; result.contentFixtures=ids; save();
    for(const publicOwner of [owner,other]) {
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',about='A06 isolated reaction fixture for HTTP checks.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[publicOwner.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reaction_http')",[publicOwner.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reaction_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[publicOwner.id]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[ids['photo_'+publicOwner.label],publicOwner.id,`${publicOwner.id}/a06-reaction.png`]);
    check(publicOwner.label+': public launch-ready fixture',(await db.query('select public.is_public_dating_profile($1) as ok',[publicOwner.id])).rows[0].ok);
    }

    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 parent','approved','public')",[ids.post,owner.id]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 child','approved')",[ids.comment,ids.post,other.id]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 parent','A06 parent','approved')",[ids.question,owner.id]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 child','approved')",[ids.answer,ids.question,other.id]);
    phase='http-child-read-contracts';
    const fixtureStatus=async(userIds,status)=>{
      assert.ok(userIds.every(id=>[owner.id,other.id].includes(id)));assert.ok(['active','suspended'].includes(status));
      // Privileged setup is restricted to verified disposable members, never HTTP test identities.
      await db.query('begin');
      try{
        await db.query("select set_config('request.jwt.claim.role','service_role',true)");
        const changed=await db.query("update public.profiles set status=$2 where user_id=any($1::uuid[]) and role='member' returning user_id",[userIds,status]);
        assert.equal(changed.rows.length,userIds.length);await db.query('commit');
      }catch(error){await db.query('rollback');throw error;}
    };
    const reset=async()=>{
      await db.query('delete from public.blocks where blocker_id=any($1::uuid[]) and blocked_id=any($1::uuid[])',[s.fixtures.map(f=>f.id)]);
      await fixtureStatus([owner.id,other.id],'active');
      // Suspension intentionally cleans location/photo metadata. Restore only these fixtures before each independent case.
      for(const f of [owner,other]){
        await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reaction_http') on conflict(user_id) do update set city=excluded.city,country=excluded.country,latitude=excluded.latitude,longitude=excluded.longitude,source=excluded.source",[f.id]);
        await db.query("update public.profile_photos set status='approved',deleted_at=null,is_primary=true where id=$1 and user_id=$2",[ids['photo_'+f.label],f.id]);
        assert.ok((await db.query('select public.is_public_dating_profile($1) as ok',[f.id])).rows[0].ok,'Reset must restore public fixture '+f.label);
      }
      await db.query("update public.posts set status='approved',deleted_at=null,visibility='public' where id=$1 and author_id=$2",[ids.post,owner.id]);
      await db.query("update public.questions set status='approved',deleted_at=null,is_anonymous=false where id=$1 and author_id=$2",[ids.question,owner.id]);
      for(const [table,[key]]of Object.entries(TARGETS))await db.query("update public."+table+" set status='approved',deleted_at=null,body='A06 child' where id=$1 and author_id=$2",[ids[key],other.id]);
    };
    const raw=(table,key,f=actor)=>request('/rest/v1/'+table+'?select=id,body&id=eq.'+ids[key],{token:f.token});
    const projection=async(table,parent,pkey,f=actor)=>{
      const r=await request('/rest/v1/'+table+'?select='+parent+'&'+parent+'=eq.'+ids[pkey]+'&status=eq.approved&deleted_at=is.null',{token:f.token});return must(r);
    };
    for(const [table,[key,parentColumn,pkey]]of Object.entries(TARGETS)){
      const parent=table==='post_comments'?'posts':'questions',app=table==='post_comments'?'comments':'answers';
      await reset();
      check(table+': public raw read',must(await raw(table,key)).length===1);
      check(table+': public count projection',(await projection(table,parentColumn,pkey)).length===1);
      check(table+': actual app public read',(await actor.app[app](ids[pkey])).length===1);
      check(table+': own read',must(await raw(table,key,other)).length===1);
      const anon=await request('/rest/v1/'+table+'?select=id,body&id=eq.'+ids[key]);
      check(table+': anonymous existing permission refusal',[401,403].includes(anon.status)&&anon.data?.code==='42501');
      result.anonymousPermissionDenials=(result.anonymousPermissionDenials??0)+1;
      const cases=[
        ['parent-deleted',()=>db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]])],
        ['parent-pending',()=>db.query("update public."+parent+" set status='pending' where id=$1",[ids[pkey]])],
        ['child-deleted',()=>db.query('update public.'+table+' set deleted_at=now() where id=$1',[ids[key]])],
        ['child-pending',()=>db.query("update public."+table+" set status='pending' where id=$1",[ids[key]])],
        ['parent-inactive',()=>fixtureStatus([owner.id],'suspended')],
        ['child-inactive',()=>fixtureStatus([other.id],'suspended')],
      ];
      if(table==='post_comments')cases.push(['parent-private',()=>db.query("update public.posts set visibility='private' where id=$1",[ids.post])]);
      else cases.push(['parent-anonymous',()=>db.query('update public.questions set is_anonymous=true where id=$1',[ids.question])]);
      for(const person of [owner,other])for(const reverse of [false,true])cases.push([
        person.label+'-blocks-'+reverse,()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',reverse?[actor.id,person.id]:[person.id,actor.id])
      ]);
      for(const [name,change]of cases){
        await reset();check(table+'/'+name+': independent visible baseline',must(await raw(table,key)).length===1);await change();
        check(table+'/'+name+': raw content hidden',must(await raw(table,key)).length===0);
        check(table+'/'+name+': count projection hidden',(await projection(table,parentColumn,pkey)).length===0);
        check(table+'/'+name+': actual app content hidden',(await actor.app[app](ids[pkey])).length===0);
        check(table+'/'+name+': child owner retained',must(await raw(table,key,other)).length===1);
      }
      await reset();
      const route='/rest/v1/'+table+'?select=id,body&id=eq.'+ids[key];
      check(table+': foreign edit refused',must(await request(route,{method:'PATCH',token:actor.token,body:{body:'A06 edited own child'}})).length===0);
      check(table+': foreign edit leaves body unchanged',(await db.query('select body from public.'+table+' where id=$1',[ids[key]])).rows[0].body==='A06 child');
      await db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]]);
      const publishedEdit=await request(route,{method:'PATCH',token:other.token,body:{body:'A06 edited own child'}});
      check(table+': published edit retains moderation refusal',publishedEdit.status===403&&publishedEdit.data?.code==='42501'&&publishedEdit.data?.message==='Published content must be resubmitted for moderation before editing.');
      check(table+': published edit leaves body unchanged',(await db.query('select body from public.'+table+' where id=$1',[ids[key]])).rows[0].body==='A06 child');
      await db.query('update public.'+parent+' set deleted_at=null where id=$1',[ids[pkey]]);
      await db.query("update public."+table+" set status='pending' where id=$1 and author_id=$2",[ids[key],other.id]);
      await db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]]);
      check(table+': own pending edit with hidden parent',must(await request(route,{method:'PATCH',token:other.token,body:{body:'A06 edited own child'}})).length===1);
      check(table+': own edit persisted',(await db.query('select body from public.'+table+' where id=$1',[ids[key]])).rows[0].body==='A06 edited own child');
      await db.query('update public.'+parent+' set deleted_at=null where id=$1',[ids[pkey]]);
      await db.query("update public."+table+" set status='approved' where id=$1 and author_id=$2",[ids[key],other.id]);
      await db.query('update public.'+parent+' set deleted_at=now() where id=$1',[ids[pkey]]);
      check(table+': own soft delete with hidden parent',must(await request(route,{method:'PATCH',token:other.token,body:{deleted_at:new Date().toISOString()}})).length===1);
      check(table+': own soft delete persisted',(await db.query('select deleted_at is not null as ok from public.'+table+' where id=$1',[ids[key]])).rows[0].ok);
    }
    await reset();await db.query("update public.posts set visibility='private' where id=$1",[ids.post]);
    check('Parent owner retains private-post comments',must(await raw('post_comments','comment',owner)).length===1);
    check('Parent owner actual app retains private-post comments',(await owner.app.comments(ids.post)).length===1);
    await reset();await db.query("update public.answers set status='pending' where id=$1",[ids.answer]);
    check('Answer owner actual app retains own pending answer',(await other.app.answers(ids.question)).length===1);
  } catch(error) { result.failure={phase,message:error.message}; }
  finally {
    try {
      for(const f of s.fixtures) {
        const rows=(await identity(f.email)).rows; assert.ok(rows.length<=1);
        if(rows.length) { validateFixture(rows[0],f,s.runId); f.id=rows[0].id; f.cleanupValidated=true; }
      }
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
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id])).rows[0];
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
module.exports={validateRequest,appReads};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
