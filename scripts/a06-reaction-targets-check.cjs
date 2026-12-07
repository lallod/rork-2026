const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: ACTIVE } = require('./a06-activate-stage-rsvp-capacity.cjs');
const FILE = 'supabase/migrations/202609290012_ordinary_reaction_target_guards.sql';
const SOURCE_SHA = '4f3d6d234f93e566f85e34a93968e25e617257913a02538b93ac07317a672239';

const TARGETS = [
  ['post_reactions', 'post_id', 'posts', 'post'],
  ['post_comment_reactions', 'comment_id', 'post_comments', 'comment'],
  ['story_reactions', 'story_id', 'stories', 'story'],
  ['answer_reactions', 'answer_id', 'answers', 'answer'],
];
function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(args.length === 1 && ['--rollback-only', '--candidate-rollback'].includes(args[0]));
  return args[0] === '--candidate-rollback';
}
function validateCandidate(before, after, sql) {
  assert.equal(hash(sql), SOURCE_SHA);
  const clean = structuredClone(after);
  let functions = 0, triggers = 0;
  for (const row of clean.functions) {
    if (!/^guard_(post|post_comment|story|answer)_reaction_visible_target$/.test(row.proname)) continue;
    const original = before.functions.find(f => f.proname === row.proname);
    const start = sql.indexOf(`create or replace function public.${row.proname}()`);
    assert.ok(start >= 0);
    const bodyStart = sql.indexOf('as $$\n', start) + 6, bodyEnd = sql.indexOf('$$;', bodyStart);
    const expected = `CREATE OR REPLACE FUNCTION public.${row.proname}()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$\n${sql.slice(bodyStart, bodyEnd)}$function$\n`;
    assert.equal(row.definition, expected);
    row.definition = original.definition; functions++;
  }
  for (const row of clean.triggers) {
    if (!row.tgname.endsWith('_visible_target_guard')) continue;
    const original = before.triggers.find(t => t.relname === row.relname && t.tgname === row.tgname);
    const column = TARGETS.find(t => t[0] === row.relname)[1];
    assert.equal(row.definition, original.definition.replace(`UPDATE OF ${column}, user_id`, 'UPDATE'));
    row.definition = original.definition; triggers++;
  }
  assert.equal(functions, 4); assert.equal(triggers, 4);
  assert.deepEqual(clean, before, 'Only four existing function bodies and four trigger update boundaries may change');
}
async function snapshot(db) {
  const core = await readState(db);
  const tables = TARGETS.map(t => t[0]);
  const functions = (await db.query(`select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
    and (p.proname like 'guard_%reaction_visible_target' or p.proname='is_visible_moderation_target') order by p.proname`)).rows;
  const triggers = (await db.query(`select c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=any($1) and not t.tgisinternal order by c.relname,t.tgname`, [tables])).rows;
  const policies = (await db.query(`select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
    where schemaname='public' and tablename=any($1) order by tablename,policyname`, [tables.concat(TARGETS.map(t => t[2]), 'questions')])).rows;
  return { core, functions, triggers, policies };
}
async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const sql = candidate ? fs.readFileSync(FILE, 'utf8') : null;
  if (candidate) assert.equal(hash(sql), SOURCE_SHA);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['owner', 'actor', 'post', 'comment', 'story', 'question', 'answer', 'photo'].map(k => [k, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-reaction-targets', runId);
  fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId, projectRef: STAGING_REF, mode: 'rollback-only', candidate, candidateSha256: sql ? hash(sql) : null, startedAt: new Date().toISOString(),
    sourceSha256: hash(fs.readFileSync(__filename)), checks: [], diagnostics: [], limits: [
      'Actual staging PostgreSQL with authenticated role/claims, not Auth HTTP or native UI.',
      'Four ordinary reaction targets only. AI targets, concurrent writes and separate child-data read acceptance remain open.',
      'Fixtures and all writes roll back. No existing admin, MFA, production, flags or schedules changed.',
    ] };
  const save = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); assert.ok(pass, name); };
  const trusted = () => db.query(`select set_config('request.jwt.claims','{"role":"service_role"}',true),
    set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub','',true)`);
  const probe = async work => {
    try { return { accepted: true, rows: (await ordinary(db, ids.actor, work)).rows }; }
    catch (e) { return { accepted: false, code: e.code, message: e.message }; }
    finally { await trusted(); }
  };
  const variant = async work => {
    await trusted(); await db.query('savepoint target_variant');
    try { await work(); } finally { await db.query('rollback to savepoint target_variant'); await db.query('release savepoint target_variant'); }
  };
  let before, transaction = false;
  try {
    await db.connect(); await observer.connect(); before = await snapshot(db);
    validateApplied(before.core, fs.readFileSync(ACTIVE, 'utf8')); save('before.json', before);
    result.beforeFingerprint = hash(JSON.stringify(before));
    await db.query('begin read write'); transaction = true;
    await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='20s'");
    await db.query("set local idle_in_transaction_session_timeout='45s'");
    check('Exclusive rollback probe lock', (await db.query("select pg_try_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe')) as held")).rows[0].held);
    check('Baseline unchanged under lock', hash(JSON.stringify(await snapshot(db))) === result.beforeFingerprint);
    if (candidate) {
      await db.query(sql); const state = await snapshot(db); validateCandidate(before, state, sql);
      save('candidate.json', state); result.candidateFingerprint = hash(JSON.stringify(state));
      check('Exact candidate changes four guards/triggers only; reporting and read policies unchanged', true);
    }
    for (const label of ['owner', 'actor']) {
      const id = ids[label], email = `a06-target-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',
        jsonb_build_object('purpose','a06_reaction_target_rollback','run_id',$3::text),now(),now())`, [id, email, runId]);
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,'A06 target fixture','member','active',false,'none',now(),100) on conflict(user_id) do update
        set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,
        profile_visibility='none',profile_completed_at=now(),completion_score=100`, [id, email]);
    }
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',
      about='A06 isolated reaction visibility fixture.',profile_visibility='everyone',interests=(select array_agg(label) from
      (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [ids.owner]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_target_rollback')", [ids.owner]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_target_rollback','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [ids.owner]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')", [ids.photo, ids.owner, `${ids.owner}/a06-target.png`]);
    check('Public launch-ready fixture owner', (await db.query('select public.is_public_dating_profile($1) as ok', [ids.owner])).rows[0].ok);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 target fixture','approved','public')", [ids.post, ids.owner]);
    await db.query("insert into public.post_comments(id,post_id,author_id,body,status) values($1,$2,$3,'A06 target fixture','approved')", [ids.comment, ids.post, ids.owner]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 target fixture','approved')", [ids.story, ids.owner]);
    await db.query("insert into public.questions(id,author_id,title,body,status) values($1,$2,'A06 fixture','A06 fixture','approved')", [ids.question, ids.owner]);
    await db.query("insert into public.answers(id,question_id,author_id,body,status) values($1,$2,$3,'A06 fixture','approved')", [ids.answer, ids.question, ids.owner]);
    for (const [table, column, targetTable, key] of TARGETS) {
      const insert = () => probe(() => db.query(`insert into public.${table}(${column},user_id,reaction) values($1,$2,'like') returning reaction`, [ids[key], ids.actor]));
      const visible = () => probe(() => db.query(`select id from public.${targetTable} where id=$1`, [ids[key]]));
      const read = await visible(); check(table + ': public target visible', read.accepted && read.rows.length === 1);
      await variant(async () => { const r = await insert(); check(table + ': public insert allowed', r.accepted && r.rows.length === 1); });
      const cases = [
        ['owner-blocks-actor', () => db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [ids.owner, ids.actor])],
        ['actor-blocks-owner', () => db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [ids.actor, ids.owner])],
        ['target-deleted', () => db.query(`update public.${targetTable} set deleted_at=now() where id=$1`, [ids[key]])],
        ['target-pending', () => db.query(`update public.${targetTable} set status='pending' where id=$1`, [ids[key]])],
      ];
      if (key === 'post' || key === 'comment') cases.push(['private-post', () => db.query("update public.posts set visibility='private' where id=$1", [ids.post])]);
      if (key === 'comment') cases.push(['deleted-parent', () => db.query('update public.posts set deleted_at=now() where id=$1', [ids.post])]);
      if (key === 'answer') cases.push(['deleted-parent', () => db.query('update public.questions set deleted_at=now() where id=$1', [ids.question])]);
      if (key === 'story') cases.push(['expired-story', () => db.query("update public.stories set expires_at=now()-interval '1 hour' where id=$1", [ids.story])]);
      for (const [scenario, change] of cases) await variant(async () => {
        await change();
        const targetRead = await visible(), response = await insert();
        result.diagnostics.push({ table, scenario, operation: 'insert', targetRead, response, expected: 'DENIED', defect: response.accepted });
        check(`${table}: ${scenario} insert probe completed`, response.accepted || ['P0001', '42501', '23514'].includes(response.code));
        if (candidate) check(`${table}: ${scenario} insert denied`, !response.accepted && response.code === 'P0001');
      });
      for (const [scenario, change] of cases) await variant(async () => {
        const seed = await insert(); check(`${table}: ${scenario} existing reaction seeded`, seed.accepted);
        await change();
        const response = await probe(() => db.query(`update public.${table} set reaction='like' where ${column}=$1 and user_id=$2 returning reaction`, [ids[key], ids.actor]));
        result.diagnostics.push({ table, scenario, operation: 'update-reaction-only', response, expected: 'DENIED', defect: response.accepted && response.rows.length > 0 });
        check(`${table}: ${scenario} update probe completed`, response.accepted || ['P0001', '42501', '23514'].includes(response.code));
        if (candidate) check(`${table}: ${scenario} update denied`, !response.accepted && response.code === 'P0001');
        const removed = await probe(() => db.query(`delete from public.${table} where ${column}=$1 and user_id=$2 returning user_id`, [ids[key], ids.actor]));
        check(`${table}: ${scenario} own removal retained`, removed.accepted && removed.rows.length === 1);
      });
    }
  } catch (error) { result.failure = { code: error.code, message: error.message }; }
  finally {
    if (transaction) try { await db.query('rollback'); result.rollbackConfirmed = true; } catch (e) { result.cleanupFailure = e.message; }
    await db.end().catch(() => undefined);
    if (before) try {
      await observer.query('begin isolation level repeatable read read only'); const after = await snapshot(observer); save('after.json', after);
      result.afterFingerprint = hash(JSON.stringify(after)); check('Independent state unchanged', result.afterFingerprint === result.beforeFingerprint);
      result.residue = (await observer.query(`select (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
        (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
        (select count(*)::int from public.posts where id=$2) as posts,(select count(*)::int from public.stories where id=$3) as stories,
        (select count(*)::int from public.questions where id=$4) as questions`, [Object.values(ids), ids.post, ids.story, ids.question])).rows[0];
      check('No fixture residue', Object.values(result.residue).every(n => n === 0));
      await observer.query('rollback'); result.independentReadback = true;
    } catch (e) { result.cleanupFailure = e.message; }
    await observer.end().catch(() => undefined); result.finishedAt = new Date().toISOString();
    result.status = !result.failure && !result.cleanupFailure && result.rollbackConfirmed && result.independentReadback ? (candidate ? 'PASS' : 'DIAGNOSTIC_COMPLETE') : 'FAIL';
    result.reproducedCases = result.diagnostics.filter(d => d.defect).length; save('results.json', result);
    console.log(JSON.stringify({ status: result.status, checks: result.checks.length, reproducedCases: result.reproducedCases, failure: result.failure, cleanupFailure: result.cleanupFailure, evidence: directory }, null, 2));
    if (result.status === 'FAIL') process.exitCode = 1;
  }
}
module.exports = { TARGETS, FILE, SOURCE_SHA, validateRun, validateCandidate, snapshot };
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
