const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { PURPOSE, validateRun, validateFixture, validateRequest } = require('./a06-stage-identity-lock-check.cjs');
const runId = crypto.randomUUID(), id = crypto.randomUUID();
const f = { id, email: `a06-identity-owner-${runId}@qa.invalid`, token: 'ordinary-token' };
const s = { runId, fixtures: [f], anon: 'anon-token', service: 'service-token' };
const row = { id, email: f.email, purpose: PURPOSE, run_id: runId, role: 'member' };
const route = `/rest/v1/profiles?user_id=eq.${id}&select=user_id`;
const request = (r, method, body, token = f.token, state = s) => validateRequest(r, { method, token, body }, state);
test('Requires staging, confirmation, TLS and explicit cleanup', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']);
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) {
    assert.throws(() => validateRun({ ...env, ...patch }, ['--disposable-fixtures', '--confirm-cleanup']));
  }
  assert.throws(() => validateRun(env, ['--disposable-fixtures']));
});
test('Only exact disposable ordinary account may be touched', () => {
  validateFixture(row, f, runId);
  for (const patch of [{ role: 'admin' }, { role: 'super_admin' }, { purpose: 'other' }, { run_id: crypto.randomUUID() }, { email: 'real@example.com' }, { id: crypto.randomUUID() }]) {
    assert.throws(() => validateFixture({ ...row, ...patch }, f, runId));
  }
});
test('Service credential only creates labeled fixtures or cleans verified fixture', () => {
  const body = { email: f.email, password: 'test-only', email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId, display_name: 'Identity fixture' } };
  request('/auth/v1/admin/users', 'POST', body, s.service);
  for (const patch of [{ email: 'real@example.com' }, { app_metadata: { role: 'admin' } }, { user_metadata: {} }, { email_confirm: false }]) {
    assert.throws(() => request('/auth/v1/admin/users', 'POST', { ...body, ...patch }, s.service));
  }
  assert.throws(() => request(route, 'PATCH', { bio: 'service not allowed' }, s.service));
  assert.throws(() => request(`/auth/v1/admin/users/${id}`, 'DELETE', undefined, s.service));
  request(`/auth/v1/admin/users/${id}`, 'DELETE', undefined, s.service, { ...s, fixtures: [{ ...f, cleanupValidated: true }] });
  assert.throws(() => request(`/auth/v1/admin/users/${crypto.randomUUID()}`, 'DELETE', undefined, s.service, { ...s, fixtures: [{ ...f, cleanupValidated: true }] }));
});
test('Refuses other origins, unknown tokens and nonfixture login', () => {
  for (const r of ['https://example.com' + route, '//example.com' + route, '/auth/v1/admin/users']) assert.throws(() => request(r, 'GET'));
  assert.throws(() => request(route, 'GET', undefined, 'unknown-token'));
  request('/auth/v1/token?grant_type=password', 'POST', { email: f.email, password: 'test' }, s.anon);
  assert.throws(() => request('/auth/v1/token?grant_type=password', 'POST', { email: 'real@example.com', password: 'test' }, s.anon));
});
test('Profile mutation needs single exact fixture filter and narrow columns', () => {
  request(route, 'PATCH', { birthday: null, gender: 'male', status: 'incomplete', profile_completed_at: null });
  request(route, 'DELETE'); request(route, 'GET');
  for (const r of ['/rest/v1/profiles?select=user_id', route + '&or=(user_id.not.is.null)', route + '&user_id=not.is.null', route.replace(id, crypto.randomUUID()), route.replace('select=user_id', 'select=*')]) {
    assert.throws(() => request(r, 'PATCH', { bio: 'changed' }));
  }
  for (const body of [{ role: 'admin' }, { user_id: id }, { email: 'changed' }, {}]) assert.throws(() => request(route, 'PATCH', body));
});
test('Upsert only registered fixture and no arbitrary RPC permitted', () => {
  const r = '/rest/v1/profiles?on_conflict=user_id&select=user_id';
  request(r, 'POST', { user_id: id, gender: 'male' });
  for (const body of [{ user_id: crypto.randomUUID() }, { user_id: id, role: 'admin' }, [{ user_id: id }]]) assert.throws(() => request(r, 'POST', body));
  assert.throws(() => request(r + '&user_id=not.is.null', 'POST', { user_id: id }));
  request('/rest/v1/rpc/get_my_private_profile', 'POST', {});
  assert.throws(() => request('/rest/v1/rpc/get_my_private_profile', 'POST', { user_id: id }));
  assert.throws(() => request('/rest/v1/rpc/other_function', 'POST', {}));
});
