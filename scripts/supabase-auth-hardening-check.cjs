const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const root = path.resolve(__dirname, '..');
loadLocalTargetContext({ root });

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !host) throw new Error('Supabase target context is incomplete');

function credential(service, required = true) {
  const value = new Entry(service, projectRef).getPassword();
  if (!value && required) throw new Error(`Missing Windows credential: ${service}`);
  return value || '';
}

async function readDatabaseProof() {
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
        to_regprocedure('public.hook_restrict_signup_to_pending_beta_invite(jsonb)') is not null as invite_hook_function_exists,
        exists (
          select 1
          from supabase_migrations.schema_migrations
          where version = '202608020002'
        ) as invite_hook_migration_applied
    `);
    return result.rows[0];
  } finally {
    await client.end();
  }
}

async function readPublicSettings() {
  const response = await fetch(`https://${projectRef}.supabase.co/auth/v1/settings`, {
    headers: { apikey: credential('kurdlove-supabase-anon') },
  });
  if (!response.ok) throw new Error(`Public Auth settings returned ${response.status}`);
  const value = await response.json();
  return {
    signupEnabled: value.disable_signup !== true,
    emailConfirmationRequired: value.mailer_autoconfirm === false,
    emailProviderEnabled: value.external?.email === true,
  };
}

async function readManagementSettings() {
  const token = credential('kurdlove-supabase-cli', false);
  if (!token) return { readable: false, reason: 'management credential missing' };
  const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/config/auth`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return { readable: false, reason: `management API returned ${response.status}` };
  const value = await response.json();
  const rateLimits = Object.fromEntries(Object.entries(value).filter(([key]) => key.startsWith('rate_limit_')));
  return {
    readable: true,
    passwordMinLength: value.password_min_length ?? null,
    captchaEnabled: value.security_captcha_enabled === true,
    captchaProvider: value.security_captcha_provider ?? null,
    customSmtpConfigured: Boolean(value.smtp_host && value.smtp_user),
    beforeUserCreatedHookEnabled: value.hook_before_user_created_enabled === true,
    beforeUserCreatedHookUri: value.hook_before_user_created_uri ?? null,
    rateLimits,
  };
}

async function main() {
  const eas = JSON.parse(fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'eas.json'), 'utf8'));
  const productionEnv = eas.build?.production?.env ?? {};
  const [database, publicSettings, management] = await Promise.all([
    readDatabaseProof(),
    readPublicSettings(),
    readManagementSettings(),
  ]);

  const failures = [];
  if (productionEnv.EXPO_PUBLIC_REQUIRE_BETA_INVITE !== 'false') failures.push('Production app still requires beta invites.');
  if (productionEnv.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED !== 'true') failures.push('Public signup has not been explicitly approved.');
  if (!database.invite_hook_function_exists || !database.invite_hook_migration_applied) failures.push('Invite-only Auth hook is not installed in the live database.');
  if (!publicSettings.emailConfirmationRequired) failures.push('Email confirmation is not required.');
  if (!management.readable) {
    failures.push(`Hosted Auth hardening is unverified: ${management.reason}.`);
  } else {
    if ((management.passwordMinLength ?? 0) < 12) failures.push('Hosted Auth password minimum is below 12.');
    if (!management.captchaEnabled) failures.push('Hosted Auth CAPTCHA protection is disabled.');
    if (!management.customSmtpConfigured) failures.push('Custom SMTP is not configured.');
    if (management.beforeUserCreatedHookEnabled && String(management.beforeUserCreatedHookUri || '').includes('hook_restrict_signup_to_pending_beta_invite')) {
      failures.push('Before User Created invite hook is still active in hosted Auth.');
    }
  }

  console.log(JSON.stringify({
    ok: failures.length === 0,
    projectRef,
    releaseMode: {
      inviteOnly: productionEnv.EXPO_PUBLIC_REQUIRE_BETA_INVITE === 'true',
      publicSignupApproved: productionEnv.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED === 'true',
    },
    database,
    publicSettings,
    management,
    failures,
  }, null, 2));
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
});
