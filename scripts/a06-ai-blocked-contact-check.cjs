const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');
const { readState, validateApplied, FILE: ACTIVE } = require('./a06-activate-stage-ai-safety-restoration.cjs');
const RPCS = ['set_beta_synthetic_profile_interaction', 'create_beta_synthetic_service_contact', 'resolve_beta_message_share', 'beta_message_shared_entities', 'send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page'];
const FILE = 'supabase/migrations/202609300001_ai_blocked_contact_guards.sql';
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
  for (const table of ['beta_synthetic_profile_interactions', 'beta_synthetic_activity_interactions', 'beta_synthetic_service_contacts', 'beta_synthetic_profile_messages']) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  return { core, functions, data };
}
async function main() {
  const candidate = validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() }; assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const ids = Object.fromEntries(['owner', 'other', 'ai', 'recipient', 'post', 'event', 'service', 'unknown'].map(k => [k, crypto.randomUUID()]));
  const directory = path.join('tmp/a06-ai-blocked-contact', runId); fs.mkdirSync(directory, { recursive: true });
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
      const { validateCandidate } = require('./ai-blocked-contact-candidate.cjs');
      await db.query(sql); const after = await snapshot(db); validateCandidate(before, after, sql);
      result.candidateSha256 = hash(sql); result.candidateFingerprint = hash(JSON.stringify(after)); save('candidate.json', after);
      check('Only two intended contact clauses changed; grants/data/ledger unchanged', true);
    }
    await trusted();
    for (const label of ['owner', 'other']) {
      const email = `a06-blocked-contact-${label}-${runId}@qa.invalid`;
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','a06_safety_rollback','run_id',$3::text),now(),now())`, [ids[label], email, runId]);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [ids[label]]);
    }
    for (const key of ['ai', 'recipient']) await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [ids[key], 'a06-blocked-contact-' + key + '-' + runId]);
    for (const type of ['post', 'event', 'service']) await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,'{}',true,'available',now())", [ids[type], 'a06-blocked-contact-' + type + '-' + runId, ids.ai, type]);
    const profileWrite = (choice, enabled, who = ids.owner, target = ids.ai) => asUser(who, () => db.query('select public.set_beta_synthetic_profile_interaction($1,$2,$3) as result', [target, choice, enabled]));
    const contact = (who = ids.owner) => asUser(who, () => db.query("select public.create_beta_synthetic_service_contact($1,'Fixture service','Fixture contact') as result", [ids.service]));
    const share = (type, who = ids.owner) => asUser(who, () => db.query('select public.beta_message_shared_entities($1::jsonb) as result', [JSON.stringify([{ type, id: ids[type === 'profile' ? 'ai' : type] }])]));
    const send = (target, attempt, who = ids.owner, sharedType = null) => asUser(who, () => db.query("select public.send_beta_synthetic_profile_message_v2(profile_id_value=>$1,body_value=>'Fixture message',client_message_id_value=>$2,shared_entity_type_value=>$3,shared_entity_id_value=>$4) as result", [target, attempt, sharedType, sharedType ? ids[sharedType === 'profile' ? 'ai' : sharedType] : null]));
    const history = who => asUser(who, () => db.query('select public.beta_synthetic_profile_message_page($1) as result', [ids.ai]));
    const contactCount = async () => (await db.query('select count(*)::int as n from public.beta_synthetic_service_contacts where requester_id=$1', [ids.owner])).rows[0].n;
    const choices = ['follow', 'like', 'superlike', 'photo_request'];
    const attempt = crypto.randomUUID();
    const receipt = (await send(ids.ai, attempt)).rows[0].result;
    check('Baseline own history exists', (await history(ids.owner)).rows[0].result.messages.some(m => m.id === receipt.id));
    for (const choice of choices) await variant(async () => {
      const r = (await profileWrite(choice, true)).rows[0].result;
      check(choice + ': available positive control', r.enabled === true && r.profileId === ids.ai);
    });
    check('Service contact available positive control', Boolean((await contact()).rows[0].result.id));
    for (const type of ['profile', 'post', 'event', 'service']) check(type + ': available share resolves', (await share(type)).rows[0].result.length === 1);

    await variant(async () => {
      await profileWrite('hide', true);
      for (const choice of choices) check('hide only/' + choice + ': not a contact block', (await profileWrite(choice, true)).rows[0].result.enabled === true);
      check('hide only: service contact allowed', Boolean((await contact()).rows[0].result.id));
      check('hide only: message allowed', Boolean((await send(ids.ai, crypto.randomUUID())).rows[0].result.id));
    });
    await profileWrite('block', true);
    for (const choice of choices) await variant(async () => {
      const beforeRows = (await db.query('select * from public.beta_synthetic_profile_interactions where profile_id=$1 and user_id=$2 order by interaction_type', [ids.ai, ids.owner])).rows;
      let code;
      try { await profileWrite(choice, true); } catch (e) { code = e.code; }
      desired('blocked/' + choice + ': new contact intent denied', code === '42501', true);
      const afterRows = (await db.query('select * from public.beta_synthetic_profile_interactions where profile_id=$1 and user_id=$2 order by interaction_type', [ids.ai, ids.owner])).rows;
      desired('blocked/' + choice + ': no interaction write', JSON.stringify(beforeRows) === JSON.stringify(afterRows), true);
      check(choice + ': other member unaffected', (await profileWrite(choice, true, ids.other)).rows[0].result.enabled === true);
      check(choice + ': unrelated AI target unaffected', (await profileWrite(choice, true, ids.owner, ids.recipient)).rows[0].result.enabled === true);
    });
    await variant(async () => {
      const n = await contactCount(); let code;
      try { await contact(); } catch (e) { code = e.code; }
      desired('blocked service: contact denied', code === '42501', true);
      desired('blocked service: no contact row written', await contactCount(), n);
      check('blocked service: other member unaffected', Boolean((await contact(ids.other)).rows[0].result.id));
    });
    for (const choice of choices) await variant(async () => {
      await db.query('insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,$3)', [ids.ai, ids.owner, choice]);
      check('blocked/' + choice + ': existing own intent removable', (await profileWrite(choice, false)).rows[0].result.enabled === false);
    });
    for (const choice of ['save', 'hide', 'pass']) await variant(async () => {
      check('blocked/' + choice + ': private safety choice preserved', (await profileWrite(choice, true)).rows[0].result.enabled === true);
    });
    check('Blocked own history retained', (await history(ids.owner)).rows[0].result.messages.some(m => m.id === receipt.id));
    check('Other member cannot read blocked owner history', (await history(ids.other)).rows[0].result.messages.length === 0);
    await denied('Blocked recipient: new message denied', () => send(ids.ai, crypto.randomUUID()));
    await denied('Blocked recipient: old attempt retry denied', () => send(ids.ai, attempt));
    for (const type of ['profile', 'post', 'event', 'service']) {
      check('Blocked ' + type + ': own share omitted', (await share(type)).rows[0].result.length === 0);
      check('Blocked ' + type + ': other viewer share retained', (await share(type, ids.other)).rows[0].result.length === 1);
      await denied('Blocked ' + type + ': share to unrelated recipient denied', () => send(ids.recipient, crypto.randomUUID(), ids.owner, type));
    }
    await profileWrite('block', false);
    for (const choice of choices) await variant(async () => check('unblocked/' + choice + ': restored', (await profileWrite(choice, true)).rows[0].result.enabled === true));
    check('Unblocked service contact restored', Boolean((await contact()).rows[0].result.id));
    check('Unblocked message retry returns original receipt', JSON.stringify((await send(ids.ai, attempt)).rows[0].result) === JSON.stringify(receipt));
    for (const type of ['profile', 'post', 'event', 'service']) check('Unblocked ' + type + ': own share restored', (await share(type)).rows[0].result.length === 1);
    await denied('Anonymous profile intent denied', () => asUser(null, () => db.query("select public.set_beta_synthetic_profile_interaction($1,'follow',true)", [ids.ai]), 'anon'));
    await denied('Anonymous service contact denied', () => asUser(null, () => db.query("select public.create_beta_synthetic_service_contact($1,'Fixture',null)", [ids.service]), 'anon'));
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
        (select count(*)::int from public.beta_synthetic_service_contacts where requester_id=any($1::uuid[])) as contacts,
        (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=any($1::uuid[])) as messages`, [Object.values(ids)])).rows[0];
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
