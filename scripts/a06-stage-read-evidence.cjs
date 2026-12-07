const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { assessInventory } = require('./lib/edge-deployment-inventory.cjs');

const ROOT = path.resolve(__dirname, '..');

function fileList(directory, prefix = '') {
  return fs.readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink()) throw new Error('Source snapshots must not contain symbolic links');
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? fileList(directory, relative) : [relative];
  }).sort();
}

function compareSources(local, downloaded) {
  const localFiles = fileList(local);
  const remoteFiles = fileList(downloaded);
  return [...new Set([...localFiles, ...remoteFiles])].sort().map((file) => {
    const left = localFiles.includes(file) ? fs.readFileSync(path.join(local, file)) : null;
    const right = remoteFiles.includes(file) ? fs.readFileSync(path.join(downloaded, file)) : null;
    return { file, localSha256: left && hash(left), downloadedSha256: right && hash(right),
      byteIdentical: Boolean(left && right && left.equals(right)) };
  });
}

async function readMetadata(client) {
  const read = (text) => client.query({ text, queryMode: 'extended' });
  await client.query('begin isolation level repeatable read read only');
  try {
    const { rows: buckets } = await read(`select id, public, file_size_limit, allowed_mime_types
      from storage.buckets order by id`);
    const { rows: [relations] } = await read(`select to_regclass('cron.job') is not null as cron_available`);
    const { rows: jobs } = relations.cron_available ? await read(`select jobname, schedule, active, database,
      command like '%process-account-deletions%' as mentions_account_worker,
      command like '%process-media-deletions%' as mentions_media_worker
      from cron.job order by jobname, jobid`) : { rows: [] };
    const { rows: heartbeats } = await read(`select operation_key, last_started_at, last_succeeded_at, last_failed_at
      from public.operations_heartbeats where operation_key in ('account_deletion_worker', 'media_deletion_worker')
      order by operation_key`);
    const { rows: [counts] } = await read(`select
      (select count(*)::int from public.data_retention_policies where status = 'draft') as draft_retention_policies,
      (select count(*)::int from public.account_deletion_requests
        where status in ('requested', 'failed') and scheduled_for <= now()) as due_account_deletions,
      (select count(*)::int from public.account_deletion_worker_activations where status = 'passed') as passed_worker_activations,
      current_setting('transaction_read_only') as read_only`);
    if (counts.read_only !== 'on') throw new Error('Metadata query requires a read-only transaction');
    await client.query('rollback');
    return { buckets, cronAvailable: relations.cron_available, jobs, heartbeats, counts,
      workerInvoked: false, schedulerChanged: false, bucketConfigurationChanged: false };
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function main() {
  if (process.argv.length !== 2) throw new Error('This read-only evidence collector accepts no arguments');
  const options = packageConnectionOptions(process.env);
  const local = path.join(ROOT, 'supabase', 'functions');
  const downloaded = path.join(ROOT, 'tmp', 'a06-edge-source-2026-09-28', 'supabase', 'functions');
  const isolated = path.join(ROOT, 'tmp', 'a06-account-worker-source-2026-09-28', 'supabase', 'functions');
  const sources = compareSources(local, downloaded);
  const isolatedWorker = fileList(isolated).map((file) => ({
    file, localSha256: hash(fs.readFileSync(path.join(local, file))),
    downloadedSha256: hash(fs.readFileSync(path.join(isolated, file))),
    byteIdentical: fs.readFileSync(path.join(local, file)).equals(fs.readFileSync(path.join(isolated, file))),
  }));
  if (!isolatedWorker.some((entry) => entry.file === 'process-account-deletions/index.ts')) {
    throw new Error('An isolated downloaded account-worker snapshot is required');
  }
  const localFunctions = fs.readdirSync(local, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_')).map((entry) => entry.name).sort();
  const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'supabase';
  const args = process.platform === 'win32'
    ? ['/d', '/s', '/c', `supabase functions list --project-ref ${STAGING_REF} --output json`]
    : ['functions', 'list', '--project-ref', STAGING_REF, '--output', 'json'];
  const inventory = assessInventory(localFunctions, JSON.parse(execFileSync(executable, args, {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 5 * 1024 * 1024, windowsHide: true,
  })));
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  if (!password) throw new Error('Staging database credential is unavailable');
  const client = new Client({ ...options, password });
  try {
    await client.connect();
    const metadata = await readMetadata(client);
    const result = {
      task: 'A06', generatedAt: new Date().toISOString(), projectRef: STAGING_REF,
      mode: 'read-only source comparison and operational metadata', inventory, sources, isolatedWorker, metadata,
      scope: {
        runtimeBehaviorVerified: false,
        fullCompiledBundlesCompared: false,
        sourceOrigin: 'Supabase CLI download --use-api, explicit staging ref; all-function snapshot plus isolated account-worker snapshot',
        sharedFilesLimitation: 'The combined download can overwrite shared paths. Only the isolated account-worker download independently identifies its shared files.',
        bucketLimit: 'Configuration only; owner/non-owner signing and content-policy behavior remain A06 tests.',
        schedulerLimit: 'Metadata only; no scheduled run, endpoint call or deletion worker was triggered.',
      },
    };
    const output = path.join(ROOT, 'docs', 'verification', 'a06-staging-preflight-2026-09-28', 'read-evidence.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify({
      projectRef: STAGING_REF, localFunctions: inventory.localCount, deployedFunctions: inventory.deployedCount,
      downloadedSourceFiles: sources.length, byteIdenticalFiles: sources.filter((entry) => entry.byteIdentical).length,
      isolatedWorkerFiles: isolatedWorker.length, isolatedWorkerIdentical: isolatedWorker.every((entry) => entry.byteIdentical),
      buckets: metadata.buckets.length, cronJobs: metadata.jobs.length,
      dueAccountDeletions: metadata.counts.due_account_deletions,
      draftRetentionPolicies: metadata.counts.draft_retention_policies,
      report: path.relative(ROOT, output), runtimeBehaviorVerified: false,
    }));
  } finally {
    await client.end();
  }
}

module.exports = { compareSources, readMetadata };
if (require.main === module) main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
