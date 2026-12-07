const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { evaluate, loadSource } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const authPath = path.join(root, 'rork-2026-main/expo/lib/supabase/auth.ts');
const compiled = ts.transpileModule(fs.readFileSync(authPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  fileName: authPath,
});

let currentRole = 'member';
let userError = null;
let profileError = null;
let profileReads = 0;
let tokenExchanges = 0;
let exchangeError = null;
const actualQueryParams = loadSource('rork-2026-main/expo/node_modules/expo-auth-session/src/QueryParams.ts', {
  globals: { URL, URLSearchParams },
});
const profileQuery = {
  select(columns) {
    assert.equal(columns, 'role');
    return this;
  },
  eq(column, value) {
    assert.equal(column, 'user_id');
    assert.equal(value, 'verified-recovery-user');
    return this;
  },
  abortSignal(signal) {
    assert.equal(signal.aborted, false);
    return this;
  },
  async maybeSingle() {
    profileReads += 1;
    return { data: { role: currentRole }, error: profileError };
  },
};
const supabase = {
  auth: {
    async getUser() {
      return { data: { user: userError ? null : { id: 'verified-recovery-user' } }, error: userError };
    },
    async getSession() {
      throw new Error('Stored sessions must not prove password recovery');
    },
    async setSession() {
      tokenExchanges += 1;
      return { data: { session: { user: { id: 'verified-recovery-user' } } }, error: exchangeError };
    },
    async exchangeCodeForSession() {
      tokenExchanges += 1;
      return { data: { session: { user: { id: 'verified-recovery-user' } } }, error: exchangeError };
    },
  },
  from(table) {
    assert.equal(table, 'profiles');
    return profileQuery;
  },
};

function mockedRequire(name) {
  if (name === '@/lib/i18n') return { getActiveLanguage: () => 'en' };
  if (name === '@/lib/auth/authMutations') return loadSource('rork-2026-main/expo/lib/auth/authMutations.ts');
  if (name === '@/lib/supabase/accountScope') return {};
  if (name === '@/lib/supabase/client') return { supabase };
  if (name === 'react-native') return { Platform: { OS: 'web' } };
  if (name === '@/lib/api/legal') return {};
  if (name === 'expo-auth-session/build/QueryParams') {
    return actualQueryParams;
  }
  throw new Error(`Unexpected module in recovery test: ${name}`);
}

const moduleRecord = { exports: {} };
new Function('require', 'exports', 'module', compiled.outputText)(mockedRequire, moduleRecord.exports, moduleRecord);
const { completeSupabasePasswordRecovery, isSupabasePasswordRecoveryAdmin } = moduleRecord.exports;

async function checkRecoveryRedirects() {
  const publicAuthUrl = 'https://kurdlove-beta.pages.dev/auth';
  const cases = [
    { name: 'public web', os: 'web', origin: 'https://kurdlove-beta.pages.dev', configuredUrl: publicAuthUrl, expected: publicAuthUrl },
    { name: 'local web uses public callback', os: 'web', origin: 'http://127.0.0.1:8098', configuredUrl: publicAuthUrl, expected: publicAuthUrl },
    { name: 'local redirect configuration is rejected', os: 'web', origin: 'http://localhost:8098', configuredUrl: 'http://localhost:8098/auth', expected: publicAuthUrl },
    { name: 'native custom scheme falls back to public callback', os: 'ios', configuredUrl: 'kurdlove://auth', expected: publicAuthUrl },
    { name: 'unconfigured native uses public callback', os: 'android', configuredUrl: undefined, expected: publicAuthUrl },
  ];
  for (const item of cases) {
    const recoveryCalls = [];
    const signupCalls = [];
    const source = loadSource('rork-2026-main/expo/lib/supabase/auth.ts', {
      imports: {
        '@/lib/i18n': { getActiveLanguage: () => 'en' },
        '@/lib/auth/authMutations': loadSource('rork-2026-main/expo/lib/auth/authMutations.ts'),
        '@/lib/supabase/accountScope': {},
        '@/lib/supabase/client': { supabase: { auth: {
          async resetPasswordForEmail(email, options) {
            assert.equal(email, 'recovery-fixture@example.invalid');
            recoveryCalls.push(options.redirectTo);
            return { error: null };
          },
          async signUp(payload) {
            assert.equal(payload.email, 'signup-fixture@example.invalid');
            signupCalls.push(payload.options.emailRedirectTo);
            return { error: null };
          },
        } } },
        'react-native': { Platform: { OS: item.os } },
        '@/lib/api/legal': {},
        'expo-auth-session/build/QueryParams': actualQueryParams,
      },
      globals: {
        process: { env: { EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL: item.configuredUrl } },
        ...(item.origin ? { window: { location: { origin: item.origin } } } : {}),
      },
    });
    await source.requestSupabasePasswordReset('recovery-fixture@example.invalid');
    await source.signUpWithSupabaseEmail('signup-fixture@example.invalid', 'valid-fixture-password', {
      displayName: 'Fixture',
      gender: 'female',
    });
    assert.deepEqual(recoveryCalls, [`${item.expected}?mode=recovery`], `${item.name} recovery`);
    assert.deepEqual(signupCalls, [item.expected], `${item.name} signup`);
  }
}

