const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { PURPOSE, hidden, validateRun, validatePreflight, validateFixture, validateObject, validateRequest } = require('./a06-stage-attachment-check.cjs');
const runId = crypto.randomUUID(), id = crypto.randomUUID(), rowId = crypto.randomUUID();
const name = `${id}/a06-${runId}/evidence.png`;
const fixture = { id, email: `a06-attachment-sender-${runId}@qa.invalid`, token: 'ordinary', files: [{ bucket: 'reports-media', name }] };
const scope = { runId, fixtures: [fixture], ids: new Set([id, rowId]), anon: 'anon', service: 'service' };
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
test('only explicit staging disposable-fixture invocation is allowed', () => {
  assert.doesNotThrow(() => validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.equal(validateRun(env, ['--disposable-fixtures', '--confirm-cleanup', '--after-activation']), true);
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, { SUPABASE_TARGET_CONFIRM: '' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }])
    assert.throws(() => validateRun({ ...env, ...patch }, ['--disposable-fixtures', '--confirm-cleanup']));
  for (const args of [[], ['--apply'], ['--disposable-fixtures']]) assert.throws(() => validateRun(env, args));
});

test('postactivation probe cannot run against stale, changed or mismatched deployment', () => {
  const baseline = require('../docs/verification/a06-attachments-2026-09-28/before.json');
  assert.doesNotThrow(() => validatePreflight(baseline, [], false));
  assert.throws(() => validatePreflight(baseline, [], true));
  assert.throws(() => validatePreflight({ ...baseline, versions: [] }, [], false));
  assert.throws(() => validatePreflight(baseline, [{ version: 'other' }], false));
});

