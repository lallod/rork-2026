const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot: baseSnapshot } = require('./c03-safety-hosted-acceptance.cjs');
const { validateFixture } = require('./c03-member-access-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-profile-hide-2026-10-20');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const VIEWER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const HIDDEN = 'c3391678-4941-4cc0-98b0-22424d409c5f';
const REPORT = '5871312a-ca5c-49b9-b138-d068259aac13';
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const fixture = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/c05-publication-fixture-private-20261011.json'), 'utf8'));

function validateHidden(row) {
  assert.equal(row?.user_id, HIDDEN); assert.equal(row.role, 'member');
  assert.equal(row.status, 'active'); assert.equal(row.deleted_at, null);
  assert.equal(row.profile_visibility, 'none'); assert.equal(row.is_internal_test_account, true);
}

async function snapshot() {
  const state = await baseSnapshot(), db = connection(); await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const viewer = (await db.query(`select p.user_id,p.role,p.status,p.profile_visibility,p.deleted_at,p.is_synthetic_user,
      u.email,u.raw_user_meta_data from public.profiles p join auth.users u on u.id=p.user_id where p.user_id=$1`, [VIEWER])).rows[0];
    validateFixture(fixture(), viewer);
    const hidden = (await db.query('select user_id,role,status,profile_visibility,deleted_at,is_internal_test_account from public.profiles where user_id=$1', [HIDDEN])).rows[0];
    validateHidden(hidden);
    const authStable = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n'
      order by value::text collate "C"),''),'UTF8')),'hex') sha256 from (select case when id=$1 then
      to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value from auth.users u) x`, [VIEWER])).rows[0];
    const sessions = (await db.query('select count(*)::int count from auth.sessions where user_id=$1', [VIEWER])).rows[0].count;
    const hide = (await db.query('select * from public.profile_hides where viewer_id=$1 and hidden_user_id=$2', [VIEWER, HIDDEN])).rows[0] ?? null;
    const report = (await db.query('select * from public.reports where id=$1', [REPORT])).rows[0];
    assert.equal(report?.target_id, HIDDEN); assert.equal(report.target_type, 'profile');
    const hideAudit = (await db.query("select * from public.admin_actions where target_type='profile_hide' order by created_at")).rows;
    const otherHides = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n'
      order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from public.profile_hides t where not(viewer_id=$1 and hidden_user_id=$2)`, [VIEWER, HIDDEN])).rows[0];
    const policies = (await db.query("select tablename,policyname,cmd,roles,qual,with_check from pg_policies where schemaname='public' and tablename in ('profile_hides','post_hides') order by tablename,policyname")).rows;
    const hideTriggers = (await db.query("select tgname,pg_get_triggerdef(oid) definition,pg_get_functiondef(tgfoid) function from pg_trigger where tgrelid in ('public.profile_hides'::regclass,'public.post_hides'::regclass) and not tgisinternal order by tgname")).rows;
    return JSON.parse(JSON.stringify({ ...state, authStable, sessions, hidden, hide, report, hideAudit, otherHides, policies, hideTriggers }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

function unchanged(before, after, allowed = [], normalSignIn = false) {
  assert.deepEqual(Object.keys(after.tables), Object.keys(before.tables));
  for (const [table, fingerprint] of Object.entries(before.tables))
    if (!allowed.includes(table) && !(normalSignIn && table === 'auth.users')) assert.deepEqual(after.tables[table], fingerprint, table);
  for (const key of ['block', 'members', 'admins', 'audit', 'otherBlocks', 'triggers', 'authStable', 'hidden', 'report', 'otherHides', 'policies', 'hideTriggers'])
    assert.deepEqual(after[key], before[key], key);
  assert.equal(after.sessions, 0);
  for (const key of ['receipts', 'hideAudit']) assert.deepEqual(after[key].slice(0, before[key].length), before[key]);
}

async function create() {
  assert.equal(fs.existsSync(path.join(OUT, 'create-attempt.json')), false, 'Reconcile an uncertain attempt; never retry it automatically');
  const before = await snapshot(); unchanged(read('report-cancel.json'), before);
  assert.equal(before.hide, null); assert.equal(before.tables['public.profile_hides'].count, 0);
  const input = { viewer_id: VIEWER, hidden_user_id: HIDDEN, deleted_at: new Date().toISOString() };
  save('create-attempt.json', { taskId: 'C03', at: new Date().toISOString(), before, input });
  const credentials = fixture(), anon = new Entry('kurdlove-supabase-anon', PROJECT).getPassword();
  let token;
  async function request(route, body, method = 'POST') {
    assert.ok(['/auth/v1/token?grant_type=password', '/auth/v1/user', '/auth/v1/logout?scope=local', '/rest/v1/profile_hides?select=viewer_id,hidden_user_id,deleted_at'].includes(route));
    const result = await fetch(`https://${PROJECT}.supabase.co${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: anon, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: result.status, body: await result.json().catch(() => null) };
  }
  try {
    let password = new Entry(credentials.keyringService, credentials.keyringAccount).getPassword();
    assert.ok(password && anon);
    const auth = await request('/auth/v1/token?grant_type=password', { email: credentials.email, password }); password = undefined;
    token = auth.body?.access_token;
    assert.equal(auth.status, 200); assert.equal(auth.body?.user?.id, VIEWER); assert.ok(token);
    const verified = await request('/auth/v1/user', undefined, 'GET');
    assert.equal(verified.status, 200); assert.equal(verified.body?.id, VIEWER);
    const created = await request('/rest/v1/profile_hides?select=viewer_id,hidden_user_id,deleted_at', input);
    assert.equal(created.status, 201); assert.equal(created.body.length, 1);
    assert.equal(created.body[0].viewer_id, VIEWER); assert.equal(created.body[0].hidden_user_id, HIDDEN);
    assert.equal(Date.parse(created.body[0].deleted_at), Date.parse(input.deleted_at));
  } finally {
    if (token) { const logout = await request('/auth/v1/logout?scope=local'); token = undefined; assert.equal(logout.status, 204); }
  }
  const after = await snapshot(); unchanged(before, after, ['public.profile_hides'], true);
  assert.equal(after.tables['public.profile_hides'].count, 1); assert.ok(after.hide.deleted_at);
  assert.deepEqual(after.hideAudit, before.hideAudit); assert.deepEqual(after.receipts, before.receipts);
  save('created.json', { status: 'PASS_MEMBER_CREATED_INACTIVE_PROFILE_HIDE', normalAuth: { signIn: 200, getUser: 200, insert: 201, logout: 204 }, ...after });
  console.log('PASS: one inactive hide created by its existing ordinary member; no profile/admin/audit changes; session closed.');
}

async function main() {
  const mode = process.argv[2]; assert.equal(process.argv.length, 3);
  assert.ok(['before', 'report-cancel', 'create', 'hide-cancel', 'approval-held', 'approved-baseline', 'restore-rejected', 'after-restore', 'after-deactivate', 'self-test'].includes(mode));
  if (mode === 'self-test') {
    const good = { user_id: HIDDEN, role: 'member', status: 'active', deleted_at: null, profile_visibility: 'none', is_internal_test_account: true };
    validateHidden(good);
    for (const patch of [{ user_id: VIEWER }, { role: 'admin' }, { status: 'suspended' }, { deleted_at: '2026-10-20' }, { profile_visibility: 'public' }, { is_internal_test_account: false }])
      assert.throws(() => validateHidden({ ...good, ...patch }));
    console.log('7 fixed hidden-target boundary checks PASS; no network.'); return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === 'create') return create();
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Preserve previous evidence');
  const current = await snapshot();
  if (mode === 'before') {
    const prior = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/c03-safety-queue-2026-10-20/hosted/after-view.json'), 'utf8'));
    assert.deepEqual(current.tables, prior.tables); assert.equal(current.hide, null); assert.equal(current.sessions, 0);
    assert.equal(current.tables['public.admin_actions'].count, 23); assert.equal(current.receipts.length, 6);
  } else {
    const priorName = { 'report-cancel': 'before.json', 'hide-cancel': 'created.json', 'approval-held': 'hide-cancel.json', 'approved-baseline': 'approval-held.json', 'restore-rejected': 'approved-baseline.json', 'after-restore': 'approved-baseline.json', 'after-deactivate': 'after-restore.json' }[mode];
    const previous = read(priorName), mutating = mode.startsWith('after-');
    unchanged(previous, current, mutating ? ['public.profile_hides', 'public.admin_actions', 'c03_moderation.receipts'] : []);
    if (!mutating) assert.deepEqual(current.hide, previous.hide);
    else {
      const restored = mode === 'after-restore';
      if (restored) assert.equal(current.hide.deleted_at, null);
      else assert.ok(Date.parse(current.hide.deleted_at) > Date.parse(previous.at));
      for (const key of ['viewer_id', 'hidden_user_id', 'created_at']) assert.equal(current.hide[key], previous.hide[key]);
      assert.equal(current.tables['public.profile_hides'].count, 1);
      assert.equal(current.tables['public.admin_actions'].count, previous.tables['public.admin_actions'].count + 1);
      assert.equal(current.receipts.length, previous.receipts.length + 1); assert.equal(current.hideAudit.length, previous.hideAudit.length + 1);
      const audit = current.hideAudit.at(-1), receipt = current.receipts.at(-1);
      assert.equal(audit.admin_id, current.admins[0].user_id); assert.equal(audit.action, 'admin_update_safety_data');
      assert.equal(audit.target_id, VIEWER); assert.equal(audit.metadata.viewer_id, VIEWER); assert.equal(audit.metadata.hidden_user_id, HIDDEN);
      assert.equal(audit.metadata.safety_action, restored ? 'restore_profile_hide' : 'deactivate_profile_hide');
      assert.equal(receipt.actor_id, current.admins[0].user_id); assert.equal(receipt.receipt.operation, 'safety');
      assert.deepEqual(receipt.receipt.result, { updated: true });
    }
  }
  save(`${mode}.json`, { status: 'PASS', ...current });
  console.log(JSON.stringify({ mode, status: 'PASS', tables: Object.keys(current.tables).length, hideActive: current.hide ? current.hide.deleted_at === null : null,
    audit: current.tables['public.admin_actions'].count, receipts: current.receipts.length, admins: current.admins.length }));
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_PROFILE_HIDE_STOPPED_RECONCILE_BEFORE_RETRY'); process.exitCode = 1; });
