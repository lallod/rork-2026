const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OWNER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const PROJECT = 'jajzwkfwuoxkvisvznet';
const ORIGIN = `https://${PROJECT}.supabase.co`;
const OUT = path.join(ROOT, 'docs/verification/c03-member-access-2026-10-20/result.json');
const EDGES = ['admin-update-user-status', 'admin-auth-user-action', 'admin-moderate-content',
  'moderate-report', 'admin-update-safety-data'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function validateFixture(fixture, row) {
  assert.equal(fixture.project, PROJECT, 'C03_FIXTURE_PROJECT');
  assert.equal(fixture.owner, OWNER, 'C03_FIXTURE_OWNER');
  assert.equal(fixture.purpose, 'c05_publication_fixture', 'C03_FIXTURE_PURPOSE');
  assert.equal(fixture.keyringService, 'kurdlove-c05-publication-fixture', 'C03_FIXTURE_KEYRING');
  assert.equal(row?.user_id, OWNER, 'C03_EXISTING_MEMBER_REQUIRED');
  assert.equal(row.email, fixture.email, 'C03_FIXTURE_EMAIL');
  assert.equal(row.role, 'member', 'C03_NO_PRIVILEGED_TEST_ACCOUNT');
  assert.equal(row.status, 'active', 'C03_ACTIVE_MEMBER_REQUIRED');
  assert.equal(row.profile_visibility, 'none', 'C03_HIDDEN_FIXTURE_REQUIRED');
  assert.equal(row.deleted_at, null, 'C03_FIXTURE_DELETED');
  assert.equal(row.is_synthetic_user, false, 'C03_REAL_AUTH_FIXTURE_REQUIRED');
  assert.equal(row.raw_user_meta_data.purpose, fixture.purpose, 'C03_PURPOSE_MARKER');
  assert.equal(row.raw_user_meta_data.run_id, fixture.run, 'C03_RUN_MARKER');
}

async function snapshot(db) {
  await db.query('begin isolation level repeatable read read only');
  try {
    const target = (await db.query('select project_ref,environment from c01_integration_assurance.target')).rows;
    assert.deepEqual(target, [{ project_ref: PROJECT, environment: 'staging' }], 'C03_STAGING_MARKER');
    const fixture = (await db.query(`select p.user_id,p.role,p.status,p.profile_visibility,p.deleted_at,
      p.is_synthetic_user,u.email,u.raw_user_meta_data from public.profiles p join auth.users u
      on u.id=p.user_id where p.user_id=$1`, [OWNER])).rows[0];
    const tables = (await db.query(`select format('%I.%I',n.nspname,c.relname) name from pg_class c
      join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','c03_moderation')
      and c.relkind='r' order by 1`)).rows;
    const data = {};
    for (const { name } of tables) {
      data[name] = (await db.query(`select count(*)::int count,
        encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n'
        order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${name} t`)).rows[0];
    }
    const auth = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n' order by value::text collate "C"),''),'UTF8')),'hex') sha256
      from (select case when id=$1 then to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value
      from auth.users u) x`, [OWNER])).rows[0];
    const sessions = (await db.query('select count(*)::int n from auth.sessions where user_id=$1', [OWNER])).rows[0].n;
    const admins = (await db.query("select count(*)::int n from public.profiles where role in ('admin','super_admin')")).rows[0].n;
    const mfa = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n'
      order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from auth.mfa_factors t`)).rows[0];
    return { at: new Date().toISOString(), fixture, data, auth, sessions, admins, mfa };
  } finally {
    await db.query('rollback');
  }
}

