const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { evaluate, envelope } = require('../supabase/candidates/c05-operational-alert/evaluate.cjs');
const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const SOURCE = 'supabase/candidates/c05-operational-alert/evaluate.cjs';
const TABLES = ['operations_heartbeats', 'account_deletion_requests', 'account_deletion_worker_activations', 'feature_flags'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function readOnly() {
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const tables = {};
    for (const table of TABLES) {
      tables[table] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
        string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
        from public.${table} t`)).rows[0];
    }
    const heartbeatRows = (await db.query(`select last_started_at,last_succeeded_at,last_failed_at
      from public.operations_heartbeats where operation_key='account_deletion_worker'`)).rows;
    assert.ok(heartbeatRows.length <= 1);
    const heartbeat = heartbeatRows.length ? {
      lastStartedAt: heartbeatRows[0].last_started_at?.toISOString() ?? null,
      lastSucceededAt: heartbeatRows[0].last_succeeded_at?.toISOString() ?? null,
      lastFailedAt: heartbeatRows[0].last_failed_at?.toISOString() ?? null,
    } : null;
    const queue = (await db.query(`select
      count(*) filter(where status in ('requested','failed') and scheduled_for<=now())::int due,
      count(*) filter(where status='failed')::int failed,
      count(*) filter(where status='processing' and updated_at<now()-interval '30 minutes')::int "staleProcessing"
      from public.account_deletion_requests`)).rows[0];
    const hasCron = (await db.query("select to_regclass('cron.job') is not null present")).rows[0].present;
    const schedule = hasCron ? (await db.query(`select count(*)::int configured,
      count(*) filter(where active)::int active from cron.job
      where jobname='kurdlove-account-deletion-daily'`)).rows[0] : { configured: 0, active: 0 };
    const scheduleFingerprint = hasCron ? (await db.query(`select count(*)::int count,encode(sha256(convert_to(
      coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from cron.job t`)).rows[0] : null;
    const observedAt = (await db.query('select now() observed_at')).rows[0].observed_at.toISOString();
    await db.query('rollback');
    return { tables, scheduleFingerprint, schedule,
      observation: { operation: 'account_deletion_worker', observedAt,
        scheduleExpected: schedule.active > 0, heartbeat, queue } };
  } finally { await db.end(); }
}

async function main() {
  assert.equal(process.argv.length, 2, 'READ_ONLY_NO_ARGUMENTS');
  const checks = JSON.parse(fs.readFileSync(`${OUT}/local-checks-v2.json`, 'utf8'));
  assert.equal(checks.sourceSha256, hash(fs.readFileSync(SOURCE)));
  assert.equal(checks.status, 'PASS_LOCAL_ALERT_CANDIDATE');
  const before = await readOnly();
  const result = evaluate(before.observation, new Date().toISOString());
  assert.notEqual(result.code, 'observation_invalid', 'INVALID_LIVE_OBSERVATION');
  const proposedAlert = envelope(result, 'staging', new Date().toISOString());
  const after = await readOnly();
  assert.deepEqual(after.tables, before.tables, 'OPERATION_TABLE_CHANGED_DURING_READ');
  assert.deepEqual(after.scheduleFingerprint, before.scheduleFingerprint, 'SCHEDULE_CHANGED_DURING_READ');
  fs.writeFileSync(`${OUT}/read-only-status.json`, JSON.stringify({
    taskId: 'C05', at: new Date().toISOString(), status: 'READ_ONLY_OPERATIONAL_OBSERVATION_COMPLETE',
    projectRef: 'jajzwkfwuoxkvisvznet', sourceSha256: checks.sourceSha256,
    observation: before.observation, evaluation: result, proposedAlert,
    schedule: before.schedule, unchangedTables: after.tables, unchangedSchedule: after.scheduleFingerprint,
    providerAccess: 'Browser safety rejected opening the private Sentry organization. Exact read-only owner approval requested; no workaround or alternative access used.',
    externalEventsSent: 0, liveActivation: false,
    limits: ['Only the account-deletion operational-alert slice is evaluated. Media-worker behavior is not newly certified.',
      'No raw worker error, summary, member identifiers, email, storage path or database credential enters the alert candidate.',
      'No job is replayed, no heartbeat is written, and no schedule/flag/backend setting is changed.',
      'Actual provider rules, free-tier entitlement, transport, durable notification state and external receipt remain unverified.'],
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'READ_ONLY_OPERATIONAL_OBSERVATION_COMPLETE',
    workerState: result.state, proposedAlert: result.code, externalEventsSent: 0,
    unchangedTables: TABLES.length, activeSchedules: before.schedule.active }));
}
main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
