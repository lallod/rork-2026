const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, SOURCE_SHA, readState, validateApplied } = require('./a06-activate-stage-reaction-values.cjs');
const { REACTIONS } = require('./a06-reaction-values-check.cjs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const PURPOSE = 'a06_reaction_values_http', ORIGIN = `https://${STAGING_REF}.supabase.co`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TARGETS = { post_reactions: 'post_id', post_comment_reactions: 'comment_id', story_reactions: 'story_id', answer_reactions: 'answer_id' };
function validateRun(env, args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup']);
}
function validateFixture(row, f, runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId)); assert.ok(!f.id || row.id === f.id);
  assert.equal(row.email, f.email); assert.equal(row.purpose, PURPOSE); assert.equal(row.run_id, runId);
  assert.ok(!row.role || row.role === 'member', 'Never touch an administrator');
}
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN); assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  const userIds = s.fixtures.map(f => f.id).filter(Boolean);
  if (token === s.service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(s.fixtures.some(f => f.email === body.email));
      assert.match(body.email, new RegExp(`^a06-reaction-(owner|actor|other)-${s.runId}@qa\\.invalid$`));
      assert.equal(body.email_confirm, true); assert.equal(body.app_metadata, undefined);
      assert.ok(Object.keys(body).every(k => ['email','password','email_confirm','user_metadata'].includes(k)));
      assert.deepEqual(body.user_metadata, { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 reaction fixture' }); return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && s.fixtures.some(f => f.id === id && f.cleanupValidated)); return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(method, 'POST'); assert.equal(token, s.anon); assert.ok(s.fixtures.some(f => f.email === body.email)); return;
  }
  assert.ok(token === s.anon || s.fixtures.some(f => f.token === token));
  if (route === '/auth/v1/user') { assert.equal(method, 'GET'); return; }
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST'); assert.equal(u.search, '');
    if (u.pathname === '/rest/v1/rpc/beta_synthetic_activity_engagement') {
      assert.deepEqual(Object.keys(body), ['activity_ids']); assert.deepEqual(body.activity_ids, [s.ids.aiPost]); return;
    }
    assert.equal(u.pathname, '/rest/v1/rpc/set_beta_synthetic_activity_interaction');
    assert.equal(body.activity_id_value, s.ids.aiPost);
    assert.ok(['like','save','rsvp'].includes(body.interaction_type_value)); assert.equal(typeof body.enabled_value, 'boolean');
    assert.ok(Object.keys(body).every(k => ['activity_id_value','interaction_type_value','enabled_value','reaction_value','user_id'].includes(k)));
    assert.ok(body.user_id === undefined || userIds.includes(body.user_id)); return;
  }
  const table = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  assert.ok(table === 'posts' || table === 'beta_synthetic_activity_interactions' || Object.hasOwn(TARGETS, table || ''));
  if (table === 'beta_synthetic_activity_interactions') {
    assert.equal(method, 'POST'); assert.equal(u.search, ''); assert.equal(body.activity_id, s.ids.aiPost);
    assert.ok(userIds.includes(body.user_id)); assert.equal(body.interaction_type, 'like');
    assert.ok(Object.keys(body).every(k => ['activity_id','user_id','interaction_type','reaction'].includes(k))); return;
  }
  const column = table === 'posts' ? 'id' : TARGETS[table], target = s.targets[table];
  assert.ok(['GET','POST','PATCH','DELETE'].includes(method));
  assert.ok([...u.searchParams.keys()].every(k => ['select','status','deleted_at','on_conflict',column,'user_id'].includes(k)));
  if (table === 'posts') assert.equal(method, 'GET');
  if (method === 'POST') {
    assert.equal(body[column], target); assert.ok(userIds.includes(body.user_id));
    assert.ok(Object.keys(body).every(k => [column,'user_id','reaction'].includes(k)));
    assert.ok([...u.searchParams.keys()].every(k => ['select','on_conflict'].includes(k)));
    if (u.searchParams.has('on_conflict')) assert.equal(u.searchParams.get('on_conflict'), column + ',user_id');
  } else {
    assert.deepEqual(u.searchParams.getAll(column), ['eq.' + target]);
    if (table !== 'posts') {
      assert.equal(u.searchParams.getAll('user_id').length, 1);
      assert.ok(userIds.some(id => u.searchParams.get('user_id') === 'eq.' + id));
    }
    if (method === 'PATCH') assert.deepEqual(Object.keys(body), ['reaction']);
  }
  const select = u.searchParams.get('select');
  if (select) assert.ok([column, column + ',user_id,reaction', 'id,status,deleted_at'].includes(select));
  if (u.searchParams.has('status')) assert.equal(u.searchParams.get('status'), 'eq.approved');
  if (u.searchParams.has('deleted_at')) assert.equal(u.searchParams.get('deleted_at'), 'is.null');
}
function appReactions(client, f) {
  const root = 'rork-2026-main/expo/lib/api/';
  const file = root + 'syntheticActivity.ts', source = ts.createSourceFile(file, fs.readFileSync(file,'utf8'), ts.ScriptTarget.Latest, true);
  const nodes = source.statements.filter(n => ts.isFunctionDeclaration(n) && ['isSyntheticActivityId','rawSyntheticActivityId'].includes(n.name?.text));
  assert.equal(nodes.length, 2);
  const aliases = evaluate(`const SYNTHETIC_ACTIVITY_PREFIX='ai:';${nodes.map(n => n.getText(source)).join('\n')};module.exports={rawSyntheticActivityId};`, file);
  const account = { withPublicationAccount: async (userId, run) => {
    assert.equal(userId, f.id); return run({ userId, client, assertCurrent() { assert.equal(userId, f.id); } });
  } };
  return {
    post: loadSource(root+'postReactions.ts', { imports: { './publicationAccount': account } }).setSupabasePostReaction,
    ai: loadSource(root+'syntheticInteractions.ts', { imports: {
      '@/lib/api/publicationAccount': account, '@/lib/api/syntheticActivity': aliases,
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: client },
    } }),
  };
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const ids = Object.fromEntries(['post','comment','story','question','answer','photo','aiActor','aiPost'].map(k => [k,crypto.randomUUID()]));
  const s = { runId: crypto.randomUUID(), fixtures: [], ids, targets: { posts: ids.post,post_reactions: ids.post,post_comment_reactions: ids.comment,story_reactions: ids.story,answer_reactions: ids.answer },
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-reaction-values-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06',runId: s.runId,projectRef: STAGING_REF,startedAt: new Date().toISOString(),sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION,sha256: SOURCE_SHA },checks: [],cleanup: [],limits: [
      'Actual Auth JWT, PostgREST and app reaction functions with fixture account wrapper; not native UI or lifecycle testing.',
      'Only disposable ordinary users and content. Existing admin/MFA, production, flags and schedules unchanged.',
      'Reaction values and actor isolation; not full target visibility or concurrent counter/RSVP acceptance.' ] };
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
  const rpc = (who,reaction,extra={}) => request('/rest/v1/rpc/set_beta_synthetic_activity_interaction',{method:'POST',token:who?.token,body:{activity_id_value:ids.aiPost,interaction_type_value:'like',enabled_value:true,reaction_value:reaction,...extra}});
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
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',about='A06 isolated reaction fixture for HTTP checks.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`,[owner.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reaction_http')",[owner.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reaction_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[owner.id]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[ids.photo,owner.id,`${owner.id}/a06-reaction.png`]);
    check('Owner is public launch-ready fixture',(await db.query('select public.is_public_dating_profile($1) as ok',[owner.id])).rows[0].ok);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 reaction fixture','approved','public')",[ids.post,owner.id]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.comment,ids.post,owner.id]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 fixture','approved')",[ids.story,owner.id]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')",[ids.question,owner.id]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')",[ids.answer,ids.question,owner.id]);
    await db.query(`insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).*
      from public.beta_synthetic_profiles p where status='available' order by id limit 1`,[ids.aiActor,'a06-reaction-'+s.runId]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'post','{}',true,'available',now())",[ids.aiPost,'a06-reaction-'+s.runId,ids.aiActor]);
    phase='http-contracts';
    for(const reaction of REACTIONS) {
      check('App post write: '+reaction,await actor.app.post(ids.post,actor.id,true,reaction));
      const row=must(await read('post_reactions',actor)); check('App post readback: '+reaction,row.length===1&&row[0].reaction===reaction&&row[0].user_id===actor.id);
    }
    for(const table of Object.keys(TARGETS)) {
      must(await write(table,actor,'like'));
      check(table+': own like stored',must(await read(table,actor))[0]?.reaction==='like');
      for(const value of ['', 'invalid', ' LIKE ', null, ...(table==='post_reactions'?['laugh','angry']:['love'])]) {
        const inserted=await write(table,other,value); check(table+': invalid new value '+JSON.stringify(value),inserted.status===400&&inserted.data?.code===(value===null?'23502':'23514'));
        const patched=await request(rowRoute(table,actor),{method:'PATCH',token:actor.token,body:{reaction:value}});
        check(table+': invalid replacement '+JSON.stringify(value),patched.status===400&&patched.data?.code===(value===null?'23502':'23514'));
      }
      check(table+': invalid writes preserve own value',must(await read(table,actor))[0]?.reaction==='like');
      const forged=await write(table,other,'like',actor); check(table+': impersonation denied',forged.status===403&&forged.data?.code==='42501');
      const anonymous=await write(table,other,'like',null); check(table+': anonymous denied',[401,403].includes(anonymous.status));
      must(await write(table,other,'like'));
      for(const method of ['PATCH','DELETE']) {
        const response=await request(rowRoute(table,other),{method,token:actor.token,body:method==='PATCH'?{reaction:'like'}:undefined});
        check(table+': cannot '+method+' another user',response.status===200&&Array.isArray(response.data)&&response.data.length===0);
      }
      check(table+': other user value retained',must(await read(table,other))[0]?.reaction==='like');
      if(table==='post_reactions') check('App post unlike confirmed',await actor.app.post(ids.post,actor.id,false,'like')===false);
      else must(await request(rowRoute(table,actor),{method:'DELETE',token:actor.token}));
      check(table+': own unlike readback',must(await read(table,actor)).length===0);
      must(await request(rowRoute(table,other),{method:'DELETE',token:other.token}));
    }
    const aiId='ai:'+ids.aiPost;
    for(const value of [...REACTIONS,'laugh','angry',' LOVE ']) {
      const ack=await actor.app.ai.setSyntheticActivityInteraction(aiId,'like',true,actor.id,value);
      check('AI app exact acknowledgement: '+value,ack.enabled===true&&ack.reaction===value.trim().toLowerCase()&&ack.count===1);
      const engagement=(await actor.app.ai.fetchSyntheticActivityEngagement([aiId],actor.id)).get(aiId);
      check('AI app engagement: '+value,engagement?.liked===true&&engagement.reaction===value.trim().toLowerCase()&&engagement.likeCount===1&&engagement.reactionCounts[engagement.reaction]===1);
      const otherState=(await other.app.ai.fetchSyntheticActivityEngagement([aiId],other.id)).get(aiId);
      check('AI other actor state isolated: '+value,otherState?.liked===false&&otherState.reaction===null&&otherState.likeCount===1);
    }
    for(const value of ['', 'invalid']) {
      const calls=httpCount; await assert.rejects(()=>actor.app.ai.setSyntheticActivityInteraction(aiId,'like',true,actor.id,value));
      check('AI client rejects invalid before HTTP: '+value,httpCount===calls);
      const response=await rpc(actor,value); check('AI RPC independently rejects invalid: '+value,response.status===400&&response.data?.code==='22023');
    }
    const forged=await rpc(actor,'like',{user_id:other.id}); check('AI RPC accepts no supplied actor',forged.status===404&&forged.data?.code==='PGRST202');
    const anon=await rpc(null,'like'); check('AI anonymous mutation denied',[401,403].includes(anon.status));
    const direct=await request('/rest/v1/beta_synthetic_activity_interactions',{method:'POST',token:actor.token,body:{activity_id:ids.aiPost,user_id:actor.id,interaction_type:'like',reaction:'like'}});
    check('AI direct table mutation denied',direct.status===403&&direct.data?.code==='42501');
    const saveAck=await actor.app.ai.setSyntheticActivityInteraction(aiId,'save',true,actor.id,'invalid');
    check('AI save keeps null reaction',saveAck.enabled&&saveAck.reaction===null);
    await actor.app.ai.setSyntheticActivityInteraction(aiId,'save',false,actor.id);
    const unsupported=await rpc(actor,'like',{interaction_type_value:'rsvp'}); check('AI target/action rules retained',unsupported.status===400&&unsupported.data?.code==='22023');
    await other.app.ai.setSyntheticActivityInteraction(aiId,'like',true,other.id,'fire');
    check('AI two real actors counted',(await actor.app.ai.fetchSyntheticActivityEngagement([aiId],actor.id)).get(aiId)?.likeCount===2);
    const unlike=await actor.app.ai.setSyntheticActivityInteraction(aiId,'like',false,actor.id,'like');
    check('AI own unlike exact acknowledgement',unlike.enabled===false&&unlike.reaction===null&&unlike.count===1);
    const retained=(await other.app.ai.fetchSyntheticActivityEngagement([aiId],other.id)).get(aiId);
    check('AI unlike preserves other actor',retained?.liked===true&&retained.reaction==='fire'&&retained.likeCount===1);
    await other.app.ai.setSyntheticActivityInteraction(aiId,'like',false,other.id,'like');
    const empty=(await actor.app.ai.fetchSyntheticActivityEngagement([aiId],actor.id)).get(aiId);
    check('AI final empty state',empty?.liked===false&&empty.reaction===null&&empty.likeCount===0&&Object.keys(empty.reactionCounts).length===0);
  } catch(error) { result.failure={phase,message:error.message}; }
  finally {
    try {
      for(const f of s.fixtures) {
        const rows=(await identity(f.email)).rows; assert.ok(rows.length<=1);
        if(rows.length) { validateFixture(rows[0],f,s.runId); f.id=rows[0].id; f.cleanupValidated=true; }
      }
      await db.query('delete from public.beta_synthetic_activities where id=$1 and actor_profile_id=$2 and seed_key=$3',[ids.aiPost,ids.aiActor,'a06-reaction-'+s.runId]);
      await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2',[ids.aiActor,'a06-reaction-'+s.runId]);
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
          (select count(*)::int from public.beta_synthetic_activity_interactions where user_id=$1 or activity_id=$2) as ai_reactions,
          (select count(*)::int from public.beta_synthetic_activities where id=$2) as ai_activities,(select count(*)::int from public.beta_synthetic_profiles where id=$3) as ai_profiles,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`,[f.id,ids.aiPost,ids.aiActor])).rows[0];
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
module.exports={PURPOSE,ORIGIN,TARGETS,validateRun,validateFixture,validateRequest,appReactions};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
