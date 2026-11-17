const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const {FILE,VERSION,SOURCE_SHA,readState,validateApplied}=require('./a06-activate-stage-reaction-targets.cjs');
const {PURPOSE,ORIGIN,TARGETS,validateRun,validateFixture,validateRequest:baseValidateRequest,appReactions}=require('./a06-stage-reaction-values-check.cjs');
function validateRequest(route,request,state) {
  const u=new URL(route,ORIGIN);
  const table=u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  assert.ok(u.pathname.startsWith('/auth/v1/')||table==='posts'||Object.hasOwn(TARGETS,table||''),'Only fixture Auth and ordinary reaction routes');
  return baseValidateRequest(route,request,state);
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const ids = Object.fromEntries(['post','comment','story','question','answer','photo_owner','photo_other'].map(k => [k,crypto.randomUUID()]));
  const s = { runId: crypto.randomUUID(), fixtures: [], ids, targets: { posts: ids.post,post_reactions: ids.post,post_comment_reactions: ids.comment,story_reactions: ids.story,answer_reactions: ids.answer },
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-reaction-targets-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION,sha256: SOURCE_SHA },checks: [],cleanup: [],limits: [
      'Actual Auth JWT, PostgREST and app reaction functions with fixture account wrapper; not native UI or lifecycle testing.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Ordinary reaction write visibility only; AI reactions, concurrency and child-data read defects remain open.' ] };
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
  const rowRoute = (table,user,select=TARGETS[table]+',user_id,reaction') => `/rest/v1/${table}?${TARGETS[table]}=eq.${s.targets[table]}&user_id=eq.${user.id}&select=${select}`;
  const read = (table,user) => request(rowRoute(table,user),{token:user.token});
  const write = (table,user,reaction,as=user) => request(`/rest/v1/${table}?on_conflict=${TARGETS[table]},user_id`,{method:'POST',token:as?.token,body:{[TARGETS[table]]:s.targets[table],user_id:user.id,reaction}});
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
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 reaction fixture','approved','public')",[ids.post,owner.id]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.comment,ids.post,other.id]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 fixture','approved')",[ids.story,owner.id]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[ids.question,owner.id]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.answer,ids.question,other.id]);

    phase='http-target-contracts';
    const resetTargets = async () => {
      await db.query('delete from public.blocks where blocker_id=any($1::uuid[]) and blocked_id=any($1::uuid[])',[s.fixtures.map(f=>f.id)]);
      await db.query("update public.posts set status='approved',deleted_at=null,visibility='public' where id=$1 and author_id=$2",[ids.post,owner.id]);
      await db.query("update public.post_comments set status='approved',deleted_at=null where id=$1 and author_id=$2",[ids.comment,other.id]);
      await db.query("update public.stories set status='approved',deleted_at=null,expires_at=now()+interval '1 day' where id=$1 and author_id=$2",[ids.story,owner.id]);
      await db.query("update public.questions set status='approved',deleted_at=null where id=$1 and author_id=$2",[ids.question,owner.id]);
      await db.query("update public.answers set status='approved',deleted_at=null where id=$1 and author_id=$2",[ids.answer,other.id]);
    };
    const targetInfo={
      post_reactions:['posts',ids.post,owner],
      post_comment_reactions:['post_comments',ids.comment,other],
      story_reactions:['stories',ids.story,owner],
      answer_reactions:['answers',ids.answer,other],
    };
    for(const [table,[targetTable,targetId,targetAuthor]] of Object.entries(targetInfo)) {
      await resetTargets();
      must(await write(table,actor,'like'));
      check(table+': public target write/readback',must(await read(table,actor))[0]?.reaction==='like');
      must(await request(rowRoute(table,actor),{method:'PATCH',token:actor.token,body:{reaction:'like'}}));
      check(table+': visible target reaction-only PATCH',must(await read(table,actor)).length===1);
      must(await request(rowRoute(table,actor),{method:'DELETE',token:actor.token}));
      const cases=[
        ['deleted-target',()=>db.query('update public.'+targetTable+' set deleted_at=now() where id=$1 and author_id=$2',[targetId,targetAuthor.id])],
        ['pending-target',()=>db.query("update public."+targetTable+" set status='pending' where id=$1 and author_id=$2",[targetId,targetAuthor.id])],
      ];
      const blockAuthors=targetAuthor.id===owner.id?[owner]:[owner,targetAuthor];
      for(const author of blockAuthors)for(const reverse of [false,true])cases.push([
        'block-'+author.label+'-'+(reverse?'owner-to-actor':'actor-to-owner'),
        ()=>db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',reverse?[author.id,actor.id]:[actor.id,author.id]),
      ]);
      if(table==='post_reactions'||table==='post_comment_reactions')cases.push(['private-post',()=>db.query("update public.posts set visibility='private' where id=$1 and author_id=$2",[ids.post,owner.id])]);
      if(table==='post_comment_reactions')cases.push(['deleted-parent',()=>db.query('update public.posts set deleted_at=now() where id=$1 and author_id=$2',[ids.post,owner.id])]);
      if(table==='answer_reactions')cases.push(['deleted-parent',()=>db.query('update public.questions set deleted_at=now() where id=$1 and author_id=$2',[ids.question,owner.id])]);
      if(table==='story_reactions')cases.push(['expired-story',()=>db.query("update public.stories set expires_at=now()-interval '1 hour' where id=$1 and author_id=$2",[ids.story,owner.id])]);
      for(const [name,change] of cases) {
        await resetTargets(); await change();
        const rejected=await write(table,actor,'like');
        check(table+': '+name+' new reaction rejected',rejected.status===400&&rejected.data?.code==='P0001');
        check(table+': '+name+' no new reaction persisted',must(await read(table,actor)).length===0);
        await resetTargets(); must(await write(table,actor,'like')); await change();
        const patched=await request(rowRoute(table,actor),{method:'PATCH',token:actor.token,body:{reaction:'like'}});
        check(table+': '+name+' reaction-only PATCH rejected',patched.status===400&&patched.data?.code==='P0001');
        check(table+': '+name+' rejected PATCH preserves reaction',must(await read(table,actor))[0]?.reaction==='like');
        const removed=must(await request(rowRoute(table,actor),{method:'DELETE',token:actor.token}));
        check(table+': '+name+' own removal allowed',removed.length===1&&must(await read(table,actor)).length===0);
      }
    }
    await resetTargets();
    check('App post reaction confirmed',await actor.app.post(ids.post,actor.id,true,'love'));
    check('App post unlike confirmed',await actor.app.post(ids.post,actor.id,false,'like')===false);
    await db.query("update public.posts set visibility='private' where id=$1 and author_id=$2",[ids.post,owner.id]);
    await assert.rejects(()=>actor.app.post(ids.post,actor.id,true,'love'),/Post is not available/);
    check('App respects inaccessible post',true);
    check('App rejected private target has no stored reaction',must(await read('post_reactions',actor)).length===0);
    must(await write('post_reactions',owner,'like'));
    check('Owner private approved-post reaction retained',must(await read('post_reactions',owner)).length===1);
    must(await request(rowRoute('post_reactions',owner),{method:'DELETE',token:owner.token}));
    await resetTargets();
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
    await db.end(); await observer.end(); result.finishedAt=new Date().toISOString();
    result.status=result.failure||result.afterFailure||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS'; save();
    console.log(JSON.stringify({status:result.status,runId:s.runId,checks:result.checks.length,failure:result.failure,afterFailure:result.afterFailure,cleanup:result.cleanup,evidence:directory},null,2));
    if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
