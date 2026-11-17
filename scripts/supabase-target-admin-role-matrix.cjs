const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const root = path.resolve(__dirname, '..');
loadLocalTargetContext({ root });
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid target database host');

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
const serviceRoleKey = new Entry('kurdlove-supabase-service-role', projectRef).getPassword();
const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!anonKey || !serviceRoleKey || !databasePassword) throw new Error('Required target credentials are missing');

async function request(url, { token, service = false, body, expected, method = 'POST' } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: service ? serviceRoleKey : anonKey,
      authorization: `Bearer ${service ? serviceRoleKey : token || anonKey}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (expected !== undefined && response.status !== expected) {
    throw new Error(`${url} returned ${response.status}; expected ${expected}: ${payload.message || payload.msg || 'unknown error'}`);
  }
  return { status: response.status, payload };
}

function decodeJwtPayload(token) {
  const part = token.split('.')[1];
  if (!part) return {};
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function main() {
  const suffix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const email = `admin-matrix-${suffix}@example.com`;
  const password = `${crypto.randomBytes(24).toString('base64url')}Aa1!`;
  let userId = null;
  let client = null;
  const checks = [];

  try {
    const created = await request(`${baseUrl}/auth/v1/admin/users`, {
      service: true,
      expected: 200,
      body: { email, password, email_confirm: true, user_metadata: { account_purpose: 'disposable_admin_role_matrix' } },
    });
    userId = created.payload.id;
    if (!userId) throw new Error('Disposable admin matrix account was not created');

    const session = await request(`${baseUrl}/auth/v1/token?grant_type=password`, {
      expected: 200,
      body: { email, password },
    });
    const accessToken = session.payload.access_token;
    if (!accessToken) throw new Error('Disposable admin matrix sign-in failed');
    const jwtPayload = decodeJwtPayload(accessToken);

    client = new Client({
      host,
      port: 5432,
      user: `postgres.${projectRef}`,
      password: databasePassword,
      database: 'postgres',
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 20_000,
    });
    await client.connect();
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
    if (!operatorId) throw new Error('No active real super admin is available for the role matrix');
    await client.query("select set_config('request.jwt.claim.sub', $1, false)", [operatorId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', false)");

    const updateProfile = async ({ role, status = 'active', deleted = false, synthetic = false }) => {
      await client.query(`
        update public.profiles
        set role = $2::public.user_role,
            status = $3::public.profile_status,
            deleted_at = case when $4 then now() else null end,
            is_synthetic_user = $5,
            profile_visibility = 'none'
        where user_id = $1
      `, [userId, role, status, deleted, synthetic]);
    };

    const ordinaryEndpoint = `${baseUrl}/functions/v1/admin-update-user-status`;
    const superEndpoint = `${baseUrl}/functions/v1/admin-create-synthetic-users`;

    await request(ordinaryEndpoint, { expected: 401, body: {} });
    checks.push('missing_token_denied');

    await request(ordinaryEndpoint, { token: 'invalid.token.value', expected: 401, body: {} });
    checks.push('invalid_token_denied');

    await updateProfile({ role: 'member', status: 'active' });
    await request(ordinaryEndpoint, { token: accessToken, expected: 403, body: {} });
    checks.push('member_denied');

    await updateProfile({ role: 'admin', status: 'active' });
    await request(ordinaryEndpoint, { token: accessToken, expected: 400, body: {} });
    checks.push('active_admin_allowed');
    await request(superEndpoint, { token: accessToken, expected: 403, body: { mode: 'dry_run' } });
    checks.push('ordinary_admin_super_route_denied');

    await updateProfile({ role: 'super_admin', status: 'active' });
    await request(ordinaryEndpoint, { token: accessToken, expected: 400, body: {} });
    await request(superEndpoint, { token: accessToken, expected: 410, body: { mode: 'dry_run' } });
    checks.push('active_super_admin_allowed');

    await updateProfile({ role: 'admin', status: 'suspended' });
    await request(ordinaryEndpoint, { token: accessToken, expected: 403, body: {} });
    checks.push('suspended_admin_denied');

    await updateProfile({ role: 'admin', status: 'deleted', deleted: true });
    await request(ordinaryEndpoint, { token: accessToken, expected: 403, body: {} });
    checks.push('deleted_admin_denied');

    let syntheticActivationRejected = false;
    try {
      await updateProfile({ role: 'admin', status: 'active', synthetic: true });
    } catch (error) {
      syntheticActivationRejected = String(error?.message || error).includes('Synthetic users cannot be activated');
    }
    if (!syntheticActivationRejected) throw new Error('Synthetic admin activation was not rejected by the database guard');
    checks.push('synthetic_admin_activation_denied');
    await updateProfile({ role: 'admin', status: 'incomplete', synthetic: true });
    await request(ordinaryEndpoint, { token: accessToken, expected: 403, body: {} });
    checks.push('synthetic_admin_denied');

    const sharedAuthSource = fs.readFileSync(path.join(root, 'supabase/functions/_shared/supabase.ts'), 'utf8');
    for (const marker of ['ADMIN_REQUIRE_MFA', 'getJwtAssuranceLevel(request) !== "aal2"', 'Admin multi-factor authentication is required']) {
      if (!sharedAuthSource.includes(marker)) throw new Error(`Missing MFA enforcement marker: ${marker}`);
    }
    checks.push('mfa_enforcement_source_guarded');

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      checks,
      passwordSessionAal: jwtPayload.aal || null,
      runtimeMfaAal2Verified: false,
      remainingMfaWork: 'Enroll a real admin factor, enable ADMIN_REQUIRE_MFA, and verify aal2 plus recovery on a physical device.',
    }));
  } finally {
    if (client) await client.end().catch(() => {});
    if (userId) {
      await request(`${baseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        service: true,
        method: 'DELETE',
        expected: 200,
      }).catch(() => {});
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
