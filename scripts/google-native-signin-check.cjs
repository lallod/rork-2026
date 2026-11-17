const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function callback(name, globals) {
  const { node, source } = variableInitializer(root + 'app/auth.tsx', name);
  return evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'callback.ts', { globals: { Error, ...globals } });
}
function sourceFunction(file, name, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(root + file, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert.ok(node, name);
  return evaluate(`${node.getText(source)}\nmodule.exports = ${name};`, 'function.ts', { globals });
}
function nativeFixture(options = {}) {
  const calls = []; let current = true, attempt = 0;
  const client = {
    configure(config) { calls.push(['configure', config]); if (options.configureError) throw new Error('configure failed'); },
    async checkPlayServices(showDialog) { calls.push(['play', showDialog]); await options.play?.(); if (options.playError) throw new Error('no play services'); },
    async presentExplicitSignIn() { calls.push(['chooser']); if (options.chooserError) throw options.chooserError; return options.response ? options.response() : { type: 'success', data: { idToken: 'fixture-id-token' } }; },
    async signOut() { calls.push(['signOut']); if (options.cleanupError) throw new Error('cleanup failed'); },
  };
  const auth = loadSource(root + 'lib/auth/googleNativeSignIn.native.ts', { imports: {
    'expo-constants': { default: { executionEnvironment: options.expoGo ? 'storeClient' : 'standalone' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
    'react-native': { Platform: { OS: options.platform || 'android' } },
    'expo-crypto': { randomUUID() { return `fixture-nonce-${++attempt}`; }, CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, async digestStringAsync(algorithm, value) { calls.push(['digest', algorithm, value]); await options.digest?.(); return `hashed-${value}`; } },
    'react-native-nitro-google-signin': { GoogleOneTapSignIn: client },
  } });
  const config = { webClientId: ' web.apps.googleusercontent.com ', iosClientId: ' ios.apps.googleusercontent.com ' };
  return { calls, auth, config, stop: () => { current = false; }, start: (override = config) => auth.requestNativeGoogleCredential(override, () => current) };
}
function buttonFixture(options = {}) {
  const calls = [], mounted = { current: true }, pending = { current: false };
  const context = { current: { isRegistration: Boolean(options.register), acceptLegalPolicies: Boolean(options.consent) } };
  const press = callback('handleGooglePress', {
    isBusy: Boolean(options.busy), pending, mounted, context, ready: options.ready !== false,
    isRegistration: Boolean(options.register), acceptLegalPolicies: Boolean(options.consent),
    setIsBusy(value) { calls.push(['busy', value]); }, setStatus(value) { calls.push(['status', value]); },
    async requestCredential(isCurrent) { calls.push(['request']); return options.request ? options.request(isCurrent) : { idToken: 'fixture', nonce: 'raw-fixture' }; },
    async loginWithGoogle(...args) { calls.push(['login', ...args]); if (options.loginError) throw new Error(options.loginError); return { user: { id: 'fixture-user' } }; },
    async finishLiveAuthSession(session) { calls.push(['finish', session.user.id]); },
  });
  return { calls, press, mounted, pending, context };
}

(async () => {
  await test('Android launcher correction is pinned and checked after install', async () => {
    const metadata = JSON.parse(fs.readFileSync(root + 'package.json', 'utf8'));
    const lock = JSON.parse(fs.readFileSync(root + 'package-lock.json', 'utf8'));
    assert.equal(lock.packages['node_modules/react-native-nitro-google-signin'].version, '2.3.0');
    assert.ok(metadata.scripts.postinstall.includes('patch-package --error-on-fail'));
    assert.ok(metadata.scripts.postinstall.includes('node build-support/verify-google-launcher-patch.cjs'));
    const patch = fs.readFileSync(root + 'patches/react-native-nitro-google-signin+2.3.0.patch', 'utf8');
    assert.equal((patch.match(/^diff --git /gm) || []).length, 1);
    assert.ok(patch.includes('intent.action == Intent.ACTION_MAIN && intent.hasCategory(Intent.CATEGORY_LAUNCHER)'));
    assert.ok(patch.includes('context.removeActivityEventListener(listener)'));
    assert.ok(patch.includes('currentCoroutineContext().ensureActive()'));
    assert.equal(patch.includes('onHostPause'), false);
    assert.equal(patch.includes('withTimeout'), false);
  });
  for (const platform of ['android', 'ios']) {
    await test(`${platform}: explicit picker, web audience, raw/hash nonce and no extra grants`, async () => {
      const f = nativeFixture({ platform }), result = await f.start();
      assert.equal(result.idToken, 'fixture-id-token'); assert.equal(result.nonce, 'fixture-nonce-1');
      const config = f.calls.find(item => item[0] === 'configure')[1];
      assert.equal(config.webClientId, 'web.apps.googleusercontent.com'); assert.equal(config.iosClientId, 'ios.apps.googleusercontent.com');
      assert.equal(config.nonce, 'hashed-fixture-nonce-1'); assert.equal(config.offlineAccess, false); assert.equal(config.autoSelectOnSignIn, false); assert.equal(config.scopes.length, 0);
      assert.deepEqual(f.calls.filter(item => ['play', 'chooser', 'signOut'].includes(item[0])), [['play', false], ['chooser'], ['signOut']]);
    });
    await test(`${platform}: cancellation returns no app credential and clears SDK session`, async () => {
      const f = nativeFixture({ platform, response: () => ({ type: 'cancelled', data: null }) });
      assert.equal(await f.start(), null); assert.equal(f.calls.at(-1)[0], 'signOut');
    });
    await test(`${platform}: Expo Go rejects before native calls`, async () => {
      const f = nativeFixture({ platform, expoGo: true }); await assert.rejects(f.start(), /not ready/); assert.equal(f.calls.length, 0);
    });
    await test(`${platform}: every new request gets a fresh nonce`, async () => {
      const f = nativeFixture({ platform }); const first = await f.start(), second = await f.start(); assert.notEqual(first.nonce, second.nonce);
    });
  }
  for (const config of [{ webClientId: '' }, { webClientId: '   ' }, { webClientId: 'web', iosClientId: '' }]) {
    await test(`iOS rejects incomplete native configuration ${JSON.stringify(config)}`, async () => {
      const f = nativeFixture({ platform: 'ios' }); await assert.rejects(f.start(config), /not ready/); assert.equal(f.calls.length, 0);
    });
  }
  for (const platform of ['web', 'windows']) {
    await test(`${platform}: native module refuses unsupported platforms`, async () => { const f = nativeFixture({ platform }); await assert.rejects(f.start(), /not ready/); assert.equal(f.calls.length, 0); });
  }
  for (const response of [{ type: 'success', data: null }, { type: 'success', data: { idToken: '' } }, { type: 'success', data: { idToken: '  ' } }, { type: 'noSavedCredentialFound' }, { type: 'unexpected' }]) {
    await test(`no ID-token exchange for ${JSON.stringify(response)}`, async () => { const f = nativeFixture({ response: () => response }); await assert.rejects(f.start(), /ID token/); assert.equal(f.calls.at(-1)[0], 'signOut'); });
  }
  for (const fault of ['configureError', 'playError', 'cleanupError']) {
    await test(`${fault}: rejects and releases the pending lock`, async () => {
      const f = nativeFixture({ [fault]: true }); await assert.rejects(f.start()); await assert.rejects(f.start()); assert.equal(f.calls.filter(item => item[0] === 'signOut').length, 2);
    });
  }
  await test('native cancellation error is not a token or retry', async () => {
    const f = nativeFixture({ chooserError: { code: 'SIGN_IN_CANCELLED' } }); assert.equal(await f.start(), null); assert.equal(f.calls.at(-1)[0], 'signOut');
  });
  await test('unknown provider error fails closed and cleans up', async () => {
    const f = nativeFixture({ chooserError: new Error('private provider detail') }); await assert.rejects(f.start()); assert.equal(f.calls.at(-1)[0], 'signOut');
  });
  await test('native parallel requests do not open two pickers', async () => {
    const gate = deferred(), f = nativeFixture({ response: () => gate.promise }); const first = f.start(); await tick(); assert.equal(await f.start(), null);
    gate.resolve({ type: 'success', data: { idToken: 'fixture' } }); await first; assert.equal(f.calls.filter(item => item[0] === 'chooser').length, 1);
  });
  for (const phase of ['before', 'digest', 'play', 'chooser']) {
    await test(`stale native request at ${phase} returns no credential`, async () => {
      const gate = deferred(), f = nativeFixture(phase === 'digest' ? { digest: () => gate.promise } : phase === 'play' ? { play: () => gate.promise } : { response: () => gate.promise });
      if (phase === 'before') f.stop(); const pending = f.start(); await tick(); f.stop(); gate.resolve({ type: 'success', data: { idToken: 'late' } }); assert.equal(await pending, null);
      if (phase === 'before') assert.equal(f.calls.length, 0); else assert.equal(f.calls.at(-1)[0], 'signOut');
      if (phase === 'digest' || phase === 'play') assert.equal(f.calls.some(item => item[0] === 'chooser'), false);
    });
  }
  await test('web stub cannot accidentally open a native provider', async () => {
    const stub = loadSource(root + 'lib/auth/googleNativeSignIn.ts'); await assert.rejects(stub.requestNativeGoogleCredential({ webClientId: 'web' }, () => true), /not ready/);
  });
  for (const options of [{ busy: true }, { ready: false }, { register: true, consent: false }]) {
    await test(`button never opens provider for ${JSON.stringify(options)}`, async () => { const f = buttonFixture(options); await f.press(); assert.equal(f.calls.some(item => item[0] === 'request'), false); });
  }
  await test('button prevents same-render double tap and exchanges once', async () => {
    const gate = deferred(), f = buttonFixture({ request: () => gate.promise }); const first = f.press(); await f.press();
    gate.resolve({ idToken: 'fixture', nonce: 'raw-fixture' }); await first;
    assert.deepEqual(f.calls.filter(item => item[0] === 'login'), [['login', 'fixture', false, 'raw-fixture']]); assert.equal(f.calls.filter(item => item[0] === 'request').length, 1); assert.equal(f.pending.current, false);
    assert.deepEqual(f.calls.filter(item => item[0] === 'busy'), [['busy', true], ['busy', false]]);
  });
  await test('consented registration passes the existing legal-consent gate', async () => { const f = buttonFixture({ register: true, consent: true }); await f.press(); assert.equal(f.calls.find(item => item[0] === 'login')[2], true); });
  await test('cancelled picker does not log in or show an error', async () => { const f = buttonFixture({ request: () => null }); await f.press(); assert.equal(f.calls.some(item => item[0] === 'login'), false); assert.deepEqual(f.calls.filter(item => item[0] === 'status'), [['status', null]]); });
  for (const reason of ['unmount', 'mode', 'consent']) {
    await test(`late picker result cannot log in after ${reason}`, async () => {
      const gate = deferred(), f = buttonFixture({ register: true, consent: true, request: () => gate.promise }); const request = f.press();
      if (reason === 'unmount') f.mounted.current = false; if (reason === 'mode') f.context.current.isRegistration = false; if (reason === 'consent') f.context.current.acceptLegalPolicies = false;
      gate.resolve({ idToken: 'late' }); await request; assert.equal(f.calls.some(item => item[0] === 'login'), false);
    });
  }
  await test('raw native provider errors are not shown to the user', async () => { const f = buttonFixture({ request: () => { throw new Error('private token fixture'); } }); await f.press(); assert.equal(f.calls.at(-2)[1], 'Could not sign in with Google'); });
  await test('existing account/consent errors from the app stay actionable', async () => { const f = buttonFixture({ loginError: 'Choose Create account and accept the current policies first.' }); await f.press(); assert.ok(f.calls.some(item => item[1] === 'Choose Create account and accept the current policies first.')); });
  await test('web delegates to the PKCE adapter without using the obsolete ID-token hook', async () => {
    const calls = [], current = () => true;
    const request = callback('requestCredential', { isRegistration: true, acceptLegalPolicies: true, startGoogleWebOAuth: async (...args) => calls.push(args) });
    assert.equal(await request(current), null);
    assert.deepEqual(calls, [[true, true, current]]);
    assert.equal(fs.readFileSync(root + 'app/auth.tsx', 'utf8').includes('useIdTokenAuthRequest'), false);
  });
  for (const nonce of [undefined, 'raw-fixture']) {
    await test(`Supabase SDK receives nonce only when supplied (${Boolean(nonce)})`, async () => {
      let captured, queued = false;
      const exchange = sourceFunction('lib/supabase/auth.ts', 'signInWithSupabaseGoogleIdToken', { runAuthMutation: async fn => { queued = true; return fn(); }, supabase: { auth: { signInWithIdToken: async value => { captured = value; return { data: 'session' }; } } } });
      assert.equal(await exchange('id-fixture', nonce), 'session'); assert.equal(queued, true); assert.equal(captured.provider, 'google'); assert.equal(captured.token, 'id-fixture'); assert.equal(captured.nonce, nonce); assert.equal(Object.hasOwn(captured, 'nonce'), Boolean(nonce));
    });
  }
  await test('API adapter forwards the raw native nonce to Supabase', async () => {
    let captured; const sentinel = new Error('stop after forwarding');
    const login = sourceFunction('lib/api/auth.ts', 'loginWithGoogle', { isSupabaseAuthEnabled: () => true, signInWithSupabaseGoogleIdToken: async (...args) => { captured = args; throw sentinel; } });
    await assert.rejects(login('id', false, 'raw'), error => error === sentinel); assert.deepEqual(captured, ['id', 'raw']);
  });
  await test('native nonce cannot silently fall back to the legacy API', async () => { const login = sourceFunction('lib/api/auth.ts', 'loginWithGoogle', { isSupabaseAuthEnabled: () => false }); await assert.rejects(login('id', false, 'raw'), /not ready/); });
  for (const id of [undefined, '', '  ', 'wrong', '123-fixture.apps.googleusercontent.com']) {
    await test(`iOS build plugin handles ${JSON.stringify(id)} without unrelated config mutation`, async () => {
      let recorded; const module = { exports: {} }; const config = { name: 'Fixture', android: { allowBackup: false }, ios: { bundleIdentifier: 'com.fixture' } };
      vm.runInNewContext(fs.readFileSync(root + 'plugins/withGoogleNativeSignIn.cjs', 'utf8'), { module, process: { env: { EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: id } }, require(name) { assert.equal(name, 'react-native-nitro-google-signin/app.plugin.js'); return (value, options) => { recorded = options; return value; }; } });
      if (id === 'wrong') assert.throws(() => module.exports(config), /Invalid/);
      else { assert.equal(module.exports(config), config); assert.equal(recorded?.iosUrlScheme, id?.trim() ? 'com.googleusercontent.apps.123-fixture' : undefined); }
      assert.equal(config.android.allowBackup, false);
    });
  }
  console.log(JSON.stringify({ suite: 'google-native-signin', passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, nativeSdk: 'mocked; actual native compile/login acceptance remains separate', networkRequests: 0, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
})();
