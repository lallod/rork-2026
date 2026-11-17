const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE } = require('./a06-activate-stage-report-parent.cjs');
const TABLES = ['posts', 'events', 'stories', 'profile_photos', 'profile_verifications', 'service_listings', 'reports', 'blocks'];
const CANDIDATE_FILE = 'supabase/migrations/202609290008_content_audience_read_guards.sql';
const CANDIDATE_SHA = '39f95ba607eb41c4e6bdb58f787b30fab74dfee12ec1e3d7cc88990cfd731e26';
const POLICY_NAMES = ['posts_audience_read_guard', 'events_audience_read_guard'];

function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(args.length === 1 && ['--rollback-only', '--candidate-rollback'].includes(args[0]));
  return args[0] === '--candidate-rollback';
}

function validateCandidate(before, after) {
  const clean = structuredClone(after), found = new Set();
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (Array.isArray(value)) {
        node[key] = value.filter(row => {
          if (!POLICY_NAMES.includes(row?.policyname)) return true;
          assert.equal(row.permissive, 'RESTRICTIVE');
          assert.equal(row.cmd, 'SELECT');
          assert.equal(row.tablename, row.policyname.split('_')[0]);
          found.add(row.policyname);
          return false;
        });
        for (const row of node[key]) walk(row);
      } else walk(value);
    }
  };
  walk(clean);
  assert.deepEqual([...found].sort(), [...POLICY_NAMES].sort());
  assert.deepEqual(clean, before, 'Only two restrictive read policies may change captured state');
}

async function snapshot(db) {
  const core = await readState(db), extra = {};
  for (const table of TABLES) extra[table] = (await db.query(`select count(*)::int as count,
    md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' order by id),'')) as fingerprint from public.${table} t`)).rows[0];
  const policies = (await db.query(`select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
    from pg_policies where schemaname='public' and tablename=any($1) order by tablename,policyname`, [TABLES])).rows;
  return { core, extra, policies };
}

