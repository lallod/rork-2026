const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary, validateRun: validateTarget } = require('./a06-private-media-rollback-check.cjs');
const { snapshot: sharingSnapshot } = require('./a06-synthetic-sharing-rollback-check.cjs');
const { TABLES: priorTables } = require('./a06-activate-stage-synthetic-sharing.cjs');

const FILE = 'supabase/migrations/202609290003_message_shared_content_reference_guard.sql';
const VERSION = '202609290003';
const SOURCE_SHA = '1bc910b5dff79768234ad9a050519e3d8e6c09ed0e6d0e4de07c7bf6d6d77ebe';
const BASELINE = 'e76547f012fc4e0c685c7b774b373e15c3b210a7f7ab9169cd6a612c70a83418';
const GUARD = 'guard_message_shared_entity_visible';
const TRIGGER = 'messages_shared_entity_visible_guard';
const EXTRA = ['messages','message_attachments','conversations','conversation_members','matches','notifications','push_delivery_queue'];
const TABLES = [...new Set([...priorTables, ...EXTRA.map(name => `public.${name}`)])];
const canonical = text => text.replace(/\r\n/g,'\n').trim();

function validateRun(env, args, sql) {
  validateTarget(env,args);
  assert.equal(hash(sql),SOURCE_SHA,'Exact reviewed candidate required');
}
function validateBefore(state) {
  assert.equal(hash(JSON.stringify(state.sharing)),BASELINE,'Previously verified staging state changed');
  assert.equal(state.sharing.media.attachments.versions.length,175);
  assert.ok(!state.sharing.media.attachments.versions.some(row => row.version === VERSION));
  assert.equal(state.guard.length,1);
  const original = fs.readFileSync('supabase/migrations/202607100022_message_shared_entity_visibility_guard.sql','utf8');
  assert.equal(canonical(state.guard[0].definition.split('$function$')[1]),canonical(original.split('$$')[1]));
  assert.ok(![...state.triggers,...state.sharing.triggers].some(row => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)),
    'External trigger effects require separate review');
}
async function snapshot(db) {
  return {
    sharing: await sharingSnapshot(db),
    guard: (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl,
      pg_get_userbyid(p.proowner) as owner,coalesce((select jsonb_agg(jsonb_build_object('grantee',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'grantable',a.is_grantable) order by a.grantee) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),'[]'::jsonb) as grants
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`,[GUARD])).rows,
    triggers: (await db.query(`select c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition,pg_get_functiondef(t.tgfoid) as function_definition
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname=any($1) and not t.tgisinternal order by 1,2`,[EXTRA])).rows,
    policies: (await db.query(`select tablename,policyname,roles::text[],cmd,qual,with_check from pg_policies
      where schemaname='public' and tablename=any($1) order by 1,2`,[EXTRA])).rows,
    privileges: (await db.query(`select role,has_table_privilege(role,'public.messages','SELECT') as select,
      has_table_privilege(role,'public.messages','INSERT') as insert,has_table_privilege(role,'public.messages','UPDATE') as update
      from unnest(array['anon','authenticated']) role order by role`)).rows,
  };
}
function outsideCandidate(state) {
  const copy = JSON.parse(JSON.stringify(state));
  copy.guard = [];
  copy.triggers = copy.triggers.filter(row => row.tgname !== TRIGGER);
  copy.sharing.media.attachments.triggers = copy.sharing.media.attachments.triggers.filter(row => row.tgname !== TRIGGER);
  return copy;
}
async function dataSnapshot(db) {
  const rows = [];
  for (const table of TABLES) rows.push({table,...(await db.query(`select count(*)::int as count,
    md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from ${table} t`)).rows[0]});
  return rows;
}
async function fixtures(db, runId, ids) {
  for (const who of ['sender','recipient','actor']) {
    const id=ids[who],email=`a06-ordinary-${who}-${runId}@qa.invalid`,asset=crypto.randomUUID(),photoPath=`${id}/a06-${runId}/profile.png`;
    await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
      jsonb_build_object('purpose','a06_ordinary_rollback','run_id',$3::text),now(),now())`,[id,email,runId]);
    await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
      values($1,$2,'A06 sharing fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
      is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,[id,email]);
    await db.query("insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status) values($1,$2,'profile-photos',$3,'image/png',68,'approved')",[asset,id,photoPath]);
    await db.query("insert into public.profile_photos(user_id,media_asset_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')",[id,asset,photoPath]);
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'visible')",[id]);
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 sharing fixture profile',about='A06 isolated transaction-only sharing fixture.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%'
      order by group_slug,sort_order limit 3) choices) where user_id=$1`,[id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_ordinary_rollback')",[id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_ordinary_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[id]);
    assert.equal((await db.query('select public.is_public_dating_profile($1) as visible',[id])).rows[0].visible,true);
  }
  await db.query('insert into public.matches(user_a_id,user_b_id) values(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))',[ids.sender,ids.recipient]);
  await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility) values($1,$2,'A06 event',now()+interval '10 days','approved','public')",[ids.event,ids.actor]);
  await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 post','approved','public')",[ids.post,ids.actor]);
  await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 provider','A06 service','approved')",[ids.service,ids.actor]);
  await db.query("insert into public.payment_transactions(id,user_id,provider,purpose,status,amount_cents,currency,metadata) values($1,$2,'a06_rollback_fixture','service_listing','succeeded',0,'NOK',$3)",
    [ids.payment,ids.actor,JSON.stringify({fixture:true,runId})]);
  await db.query("insert into public.service_listings(id,provider_id,status,payment_transaction_id) values($1,$2,'active',$3)",[ids.listing,ids.service,ids.payment]);
  await db.query("insert into public.media_assets(id,owner_id,bucket,storage_path,status) values($1,$2,'message-media',$3,'approved')",[ids.asset,ids.sender,`${ids.sender}/a06-${runId}/sent.png`]);
}
function rollbackReference(before) {
  const old=before.guard[0], trigger=before.triggers.find(row=>row.tgname===TRIGGER);
  assert.ok(old && trigger);
  const quote=name=>'"'+name.replace(/"/g,'""')+'"';
  return ['-- Reference only. Separate approval and exact applied-state check required. No message rows rewritten.',
    'begin;',"set local lock_timeout='3s';",old.definition+';',`alter function public.${GUARD}() owner to ${quote(old.owner)};`,
    `revoke all on function public.${GUARD}() from public,anon,authenticated;`,
    ...old.grants.map(g=>`grant execute on function public.${GUARD}() to ${g.grantee==='PUBLIC'?'PUBLIC':quote(g.grantee)}${g.grantable?' with grant option':''};`),
    `drop trigger ${TRIGGER} on public.messages;`,trigger.definition+';',
    `delete from supabase_migrations.schema_migrations where version='${VERSION}';`,"notify pgrst,'reload schema';",'commit;',''].join('\n');
}
async function main() {
  const sql=fs.readFileSync(FILE,'utf8'); validateRun(process.env,process.argv.slice(2),sql);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),application_name:'kurdlove-a06-ordinary-rollback',password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const ids=Object.fromEntries(['sender','recipient','actor','event','post','service','listing','payment','asset','missing'].map(name=>[name,crypto.randomUUID()]));
  const directory=path.join('tmp/a06-ordinary-sharing',runId); fs.mkdirSync(directory,{recursive:true});
  const report={task:'A06/H03',projectRef:STAGING_REF,runId,mode:'rollback-only',startedAt:new Date().toISOString(),sourceFile:FILE,sourceSha256:hash(sql),
    probeSha256:hash(fs.readFileSync(__filename)),checks:[],limits:['Actual staging PostgreSQL with non-admin roles/claims. Not Auth HTTP, Storage bytes, concurrency or native UI.',
      'Only fresh transaction-local fixtures are written. Existing AI targets are read-only. No permanent activation or ledger write.',
      'Simulated transaction-local payment metadata only; no payment provider. Production, admin, MFA, flags and schedules untouched.']};
  const save=()=>fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(report,null,2)+'\n');
  const check=(name,pass)=>{report.checks.push({name,status:pass?'PASS':'FAIL'});save();assert.ok(pass,name);};
  const deny=async(name,work,code='22023',message)=>{let error;try{await work();}catch(e){error=e;}
    const pass=error?.code===code && (!message || error.message===message);
    if(!pass)report.unexpected={name,code:error?.code,message:error?.message};check(name,pass);};
  const query=(who,text,values,role='authenticated')=>ordinary(db,who,()=>db.query(text,values),role);
  const isolated=async(work)=>{await db.query('savepoint isolated');try{return await work();}finally{
    await db.query('rollback to savepoint isolated');await db.query('release savepoint isolated');}};
  const send=(patch={},who=ids.sender,role='authenticated')=>{
    const v={attempt:crypto.randomUUID(),type:null,id:null,title:null,image:null,meta:{},kind:'text',asset:null,path:null,...patch};
    return query(who,`select row_to_json(public.send_message_idempotent($1,$2,'A06 ordinary share',$3,$4,null,$5,$6,$7,$8,$9::jsonb,$10,null,'image')) as value`,
      [ids.recipient,v.attempt,v.kind,v.asset,v.type,v.id,v.title,v.image,JSON.stringify(v.meta),v.path],role).then(r=>r.rows[0].value);
  };
  const resolve=(refs,who=ids.sender)=>query(who,'select public.beta_message_shared_entities($1::jsonb) as items',[JSON.stringify(refs)]).then(r=>r.rows[0].items);
  let before,dataBefore,inTransaction=false,phase='connect';
  try {
    await db.connect();await observer.connect();phase='preflight';
    before=await snapshot(db);validateBefore(before);dataBefore=await dataSnapshot(db);
    report.beforeFingerprint=hash(JSON.stringify(before));
    fs.writeFileSync(path.join(directory,'before.json'),JSON.stringify(before,null,2)+'\n');
    await db.query('begin read write');inTransaction=true;
    await db.query("set local lock_timeout='3s'");await db.query("set local statement_timeout='15s'");await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive staging probe lock',(await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged on entering transaction',hash(JSON.stringify(await snapshot(db)))===report.beforeFingerprint);
    phase='fixtures';await fixtures(db,runId,ids);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids.sender]);
    const target=(await db.query('select id from public.beta_synthetic_profiles where public.is_visible_beta_synthetic_profile(id) order by id limit 1')).rows[0]?.id;
    assert.ok(target);
    const synthetic=(await db.query(`select distinct on(activity_type) id,activity_type from public.beta_synthetic_activities where activity_type=any($1)
      and public.is_visible_beta_synthetic_activity(id,array[activity_type]) order by activity_type,id`,[['event','post','service']])).rows;
    assert.equal(synthetic.length,3);
    const refs=[{type:'event',id:ids.event},{type:'post',id:ids.post},{type:'service',id:ids.service},{type:'profile',id:ids.actor},
      ...synthetic.map(r=>({type:r.activity_type,id:r.id,synthetic:true})),{type:'profile',id:target,synthetic:true}];
    phase='baseline';
    for(const type of ['event','post']) await isolated(async()=>{
      await db.query(`update public.${type==='event'?'events':'posts'} set visibility='private' where id=$1`,[ids[type]]);
      const row=await send({type,id:ids[type],image:'https://untrusted.invalid/track'});
      check(`Baseline: private ${type} and raw preview accepted`,row.shared_entity_image==='https://untrusted.invalid/track' && (await resolve([{type,id:ids[type]}])).length===0);
    });
    const plainArgs={attempt:crypto.randomUUID()},plain=await send(plainArgs),conversation=plain.conversation_id;
    const legacyArgs={...refs[0],attempt:crypto.randomUUID(),image:'https://untrusted.invalid/legacy'},legacy=await send(legacyArgs);
    await isolated(async()=>{
      await db.query("update public.messages set shared_entity_image='https://untrusted.invalid/changed' where id=$1",[legacy.id]);
      check('Baseline: image-only privileged update bypasses old share trigger',(await db.query('select shared_entity_image from public.messages where id=$1',[legacy.id])).rows[0].shared_entity_image==='https://untrusted.invalid/changed');
    });
    const originalRows=(await db.query('select * from public.messages where conversation_id=$1 order by id',[conversation])).rows;
    phase='candidate';await db.query(sql);
    check('Candidate does not rewrite existing messages',JSON.stringify((await db.query('select * from public.messages where conversation_id=$1 order by id',[conversation])).rows)===JSON.stringify(originalRows));
    check('Existing plain-text retry remains exact',JSON.stringify(await send(plainArgs))===JSON.stringify(plain));
    await deny('Legacy preview URL retry is explicitly rejected, not silently rewritten',()=>send(legacyArgs));
    const receipts=[];
    for(const ref of refs) {
      const args={...ref,title:'Untrusted snapshot',attempt:crypto.randomUUID()},row=await send(args);receipts.push({args,row});
      check(`${ref.synthetic?'AI':'Real'} ${ref.type}: send and exact retry`,row.shared_entity_id===ref.id && JSON.stringify(await send(args))===JSON.stringify(row));
      const [card]=await resolve([ref]);
      check(`${ref.synthetic?'AI':'Real'} ${ref.type}: current canonical preview`,card?.id===ref.id && card.title!==args.title && card.routeId===(ref.synthetic && ref.type!=='profile'?`ai:${ref.id}`:ref.id));
      await deny(`${ref.synthetic?'AI':'Real'} ${ref.type}: conflicting retry refused`,()=>send({...args,title:'Changed'}));
    }
    const invalid=[{type:'event',id:ids.missing},{type:'event',id:ids.post},{type:'event'},{id:ids.event},{type:'story',id:ids.event},
      {title:'Orphan'},{image:'https://untrusted.invalid/track'},{meta:{url:'bad'}},{meta:[]},{type:'event',id:ids.event,image:'https://untrusted.invalid/track'},
      {type:'event',id:ids.event,title:'x'.repeat(301)},{type:'service',id:ids.listing}];
    for(const [i,value] of invalid.entries())await deny(`Invalid payload ${i} denied`,()=>send(value));
    for(const [label,index,change,params] of [
      ['private event',0,"update public.events set visibility='private' where id=$1",[ids.event]],
      ['hidden event',0,"update public.events set status='hidden' where id=$1",[ids.event]],
      ['deleted event',0,'update public.events set deleted_at=now() where id=$1',[ids.event]],
      ['private post',1,"update public.posts set visibility='private' where id=$1",[ids.post]],
      ['expired service',2,"update public.service_listings set status='expired' where id=$1",[ids.listing]],
      ['private profile',3,"update public.profiles set profile_visibility='none' where user_id=$1",[ids.actor]],
      ['blocked author',0,'insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.sender,ids.actor]],
    ])await isolated(async()=>{
      await db.query(change,params);const item=receipts[index];
      check(`${label}: preview omitted`,(await resolve([refs[index]])).length===0);
      await deny(`${label}: retry denied`,()=>send(item.args));await deny(`${label}: new send denied`,()=>send({...item.args,attempt:crypto.randomUUID()}));
      await db.query('update public.messages set deleted_at=now() where id=$1',[item.row.id]);
      check(`${label}: soft deletion still works`,Boolean((await db.query('select deleted_at from public.messages where id=$1',[item.row.id])).rows[0].deleted_at));
    });
    await isolated(async()=>{
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.recipient,ids.actor]);
      check('Recipient-specific block hides its preview only',(await resolve([refs[0]],ids.recipient)).length===0 && (await resolve([refs[0]])).length===1);
    });
    for(const assignment of ["shared_entity_title='Changed'","shared_entity_image='https://untrusted.invalid/track'",`shared_entity_id='${ids.post}'`,
      "shared_entity_type='post'","shared_entity_meta='{\"url\":\"bad\"}'::jsonb"])
      await deny(`Privileged update cannot alter ${assignment.split('=')[0]}`,()=>isolated(()=>db.query(`update public.messages set ${assignment} where id=$1`,[receipts[0].row.id])));
    for(const deleted of [null,new Date().toISOString()])await deny(`Direct raw preview insert rejected (deleted=${Boolean(deleted)})`,()=>query(ids.sender,
      `insert into public.messages(conversation_id,sender_id,body,message_type,shared_entity_type,shared_entity_id,shared_entity_image,deleted_at)
      values($1,$2,'Bypass','text','event',$3,'https://untrusted.invalid/track',$4)`,[conversation,ids.sender,ids.event,deleted]));
    const direct=`insert into public.messages(conversation_id,sender_id,body,message_type,shared_entity_type,shared_entity_id) values($1,$2,'Direct','text','event',$3)`;
    await query(ids.sender,direct,[conversation,ids.sender,ids.event]);check('Direct valid share remains allowed',true);
    await deny('Outsider cannot insert into conversation',()=>query(ids.actor,direct,[conversation,ids.actor,ids.event]),'P0001','Message sender must be a conversation member.');
    await deny('Sender impersonation refused',()=>query(ids.sender,direct,[conversation,ids.actor,ids.event]));
    const update=await query(ids.sender,"update public.messages set shared_entity_title='Changed' where id=$1 returning id",[receipts[0].row.id]);
    check('RLS permits no member share-update rows',update.rowCount===0 && (await db.query('select shared_entity_title from public.messages where id=$1',[receipts[0].row.id])).rows[0].shared_entity_title===receipts[0].args.title);
    check('Outsider cannot read shared messages',(await query(ids.actor,'select count(*)::int as n from public.messages where conversation_id=$1',[conversation])).rows[0].n===0);
    await isolated(async()=>{
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)',[ids.sender,ids.recipient]);
      await deny('Blocked conversation refuses send',()=>send(refs[0]),'42501');
    });
    await deny('Anonymous cannot send',()=>send({},null,'anon'),'42501');
    await deny('Missing identity cannot send',()=>send({},null),'42501');
    const imageArgs={...refs[0],attempt:crypto.randomUUID(),kind:'image',asset:ids.asset,path:`${ids.sender}/a06-${runId}/sent.png`},image=await send(imageArgs);
    check('Shared message with owned attachment retains exact receipt',image.media_asset_id===ids.asset && JSON.stringify(await send(imageArgs))===JSON.stringify(image));
    check('Exactly one attachment persisted',(await db.query('select count(*)::int as n from public.message_attachments where message_id=$1',[image.id])).rows[0].n===1);
    await db.query(sql);check('Candidate repeat application preserves plain retry',JSON.stringify(await send(plainArgs))===JSON.stringify(plain));
    const active=await snapshot(db);
    check('Only reviewed function and trigger change',JSON.stringify(outsideCandidate(active))===JSON.stringify(outsideCandidate(before)));
    check('Guard is not directly executable by client roles',(await db.query(`select not has_function_privilege('anon','public.${GUARD}()','EXECUTE')
      and not has_function_privilege('authenticated','public.${GUARD}()','EXECUTE') as safe`)).rows[0].safe);
    report.candidateFingerprint=hash(JSON.stringify(active));
    fs.writeFileSync(path.join(directory,'candidate-state.json'),JSON.stringify(active,null,2)+'\n');
    fs.writeFileSync(path.join(directory,'rollback-reference.sql'),rollbackReference(before));
  }catch(error){report.failure={phase,code:error.code,message:error.message};}
  finally{
    if(inTransaction)try{await db.query('rollback');report.rollbackConfirmed=true;}catch(error){report.rollbackError=error.message;}
    await db.end().catch(()=>{});
    if(before && dataBefore)try{
      await observer.query('begin isolation level repeatable read read only');
      report.afterFingerprint=hash(JSON.stringify(await snapshot(observer)));
      check('Independent readback: schema, permissions, flags and ledger restored',report.afterFingerprint===report.beforeFingerprint);
      const afterData=await dataSnapshot(observer);
      check('Independent readback: users, MFA, content, messages and queues unchanged',JSON.stringify(afterData)===JSON.stringify(dataBefore));
      report.dataFingerprints=afterData;
      report.residue=(await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.messages where sender_id=any($1::uuid[])) as messages,
        (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets`,[[ids.sender,ids.recipient,ids.actor]])).rows[0];
      check('No fixture users, messages or assets remain',Object.values(report.residue).every(n=>n===0));
      await observer.query('rollback');report.independentReadback=true;
    }catch(error){report.cleanupFailure=error.message;}
    await observer.end().catch(()=>{});report.finishedAt=new Date().toISOString();
    report.status=!report.failure && !report.cleanupFailure && report.rollbackConfirmed && report.independentReadback?'PASS':'FAIL';
    if(report.status==='PASS')fs.writeFileSync(path.join(directory,'candidate-package.json'),JSON.stringify({task:'A06/H03',projectRef:STAGING_REF,status:'PREPARED_NOT_ACTIVATED',
      files:[{file:FILE,version:VERSION,sha256:SOURCE_SHA}],baselineFingerprint:report.beforeFingerprint,candidateFingerprint:report.candidateFingerprint,
      rollbackReferenceSha256:hash(fs.readFileSync(path.join(directory,'rollback-reference.sql'))),
      activationRequires:'Exact owner approval, unchanged baseline/source, atomic staging activation and targeted HTTP aftertest. Coordinate client compatibility.',productionChanged:false},null,2)+'\n');
    save();console.log(JSON.stringify({...report,evidence:path.join(directory,'results.json')},null,2));if(report.status!=='PASS')process.exitCode=1;
  }
}
module.exports={FILE,VERSION,SOURCE_SHA,BASELINE,validateRun,validateBefore,snapshot,outsideCandidate,rollbackReference};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