async function checkRecoveryScreenEffect() {
  const filename = path.join(root, 'rork-2026-main/expo/app/auth.tsx');
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const effects = [];
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes('completeSupabasePasswordRecovery(incomingUrl)')) effects.push(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(effects.length, 1);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const fixture = ({ result = null, error, current = true, mode = 'recovery', context, deferred } = {}) => {
    const state = { verified: false, admin: false, busy: false, status: null, writes: 0, roleReads: 0, captures: 0, disposals: 0, callbacks: 0 };
    const set = key => value => { state[key] = value; state.writes++; };
    const account = { isCurrent: () => current, dispose: () => { state.disposals++; } };
    const recoveryAccount = { current: null };
    const { run } = evaluate(`export const run = ${effects[0].getText(source)};`, filename, { globals: {
      params: { mode, context }, incomingUrl: 'kurdlove://auth?mode=recovery&code=synthetic-fixture',
      handledRecoveryUrl: { current: null }, recoveryAccount,
      setMode: set('mode'), setRecoveryStep: set('step'), setIsRecoveryLinkVerified: set('verified'),
      setIsVerifiedRecoveryAdmin: set('admin'), setIsBusy: set('busy'), setStatus: set('status'),
      completeSupabasePasswordRecovery: async () => { state.callbacks++; if (deferred) return deferred; if (error !== undefined) throw error; return result; },
      captureSupabaseAccount: async userId => { assert.equal(userId, 'fixture-user'); state.captures++; return account; },
      isSupabasePasswordRecoveryAdmin: async () => { state.roleReads++; return false; },
    } });
    return { state, recoveryAccount, cleanup: run() };
  };
  for (const error of [
    new Error('invalid request: both auth code and code verifier should be non-empty'),
    new Error('private provider response token=fixture'),
    new TypeError('Network request failed'),
    { message: 'private provider detail', code: 'otp_expired' },
    'untrusted callback error',
  ]) {
    const f = fixture({ error }); await settle();
    assert.equal(f.state.status, 'Could not verify the password link.');
    assert.equal(f.state.verified, false); assert.equal(f.state.busy, false);
    assert.equal(f.state.captures, 0); assert.equal(f.state.roleReads, 0); assert.equal(f.recoveryAccount.current, null);
    f.cleanup();
  }
  for (const context of [undefined, 'admin']) {
    const f = fixture({ context }); await settle();
    assert.equal(f.state.status, 'This password link is invalid or has expired.');
    assert.equal(f.state.verified, false); assert.equal(f.state.admin, false); assert.equal(f.state.roleReads, 0); f.cleanup();
  }
  for (const current of [true, false]) {
    const f = fixture({ result: 'fixture-user', current }); await settle();
    assert.equal(f.state.verified, current); assert.equal(f.state.roleReads, current ? 1 : 0);
    assert.equal(f.state.status, current ? 'Secure link verified. Choose a new password.' : 'This password link is invalid or has expired.');
    f.cleanup(); assert.equal(f.state.disposals, 1); assert.equal(f.recoveryAccount.current, null);
  }
  let reject;
  const deferred = new Promise((_, fail) => { reject = fail; });
  const cancelled = fixture({ deferred }); cancelled.cleanup(); const writes = cancelled.state.writes;
  reject(new Error('late private response')); await settle(); assert.equal(cancelled.state.writes, writes);
  const nonRecovery = fixture({ mode: 'login' }); await settle(); assert.equal(nonRecovery.state.callbacks, 0);
  return 11;
}

