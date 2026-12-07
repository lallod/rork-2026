const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const applyAuthConfig = process.argv.includes('--apply-auth-config');
const databaseOnly = process.argv.includes('--database-only');

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}
if (applyAuthConfig && process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
}
if (applyAuthConfig && databaseOnly) {
  throw new Error('--apply-auth-config cannot be combined with --database-only');
}

function credential(service) {
  const value = new Entry(service, projectRef).getPassword();
  if (!value) throw new Error(`Missing Windows credential: ${service}`);
  return value;
}

function managementCredential() {
  return new Entry('Supabase CLI', 'supabase').getPassword()
    || credential('kurdlove-supabase-cli');
}

async function managementRequest(path, init = {}) {
  const response = await fetch(`https://api.supabase.com/v1${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${managementCredential()}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase Management API ${response.status}: ${await response.text()}`);
  }
  return response.status === 204 ? null : response.json();
}

async function databaseAudit() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: credential('kurdlove-supabase'),
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();
  try {
    const result = await client.query(`
      select
        (select count(*)::int from supabase_migrations.schema_migrations) as migrations,
        (select count(*)::int from auth.users) as auth_users,
        (select count(*)::int from public.profiles) as profiles,
        (select count(*)::int from public.profiles where is_synthetic_user is true) as synthetic_profiles,
        (select count(*)::int from public.synthetic_photo_pool) as hosted_photos,
        (select count(*)::int from storage.buckets) as storage_buckets,
        (select count(*)::int from storage.objects) as storage_objects,
        (select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects) as storage_bytes,
        pg_database_size(current_database())::bigint as database_bytes,
        (select count(*)::int from pg_tables where schemaname = 'public' and rowsecurity is false) as public_tables_without_rls,
        (select count(*)::int from public.profiles where role = 'super_admin' and status = 'active') as active_super_admins
    `);
    const bucketRows = await client.query(`
      select id, public, file_size_limit
      from storage.buckets
      order by id
    `);
    const photoStatuses = await client.query(`
      select coalesce(status, '<null>') as status, count(*)::int as count
      from public.synthetic_photo_pool
      group by status
      order by status
    `);
    const tablesWithoutRls = await client.query(`
      select tablename
      from pg_tables
      where schemaname = 'public' and rowsecurity is false
      order by tablename
    `);
    return {
      ...result.rows[0],
      photo_statuses: photoStatuses.rows,
      tables_without_rls: tablesWithoutRls.rows.map((row) => row.tablename),
      buckets: bucketRows.rows,
    };
  } finally {
    await client.end();
  }
}

async function main() {
  if (databaseOnly) {
    const database = await databaseAudit();
    console.log(JSON.stringify({
      ok: true,
      projectRef,
      mode: 'database-only',
      database,
    }, null, 2));
    return;
  }

  const desiredRedirects = [
    'kurdlove://**',
    'https://kurdlove-beta.pages.dev/auth',
    'http://localhost:8091/**',
    'http://127.0.0.1:8091/**',
    'http://localhost:3000/**',
    'http://127.0.0.1:3000/**',
  ].join(',');

  if (applyAuthConfig) {
    await managementRequest(`/projects/${projectRef}/config/auth`, {
      method: 'PATCH',
      body: JSON.stringify({
        uri_allow_list: desiredRedirects,
        password_min_length: 12,
      }),
    });
  }

  const [authConfig, functions, secrets, database] = await Promise.all([
    managementRequest(`/projects/${projectRef}/config/auth`),
    managementRequest(`/projects/${projectRef}/functions`),
    managementRequest(`/projects/${projectRef}/secrets`),
    databaseAudit(),
  ]);

  console.log(JSON.stringify({
    ok: true,
    projectRef,
    auth: {
      siteUrl: authConfig.site_url,
      redirects: authConfig.uri_allow_list,
      emailConfirmationRequired: authConfig.mailer_autoconfirm === false,
      passwordMinLength: authConfig.password_min_length,
    },
    edgeFunctions: Array.isArray(functions) ? functions.length : 0,
    secretNames: Array.isArray(secrets) ? secrets.map((item) => item.name).sort() : [],
    database,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
