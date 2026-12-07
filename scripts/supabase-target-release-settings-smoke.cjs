const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const root = path.resolve(__dirname, '..');
loadLocalTargetContext({ root });

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid target database host');

const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!databasePassword) throw new Error('Target database credential is missing');

function assert(value, message) {
  if (!value) throw new Error(message);
}

async function expectFailure(client, query, values, messageFragment) {
  await client.query('savepoint expected_failure');
  let failure = null;
  try {
    await client.query(query, values);
  } catch (error) {
    failure = error;
  }
  await client.query('rollback to savepoint expected_failure');
  await client.query('release savepoint expected_failure');
  assert(failure, `Expected database failure containing: ${messageFragment}`);
  assert(String(failure.message).includes(messageFragment), `Unexpected database failure: ${failure.message}`);
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });

  const checks = [];
  try {
    await client.connect();
    const before = await client.query("select * from public.release_settings where environment = 'production'");
    assert(before.rowCount === 1, 'Production release settings row is missing');
    const original = before.rows[0];
    const auditBefore = await client.query("select count(*)::integer count from public.admin_actions where action = 'release_settings_updated'");

    await client.query('begin');
    const operator = await client.query(`
      select user_id
      from public.profiles
      where role = 'super_admin'
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by created_at
      limit 1
    `);
    const operatorId = operator.rows[0]?.user_id;
    assert(operatorId, 'No active real super admin is available for release settings smoke');
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [operatorId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");

    await client.query("update public.profiles set role = 'admin'::public.user_role where user_id = $1", [operatorId]);
    await expectFailure(
      client,
      'select public.admin_update_release_settings($1::jsonb)',
      [JSON.stringify({ release_stage: original.release_stage })],
      'Only an active real super admin',
    );
    checks.push('ordinary_admin_write_denied');

    await client.query("update public.profiles set role = 'super_admin'::public.user_role where user_id = $1", [operatorId]);
    const auditInTransactionBefore = await client.query("select count(*)::integer count from public.admin_actions where action = 'release_settings_updated'");
    const save = await client.query('select saved.* from public.admin_update_release_settings($1::jsonb) saved', [JSON.stringify({ release_stage: original.release_stage })]);
    assert(save.rowCount === 1 && save.rows[0].release_stage === original.release_stage, 'Super admin release settings update did not return the saved row');
    const auditInTransactionAfter = await client.query("select count(*)::integer count from public.admin_actions where action = 'release_settings_updated'");
    assert(auditInTransactionAfter.rows[0].count === auditInTransactionBefore.rows[0].count + 1, 'Release settings update did not create one audit row');
    checks.push('super_admin_write_audited');

    const openCritical = await client.query("select count(*)::integer count from public.admin_launch_tasks where priority = 'critical' and status not in ('done', 'not_applicable')");
    if (openCritical.rows[0].count > 0) {
      await expectFailure(
        client,
        'select public.admin_update_release_settings($1::jsonb)',
        [JSON.stringify({
          release_stage: 'candidate',
          legal_entity_name: 'Rollback Release Smoke',
          legal_country: 'Norway',
          support_email: 'release-smoke@example.com',
          public_origin: 'https://release-smoke.invalid',
          ios_build_number: '1',
          ios_build_id: 'rollback-ios-build',
          ios_build_status: 'queued',
          android_version_code: 1,
          android_build_id: 'rollback-android-build',
          android_build_status: 'queued',
          release_commit_sha: 'deadbee',
        })],
        'ios_build_status_finished',
      );
      checks.push('candidate_stage_blocked_by_unfinished_native_builds');

      await client.query('select saved.* from public.admin_update_release_settings($1::jsonb) saved', [JSON.stringify({
        release_stage: 'candidate',
        legal_entity_name: 'Rollback Release Smoke',
        legal_country: 'Norway',
        support_email: 'release-smoke@example.com',
        public_origin: 'https://release-smoke.invalid',
        ios_build_number: '1',
        ios_build_id: 'rollback-ios-build',
        ios_build_status: 'finished',
        android_version_code: 1,
        android_build_id: 'rollback-android-build',
        android_build_status: 'finished',
        release_commit_sha: 'deadbee',
      })]);
      await expectFailure(
        client,
        'select public.admin_update_release_settings($1::jsonb)',
        [JSON.stringify({ release_stage: 'production' })],
        'open critical launch task(s)',
      );
      checks.push('production_stage_blocked_by_open_critical_tasks');
    }

    await expectFailure(
      client,
      'select public.admin_update_release_settings($1::jsonb)',
      [JSON.stringify({ unsupported_secret: 'must-not-be-accepted' })],
      'Unsupported release setting fields',
    );
    checks.push('unknown_fields_denied');

    await client.query('rollback');

    const after = await client.query("select * from public.release_settings where environment = 'production'");
    const auditAfter = await client.query("select count(*)::integer count from public.admin_actions where action = 'release_settings_updated'");
    assert(after.rows[0].updated_at.toISOString() === original.updated_at.toISOString(), 'Rollback-only release settings smoke changed the production row');
    assert(auditAfter.rows[0].count === auditBefore.rows[0].count, 'Rollback-only release settings smoke retained an audit row');
    checks.push('rollback_left_production_unchanged');

    console.log(JSON.stringify({ ok: true, projectRef, checks, openCriticalTasks: openCritical.rows[0].count }));
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
