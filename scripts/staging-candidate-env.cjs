const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const project = 'jajzwkfwuoxkvisvznet';
const candidateBranch = 'staging-c04-20261117';
const profileKeys = [
  'EXPO_PUBLIC_AUTH_PROVIDER', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_PUBLIC_SITE_URL',
  'EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL', 'EXPO_PUBLIC_REQUIRE_AUTH',
  'EXPO_PUBLIC_REQUIRE_BETA_INVITE', 'EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED',
  'EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED', 'EXPO_PUBLIC_ENABLE_E2E_AUTH',
  'EXPO_PUBLIC_LAUNCH_QA_MODE', 'EXPO_PUBLIC_PAYMENTS_ENABLED',
  'EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED', 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
  'EXPO_PUBLIC_APP_RELEASE', 'SENTRY_DISABLE_AUTO_UPLOAD',
];
function requireCondition(condition, code) {
  if (!condition) throw new Error(code);
}
function candidateEnvironment(config, env, checkoutSha, now = Date.now()) {
  requireCondition(env.GITHUB_ACTIONS === 'true'
    && ['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME), 'C04_REVIEWED_CI_ONLY');
  requireCondition(env.GITHUB_REPOSITORY === 'lallod/rork-2026', 'C04_WRONG_REPOSITORY');
  requireCondition(env.GITHUB_REF === `refs/heads/${candidateBranch}`, 'C04_WRONG_BRANCH');
  requireCondition(/^[a-f0-9]{40}$/.test(env.C04_EXPECTED_SHA || '')
    && env.C04_EXPECTED_SHA === env.GITHUB_SHA && checkoutSha === env.GITHUB_SHA, 'C04_CHECKOUT_MISMATCH');
  requireCondition(env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
    || env.C04_DISPATCH_SHA === env.C04_EXPECTED_SHA, 'C04_DISPATCH_MISMATCH');
  const profile = config?.build?.preview;
  requireCondition(profile?.environment === 'preview' && profile.distribution === 'internal' && !profile.extends, 'C04_WRONG_PROFILE');
  const values = profile.env;
  requireCondition(values && typeof values === 'object' && !Array.isArray(values)
    && Object.keys(values).sort().join('|') === [...profileKeys].sort().join('|'), 'C04_PROFILE_VARIABLES_CHANGED');
  requireCondition(Object.values(values).every(value => typeof value === 'string' && value.length > 0
    && !/[\r\n\0]/.test(value)), 'C04_INVALID_ENV_VALUE');
  const fixed = {
    EXPO_PUBLIC_AUTH_PROVIDER: 'supabase',
    EXPO_PUBLIC_SUPABASE_URL: `https://${project}.supabase.co`,
    EXPO_PUBLIC_PUBLIC_SITE_URL: 'https://kurdlove-public.pages.dev',
    EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL: 'https://kurdlove-beta.pages.dev/auth',
    EXPO_PUBLIC_REQUIRE_AUTH: 'true', EXPO_PUBLIC_REQUIRE_BETA_INVITE: 'false',
    EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED: 'true', EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED: 'false',
    EXPO_PUBLIC_ENABLE_E2E_AUTH: 'false', EXPO_PUBLIC_LAUNCH_QA_MODE: 'true',
    EXPO_PUBLIC_PAYMENTS_ENABLED: 'false', EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true',
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
  };
  requireCondition(Object.entries(fixed).every(([key, value]) => values[key] === value), 'C04_PROFILE_TARGET_MISMATCH');
  requireCondition(/^kurdlove-preview-[a-zA-Z0-9@._-]+$/.test(values.EXPO_PUBLIC_APP_RELEASE), 'C04_PREVIEW_RELEASE_REQUIRED');
  for (const platform of ['WEB', 'ANDROID', 'IOS']) {
    requireCondition(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(values[`EXPO_PUBLIC_GOOGLE_${platform}_CLIENT_ID`]), 'C04_GOOGLE_ID_REQUIRED');
  }
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  let claims;
  try {
    requireCondition(typeof key === 'string' && key.split('.').length === 3 && !/[\r\n\0]/.test(key), 'C04_ANON_KEY_REQUIRED');
    claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
  } catch { throw new Error('C04_ANON_KEY_REQUIRED'); }
  // This binds declared public-key claims only, not the JWT signature or a live session.
  requireCondition(claims?.role === 'anon' && claims.ref === project
    && Number.isInteger(claims.exp) && claims.exp > Math.floor(now / 1000), 'C04_ANON_KEY_TARGET_MISMATCH');
  const result = { ...values, EXPO_PUBLIC_SUPABASE_ANON_KEY: key,
    EXPO_PUBLIC_ALLOW_DEMO_ACCESS: 'false', EXPO_PUBLIC_ENABLE_DEMO_TOOLS: 'false',
    NEXT_PUBLIC_SUPABASE_URL: fixed.EXPO_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
    EXPO_NO_DOTENV: '1', NEXT_TELEMETRY_DISABLED: '1', CI: 'true' };
  for (const [name, value] of Object.entries(env)) {
    if (value && /^(EXPO_PUBLIC_|NEXT_PUBLIC_)/.test(name)) {
      requireCondition(Object.hasOwn(result, name) && result[name] === value, 'C04_UNBOUND_PUBLIC_VARIABLE');
    }
  }
  for (const name of ['SENTRY_AUTH_TOKEN', 'EXPO_TOKEN', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_SERVICE_ROLE_KEY']) {
    requireCondition(!env[name], 'C04_PRIVILEGED_CREDENTIAL_NOT_ALLOWED');
  }
  return result;
}
function assertNoDotEnvFiles(root) {
  for (const dir of ['', 'apps/web', 'rork-2026-main/expo']) {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (/^\.env(?:\.|$)/.test(entry.name) && !/\.(example|template)$/.test(entry.name)) {
        throw new Error('C04_DOTENV_OVERRIDE_NOT_ALLOWED');
      }
    }
  }
}
if (require.main === module) {
  try {
    const root = path.resolve(__dirname, '..');
    const config = JSON.parse(fs.readFileSync(path.join(root, 'rork-2026-main/expo/eas.json'), 'utf8'));
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const values = candidateEnvironment(config, process.env, sha);
    assertNoDotEnvFiles(root);
    requireCondition(Boolean(process.env.GITHUB_ENV), 'C04_GITHUB_ENV_REQUIRED');
    fs.appendFileSync(process.env.GITHUB_ENV, Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join(''));
    console.log(`C04 staging environment bound to checkout ${sha}; no credentials printed. Live authentication is not verified.`);
  } catch (error) {
    console.error(error.message.startsWith('C04_') ? error.message : 'C04_ENV_PREPARATION_FAILED');
    process.exitCode = 1;
  }
}
module.exports = { candidateEnvironment, assertNoDotEnvFiles, candidateBranch };
