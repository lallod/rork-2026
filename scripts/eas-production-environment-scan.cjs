const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { evaluateEnvironmentPolicy, expectedEnvironmentRefs } = require('./lib/eas-environment-policy.cjs');

const root = path.resolve(__dirname, '..');
const appRoot = path.join(root, 'rork-2026-main', 'expo');
loadLocalTargetContext({ root });

function parseEnvText(source) {
  const values = {};
  for (const rawLine of source.split(/\r?\n/u)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(rawLine.trim());
    if (!match) continue;
    values[match[1]] = match[2].trim().replace(/^["']|["']$/gu, '');
  }
  return values;
}

function readLocalEnv() {
  return ['.env', '.env.local'].reduce((values, filename) => {
    const filePath = path.join(appRoot, filename);
    return fs.existsSync(filePath) ? { ...values, ...parseEnvText(fs.readFileSync(filePath, 'utf8')) } : values;
  }, {});
}

function projectRefFromUrl(value) {
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/u.exec(value || '');
  return match?.[1] ?? null;
}

function normalizedHttpsUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:') return null;
    return url.toString().replace(/\/$/u, '');
  } catch {
    return null;
  }
}

function projectRefFromPublicKey(value) {
  const parts = String(value || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.ref === 'string' ? payload.ref : null;
  } catch {
    return null;
  }
}

function keyFingerprint(value) {
  return value ? crypto.createHash('sha256').update(value).digest('hex') : null;
}

function listRemoteEnvironment(environment) {
  const result = spawnSync('pnpm', ['dlx', 'eas-cli@latest', 'env:list', environment], {
    cwd: appRoot,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
    shell: process.platform === 'win32',
    timeout: 120_000,
  });
  if (result.status !== 0) {
    return {
      environment,
      readable: false,
      error: (result.error?.message || result.stderr || result.stdout || 'EAS env:list failed').trim().slice(0, 500),
    };
  }
  const values = parseEnvText(result.stdout);
  return { environment, readable: true, values };
}

const easConfig = JSON.parse(fs.readFileSync(path.join(appRoot, 'eas.json'), 'utf8'));
const localEnv = readLocalEnv();
const localProjectRef = projectRefFromUrl(localEnv.EXPO_PUBLIC_SUPABASE_URL);
const { productionExpectedRef, previewExpectedRef } = expectedEnvironmentRefs(easConfig, process.env);
const expectedPublicSiteUrl = normalizedHttpsUrl(
  easConfig.build?.production?.env?.EXPO_PUBLIC_PUBLIC_SITE_URL
  || localEnv.EXPO_PUBLIC_PUBLIC_SITE_URL
);

if (!productionExpectedRef) throw new Error('Could not determine expected production Supabase project ref');
if (!previewExpectedRef) throw new Error('Could not determine expected preview Supabase project ref');
if (!expectedPublicSiteUrl) throw new Error('Could not determine the expected public policy site URL');

const scans = ['preview', 'production'].map(listRemoteEnvironment).map((scan) => {
  if (!scan.readable) return scan;
  const profileValues = easConfig.build?.[scan.environment]?.env ?? {};
  const effectiveValues = { ...profileValues, ...scan.values };
  const remoteRef = projectRefFromUrl(scan.values.EXPO_PUBLIC_SUPABASE_URL);
  const profileRef = projectRefFromUrl(profileValues.EXPO_PUBLIC_SUPABASE_URL);
  const remotePublicSiteUrl = normalizedHttpsUrl(scan.values.EXPO_PUBLIC_PUBLIC_SITE_URL);
  const profilePublicSiteUrl = normalizedHttpsUrl(profileValues.EXPO_PUBLIC_PUBLIC_SITE_URL);
  const remoteAnonKey = scan.values.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  return {
    environment: scan.environment,
    readable: true,
    remoteRef,
    profileRef,
    remotePublicSiteUrl,
    profilePublicSiteUrl,
    anonKeyProjectRef: projectRefFromPublicKey(remoteAnonKey),
    anonKeyFingerprint: keyFingerprint(remoteAnonKey),
    hasRemoteAnonKey: Boolean(remoteAnonKey),
    requiresBetaInvite: scan.values.EXPO_PUBLIC_REQUIRE_BETA_INVITE === 'true',
    publicSignupApproved: scan.values.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED === 'true',
    providerReadiness: {
      googleWebClientId: Boolean(effectiveValues.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID),
      googleIosClientId: Boolean(effectiveValues.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID),
      googleAndroidClientId: Boolean(effectiveValues.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID),
      appleSignInEnabled: effectiveValues.EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED === 'true',
      paymentsEnabled: effectiveValues.EXPO_PUBLIC_PAYMENTS_ENABLED === 'true',
      paymentProvider: Boolean(effectiveValues.EXPO_PUBLIC_PAYMENT_PROVIDER),
      revenueCatIosKey: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY),
      revenueCatAndroidKey: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY),
      revenueCatIosPremiumMonthlyProduct: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID),
      revenueCatIosPremiumAnnualProduct: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID),
      revenueCatAndroidPremiumMonthlyProduct: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID),
      revenueCatAndroidPremiumAnnualProduct: Boolean(effectiveValues.EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID),
      sentryDsn: Boolean(effectiveValues.EXPO_PUBLIC_SENTRY_DSN),
      sentryUploadEnabled: effectiveValues.SENTRY_DISABLE_AUTO_UPLOAD !== 'true',
    },
    anonKeyMatchesLocal: Boolean(
      remoteAnonKey
      && localEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY
      && remoteAnonKey === localEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY
    ),
  };
});

const previewFingerprint = scans.find((scan) => scan.environment === 'preview')?.anonKeyFingerprint;
const productionFingerprint = scans.find((scan) => scan.environment === 'production')?.anonKeyFingerprint;
const failures = evaluateEnvironmentPolicy({
  scans,
  productionExpectedRef,
  previewExpectedRef,
  expectedPublicSiteUrl,
  localProductionAnonKeyAvailable: Boolean(
    localEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY
    && localProjectRef === productionExpectedRef
  ),
  remoteAnonKeysMatch: Boolean(previewFingerprint && productionFingerprint && previewFingerprint === productionFingerprint),
});

const publicScans = scans.map(({ anonKeyFingerprint: _fingerprint, ...scan }) => scan);

console.log(JSON.stringify({
  ok: failures.length === 0,
  productionExpectedRef,
  previewExpectedRef,
  expectedPublicSiteUrl,
  scans: publicScans,
  failures,
}));
if (failures.length) process.exitCode = 1;
