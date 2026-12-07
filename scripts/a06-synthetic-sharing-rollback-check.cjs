const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary, validateRun: validateTarget } = require('./a06-private-media-rollback-check.cjs');
const { snapshot: mediaSnapshot } = require('./a06-synthetic-media-rollback-check.cjs');

const FILE = 'supabase/migrations/202609290002_synthetic_message_shared_entities.sql';
const VERSION = '202609290002';
const SOURCE_SHA = '69c961f262ecd60a2aba7730c09a9deb26bf098f8af106f3464c11aa821cb0b8';
const BASELINE = '99926294d7a2ee4f88cda468417b88b7394fcf00b0fdf0114912b4f4710a5153';
const HELPERS = ['resolve_beta_message_share', 'beta_message_shared_entities'];
const CORE = 'send_beta_synthetic_profile_message';
const TABLES = ['posts', 'post_media', 'events', 'service_providers', 'service_listings', 'profile_photos',
  'profile_photo_privacy_settings', 'user_locations', 'user_legal_consents', 'blocks', 'payment_transactions'];
const DATA_TABLES = [...TABLES, 'profiles', 'media_assets', 'beta_synthetic_profiles', 'beta_synthetic_activities',
  'beta_synthetic_pool_settings', 'beta_synthetic_activity_settings', 'synthetic_photo_pool',
  'beta_synthetic_profile_messages', 'beta_synthetic_profile_interactions'];
const DEPENDENCIES = ['is_real_active_profile', 'require_real_active_profile', 'can_view_public_profile',
  'is_public_service_provider', 'is_visible_beta_synthetic_profile', 'is_visible_beta_synthetic_activity', 'has_block_between'];
const canonical = text => text.replace(/\r\n/g, '\n').trim();

function validateRun(env, args, sql) {
  validateTarget(env, args);
  assert.equal(hash(sql), SOURCE_SHA, 'Exact reviewed sharing candidate required');
}
function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.media)), BASELINE, 'Applied AI-media baseline changed');
  assert.equal(before.media.attachments.versions.length, 174);
  assert.ok(!before.media.attachments.versions.some(row => row.version === VERSION));
  assert.deepEqual(before.helpers, [], 'Sharing candidate is already present');
}
async function functionRows(db, names) {
  return (await db.query(`select p.proname as name,p.oid::regprocedure::text as signature,
    pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any($1) order by 1,2`, [names])).rows;
}
async function snapshot(db) {
  return {
    media: await mediaSnapshot(db), helpers: await functionRows(db, HELPERS), dependencies: await functionRows(db, DEPENDENCIES),
    boundaries: (await db.query(`select schemaname,tablename,policyname,permissive,roles::text[],cmd,qual,with_check
      from pg_policies where schemaname='public' and tablename=any($1) order by tablename,policyname`, [TABLES])).rows,
    triggers: (await db.query(`select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition,
      pg_get_functiondef(t.tgfoid) as function_definition from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal
      and ((n.nspname='public' and c.relname=any($1)) or (n.nspname='auth' and c.relname='users')) order by 1,2,3`,
    [[...DATA_TABLES]])).rows,
  };
}
async function dataSnapshot(db) {
  const result = [];
  for (const table of [...DATA_TABLES.map(name => `public.${name}`), 'auth.users', 'auth.mfa_factors']) {
    result.push({ table, ...(await db.query(`select count(*)::int as count,
      md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from ${table} t`)).rows[0] });
  }
  return result;
}
function unchangedOutsideCandidate(state) {
  return { ...state, helpers: [], media: { ...state.media, functions: state.media.functions.filter(row => row.name !== CORE) } };
}

