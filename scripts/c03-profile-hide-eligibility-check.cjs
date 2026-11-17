const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const VIEWER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const REJECTED = 'c3391678-4941-4cc0-98b0-22424d409c5f';
const CANDIDATE = 'c2741ba3-9008-4a59-8e74-8c493faf8521';
const OUT = path.resolve(__dirname, '../docs/verification/c03-profile-hide-2026-10-20/eligibility.json');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

function validateEligiblePair(rows) {
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.user_id).sort(), [VIEWER, CANDIDATE].sort());
  for (const row of rows) {
    assert.equal(row.role, 'member'); assert.equal(row.status, 'active'); assert.equal(row.deleted_at, null);
    assert.equal(row.is_synthetic_user, false); assert.equal(row.is_internal_test_account, false);
    assert.equal(row.eligible, true, 'Both endpoints must pass the live is_real_active_profile predicate');
  }
  assert.equal(rows.find(row => row.user_id === VIEWER).profile_visibility, 'none');
}

function selfTest() {
  const make = user_id => ({ user_id, role: 'member', status: 'active', deleted_at: null,
    is_synthetic_user: false, is_internal_test_account: false, eligible: true, profile_visibility: user_id === VIEWER ? 'none' : 'everyone' });
  const pair = [make(VIEWER), make(CANDIDATE)]; validateEligiblePair(pair); validateEligiblePair([...pair].reverse());
  let checks = 2;
  for (const index of [0, 1]) for (const patch of [{ user_id: REJECTED }, { role: 'admin' }, { status: 'suspended' },
    { deleted_at: '2026-10-20' }, { is_synthetic_user: true }, { is_internal_test_account: true }, { eligible: false }]) {
    assert.throws(() => validateEligiblePair(pair.map((row, at) => at === index ? { ...row, ...patch } : row))); checks++;
  }
  assert.throws(() => validateEligiblePair([pair[0]])); checks++;
  assert.throws(() => validateEligiblePair([{ ...pair[0], profile_visibility: 'everyone' }, pair[1]])); checks++;
  console.log(`${checks} eligible-pair guards PASS; no network or database writes.`);
}

async function inspect() {
  assert.equal(fs.existsSync(OUT), false, 'Preserve the original eligibility observation');
  const db = connection(); await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const rows = (await db.query(`select user_id,display_name,role,status,deleted_at,profile_visibility,is_internal_test_account,is_synthetic_user,
      public.is_real_active_profile(user_id) eligible from public.profiles where user_id=any($1::uuid[]) order by user_id`, [[VIEWER, REJECTED, CANDIDATE]])).rows;
    assert.equal(rows.length, 3);
    const rejected = rows.find(row => row.user_id === REJECTED);
    assert.equal(rejected.is_internal_test_account, true); assert.equal(rejected.eligible, false);
    assert.throws(() => validateEligiblePair(rows.filter(row => row.user_id !== CANDIDATE)));
    validateEligiblePair(rows.filter(row => row.user_id !== REJECTED));
    const predicate = (await db.query("select pg_get_functiondef('public.is_real_active_profile(uuid)'::regprocedure) source")).rows[0].source;
    const operation = (await db.query("select pg_get_functiondef('public.admin_update_safety_atomic(uuid,jsonb)'::regprocedure) source")).rows[0].source;
    assert.match(predicate, /coalesce\(profile\.is_internal_test_account, false\) = false/);
    assert.match(operation, /Profile hides can only be restored between active real profiles/);
    const result = { taskId: 'C03', at: new Date().toISOString(), status: 'WRONG_INTERNAL_FIXTURE_IDENTIFIED_ELIGIBLE_CANDIDATE_READ_ONLY',
      project: PROJECT, readOnly: true, rows, predicate, operationSha256: digest(operation),
      conclusion: 'The internal target is excluded by the existing live predicate required by the restore guard. Do not weaken or relabel the profile to make this test pass.',
      candidateAuthorization: 'Separate scoped approval requested for the new pair; no creation or mutation for that pair yet.' };
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ status: 'PASS', rejectedInternalTarget: REJECTED, eligibleCandidate: CANDIDATE, mutations: 0 }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

async function main() {
  assert.equal(process.argv.length, 3);
  if (process.argv[2] === 'self-test') selfTest();
  else { assert.equal(process.argv[2], 'inspect'); await inspect(); }
}
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_ELIGIBILITY_INSPECTION_FAILED'); process.exitCode = 1;
});
module.exports = { validateEligiblePair, VIEWER, CANDIDATE, REJECTED };
