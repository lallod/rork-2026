const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const rootDir = path.resolve(__dirname, '..');
loadLocalTargetContext({
  root: rootDir,
  allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'],
});
const migrationsDir = path.join(rootDir, 'supabase', 'migrations');
const reportDir = path.join(rootDir, 'tmp', 'supabase-migration');
const reportPath = path.join(reportDir, 'target-migrations.json');
const apply = process.argv.includes('--apply');
const check = process.argv.includes('--check');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

function assertTarget() {
  if (process.argv.slice(2).some((arg) => !['--apply', '--check'].includes(arg)) || (apply && check)) {
    throw new Error('Use --apply or --check, never both');
  }
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
    throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
  }
  if (!host || !host.endsWith('.pooler.supabase.com')) {
    throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
  }
  if (apply && confirmedProjectRef !== projectRef) {
    throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
  }
}

function migrationConnectionOptions(env, shouldApply) {
  if (shouldApply && env.SUPABASE_TARGET_CONFIRM !== env.SUPABASE_TARGET_PROJECT_REF) {
    throw new Error('Write target confirmation required');
  }
  const options = connectionOptions(env);
  return { ...options, ...(shouldApply ? { options: '-c default_transaction_read_only=off', statement_timeout: 180_000 } : {}) };
}

function migrationCheckStatus(remaining, shouldCheck) {
  return !shouldCheck || remaining.length === 0;
}

function readMigrations() {
  return fs
    .readdirSync(migrationsDir)
    .filter((name) => /^\d+_.+\.sql$/u.test(name))
    .sort()
    .map((fileName) => {
      const separator = fileName.indexOf('_');
      return {
        fileName,
        version: fileName.slice(0, separator),
        name: fileName.slice(separator + 1, -4),
        sql: fs.readFileSync(path.join(migrationsDir, fileName), 'utf8'),
      };
    });
}

async function ensureMigrationHistory(client) {
  await client.query('create schema if not exists supabase_migrations');
  await client.query(`
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    )
  `);
  await client.query(
    'alter table supabase_migrations.schema_migrations add column if not exists statements text[]',
  );
  await client.query(
    'alter table supabase_migrations.schema_migrations add column if not exists name text',
  );
}

async function main() {
  assertTarget();
  const migrations = readMigrations();
  if (migrations.length === 0) throw new Error('No local Supabase migrations found');

  const password = new Entry('kurdlove-supabase', projectRef).getPassword();
  if (!password) throw new Error('Target database password was not found in Windows Credential Manager');

  const client = new Client({
    ...migrationConnectionOptions(process.env, apply),
    password,
  });

  const startedAt = new Date().toISOString();
  const appliedNow = [];
  try {
    await client.connect();
    if (!apply) await client.query('begin isolation level repeatable read read only');
    if (apply) await ensureMigrationHistory(client);
    const historyTable = await client.query(
      "select to_regclass('supabase_migrations.schema_migrations') as relation",
    );
    const history = historyTable.rows[0]?.relation
      ? await client.query('select version from supabase_migrations.schema_migrations order by version')
      : { rows: [], rowCount: 0 };
    const appliedVersions = new Set(history.rows.map((row) => String(row.version)));
    const pending = migrations.filter((migration) => !appliedVersions.has(migration.version));

    if (apply) {
      for (const migration of pending) {
        await client.query('begin');
        try {
          await client.query("set local statement_timeout = '180s'");
          await client.query(migration.sql);
          await client.query(
            `insert into supabase_migrations.schema_migrations (version, statements, name)
             values ($1, $2::text[], $3)`,
            [migration.version, [migration.sql], migration.name],
          );
          await client.query('commit');
          appliedNow.push(migration.fileName);
          console.log(`applied ${migration.fileName}`);
        } catch (error) {
          await client.query('rollback');
          throw new Error(
            `Migration failed at ${migration.fileName}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    const finalHistory = apply
      ? await client.query('select version, name from supabase_migrations.schema_migrations order by version')
      : history;
    const finalVersions = new Set(finalHistory.rows.map((row) => String(row.version)));
    const remaining = migrations
      .filter((migration) => !finalVersions.has(migration.version))
      .map((migration) => migration.fileName);
    const report = {
      generatedAt: new Date().toISOString(),
      startedAt,
      projectRef,
      host,
      mode: apply ? 'apply' : check ? 'check' : 'plan',
      localMigrationCount: migrations.length,
      previouslyAppliedCount: history.rowCount,
      appliedNow,
      remaining,
      databaseHistoryCount: finalHistory.rowCount,
      upToDate: remaining.length === 0,
    };
    if (!apply) await client.query('rollback');

    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        ok: migrationCheckStatus(remaining, check),
        upToDate: report.upToDate,
        mode: report.mode,
        projectRef,
        local: migrations.length,
        previouslyApplied: history.rowCount,
        appliedNow: appliedNow.length,
        remaining: remaining.length,
        report: path.relative(rootDir, reportPath),
      }),
    );
    if (!migrationCheckStatus(remaining, check)) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

module.exports = { migrationConnectionOptions, migrationCheckStatus };
if (require.main === module) main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
