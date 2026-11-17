const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20');
const TARGET = 'jajzwkfwuoxkvisvznet';
const ACCOUNTS = ['lalo.peshawa@gmail.com', 'peshawa.halabjayi@gmail.com'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function main() {
  assert.equal(process.argv[2], '--rollback-only');
  assert.equal(process.argv.length, 3);
  assert(!fs.existsSync(path.join(OUT, 'hosted-pair-started.json')), 'Do not repeat completed or uncertain tests');
  const before = await snapshot();
  const db = connection();
  const checks = [];
  let begun = false;
  let rolledBack = false;
  let failure;
  let definitions;
  try {
    await db.connect();
    await db.query('begin isolation level serializable');
    begun = true;
    await db.query("set local statement_timeout='10s'; set local lock_timeout='2s'; set local idle_in_transaction_session_timeout='30s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET, environment: 'staging' }]);
    const members = (await db.query(`select p.user_id,p.role,p.bio,p.display_name
      from public.profiles p join auth.users u on u.id=p.user_id
      where u.email=any($1::text[]) order by array_position($1::text[],u.email)`, [ACCOUNTS])).rows;
    assert.equal(members.length, 2);
    members.forEach((m, i) => {
      assert.equal(m.role, 'member');
      assert.equal(m.bio, `STAGING TEST ${i ? 'B' : 'A'}. Fictional adult profile for app testing only.`);
    });
    const [a, b] = members.map(m => m.user_id);
    const ids = [a, b];
    definitions = (await db.query(`select p.oid::regprocedure::text signature,p.prosrc,p.proacl,p.proconfig
      from pg_proc p where p.oid=any($1::regprocedure[]) order by 1`,
    [['public.my_incoming_dating_likes(timestamptz,uuid)', 'public.can_view_public_profile(uuid,uuid)', 'public.is_public_dating_profile(uuid)']])).rows;
    assert.equal(definitions.length, 3);
    const installed = fs.readFileSync(path.join(OUT, 'staging-install/apply.json'), 'utf8');
    assert.equal(JSON.parse(installed).committed, true);
    const baselineActions = (await db.query(`select actor_id,target_id,action,created_at
      from public.dating_actions where actor_id=any($1::uuid[]) and target_id=any($1::uuid[])
      order by actor_id,target_id for update`, [ids])).rows;
    assert.equal(baselineActions.length, 2);
    assert(baselineActions.every(row => row.action === 'like'));
    assert.equal((await db.query(`select count(*)::int n from public.blocks
      where blocker_id=any($1::uuid[]) and blocked_id=any($1::uuid[]) and deleted_at is null`, [ids])).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from public.profile_hides
      where viewer_id=any($1::uuid[]) and hidden_user_id=any($1::uuid[]) and deleted_at is null`, [ids])).rows[0].n, 0);
    // Inspect installed trigger bodies before any transaction-local fixture write.
    const triggerBodies = (await db.query(`select pg_get_functiondef(p.oid) body from pg_trigger t
      join pg_proc p on p.oid=t.tgfoid join pg_class c on c.oid=t.tgrelid
      where not t.tgisinternal and c.relnamespace='public'::regnamespace
      and c.relname=any($1::text[])`, [['dating_actions', 'blocks', 'profile_hides']])).rows;
    assert(triggerBodies.every(row => !/\b(http|net|dblink|pg_notify|cron)\b/i.test(row.body)), 'External trigger needs separate review');
    save('hosted-pair-started.json', { taskId: 'B01', at: new Date().toISOString(), projectRef: TARGET,
      mode: 'transaction-only; always ROLLBACK; no COMMIT path', accounts: ['approved member A', 'approved member B'],
      scriptSha256: sha(fs.readFileSync(__filename)), baselineSha256: sha(JSON.stringify(before)),
      baselinePairActionSha256: sha(JSON.stringify(baselineActions)),
      definitionsSha256: sha(JSON.stringify(definitions)), actualAuthSessions: false });

    async function incoming(subject, cursor = [null, null]) {
      await db.query('savepoint reader');
      try {
        await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
          [subject, JSON.stringify({ sub: subject, role: 'authenticated' })]);
        await db.query('set local role authenticated');
        assert.equal((await db.query('select current_user role,auth.uid() subject')).rows[0].subject, subject);
        return (await db.query('select * from public.my_incoming_dating_likes($1,$2)', cursor)).rows;
      } finally {
        await db.query('rollback to savepoint reader');
        await db.query('release savepoint reader');
      }
    }
    async function expect(name, subject, expectedAction) {
      const rows = await incoming(subject);
      const pairRows = rows.filter(row => ids.includes(row.profile_id));
      if (expectedAction === null) assert.equal(pairRows.length, 0, name);
      else {
        assert.equal(pairRows.length, 1, name);
        assert.equal(pairRows[0].action, expectedAction, name);
        assert.equal(pairRows[0].viewer_id, subject, name);
        assert.equal(pairRows[0].profile_id, subject === a ? b : a, name);
      }
      assert(rows.every(row => row.viewer_id === subject && row.profile_id !== subject), name);
      checks.push({ name, status: 'PASS' });
      return pairRows;
    }
    await expect('Existing handled A-to-B like is absent for B', b, null);
    await expect('Existing handled B-to-A like is absent for A', a, null);
    await db.query('delete from public.dating_actions where actor_id=$1 and target_id=$2', [a, b]);
    const visible = await expect('B-to-A like is visible to recipient A', a, 'like');
    await expect('Sender B cannot read its outgoing like as incoming', b, null);
    await db.query("update public.dating_actions set action='superlike' where actor_id=$1 and target_id=$2", [b, a]);
    await expect('B-to-A superlike retains its correct action type', a, 'superlike');
    await db.query("update public.dating_actions set action='pass' where actor_id=$1 and target_id=$2", [b, a]);
    await expect('Replacing an incoming like with pass removes it', a, null);
    await db.query("update public.dating_actions set action='like' where actor_id=$1 and target_id=$2", [b, a]);
    for (const [owner, target, direction] of [[a, b, 'recipient'], [b, a, 'sender']]) {
      await db.query('savepoint visibility');
      await db.query('insert into public.profile_hides(viewer_id,hidden_user_id) values($1,$2) on conflict(viewer_id,hidden_user_id) do update set deleted_at=null', [owner, target]);
      await expect(`Active ${direction} hide removes incoming like`, a, null);
      await db.query('update public.profile_hides set deleted_at=now() where viewer_id=$1 and hidden_user_id=$2', [owner, target]);
      await expect(`Restoring ${direction} hide restores visibility`, a, 'like');
      await db.query('rollback to savepoint visibility');
      await db.query('release savepoint visibility');
      await db.query('savepoint block_visibility');
      const existing = (await db.query('select id from public.blocks where blocker_id=$1 and blocked_id=$2', [owner, target])).rows;
      if (existing.length) await db.query('update public.blocks set deleted_at=null where blocker_id=$1 and blocked_id=$2', [owner, target]);
      else await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [owner, target]);
      await expect(`Active ${direction} block removes incoming like`, a, null);
      await db.query('update public.blocks set deleted_at=now() where blocker_id=$1 and blocked_id=$2', [owner, target]);
      await expect(`Removing ${direction} block restores visibility`, a, 'like');
      await db.query('rollback to savepoint block_visibility');
      await db.query('release savepoint block_visibility');
    }
    for (const action of ['like', 'superlike', 'pass', 'undo']) {
      await db.query('savepoint handled');
      await db.query('insert into public.dating_actions(actor_id,target_id,action) values($1,$2,$3)', [a, b, action]);
      await expect(`Recipient action ${action} excludes an already handled sender`, a, null);
      await db.query('rollback to savepoint handled');
      await db.query('release savepoint handled');
    }
    const tail = await incoming(a, [visible[0].created_at, b]);
    assert(!tail.some(row => row.profile_id === b), 'Cursor must not duplicate current row');
    checks.push({ name: 'Real pair cursor boundary excludes current row', status: 'PASS' });
    for (const cursor of [[visible[0].created_at, null], [null, b]]) {
      await assert.rejects(() => incoming(a, cursor), error => error.code === '22023');
      checks.push({ name: 'Incomplete cursor rejected with 22023', status: 'PASS' });
    }
    await db.query('delete from public.dating_actions where actor_id=$1 and target_id=$2', [b, a]);
    await expect('Withdrawal removes the incoming like', a, null);
    await db.query('rollback');
    rolledBack = true;
  } catch (error) {
    failure = { name: error.name, code: error.code ?? null, message: error.message };
  } finally {
    if (begun && !rolledBack) {
      await db.query('rollback');
      rolledBack = true;
    }
    await db.end();
  }
  const after = await snapshot();
  const unchanged = JSON.stringify(before) === JSON.stringify(after);
  save('hosted-pair-result.json', { taskId: 'B01', at: new Date().toISOString(), projectRef: TARGET,
    status: !failure && unchanged && rolledBack ? 'PASS_HOSTED_SQL_PAIR_ROLLBACK' : 'FAILED_OR_CHANGED',
    checks, failure, rolledBack, committed: false, unchanged,
    tablesCompared: Object.keys(before.tables).length,
    beforeSha256: sha(JSON.stringify(before)), afterSha256: sha(JSON.stringify(after)),
    scriptSha256: sha(fs.readFileSync(__filename)), definitionsSha256: sha(JSON.stringify(definitions)),
    limitations: ['Database role/subject simulation, not two real GoTrue sessions or browser/native end-to-end acceptance.',
      'Fixture mutations were privileged, transaction-local and rolled back; this does not verify dating-action write endpoint.',
      'Cursor boundary with the approved pair is not a full 21-row/next-page hosted acceptance.',
      'No new accounts, profile changes, notifications committed, publication, admin or MFA changes.'] });
  assert.ifError(failure);
  assert(rolledBack && unchanged, 'Independent cleanup verification failed');
  console.log(JSON.stringify({ status: 'PASS_HOSTED_SQL_PAIR_ROLLBACK', checks: checks.length,
    rolledBack, committed: false, unchanged, tablesCompared: Object.keys(before.tables).length }));
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
