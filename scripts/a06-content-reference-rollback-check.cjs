const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { readState } = require('./a06-stage-content-file-access-check.cjs');
const current = require('./a06-activate-stage-ai-blocked-content.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const FILE = 'supabase/migrations/202609300003_content_media_reference_guards.sql';
const BUCKETS = ['post-media', 'story-media', 'event-media', 'service-media', 'verification-media'];
function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(args.length === 1 && ['--baseline-rollback-only', '--candidate-rollback-only'].includes(args[0]));
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const candidate = process.argv[2] === '--candidate-rollback-only';
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const owner = crypto.randomUUID(), other = crypto.randomUUID();
  const directory = path.join('tmp/a06-content-reference', runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', projectRef: STAGING_REF, runId, candidate, startedAt: new Date().toISOString(), checks: [],
    limits: ['Ordinary database role and RLS, not real HTTP/JWT or Storage signing.', 'All fixtures and candidate DDL rolled back; no files uploaded, migration ledger, admin, MFA, flags or production changes.',
      'session_user remains postgres; these tests do not prove the separate member moderation-status guard. Only valid initial statuses are used.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  const check = (name, ok, detail) => { result.checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail }); save(); };
  async function attempt(name, allowed, work) {
    await db.query('savepoint reference_case');
    let error;
    try { await ordinary(db, owner, work); } catch (e) { error = e; }
    await db.query('rollback to savepoint reference_case'); await db.query('release savepoint reference_case');
    const denied = error && ['P0001', '42501', '23514'].includes(error.code);
    check(name, allowed ? !error : !!denied, { expected: allowed ? 'allowed' : 'denied', actual: error ? 'denied' : 'allowed', code: error?.code, message: error?.message });
  }
  let before, transaction = false;
  try {
    await db.connect(); await observer.connect();
    before = await readState(observer); current.validateApplied(before.state.active, fs.readFileSync(current.FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before));
    result.existingStorageIdentityCounts = (await observer.query(`select bucket,count(*)::int total,
      count(*) filter(where external_url is not null or storage_path is null or split_part(storage_path,'/',1) is distinct from owner_id::text)::int invalid_identity
      from public.media_assets where bucket::text=any($1) group by bucket order by bucket`, [BUCKETS])).rows;
    const triggers = (await db.query("select c.relname,t.tgname,pg_get_functiondef(t.tgfoid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','auth') and c.relname=any($1) order by 1,2", [['users','profiles','media_assets','posts','post_media','stories','events','service_providers','services','service_gallery','profile_verifications']])).rows;
    assert.ok(!triggers.some(t => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(t.definition)), 'Unexpected external trigger');
    result.effectiveTriggerSha256 = hash(JSON.stringify(triggers));
    await db.query('begin read write'); transaction = true;
    await db.query("set local lock_timeout='3s'; set local statement_timeout='12s'; set local idle_in_transaction_session_timeout='30s'");
    for (const id of [owner, other]) {
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_reference_rollback','run_id',$3::text),now(),now())`, [id, `a06-reference-${id}@qa.invalid`, runId]);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='everyone',profile_completed_at=now(),completion_score=100,birthday='1997-04-12',gender='female',bio='A06 isolated fixture',about='A06 reference transaction fixture.',interests=(select array_agg(label) from(select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) q) where user_id=$1 and role='member'", [id]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reference_rollback')", [id]);
      await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')", [id, `${id}/a06-reference-${runId}/profile.png`]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reference_rollback','{"fixture":true}'::jsonb
        from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [id]);
      assert.equal((await db.query('select public.is_public_dating_profile($1) ok', [id])).rows[0].ok, true);
    }
    const assets = {};
    for (const bucket of BUCKETS) {
      assets[bucket] = {};
      for (const [label, uid, fileOwner, status, external] of [['own',owner,owner,'approved',null], ['pending',owner,owner,'pending',null], ['foreign',other,other,'approved',null], ['spoof',owner,other,'approved',null], ['rejected',owner,owner,'rejected',null], ['hidden',owner,owner,'hidden',null], ['deleted',owner,owner,'deleted',null], ['external',owner,owner,'approved','https://example.invalid/fixture.png']]) {
        const id = crypto.randomUUID(); assets[bucket][label] = id;
        await db.query("insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status,external_url) values($1,$2,$3,$4,'image/png',68,$5,$6)", [id,uid,bucket,external ? null : `${fileOwner}/a06-reference-${runId}/${label}.png`,status,external]);
      }
    }
    const post = crypto.randomUUID(), provider = crypto.randomUUID(), service = crypto.randomUUID();
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 reference fixture','approved','public')", [post,owner]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 reference fixture','A06 reference fixture','pending')", [provider,owner]);
    await db.query("insert into public.services(id,provider_id,title,status) values($1,$2,'A06 reference fixture','pending')", [service,provider]);
    if (candidate) {
      const sql = fs.readFileSync(FILE, 'utf8'); result.candidateSha256 = hash(sql);
      await db.query(sql);
    }
    const targets = [
      ['post','post-media','post_media','media_asset_id', a => db.query('insert into public.post_media(post_id,media_asset_id,sort_order) values($1,$2,0) returning id', [post,a])],
      ['story','story-media','stories','media_asset_id', a => db.query("insert into public.stories(author_id,media_asset_id,status,expires_at) values($1,$2,'approved',now()+interval '1 day') returning id", [owner,a])],
      ['event','event-media','events','cover_media_asset_id', a => db.query("insert into public.events(organizer_id,title,starts_at,status,cover_media_asset_id) values($1,'A06 reference fixture',now()+interval '10 days','pending',$2) returning id", [owner,a])],
      ['provider-cover','service-media','service_providers','cover_media_asset_id', a => db.query("insert into public.service_providers(owner_id,display_name,status,cover_media_asset_id) values($1,'A06 reference fixture','pending',$2) returning id", [owner,a])],
      ['provider-profile','service-media','service_providers','profile_media_asset_id', a => db.query("insert into public.service_providers(owner_id,display_name,status,profile_media_asset_id) values($1,'A06 reference fixture','pending',$2) returning id", [owner,a])],
      ['gallery','service-media','service_gallery','media_asset_id', a => db.query('insert into public.service_gallery(service_id,media_asset_id,sort_order) values($1,$2,0) returning id', [service,a])],
      ['verification','verification-media','profile_verifications','selfie_media_asset_id', a => db.query("insert into public.profile_verifications(user_id,selfie_media_asset_id,status) values($1,$2,'pending') returning id", [owner,a])],
    ];
    for (const [label,bucket,table,column,insert] of targets) {
      await attempt(`${label}: own correct file`, true, () => insert(assets[bucket].own));
      await attempt(`${label}: own pending upload`, true, () => insert(assets[bucket].pending));
      for (const kind of ['foreign','spoof','rejected','hidden','deleted','external']) await attempt(`${label}: ${kind} reference`, false, () => insert(assets[bucket][kind]));
      const wrong = assets[bucket === 'post-media' ? 'story-media' : 'post-media'].own;
      await attempt(`${label}: wrong bucket`, false, () => insert(wrong));
      if (label !== 'verification') {
        // The parent row and its mutation are both discarded after each attempt.
        for (const kind of ['foreign','spoof']) await attempt(`${label}: update to ${kind}`, false, async () => {
          const row = (await insert(assets[bucket].own)).rows[0];
          await db.query(`update public.${table} set ${column}=$2 where id=$1`, [row.id,assets[bucket][kind]]);
        });
        if (label !== 'gallery') await attempt(`${label}: own soft deletion retained`, true, async () => {
          const row = (await insert(assets[bucket].own)).rows[0];
          await db.query(`update public.${table} set deleted_at=now() where id=$1`, [row.id]);
        });
      }
    }
    for (const bucket of BUCKETS) {
      for (const [label,storagePath,external] of [['own',`${owner}/a06-reference-${runId}/new.png`,null], ['foreign-folder',`${other}/a06-reference-${runId}/new.png`,null], ['traversal',`${owner}/../other.png`,null], ['encoded',`${owner}/%2e%2e/other.png`,null], ['empty',`${owner}/`,null], ['external',null,'https://example.invalid/fixture.png']]) {
        await attempt(`${bucket}: new metadata ${label}`, label === 'own', () => db.query("insert into public.media_assets(owner_id,bucket,storage_path,mime_type,byte_size,status,external_url) values($1,$2,$3,'image/png',68,'pending',$4)", [owner,bucket,storagePath,external]));
      }
    }
    if (candidate) {
      const privileges = (await db.query("select has_function_privilege('authenticated','public.guard_owned_content_media_reference()','execute') member,has_function_privilege('anon','public.guard_owned_content_media_reference()','execute') anonymous")).rows[0];
      check('Reference helper is not directly callable by member or anonymous', !privileges.member && !privileges.anonymous);
    }
  } catch (e) { result.error = { code: e.code, message: e.message }; }
  finally {
    if (transaction) { await db.query('rollback'); result.rolledBack = true; }
    if (before) {
      const after = await readState(observer); result.afterFingerprint = hash(JSON.stringify(after));
      check('Separate observer: existing state unchanged', result.afterFingerprint === result.beforeFingerprint);
      const residue = (await observer.query('select (select count(*) from auth.users where id=any($1::uuid[]))::int accounts,(select count(*) from public.media_assets where owner_id=any($1::uuid[]))::int assets', [[owner,other]])).rows[0];
      check('Rolled-back accounts and assets absent', residue.accounts === 0 && residue.assets === 0, residue);
    }
    await db.end(); await observer.end();
    result.finishedAt = new Date().toISOString(); result.passed = result.checks.filter(x => x.status === 'PASS').length; result.failed = result.checks.filter(x => x.status === 'FAIL').length; save();
  }
  console.log(JSON.stringify({ directory, candidate, passed: result.passed, failed: result.failed, rolledBack: result.rolledBack, error: result.error }));
  if (result.error || (candidate && result.failed)) process.exitCode = 1;
}
module.exports = { validateRun, FILE, BUCKETS };
if (require.main === module) main().catch(e => { console.error(e.code || '', e.message); process.exitCode = 1; });
