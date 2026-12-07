const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const email = 'kurdish.designer@gmail.com';

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (confirmedProjectRef !== projectRef) throw new Error('Target confirmation does not match');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid target database host');

async function authRequest(supabaseUrl, serviceRoleKey, endpoint, init = {}) {
  const response = await fetch(`${supabaseUrl}/auth/v1${endpoint}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Supabase Auth failed (${response.status}): ${body.message || body.msg || 'unknown error'}`);
  return body;
}

async function main() {
  const supabaseUrl = `https://${projectRef}.supabase.co`;
  const serviceRoleKey = new Entry('kurdlove-supabase-service-role', projectRef).getPassword();
  const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
  if (!serviceRoleKey || !databasePassword) throw new Error('Required Supabase credentials are missing');

  const passwordEntry = new Entry(`kurdlove-super-admin-${projectRef}`, email);
  let password = passwordEntry.getPassword();
  if (!password) {
    password = `${crypto.randomBytes(28).toString('base64url')}Aa!9`;
    passwordEntry.setPassword(password);
  }

  const existing = await authRequest(supabaseUrl, serviceRoleKey, '/admin/users?page=1&per_page=1000');
  let user = (existing.users || []).find((candidate) => String(candidate.email || '').toLowerCase() === email);
  let created = false;
  if (!user) {
    const result = await authRequest(supabaseUrl, serviceRoleKey, '/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: 'KurdLove Admin', account_purpose: 'production_super_admin' },
      }),
    });
    user = result.user || result;
    created = true;
  }
  if (!user?.id) throw new Error('Super admin Auth user id is missing');

  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(
      `update public.profiles set
         email = $2, display_name = 'KurdLove Admin', role = 'super_admin',
         status = 'active', is_synthetic_user = false, synthetic_source = null,
         profile_visibility = 'none', deleted_at = null, suspended_at = null,
         updated_at = now()
       where user_id = $1`,
      [user.id, email],
    );
    await client.query(
      `insert into public.user_settings (user_id, app_language, profile_visibility)
       values ($1, 'en', 'none')
       on conflict (user_id) do update set profile_visibility = 'none', updated_at = now()`,
      [user.id],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    if (created) await authRequest(supabaseUrl, serviceRoleKey, `/admin/users/${user.id}`, { method: 'DELETE' }).catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  console.log(JSON.stringify({ ok: true, projectRef, email, userId: user.id, created, role: 'super_admin', publicProfile: false }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
