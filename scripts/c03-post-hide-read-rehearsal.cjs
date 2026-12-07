const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c03-safety-hosted-acceptance.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-post-hide-read-2026-10-20');
const VIEWER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const OTHER = 'c2741ba3-9008-4a59-8e74-8c493faf8521';
const POST = '43a5e365-aae5-41e1-8318-62da1cfc7c63';
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const policies = async db => (await db.query("select policyname,cmd,roles,qual,with_check from pg_policies where schemaname='public' and tablename='post_hides' order by policyname")).rows;

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['current', 'candidate'].includes(mode));
  const output = path.join(OUT, `${mode}.json`);
  assert.equal(fs.existsSync(output), false, 'Preserve prior rehearsal evidence');
  const before = await snapshot();
  assert.equal(before.tables['public.post_hides'].count, 0); assert.equal(before.admins.length, 1);
  const prior = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/c03-profile-hide-2026-10-20/qualified-pair/after-deactivate.json'), 'utf8'));
  assert.deepEqual(before.tables, prior.tables, 'Reconcile any pre-test drift first');
  const db = connection(); await db.connect(); let committed = false; const checks = [];
  let originalPolicies, finalPolicies, candidateSha256;
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='10s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const post = (await db.query('select author_id,body,deleted_at from public.posts where id=$1', [POST])).rows[0];
    assert.equal(post.author_id, VIEWER); assert.ok(post.deleted_at);
    assert.equal(post.body, 'C05 publication acceptance 20261012. Fictional staging test only; no real activity.');
    originalPolicies = await policies(db);
    assert.deepEqual(originalPolicies, [{ policyname: 'post_hides_manage_own', cmd: 'ALL', roles: '{public}', qual: '(user_id = auth.uid())', with_check: '(user_id = auth.uid())' }]);
    if (mode === 'candidate') {
      const sql = fs.readFileSync(path.join(ROOT, 'supabase/candidates/c03-post-hide-admin-read/policy.sql'), 'utf8');
      assert.doesNotMatch(sql, /\b(?:begin|commit|rollback|drop|alter|grant|revoke)\b/i);
      candidateSha256 = digest(sql); await db.query(sql);
    }
    async function as(role, id) {
      assert.ok(['authenticated', 'anon'].includes(role));
      await db.query('reset role');
      await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",
        [JSON.stringify({ sub: id, role }), id ?? '', role]);
      await db.query(`set local role ${role}`);
    }
    async function visible(label, expected) {
      const count = (await db.query('select count(*)::int count from public.post_hides where user_id=$1 and post_id=$2', [VIEWER, POST])).rows[0].count;
      assert.equal(count, expected, label); checks.push({ name: label, visibleRows: count, status: 'PASS' });
    }
    await as('authenticated', VIEWER);
    const inserted = await db.query('insert into public.post_hides(user_id,post_id,deleted_at) values($1,$2,now()) returning user_id,post_id,deleted_at', [VIEWER, POST]);
    assert.equal(inserted.rowCount, 1); assert.ok(inserted.rows[0].deleted_at);
    checks.push({ name: 'Normal member RLS can insert only its own inactive test row', status: 'PASS' });
    await visible('Owner can read own inactive row', 1);
    await as('authenticated', OTHER); await visible('Other member cannot read owner row', 0);
    await as('anon', null); await visible('Anonymous cannot read owner row', 0);
    await as('authenticated', before.admins[0].user_id);
    const activeAdmin = (await db.query('select public.is_admin() value')).rows[0].value;
    assert.equal(activeAdmin, true);
    await visible(mode === 'current' ? 'BUG: active admin cannot read member post hide' : 'Active admin can read member post hide', mode === 'current' ? 0 : 1);
    for (const operation of ['update', 'delete']) {
      const result = operation === 'update'
        ? await db.query('update public.post_hides set deleted_at=deleted_at where user_id=$1 and post_id=$2', [VIEWER, POST])
        : await db.query('delete from public.post_hides where user_id=$1 and post_id=$2', [VIEWER, POST]);
      assert.equal(result.rowCount, 0); checks.push({ name: `Admin direct ${operation} remains denied for member row`, status: 'PASS' });
    }
    await db.query('savepoint denied_insert');
    let denied = false;
    try { await db.query('insert into public.post_hides(user_id,post_id,deleted_at) values($1,$2,now())', [OTHER, POST]); }
    catch (error) { assert.equal(error.code, '42501'); denied = true; }
    await db.query('rollback to savepoint denied_insert');
    assert.equal(denied, true); checks.push({ name: 'Admin direct insert as another member remains denied', status: 'PASS' });
    await as('authenticated', VIEWER);
    await visible('Owner row still intact after denied writes', 1);
    await db.query('reset role');
    await db.query('rollback');
    finalPolicies = await policies(db); assert.deepEqual(finalPolicies, originalPolicies);
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
  const after = await snapshot(); assert.deepEqual(after.tables, before.tables);
  assert.deepEqual(after.admins, before.admins); assert.equal(committed, false);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(output, JSON.stringify({ taskId: 'C03', at: new Date().toISOString(), mode,
    status: mode === 'current' ? 'REPRODUCED_ADMIN_POST_HIDE_READ_GAP' : 'PASS_CANDIDATE_ROLLED_BACK',
    staging: 'jajzwkfwuoxkvisvznet', postId: POST, viewerId: VIEWER, candidateSha256,
    method: 'Existing live RLS evaluated in one isolated SQL transaction with explicit role/JWT-claim test contexts. Not a normal authenticated browser or API-session acceptance.',
    fixture: 'One inactive own hide referencing an existing deleted fictional QA post. Neither the post nor profiles changed. The insert and any candidate SELECT policy were uncommitted and rolled back.',
    checks, before, after, originalPolicies, finalPolicies, committed,
    unchangedTables: Object.keys(after.tables).length,
    limits: ['No lasting data, schema, role, policy, Auth or MFA change.', 'The candidate is not installed; hosted queue and positive post-hide transactions remain untested.'] }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ mode, status: mode === 'current' ? 'READ_GAP_REPRODUCED' : 'CANDIDATE_PASS_ROLLED_BACK', checks: checks.length, unchangedTables: Object.keys(after.tables).length, committed }));
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_POST_HIDE_REHEARSAL_FAILED_${error.code || 'UNKNOWN'}`); process.exitCode = 1; });
