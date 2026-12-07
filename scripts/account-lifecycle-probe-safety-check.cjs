const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateTarget } = require('./supabase-target-account-lifecycle-smoke.cjs');

const staging = 'jajzwkfwuoxkvisvznet';
const env = {
  SUPABASE_TARGET_PROJECT_REF: staging,
  SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com',
};

test('read-only staging preflight needs no write confirmation', () => {
  assert.doesNotThrow(() => validateTarget(env, new Set()));
});

test('production, unknown and missing targets fail before connecting', () => {
  for (const project of ['eauapgyhgzzasibwfxpp', 'another-project', undefined]) {
    assert.throws(() => validateTarget({ ...env, SUPABASE_TARGET_PROJECT_REF: project }, new Set()), /restricted/);
  }
});

test('untrusted and missing database hosts are rejected', () => {
  for (const host of ['localhost', 'aws-0-eu-central-1.pooler.supabase.com.example.com', undefined]) {
    assert.throws(() => validateTarget({ ...env, SUPABASE_TARGET_DB_HOST: host }, new Set()));
  }
});

test('writes require the exact staging confirmation and cleanup opt-in', () => {
  assert.throws(() => validateTarget(env, new Set(['--apply', '--confirm-cleanup'])), /confirmation/);
  const confirmed = { ...env, SUPABASE_TARGET_CONFIRM: staging };
  assert.throws(() => validateTarget(confirmed, new Set(['--apply'])), /cleanup/);
  assert.doesNotThrow(() => validateTarget(confirmed, new Set(['--apply', '--confirm-cleanup'])));
});

test('worker code probing also requires explicit write mode', () => {
  assert.throws(() => validateTarget(env, new Set(['--worker-code'])), /requires --apply/);
  assert.doesNotThrow(() => validateTarget({ ...env, SUPABASE_TARGET_CONFIRM: staging }, new Set(['--worker-code', '--apply', '--confirm-cleanup'])));
});

test('browser probing requires write mode and cannot run the deletion worker', () => {
  assert.throws(() => validateTarget(env, new Set(['--browser'])), /requires --apply/);
  assert.throws(() => validateTarget(env, new Set(['--browser', '--worker-code', '--apply'])), /separate journeys/);
  assert.doesNotThrow(() => validateTarget({ ...env, SUPABASE_TARGET_CONFIRM: staging }, new Set(['--browser', '--apply', '--confirm-cleanup'])));
});