test('denied reads/updates accept permission denial or zero rows, never data or server failure', () => {
  for (const reply of [{ status: 403 }, { status: 200, data: [] }]) assert.equal(hidden(reply), true);
  for (const reply of [{ status: 500 }, { status: 200, data: [{}] }, { status: 200, data: null }, { status: 503, data: [] }]) assert.equal(hidden(reply), false);
});
test('cleanup refuses existing identities, other runs and administrators', () => {
  const row = { id, email: fixture.email, purpose: PURPOSE, run_id: runId, role: 'member' };
  assert.doesNotThrow(() => validateFixture(row, fixture, runId));
  for (const patch of [{ id: crypto.randomUUID() }, { email: 'existing@example.com' }, { purpose: 'other' }, { run_id: crypto.randomUUID() }, { role: 'super_admin' }])
    assert.throws(() => validateFixture({ ...row, ...patch }, fixture, runId));
});
test('storage paths need exact bucket/file registry and reject traversal/prefixes', () => {
  assert.equal(validateObject('reports-media', name, scope), fixture);
  for (const value of [`${id}/`, name.replace('evidence', '../evidence'), name.replace(runId, crypto.randomUUID())])
    assert.throws(() => validateObject('reports-media', value, { ...scope, fixtures: [{ ...fixture, files: [{ bucket: 'reports-media', name: value }] }] }));
  assert.throws(() => validateObject('profile-photos', name, scope));
  assert.throws(() => validateObject('message-media', name, scope));
});
test('service role cannot send, read tables, upload or execute workers', () => {
  for (const route of ['/rest/v1/media_assets', '/rest/v1/rpc/send_message_idempotent', '/functions/v1/process-media-deletions', `/storage/v1/object/reports-media/${name}`])
    assert.throws(() => validateRequest(route, { method: 'POST', token: 'service', body: {} }, scope));
});
test('service cleanup only uses revalidated fixture identities and exact files', () => {
  const options = { method: 'DELETE', token: 'service', body: { prefixes: [name] } };
  assert.throws(() => validateRequest('/storage/v1/object/reports-media', options, scope));
  const valid = { ...scope, fixtures: [{ ...fixture, cleanupValidated: true }] };
  assert.doesNotThrow(() => validateRequest('/storage/v1/object/reports-media', options, valid));
  assert.throws(() => validateRequest('/storage/v1/object/reports-media', { ...options, body: { prefixes: [`${id}/`] } }, valid));
  assert.throws(() => validateRequest(`/auth/v1/admin/users/${crypto.randomUUID()}`, options, valid));
});
test('ordinary calls cannot escape target, alter unrelated records or impersonate uploads', () => {
  for (const route of ['//example.com/', 'https://example.com/', '/rest/v1/profiles', '/rest/v1/rpc/admin_update_user_status', '/rest/v1/messages'])
    assert.throws(() => validateRequest(route, { method: 'GET', token: 'ordinary' }, scope));
  assert.doesNotThrow(() => validateRequest(`/rest/v1/messages?id=eq.${rowId}&select=*`, { method: 'GET', token: 'ordinary' }, scope));
  assert.throws(() => validateRequest(`/rest/v1/messages?id=eq.${crypto.randomUUID()}`, { method: 'PATCH', token: 'ordinary' }, scope));
  assert.throws(() => validateRequest(`/storage/v1/object/reports-media/${name}`, { method: 'POST', token: 'anon' }, scope));
});
test('fixture creation and RPC mutation IDs are bounded', () => {
  const body = { email: fixture.email, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } };
  assert.doesNotThrow(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: 'service', body }, scope));
  assert.throws(() => validateRequest('/auth/v1/admin/users', { method: 'POST', token: 'service', body: { ...body, email: 'real@example.com' } }, scope));
  assert.doesNotThrow(() => validateRequest('/rest/v1/rpc/send_message_idempotent', { method: 'POST', token: 'ordinary', body: { target_user_id: id, message_client_id: rowId } }, scope));
  assert.throws(() => validateRequest('/rest/v1/rpc/send_message_idempotent', { method: 'POST', token: 'ordinary', body: { target_user_id: crypto.randomUUID(), message_client_id: rowId } }, scope));
});
test('live probe contains no schema/flag/worker mutation and independently checks residue', () => {
  const source = fs.readFileSync(require.resolve('./a06-stage-attachment-check.cjs'), 'utf8');
  assert.doesNotMatch(source, /(?:create|alter|drop) (?:policy|function|table|trigger)|update public\.feature_flags|\/functions\/v1\//i);
  assert.match(source, /members\.every\(\(row\) => ids\.includes\(row\.user_id\)\)/);
  assert.match(source, /Object\.values\(residue\)\.every\(\(value\) => value === 0\)/);
});
test('candidate probe only permits rollback and never records a migration', () => {
  const rollback = require('./a06-attachment-rollback-check.cjs');
  assert.doesNotThrow(() => rollback.validateRun(env, ['--rollback-only']));
  for (const args of [[], ['--apply'], ['--rollback-only', '--commit']]) assert.throws(() => rollback.validateRun(env, args));
  const source = fs.readFileSync(require.resolve('./a06-attachment-rollback-check.cjs'), 'utf8');
  assert.match(source, /await db\.query\('rollback'\)/);
  assert.doesNotMatch(source, /\.query\(['"`]commit\b|insert into supabase_migrations/i);
});
test('SQL candidate adds restrictive boundaries without disabling security or feature gates', () => {
  const { FILE } = require('./a06-attachment-rollback-check.cjs');
  const sql = fs.readFileSync(FILE, 'utf8');
  assert.equal((sql.match(/as restrictive for select to anon, authenticated/g) || []).length, 2);
  assert.match(sql, /before insert or update of sender_id, media_asset_id, media_uri, deleted_at on public\.messages/);
  assert.match(sql, /before insert or update of message_id, media_asset_id, storage_path, media_url, deleted_at/);
  assert.match(sql, /asset\.owner_id::text = \(storage\.foldername\(storage\.objects\.name\)\)\[1\]/);
  assert.match(sql, /message\.media_asset_id = asset\.id/);
  assert.doesNotMatch(sql, /disable row level security|grant .* all|update (?:public\.)?(?:profiles|feature_flags)|update storage\.buckets/i);
});
test('consent fixture recovery requires exact completed runs and staging', () => {
  const { RUNS, validateRecovery } = require('./a06-attachment-cleanup-check.cjs');
  const reports = RUNS.map((runId) => ({ runId, projectRef: STAGING_REF,
    fixtures: ['sender','recipient','outsider'].map((label) => ({ label, id: crypto.randomUUID() })),
    cleanup: Array.from({ length: 3 }, () => ({ status: 'PASS' })) }));
  assert.doesNotThrow(() => validateRecovery(env, ['--confirmed-fixture-residue'], reports));
  assert.throws(() => validateRecovery(env, [], reports));
  assert.throws(() => validateRecovery({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--confirmed-fixture-residue'], reports));
  assert.throws(() => validateRecovery(env, ['--confirmed-fixture-residue'], [{ ...reports[0], runId: crypto.randomUUID() }, reports[1]]));
  assert.throws(() => validateRecovery(env, ['--confirmed-fixture-residue'], [{ ...reports[0], cleanup: [] }, reports[1]]));
});
