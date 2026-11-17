const assert = require('node:assert/strict');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');

const clientPath = 'rork-2026-main/expo/lib/supabase/client.ts';
const authPath = 'rork-2026-main/expo/lib/supabase/auth.ts';
const accessPath = 'rork-2026-main/expo/contexts/AppAccessContext.tsx';
const base = 'https://fixture.example.invalid/auth?mode=recovery';
const callback = `${base}#access_token=fixture-access&refresh_token=fixture-refresh&type=recovery`;
const queryParams = loadSource('rork-2026-main/expo/node_modules/expo-auth-session/src/QueryParams.ts', { globals: { URL, URLSearchParams } });
let checks = 0;

function clientFixture(url, os = 'web') {
  let options;
  const module = loadSource(clientPath, {
    imports: {
      '@supabase/supabase-js': { createClient: (_url, _key, value) => { options = value; return { auth: {} }; } },
      'react-native': { Platform: { OS: os } },
      './authStorage': { authStorage: {} },
    },
    globals: { process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture', EXPO_PUBLIC_AUTH_PROVIDER: 'supabase' } }, URL, URLSearchParams,
      ...(url ? { window: { location: new URL(url) } } : {}),
    },
  });
  return { module, options };
}

async function main() {
  for (const [url, os, recovery, detect, persist] of [
    [callback, 'web', true, false, false],
    [`${base}&code=fixture-code`, 'web', true, false, false],
    [base, 'web', true, false, false],
    [`${base}#error=access_denied&error_code=otp_expired`, 'web', true, false, false],
    ['https://fixture.example.invalid/auth?provider=google&mode=login', 'web', false, true, true],
    ['https://fixture.example.invalid/auth#type=signup&access_token=fixture', 'web', false, true, true],
    [undefined, 'android', false, false, true],
    [undefined, 'ios', false, false, true],
  ]) {
    const f = clientFixture(url, os);
    assert.equal(f.options.auth.detectSessionInUrl, detect, `Callback owner: ${os} ${url}`);
    assert.equal(f.options.auth.persistSession, persist, `Recovery must not replace regular stored login: ${url}`);
    assert.equal(f.module.isSupabasePasswordRecoveryPage, recovery);
    checks++;
  }

  for (const kind of ['tokens', 'code', 'missing', 'denied', 'changed-page']) {
    const url = kind === 'code' ? `${base}&code=fixture-code` : kind === 'missing' ? base : callback;
    const location = new URL(kind === 'changed-page' ? 'https://fixture.example.invalid/welcome' : url);
    const calls = [];
    const auth = loadSource(authPath, {
      imports: {
        '@/lib/supabase/client': { supabase: { auth: {
          setSession: async (tokens) => { calls.push(['tokens', tokens]); if (kind === 'denied') throw Error('fixture denied'); return { data: { session: { user: { id: 'fixture-user' } } }, error: null }; },
          exchangeCodeForSession: async (code) => { calls.push(['code', code]); return { data: { session: { user: { id: 'fixture-user' } } }, error: null }; },
          getSession: () => { throw Error('A stored login is not proof of recovery'); },
        } } },
        '@/lib/supabase/accountScope': {}, '@/lib/auth/authMutations': { runAuthMutation: fn => fn() },
        'expo-auth-session/build/QueryParams': queryParams, 'react-native': { Platform: { OS: 'web' } },
        '@/lib/api/legal': {}, '@/lib/i18n': {},
      },
      globals: { process: { env: {} }, URL, URLSearchParams, window: { location, history: { state: null, replaceState: (_state, _title, next) => { calls.push(['clean', next]); } } } },
    });
    if (kind === 'denied') await assert.rejects(auth.completeSupabasePasswordRecovery(url), /fixture denied/);
    else assert.equal(await auth.completeSupabasePasswordRecovery(url), kind === 'missing' ? null : 'fixture-user');
    assert.equal(calls.filter(row => row[0] === 'clean').length, kind === 'changed-page' ? 0 : 1);
    assert.ok(calls.filter(row => row[0] === 'clean').every(row => !/fixture-(access|refresh|code)/.test(row[1])));
    if (kind === 'missing') assert.equal(calls.filter(row => row[0] === 'tokens' || row[0] === 'code').length, 0);
    checks++;
  }

  // Execute the real restore callback: recovery never reads or promotes a login.
  const { node, source } = variableInitializer(accessPath, 'restoreStoredAccess');
  const states = [];
  const restore = evaluate(`module.exports = ${node.getText(source)}`, accessPath, { globals: {
    useCallback: fn => fn, isSupabasePasswordRecoveryPage: true,
    mountedRef: { current: true }, restoreAttemptRef: { current: 0 },
    resetAccess: () => states.push('reset'), setHasLoadedStoredAccess: value => states.push(['loaded', value]),
    setHasSessionRestoreError: () => {}, adoptAuthenticatedUser: () => { throw Error('Recovery promoted a member'); },
    isSupabaseAuthEnabled: () => { throw Error('Recovery attempted ordinary session restoration'); },
  } });
  await restore();
  assert.deepEqual(states, ['reset', ['loaded', true]]);
  checks++;

  // Installed auth SDK, synthetic DOM/storage/transport only; never a real browser.
  const { GoTrueClient } = require('../rork-2026-main/expo/node_modules/@supabase/auth-js');
  const previousWindow = global.window, previousDocument = global.document;
  let sdk, restarted;
  const sdkCalls = [];
  const storage = {
    getItem() { sdkCalls.push('persistent-read'); return null; },
    setItem() { sdkCalls.push('persistent-write'); },
    removeItem() { sdkCalls.push('persistent-delete'); },
  };
  try {
    global.window = { location: new URL(callback), addEventListener() {}, removeEventListener() {} };
    global.document = { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} };
    const options = { ...clientFixture(callback).options.auth, storage, autoRefreshToken: false,
      url: 'https://fixture.example.invalid/auth/v1', storageKey: 'isolated-recovery-fixture',
      fetch: async (url) => {
        assert.equal(url, 'https://fixture.example.invalid/auth/v1/user');
        sdkCalls.push('verified-user');
        return new Response(JSON.stringify({ id: 'fixture-user', aud: 'authenticated' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    };
    sdk = new GoTrueClient(options);
    assert.equal((await sdk.initialize()).error, null);
    assert.equal(global.window.location.href, callback, 'SDK must not consume the screen callback');
    assert.equal((await sdk.getSession()).data.session, null);
    assert.deepEqual(sdkCalls, []);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'fixture-user' })}.${Buffer.from('fixture-signature').toString('base64url')}`;
    const result = await sdk.setSession({ access_token: token, refresh_token: 'fixture-refresh' });
    assert.equal(result.error, null);
    assert.equal(result.data.session.user.id, 'fixture-user');
    assert.deepEqual(sdkCalls, ['verified-user']);
    restarted = new GoTrueClient({ ...options, storageKey: 'isolated-recovery-fixture-restart' });
    assert.equal((await restarted.getSession()).data.session, null);
    assert.deepEqual(sdkCalls, ['verified-user']);
    checks++;
  } finally {
    await sdk?.stopAutoRefresh(); await restarted?.stopAutoRefresh();
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
    if (previousDocument === undefined) delete global.document; else global.document = previousDocument;
  }
  console.log(JSON.stringify({ ok: true, checks, scope: 'Actual client/auth/restore sources with isolated transport. No real credentials, email, browser, password update or deployed acceptance.' }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
