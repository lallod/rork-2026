const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');

const OUT = 'docs/verification/c05-hosted-job-2026-10-20';
const TARGET = 'jajzwkfwuoxkvisvznet';
const CANDIDATE = 'supabase/candidates/c05-profile-media-scope/schema.sql';
const FUNCTIONS = ['cleanup_profile_media_dependents_trigger', 'cleanup_profile_secondary_dependents_trigger'];
const REPAIRED = ['media_assets', 'profile_photos', 'media_deletion_queue'];
const SCHEMAS = ['public', 'c01_integration_assurance', 'c03_moderation', 'auth', 'storage'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(fs.readFileSync(`${OUT}/${name}`, 'utf8'));
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

function validateAfter(before, after, ready) {
  const expected = structuredClone(before);
  for (const table of REPAIRED) {
    expected.tables[`public.${table}`] = ready.reconstruction.find(row => row.table === table).expected;
  }
  // Function changes are checked independently, including their complete metadata.
  expected.schema = after.schema;
  assert.deepEqual(after, expected, 'UNEXPECTED_DATA_OR_ACCESS_CHANGE');
}

function validateFunctions(before, after) {
  const expected = structuredClone(before);
  let count = 0;
  for (const row of expected) {
    if (row.schema_name !== 'public' || !FUNCTIONS.includes(row.name)) continue;
    const call = '  perform public.cleanup_orphan_media_visibility_dependents();\n';
    assert.equal(row.fields.prosrc.split(call).length, 2, 'ORIGINAL_BODY_NOT_EXACT');
    row.fields.prosrc = row.fields.prosrc.replace(call, '');
    count++;
  }
  assert.equal(count, 2, 'EXPECTED_TWO_FUNCTIONS');
  assert.deepEqual(after, expected, 'UNEXPECTED_FUNCTION_CHANGE');
}

async function functionState(db) {
  return (await db.query(`select n.nspname schema_name,p.proname name,to_jsonb(p) fields
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname=any($1::text[]) order by p.oid`, [SCHEMAS])).rows;
}

async function safetyCatalog(db) {
  const rows = (await db.query(`select kind,identity,value from (
    select 'relation' kind,c.oid::text identity,jsonb_build_object('namespace',n.nspname,
      'name',c.relname,'kind',c.relkind,'owner',c.relowner,'acl',c.relacl,
      'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity) value
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1::text[])
    union all select 'trigger',t.oid::text,to_jsonb(t) from pg_trigger t
      join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=any($1::text[])
    union all select 'policy',p.oid::text,to_jsonb(p) from pg_policy p
      join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname=any($1::text[])
    union all select 'constraint',c.oid::text,to_jsonb(c) from pg_constraint c
      join pg_namespace n on n.oid=c.connamespace where n.nspname=any($1::text[])
    union all select 'default_acl',d.oid::text,to_jsonb(d) from pg_default_acl d
      left join pg_namespace n on n.oid=d.defaclnamespace
      where n.nspname=any($1::text[]) or d.defaclnamespace=0
    ) q order by kind,identity`, [SCHEMAS])).rows;
  return { count: rows.length, sha256: sha(JSON.stringify(rows)) };
}

async function stateInTransaction(db, names) {
  const actualNames = (await db.query(`select format('%I.%I',n.nspname,c.relname) name
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','c01_integration_assurance','c03_moderation')
      and c.relkind='r' order by 1`)).rows.map(row => row.name);
  assert.deepEqual([...actualNames, 'auth.users', 'auth.mfa_factors', 'storage.objects', 'storage.buckets'].sort(),
    [...names].sort(), 'TABLE_SET_CHANGED');
  const tables = {};
  for (const name of names) {
    assert.match(name, /^[a-z0-9_]+\.[a-z0-9_]+$/);
    tables[name] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
      string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${name} t`)).rows[0];
  }
  const admins = (await db.query("select user_id,role,status from public.profiles where role in ('admin','super_admin') order by user_id")).rows;
  assert.equal(admins.length, 1);
  const hasCron = (await db.query("select to_regclass('cron.job') is not null present")).rows[0].present;
  const schedules = hasCron ? (await db.query(`select count(*)::int count,md5(coalesce(
    string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from cron.job t`)).rows[0] : null;
  const sessions = (await db.query('select count(*)::int count from auth.sessions where user_id=$1', [admins[0].user_id])).rows[0].count;
  const schema = (await db.query(`select md5(coalesce(string_agg(p.oid::text||p.prosrc||
    coalesce(p.proacl::text,'')||coalesce(p.proconfig::text,''),E'\\n' order by p.oid),'')) digest
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','c03_moderation','c01_integration_assurance')`)).rows[0];
  return { tables, admins, schedules, sessions, schema };
}

async function changeRows(db, ready) {
  const owner = ready.owners[0].user_id;
  const assets = ready.reconstruction.find(row => row.table === 'media_assets').ids;
  const photo = ready.reconstruction.find(row => row.table === 'profile_photos').ids;
  const queue = ready.queue[0];
  const media = await db.query(`update public.media_assets set status='approved',deleted_at=null
    where id=any($1::uuid[]) and owner_id=$2 and status='hidden' and deleted_at is not null returning id`,
  [assets, owner]);
  assert.deepEqual(media.rows.map(row => row.id).sort(), [...assets].sort(), 'ASSET_RESTORE_COUNT');
  const photos = await db.query(`update public.profile_photos set status='approved',is_primary=true,deleted_at=null
    where id=any($1::uuid[]) and user_id=$2 and media_asset_id=$3 and status='hidden'
      and is_primary=false and deleted_at is not null returning id`, [photo, owner, queue.media_asset_id]);
  assert.deepEqual(photos.rows.map(row => row.id).sort(), [...photo].sort(), 'PHOTO_RESTORE_COUNT');
  const removed = await db.query(`delete from public.media_deletion_queue
    where id=$1 and media_asset_id=$2 and status='pending' and attempt_count=0
      and locked_at is null and completed_at is null and reason='profile_photo_replaced' returning id`,
  [queue.id, queue.media_asset_id]);
  assert.deepEqual(removed.rows, [{ id: queue.id }], 'QUEUE_REMOVAL_COUNT');
  return { mediaRows: media.rows.length, profilePhotos: photos.rows.length, extraQueueRowsRemoved: removed.rows.length };
}

async function main() {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3);
  assert.ok(['--rehearse-approved-staging', '--apply-approved-staging'].includes(mode), 'EXPLICIT_MODE_REQUIRED');
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET, 'STAGING_CONFIRM_REQUIRED');
  const apply = mode === '--apply-approved-staging';
  const name = apply ? 'repair-apply' : 'repair-rehearsal';
  assert.ok(!fs.existsSync(`${OUT}/${name}-started.json`), 'NO_AUTOMATIC_REPEAT');
  const ready = read('repair-readiness.json');
  const approval = read('repair-approval.json');
  assert.equal(approval.projectRef, TARGET);
  assert.equal(approval.status, 'OWNER_APPROVED_EXACT_STAGING_SCOPE');
  assert.equal(approval.readinessSha256, sha(fs.readFileSync(`${OUT}/repair-readiness.json`)));
  const candidate = fs.readFileSync(CANDIDATE, 'utf8');
  assert.equal(sha(candidate), ready.candidateSha256, 'CANDIDATE_CHANGED');
  assert.equal(sha(fs.readFileSync(ready.rollback)), ready.rollbackSha256, 'ROLLBACK_CHANGED');
  const scriptSha256 = sha(fs.readFileSync(__filename));
  const unit = read('repair-local-checks.json');
  assert.equal(unit.status, 'PASS_LOCAL_REPAIR_CHECKS');
  assert.equal(unit.scriptSha256, scriptSha256, 'LOCAL_TEST_SOURCE_CHANGED');
  const rehearsal = apply ? read('repair-rehearsal.json') : null;
  if (apply) {
    assert.equal(rehearsal.status, 'PASS_ROLLED_BACK_STAGING_REHEARSAL');
    assert.equal(rehearsal.scriptSha256, scriptSha256, 'REHEARSAL_SOURCE_CHANGED');
  }
  assert.deepEqual(await snapshot(), ready.state, 'STATE_CHANGED_SINCE_EXACT_READINESS');
  const db = connection();
  let commitRequested = false;
  let committed = false;
  let details;
  try {
    await db.connect();
    await db.query('begin isolation level serializable');
    await db.query("set local statement_timeout='8s'; set local lock_timeout='3s'; set local idle_in_transaction_session_timeout='60s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET, environment: 'staging' }]);
    assert.equal((await db.query('select pg_try_advisory_xact_lock(20261020,505) locked')).rows[0].locked, true);
    await db.query('lock table public.media_assets,public.profile_photos,public.media_deletion_queue in share row exclusive mode');
    const before = await stateInTransaction(db, Object.keys(ready.state.tables));
    assert.deepEqual(before, ready.state, 'LOCKED_STATE_CHANGED');
    const functionsBefore = await functionState(db);
    const catalogBefore = await safetyCatalog(db);
    const flag = (await db.query("select enabled from public.feature_flags where key='media_cleanup_enabled'")).rows[0];
    assert.equal(flag.enabled, false);
    const owner = (await db.query(`select user_id,role,status,profile_visibility,
      public.is_real_available_profile(user_id) available from public.profiles where user_id=$1`,
    [ready.owners[0].user_id])).rows;
    assert.deepEqual(owner, ready.owners);
    save(`${name}-started.json`, { taskId: 'C05', at: new Date().toISOString(), mode,
      projectRef: TARGET, scriptSha256, approval: `${OUT}/repair-approval.json`, before,
      functionCatalogSha256: sha(JSON.stringify(functionsBefore)), catalogBefore,
      uncertaintyRule: 'A started attempt is never reapplied automatically; inspect committed state if execution is interrupted.' });
    await db.query(candidate);
    const changed = await changeRows(db, ready);
    const after = await stateInTransaction(db, Object.keys(before.tables));
    validateAfter(before, after, ready);
    const functionsAfter = await functionState(db);
    validateFunctions(functionsBefore, functionsAfter);
    assert.deepEqual(await safetyCatalog(db), catalogBefore, 'SAFETY_CATALOG_CHANGED');
    details = { changed, before, after, catalogBefore, changedFunctions: FUNCTIONS,
      beforeFunctionsSha256: sha(JSON.stringify(functionsBefore)),
      afterFunctionsSha256: sha(JSON.stringify(functionsAfter)) };
    if (apply) {
      assert.deepEqual(details, rehearsal.details, 'REHEARSAL_OUTCOME_CHANGED');
      save('repair-commit-intent.json', { taskId: 'C05', at: new Date().toISOString(),
        scriptSha256, details, verifiedInsideTransaction: true });
      commitRequested = true;
      await db.query('commit');
      committed = true;
    } else {
      await db.query('rollback');
    }
  } catch (error) {
    if (!commitRequested) await db.query('rollback').catch(() => {});
    save(`${name}-stopped.json`, { taskId: 'C05', at: new Date().toISOString(),
      status: commitRequested ? 'COMMIT_OUTCOME_REQUIRES_READ_ONLY_CHECK' : 'ABORTED_NO_COMMIT_REQUESTED',
      code: error.code || error.name, reason: error.message.split('\n')[0].slice(0, 180) });
    throw error;
  } finally { await db.end(); }
  try {
    const independentlyRead = await snapshot();
    assert.deepEqual(independentlyRead, apply ? details.after : ready.state, 'INDEPENDENT_STATE_MISMATCH');
    const check = connection();
    try {
      await check.connect();
      await check.query('begin isolation level repeatable read read only');
      assert.equal(sha(JSON.stringify(await functionState(check))),
        apply ? details.afterFunctionsSha256 : details.beforeFunctionsSha256, 'INDEPENDENT_FUNCTION_MISMATCH');
      assert.deepEqual(await safetyCatalog(check), details.catalogBefore, 'INDEPENDENT_SAFETY_CATALOG_MISMATCH');
      await check.query('rollback');
    } finally { await check.end(); }
    save(`${name}.json`, { taskId: 'C05', at: new Date().toISOString(),
      status: apply ? 'PASS_SCOPED_STAGING_MEDIA_REPAIR' : 'PASS_ROLLED_BACK_STAGING_REHEARSAL',
      projectRef: TARGET, scriptSha256, candidateSha256: ready.candidateSha256, committed,
      details, independentVerification: true,
      limits: ['Only the two approved function bodies and the 11 identified media rows plus one unprocessed queue row were changed.',
        'The two post-media links remain hidden because the parent posts are already deleted.',
        'Original failed preservation evidence and the separately recorded earlier Auth drift remain unchanged.',
        'No worker rerun, physical file deletion, new account, cron/flag change, production or mobile publication.',
        'This is scoped repair acceptance, not completion of C05 operations, alerts, restore or physical testing.'] });
    console.log(JSON.stringify({ status: apply ? 'PASS_SCOPED_STAGING_MEDIA_REPAIR' : 'PASS_ROLLED_BACK_STAGING_REHEARSAL',
      committed, ...details.changed, changedFunctions: 2,
      tablesChecked: Object.keys(details.after.tables).length, postLinksKeptHidden: 2 }));
  } catch (error) {
    save(`${name}-verification-failed.json`, { taskId: 'C05', at: new Date().toISOString(),
      status: 'INDEPENDENT_VERIFICATION_FAILED', committed, details,
      reason: error.message.split('\n')[0].slice(0, 180),
      next: 'Read-only investigation only; never repeat the repair blindly.' });
    throw error;
  }
}

module.exports = { validateAfter, validateFunctions, changeRows };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
