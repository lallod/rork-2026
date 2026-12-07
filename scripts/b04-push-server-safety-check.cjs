const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateRun } = require('./b04-push-server-contract-check.cjs');
const env = { SUPABASE_TARGET_PROJECT_REF: 'jajzwkfwuoxkvisvznet', SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com',
  SUPABASE_TARGET_DB_CA_FILE: 'tmp/certificates/supabase-prod-ca-2021.crt', SUPABASE_TARGET_CONFIRM: 'jajzwkfwuoxkvisvznet' };
let passed = 0;
function test(fn) { fn(); passed += 1; }
test(() => validateRun(env, ['--rollback-only']));
test(() => assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--rollback-only'])));
test(() => assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_CONFIRM: '' }, ['--rollback-only'])));
test(() => assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_DB_CA_FILE: '' }, ['--rollback-only'])));
test(() => assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_DB_HOST: 'example.com' }, ['--rollback-only'])));
test(() => assert.throws(() => validateRun(env, ['--commit'])));
test(() => assert.throws(() => validateRun(env, ['--rollback-only', '--extra'])));
test(() => {
  const source = fs.readFileSync('scripts/b04-push-server-contract-check.cjs', 'utf8');
  assert.doesNotMatch(source, /\bfetch\s*\(|\.query\(['"`]commit\b|\b(?:create|alter|drop)\s+(?:function|policy|table)/i);
  assert.match(source, /finally\s*\{\s*if \(transaction\) \{ await db\.query\('rollback'\)/);
  assert.match(source, /snapshot\(observer\)/);
  assert.match(source, /before\.flags\[0\]\.enabled === false/);
});
console.log(`B04 server probe safety: ${passed}/${passed} PASS (no network).`);
