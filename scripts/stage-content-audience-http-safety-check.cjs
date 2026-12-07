const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { validateRun, validateFixture, validateRequest, PURPOSE, ORIGIN } = require('./a06-stage-content-audience-check.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const runId = id(1), f = { id: id(2), email: `a06-audience-owner-${runId}@qa.invalid`, token: 'fixture-token' };
const s = { runId, fixtures: [f], reports: new Set([id(4)]), rows: new Map([['posts', new Set([id(3)])]]), anon: 'anon-token', service: 'service-token' };
const body = { id: id(4), reporter_id: f.id, target_type: 'post', target_id: id(3), reason: 'Fixture' };
const request = (route, method = 'GET', token = f.token, b) => validateRequest(route, { method, token, body: b }, s);
test('Explicit staging and cleanup required', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']);
  for (const args of [[], ['--disposable-fixtures'], ['--apply']]) assert.throws(() => validateRun(env, args));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) assert.throws(() => validateRun({ ...env, ...patch }, ['--disposable-fixtures', '--confirm-cleanup']));
});
test('Cleanup requires exact ordinary run identity', () => {
  const row = { ...f, purpose: PURPOSE, run_id: runId, role: 'member' }; validateFixture(row, f, runId);
  for (const patch of [{ id: id(9) }, { email: 'existing@example.com' }, { purpose: 'other' }, { run_id: id(9) }, { role: 'admin' }]) assert.throws(() => validateFixture({ ...row, ...patch }, f, runId));
});
test('Service token only creates exact fixtures or deletes validated fixtures', () => {
  const b = { email: f.email, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId, display_name: 'A06 audience fixture' } };
  request('/auth/v1/admin/users', 'POST', s.service, b);
  for (const patch of [{ app_metadata: { role: 'admin' } }, { role: 'admin' }, { email: 'real@example.com' }]) assert.throws(() => request('/auth/v1/admin/users', 'POST', s.service, { ...b, ...patch }));
  assert.throws(() => request('/auth/v1/admin/users/' + f.id, 'DELETE', s.service));
  validateRequest('/auth/v1/admin/users/' + f.id, { method: 'DELETE', token: s.service }, { ...s, fixtures: [{ ...f, cleanupValidated: true }] });
  assert.throws(() => request('/rest/v1/reports', 'POST', s.service, body));
});
test('HTTP reads are exact fixture IDs, not bulk or additional filters', () => {
  request('/rest/v1/posts?id=eq.' + id(3) + '&select=id,body');
  request('/rest/v1/reports?id=eq.' + id(4) + '&select=id');
  for (const route of ['/rest/v1/posts', '/rest/v1/posts?id=eq.' + id(9) + '&select=id', '/rest/v1/profiles?id=eq.' + f.id + '&select=id',
    '/rest/v1/posts?id=eq.' + id(3) + '&id=neq.' + id(3) + '&select=id', '/rest/v1/posts?id=eq.' + id(3) + '&or=(id.not.is.null)&select=id',
    '/rest/v1/posts?id=eq.' + id(3) + '&select=*', 'https://example.com/rest/v1/posts', '//example.com/rest/v1/posts']) assert.throws(() => request(route));
  assert.throws(() => request('/rest/v1/posts?id=eq.' + id(3) + '&select=id', 'GET', 'unknown'));
  assert.equal(ORIGIN, `https://${STAGING_REF}.supabase.co`);
});
test('Writes only submit fixture reports without internal fields or foreign links', () => {
  request('/rest/v1/reports', 'POST', f.token, body);
  for (const patch of [{ reporter_id: id(9) }, { target_id: id(9) }, { target_type: 'event' }, { target_user_id: id(9) },
    { id: id(9) }, { resolved_by: id(9) }, { evidence_media_asset_ids: [id(9)] }]) assert.throws(() => request('/rest/v1/reports', 'POST', f.token, { ...body, ...patch }));
  for (const method of ['PATCH', 'DELETE']) assert.throws(() => request('/rest/v1/posts?id=eq.' + id(3) + '&select=id', method, f.token, { body: 'changed' }));
});
test('Cleanup is verified and existing state independently compared', () => {
  const source = fs.readFileSync(require.resolve('./a06-stage-content-audience-check.cjs'), 'utf8');
  assert.match(source, /validateFixture\(rows\[0\], f, s\.runId\)/);
  assert.match(source, /Object\.values\(residue\)\.every\(n => n === 0\)/);
  assert.match(source, /result\.afterFingerprint === result\.beforeFingerprint/);
  assert.match(source, /after = await readState\(observer\)/);
  assert.doesNotMatch(source, /update public\.(feature_flags|beta_synthetic_activity_settings|beta_synthetic_pool_settings)/i);
});
