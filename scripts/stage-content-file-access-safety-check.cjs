const test = require('node:test'), assert = require('node:assert/strict');
const { validateRequest, validateMutation, objectFor, PNG } = require('./a06-stage-content-file-access-check.cjs');
const { validateRun } = require('./a06-stage-reaction-values-check.cjs');
const { STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const id = '11111111-1111-4111-8111-111111111111', runId = '22222222-2222-4222-8222-222222222222';
const name = `${id}/a06-content-${runId}/post.png`;
function scope() { return { runId, anon: 'anon', service: 'service', fixtures: [{ id, token: 'member' }], files: [{ bucket: 'post-media', name, ownerId: id }], signedRoutes: new Set(), rowIds: { posts: new Set([id]) } }; }
test('Rejects production and absent cleanup confirmation before credentials', () => {
  assert.throws(() => validateRun({ SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF }, []));
});
test('Object reads/signing stay on exact run and account namespace', () => {
  const s = scope();
  validateRequest(`/storage/v1/object/authenticated/post-media/${name}`, { method: 'GET', token: 'member' }, s);
  validateRequest(`/storage/v1/object/authenticated/post-media/${name}?cacheNonce=${runId}-1`, { method: 'GET', token: 'member' }, s);
  assert.throws(() => validateRequest(`/storage/v1/object/authenticated/post-media/${name}?cacheNonce=foreign`, { method: 'GET', token: 'member' }, s));
  assert.throws(() => validateRequest(`/storage/v1/object/authenticated/post-media/${name}?cacheNonce=${runId}-1&download=1`, { method: 'GET', token: 'member' }, s));
  validateRequest(`/storage/v1/object/sign/post-media/${name}`, { method: 'POST', token: 'anon', body: { expiresIn: 60 } }, s);
  for (const route of [`https://foreign.invalid/storage/v1/object/authenticated/post-media/${name}`, `/storage/v1/object/authenticated/post-media/${name}x`, '/functions/v1/process-media-deletions', '/rest/v1/profiles'])
    assert.throws(() => validateRequest(route, { method: 'GET', token: 'member' }, s));
  assert.throws(() => objectFor('profile-photos', name, s));
});
test('Service token cannot probe reads, signs, or upload objects', () => {
  for (const method of ['GET', 'POST', 'PATCH']) assert.throws(() => validateRequest(`/storage/v1/object/sign/post-media/${name}`, { method, token: 'service', body: { expiresIn: 60 } }, scope()));
});
test('Cleanup requires verified ordinary fixture and exact file list', () => {
  const s = scope(), config = { method: 'DELETE', token: 'service', body: { prefixes: [name] } };
  assert.throws(() => validateRequest('/storage/v1/object/post-media', config, s));
  s.fixtures[0].cleanupValidated = true; validateRequest('/storage/v1/object/post-media', config, s);
  assert.throws(() => validateRequest('/storage/v1/object/post-media', { ...config, body: { prefixes: [id] } }, s));
});
test('Upload is owner-only and exact harmless PNG; TTL fixed', () => {
  const s = scope(), route = `/storage/v1/object/post-media/${name}`;
  validateRequest(route, { method: 'POST', token: 'member', raw: PNG }, s);
  assert.throws(() => validateRequest(route, { method: 'POST', token: 'anon', raw: PNG }, s));
  assert.throws(() => validateRequest(route, { method: 'POST', token: 'member', raw: Buffer.from('different') }, s));
  assert.throws(() => validateRequest(`/storage/v1/object/sign/post-media/${name}`, { method: 'POST', token: 'member', body: { expiresIn: 3600 } }, s));
});
test('Signed downloads must have been issued in this run', () => {
  const s = scope(), route = `/storage/v1/object/sign/post-media/${name}?token=fixture`;
  assert.throws(() => validateRequest(route, { method: 'GET', token: 'anon' }, s));
  s.signedRoutes.add(route); validateRequest(route, { method: 'GET', token: 'anon' }, s);
});
test('SQL mutations are limited to registered rows and state columns', () => {
  const s = scope(); validateMutation('posts', id, { status: 'pending' }, s);
  for (const [table, target, patch] of [['posts', runId, { status: 'pending' }], ['profiles', id, { role: 'admin' }], ['posts', id, { author_id: runId }], ['feature_flags', id, { enabled: true }]])
    assert.throws(() => validateMutation(table, target, patch, s));
});