async function main() {
  const sql = fs.readFileSync(FILE, 'utf8');
  validateRun(process.env, process.argv.slice(2), sql);
  const { Client } = require('pg');
  const { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), application_name: 'kurdlove-a06-sharing-rollback',
    password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  const db = new Client(options), observer = new Client(options);
  const runId = crypto.randomUUID(), ids = Object.fromEntries(['sender', 'actor', 'event', 'post', 'service', 'listing',
    'profilePhoto', 'profileAsset', 'eventAsset', 'privateAsset', 'payment', 'missing'].map(name => [name, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-synthetic-sharing', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06/H03', projectRef: STAGING_REF, runId, mode: 'rollback-only', startedAt: new Date().toISOString(),
    sourceFile: FILE, sourceSha256: hash(sql), probeSha256: hash(fs.readFileSync(__filename)), checks: [],
    limits: ['Actual staging PostgreSQL, ordinary roles and non-admin claims; not HTTP/JWT login, physical Storage bytes or native UI.',
      'Only fresh transaction-local fixtures are mutated. Existing synthetic targets are read, never changed.',
      'The service listing uses transaction-local simulated payment metadata only; no payment provider is called or payment feature enabled.',
      'No permanent activation, migration ledger write, production, administrator, MFA, flags, worker or schedule change.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  const check = (name, pass) => { report.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  const deny = async (name, work, code = '22023') => {
    let failure; try { await work(); } catch (error) { failure = error; }
    if (failure?.code !== code) report.unexpected = { name, code: failure?.code, message: failure?.message };
    check(name, failure?.code === code);
  };
  let before, dataBefore, inTransaction = false, phase = 'connect';
  try {
    await db.connect(); await observer.connect(); phase = 'preflight';
    before = await snapshot(db); validateBefore(before); dataBefore = await dataSnapshot(db);
    const old = before.media.functions.find(row => row.name === CORE);
    assert.equal(canonical(old.definition.split('$function$')[1]), canonical(fs.readFileSync('supabase/migrations/202609290001_synthetic_message_private_media.sql', 'utf8').split('$$')[1]));
    assert.ok(!before.triggers.some(row => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(row.function_definition)), 'External trigger effects require separate review');
    report.beforeFingerprint = hash(JSON.stringify(before));
    fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    await db.query('begin read write'); inTransaction = true;
    await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='15s'");
    await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive probe lock acquired', (await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline still matches after entering the transaction', hash(JSON.stringify(await snapshot(db))) === report.beforeFingerprint);
    phase = 'fixtures';
    for (const [label, id] of [['sender', ids.sender], ['actor', ids.actor]]) {
      const email = `a06-share-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_share_rollback','run_id',$3::text,'display_name','A06 sharing fixture'),now(),now())`, [id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 sharing fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id,email]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 sharing fixture profile',
      about='A06 isolated transaction-only sharing fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [ids.actor]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_share_rollback')", [ids.actor]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_share_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [ids.actor]);
    for (const [id, owner, bucket] of [[ids.profileAsset,ids.actor,'profile-photos'],[ids.eventAsset,ids.actor,'event-media'],[ids.privateAsset,ids.sender,'message-media']]) {
      await db.query('insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status) values($1,$2,$3,$4,\'image/png\',68,\'approved\')',
        [id,owner,bucket,`${owner}/a06-share-${runId}/${id}.png`]);
    }
    const photoPath = `${ids.actor}/a06-share-${runId}/${ids.profileAsset}.png`;
    await db.query("insert into public.profile_photos(id,user_id,media_asset_id,storage_path,sort_order,is_primary,status) values($1,$2,$3,$4,0,true,'approved')", [ids.profilePhoto,ids.actor,ids.profileAsset,photoPath]);
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'visible')", [ids.actor]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility,cover_media_asset_id,cover_image_url) values($1,$2,'A06 event',now()+interval '10 days','approved','public',$3,'https://untrusted.invalid/legacy.png')", [ids.event,ids.actor,ids.eventAsset]);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 post','approved','public')", [ids.post,ids.actor]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 provider','A06 service','approved')", [ids.service,ids.actor]);
    await db.query("insert into public.payment_transactions(id,user_id,provider,purpose,status,amount_cents,currency,metadata) values($1,$2,'a06_rollback_fixture','service_listing','succeeded',0,'NOK',$3)",
      [ids.payment,ids.actor,JSON.stringify({fixture:true,runId})]);
    await db.query("insert into public.service_listings(id,provider_id,status,payment_transaction_id) values($1,$2,'active',$3)", [ids.listing,ids.service,ids.payment]);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[ids.sender]);
    const target = (await db.query('select id from public.beta_synthetic_profiles where public.is_visible_beta_synthetic_profile(id) order by id limit 1')).rows[0]?.id;
    assert.ok(target, 'Existing visible AI target required'); report.targetId = target;
    const synthetic = (await db.query(`select distinct on(activity_type) id,activity_type from public.beta_synthetic_activities
      where activity_type=any($1) and public.is_visible_beta_synthetic_activity(id,array[activity_type]) order by activity_type,id`, [['post','event','service']])).rows;
    assert.equal(synthetic.length, 3, 'Existing visible post/event/service activities required');
    const refs = [{type:'event',id:ids.event,title:'A06 event'}, {type:'post',id:ids.post,title:'A06 post'},
      {type:'service',id:ids.service,title:'A06 service'}, {type:'profile',id:ids.actor,title:'A06 sharing fixture'},
      ...synthetic.map(row => ({type:row.activity_type,id:row.id,synthetic:true})), {type:'profile',id:target,synthetic:true}];
    const send = (patch = {}, name = CORE + '_v2', who = ids.sender) => {
      assert.ok([CORE,CORE+'_v2'].includes(name)); assert.ok([ids.sender,ids.actor].includes(who));
      const value = { type:null,id:null,title:null,image:null,meta:null,asset:null,messageType:'text',attempt:crypto.randomUUID(),...patch };
      return ordinary(db,who,async () => (await db.query(`select public.${name}(profile_id_value=>$1,body_value=>'A06 sharing test',
        shared_entity_type_value=>$2,shared_entity_id_value=>$3,shared_entity_title_value=>$4,shared_entity_image_value=>$5,
        shared_entity_meta_value=>$6,client_message_id_value=>$7,media_asset_id_value=>$8,message_type_value=>$9) as receipt`,
      [target,value.type,value.id,value.title,value.image,value.meta,value.attempt,value.asset,value.messageType])).rows[0].receipt);
    };
    const resolve = (values, who = ids.sender, role = 'authenticated') => ordinary(db,who,async () =>
      (await db.query('select public.beta_message_shared_entities($1::jsonb) as items',[JSON.stringify(values)])).rows[0].items,role);
    phase = 'baseline';
    const invalidBefore = { type:'event',id:ids.missing,image:'https://untrusted.invalid/track.png',attempt:crypto.randomUUID() };
    const raw = await send(invalidBefore);
    check('Baseline reproduces nonexistent share and raw preview acceptance', raw.sharedEntityId === ids.missing && raw.sharedEntityImage === invalidBefore.image);
    const textBefore = await send();
    phase = 'candidate'; await db.query(sql);
    check('Candidate preserves previously saved text receipt', JSON.stringify(await send({attempt:textBefore.clientMessageId})) === JSON.stringify(textBefore));
    await deny('Candidate rejects retry of old invalid shared payload', () => send(invalidBefore));
    const goodReceipts = [];
    for (const ref of refs) {
      const args = {type:ref.type,id:ref.id,title:'Untrusted snapshot',attempt:crypto.randomUUID()};
      const row = await send(args); goodReceipts.push({args,row});
      check(`${ref.synthetic?'Synthetic':'Real'} ${ref.type}: valid reference and exact receipt`, row.sharedEntityId === ref.id && JSON.stringify(await send(args)) === JSON.stringify(row));
      check(`${ref.synthetic?'Synthetic':'Real'} ${ref.type}: legacy endpoint matches`, JSON.stringify(await send(args,CORE)) === JSON.stringify(row));
      const [preview] = await resolve([ref]);
      check(`${ref.synthetic?'Synthetic':'Real'} ${ref.type}: canonical preview and route`, preview?.id === ref.id && preview.type === ref.type
        && preview.title !== args.title && (ref.title ? preview.title === ref.title : preview.title.startsWith('AI test: '))
        && preview.routeId === (ref.synthetic && ref.type !== 'profile' ? `ai:${ref.id}` : ref.id));
    }
    const invalid = [{type:'event',id:ids.missing},{type:'event',id:ids.post},{type:'event'}, {id:ids.event},
      {type:'story',id:ids.event},{title:'Orphan'}, {image:'https://untrusted.invalid/image'},
      {type:'event',id:ids.event,image:'https://untrusted.invalid/image'}, {type:'event',id:ids.event,title:'x'.repeat(301)}, {meta:'x'.repeat(501)}];
    for (const [index,value] of invalid.entries()) for (const name of [CORE,CORE+'_v2']) {
      await deny(`${name}: invalid payload ${index}`, () => send(value,name));
    }
    for (const [label,index,change,restore,params] of [
      ['nonpublic event',0,"update public.events set visibility='private' where id=$1","update public.events set visibility='public' where id=$1",[ids.event]],
      ['hidden event',0,"update public.events set status='hidden' where id=$1","update public.events set status='approved' where id=$1",[ids.event]],
      ['deleted event',0,'update public.events set deleted_at=now() where id=$1','update public.events set deleted_at=null where id=$1',[ids.event]],
      ['nonpublic post',1,"update public.posts set visibility='private' where id=$1","update public.posts set visibility='public' where id=$1",[ids.post]],
      ['unlisted service',2,"update public.service_listings set status='expired' where id=$1","update public.service_listings set status='active' where id=$1",[ids.listing]],
      ['private profile',3,"update public.profiles set profile_visibility='none' where user_id=$1","update public.profiles set profile_visibility='everyone' where user_id=$1",[ids.actor]],
    ]) {
      await db.query('savepoint visibility_case');
      try {
        await db.query(change,params);
        check(`${label}: current preview omitted`, (await resolve([refs[index]])).length === 0);
        await deny(`${label}: saved retry refused`, () => send(goodReceipts[index].args));
        await deny(`${label}: new attempt refused`, () => send({...goodReceipts[index].args,attempt:crypto.randomUUID()}));
        await db.query(restore,params);
        check(`${label}: restored content retains exact receipt`, JSON.stringify(await send(goodReceipts[index].args)) === JSON.stringify(goodReceipts[index].row));
      } finally { await db.query('rollback to savepoint visibility_case'); await db.query('release savepoint visibility_case'); }
    }
    for (const mode of ['blur_until_match','blur_until_approved']) {
      await db.query('update public.profile_photo_privacy_settings set visibility_mode=$1 where user_id=$2',[mode,ids.actor]);
      const [preview] = await resolve([refs[3]]);
      check(`${mode}: shared profile photo withheld`, preview?.image === null && preview?.profilePath === null);
    }
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1",[ids.actor]);
    check('Public profile photo resolves to owned storage path', (await resolve([refs[3]]))[0]?.profilePath === photoPath);
    for (const asset of [ids.profileAsset,ids.eventAsset]) {
      await db.query("update public.media_assets set status='hidden' where id=$1",[asset]);
      const [preview] = await resolve([asset===ids.profileAsset?refs[3]:refs[0]]);
      check('Hidden canonical asset has no image or legacy fallback', preview?.image === null && preview?.profilePath === null && preview?.mediaAssetId === null);
      await db.query("update public.media_assets set status='approved' where id=$1",[asset]);
    }
    await db.query("insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,'block')",[target,ids.sender]);
    check('Blocked synthetic profile preview omitted', (await resolve([{type:'profile',id:target}])).length === 0);
    await deny('Blocked AI recipient refuses sending', () => send(), '42501');
    await db.query("delete from public.beta_synthetic_profile_interactions where profile_id=$1 and user_id=$2 and interaction_type='block'",[target,ids.sender]);
    const attached = await send({asset:ids.privateAsset,messageType:'image'});
    check('Valid private attachment receipt preserved', attached.mediaAssetId === ids.privateAsset && attached.mediaUri === null);
    await deny('Public asset cannot become private message attachment', () => send({asset:ids.eventAsset,messageType:'image'}));
    await deny('Direct message table writes cannot bypass sharing checks', () => ordinary(db,ids.sender,() => db.query(
      "insert into public.beta_synthetic_profile_messages(profile_id,sender_id,body,shared_entity_type,shared_entity_id) values($1,$2,'bypass','event',$3)",[target,ids.sender,ids.missing])), '42501');
    await deny('Internal resolver is not exposed to ordinary accounts', () => ordinary(db,ids.sender,() => db.query('select public.resolve_beta_message_share($1,$2)',['event',ids.event])), '42501');
    await deny('Anonymous preview reader denied', () => resolve([refs[0]],null,'anon'), '42501');
    for (const values of [null,{},Array(201).fill(refs[0]),[{type:'event',id:'ai:'+ids.event}],[{type:'unknown',id:ids.event}]]) {
      await deny('Reader validates type, UUID and input bounds', () => resolve(values));
    }
    const otherHistory = await ordinary(db,ids.actor,() => db.query('select public.beta_synthetic_profile_message_page($1,1,null,null,$2) as page',[target,goodReceipts[0].row.id]));
    check('Other account cannot read sender shared-message history', otherHistory.rows[0].page.messages.length === 0);
    const active = await snapshot(db);
    check('Existing send grants unchanged', active.media.functions.find(row => row.name === CORE).acl === old.acl);
    check('Only intended functions change; policies, triggers, flags and ledger unchanged', JSON.stringify(unchangedOutsideCandidate(active)) === JSON.stringify(unchangedOutsideCandidate(before)));
    check('Two scoped helper functions installed transactionally', active.helpers.length === 2);
    fs.writeFileSync(path.join(directory,'candidate-state.json'),JSON.stringify(active,null,2)+'\n');
    report.candidateFingerprint = hash(JSON.stringify(active));
    fs.writeFileSync(path.join(directory,'rollback-reference.sql'), ['-- Reference only: separate approval and exact applied-state check required.',
      '-- Does not remove or rewrite message rows.', 'begin;', old.definition+';',
      'drop function public.beta_message_shared_entities(jsonb);','drop function public.resolve_beta_message_share(text,uuid);',
      `delete from supabase_migrations.schema_migrations where version='${VERSION}';`,"notify pgrst,'reload schema';",'commit;',''].join('\n'));
  } catch (error) { report.failure = {phase,code:error.code,message:error.message}; }
  finally {
    if (inTransaction) {
      try { await db.query('rollback'); report.rollbackConfirmed = true; }
      catch (error) { report.rollbackError = error.message; }
    }
    await db.end().catch(() => {});
    if (before && dataBefore) {
      try {
        await observer.query('begin isolation level repeatable read read only');
        const after = await snapshot(observer); report.afterFingerprint = hash(JSON.stringify(after));
        check('Independent readback restores schema, grants, policies, flags and ledger', report.afterFingerprint === report.beforeFingerprint);
        check('Independent readback: existing users, MFA and content unchanged', JSON.stringify(await dataSnapshot(observer)) === JSON.stringify(dataBefore));
        report.residue = (await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
          (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
          (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets,
          (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=any($1::uuid[])) as messages,
          (select count(*)::int from public.events where organizer_id=any($1::uuid[])) as events,
          (select count(*)::int from public.posts where author_id=any($1::uuid[])) as posts,
          (select count(*)::int from public.service_providers where owner_id=any($1::uuid[])) as providers,
          (select count(*)::int from public.payment_transactions where user_id=any($1::uuid[])) as payment_fixtures`,[[ids.sender,ids.actor]])).rows[0];
        check('No fixture identity, content, media or message remains', Object.values(report.residue).every(value => value===0));
        await observer.query('rollback'); report.independentReadback = true;
      } catch (error) { report.cleanupFailure = error.message; }
    }
    await observer.end().catch(() => {});
    report.finishedAt = new Date().toISOString();
    report.status = !report.failure && !report.cleanupFailure && report.rollbackConfirmed && report.independentReadback ? 'PASS' : 'FAIL';
    if (report.status === 'PASS') fs.writeFileSync(path.join(directory,'candidate-package.json'),JSON.stringify({task:'A06/H03',projectRef:STAGING_REF,
      status:'PREPARED_NOT_ACTIVATED',files:[{file:FILE,version:VERSION,sha256:SOURCE_SHA}],baselineFingerprint:report.beforeFingerprint,
      candidateFingerprint:report.candidateFingerprint,rollbackReferenceSha256:hash(fs.readFileSync(path.join(directory,'rollback-reference.sql'))),
      activationRequires:'Exact owner approval, unchanged source and baseline, coordinated client compatibility, atomic activation and targeted HTTP aftertest.',
      productionChanged:false},null,2)+'\n');
    save(); console.log(JSON.stringify({...report,evidence:path.join(directory,'results.json')},null,2));
    if (report.status !== 'PASS') process.exitCode=1;
  }
}
module.exports = { FILE, VERSION, SOURCE_SHA, BASELINE, validateRun, validateBefore, snapshot, unchangedOutsideCandidate };
if (require.main===module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
