const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { validateRun, ordinary } = require('./a06-private-media-rollback-check.cjs');
const { snapshot: attachmentSnapshot } = require('./a06-stage-attachment-check.cjs');
const FILE = 'supabase/migrations/202609290001_synthetic_message_private_media.sql';
const VERSION = '202609290001';
const NAMES = ['send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page', 'beta_synthetic_profile_messages'];
const canonical = value => value.replace(/\r\n/g, '\n').trim();

async function snapshot(db) {
  return {
    attachments: await attachmentSnapshot(db),
    functions: (await db.query(`select p.proname as name,p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by 1,2`, [NAMES])).rows,
    policies: (await db.query("select policyname,permissive,roles::text[],cmd,qual,with_check from pg_policies where schemaname='public' and tablename='beta_synthetic_profile_messages' order by policyname")).rows,
    triggers: (await db.query("select t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t where t.tgrelid='public.beta_synthetic_profile_messages'::regclass and not t.tgisinternal order by 1")).rows,
    privileges: (await db.query(`select role,has_table_privilege(role,'public.beta_synthetic_profile_messages','INSERT') as insert,
      has_table_privilege(role,'public.beta_synthetic_profile_messages','UPDATE') as update,
      has_table_privilege(role,'public.beta_synthetic_profile_messages','SELECT') as select
      from unnest(array['anon','authenticated']) role order by role`)).rows,
  };
}

