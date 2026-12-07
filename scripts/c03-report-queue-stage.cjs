const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { validateFixture } = require('./c03-member-access-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs/verification/c03-report-queue-2026-10-20');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const REPORTER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const TARGET = 'c3391678-4941-4cc0-98b0-22424d409c5f';
const REASON = 'C03 QA 2026-10-20 - controlled report queue test';
const DETAILS = 'Test-only record between existing hidden QA profiles. No allegation about a real person. Reject this report after cancellation verification; do not hide or change the target.';
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const output = (name, data) => fs.writeFileSync(path.join(DIR, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });

async function snapshot(db, id) {
  await db.query('begin isolation level repeatable read read only');
  try {
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const fixture = (await db.query(`select p.user_id,p.role,p.status,p.profile_visibility,p.deleted_at,p.is_synthetic_user,
      u.email,u.raw_user_meta_data,public.is_real_active_profile(p.user_id) eligible from public.profiles p
      join auth.users u on u.id=p.user_id where p.user_id=$1`, [REPORTER])).rows[0];
    const target = (await db.query(`select user_id,role,status,profile_visibility,is_internal_test_account,deleted_at,
      public.is_visible_moderation_target('profile',user_id) reportable from public.profiles where user_id=$1`, [TARGET])).rows[0];
    assert.equal(target?.is_internal_test_account, true, 'C03_ONLY_EXISTING_INTERNAL_QA_TARGET');
    assert.equal(target.profile_visibility, 'none', 'C03_TARGET_MUST_REMAIN_HIDDEN');
    assert.equal(target.role, 'member');
    assert.equal(target.status, 'active');
    assert.equal(target.deleted_at, null);
    assert.equal(target.reportable, true);
    assert.equal(fixture?.eligible, true, 'C03_ORDINARY_REPORTER_REQUIRED');
    const tables = (await db.query(`select format('%I.%I',n.nspname,c.relname) name from pg_class c
      join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','c03_moderation') and c.relkind='r' order by 1`)).rows;
    const data = {};
    for (const { name } of tables) {
      data[name] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
        string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${name} t`)).rows[0];
    }
    const report = (await db.query('select * from public.reports where id=$1', [id])).rows[0] ?? null;
    const audit = (await db.query("select * from public.admin_actions where target_type='report' and target_id=$1 order by created_at", [id])).rows;
    const events = (await db.query("select * from public.moderation_status_events where target_type='report' and target_id=$1 order by created_at", [id])).rows;
    const receipts = (await db.query("select actor_id,request_id,encode(request_hash,'hex') request_hash,receipt,created_at from c03_moderation.receipts order by created_at")).rows;
    const admins = (await db.query("select user_id from public.profiles where role in ('admin','super_admin')")).rows;
    const sessions = (await db.query('select count(*)::int n from auth.sessions where user_id=$1', [REPORTER])).rows[0].n;
    const auth = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n'
      order by value::text collate "C"),''),'UTF8')),'hex') sha256 from (select case when id=$1 then
      to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value from auth.users u) x`, [REPORTER])).rows[0];
    const mfa = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,
      E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from auth.mfa_factors t`)).rows[0];
    return { at: new Date().toISOString(), fixture, target, data, report, audit, events, receipts, admins, sessions, auth, mfa };
  } finally { await db.query('rollback'); }
}

function safe(state) {
  const { fixture, ...rest } = state;
  // Match the retained JSON receipt when comparing database timestamps later.
  return JSON.parse(JSON.stringify(rest));
}
function unchanged(before, after, allowed) {
  assert.deepEqual(Object.keys(after.data), Object.keys(before.data));
  for (const key of Object.keys(before.data)) if (!allowed.includes(key)) assert.deepEqual(after.data[key], before.data[key], key);
  for (const key of ['target', 'admins', 'auth', 'mfa']) assert.deepEqual(after[key], before[key], key);
  assert.equal(after.sessions, 0, 'C03_MEMBER_SESSION_MUST_BE_CLOSED');
}

async function main() {
  const [mode] = process.argv.slice(2);
  assert.equal(process.argv.length, 3);
  assert.ok(['create', 'after-cancel', 'after-resolution'].includes(mode));
  fs.mkdirSync(DIR, { recursive: true });
  const filename = mode === 'create' ? 'created.json' : `${mode}.json`;
  assert.equal(fs.existsSync(path.join(DIR, filename)), false, 'C03_EXISTING_RESULT_REQUIRES_RECONCILIATION');
  const db = connection();
  try {
    await db.connect();
    if (mode !== 'create') {
      const created = JSON.parse(fs.readFileSync(path.join(DIR, 'created.json'), 'utf8'));
      assert.equal(created.status, 'PASS_MEMBER_CREATED_QA_REPORT');
      const current = safe(await snapshot(db, created.id));
      if (mode === 'after-cancel') {
        unchanged(created.after, current, []);
        assert.deepEqual(current.report, created.after.report);
      } else {
        unchanged(created.after, current, ['public.reports', 'public.admin_actions', 'public.moderation_status_events', 'c03_moderation.receipts']);
        assert.equal(current.data['public.reports'].count, created.after.data['public.reports'].count);
        for (const table of ['public.admin_actions', 'public.moderation_status_events', 'c03_moderation.receipts'])
          assert.equal(current.data[table].count, created.after.data[table].count + 1, table);
        assert.equal(current.report.status, 'rejected');
        assert.equal(current.report.resolved_by, current.admins[0].user_id);
        assert.ok(current.report.resolved_at);
        for (const field of Object.keys(created.after.report))
          if (!['status', 'resolved_at', 'resolved_by', 'resolution_note'].includes(field))
            assert.deepEqual(current.report[field], created.after.report[field], field);
        assert.equal(current.audit.length, 1);
        assert.equal(current.audit[0].action, 'moderate_report');
        assert.equal(current.audit[0].admin_id, current.admins[0].user_id);
        assert.equal(current.audit[0].metadata.status, 'rejected');
        assert.equal(current.audit[0].metadata.moderatedTarget, null);
        assert.equal(current.events.length, 1);
        assert.equal(current.events[0].previous_status, 'pending');
        assert.equal(current.events[0].next_status, 'rejected');
        const added = current.receipts.filter(r => !created.after.receipts.some(old => old.request_id === r.request_id));
        assert.equal(added.length, 1);
        assert.equal(added[0].actor_id, current.admins[0].user_id);
        assert.equal(added[0].receipt.operation, 'report');
        assert.deepEqual(added[0].receipt.result, { moderated: true, moderatedTarget: null });
        for (const previous of created.after.receipts)
          assert.deepEqual(current.receipts.find(row => row.request_id === previous.request_id), previous);
        const command = { reportId: created.id, status: 'rejected', resolutionNote: current.report.resolution_note };
        const expected = (await db.query("select encode(sha256(convert_to(jsonb_build_object('operation','report','command',$1::jsonb,'expectedVersion',$2::text)::text,'UTF8')),'hex') hash",
          [JSON.stringify(command), added[0].receipt.expectedVersion])).rows[0].hash;
        assert.equal(added[0].request_hash, expected, 'C03_RECEIPT_MUST_BIND_THIS_REPORT_COMMAND');
      }
      output(filename, { taskId: 'C03', status: 'PASS', mode, id: created.id, ...current });
      console.log(JSON.stringify({ status: 'PASS', mode, id: created.id, reportStatus: current.report.status, audit: current.audit.length, events: current.events.length }));
      return;
    }
    assert.equal(fs.existsSync(path.join(DIR, 'attempt.json')), false, 'C03_UNCERTAIN_ATTEMPT_MUST_NOT_RETRY');
    const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/c05-publication-fixture-private-20261011.json'), 'utf8'));
    const id = crypto.randomUUID();
    const before = await snapshot(db, id);
    validateFixture(fixture, before.fixture);
    assert.equal(before.admins.length, 1);
    assert.equal(before.sessions, 0);
    assert.equal(before.data['public.reports'].count, 0, 'C03_TEST_EXPECTS_EMPTY_REPORT_QUEUE');
    output('attempt.json', { taskId: 'C03', id, target: PROJECT, reason: REASON, before: safe(before), at: new Date().toISOString() });
    const anon = new Entry('kurdlove-supabase-anon', PROJECT).getPassword();
    let token;
    const receipt = { taskId: 'C03', id, status: 'STARTED', sourceSha256: digest(fs.readFileSync(__filename)) };
    async function request(route, body, method = 'POST') {
      const response = await fetch(`https://${PROJECT}.supabase.co${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { apikey: anon, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json().catch(() => null) };
    }
    try {
      let password = new Entry(fixture.keyringService, fixture.keyringAccount).getPassword();
      const auth = await request('/auth/v1/token?grant_type=password', { email: fixture.email, password });
      password = undefined;
      token = auth.body?.access_token;
      assert.equal(auth.status, 200);
      assert.equal(auth.body?.user?.id, REPORTER);
      assert.ok(token);
      const verified = await request('/auth/v1/user', undefined, 'GET');
      assert.equal(verified.status, 200);
      assert.equal(verified.body?.id, REPORTER);
      const result = await request('/rest/v1/reports?select=id,status', { id, reporter_id: REPORTER, target_type: 'profile', target_id: TARGET,
        target_user_id: TARGET, category: 'other', reason: REASON, details: DETAILS, severity: 'low', evidence_media_asset_ids: [] });
      receipt.creationHttpStatus = result.status;
      assert.equal(result.status, 201, 'C03_NORMAL_MEMBER_REPORT_CREATION_FAILED');
      assert.deepEqual(result.body, [{ id, status: 'pending' }]);
    } finally {
      if (token) {
        const logout = await request('/auth/v1/logout?scope=local');
        token = undefined;
        receipt.logoutHttpStatus = logout.status;
        assert.equal(logout.status, 204);
      }
    }
    const after = await snapshot(db, id);
    validateFixture(fixture, after.fixture);
    unchanged(before, after, ['public.reports']);
    assert.equal(after.data['public.reports'].count, 1);
    assert.equal(after.report?.reason, REASON);
    assert.equal(after.report?.status, 'pending');
    receipt.after = safe(after);
    receipt.status = 'PASS_MEMBER_CREATED_QA_REPORT';
    output(filename, receipt);
    console.log(JSON.stringify({ status: receipt.status, id, creation: receipt.creationHttpStatus, logout: receipt.logoutHttpStatus }));
  } finally { await db.end(); }
}

main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_REPORT_TEST_STOPPED_RECONCILE_BEFORE_RETRY'); process.exitCode = 1; });
