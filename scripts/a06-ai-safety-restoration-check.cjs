const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: ACTIVE } = require('./a06-activate-stage-ai-child-read.cjs');
const RPCS = ['beta_synthetic_user_profile_ids', 'set_beta_synthetic_profile_interaction', 'beta_synthetic_user_activity_ids', 'set_beta_synthetic_activity_interaction'];
const FILE = 'supabase/migrations/202609290016_ai_personal_safety_restoration.sql';
function validateRun(env, args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(args.length === 1 && ['--rollback-only', '--candidate-rollback'].includes(args[0]));
  return args[0] === '--candidate-rollback';
}
async function snapshot(db) {
  const core = await readState(db);
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname", [RPCS])).rows;
  assert.equal(functions.length, RPCS.length);
  const data = {};
  for (const table of ['beta_synthetic_profile_interactions', 'beta_synthetic_activity_interactions']) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  return { core, functions, data };
}
async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() }; assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['owner', 'other', 'ai', 'post', 'unknown'].map(k => [k, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-ai-safety-restoration', runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId, projectRef: STAGING_REF, candidate, startedAt: new Date().toISOString(), checks: [], observations: [], limits: [
    'Authenticated database role/claims; not real Auth/HTTP, UI or physical device acceptance.',
    'All fixture data and optional candidate SQL roll back. No permanent activation, production, admin, flags or schedules changed.',
  ] };
  const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); assert.ok(pass, name); };
  const trusted = () => db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)");
  const asUser = async (id, work, role = 'authenticated') => { try { return await ordinary(db, id, work, role); } finally { await trusted(); } };
  const variant = async work => { await trusted(); await db.query('savepoint safety_case'); try { await work(); } finally { await db.query('rollback to savepoint safety_case'); await db.query('release savepoint safety_case'); } };
  const desired = (name, actual, expected) => {
    const match = actual === expected; result.observations.push({ name, actual, expected, match });
    if (candidate) check(name, match);
  };
  const denied = async (name, work) => {
    let code; try { await work(); } catch (e) { code = e.code; }
    check(name, ['42501', '22023'].includes(code));
  };
  let before, transaction = false;
  try {
    await db.connect(); await observer.connect(); before = await snapshot(db); validateApplied(before.core, fs.readFileSync(ACTIVE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); save('before.json', before);
    await db.query('begin read write'); transaction = true;
    await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='20s'"); await db.query("set local idle_in_transaction_session_timeout='60s'");
    check('Exclusive rollback probe lock', (await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock', hash(JSON.stringify(await snapshot(db))) === result.beforeFingerprint);
    if (candidate) {
      const sql = fs.readFileSync(FILE, 'utf8');
      const { validateCandidate } = require('./ai-safety-restoration-candidate.cjs');
      await db.query(sql); const after = await snapshot(db); validateCandidate(before, after, sql);
      result.candidateSha256 = hash(sql); result.candidateFingerprint = hash(JSON.stringify(after)); save('candidate.json', after);
      check('Only four intended safety clauses changed; grants/data/ledger unchanged', true);
    }
    await trusted();
    for (const label of ['owner', 'other']) {
      const email = `a06-safety-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_safety_rollback','run_id',$3::text),now(),now())`, [ids[label], email, runId]);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [ids[label]]);
    }
    await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [ids.ai, 'a06-safety-' + runId]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'post','{}',true,'available',now())", [ids.post, 'a06-safety-post-' + runId, ids.ai]);
    const profileWrite = (id, choice, enabled, target = ids.ai) => asUser(id, () => db.query('select public.set_beta_synthetic_profile_interaction($1,$2,$3) as result', [target, choice, enabled]));
    const postWrite = (id, choice, enabled, target = ids.post) => asUser(id, () => db.query('select public.set_beta_synthetic_activity_interaction($1,$2,$3) as result', [target, choice, enabled]));
    const profileIds = (id, choice) => asUser(id, () => db.query('select * from public.beta_synthetic_user_profile_ids($1)', [choice]));
    const postIds = (id, choice) => asUser(id, () => db.query("select * from public.beta_synthetic_user_activity_ids($1,'post')", [choice]));
    for (const id of [ids.owner, ids.other]) {
      for (const choice of ['hide', 'block', 'follow']) await profileWrite(id, choice, true);
      for (const choice of ['hide', 'like']) await postWrite(id, choice, true);
    }
    for (const choice of ['hide', 'block']) {
      check('available profile/' + choice + ': own ID visible', (await profileIds(ids.owner, choice)).rows.some(r => r.profile_id === ids.ai));
      await variant(async () => {
        await profileWrite(ids.owner, choice, false);
        check('available profile/' + choice + ': removed own only', (await profileIds(ids.owner, choice)).rows.length === 0 && (await profileIds(ids.other, choice)).rows.length === 1);
      });
    }
    check('available post: own hide ID visible', (await postIds(ids.owner, 'hide')).rows.some(r => r.activity_id === 'ai:' + ids.post));
    await variant(async () => {
      await postWrite(ids.owner, 'hide', false);
      check('available post: removed own only', (await postIds(ids.owner, 'hide')).rows.length === 0 && (await postIds(ids.other, 'hide')).rows.length === 1);
    });
    await variant(async () => {
      await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1", [ids.ai]);
      for (const choice of ['hide', 'block']) {
        desired('paused profile/' + choice + ': own preference remains listed', (await profileIds(ids.owner, choice)).rows.length, 1);
        let removed = false;
        try { const r = (await profileWrite(ids.owner, choice, false)).rows[0].result; removed = r.enabled === false && r.count === 0; } catch (e) { check('baseline restore refusal is expected availability error', e.code === '22023'); }
        desired('paused profile/' + choice + ': restoration succeeds without aggregate disclosure', removed, true);
        const retained = (await db.query('select user_id from public.beta_synthetic_profile_interactions where profile_id=$1 and interaction_type=$2 order by user_id', [ids.ai, choice])).rows;
        desired('paused profile/' + choice + ': only own row removed', retained.length === 1 && retained[0].user_id === ids.other, true);
        await denied('paused profile/' + choice + ': cannot add', () => profileWrite(ids.owner, choice, true));
      }
      check('paused profile: followed IDs remain private', (await profileIds(ids.owner, 'follow')).rows.length === 0);
      check('paused profile: engagement remains unavailable', (await asUser(ids.owner, () => db.query('select * from public.beta_synthetic_profile_engagement(array[$1::uuid])', [ids.ai]))).rows.length === 0);
      await denied('paused profile: follow removal not widened', () => profileWrite(ids.owner, 'follow', false));
    });
    for (const [name, change] of [
      ['paused-post', () => db.query("update public.beta_synthetic_activities set status='paused' where id=$1", [ids.post])],
      ['hidden-post', () => db.query('update public.beta_synthetic_activities set visible_to_users=false where id=$1', [ids.post])],
      ['paused-author', () => db.query("update public.beta_synthetic_profiles set status='paused' where id=$1", [ids.ai])],
    ]) await variant(async () => {
      await change();
      desired(name + ': own hide remains listed', (await postIds(ids.owner, 'hide')).rows.length, 1);
      let removed = false;
      try { const r = (await postWrite(ids.owner, 'hide', false)).rows[0].result; removed = r.enabled === false && r.count === 0 && r.reaction === null; } catch (e) { check('baseline post restore refusal is availability error', e.code === '22023'); }
      desired(name + ': restoration succeeds without aggregate disclosure', removed, true);
      const retained = (await db.query("select user_id from public.beta_synthetic_activity_interactions where activity_id=$1 and interaction_type='hide'", [ids.post])).rows;
      desired(name + ': only own row removed', retained.length === 1 && retained[0].user_id === ids.other, true);
      check(name + ': liked IDs remain unavailable', (await postIds(ids.owner, 'like')).rows.length === 0);
      check(name + ': public body stays unavailable', (await asUser(ids.owner, () => db.query("select * from public.beta_synthetic_public_activities('post',null,$1,1)", [ids.post]))).rows.length === 0);
      check(name + ': engagement stays unavailable', (await asUser(ids.owner, () => db.query('select * from public.beta_synthetic_activity_engagement(array[$1::uuid])', [ids.post]))).rows.length === 0);
      await denied(name + ': cannot add hide', () => postWrite(ids.owner, 'hide', true));
      await denied(name + ': like removal not widened', () => postWrite(ids.owner, 'like', false));
    });
    if (candidate) for (const [name, call] of [['hide profile', () => profileWrite(ids.owner, 'hide', false, ids.unknown)], ['block profile', () => profileWrite(ids.owner, 'block', false, ids.unknown)], ['hide post', () => postWrite(ids.owner, 'hide', false, ids.unknown)]]) {
      for (let i = 0; i < 2; i++) check(name + ': absent ID retry is idempotent and non-disclosing', (await call()).rows[0].result.count === 0);
    }
    await denied('Anonymous profile restoration denied', () => asUser(null, () => db.query("select public.set_beta_synthetic_profile_interaction($1,'hide',false)", [ids.ai]), 'anon'));
    await denied('Anonymous post restoration denied', () => asUser(null, () => db.query("select public.set_beta_synthetic_activity_interaction($1,'hide',false)", [ids.post]), 'anon'));
  } catch (e) { result.failure = { code: e.code, message: e.message }; }
  finally {
    if (transaction) try { await db.query('rollback'); result.rollbackConfirmed = true; } catch (e) { result.cleanupFailure = e.message; }
    await db.end().catch(() => {});
    if (before) try {
      const after = await snapshot(observer); save('after.json', after); result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent state unchanged', result.afterFingerprint === result.beforeFingerprint);
      result.residue = (await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.beta_synthetic_profiles where id=any($1::uuid[])) as ai_profiles,
        (select count(*)::int from public.beta_synthetic_activities where id=any($1::uuid[])) as ai_activities,
        (select count(*)::int from public.beta_synthetic_profile_interactions where user_id=any($1::uuid[])) as profile_choices,
        (select count(*)::int from public.beta_synthetic_activity_interactions where user_id=any($1::uuid[])) as activity_choices`, [Object.values(ids)])).rows[0];
      check('No fixture residue', Object.values(result.residue).every(n => n === 0)); result.independentReadback = true;
    } catch (e) { result.cleanupFailure = e.message; }
    await observer.end().catch(() => {}); result.finishedAt = new Date().toISOString(); result.reproducedCases = result.observations.filter(o => !o.match).length;
    result.status = !result.failure && !result.cleanupFailure && result.rollbackConfirmed && result.independentReadback ? candidate ? 'PASS' : 'DIAGNOSTIC_COMPLETE' : 'FAIL';
    save('results.json', result);
    console.log(JSON.stringify({ status: result.status, runId, checks: result.checks.length, reproducedCases: result.reproducedCases, failure: result.failure, cleanupFailure: result.cleanupFailure, evidence: directory }, null, 2));
    if (result.status === 'FAIL') process.exitCode = 1;
  }
}
module.exports = { FILE, RPCS, validateRun, snapshot };
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
