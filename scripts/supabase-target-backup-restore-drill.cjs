const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const root = path.resolve(__dirname, '..');
loadLocalTargetContext({ root, allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'] });
const outputDir = path.join(root, 'tmp', 'backup-restore');
const outputPath = path.join(outputDir, 'latest-drill.json');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const { ssl } = connectionOptions(process.env);

const password = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!password) throw new Error('Target database credential is missing');

const restoreTables = [
  'profile_option_groups',
  'profile_options',
  'service_category_options',
  'event_categories',
  'question_categories',
  'report_categories',
  'membership_plans',
  'feature_flags',
  'safety_content_pages',
  'app_content_blocks',
];

function quoteIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/u.test(value)) throw new Error(`Unsafe SQL identifier: ${value}`);
  return `"${value}"`;
}

async function tableDigest(client, schema, table) {
  const relation = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
  const result = await client.query(`
    select
      count(*)::integer as row_count,
      md5(coalesce(string_agg(row_hash, '' order by row_hash), '')) as digest
    from (
      select md5(to_jsonb(source_row)::text) as row_hash
      from ${relation} source_row
    ) rows
  `);
  return result.rows[0];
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
  const startedAt = new Date().toISOString();
  const tableResults = [];
  try {
    const inventory = await client.query(`
      select
        (select count(*)::integer from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') as public_tables,
        (select count(*)::integer from pg_policies where schemaname = 'public') as rls_policies,
        (select count(*)::integer from supabase_migrations.schema_migrations) as migrations,
        (select max(version) from supabase_migrations.schema_migrations) as latest_migration,
        (select count(*)::integer from storage.buckets) as storage_buckets,
        (select count(*)::integer from storage.objects) as storage_objects,
        (select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects where metadata ? 'size') as storage_bytes
    `);

    await client.query('begin');
    await client.query("set local statement_timeout = '120s'");
    for (let index = 0; index < restoreTables.length; index += 1) {
      const table = restoreTables[index];
      const source = await tableDigest(client, 'public', table);
      const temporaryTable = `restore_probe_${index + 1}`;
      await client.query(`create temporary table ${quoteIdentifier(temporaryTable)} on commit drop as table public.${quoteIdentifier(table)}`);
      const restored = await tableDigest(client, 'pg_temp', temporaryTable);
      const matches = source.row_count === restored.row_count && source.digest === restored.digest;
      tableResults.push({ table, source, restored, matches });
      if (!matches) throw new Error(`Restore digest mismatch for ${table}`);
    }
    await client.query('rollback');

    const report = {
      ok: tableResults.every((row) => row.matches),
      projectRef,
      startedAt,
      completedAt: new Date().toISOString(),
      inventory: inventory.rows[0],
      transactionRestoreTables: tableResults,
      privateUserRowsExported: false,
      fullExternalRestorePending: true,
      remainingWork: 'Restore a provider-generated logical backup into a separate non-production Supabase project and verify auth plus storage ownership.',
    };
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    console.log(JSON.stringify({
      ok: report.ok,
      projectRef,
      tablesVerified: tableResults.length,
      migrations: report.inventory.migrations,
      latestMigration: report.inventory.latest_migration,
      storageObjects: report.inventory.storage_objects,
      fullExternalRestorePending: true,
      report: path.relative(root, outputPath),
    }));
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