async function dataSnapshot(db) {
  const result = [];
  for (const table of ['beta_synthetic_profiles','beta_synthetic_activities','beta_synthetic_pool_settings','synthetic_photo_pool',
    'beta_synthetic_profile_messages','beta_synthetic_profile_interactions','media_assets','profiles']) {
    result.push({ table, ...(await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from public.${table} t`)).rows[0] });
  }
  return result;
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'); const { Entry } = require('@napi-rs/keyring');
  const db = new Client({ ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() });
  const runId = crypto.randomUUID(), sender = crypto.randomUUID(), other = crypto.randomUUID();
  const assets = Object.fromEntries(['approved','pending','report','public','hidden','rejected','foreign'].map(label => [label, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-synthetic-media', runId); fs.mkdirSync(directory, { recursive: true });
  const sql = fs.readFileSync(FILE, 'utf8');
  const report = { task: 'A06', projectRef: STAGING_REF, runId, mode: 'rollback-only', startedAt: new Date().toISOString(),
    sourceFile: FILE, sourceSha256: hash(sql), probeSha256: hash(fs.readFileSync(__filename)), checks: [],
    limits: ['Ordinary PostgreSQL roles and verified non-admin claims; not HTTP, native UI, Storage bytes or an activated migration.',
      'Two fresh fixture users, metadata, messages and candidate DDL are in one unconditionally rolled-back transaction.',
      'No existing profile, AI target, feature flag, production, administrator, MFA or schedule is changed. Shared preview validation remains a separate A06 boundary.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  const check = (name, pass) => { report.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  const deny = async (name, work, code = '22023') => {
    let failure; try { await work(); } catch (error) { failure = error; }
    if (failure?.code !== code) report.unexpected = { name, code: failure?.code, message: failure?.message };
    check(name, failure?.code === code);
  };
  let before, beforeData, phase = 'preflight';
  await db.connect();
  try {
    before = await snapshot(db); beforeData = await dataSnapshot(db);
    assert.equal(before.attachments.versions.length, 173);
    assert.ok(!before.attachments.versions.some(row => row.version === VERSION));
    const old = before.functions.find(row => row.name === NAMES[0]); assert.ok(old);
    const oldSql = fs.readFileSync('supabase/migrations/202609250002_synthetic_message_send_receipts.sql', 'utf8');
    assert.equal(canonical(old.definition.split('$function$')[1]), canonical(oldSql.split('$$')[1]));
    report.beforeFingerprint = hash(JSON.stringify(before));
    fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    const target = (await db.query(`select profile.id from public.beta_synthetic_profiles profile
      join public.beta_synthetic_pool_settings settings on settings.singleton=true and settings.enabled=true
      where profile.status='available' and exists (
        select 1 from public.synthetic_photo_pool photo where photo.identity_key=profile.photo_identity_key
          and photo.image_slot between 0 and 3 and photo.status='available' and photo.deleted_at is null
          and nullif(trim(photo.external_url),'') is not null
        group by photo.identity_key having count(*)=4 and count(distinct photo.image_slot)=4
      ) order by profile.id limit 1`)).rows[0]?.id;
    assert.ok(target, 'Existing visible AI target required; never create or enable targets');
    report.targetId = target;
    report.existingMediaCounts = (await db.query(`select count(*) filter(where media_uri is not null)::int as raw_urls,
      count(*) filter(where media_asset_id is not null)::int as asset_references from public.beta_synthetic_profile_messages where deleted_at is null`)).rows[0];
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='15s'");
    await db.query("set local idle_in_transaction_session_timeout='45s'");
    phase = 'fixtures';
    for (const [index, id] of [sender, other].entries()) {
      const email = `a06-ai-media-${index}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_ai_media','run_id',$3::text),now(),now())`, [id,email,runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 AI media fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id,email]);
    }
    for (const [label,id] of Object.entries(assets)) {
      const owner = label === 'foreign' ? other : sender;
      const bucket = label === 'report' ? 'reports-media' : label === 'public' ? 'post-media' : 'message-media';
      const status = ['pending','hidden','rejected'].includes(label) ? label : 'approved';
      await db.query('insert into public.media_assets(id,owner_id,bucket,storage_path,status) values($1,$2,$3,$4,$5)', [id,owner,bucket,`${owner}/a06-${runId}/${label}.png`,status]);
    }
    for (const id of [sender, other]) {
      const history = await ordinary(db,id,() => db.query('select public.beta_synthetic_profile_message_page($1,1,null,null,null) as page', [target]));
      check('Ordinary fixture account can open existing AI target history', Array.isArray(history.rows[0].page.messages));
    }
    const send = (values = {}, name = NAMES[1], who = sender) => {
      assert.ok([NAMES[0],NAMES[1]].includes(name));
      const value = { body: 'A06 private media', type: 'image', asset: assets.approved, uri: null, attempt: crypto.randomUUID(), ...values };
      return ordinary(db, who, async () => (await db.query(`select public.${name}(profile_id_value=>$1,body_value=>$2,
        message_type_value=>$3,media_asset_id_value=>$4,media_uri_value=>$5,client_message_id_value=>$6) as receipt`,
      [target,value.body,value.type,value.asset,value.uri,value.attempt])).rows[0].receipt);
    };
    phase = 'baseline';
    const invalid = [
      ...['report','public','hidden','rejected'].map(label => ({ name: label, asset: assets[label] })),
      { name: 'raw external URL', asset: null, uri: 'https://untrusted.invalid/private.png' },
      { name: 'raw URL overrides owned asset', asset: assets.approved, uri: 'https://untrusted.invalid/override.png' },
    ].map(value => ({ ...value, attempt: crypto.randomUUID() }));
    for (const value of invalid) {
      const row = await send(value); check(`Baseline accepts ${value.name}`, Boolean(row.id));
    }
    // Observe the separate sharing boundary without broadening this migration.
    const nonexistent = crypto.randomUUID();
    const shared = await ordinary(db,sender,() => db.query(`select public.send_beta_synthetic_profile_message_v2(
      profile_id_value=>$1,body_value=>'A06 share fixture',shared_entity_type_value=>'event',shared_entity_id_value=>$2,
      shared_entity_image_value=>'https://untrusted.invalid/share.png',client_message_id_value=>$3) as receipt`, [target,nonexistent,crypto.randomUUID()]));
    report.openSharedBoundary = { nonexistentEntityAccepted: shared.rows[0].receipt.sharedEntityId === nonexistent,
      rawPreviewAccepted: shared.rows[0].receipt.sharedEntityImage === 'https://untrusted.invalid/share.png' };
    await deny('Baseline already rejects a foreign owned asset', () => send({ asset: assets.foreign }));
    const approved = await send({ attempt: crypto.randomUUID() });
    phase = 'candidate'; await db.query(sql);
    for (const value of invalid) {
      await deny(`Candidate denies new ${value.name}`, () => send({ ...value, attempt: crypto.randomUUID() }));
      await deny(`Candidate denies retry of old ${value.name}`, () => send(value));
      await deny(`Legacy endpoint cannot bypass ${value.name}`, () => send({ ...value, attempt: crypto.randomUUID() },NAMES[0]));
    }
    for (const label of ['approved','pending']) for (const type of ['image','voice']) {
      const attempt = crypto.randomUUID(), row = await send({ asset: assets[label], type, attempt });
      check(`Candidate keeps own ${label} ${type} reference`, row.mediaAssetId === assets[label] && row.type === type && row.mediaUri === null);
      check(`Candidate keeps exact ${label} ${type} retry`, JSON.stringify(await send({ asset: assets[label],type,attempt })) === JSON.stringify(row));
    }
    const text = await send({ asset: null, type: 'text' });
    check('Candidate keeps text without media', text.mediaAssetId === null && text.type === 'text');
    const original = await send({ attempt: approved.clientMessageId });
    check('Previously saved valid receipt unchanged', JSON.stringify(original) === JSON.stringify(approved));
    await deny('Candidate denies foreign asset', () => send({ asset: assets.foreign }));
    await db.query('update public.media_assets set deleted_at=now() where id=$1', [assets.approved]);
    await deny('Deleted media denies saved-attempt retry', () => send({ attempt: approved.clientMessageId }));
    await db.query("update public.media_assets set deleted_at=null,status='hidden' where id=$1", [assets.approved]);
    await deny('Hidden media denies saved-attempt retry', () => send({ attempt: approved.clientMessageId }));
    await db.query("update public.media_assets set status='approved' where id=$1", [assets.approved]);
    const page = await ordinary(db,sender,() => db.query('select public.beta_synthetic_profile_message_page($1,200,null,null,$2) as page', [target,approved.id]));
    check('Stored asset ID survives exact history lookup', page.rows[0].page.messages[0]?.mediaAssetId === assets.approved);
    const foreignPage = await ordinary(db,other,() => db.query('select public.beta_synthetic_profile_message_page($1,200,null,null,$2) as page', [target,approved.id]));
    check('Another account cannot read private AI attachment history', foreignPage.rows[0].page.messages.length === 0);
    await deny('Direct table insert cannot bypass RPC validation', () => ordinary(db,sender,() => db.query(`insert into public.beta_synthetic_profile_messages(profile_id,sender_id,body,media_uri)
      values($1,$2,'A06 bypass','https://untrusted.invalid/raw.png')`, [target,sender])), '42501');
    const active = await snapshot(db);
    check('Existing send execute grants preserved', active.functions.find(row => row.name === NAMES[0]).acl === old.acl);
    check('Only the intended function body changes', JSON.stringify({ ...active, functions: active.functions.filter(row => row.name !== NAMES[0]) })
      === JSON.stringify({ ...before, functions: before.functions.filter(row => row.name !== NAMES[0]) }));
    fs.writeFileSync(path.join(directory, 'candidate-state.json'), JSON.stringify(active, null, 2) + '\n');
    fs.writeFileSync(path.join(directory, 'rollback-reference.sql'), ['-- Reference only; exact applied-state check and separate approval required.', 'begin;',old.definition + ';',
      `delete from supabase_migrations.schema_migrations where version='${VERSION}';`,"notify pgrst, 'reload schema';",'commit;',''].join('\n'));
  } catch (error) { report.failure = { phase, code: error.code, message: error.message }; }
  finally {
    await db.query('rollback');
    try {
      report.afterFingerprint = hash(JSON.stringify(await snapshot(db)));
      check('Rollback restores schema, policies, flags and migration ledger', report.afterFingerprint === report.beforeFingerprint);
      check('Existing AI targets, messages, media and profiles unchanged', JSON.stringify(await dataSnapshot(db)) === JSON.stringify(beforeData));
      report.residue = (await db.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets,
        (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=any($1::uuid[])) as messages`, [[sender,other]])).rows[0];
      check('No fixture identities, media or AI messages remain', Object.values(report.residue).every(value => value === 0));
    } catch (error) { report.cleanupFailure = error.message; }
    await db.end(); report.finishedAt = new Date().toISOString(); report.status = report.failure || report.cleanupFailure ? 'FAIL' : 'PASS'; save();
    if (report.status === 'PASS') {
      const rollback = fs.readFileSync(path.join(directory,'rollback-reference.sql'),'utf8');
      fs.writeFileSync(path.join(directory,'candidate-package.json'), JSON.stringify({ task:'A06/H03',projectRef:STAGING_REF,status:'PREPARED_NOT_ACTIVATED',
        files:[{file:FILE,version:VERSION,sha256:report.sourceSha256}], baselineFingerprint:report.beforeFingerprint,
        rollbackReferenceSha256:hash(rollback),activationRequires:'Exact owner approval; unchanged source/baseline; atomic SQL/ledger; independent readback and affected HTTP tests.',productionChanged:false },null,2)+'\n');
    }
    console.log(JSON.stringify({...report,evidence:path.join(directory,'results.json')},null,2));
    if (report.status !== 'PASS') process.exitCode=1;
  }
}
module.exports={FILE,VERSION,NAMES,validateRun,snapshot};
if (require.main===module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
