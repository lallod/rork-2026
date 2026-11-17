const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: ACTIVE } = require('./a06-activate-stage-ai-blocked-contact.cjs');
const RPCS = ['set_beta_synthetic_activity_interaction', 'set_beta_synthetic_post_comment_reaction', 'create_beta_synthetic_post_comment', 'create_beta_synthetic_question_answer', 'upsert_beta_synthetic_service_review', 'delete_beta_synthetic_post_comment', 'delete_beta_synthetic_question_answer', 'delete_beta_synthetic_service_review', 'is_visible_beta_synthetic_activity'];
const FILE = 'supabase/migrations/202609300002_ai_blocked_content_write_guards.sql';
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
  for (const table of ['beta_synthetic_profile_interactions', 'beta_synthetic_activity_interactions', 'beta_synthetic_post_comments', 'beta_synthetic_post_comment_reactions', 'beta_synthetic_question_answers', 'beta_synthetic_service_reviews']) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  return { core, functions, data };
}
async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() }; assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['owner', 'other', 'ai', 'childAuthor', 'post', 'story', 'event', 'service', 'question', 'aiComment', 'memberComment'].map(k => [k, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-ai-blocked-content', runId); fs.mkdirSync(directory, { recursive: true });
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
      const { validateCandidate } = require('./ai-blocked-content-candidate.cjs');
      await db.query(sql); const after = await snapshot(db); validateCandidate(before, after, sql);
      result.candidateSha256 = hash(sql); result.candidateFingerprint = hash(JSON.stringify(after)); save('candidate.json', after);
      check('Only intended content-write clauses changed; grants/data/ledger unchanged', true);
    }
    await trusted();
    for (const label of ['owner', 'other']) {
      const email = `a06-blocked-contact-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_safety_rollback','run_id',$3::text),now(),now())`, [ids[label], email, runId]);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [ids[label]]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',
      about='A06 isolated reaction visibility fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [ids.other]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_target_rollback')", [ids.other]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_target_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [ids.other]);
    await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')", [ids.other, ids.other + '/a06-target.png']);
    check('Public launch-ready fixture comment author', (await db.query('select public.is_public_dating_profile($1) as ok', [ids.other])).rows[0].ok);
    for (const key of ['ai', 'childAuthor']) await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [ids[key], 'a06-blocked-contact-' + key + '-' + runId]);
    for (const type of ['post', 'story', 'event', 'service', 'question']) await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,'{}',true,'available',now())", [ids[type], 'a06-blocked-contact-' + type + '-' + runId, ids.ai, type]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'post_comment',$4,'{}',true,'available',now())", [ids.aiComment, 'a06-blocked-content-comment-' + runId, ids.childAuthor, ids.post]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'Fixture existing comment','approved')", [ids.memberComment, ids.post, ids.other]);
    const profileWrite = (choice, enabled, target = ids.ai) => asUser(ids.owner, () => db.query('select public.set_beta_synthetic_profile_interaction($1,$2,$3) as result', [target, choice, enabled]));
    const activity = (target, choice, enabled, who = ids.owner, reaction = 'like') => asUser(who, () => db.query('select public.set_beta_synthetic_activity_interaction($1,$2,$3,$4) as result', [target, choice, enabled, reaction]));
    const memberReaction = (enabled, who = ids.owner) => asUser(who, () => db.query('select public.set_beta_synthetic_post_comment_reaction($1,$2,$3) as result', [ids.post, ids.memberComment, enabled]));
    const specs = [
      { name: 'comment', fn: 'create_beta_synthetic_post_comment', remove: 'delete_beta_synthetic_post_comment', target: ids.post, table: 'beta_synthetic_post_comments', owner: 'author_id' },
      { name: 'answer', fn: 'create_beta_synthetic_question_answer', remove: 'delete_beta_synthetic_question_answer', target: ids.question, table: 'beta_synthetic_question_answers', owner: 'author_id' },
      { name: 'review', fn: 'upsert_beta_synthetic_service_review', remove: 'delete_beta_synthetic_service_review', target: ids.service, table: 'beta_synthetic_service_reviews', owner: 'reviewer_id' },
    ];
    const create = (spec, who = ids.owner, body = 'Fixture original response') => asUser(who, () => db.query('select public.' + spec.fn + (spec.name === 'review' ? '($1,$2,5)' : '($1,$2)') + ' as result', [spec.target, body]));
    const remove = (spec, id, who = ids.owner) => asUser(who, () => db.query('select public.' + spec.remove + '($1,$2) as result', [spec.target, id]));
    const dataState = async () => {
      const out = {};
      for (const table of ['beta_synthetic_activity_interactions', 'beta_synthetic_post_comments', 'beta_synthetic_post_comment_reactions', 'beta_synthetic_question_answers', 'beta_synthetic_service_reviews']) out[table] = (await db.query('select md5(coalesce(string_agg(to_jsonb(t)::text,E\'\\\\n\' order by to_jsonb(t)::text),\'\')) as digest from public.' + table + ' t')).rows[0];
      return JSON.stringify(out);
    };
    const blockedAttempt = async (label, call, codes = ['42501']) => {
      const previous = await dataState(); let code;
      try { await call(); } catch (e) { code = e.code; }
      desired(label + ': denied', codes.includes(code), true);
      desired(label + ': no data change', await dataState(), previous);
    };
    const reactions = [
      { name: 'post-like', target: ids.post, call: (enabled, who, value) => activity(ids.post, 'like', enabled, who, value) },
      { name: 'story-like', target: ids.story, call: (enabled, who, value) => activity(ids.story, 'like', enabled, who, value) },
      { name: 'AI-comment-like', target: ids.aiComment, call: (enabled, who, value) => activity(ids.aiComment, 'like', enabled, who, value) },
      { name: 'member-comment-like', call: memberReaction },
      { name: 'event-rsvp', target: ids.event, call: (enabled, who) => activity(ids.event, 'rsvp', enabled, who) },
    ];
    for (const spec of reactions) await variant(async () => {
      check(spec.name + ': available positive control', Boolean((await spec.call(true)).rows[0].result));
      await profileWrite('block', true);
      await blockedAttempt(spec.name + '/blocked replacement', () => spec.call(true, ids.owner, 'love'));
      check(spec.name + ': own removal remains allowed', Boolean((await spec.call(false)).rows[0].result));
      await blockedAttempt(spec.name + '/blocked new', () => spec.call(true));
      check(spec.name + ': other member unaffected', Boolean((await spec.call(true, ids.other)).rows[0].result));
      await profileWrite('block', false);
      check(spec.name + ': unblock restores write', Boolean((await spec.call(true)).rows[0].result));
    });
    await variant(async () => {
      await activity(ids.aiComment, 'like', true);
      await profileWrite('block', true, ids.childAuthor);
      await blockedAttempt('AI comment/blocked child author', () => activity(ids.aiComment, 'like', true, ids.owner, 'love'));
      check('AI comment/blocked child author: own removal allowed', (await activity(ids.aiComment, 'like', false)).rows[0].result.enabled === false);
      check('AI comment/blocked child author: parent remains interactable', (await activity(ids.post, 'like', true)).rows[0].result.enabled === true);
      await profileWrite('block', false, ids.childAuthor);
      check('AI comment: child-author unblock restores reaction', (await activity(ids.aiComment, 'like', true)).rows[0].result.enabled === true);
    });
    for (const spec of specs) await variant(async () => {
      const existing = (await create(spec)).rows[0].result;
      check(spec.name + ': available positive control', Boolean(existing.id));
      await profileWrite('block', true);
      await blockedAttempt(spec.name + '/blocked create or update', () => create(spec, ids.owner, 'Fixture replacement response'));
      check(spec.name + ': other member unaffected', Boolean((await create(spec, ids.other)).rows[0].result.id));
      check(spec.name + ': foreign deletion denied', (await remove(spec, existing.id, ids.other)).rows[0].result === false);
      check(spec.name + ': own deletion while blocked works', (await remove(spec, existing.id)).rows[0].result === true);
      await blockedAttempt(spec.name + '/blocked create or revive', () => create(spec));
      await profileWrite('block', false);
      check(spec.name + ': unblock restores create', Boolean((await create(spec)).rows[0].result.id));
    });
    await variant(async () => {
      await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1", [ids.ai]);
      await blockedAttempt('Comment/paused parent author', () => create(specs[0]), ['22023']);
    });
    for (const mode of ['hide', 'unrelated-block']) await variant(async () => {
      await profileWrite(mode === 'hide' ? 'hide' : 'block', true, mode === 'hide' ? ids.ai : ids.childAuthor);
      for (const spec of specs) check(mode + '/' + spec.name + ': no wider write restriction', Boolean((await create(spec)).rows[0].result.id));
      for (const spec of reactions.filter(r => r.name !== 'AI-comment-like')) check(mode + '/' + spec.name + ': allowed', Boolean((await spec.call(true)).rows[0].result));
    });
    await variant(async () => {
      await profileWrite('block', true);
      for (const [type, choice] of [['post', 'save'], ['post', 'hide'], ['question', 'save'], ['event', 'save'], ['service', 'save'], ['story', 'view']]) {
        check('Blocked/' + type + '/' + choice + ': non-contact choice preserved', (await activity(ids[type], choice, true)).rows[0].result.enabled === true);
        check('Blocked/' + type + '/' + choice + ': own removal preserved', (await activity(ids[type], choice, false)).rows[0].result.enabled === false);
      }
    });
    for (const spec of specs) await variant(async () => {
      let code;
      try { await asUser(null, () => db.query('select public.' + spec.fn + (spec.name === 'review' ? "($1,'Fixture response',5)" : "($1,'Fixture response')"), [spec.target]), 'anon'); } catch(e) { code = e.code; }
      check('Anonymous/' + spec.name + ': denied', code === '42501');
    });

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
        (select count(*)::int from public.beta_synthetic_activity_interactions where user_id=any($1::uuid[])) as activity_choices,
        (select count(*)::int from public.beta_synthetic_post_comments where author_id=any($1::uuid[])) as comments,
        (select count(*)::int from public.beta_synthetic_post_comment_reactions where user_id=any($1::uuid[])) as comment_reactions,
        (select count(*)::int from public.beta_synthetic_question_answers where author_id=any($1::uuid[])) as answers,
        (select count(*)::int from public.beta_synthetic_service_reviews where reviewer_id=any($1::uuid[])) as reviews`, [Object.values(ids)])).rows[0];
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
