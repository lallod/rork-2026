const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot, compare, save, read } = require('./c03-session-conflict-acceptance.cjs');

const ADMIN = '2d0d51ec-3171-48d3-8369-300a721a48bc';
const MEMBER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const REPORT = '882ca52b-be6b-4324-9b24-1cfbadcf77b9';
const source = 'supabase/candidates/c03-conflict-sqlstate/fix.sql';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const definition = async db => (await db.query(`select pg_get_functiondef(p.oid) definition,
  p.proacl::text acl,p.proowner::regrole::text owner,p.prosecdef security_definer,p.proconfig config
  from pg_proc p where p.oid='public.admin_execute_moderation(uuid,text,jsonb,uuid,text)'::regprocedure`)).rows[0];

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--rollback-only']);
  const before = await snapshot();
  compare(read('after-conflict'), before, 0, 'approved');
  const receipt = before.receipts.find(row => !read('before').receipts.some(old => old.request_id === row.request_id));
  assert.ok(receipt);
  const command = { reportId: REPORT, status: 'approved', resolutionNote: 'Admin set report status to approved.' };
  const candidate = fs.readFileSync(source, 'utf8');
  const checks = [];
  const db = connection();
  await db.connect();
  let original, patched;
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='5s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    original = await definition(db);
    assert.equal(sha(original.definition), 'd41ee39572dfe39a8f56dcdda579c709bae3684fd14b470c9993aaec611d3ef1');
    async function execute(body, request, version, actor = ADMIN) {
      return (await db.query('select public.admin_execute_moderation($1,$2,$3::jsonb,$4,$5) result',
        [actor, 'report', JSON.stringify(body), request, version])).rows[0].result;
    }
    async function denied(name, code, message, work, role = 'service_role') {
      assert.ok(['service_role', 'authenticated', 'anon'].includes(role));
      await db.query('savepoint probe');
      let failure;
      try { await db.query(`set local role ${role}`); await work(); }
      catch (error) { failure = { code: error.code, message: error.message }; }
      await db.query('rollback to savepoint probe');
      assert.ok(failure, name); assert.equal(failure.code, code, name);
      if (message) assert.equal(failure.message, message, name);
      checks.push({ name, ...failure, status: 'PASS' });
    }
    const stale = () => execute(command, crypto.randomUUID(), '0'.repeat(64));
    const replay = () => execute({ ...command, status: 'rejected' }, receipt.request_id, receipt.receipt.expectedVersion);
    await denied('Current stale review uses retryable serialization code', '40001', 'C03_STATE_CONFLICT', stale);
    await denied('Current changed replay uses retryable serialization code', '40001', 'C03_REPLAY_CONFLICT', replay);
    await db.query(candidate);
    patched = await definition(db);
    assert.equal(patched.definition, original.definition.replaceAll("errcode = '40001'", "errcode = 'PT409'"));
    assert.deepEqual({ ...patched, definition: null }, { ...original, definition: null });
    checks.push({ name: 'Only two SQLSTATE values changed; owner, ACL, definer and search path preserved', status: 'PASS' });
    await denied('Candidate stale review returns non-retryable HTTP conflict code', 'PT409', 'C03_STATE_CONFLICT', stale);
    await denied('Candidate changed replay returns non-retryable HTTP conflict code', 'PT409', 'C03_REPLAY_CONFLICT', replay);
    await db.query('savepoint replay');
    await db.query('set local role service_role');
    assert.deepEqual(await execute(command, receipt.request_id, receipt.receipt.expectedVersion), receipt.receipt);
    await db.query('rollback to savepoint replay');
    checks.push({ name: 'Exact existing request replays its original receipt without another mutation', status: 'PASS' });
    await denied('Ordinary member direct RPC remains denied', '42501', null, stale, 'authenticated');
    await denied('Anonymous direct RPC remains denied', '42501', null, stale, 'anon');
    await denied('Service caller cannot nominate an ordinary member as admin', '42501', 'An active real administrator is required.',
      () => execute(command, crypto.randomUUID(), '0'.repeat(64), MEMBER));
    await db.query('savepoint guarded_install');
    let mismatch;
    try { await db.query(candidate); } catch (error) { mismatch = error.message; }
    await db.query('rollback to savepoint guarded_install');
    assert.equal(mismatch, 'C03_CONFLICT_SOURCE_MISMATCH');
    checks.push({ name: 'Installation refuses any source other than the reviewed function', status: 'PASS' });
    await db.query('rollback');
    assert.deepEqual(await definition(db), original);
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
  const after = await snapshot();
  compare(before, after, 0, 'approved');
  save('rehearsal', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_CANDIDATE_ROLLED_BACK',
    source, candidateSha256: sha(candidate), original, patched, checks, before, after,
    committed: false, unchangedTables: Object.keys(after.tables).length,
    limits: ['SQL role-context rehearsal, not normal Auth or hosted HTTP acceptance.',
      'No lasting function, grant, policy, profile, MFA, report or receipt change.',
      'Pending browser request remains intact until a scoped staging fix and the same-ID retry.'] });
  console.log(JSON.stringify({ status: 'PASS_CANDIDATE_ROLLED_BACK', checks: checks.length,
    unchangedTables: Object.keys(after.tables).length, candidateSha256: sha(candidate) }));
}

main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_REHEARSAL_${error.code || 'FAILED'}`); process.exitCode = 1; });
