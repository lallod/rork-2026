const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { validateRun, validateFixture, validateRequest, setOrdinaryRole } = require('./a06-stage-chat-contract-check.cjs');

const runId = crypto.randomUUID(), id = crypto.randomUUID();
const fixture = { id, email: `a06-sender-${runId}@qa.invalid`, token: 'ordinary-session' };
const scope = { runId, fixtures: [fixture], anon: 'anon-key', service: 'service-key' };
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

test('live probe is stage-only and requires disposable cleanup confirmation', () => {
  assert.doesNotThrow(() => validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun(env, ['--disposable-fixtures']));
  assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_CONFIRM: '' }, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--disposable-fixtures', '--confirm-cleanup']));
});

test('cleanup revalidates the exact email, purpose, nonce, identity and non-admin role', () => {
  const row = { id, email: fixture.email, purpose: 'a06_chat_contract', run_id: runId, role: 'member' };
  assert.doesNotThrow(() => validateFixture(row, fixture, runId));
  for (const patch of [{ id: crypto.randomUUID() }, { email: 'someone@example.com' }, { purpose: 'other' },
    { run_id: crypto.randomUUID() }, { role: 'super_admin' }, { role: 'admin' }]) {
    assert.throws(() => validateFixture({ ...row, ...patch }, fixture, runId));
  }
});

test('service key cannot be used to run RPCs, workers or table operations', () => {
  for (const route of ['/rest/v1/rpc/send_beta_synthetic_profile_message_v2',
    '/functions/v1/process-account-deletions', '/rest/v1/beta_synthetic_profile_messages']) {
    assert.throws(() => validateRequest(route, { method: 'POST', token: scope.service, body: {} }, scope));
  }
});

test('service user creation is restricted to the current fixture registry', () => {
  const body = { email: fixture.email, email_confirm: true, user_metadata: { purpose: 'a06_chat_contract', run_id: runId } };
  assert.doesNotThrow(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: scope.service, body }, scope));
  assert.throws(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: scope.service, body: { ...body, email: 'other@example.com' } }, scope));
});

test('deletion requires fresh validated identity and cannot address another account', () => {
  assert.throws(() => validateRequest(`/auth/v1/admin/users/${id}`, { method: 'DELETE', token: scope.service }, scope));
  const validated = { ...scope, fixtures: [{ ...fixture, cleanupValidated: true }] };
  assert.doesNotThrow(() => validateRequest(`/auth/v1/admin/users/${id}`, { method: 'DELETE', token: scope.service }, validated));
  assert.throws(() => validateRequest(`/auth/v1/admin/users/${crypto.randomUUID()}`, { method: 'DELETE', token: scope.service }, validated));
});

test('ordinary-token calls cannot escape origin, call unrelated RPCs or become admin calls', () => {
  for (const route of ['https://example.com/rest/v1/rpc/beta_synthetic_profile_message_page', '//example.com/',
    '/rest/v1/rpc/admin_update_user_status', '/auth/v1/admin/users', '/rest/v1/profiles']) {
    assert.throws(() => validateRequest(route, { method: 'POST', token: fixture.token, body: {} }, scope));
  }
  assert.doesNotThrow(() => validateRequest('/rest/v1/rpc/beta_synthetic_profile_message_page', { method: 'POST', token: fixture.token, body: {} }, scope));
  assert.throws(() => validateRequest('/rest/v1/rpc/beta_synthetic_profile_message_page', { method: 'POST', token: 'unknown-session', body: {} }, scope));
});

test('race connections explicitly verify ordinary role, exact claims and absence of admin privilege', async () => {
  for (const admin of [false, true]) {
    const queries = [];
    const db = { async query(sql, values) {
      queries.push({ sql, values });
      return { rows: [{ role: 'authenticated', id, admin, pid: 1234 }] };
    } };
    if (admin) await assert.rejects(setOrdinaryRole(db, id));
    else assert.equal(await setOrdinaryRole(db, id), 1234);
    assert.ok(queries.some((entry) => entry.sql === 'set local role authenticated'));
    const claims = queries.find((entry) => entry.values);
    assert.deepEqual(JSON.parse(claims.values[0]), { role: 'authenticated', sub: id });
  }
});