async function main() {
  const recoveryScreenCases = await checkRecoveryScreenEffect();
  await checkRecoveryRedirects();
  assert.equal(await completeSupabasePasswordRecovery('https://kurdlove-beta.pages.dev/auth?mode=recovery'), null);
  assert.equal(tokenExchanges, 0);
  assert.equal(await completeSupabasePasswordRecovery('https://kurdlove-beta.pages.dev/auth?mode=recovery#access_token=test&refresh_token=test'), 'verified-recovery-user');
  assert.equal(await completeSupabasePasswordRecovery('https://kurdlove-beta.pages.dev/auth?mode=recovery&code=test'), 'verified-recovery-user');
  assert.equal(tokenExchanges, 2);
  assert.equal(await completeSupabasePasswordRecovery('kurdlove://auth?mode=recovery&code=native-fixture'), 'verified-recovery-user');
  assert.equal(tokenExchanges, 3);
  for (const url of [
    'https://kurdlove-beta.pages.dev/auth?mode=login&code=fixture',
    'https://kurdlove-beta.pages.dev/auth?mode=recovery#access_token=fixture',
    'https://kurdlove-beta.pages.dev/auth?mode=recovery#error=access_denied&error_code=otp_expired',
  ]) assert.equal(await completeSupabasePasswordRecovery(url), null);
  assert.equal(tokenExchanges, 3);
  await assert.rejects(() => completeSupabasePasswordRecovery('kurdlove://auth?mode=recovery&errorCode=fixture_denied'), /fixture_denied/);
  exchangeError = new Error('Fixture expired or already-used code');
  await assert.rejects(() => completeSupabasePasswordRecovery('kurdlove://auth?mode=recovery&code=used-fixture'), /expired or already-used/);
  await assert.rejects(() => completeSupabasePasswordRecovery('kurdlove://auth?mode=recovery#access_token=fixture&refresh_token=fixture'), /expired or already-used/);
  exchangeError = null;

  for (const [role, expected] of [['admin', true], ['super_admin', true], ['member', false], ['business', false]]) {
    currentRole = role;
    assert.equal(await isSupabasePasswordRecoveryAdmin(), expected, `Recovery audience for ${role}`);
  }
  userError = new Error('Invalid recovery user');
  const readsBefore = profileReads;
  assert.equal(await isSupabasePasswordRecoveryAdmin(), false);
  assert.equal(profileReads, readsBefore);
  userError = null;
  profileError = new Error('Profile unavailable');
  currentRole = 'admin';
  assert.equal(await isSupabasePasswordRecoveryAdmin(), false);

  const screen = fs.readFileSync(path.join(root, 'rork-2026-main/expo/app/auth.tsx'), 'utf8');
  assert.doesNotMatch(screen, /complete MFA|computer where it is running/, 'Recovery completion must reflect password-only admin login on any device');
  const { soraniManualTranslations } = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts');
  for (const message of [
    'Could not verify the password link.',
    'This password link is invalid or has expired.',
    'Return to the KurdLove Admin Dashboard and sign in with your new password.',
    'Return to the page where you requested the reset and sign in with your new password. Administrators must use the Admin Dashboard.',
  ]) {
    assert.ok(screen.includes(JSON.stringify(message)), `Missing recovery guidance: ${message}`);
    assert.match(soraniManualTranslations[message] || '', /[\u0600-\u06ff]/u, 'Recovery guidance must have a Sorani translation');
  }
  const updateHandler = screen.slice(screen.indexOf('const handlePasswordUpdate ='), screen.indexOf('\n  return (', screen.indexOf('const handlePasswordUpdate =')));
  assert.ok(updateHandler.includes('await signOutSupabase(account.userId, account.isCurrent)'));
  assert.ok(updateHandler.includes('setRecoveryStep("complete")'));
  assert.ok(!updateHandler.includes('setRecoveryStep(null)'));
  assert.ok(!updateHandler.includes('router.replace'));

  const layout = fs.readFileSync(path.join(root, 'rork-2026-main/expo/app/_layout.tsx'), 'utf8');
  assert.ok(layout.includes('if (isPasswordRecoveryRoute || !hasLoadedStoredAccess'));
  assert.ok(layout.includes('if (isPasswordRecoveryRoute) {\n    return <ThemedStack />;'));
  console.log(`Password recovery checks passed with the installed Expo QueryParams source: web/native callback handling, missing credentials, provider errors, rejected token/code exchanges and verified role display. ${recoveryScreenCases} executable screen-effect cases cover safe error copy, missing credentials, untrusted admin context, account freshness, cancellation and non-recovery routes. Five redirect cases confirm that signup and recovery emails always use a public HTTPS callback, including when the app runs on localhost or receives a custom native scheme. English/Sorani recovery guidance is present. Routing/sign-out remain source assertions; no email sent, client session created or password changed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
