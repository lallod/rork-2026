const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { snapshot } = require('./a06-stage-private-media-check.cjs');

const FILE = 'supabase/migrations/202609280001_private_profile_photo_access.sql';
function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--rollback-only']);
}

async function ordinary(db, id, work, role = 'authenticated') {
  assert.ok(['authenticated', 'anon'].includes(role));
  await db.query('savepoint ordinary_probe');
  let result, error;
  try {
    await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",
      [JSON.stringify({ sub: id, role }), id || '', role]);
    await db.query(`set local role ${role}`);
    const identity = (await db.query(`select current_user as role,auth.uid() as id${role === 'authenticated' ? ',public.is_admin() as admin' : ''}`)).rows[0];
    assert.equal(identity.role, role); assert.equal(identity.id, id);
    if (role === 'authenticated') assert.equal(identity.admin, false);
    result = await work();
    await db.query('reset role');
    await db.query('release savepoint ordinary_probe');
  } catch (caught) {
    error = caught;
    await db.query('rollback to savepoint ordinary_probe');
    await db.query('release savepoint ordinary_probe');
  }
  if (error) throw error;
  return result;
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg');
  const { Entry } = require('@napi-rs/keyring');
  const db = new Client({ ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() });
  const runId = crypto.randomUUID(), owner = crypto.randomUUID(), viewer = crypto.randomUUID(), asset = crypto.randomUUID();
  const legacy = `${owner}/a06-${runId}/legacy.png`, v2 = `${owner}/v2/a06-${runId}/full.png`, control = `${viewer}/a06-${runId}/control.png`;
  const directory = path.join(process.cwd(), 'tmp/a06-private-media-rollback', runId);
  fs.mkdirSync(directory, { recursive: true });
  const checks = [], report = { task: 'A06', runId, projectRef: STAGING_REF, mode: 'rollback-only',
    startedAt: new Date().toISOString(), sourceFile: FILE, sourceSha256: hash(fs.readFileSync(FILE)), checks,
    limits: ['PostgreSQL ordinary-role/RLS regression; not an activated HTTP/Storage change.',
      'All Auth/profile/Storage metadata fixtures and DDL are inside one rolled-back transaction. No physical Storage files.',
      'No existing profile, rollout flag, migration ledger, production, admin or schedule change.'] };
  const check = (name, ok) => { checks.push({ name, status: ok ? 'PASS' : 'FAIL' }); assert.ok(ok, name); };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  const errorCheck = async (name, work, code) => {
    let error; try { await work(); } catch (caught) { error = caught; }
    if (error?.code !== code) report.unexpectedError = { check: name, code: error?.code, message: error?.message };
    check(name, error?.code === code);
    return error;
  };
  let before;
  await db.connect();
  try {
    before = await snapshot(db);
    report.beforeFingerprint = hash(JSON.stringify(before));
    const absent = await db.query("select to_regprocedure('public.can_read_profile_storage_object(text)') is null as helper_absent,not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='storage_profile_photo_privacy_guard') as policy_absent");
    assert.ok(absent.rows[0].helper_absent && absent.rows[0].policy_absent, 'Candidate must not already be active');
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='12s'");
    await db.query("set local idle_in_transaction_session_timeout='30s'");
    for (const [id, label] of [[owner, 'owner'], [viewer, 'viewer']]) {
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'', '{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_media_rollback','run_id',$3::text),now(),now())`,
      [id, `a06-rollback-${label}-${runId}@qa.invalid`, runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,$3,'member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,
          is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,
      [id, `a06-rollback-${label}-${runId}@qa.invalid`, `A06 disposable ${label}`]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable photo fixture',
      about='A06 isolated transaction-only private photo fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [owner]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_media_rollback')", [owner]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_media_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [owner]);
    await db.query("insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status) values($1,$2,'profile-photos',$3,'image/png',68,'approved')", [asset, owner, legacy]);
    const photo = (await db.query("insert into public.profile_photos(user_id,media_asset_id,storage_path,sort_order,is_primary,status) values($1,$2,$3,0,true,'approved') returning id", [owner, asset, legacy])).rows[0].id;
    await db.query("insert into public.media_variants(media_asset_id,kind,bucket,storage_path,mime_type,byte_size,pixel_width,pixel_height) values($1,'full','profile-photos',$2,'image/png',68,1,1)", [asset, v2]);
    for (const name of [legacy, v2, control]) await db.query("insert into storage.objects(bucket_id,name) values('profile-photos',$1)", [name]);
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'blur_until_approved')", [owner]);
    assert.equal((await db.query('select public.is_public_dating_profile($1) as visible', [owner])).rows[0].visible, true);
    const readable = async (id, name, role) => {
      try { return await ordinary(db, id, async () => (await db.query("select count(*)::int as n from storage.objects where bucket_id='profile-photos' and name=$1", [name])).rows[0].n, role); }
      catch (error) {
        // Existing anonymous policy dependencies can deny execution before rows.
        if (role === 'anon' && error.code === '42501') return 0;
        throw error;
      }
    };
    const rpc = (id, sql, args) => ordinary(db, id, async () => (await db.query(sql, args)).rows[0]?.value);
    const ask = () => rpc(viewer, 'select row_to_json(public.request_profile_photo_access($1)) as value', [owner]);
    const respond = (who, requestId, approve) => rpc(who, 'select row_to_json(public.respond_profile_photo_access($1,$2)) as value', [requestId, approve]);
    const revoke = () => rpc(owner, 'select public.revoke_profile_photo_access($1) as value', [viewer]);
    check('Baseline: private legacy original is incorrectly readable', await readable(viewer, legacy) === 1);
    const request = await ask();
    const baselineError = await errorCheck('Baseline: genuine owner approval fails with enum type error', () => respond(owner, request.id, true), '42804');
    report.reproducedError = { code: baselineError.code, message: baselineError.message };
    await db.query(fs.readFileSync(FILE, 'utf8'));

    check('Fixed: private legacy original denied to unapproved viewer', await readable(viewer, legacy) === 0);
    check('Fixed: anonymous legacy access denied', await readable(null, legacy, 'anon') === 0);
    check('Fixed: anonymous V2 access denied', await readable(null, v2, 'anon') === 0);
    check('Fixed: V2 direct access stays resolver-only for viewer', await readable(viewer, v2) === 0);
    check('Fixed: owner legacy original retained', await readable(owner, legacy) === 1);
    check('Fixed: owner V2 retained', await readable(owner, v2) === 1);
    check('Fixed: viewer own unlinked retry object retained', await readable(viewer, control) === 1);
    check('Fixed: other user cannot read unlinked object', await readable(owner, control) === 0);
    await errorCheck('Fixed: requester cannot approve its own request', () => respond(viewer, request.id, true), 'P0001');
    check('Fixed: owner can approve without enum failure', (await respond(owner, request.id, true)).status === 'approved');
    check('Fixed: approval creates exactly one active grant', (await db.query('select count(*)::int as n from public.photo_access_grants where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner, viewer])).rows[0].n === 1);
    check('Fixed: approved viewer can read legacy original', await readable(viewer, legacy) === 1);
    check('Fixed: approved viewer still cannot bypass V2 resolver', await readable(viewer, v2) === 0);
    await errorCheck('Fixed: approval replay refused', () => respond(owner, request.id, true), 'P0001');
    await db.query("update public.photo_access_grants set expires_at=now()-interval '1 second' where owner_id=$1 and viewer_id=$2", [owner, viewer]);
    check('Fixed: expired grant denied', await readable(viewer, legacy) === 0);
    await db.query('update public.photo_access_grants set expires_at=null where owner_id=$1 and viewer_id=$2', [owner, viewer]);
    check('Fixed: owner revocation succeeds', await revoke() === true);
    check('Fixed: revoked viewer denied', await readable(viewer, legacy) === 0);
    const rejectedRequest = await ask();
    check('Fixed: rejection uses the correct enum', (await respond(owner, rejectedRequest.id, false)).status === 'rejected');
    check('Fixed: rejection does not grant access', await readable(viewer, legacy) === 0);
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1", [owner]);
    check('Fixed: ordinary visible legacy compatibility retained', await readable(viewer, legacy) === 1);
    for (const [blocker, blocked] of [[owner, viewer], [viewer, owner]]) {
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker, blocked]);
      check(`Fixed: block ${blocker === owner ? 'by owner' : 'by viewer'} denies legacy read`, await readable(viewer, legacy) === 0);
      await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [blocker, blocked]);
    }
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='blur_until_match' where user_id=$1", [owner]);
    check('Fixed: unmatched viewer denied', await readable(viewer, legacy) === 0);
    const matchId = (await db.query('insert into public.matches(user_a_id,user_b_id) values($1,$2) returning id', [owner, viewer])).rows[0].id;
    check('Fixed: active match permits legacy photo', await readable(viewer, legacy) === 1);
    await db.query('update public.matches set unmatched_at=now() where id=$1', [matchId]);
    check('Fixed: unmatch denies new reads', await readable(viewer, legacy) === 0);
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1", [owner]);
    await db.query("update public.profiles set profile_visibility='none' where user_id=$1", [owner]);
    check('Fixed: hidden profile denies legacy read', await readable(viewer, legacy) === 0);
    await db.query("update public.profiles set profile_visibility='everyone' where user_id=$1", [owner]);
    for (const table of ['media_assets', 'profile_photos']) {
      const id = table === 'media_assets' ? asset : photo;
      for (const status of ['pending', 'rejected']) {
        await db.query(`update public.${table} set status=$2 where id=$1`, [id, status]);
        check(`Fixed: ${table} ${status} denies legacy read`, await readable(viewer, legacy) === 0);
      }
      await db.query(`update public.${table} set status='approved',deleted_at=now() where id=$1`, [id]);
      check(`Fixed: ${table} soft deletion denies legacy read`, await readable(viewer, legacy) === 0);
      await db.query(`update public.${table} set deleted_at=null where id=$1`, [id]);
    }
    check('Fixed: approved restored legacy compatibility', await readable(viewer, legacy) === 1);
    const grants = (await db.query("select has_function_privilege('anon','public.respond_profile_photo_access(uuid,boolean)','EXECUTE') as anon,has_function_privilege('authenticated','public.respond_profile_photo_access(uuid,boolean)','EXECUTE') as member,has_function_privilege('authenticated','public.profile_photo_access_level(uuid,uuid)','EXECUTE') as internal")).rows[0];
    check('Existing response/internal helper grants unchanged', !grants.anon && grants.member && !grants.internal);
    check('Privacy guard is restrictive, not another permissive grant', (await db.query("select permissive from pg_policies where schemaname='storage' and tablename='objects' and policyname='storage_profile_photo_privacy_guard'")).rows[0].permissive === 'RESTRICTIVE');
    const active = await snapshot(db);
    check('Rollout flags and ledger unchanged even inside candidate test', JSON.stringify(before.flags) === JSON.stringify(active.flags) && JSON.stringify(before.versions) === JSON.stringify(active.versions));
  } catch (error) { report.failure = { code: error.code, message: error.message }; process.exitCode = 1; }
  finally {
    await db.query('rollback');
    try {
      report.afterFingerprint = hash(JSON.stringify(await snapshot(db)));
      check('Rollback restores all original functions, policies, flags and ledger', report.afterFingerprint === report.beforeFingerprint);
      const residue = (await db.query(`select
        (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets,
        (select count(*)::int from storage.objects where name=any($2::text[])) as objects,
        (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='can_read_profile_storage_object') as candidate_helpers,
        (select count(*)::int from pg_policies where schemaname='storage' and policyname='storage_profile_photo_privacy_guard') as candidate_policies`, [[owner, viewer], [legacy, v2, control]])).rows[0];
      report.residue = residue;
      check('Transaction leaves no disposable identities, media or candidate DDL', Object.values(residue).every((value) => value === 0));
    } catch (error) { report.cleanupFailure = error.message; process.exitCode = 1; }
    await db.end(); report.finishedAt = new Date().toISOString();
    report.status = report.failure || report.cleanupFailure ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ ...report, evidence: path.relative(process.cwd(), path.join(directory, 'results.json')) }, null, 2));
  }
}

module.exports = { validateRun, ordinary };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
