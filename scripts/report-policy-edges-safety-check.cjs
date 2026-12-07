const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateRun, TABLES } = require('./a06-report-policy-edges-check.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');

test('Policy probe accepts only explicit staging rollback with verified TLS', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  validateRun(env, ['--rollback-only']);
  for (const args of [[], ['--apply'], ['--rollback-only', '--apply']]) assert.throws(() => validateRun(env, args));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' },
    { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) {
    assert.throws(() => validateRun({ ...env, ...patch }, ['--rollback-only']));
  }
});

test('Probe snapshots affected tables and verifies independent rollback', () => {
  assert.deepEqual(TABLES, ['posts', 'events', 'stories', 'profile_photos', 'profile_verifications', 'service_listings', 'reports', 'blocks']);
  const source = fs.readFileSync(require.resolve('./a06-report-policy-edges-check.cjs'), 'utf8');
  assert.match(source, /before = await snapshot\(db\)/);
  assert.match(source, /after = await snapshot\(observer\)/);
  assert.match(source, /result\.afterFingerprint === result\.beforeFingerprint/);
  assert.match(source, /Object\.values\(result\.residue\)\.every\(n => n === 0\)/);
  assert.doesNotMatch(source, /query\(['"]commit['"]\)/i);
  assert.doesNotMatch(source, /update public\.(feature_flags|beta_synthetic_activity_settings|beta_synthetic_pool_settings)/i);
});

test('Probe distinguishes diagnostics from acceptance and exercises non-admin reads', () => {
  const source = fs.readFileSync(require.resolve('./a06-report-policy-edges-check.cjs'), 'utf8');
  assert.match(source, /ordinary\(db, actor/);
  assert.match(source, /ordinary\(db, ids\.reporter/);
  assert.match(source, /role='member'/);
  assert.doesNotMatch(source, /role='(?:admin|super_admin)'/);
  assert.match(source, /'DIAGNOSTIC_COMPLETE'/);
  assert.match(source, /readBoundaryMismatches/);
  assert.match(source, /receipt private to reporter/);
});