async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const sql = candidate ? fs.readFileSync(CANDIDATE_FILE, 'utf8') : null;
  if (candidate) assert.equal(hash(sql), CANDIDATE_SHA);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['owner', 'reporter', 'outsider', 'post', 'event', 'story', 'photo', 'verification', 'provider', 'listing'].map(k => [k, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-report-policy-edges', runId);
  fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId, projectRef: STAGING_REF, mode: 'rollback-only', candidate,
    candidateSourceSha256: candidate ? CANDIDATE_SHA : null,
    startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], observations: [],
    limits: ['PostgreSQL authenticated role and claims, not actual Auth HTTP or native UI.',
      'Reporting permission is not read permission. Accepted safety reports are recorded separately from content disclosures.',
      'No existing account, admin, production, feature flag or schedule is changed. All fixtures roll back.'] };
  const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n');
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); assert.ok(pass, name); };
  const read = (table, id, actor = ids.reporter) => {
    assert.ok(TABLES.includes(table));
    return ordinary(db, actor, async () => (await db.query(`select count(*)::int as n from public.${table} where id=$1`, [id])).rows[0].n);
  };
  const report = async (type, id) => {
    try {
      const row = (await ordinary(db, ids.reporter, () => db.query(`insert into public.reports(reporter_id,target_type,target_id,reason,category,severity)
        values($1,$2,$3,'A06 policy edge fixture','other','medium') returning id,target_snapshot`, [ids.reporter, type, id]))).rows[0];
      check(type + ': receipt contains no target snapshot', JSON.stringify(row.target_snapshot) === '{}');
      check(type + ': receipt private to reporter', await read('reports', row.id, ids.outsider) === 0);
      return { accepted: true };
    } catch (error) {
      if (!['P0001', '42501'].includes(error.code)) throw error;
      return { accepted: false, code: error.code, message: error.message };
    }
  };
  const variant = async work => {
    await db.query('savepoint policy_variant');
    try { await work(); } finally { await db.query('rollback to savepoint policy_variant'); await db.query('release savepoint policy_variant'); }
  };
  const observe = async (name, table, id, type, expectedReadable) => {
    const before = await read(table, id), receipt = await report(type, id), after = await read(table, id);
    check(name + ': reporting did not increase read access', before === after);
    result.observations.push({ name, table, expectedReadable, readableRows: before,
      readBoundary: before === expectedReadable ? 'MATCH' : 'MISMATCH', report: receipt });
  };
  let before, transaction = false;
  try {
    await db.connect(); await observer.connect();
    before = await snapshot(db); validateApplied(before.core, fs.readFileSync(FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); save('before.json', before);
    await db.query('begin read write'); transaction = true;
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='20s'");
    await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive test lock', (await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('State unchanged under test lock', hash(JSON.stringify(await snapshot(db))) === result.beforeFingerprint);
    if (candidate) {
      await db.query(sql);
      const state = await snapshot(db); validateCandidate(before, state); save('candidate.json', state);
      result.candidateFingerprint = hash(JSON.stringify(state));
      check('Only two restrictive read policies added', true);
    }
    for (const label of ['owner', 'reporter', 'outsider']) {
      const id = ids[label], email = `a06-policy-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_report_policy_rollback','run_id',$3::text),now(),now())`, [id, email, runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 policy fixture','member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,
        is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id, email]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable policy fixture',
      about='A06 isolated transaction-only policy fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [ids.owner]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_policy_rollback')", [ids.owner]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_policy_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [ids.owner]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')", [ids.photo, ids.owner, `${ids.owner}/a06-policy.png`]);
    check('Owner is public launch-ready fixture', (await db.query('select public.is_public_dating_profile($1) as ok', [ids.owner])).rows[0].ok);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 private content fixture','approved','public')", [ids.post, ids.owner]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility) values($1,$2,'A06 private event fixture',now()+interval '1 day','approved','public')", [ids.event, ids.owner]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 expiry fixture','approved')", [ids.story, ids.owner]);
    await db.query("insert into public.profile_verifications(id,user_id,status) values($1,$2,'pending')", [ids.verification, ids.owner]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 fixture','A06 fixture','approved')", [ids.provider, ids.owner]);
    await db.query("insert into public.service_listings(id,provider_id,status) values($1,$2,'pending_review')", [ids.listing, ids.provider]);
    for (const [table, key] of [['posts', 'post'], ['events', 'event'], ['stories', 'story']]) {
      await observe(key + ': public available', table, ids[key], key, 1);
      check(key + ': owner reads own target', await read(table, ids[key], ids.owner) === 1);
    }
    for (const [table, key] of [['posts', 'post'], ['events', 'event']]) await variant(async () => {
      await db.query(`update public.${table} set visibility='private' where id=$1`, [ids[key]]);
      await observe(key + ': private audience', table, ids[key], key, 0);
      check(key + ': private target remains manageable by owner', await read(table, ids[key], ids.owner) === 1);
    });
    await variant(async () => {
      await db.query("update public.stories set expires_at=now()-interval '1 minute' where id=$1", [ids.story]);
      await observe('story: expired', 'stories', ids.story, 'story', 0);
    });
    for (const [blocker, blocked, label] of [[ids.reporter, ids.owner, 'reporter blocks owner'], [ids.owner, ids.reporter, 'owner blocks reporter']]) await variant(async () => {
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker, blocked]);
      for (const [table, key] of [['posts', 'post'], ['events', 'event'], ['stories', 'story']]) await observe(key + ': ' + label, table, ids[key], key, 0);
    });
    await observe('photo: approved public', 'profile_photos', ids.photo, 'profile_photo', 1);
    await variant(async () => {
      await db.query("update public.profile_photos set status='pending' where id=$1", [ids.photo]);
      await observe('photo: pending', 'profile_photos', ids.photo, 'profile_photo', 0);
    });
    await observe('verification: private pending', 'profile_verifications', ids.verification, 'profile_verification', 0);
    await observe('listing: pending review', 'service_listings', ids.listing, 'service_listing', 0);
    await variant(async () => {
      await db.query("update public.service_listings set status='draft' where id=$1", [ids.listing]);
      await observe('listing: draft', 'service_listings', ids.listing, 'service_listing', 0);
    });
    result.readBoundaryMismatches = result.observations.filter(o => o.readBoundary === 'MISMATCH').map(o => o.name);
    if (candidate) check('Every observed read boundary matches expected privacy', result.readBoundaryMismatches.length === 0);
  } catch (error) { result.failure = { code: error.code, message: error.message }; }
  finally {
    if (transaction) try { await db.query('rollback'); result.rollbackConfirmed = true; } catch (error) { result.cleanupFailure = error.message; }
    await db.end().catch(() => undefined);
    if (before) try {
      await observer.query('begin isolation level repeatable read read only');
      const after = await snapshot(observer); save('after.json', after);
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent readback: existing data and schema unchanged', result.afterFingerprint === result.beforeFingerprint);
      result.residue = (await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.reports where reporter_id=any($1::uuid[])) as reports`, [Object.values(ids)])).rows[0];
      check('No fixture residue', Object.values(result.residue).every(n => n === 0));
      await observer.query('rollback'); result.independentReadback = true;
    } catch (error) { result.cleanupFailure = error.message; }
    await observer.end().catch(() => undefined);
    result.finishedAt = new Date().toISOString();
    result.status = !result.failure && !result.cleanupFailure && result.rollbackConfirmed && result.independentReadback ? (candidate ? 'PASS' : 'DIAGNOSTIC_COMPLETE') : 'FAIL';
    save('results.json', result); console.log(JSON.stringify({ ...result, evidence: directory }, null, 2));
    if (result.status === 'FAIL') process.exitCode = 1;
  }
}

module.exports = { TABLES, CANDIDATE_FILE, CANDIDATE_SHA, POLICY_NAMES, validateRun, validateCandidate, snapshot };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
