const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, 'apps', 'api', '.env');
const outputDir = path.join(rootDir, 'tmp', 'supabase-migration');
const outputPath = path.join(outputDir, 'source-inventory.json');
const supabaseConfigPath = path.join(rootDir, 'supabase', 'config.toml');

function parseEnvFile(filePath) {
  const values = {};
  const source = fs.readFileSync(filePath, 'utf8');

  for (const rawLine of source.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match) continue;

    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }

  return values;
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function relationExists(client, schema, relation) {
  const result = await client.query(
    `select to_regclass($1) is not null as exists`,
    [`${schema}.${relation}`],
  );
  return result.rows[0]?.exists === true;
}

async function main() {
  const env = parseEnvFile(envPath);
  const connectionString = env.DIRECT_URL || env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DIRECT_URL or DATABASE_URL is required in apps/api/.env');
  }

  const databaseUrl = new URL(connectionString);
  if (!databaseUrl.hostname.endsWith('.supabase.co')) {
    throw new Error('Inventory only accepts a hosted Supabase database URL');
  }

  const configSource = fs.readFileSync(supabaseConfigPath, 'utf8');
  const configuredProject = /^project_id\s*=\s*["']([^"']+)["']/mu.exec(configSource)?.[1];
  const connectionProject = databaseUrl.hostname.match(
    /^(?:db\.)?([a-z0-9]{20})\.supabase\.co$/u,
  )?.[1];
  const expectedProject = process.env.SUPABASE_SOURCE_PROJECT_REF || configuredProject;

  if (!connectionProject || !expectedProject || connectionProject !== expectedProject) {
    throw new Error(
      `Refusing inventory: database URL targets ${connectionProject || 'unknown'}, expected ${expectedProject || 'unknown'}`,
    );
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query('begin transaction read only');
    await client.query(`set local statement_timeout = '60s'`);

    const database = await client.query(`
      select
        current_database() as name,
        current_setting('server_version') as server_version,
        pg_database_size(current_database())::bigint as size_bytes
    `);

    const tables = await client.query(`
      select
        schemaname as schema,
        relname as table_name,
        n_live_tup::bigint as estimated_rows,
        pg_total_relation_size(format('%I.%I', schemaname, relname)::regclass)::bigint as total_bytes
      from pg_stat_user_tables
      where schemaname in ('public', 'auth', 'storage', 'supabase_migrations')
      order by pg_total_relation_size(format('%I.%I', schemaname, relname)::regclass) desc
    `);

    const profilesColumns = await client.query(`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles'
      order by ordinal_position
    `);
    const profileColumnNames = new Set(profilesColumns.rows.map((row) => row.column_name));

    let profileCounts = null;
    if (await relationExists(client, 'public', 'profiles')) {
      const syntheticExpression = profileColumnNames.has('is_synthetic')
        ? `count(*) filter (where is_synthetic is true)::bigint`
        : `0::bigint`;
      const activeExpression = profileColumnNames.has('status')
        ? `count(*) filter (where status = 'active')::bigint`
        : `count(*)::bigint`;
      const launchReadyExpression = profileColumnNames.has('is_launch_ready')
        ? `count(*) filter (where is_launch_ready is true)::bigint`
        : `0::bigint`;

      const result = await client.query(`
        select
          count(*)::bigint as total,
          ${syntheticExpression} as synthetic,
          ${activeExpression} as active,
          ${launchReadyExpression} as launch_ready
        from public.profiles
      `);
      profileCounts = result.rows[0];
    }

    let authUsers = null;
    if (await relationExists(client, 'auth', 'users')) {
      const result = await client.query(`select count(*)::bigint as total from auth.users`);
      authUsers = result.rows[0]?.total ?? '0';
    }

    let storage = [];
    if (await relationExists(client, 'storage', 'objects')) {
      const result = await client.query(`
        select
          bucket_id,
          count(*)::bigint as object_count,
          coalesce(sum(
            case
              when coalesce(metadata->>'size', '') ~ '^[0-9]+$'
              then (metadata->>'size')::bigint
              else 0
            end
          ), 0)::bigint as metadata_size_bytes
        from storage.objects
        group by bucket_id
        order by metadata_size_bytes desc, bucket_id
      `);
      storage = result.rows;
    }

    let appliedMigrations = [];
    if (await relationExists(client, 'supabase_migrations', 'schema_migrations')) {
      const result = await client.query(`
        select version, name
        from supabase_migrations.schema_migrations
        order by version
      `);
      appliedMigrations = result.rows;
    }

    const localMigrations = fs
      .readdirSync(path.join(rootDir, 'supabase', 'migrations'))
      .filter((name) => name.endsWith('.sql'))
      .sort();

    await client.query('commit');

    const inventory = {
      generatedAt: new Date().toISOString(),
      sourceProjectRef: connectionProject,
      database: database.rows[0],
      auth: { users: authUsers },
      profiles: profileCounts,
      storage,
      tables: tables.rows,
      migrations: {
        applied: appliedMigrations,
        localFiles: localMigrations,
      },
    };

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(inventory, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });

    const storageBytes = storage.reduce(
      (sum, bucket) => sum + Number(bucket.metadata_size_bytes || 0),
      0,
    );
    console.log(
      JSON.stringify({
        ok: true,
        report: path.relative(rootDir, outputPath),
        databaseBytes: Number(inventory.database.size_bytes),
        authUsers: Number(authUsers || 0),
        profiles: profileCounts,
        storageObjects: storage.reduce(
          (sum, bucket) => sum + Number(bucket.object_count || 0),
          0,
        ),
        storageBytes,
        tables: tables.rowCount,
        appliedMigrations: appliedMigrations.length,
        localMigrations: localMigrations.length,
      }),
    );
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {}
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