function publicSnapshot(state) {
  const { fixture, ...safe } = state;
  return safe;
}

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--existing-member-only'], 'C03_EXPLICIT_MODE_REQUIRED');
  assert.deepEqual(TARGET, { projectRef: PROJECT, environment: 'staging' });
  assert.equal(fs.existsSync(OUT), false, 'C03_RECONCILE_EXISTING_RECEIPT_BEFORE_RETRY');
  const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/c05-publication-fixture-private-20261011.json'), 'utf8'));
  const report = { schemaVersion: 1, taskId: 'C03', date: '2026-10-20', target: TARGET,
    status: 'STARTED', fixtureId: OWNER, checks: [], boundaries: [
      'Existing ordinary hidden fixture only; no account creation, role change, impersonation or browser-session copying.',
      'Five Edge requests have empty bodies; role assignment uses null target/role. No executable account/content mutation is supplied.',
      'Normal Auth password sign-in and local logout are expected Auth lifecycle activity, not read-only operations.',
      'No browser member UI, expired/revoked administrator role, two-tab conflict, lost-response retry or positive moderation acceptance is claimed.',
      'Only the fixture last_sign_in_at and updated_at are excluded from the auth.users stable hash; all other Auth user fields and MFA factors are compared.',
    ] };
  const db = connection();
  let token, anon, failure;
  async function request(route, body, method = 'POST') {
    assert.ok(route.startsWith('/auth/v1/') || route.startsWith('/functions/v1/') || route.startsWith('/rest/v1/'));
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: anon, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, payload: await response.json().catch(() => null) };
  }
  try {
    await db.connect();
    const before = await snapshot(db);
    validateFixture(fixture, before.fixture);
    assert.equal(before.admins, 1, 'C03_EXPECTS_ONE_ADMIN');
    assert.equal(before.sessions, 0, 'C03_EXISTING_FIXTURE_SESSION_STOP');
    report.before = publicSnapshot(before);
    anon = new Entry('kurdlove-supabase-anon', PROJECT).getPassword();
    let password = new Entry(fixture.keyringService, fixture.keyringAccount).getPassword();
    assert.ok(anon && password, 'C03_EXISTING_CREDENTIAL_REQUIRED');
    const signedIn = await request('/auth/v1/token?grant_type=password', { email: fixture.email, password });
    password = undefined;
    token = signedIn.payload?.access_token;
    assert.equal(signedIn.status, 200, 'C03_NORMAL_MEMBER_SIGNIN_FAILED');
    assert.equal(signedIn.payload?.user?.id, OWNER, 'C03_AUTH_OWNER_MISMATCH');
    assert.ok(token, 'C03_ACCESS_TOKEN_MISSING');
    const verified = await request('/auth/v1/user', undefined, 'GET');
    assert.equal(verified.status, 200, 'C03_AUTH_USER_CHECK_FAILED');
    assert.equal(verified.payload?.id, OWNER, 'C03_AUTH_USER_CHECK_MISMATCH');
    report.normalAuth = { signInStatus: 200, getUserStatus: 200, expectedExistingOwner: true };
    for (const endpoint of EDGES) {
      const result = await request(`/functions/v1/${endpoint}`, {});
      report.checks.push({ kind: 'edge', endpoint, expected: 403, actual: result.status,
        code: result.payload?.code ?? null, message: result.payload?.message ?? null, passed: result.status === 403 });
      assert.equal(result.status, 403, `C03_MEMBER_NOT_DENIED_${endpoint}`);
    }
    for (const [rpc, body] of [
      ['admin_profiles', { target_user_id: null, row_limit: 1 }],
      ['admin_assign_profile_role', { target_user_id: null, next_role: null, change_reason: 'C03 member denial only; no target' }],
    ]) {
      const result = await request(`/rest/v1/rpc/${rpc}`, body);
      report.checks.push({ kind: 'rpc', rpc, expected: 403, actual: result.status,
        code: result.payload?.code ?? null, passed: result.status === 403 && result.payload?.code === '42501' });
      assert.equal(result.status, 403, `C03_MEMBER_RPC_NOT_DENIED_${rpc}`);
      assert.equal(result.payload?.code, '42501', 'C03_EXPECTED_PERMISSION_DENIAL');
    }
    for (const table of ['admin_actions', 'admin_role_permissions']) {
      assert.ok(before.data[`public.${table}`]?.count > 0, 'C03_NONEMPTY_ADMIN_TABLE_REQUIRED');
      const result = await request(`/rest/v1/${table}?select=*&limit=1`, undefined, 'GET');
      report.checks.push({ kind: 'rls', table, actual: result.status, visibleRows: Array.isArray(result.payload) ? result.payload.length : null,
        passed: result.status === 200 && Array.isArray(result.payload) && result.payload.length === 0 });
      assert.equal(result.status, 200, 'C03_RLS_READ_FAILED');
      assert.deepEqual(result.payload, [], 'C03_ADMIN_ROWS_EXPOSED');
    }
  } catch (error) {
    failure = error;
    report.failure = error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_SCOPED_TEST_FAILED';
  } finally {
    if (token) {
      try {
        const result = await request('/auth/v1/logout?scope=local');
        report.logout = { scope: 'local', status: result.status };
        assert.equal(result.status, 204, 'C03_LOCAL_LOGOUT_FAILED');
      } catch { failure ||= Error('C03_LOCAL_LOGOUT_FAILED'); report.cleanupFailure = 'C03_LOCAL_LOGOUT_FAILED'; }
      token = undefined;
    }
    try {
      if (report.before) {
        const after = await snapshot(db);
        validateFixture(fixture, after.fixture);
        report.after = publicSnapshot(after);
        assert.deepEqual(after.data, report.before.data, 'C03_PUBLIC_OR_RECEIPT_CHANGE');
        assert.deepEqual(after.auth, report.before.auth, 'C03_UNEXPECTED_AUTH_USER_CHANGE');
        assert.deepEqual(after.mfa, report.before.mfa, 'C03_MFA_CHANGE');
        assert.equal(after.admins, 1, 'C03_ADMIN_COUNT_CHANGED');
        assert.equal(after.sessions, 0, 'C03_FIXTURE_SESSION_NOT_CLEANED');
        report.dataUnchanged = true;
      }
    } catch { failure ||= Error('C03_AFTERCHECK_FAILED'); report.aftercheckFailure = 'C03_AFTERCHECK_FAILED'; }
    await db.end().catch(() => {});
    report.status = failure ? 'FAILED_RECONCILE_BEFORE_RETRY' : 'PASS_EXISTING_MEMBER_DENIED';
    report.at = new Date().toISOString();
    report.sourceHashes = Object.fromEntries(['scripts/c03-member-access-stage.cjs', 'supabase/functions/_shared/supabase.ts',
      'supabase/functions/_shared/moderation.ts', ...EDGES.map(name => `supabase/functions/${name}/index.ts`)]
      .map(file => [file, hash(fs.readFileSync(path.join(ROOT, file)))]));
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ status: report.status, checks: report.checks, logout: report.logout,
      dataUnchanged: report.dataUnchanged ?? false, failure: report.failure, aftercheckFailure: report.aftercheckFailure,
      evidence: path.relative(ROOT, OUT).replaceAll('\\', '/') }, null, 2));
  }
  if (failure) process.exitCode = 1;
}

if (require.main === module) main().catch(() => { console.error('C03 preflight stopped; no credentials printed.'); process.exitCode = 1; });
module.exports = { validateFixture };
