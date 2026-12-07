const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { validateRun, ordinary } = require('./a06-private-media-rollback-check.cjs');
const { snapshot } = require('./a06-stage-attachment-check.cjs');
const FILE = 'supabase/migrations/202609280002_private_attachment_reference_guards.sql';
const VERSION = '202609280002';

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg');
  const { Entry } = require('@napi-rs/keyring');
  const db = new Client({ ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() });
  const runId = crypto.randomUUID(), users = Array.from({ length: 3 }, () => crypto.randomUUID());
  const [sender, recipient, outsider] = users;
  const ids = Array.from({ length: 6 }, () => crypto.randomUUID());
  const [asset, reportAsset, foreign, alias, message] = ids;
  const file = `${sender}/a06-${runId}/sent.png`, reportFile = `${sender}/a06-${runId}/evidence.png`;
  const foreignFile = `${outsider}/a06-${runId}/foreign.png`, aliasFile = `${outsider}/a06-${runId}/unlinked.png`;
  const directory = path.join('tmp/a06-attachment-rollback', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', runId, projectRef: STAGING_REF, mode: 'rollback-only', startedAt: new Date().toISOString(),
    sourceFile: FILE, sourceSha256: hash(fs.readFileSync(FILE)), probeSha256: hash(fs.readFileSync(__filename)), checks: [],
    limits: ['Ordinary PostgreSQL roles and claims, not HTTP or a deployed fix.', 'Fixture Auth rows, metadata and candidate DDL exist only in one rolled-back transaction; no physical files.',
      'No existing user/admin, migration ledger, feature flag, bucket or production changes.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  const check = (name, pass) => { report.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  const query = (who, sql, args) => ordinary(db, who, () => db.query(sql, args));
  const deny = async (name, work) => {
    let error; try { await work(); } catch (caught) { error = caught; }
    if (error?.code !== '42501') report.unexpected = { name, code: error?.code, message: error?.message };
    check(name, error?.code === '42501');
  };
  const visible = async (who, table, id) => (await query(who, `select count(*)::int as n from public.${table} where id=$1`, [id])).rows[0].n;
  const storage = async (who, bucket, name, role = 'authenticated') => {
    try { return (await ordinary(db, who, () => db.query('select count(*)::int as n from storage.objects where bucket_id=$1 and name=$2', [bucket, name]), role)).rows[0].n; }
    catch (error) { if (role === 'anon' && error.code === '42501') return 0; throw error; }
  };
  const existingReferences = async () => (await db.query(`select
    (select count(*)::int from public.media_assets where bucket in ('message-media','reports-media') and deleted_at is null
      and (external_url is not null or split_part(storage_path,'/',1) is distinct from owner_id::text)) as private_owner_path_mismatches,
    (select count(*)::int from public.messages where deleted_at is null and media_uri is not null) as raw_message_urls,
    (select count(*)::int from public.message_attachments where deleted_at is null and media_url is not null) as raw_attachment_urls,
    (select count(*)::int from public.message_attachments a join public.media_assets m on m.id=a.media_asset_id
      where a.deleted_at is null and m.bucket <> 'message-media') as non_message_bucket_attachments`)).rows[0];
  let before, conversation;
  await db.connect();
  try {
    before = await snapshot(db); report.beforeFingerprint = hash(JSON.stringify(before));
    fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    assert.equal(before.versions.length, 172);
    report.existingReferenceCounts = await existingReferences();
    assert.equal((await db.query("select to_regprocedure('public.guard_message_media_reference()') is null as absent")).rows[0].absent, true);
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='12s'");
    await db.query("set local idle_in_transaction_session_timeout='30s'");
    for (const [index, id] of users.entries()) {
      const email = `a06-attachment-rollback-${index}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_attachment_rollback','run_id',$3::text),now(),now())`, [id, email, runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id, email]);
      await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')", [id, `${id}/a06-${runId}/gate-only.png`]);
      await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable attachment fixture',about='A06 isolated transaction-only attachment fixture.',
        interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices),profile_visibility='everyone' where user_id=$1`, [id]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_attachment_rollback')", [id]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_attachment_rollback','{"fixture":true}'::jsonb
        from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [id]);
      assert.equal((await db.query('select public.is_public_dating_profile($1) as visible', [id])).rows[0].visible, true);
    }
    await db.query('insert into public.matches(user_a_id,user_b_id) values(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))', [sender, recipient]);
    for (const [id, owner, bucket, name] of [[asset, sender, 'message-media', file], [reportAsset, sender, 'reports-media', reportFile], [foreign, outsider, 'message-media', foreignFile], [alias, sender, 'message-media', aliasFile]]) {
      await query(owner, "insert into public.media_assets(id,owner_id,bucket,storage_path,status) values($1,$2,$3,$4,'approved')", [id, owner, bucket, name]);
      await db.query('insert into storage.objects(bucket_id,name) values($1,$2)', [bucket, name]);
    }
    const rpc = (media = asset, storagePath = file, uri = null, mediaUrl = null) => query(sender, `select row_to_json(public.send_message_idempotent(
      $1,$2,'A06 fixture','image',$3,$4,null,null,null,null,'{}'::jsonb,$5,$6,'image')) as value`, [recipient, crypto.randomUUID(), media, uri, storagePath, mediaUrl]);
    const good = (await rpc()).rows[0].value; conversation = good.conversation_id;
    const goodAttachment = (await db.query('select id from public.message_attachments where message_id=$1', [good.id])).rows[0].id;
    check('Baseline: outsider sees private message metadata', await visible(outsider, 'media_assets', asset) === 1);
    check('Baseline: outsider sees private report metadata', await visible(outsider, 'media_assets', reportAsset) === 1);
    const forged = (await rpc(alias, aliasFile)).rows[0].value;
    check('Baseline: forged owner folder alias can be sent', Boolean(forged.id));
    check('Baseline: forged owner alias permits foreign Storage row', await storage(sender, 'message-media', aliasFile) === 1);
    await query(sender, "insert into public.messages(id,conversation_id,sender_id,body,message_type,media_asset_id) values($1,$2,$3,'A06 raw','image',$4)", [message, conversation, sender, foreign]);
    check('Baseline: direct message insert accepts foreign asset ID', await visible(recipient, 'messages', message) === 1);
    const originalGrant = before.functions.find((row) => row.signature.startsWith('guard_message_attachment_visible_target('))?.acl;
    await db.query(fs.readFileSync(FILE, 'utf8'));

    check('Fixed: outsider cannot read private message metadata', await visible(outsider, 'media_assets', asset) === 0);
    check('Fixed: outsider cannot read private report metadata', await visible(outsider, 'media_assets', reportAsset) === 0);
    check('Fixed: message owner still reads own asset', await visible(sender, 'media_assets', asset) === 1);
    check('Fixed: recipient still reads canonical message asset', await visible(recipient, 'media_assets', asset) === 1);
    check('Fixed: reporter still reads own evidence metadata', await visible(sender, 'media_assets', reportAsset) === 1);
    check('Fixed: linked recipient reads the Storage row', await storage(recipient, 'message-media', file) === 1);
    check('Fixed: unrelated user cannot read the Storage row', await storage(outsider, 'message-media', file) === 0);
    check('Fixed: anonymous cannot read message Storage', await storage(null, 'message-media', file, 'anon') === 0);
    check('Fixed: anonymous cannot read report Storage', await storage(null, 'reports-media', reportFile, 'anon') === 0);
    check('Fixed: old forged alias no longer exposes foreign Storage', await storage(sender, 'message-media', aliasFile) === 0);
    check('Fixed: old forged alias is hidden from recipient', await visible(recipient, 'media_assets', alias) === 0);
    check('Fixed: original file owner retains upload retry access', await storage(outsider, 'message-media', aliasFile) === 1);
    await deny('Fixed: new metadata cannot claim another folder', () => query(sender,
      "insert into public.media_assets(owner_id,bucket,storage_path,status) values($1,'message-media',$2,'approved')", [sender, `${outsider}/a06-${runId}/another.png`]));
    for (const bad of [`${sender}/../foreign.png`, `${sender}/%2e%2e/x.png`, `${sender}//x.png`, `${sender}/x.png?token=x`, `${sender}/x\\y.png`]) {
      await deny(`Fixed: private path alias ${bad.slice(sender.length)} rejected`, () => query(sender,
        "insert into public.media_assets(owner_id,bucket,storage_path,status) values($1,'reports-media',$2,'approved')", [sender, bad]));
    }
    await deny('Fixed: private external URL cannot override storage', () => query(sender,
      "insert into public.media_assets(owner_id,bucket,storage_path,external_url,status) values($1,'message-media',$2,'https://example.invalid/x.png','approved')", [sender, `${sender}/a06-${runId}/external.png`]));
    await deny('Fixed: direct message cannot reference foreign asset', () => query(sender,
      "insert into public.messages(conversation_id,sender_id,body,message_type,media_asset_id) values($1,$2,'A06 raw','image',$3)", [conversation, sender, foreign]));
    await deny('Fixed: RPC cannot reference foreign asset', () => rpc(foreign, foreignFile));
    await deny('Fixed: RPC cannot expose report evidence', () => rpc(reportAsset, reportFile));
    await deny('Fixed: RPC cannot reuse old forged metadata', () => rpc(alias, aliasFile));
    await deny('Fixed: RPC path must match asset', () => rpc(asset, foreignFile));
    await deny('Fixed: RPC raw URL cannot bypass asset ownership', () => rpc(null, foreignFile, 'https://example.invalid/foreign.png'));
    await deny('Fixed: RPC media URL cannot override canonical asset', () => rpc(asset, file, null, 'https://example.invalid/foreign.png'));
    await deny('Fixed: direct attachment path edit is checked', () => query(sender,
      'update public.message_attachments set storage_path=$2 where id=$1', [goodAttachment, foreignFile]));
    await deny('Fixed: direct attachment URL edit is checked', () => query(sender,
      "update public.message_attachments set media_url='https://example.invalid/foreign.png' where id=$1", [goodAttachment]));
    const approved = (await rpc()).rows[0].value;
    check('Fixed: normal image RPC still succeeds', approved.media_asset_id === asset && approved.sender_id === sender);
    const voice = (await query(sender, `select row_to_json(public.send_message_idempotent($1,$2,'A06 voice','voice',$3,null,null,null,null,null,'{}'::jsonb,$4,null,'audio')) as value`,
      [recipient, crypto.randomUUID(), asset, file])).rows[0].value;
    check('Fixed: voice attachment RPC contract retained', voice.message_type === 'voice' && voice.media_asset_id === asset);
    const text = (await query(sender, `select row_to_json(public.send_message_idempotent($1,$2,'A06 text','text',null,null,null,null,null,null,'{}'::jsonb,null,null,'image')) as value`,
      [recipient, crypto.randomUUID()])).rows[0].value;
    check('Fixed: ordinary text message contract retained', text.body === 'A06 text' && text.media_asset_id === null);
    for (const [blocker, blocked] of [[sender, recipient], [recipient, sender]]) {
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker, blocked]);
      check(`Fixed: ${blocker === sender ? 'sender' : 'recipient'} block denies Storage`, await storage(recipient, 'message-media', file) === 0);
      check(`Fixed: ${blocker === sender ? 'sender' : 'recipient'} block hides asset`, await visible(recipient, 'media_assets', asset) === 0);
      await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [blocker, blocked]);
    }
    for (const status of ['rejected', 'hidden']) {
      await db.query('update public.media_assets set status=$2 where id=$1', [asset, status]);
      check(`Fixed: ${status} media denies recipient Storage`, await storage(recipient, 'message-media', file) === 0);
      await deny(`Fixed: ${status} media cannot be newly sent`, () => rpc());
    }
    await db.query("update public.media_assets set status='approved',deleted_at=now() where id=$1", [asset]);
    check('Fixed: soft-deleted asset denies Storage', await storage(recipient, 'message-media', file) === 0);
    await db.query('update public.media_assets set deleted_at=null where id=$1', [asset]);
    check('Fixed: restored approved asset retains compatibility', await storage(recipient, 'message-media', file) === 1);
    const ownReport = (await query(sender, `insert into public.reports(reporter_id,target_type,target_id,category,reason,evidence_media_asset_ids,severity)
      values($1,'message',$2,'other','A06 fixture',$3,'low') returning id`, [sender, good.id, [reportAsset]])).rows[0].id;
    check('Fixed: own report evidence submission retained', await visible(sender, 'reports', ownReport) === 1);
    check('Fixed: recipient cannot read submitted report', await visible(recipient, 'reports', ownReport) === 0);
    const active = await snapshot(db);
    check('Existing attachment guard execute grants unchanged', active.functions.find((row) => row.signature.startsWith('guard_message_attachment_visible_target('))?.acl === originalGrant);
    const addedPolicies = active.policies.filter((row) => ['media_private_attachment_read_guard', 'storage_message_reference_guard'].includes(row.policyname));
    check('Both added policies are restrictive', addedPolicies.length === 2 && addedPolicies.every((row) => row.permissive === 'RESTRICTIVE'));
    const helperGrants = (await db.query(`select has_function_privilege('authenticated','public.guard_message_media_reference()','execute') as message,
      has_function_privilege('authenticated','public.guard_private_media_storage_reference()','execute') as media`)).rows[0];
    check('New trigger helpers are not client-callable', !helperGrants.message && !helperGrants.media);
    check('Flags/buckets/migration ledger unchanged during candidate test', ['flags','buckets','versions'].every((key) => JSON.stringify(before[key]) === JSON.stringify(active[key])));
  } catch (error) { report.failure = { code: error.code, message: error.message }; }
  finally {
    await db.query('rollback');
    try {
      report.afterFingerprint = hash(JSON.stringify(await snapshot(db)));
      check('Rollback restores original policies/triggers/functions/configuration', report.beforeFingerprint === report.afterFingerprint);
      check('Existing legacy reference counts unchanged after rollback', JSON.stringify(await existingReferences()) === JSON.stringify(report.existingReferenceCounts));
      report.residue = (await db.query(`select
        (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets,
        (select count(*)::int from public.messages where sender_id=any($1::uuid[])) as messages,
        (select count(*)::int from public.conversations where id=$3) as conversations,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports,
        (select count(*)::int from storage.objects where name=any($2::text[])) as objects,
        (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('guard_private_media_storage_reference','guard_message_media_reference')) as candidate_helpers,
        (select count(*)::int from pg_policies where policyname in ('media_private_attachment_read_guard','storage_message_reference_guard')) as candidate_policies`,
      [users, [file, reportFile, foreignFile, aliasFile], conversation ?? null])).rows[0];
      check('Rollback leaves no fixtures or candidate DDL', Object.values(report.residue).every((value) => value === 0));
    } catch (error) { report.cleanupFailure = error.message; }
    await db.end(); report.finishedAt = new Date().toISOString(); report.status = report.failure || report.cleanupFailure ? 'FAIL' : 'PASS'; save();
    if (report.status === 'PASS') {
      const oldFunction = before.functions.find((row) => row.signature.startsWith('guard_message_attachment_visible_target('));
      const oldTrigger = before.triggers.find((row) => row.tgname === 'message_attachments_visible_target_guard');
      assert.ok(oldFunction && oldTrigger);
      const rollback = ['-- Reference only. Requires exact applied-state check and separate rollback approval.', 'begin;',
        'drop policy if exists storage_message_reference_guard on storage.objects;',
        'drop policy if exists media_private_attachment_read_guard on public.media_assets;',
        'drop trigger if exists media_assets_private_storage_reference_guard on public.media_assets;',
        'drop trigger if exists messages_private_media_reference_guard on public.messages;',
        'drop trigger if exists message_attachments_visible_target_guard on public.message_attachments;',
        'drop function if exists public.guard_private_media_storage_reference();',
        'drop function if exists public.guard_message_media_reference();', oldFunction.definition + ';', oldTrigger.definition + ';',
        `delete from supabase_migrations.schema_migrations where version='${VERSION}';`, "notify pgrst, 'reload schema';", 'commit;', ''].join('\n');
      fs.writeFileSync(path.join(directory, 'rollback-reference.sql'), rollback);
      fs.writeFileSync(path.join(directory, 'candidate-package.json'), JSON.stringify({ task: 'A06/H03', projectRef: STAGING_REF,
        status: 'PREPARED_NOT_ACTIVATED', files: [{ file: FILE, version: VERSION, sha256: report.sourceSha256 }], baselineFingerprint: report.beforeFingerprint,
        rollbackEvidence: path.join(directory, 'results.json'), rollbackReferenceSha256: hash(rollback), existingReferenceCounts: report.existingReferenceCounts,
        activationRequires: 'Exact owner approval; unchanged source/baseline; atomic migration+ledger; independent readback; then affected HTTP checks.',
        productionChanged: false }, null, 2) + '\n');
    }
    console.log(JSON.stringify({ ...report, evidence: path.join(directory, 'results.json') }, null, 2));
    if (report.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { FILE, VERSION, validateRun };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
