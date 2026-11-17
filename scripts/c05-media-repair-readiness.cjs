const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');
const OUT = 'docs/verification/c05-hosted-job-2026-10-20';
const CANDIDATE = 'supabase/candidates/c05-profile-media-scope/schema.sql';
const read = name => JSON.parse(fs.readFileSync(`${OUT}/${name}`, 'utf8'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`,
  JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const targetFunctions = [
  'cleanup_profile_media_dependents_trigger',
  'cleanup_profile_secondary_dependents_trigger',
];
const guardNames = [
  'guard_media_asset_visible_owner', 'guard_profile_photo_visible_owner',
  'guard_post_media_visible_target', 'guard_owned_content_media_reference',
  'guard_moderation_status_admin_owned', 'guard_member_moderated_content',
];

async function main() {
  assert.equal(process.argv.length, 2, 'READ_ONLY_NO_ARGUMENTS');
  const prior = read('verification-failed.json');
  const investigation = read('investigation.json');
  const original = read('preparation.json').state;
  const checks = read('scope-candidate-checks.json');
  const candidate = fs.readFileSync(CANDIDATE, 'utf8');
  assert.equal(checks.candidateSha256, hash(candidate), 'CANDIDATE_CHANGED');
  assert.equal(checks.status, 'PASS_LOCAL_ONLY');
  assert.equal(checks.checks.length, 21);
  assert.ok(checks.checks.every(check => check.status === 'PASS'));
  assert.equal(read('closure-http.json').status, 'PASS');
  assert.equal(read('closure-browser.json').status, 'PASS_CLOSED_PASSIVE_PAGE');
  assert.equal(read('closure-admin.json').adminSessionAvailable, true);
  const before = await snapshot();
  const priorComparison = structuredClone(before);
  const authDrift = JSON.stringify(before.tables['auth.users']) !== JSON.stringify(prior.state.tables['auth.users']);
  assert.equal(before.tables['auth.users'].count, prior.state.tables['auth.users'].count, 'AUTH_USER_COUNT_CHANGED');
  priorComparison.tables['auth.users'] = prior.state.tables['auth.users'];
  assert.deepEqual(priorComparison, prior.state, 'NON_AUTH_STATE_CHANGED_SINCE_INVESTIGATION');
  const proposals = [
    { table: 'media_assets', ids: investigation.affected.media_assets.map(row => row.id),
      patch: { status: 'approved', deleted_at: null }, proposedAction: 'restore' },
    { table: 'profile_photos', ids: investigation.affected.profile_photos.map(row => row.id),
      patch: { status: 'approved', is_primary: true, deleted_at: null }, proposedAction: 'restore' },
    { table: 'post_media', ids: investigation.affected.post_media.map(row => row.id),
      patch: { deleted_at: null }, proposedAction: 'keep_hidden_parent_posts_already_deleted' },
    { table: 'media_deletion_queue', ids: investigation.affected.media_deletion_queue.map(row => row.id),
      patch: {}, proposedAction: 'remove_only_this_new_unprocessed_queue_row' },
  ];
  assert.deepEqual(proposals.map(item => item.ids.length), [10, 1, 2, 1]);
  const db = connection();
  let result;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    let authObservation = null;
    if (authDrift) {
      const recent = (await db.query(`select id,updated_at,last_sign_in_at from auth.users
        where updated_at >= $1 order by updated_at`, [prior.at])).rows;
      assert.equal(recent.length, 1, 'UNEXPLAINED_AUTH_DRIFT');
      assert.equal(recent[0].id, prior.state.admins[0].user_id, 'NON_ADMIN_AUTH_DRIFT');
      assert.ok(Date.parse(recent[0].last_sign_in_at) < Date.parse(prior.at), 'NEW_ADMIN_LOGIN');
      authObservation = { beforeFingerprint: prior.state.tables['auth.users'],
        currentFingerprint: before.tables['auth.users'], recent,
        limitation: 'Only the existing admin has a newer updated_at and its last_sign_in_at predates the test. Historical per-field values were not recorded, so this is documented drift, not proof of timestamp-only change. The original failed verification is preserved.' };
    }
    const functions = (await db.query(`select proname name,prosrc body,pg_get_functiondef(oid) definition,
      prosecdef security_definer,proconfig config,proacl::text acl from pg_proc
      where pronamespace='public'::regnamespace and proname=any($1::text[]) order by proname`,
    [[...targetFunctions, ...guardNames]])).rows;
    assert.equal(functions.length, targetFunctions.length + guardNames.length);
    for (const name of targetFunctions) assert.deepEqual(
      functions.find(fn => fn.name === name),
      investigation.functions.find(fn => fn.name === name), `LIVE_FUNCTION_CHANGED:${name}`);
    const reconstruction = [];
    // Compare hypothetical old rows in SELECT only. No UPDATE/DELETE is executed.
    for (const proposal of proposals) {
      const remove = proposal.table === 'media_deletion_queue';
      const rowExpression = remove ? 'to_jsonb(t)'
        : 'case when id=any($1::uuid[]) then to_jsonb(t)||$2::jsonb else to_jsonb(t) end';
      const reconstructed = (await db.query(`with reconstructed as (
        select ${rowExpression} row from public.${proposal.table} t
        ${remove ? 'where not(id=any($1::uuid[]))' : ''})
        select count(*)::int count,encode(sha256(convert_to(coalesce(
          string_agg(row::text,E'\\n' order by row::text collate "C"),''),'UTF8')),'hex') sha256
        from reconstructed`, remove ? [proposal.ids] : [proposal.ids, JSON.stringify(proposal.patch)])).rows[0];
      const expected = original.tables[`public.${proposal.table}`];
      assert.deepEqual(reconstructed, expected, `RECONSTRUCTION_MISMATCH:${proposal.table}`);
      reconstruction.push({ ...proposal, expected, reconstructed, exactOriginalFingerprint: true });
    }
    const ownerIds = [...new Set(investigation.affected.media_assets.map(row => row.owner_id))];
    assert.equal(ownerIds.length, 1);
    const owners = (await db.query(`select user_id,role,status,profile_visibility,
      public.is_real_available_profile(user_id) available from public.profiles
      where user_id=any($1::uuid[])`, [ownerIds])).rows;
    assert.equal(owners.length, 1);
    assert.equal(owners[0].role, 'member');
    assert.equal(owners[0].available, true);
    assert.equal(owners[0].profile_visibility, 'none');
    const postConstraints = (await db.query(`select pm.id,p.id post_id,p.deleted_at parent_deleted_at,
      (p.deleted_at is null and p.status='approved' and public.is_real_active_profile(p.author_id))
        parent_permits_visible_media
      from public.post_media pm join public.posts p on p.id=pm.post_id
      where pm.id=any($1::uuid[]) order by pm.id`, [proposals[2].ids])).rows;
    assert.equal(postConstraints.length, 2);
    assert.ok(postConstraints.every(row => row.parent_deleted_at && !row.parent_permits_visible_media));
    const queue = (await db.query(`select id,media_asset_id,status,attempt_count,locked_at,completed_at,
      created_at,reason from public.media_deletion_queue where id=any($1::uuid[])`,
    [proposals[3].ids])).rows;
    assert.equal(queue.length, 1);
    assert.equal(queue[0].status, 'pending');
    assert.equal(queue[0].attempt_count, 0);
    assert.equal(queue[0].locked_at, null);
    assert.equal(queue[0].completed_at, null);
    assert.equal(queue[0].media_asset_id, investigation.affected.profile_photos[0].media_asset_id);
    const flag = (await db.query("select enabled,metadata from public.feature_flags where key='media_cleanup_enabled'")).rows[0];
    assert.equal(flag.enabled, false);
    result = { reconstruction, owners, postConstraints, queue, functions, flag, authObservation };
    await db.query('rollback');
  } finally { await db.end(); }
  assert.deepEqual(await snapshot(), before, 'READ_ONLY_PREPARATION_CHANGED_STATE');
  const rollback = result.functions.filter(fn => targetFunctions.includes(fn.name))
    .map(fn => fn.definition.trim() + ';').join('\n\n') + '\n';
  fs.writeFileSync(`${OUT}/scope-functions-rollback.sql`, rollback, { flag: 'wx' });
  save('repair-readiness.json', {
    taskId: 'C05', at: new Date().toISOString(), status: 'READ_ONLY_READY_FOR_SCOPED_APPROVAL',
    projectRef: 'jajzwkfwuoxkvisvznet', candidate: CANDIDATE, candidateSha256: hash(candidate),
    rollback: `${OUT}/scope-functions-rollback.sql`, rollbackSha256: hash(rollback),
    ...result, state: before,
    requestedScope: [
      'Replace only the two named profile trigger functions with the 21-check local candidate; preserve permissions and all other functions.',
      'Restore only the ten affected test media rows and one test profile photo to values proven by the full original table fingerprints.',
      'Remove only the one new, unprocessed media deletion queue row created by this test side effect.',
      'Keep the two post_media links hidden because their parent posts were already deleted; do not bypass their guards.',
      'Verify all unaffected tables, Auth, Storage, admin, flags, schedules and prior history; retain the failed original test as evidence.',
    ],
    limits: ['No database mutation or worker invocation in this preparation.',
      'The proposed repair requires the exact scoped owner approval; no production or mobile publication.',
      'Post-media original values are recoverable but invalid under current guards. Keeping them hidden is an explicit proposed exception, not a claim of perfect original preservation.',
      'Rollback SQL contains only the two original function definitions, not a data-recovery command.'],
  });
  console.log(JSON.stringify({ status: 'READ_ONLY_READY_FOR_SCOPED_APPROVAL',
    exactReconstructedTables: 4, proposedRestoredRows: 11, extraQueueRows: 1,
    postLinksToKeepHidden: 2, unchangedTables: Object.keys(before.tables).length }));
}

main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
