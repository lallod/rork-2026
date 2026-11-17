const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const args = process.argv.slice(2);
const valueFor = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? '' : String(args[index + 1] || '').trim();
};

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const slug = valueFor('--slug');
const status = valueFor('--status');
const notes = valueFor('--notes');
const evidence = valueFor('--evidence');
const allowedStatuses = new Set(['todo', 'in_progress', 'blocked', 'done', 'not_applicable']);

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid target database host');
if (!/^[a-z0-9-]{3,80}$/u.test(slug)) throw new Error('A valid --slug is required');
if (!allowedStatuses.has(status)) throw new Error('A valid --status is required');
if (notes.length > 2000 || evidence.length > 1000) throw new Error('Launch task notes or evidence are too long');

const password = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!password) throw new Error('Target database credential is missing');

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });

  await client.connect();
  try {
    await client.query('begin');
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
    if (!adminId) throw new Error('No active real super admin is available for launch audit attribution');

    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [adminId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    const updated = await client.query(`
      update public.admin_launch_tasks
      set status = $2,
          notes = case when $3 = '' then notes else $3 end,
          evidence = case when $4 = '' then evidence else $4 end,
          updated_by = $5
      where slug = $1
      returning slug, status, updated_at
    `, [slug, status, notes, evidence, adminId]);

    if (updated.rowCount !== 1) throw new Error(`Launch task not found: ${slug}`);
    await client.query('commit');
    console.log(JSON.stringify({ ok: true, task: updated.rows[0] }));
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
