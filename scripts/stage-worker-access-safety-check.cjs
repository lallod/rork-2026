const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { TARGETS, BAD_SECRET, validateRequest, verifySources } = require('./a06-stage-worker-access-check.cjs');
const { validateRun } = require('./a06-stage-reaction-values-check.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const scope = { sourcesVerified: true, anon: 'anon', service: 'service', fixtures: [{ token: 'member' }] };
test('only confirmed staging and disposable cleanup mode', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  assert.doesNotThrow(() => validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--disposable-fixtures', '--confirm-cleanup']));
  assert.throws(() => validateRun(env, ['--apply']));
});
test('worker endpoints never receive service or arbitrary tokens', () => {
  for (const t of TARGETS) {
    const route = '/functions/v1/' + t.name, options = { method: 'POST', token: 'member', body: { limit: 1 } };
    for (const token of [null, 'a06-invalid-jwt', 'anon', 'member']) assert.doesNotThrow(() => validateRequest(route, { ...options, token }, scope));
    for (const token of ['service', 'admin-token', undefined]) assert.throws(() => validateRequest(route, { ...options, token }, scope));
    assert.throws(() => validateRequest(route, options, { ...scope, sourcesVerified: false }));
  }
});
test('only a known deliberately invalid short worker secret is permitted', () => {
  assert.ok(BAD_SECRET.length < 32);
  for (const t of TARGETS) {
    const route = '/functions/v1/' + t.name;
    const options = { method: 'POST', token: 'member', body: { limit: 1 }, badSecret: true, extraHeaders: { [t.header]: BAD_SECRET } };
    assert.doesNotThrow(() => validateRequest(route, options, scope));
    assert.throws(() => validateRequest(route, { ...options, extraHeaders: { [t.header]: 'x'.repeat(64) } }, scope));
    assert.throws(() => validateRequest(route, { ...options, extraHeaders: { Authorization: 'Bearer service' } }, scope));
  }
});
test('method, route, origin and body cannot broaden a probe', () => {
  const route = '/functions/v1/process-account-deletions', options = { method: 'POST', token: 'member', body: { limit: 1 } };
  for (const invalid of ['https://example.com' + route, '//example.com' + route, route + '?run=true', '/functions/v1/delete-account-soft'])
    assert.throws(() => validateRequest(invalid, options, scope));
  assert.throws(() => validateRequest(route, { ...options, method: 'DELETE' }, scope));
  assert.throws(() => validateRequest(route, { ...options, body: { limit: 50 } }, scope));
});
test('source gate accepts matching fixtures and rejects deployed source drift', () => {
  // Pure gate test; current local edits need deployment before a new live probe.
  const readMatchingFixture = (file, encoding) => {
    const normalized = file.replace(/\\/g, '/');
    return fs.readFileSync(normalized.slice(normalized.indexOf('supabase/functions/')), encoding);
  };
  assert.equal(verifySources(readMatchingFixture).length, 6);
  assert.throws(() => verifySources((file, encoding) => file.startsWith('tmp')
    ? Buffer.from('different deployed source') : readMatchingFixture(file, encoding)), /Deployed source drift/);
});
test('probe preserves read-only database and cleanup boundaries', () => {
  const source = fs.readFileSync(require.resolve('./a06-stage-worker-access-check.cjs'), 'utf8');
  assert.doesNotMatch(source, /default_transaction_read_only=off|cron\.schedule|functions deploy/);
  assert.match(source, /validateFixture\(rows\[0\], f, s\.runId\)/);
  assert.match(source, /result\.afterFingerprint === result\.beforeFingerprint/);
  assert.match(source, /current\.validateApplied\(before\.active/);
});
