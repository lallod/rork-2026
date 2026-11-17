const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { PURPOSE, validateRun, validateFixture, validatePath, validateRequest, validateSignedUrl } = require('./a06-stage-private-media-check.cjs');
const rollback = require('./a06-private-media-rollback-check.cjs');
const runId = crypto.randomUUID(), id = crypto.randomUUID();
const object = `${id}/v2/a06-${runId}/full.png`;
const fixture = { id, email: `a06-media-owner-${runId}@qa.invalid`, token: 'ordinary', paths: [object] };
const scope = { fixtures: [fixture], runId, anon: 'anon', service: 'service' };
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

test('restricted to explicit existing staging and disposable cleanup', () => {
  assert.doesNotThrow(() => validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.doesNotThrow(() => validateRun(env, ['--disposable-fixtures', '--confirm-cleanup', '--post-activation']));
  assert.throws(() => validateRun(env, ['--post-activation']));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_CONFIRM: '' }])
    assert.throws(() => validateRun({ ...env, ...patch }, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun(env, []));
});

test('cleanup validates current-run identity and refuses administrators', () => {
  const row = { id, email: fixture.email, purpose: PURPOSE, run_id: runId, role: 'member' };
  assert.doesNotThrow(() => validateFixture(row, fixture, runId));
  for (const patch of [{ id: crypto.randomUUID() }, { email: 'someone@example.com' }, { role: 'super_admin' },
    { purpose: 'other' }, { run_id: crypto.randomUUID() }]) assert.throws(() => validateFixture({ ...row, ...patch }, fixture, runId));
});

test('exact storage file scope rejects prefixes, traversal and other runs', () => {
  assert.doesNotThrow(() => validatePath(object, fixture, runId));
  const versionedName = object.replace('full.png', 'v2-original.png');
  assert.doesNotThrow(() => validatePath(versionedName, { ...fixture, paths: [versionedName] }, runId));
  for (const value of [id, `${id}/`, object.replace('/full.png', '/'), object.replace('full', '../full'), object.replace(runId, crypto.randomUUID())])
    assert.throws(() => validatePath(value, { ...fixture, paths: [value] }, runId));
});

test('service role cannot call resolver, table, worker or upload', () => {
  for (const route of ['/functions/v1/resolve-profile-media', '/functions/v1/process-media-deletions',
    '/rest/v1/rpc/resolve_profile_photo_media', '/rest/v1/media_variants', `/storage/v1/object/profile-photos/${object}`])
    assert.throws(() => validateRequest(route, { method: 'POST', token: 'service', body: {} }, scope));
});

test('storage cleanup needs freshly validated identity and exact file registry', () => {
  const route = '/storage/v1/object/profile-photos';
  const options = { method: 'DELETE', token: 'service', body: { prefixes: [object] } };
  assert.throws(() => validateRequest(route, options, scope));
  const valid = { ...scope, fixtures: [{ ...fixture, cleanupValidated: true }] };
  assert.doesNotThrow(() => validateRequest(route, options, valid));
  for (const value of [id, `${id}/v2/`, `${object}.other`])
    assert.throws(() => validateRequest(route, { ...options, body: { prefixes: [value] } }, valid));
});

test('creation and deletion only address registered test accounts', () => {
  const body = { email: fixture.email, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } };
  assert.doesNotThrow(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: 'service', body }, scope));
  assert.throws(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: 'service', body: { ...body, email: 'other@example.com' } }, scope));
  assert.throws(() => validateRequest(`/auth/v1/admin/users/${id}`, { method: 'DELETE', token: 'service' }, scope));
});

test('ordinary calls cannot escape origin or use unrelated RPCs', () => {
  for (const route of ['//example.com/', 'https://example.com/', '/rest/v1/rpc/admin_update_user_status'])
    assert.throws(() => validateRequest(route, { method: 'POST', token: 'ordinary', body: {} }, scope));
  assert.doesNotThrow(() => validateRequest(`/storage/v1/object/sign/profile-photos/${object}`, { method: 'POST', token: 'ordinary' }, scope));
  assert.throws(() => validateRequest(`/storage/v1/object/profile-photos/${object}`, { method: 'POST', token: 'anon' }, scope));
});

test('signed link checks enforce origin, exact object and bounded expiry', () => {
  const make = (claims) => `https://${STAGING_REF}.supabase.co/storage/v1/object/sign/profile-photos/${object}?token=e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
  const valid = make({ iat: 100, exp: 400 });
  assert.doesNotThrow(() => validateSignedUrl(valid, fixture, runId, object));
  for (const value of [make({ iat: 100, exp: 401 }), make({ exp: 400 }), valid.replace(STAGING_REF, 'other'), valid.replace('full.png', 'other.png')])
    assert.throws(() => validateSignedUrl(value, fixture, runId, object));
});

test('candidate database probe cannot request permanent application', () => {
  assert.doesNotThrow(() => rollback.validateRun(env, ['--rollback-only']));
  for (const args of [[], ['--apply'], ['--rollback-only', '--commit']])
    assert.throws(() => rollback.validateRun(env, args));
  assert.throws(() => rollback.validateRun({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--rollback-only']));
  const source = fs.readFileSync(path.join(__dirname, 'a06-private-media-rollback-check.cjs'), 'utf8');
  assert.match(source, /await db\.query\('rollback'\)/);
  assert.doesNotMatch(source, /\.query\(['"`]commit\b/i);
});

test('role probe never uses admin role and restores a failed savepoint', async () => {
  const statements = [];
  const db = { async query(sql) { statements.push(sql); return { rows: [{ role: 'authenticated', id, admin: false }] }; } };
  assert.equal(await rollback.ordinary(db, id, async () => 'done'), 'done');
  assert.ok(statements.includes('set local role authenticated') && statements.includes('reset role'));
  await assert.rejects(rollback.ordinary(db, id, async () => { throw Object.assign(new Error('expected'), { code: '42804' }); }), { code: '42804' });
  assert.ok(statements.includes('rollback to savepoint ordinary_probe'));
  await assert.rejects(rollback.ordinary(db, id, async () => true, 'service_role'));
});

test('candidate adds only a restrictive profile policy and a typed response', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/202609280001_private_profile_photo_access.sql'), 'utf8');
  assert.match(sql, /as restrictive for select to anon, authenticated/);
  assert.match(sql, /bucket_id <> 'profile-photos'\s+or public\.can_read_profile_storage_object\(name\)/);
  assert.match(sql, /\(case when approve then 'approved' else 'rejected' end\)::public\.photo_access_request_status/);
  assert.match(sql, /public\.profile_photo_access_level\(photo\.user_id, viewer_id\) = 'full'/);
  assert.doesNotMatch(sql, /(?:alter|update)\s+(?:table\s+)?(?:public\.)?(?:feature_flags|profiles|storage\.buckets)\b/i);
  assert.doesNotMatch(sql, /disable row level security|grant.*all.*authenticated/i);
});
