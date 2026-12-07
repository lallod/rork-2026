const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot: baseSnapshot } = require('./c03-safety-hosted-acceptance.cjs');
const { validateFixture } = require('./c03-member-access-stage.cjs');
const { validateEligiblePair, VIEWER, CANDIDATE } = require('./c03-profile-hide-eligibility-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-profile-hide-2026-10-20/qualified-pair');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const fixture = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/c05-publication-fixture-private-20261011.json'), 'utf8'));

async function snapshot() {
  const state = await baseSnapshot(), db = connection(); await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const pair = (await db.query(`select user_id,display_name,role,status,deleted_at,profile_visibility,
      is_internal_test_account,is_synthetic_user,public.is_real_active_profile(user_id) eligible
      from public.profiles where user_id=any($1::uuid[]) order by user_id`, [[VIEWER, CANDIDATE]])).rows;
    validateEligiblePair(pair);
    assert.equal(pair.find(row => row.user_id === CANDIDATE).profile_visibility, 'everyone');
    const viewer = (await db.query(`select p.user_id,p.role,p.status,p.profile_visibility,p.deleted_at,p.is_synthetic_user,
      u.email,u.raw_user_meta_data from public.profiles p join auth.users u on u.id=p.user_id where p.user_id=$1`, [VIEWER])).rows[0];
    validateFixture(fixture(), viewer);
    const authStable = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n'
      order by value::text collate "C"),''),'UTF8')),'hex') sha256 from (select case when id=$1 then
      to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value from auth.users u) x`, [VIEWER])).rows[0];
    const sessions = (await db.query('select count(*)::int count from auth.sessions where user_id=$1', [VIEWER])).rows[0].count;
    const authTimestamps = (await db.query('select id,updated_at,last_sign_in_at,deleted_at,banned_until from auth.users order by id')).rows;
    const hide = (await db.query('select * from public.profile_hides where viewer_id=$1 and hidden_user_id=$2', [VIEWER, CANDIDATE])).rows[0] ?? null;
    const otherHides = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n'
      order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from public.profile_hides t
      where not(viewer_id=$1 and hidden_user_id=$2)`, [VIEWER, CANDIDATE])).rows[0];
    const allAudit = (await db.query('select * from public.admin_actions order by created_at,id')).rows;
    const policies = (await db.query("select tablename,policyname,cmd,roles,qual,with_check from pg_policies where schemaname='public' and tablename in ('profile_hides','post_hides') order by tablename,policyname")).rows;
    const hideTriggers = (await db.query("select tgname,pg_get_triggerdef(oid) definition,pg_get_functiondef(tgfoid) function from pg_trigger where tgrelid in ('public.profile_hides'::regclass,'public.post_hides'::regclass) and not tgisinternal order by tgname")).rows;
    return JSON.parse(JSON.stringify({ ...state, pair, authStable, authTimestamps, sessions, hide, otherHides, allAudit, policies, hideTriggers }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

function unchanged(before, after, allowed = [], normalSignIn = false) {
  assert.deepEqual(Object.keys(after.tables), Object.keys(before.tables));
  for (const [name, value] of Object.entries(before.tables))
    if (!allowed.includes(name) && !(normalSignIn && name === 'auth.users')) assert.deepEqual(after.tables[name], value, name);
  for (const key of ['block', 'members', 'admins', 'audit', 'otherBlocks', 'triggers', 'pair', 'authStable', 'otherHides', 'policies', 'hideTriggers'])
    assert.deepEqual(after[key], before[key], key);
  assert.equal(after.sessions, 0);
  for (const key of ['allAudit', 'receipts']) assert.deepEqual(after[key].slice(0, before[key].length), before[key], key);
}

function mutationChecks(before, after, restoring) {
  unchanged(before, after, ['public.profile_hides', 'public.admin_actions', 'c03_moderation.receipts']);
  assert.ok(before.hide && after.hide);
  if (restoring) { assert.ok(before.hide.deleted_at); assert.equal(after.hide.deleted_at, null); }
  else { assert.equal(before.hide.deleted_at, null); assert.ok(Date.parse(after.hide.deleted_at) > Date.parse(before.at)); }
  for (const key of Object.keys(before.hide)) if (key !== 'deleted_at') assert.deepEqual(after.hide[key], before.hide[key], key);
  assert.equal(after.tables['public.profile_hides'].count, before.tables['public.profile_hides'].count);
  for (const key of ['public.admin_actions', 'c03_moderation.receipts']) assert.equal(after.tables[key].count, before.tables[key].count + 1);
  assert.equal(after.allAudit.length, before.allAudit.length + 1); assert.equal(after.receipts.length, before.receipts.length + 1);
  const audit = after.allAudit.at(-1), receipt = after.receipts.at(-1);
  assert.equal(audit.action, 'admin_update_safety_data'); assert.equal(audit.target_type, 'profile_hide');
  assert.equal(audit.admin_id, after.admins[0].user_id); assert.equal(audit.target_id, VIEWER);
  assert.equal(audit.metadata.viewer_id, VIEWER); assert.equal(audit.metadata.hidden_user_id, CANDIDATE);
  assert.equal(audit.metadata.safety_action, restoring ? 'restore_profile_hide' : 'deactivate_profile_hide');
  assert.equal(receipt.actor_id, after.admins[0].user_id); assert.equal(receipt.receipt.operation, 'safety');
  assert.equal(receipt.receipt.format, 'kurdlove.moderation-receipt.v1');
  assert.equal(receipt.receipt.requestId, receipt.request_id);
  assert.ok(!before.receipts.some(row => row.request_id === receipt.request_id));
  assert.deepEqual(receipt.receipt.result, { updated: true });
}

async function create() {
  assert.equal(fs.existsSync(path.join(OUT, 'create-attempt.json')), false, 'Reconcile an uncertain attempt; never retry automatically');
  const before = await snapshot(); unchanged(read('before.json'), before);
  assert.equal(before.hide, null); assert.equal(before.sessions, 0);
  const input = { viewer_id: VIEWER, hidden_user_id: CANDIDATE, deleted_at: new Date().toISOString() };
  save('create-attempt.json', { taskId: 'C03', at: new Date().toISOString(), before, input,
    approval: 'Owner fortsett/neste after the explicit C05 Publication Test / Lallo D inactive-fixture, Restore and Deactivate request; staging only.' });
  const credentials = fixture(), anon = new Entry('kurdlove-supabase-anon', PROJECT).getPassword();
  let token;
  async function request(route, body, method = 'POST') {
    assert.ok(['/auth/v1/token?grant_type=password', '/auth/v1/user', '/auth/v1/logout?scope=local', '/rest/v1/profile_hides?select=viewer_id,hidden_user_id,deleted_at'].includes(route));
    const response = await fetch(`https://${PROJECT}.supabase.co${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: anon, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  }
  try {
    let password = new Entry(credentials.keyringService, credentials.keyringAccount).getPassword(); assert.ok(password && anon);
    const auth = await request('/auth/v1/token?grant_type=password', { email: credentials.email, password }); password = undefined;
    token = auth.body?.access_token;
    assert.equal(auth.status, 200); assert.equal(auth.body?.user?.id, VIEWER); assert.ok(token);
    const verified = await request('/auth/v1/user', undefined, 'GET'); assert.equal(verified.status, 200); assert.equal(verified.body?.id, VIEWER);
    const created = await request('/rest/v1/profile_hides?select=viewer_id,hidden_user_id,deleted_at', input);
    assert.equal(created.status, 201); assert.equal(created.body.length, 1);
    assert.equal(created.body[0].viewer_id, VIEWER); assert.equal(created.body[0].hidden_user_id, CANDIDATE);
    assert.equal(Date.parse(created.body[0].deleted_at), Date.parse(input.deleted_at));
  } finally {
    if (token) { const logout = await request('/auth/v1/logout?scope=local'); token = undefined; assert.equal(logout.status, 204); }
  }
  const after = await snapshot(); unchanged(before, after, ['public.profile_hides'], true);
  assert.equal(after.tables['public.profile_hides'].count, before.tables['public.profile_hides'].count + 1); assert.ok(after.hide.deleted_at);
  assert.deepEqual(after.allAudit, before.allAudit); assert.deepEqual(after.receipts, before.receipts);
  save('created.json', { status: 'PASS_MEMBER_CREATED_INACTIVE_QUALIFIED_PAIR', normalAuth: { signIn: 200, getUser: 200, insert: 201, logout: 204 }, ...after });
  console.log('PASS: one inactive qualified-pair hide created by existing member; all other public data unchanged; member signed out.');
}

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['before', 'create', 'after-cancel', 'after-restore', 'after-deactivate'].includes(mode));
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === 'create') return create();
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Preserve previous evidence');
  const current = await snapshot();
  if (mode === 'before') {
    const prior = JSON.parse(fs.readFileSync(path.join(OUT, '../restore-rejected.json'), 'utf8'));
    const changed = Object.keys(current.tables).filter(name => JSON.stringify(current.tables[name]) !== JSON.stringify(prior.tables[name]));
    assert.deepEqual(Object.keys(current.tables), Object.keys(prior.tables));
    if (changed.length) {
      assert.deepEqual(changed, ['auth.users'], 'Only a reconciled between-turn Auth change is allowed at baseline');
      assert.equal(current.tables['auth.users'].count, prior.tables['auth.users'].count);
      const updated = current.authTimestamps.filter(row => Date.parse(row.updated_at) > Date.parse(prior.at));
      assert.equal(updated.length, 1); assert.equal(updated[0].id, current.admins[0].user_id);
      assert.ok(Date.parse(updated[0].last_sign_in_at) < Date.parse(prior.at));
      assert.equal(updated[0].deleted_at, null); assert.equal(updated[0].banned_until, null);
      current.baselineReconciliation = { previousAt: prior.at, changedTables: changed,
        previousAuthFingerprint: prior.tables['auth.users'], currentAuthFingerprint: current.tables['auth.users'], updated,
        limit: 'Only the existing admin has a newer updated_at, with last_sign_in_at predating the prior snapshot. No field-level historical Auth data exists to prove which field changed. This records a fresh pre-test baseline, not an unchanged-Auth claim across turns; all subsequent mutation comparisons remain strict.' };
    }
    assert.equal(current.hide, null); assert.equal(current.sessions, 0);
    assert.equal(current.allAudit.length, 23); assert.equal(current.receipts.length, 6);
  } else {
    const before = read({ 'after-cancel': 'created.json', 'after-restore': 'after-cancel.json', 'after-deactivate': 'after-restore.json' }[mode]);
    if (mode === 'after-cancel') { unchanged(before, current); assert.deepEqual(current.hide, before.hide); }
    else mutationChecks(before, current, mode === 'after-restore');
  }
  save(`${mode}.json`, { status: 'PASS', ...current });
  console.log(JSON.stringify({ mode, status: 'PASS', tables: Object.keys(current.tables).length,
    hideActive: current.hide ? current.hide.deleted_at === null : null, audit: current.allAudit.length, receipts: current.receipts.length, admins: current.admins.length }));
}
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_QUALIFIED_PAIR_STOPPED_RECONCILE_BEFORE_RETRY'); process.exitCode = 1;
});
module.exports = { mutationChecks, unchanged };
