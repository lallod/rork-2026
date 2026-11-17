#!/usr/bin/env node

const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'] });

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const requirePostActivationRun = args.includes('--require-post-activation-run');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage:
  pnpm supabase:deletion-worker-status
  pnpm supabase:deletion-worker-status -- --json
  pnpm supabase:deletion-worker-status -- --require-post-activation-run

Reads the protected account-deletion worker status without changing production data.
The strict flag also requires a successful ordinary run after activation.
`);
  process.exit(0);
}

const { ssl } = connectionOptions(process.env);

const password = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!password) throw new Error('Target database credential is missing');

function timestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function heartbeatState(status) {
  const generatedAt = timestamp(status.generatedAt);
  if (!generatedAt || typeof status.heartbeatStale !== 'boolean') return 'unknown';
  const heartbeat = status.heartbeat;
  if (heartbeat == null) return 'missing';
  if (typeof heartbeat !== 'object' || Array.isArray(heartbeat)) return 'unknown';
  const observedAt = Date.parse(generatedAt);
  const times = {};
  for (const field of ['lastStartedAt', 'lastSucceededAt', 'lastFailedAt']) {
    const parsed = timestamp(heartbeat[field]);
    if (heartbeat[field] != null && !parsed) return 'unknown';
    times[field] = parsed ? Date.parse(parsed) : null;
    if (times[field] !== null && times[field] > observedAt) return 'unknown';
  }
  if (times.lastSucceededAt === null) {
    return times.lastFailedAt !== null ? 'failed' : times.lastStartedAt !== null ? 'pending' : 'missing';
  }
  if (times.lastFailedAt !== null && times.lastFailedAt > times.lastSucceededAt) return 'failed';
  // The database reports stale=false for an absent heartbeat, so that flag alone is not health proof.
  if (status.heartbeatStale || observedAt - times.lastSucceededAt > 36 * 60 * 60 * 1000) return 'stale';
  return 'healthy';
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: 'postgres',
    ssl,
    connectionTimeoutMillis: 20_000,
  });

  await client.connect();
  try {
    await client.query('begin read only');
    const admin = await client.query(`
      select user_id
      from public.profiles
      where role = 'super_admin'
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by created_at
      limit 1
    `);
    const adminId = admin.rows[0]?.user_id;
    if (!adminId) throw new Error('No active real super admin is available for the protected status check');

    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [adminId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    const result = await client.query('select public.admin_account_deletion_worker_status() as status');
    const status = result.rows[0]?.status ?? {};
    await client.query('rollback');

    const safeStatus = {
      generatedAt: timestamp(status.generatedAt),
      deploymentVerified: status.deploymentVerified === true,
      postActivationRunConfirmed: status.postActivationRunConfirmed === true,
      heartbeatStale: status.heartbeatStale === true,
      heartbeatState: heartbeatState(status),
      activationStatus: status.activation?.status ?? null,
      activationCompletedAt: timestamp(status.activation?.completedAt),
      activationErrorCode: status.activation?.errorCode ?? null,
      scheduleConfigured: status.schedule?.configured === true,
      scheduleActive: status.schedule?.active === true,
      scheduleExpression: status.schedule?.expression ?? null,
      lastStartedAt: timestamp(status.heartbeat?.lastStartedAt),
      lastSucceededAt: timestamp(status.heartbeat?.lastSucceededAt),
      lastFailedAt: timestamp(status.heartbeat?.lastFailedAt),
      lastErrorCode: status.heartbeat?.lastErrorCode ?? null,
    };

    const failures = [];
    if (!safeStatus.deploymentVerified || safeStatus.activationStatus !== 'passed') failures.push('Deployment activation proof is not verified.');
    if (safeStatus.activationErrorCode) failures.push(`Activation reports error code ${safeStatus.activationErrorCode}.`);
    if (!safeStatus.scheduleConfigured || !safeStatus.scheduleActive) failures.push('Daily account-deletion schedule is not active.');
    if (safeStatus.scheduleExpression !== '17 3 * * *') failures.push(`Unexpected schedule expression: ${safeStatus.scheduleExpression || 'missing'}.`);
    if (safeStatus.heartbeatState !== 'healthy') {
      failures.push(`Account-deletion worker heartbeat is ${safeStatus.heartbeatState}; a recent successful run is required.`);
    }
    if (safeStatus.lastErrorCode) failures.push(`Latest heartbeat reports error code ${safeStatus.lastErrorCode}.`);
    if (requirePostActivationRun && !safeStatus.postActivationRunConfirmed) failures.push('No successful ordinary worker run has been confirmed after activation.');

    if (jsonMode) {
      console.log(JSON.stringify({ ok: failures.length === 0, requirePostActivationRun, status: safeStatus, failures }));
    } else {
      console.log('KurdLove account-deletion worker status');
      console.log(`- deployment verified: ${safeStatus.deploymentVerified ? 'yes' : 'no'}`);
      console.log(`- schedule: ${safeStatus.scheduleActive ? 'active' : 'inactive'} (${safeStatus.scheduleExpression || 'missing'} UTC)`);
      console.log(`- heartbeat: ${safeStatus.heartbeatState}`);
      console.log(`- last success: ${safeStatus.lastSucceededAt || 'never'}`);
      console.log(`- post-activation run confirmed: ${safeStatus.postActivationRunConfirmed ? 'yes' : 'no'}`);
      if (failures.length) {
        console.log('\nBlocked:');
        for (const failure of failures) console.log(`- ${failure}`);
      } else {
        console.log('\nAccount-deletion worker status passed.');
      }
    }

    if (failures.length) process.exitCode = 1;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
