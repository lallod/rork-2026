const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(options = {}) {
  const values = new Map([['unrelated-draft', 'preserved']]), calls = [], listeners = new Set();
  let current = true, session = null, sequence = 0, clock = 100000;
  const storage = {
    get length() { return values.size; }, key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (options.storageError) throw new Error('private storage detail'); if (!options.dropWrites) values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
  const window = {
    sessionStorage: storage,
    location: { origin: options.origin ?? 'https://fixture.example.test', assign: url => calls.push(['navigate', url]) },
    history: { state: { navigation: 'preserve' }, replaceState: (...args) => calls.push(['cleanUrl', ...args]) },
  };
  const result = options.result ?? { data: { user: { id: 'google-user' }, session: { user: { id: 'google-user' }, access_token: 'fixture-access', refresh_token: 'fixture-refresh' } }, error: null };
  const main = { auth: {
    async getSession() { await options.getSession?.(); return { data: { session }, error: options.sessionError ? new Error('private session error') : null }; },
    onAuthStateChange(listener) { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
    async setSession(tokens) { calls.push(['setSession', tokens]); session = result.data.session; for (const fn of listeners) fn('SIGNED_IN', session); return { data: { session }, error: options.installError ? new Error('private install error') : null }; },
  } };
  const imports = {
    '@supabase/supabase-js': { createClient(url, key, config) {
      calls.push(['client', url, key, config]);
      if (options.realSdk) return require(path.resolve(root, 'node_modules/@supabase/supabase-js')).createClient(url, key, config);
      return { auth: {
        async signInWithOAuth(input) {
          calls.push(['authorize', input]); storage.setItem(`${config.auth.storageKey}-code-verifier`, 'fixture-private-verifier');
          await options.authorize?.();
          const target = new URL(`${url}/auth/v1/authorize`);
          target.searchParams.set('redirect_to', input.options.redirectTo);
          target.searchParams.set('provider', input.provider);
          return { data: { url: options.authorizeUrl ?? target.href, flowId: options.flowId }, error: options.authorizeError ? new Error('private provider detail') : null };
        },
        async exchangeCodeForSession(...args) { calls.push(['exchange', ...args]); await options.exchange?.(); return result; },
      } };
    } },
    'expo-crypto': { randomUUID: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}` },
    '@/lib/supabase/client': { supabase: main, isSupabaseAuthEnabled: () => options.enabled !== false },
    '@/lib/auth/authMutations': { async runAuthMutation(fn) { calls.push(['queue']); await options.queue?.(); return fn(); } },
    '@/lib/legal/policies': { CURRENT_LEGAL_POLICY_VERSION: 'fixture-current-policy' },
  };
  const globals = {
    URL, URLSearchParams, window, Date: { now: () => clock }, setTimeout, clearTimeout, AbortController,
    process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-fixture-key' } },
    fetch: options.fetch ?? (() => { throw new Error('No network allowed'); }),
  };
  const load = () => loadSource(root + 'lib/auth/googleWebOAuth.web.ts', { imports, globals });
  const auth = load();
  const intentKey = 'kurdlove.google.pkce.fixture.supabase.co.intent';
  return {
    auth, load, calls, values, listeners, window, intentKey,
    start: (register = false, consent = false) => auth.startGoogleWebOAuth(register, consent, () => current),
    complete: url => auth.completeGoogleWebOAuth(url, () => current),
    stop: () => { current = false; }, advance: ms => { clock += ms; },
    change(id, event = id ? 'SIGNED_IN' : 'SIGNED_OUT') { session = id ? { user: { id } } : null; for (const listener of listeners) listener(event, session); },
    get session() { return session; },
    intent() { return JSON.parse(values.get(intentKey)); },
    alterIntent(fn) { const value = this.intent(); fn(value); values.set(intentKey, JSON.stringify(value)); },
    callback(extra = '') {
      const intent = this.intent();
      return `${window.location.origin}/auth?provider=google&mode=${intent.mode}&oauth_attempt=${intent.attempt}&code=fixture-code${extra}`;
    },
  };
}
const noExchange = f => assert.equal(f.calls.some(item => ['exchange', 'setSession'].includes(item[0])), false);
const clean = f => { assert.equal(f.values.size, 1); assert.equal(f.values.get('unrelated-draft'), 'preserved'); assert.equal(f.listeners.size, 0); };
async function reject(f, url) { await assert.rejects(f.complete(url), error => error.message === 'Could not sign in with Google'); }

function returnEffectFixture(options = {}) {
  const file = root + 'app/auth.tsx', source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes('const attempt = googleReturn.current')) effect = node.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(source); assert.ok(effect);
  const calls = [], gate = deferred(), googleReturn = { current: null }, googleReturnMounted = { current: false };
  const run = evaluate(`module.exports = ${effect.getText(source)}`, 'effect.ts', { globals: {
    Platform: { OS: options.platform ?? 'web' }, IS_GOOGLE_AUTH_CONFIGURED: options.configured !== false,
    hasRestoredDraft: options.restored !== false, incomingUrl: options.url ?? 'https://fixture.example.test/auth?provider=google&code=fixture',
    googleReturn, googleReturnMounted, URL,
    setIsBusy: value => calls.push(['busy', value]), setStatus: value => calls.push(['status', value]),
    finishGoogleWebOAuth: async (_url, isCurrent) => { calls.push(['complete', isCurrent]); return gate.promise; },
    finishLiveAuthSession: async value => calls.push(['finish', value]),
  } });
  return { run, calls, gate, googleReturn };
}

(async () => {
  await test('web start uses the configured Supabase authorize endpoint and PKCE in tab storage', async () => {
    const f = fixture(); await f.start(); const config = f.calls.find(item => item[0] === 'client')[3].auth;
    assert.equal(config.flowType, 'pkce'); assert.equal(config.detectSessionInUrl, false); assert.equal(config.autoRefreshToken, false); assert.equal(config.storage, f.window.sessionStorage);
    const request = f.calls.find(item => item[0] === 'authorize')[1];
    assert.equal(request.provider, 'google'); assert.equal(request.options.skipBrowserRedirect, true); assert.equal(request.options.queryParams.prompt, 'select_account');
    assert.equal(Object.hasOwn(request.options, 'scopes'), false); assert.equal(Object.hasOwn(request.options.queryParams, 'access_type'), false);
    const url = new URL(f.calls.find(item => item[0] === 'navigate')[1]); assert.equal(url.origin, 'https://fixture.supabase.co');
    assert.equal(new URL(request.options.redirectTo).pathname, '/auth'); assert.equal(f.intent().policyVersion, null);
  });
  for (const [name, options] of Object.entries({ disabled: { enabled: false }, insecure: { origin: 'http://public.example.test' }, 'storage-denied': { storageError: true }, 'storage-dropped': { dropWrites: true }, 'provider-error': { authorizeError: true }, 'session-error': { sessionError: true }, 'untrusted-authorize': { authorizeUrl: 'https://evil.example.test/' } })) {
    await test(`start refuses ${name} without navigation`, async () => {
      const f = fixture(options); await assert.rejects(f.start()); assert.equal(f.calls.some(item => item[0] === 'navigate'), false); noExchange(f); clean(f);
    });
  }
  for (const origin of ['http://127.0.0.1:8098', 'http://localhost:8098', 'http://[::1]:8098']) {
    await test(`local development origin ${origin} stays same-origin`, async () => { const f = fixture({ origin }); await f.start(); assert.equal(new URL(f.calls.find(item => item[0] === 'authorize')[1].options.redirectTo).origin, origin); });
  }
  await test('registration requires both UI consents before leaving', async () => { const f = fixture(); await assert.rejects(f.start(true, false)); assert.equal(f.calls.length, 0); });
  await test('signed-in account is never replaced by starting web Google', async () => { const f = fixture(); f.change('other'); await assert.rejects(f.start()); noExchange(f); assert.equal(f.session.user.id, 'other'); });
  await test('start rejects an unmounted screen', async () => { const f = fixture(); f.stop(); await assert.rejects(f.start()); assert.equal(f.calls.length, 0); });
  await test('start double tap generates only one provider request', async () => { const gate = deferred(), f = fixture({ authorize: () => gate.promise }); const first = f.start(); await tick(); await assert.rejects(f.start()); gate.resolve(); await first; assert.equal(f.calls.filter(item => item[0] === 'authorize').length, 1); });
  await test('late start cannot navigate after a screen change', async () => { const gate = deferred(), f = fixture({ authorize: () => gate.promise }); const first = f.start(); await tick(); f.stop(); gate.resolve(); await assert.rejects(first); clean(f); assert.equal(f.calls.some(item => item[0] === 'navigate'), false); });
  for (const register of [false, true]) {
    await test(`successful ${register ? 'registration' : 'login'} callback after reload exchanges once and cleans up`, async () => {
      const f = fixture({ flowId: 'fixture-flow-id' }); await f.start(register, register); const url = f.callback();
      const result = await f.load().completeGoogleWebOAuth(url, () => true);
      assert.equal(result.acceptLegalPolicies, register); assert.equal(result.session.user.id, 'google-user');
      assert.equal(f.calls.filter(item => item[0] === 'exchange').length, 1);
      assert.equal(f.calls.find(item => item[0] === 'exchange')[2].flowId, 'fixture-flow-id');
      assert.equal(f.calls.find(item => item[0] === 'setSession')[1].refresh_token, 'fixture-refresh');
      assert.equal(f.calls.find(item => item[0] === 'cleanUrl')[3], `/auth?mode=${register ? 'register' : 'login'}`);
      assert.equal(f.calls.find(item => item[0] === 'cleanUrl')[1].navigation, 'preserve'); clean(f);
      await reject(f, url); assert.equal(f.calls.filter(item => item[0] === 'exchange').length, 1);
    });
  }
  const mutations = {
    'wrong-origin': url => url.replace('fixture.example.test', 'evil.example.test'),
    'wrong-path': url => url.replace('/auth?', '/other?'),
    'wrong-attempt': url => url.replace('oauth_attempt=', 'ignored='),
    'mode-escalation': url => url.replace('mode=login', 'mode=register'),
    'recovery-mode': url => url.replace('mode=login', 'mode=recovery'),
    'duplicate-code': url => `${url}&code=other`, 'duplicate-provider': url => `${url}&provider=google`,
    'duplicate-mode': url => `${url}&mode=login`, 'duplicate-attempt': url => `${url}&oauth_attempt=other`,
    'implicit-token': url => `${url}#access_token=private`, 'query-token': url => `${url}&access_token=private`,
    'query-refresh-token': url => `${url}&refresh_token=private`,
    'refresh-token': url => `${url}#refresh_token=private`,
    'missing-code': url => url.replace('&code=fixture-code', ''),
    'empty-code': url => url.replace('code=fixture-code', 'code=%20'),
    'provider-error': url => `${url}&error=server_error&error_description=private-secret`,
    'fragment-error': url => `${url}#error_code=server_error&error_description=private-secret`,
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await test(`callback rejects ${name} without adopting a session`, async () => { const f = fixture(); await f.start(); await reject(f, mutate(f.callback())); noExchange(f); assert.equal(f.listeners.size, 0); });
  }
  for (const suffix of ['&error=access_denied', '#error=access_denied&error_description=private']) {
    await test(`Google cancellation ${suffix[0]} is quiet, cleans up and does not log in`, async () => { const f = fixture(); await f.start(); assert.equal(await f.complete(f.callback(suffix)), null); noExchange(f); clean(f); });
  }
  for (const change of ['expired', 'future', 'missing', 'malformed', 'old-policy']) {
    await test(`callback refuses ${change} tab-local intent`, async () => {
      const f = fixture(); await f.start(true, true); const url = f.callback();
      if (change === 'expired') f.advance(900001);
      if (change === 'future') f.advance(-1);
      if (change === 'missing') f.values.delete(f.intentKey);
      if (change === 'malformed') f.values.set(f.intentKey, 'private broken json');
      if (change === 'old-policy') f.alterIntent(value => { value.policyVersion = 'old'; });
      await reject(f, url); noExchange(f);
    });
  }
  await test('email and Apple callbacks cannot consume Google intent', async () => { const f = fixture(); await f.start(); const before = f.values.get(f.intentKey); assert.equal(await f.complete('https://fixture.example.test/auth?provider=apple&code=other'), null); assert.equal(f.values.get(f.intentKey), before); noExchange(f); });
  await test('a different browser tab has no accepted callback intent', async () => { const first = fixture(); await first.start(); const second = fixture(); await reject(second, first.callback()); noExchange(second); });
  for (const phase of ['before', 'exchange', 'queue']) {
    await test(`account change during ${phase} preserves the newer account`, async () => {
      const gate = deferred(), f = fixture(phase === 'exchange' ? { exchange: () => gate.promise } : phase === 'queue' ? { queue: () => gate.promise } : {});
      await f.start(); const url = f.callback(); if (phase === 'before') f.change('new-user');
      const task = f.complete(url); const rejected = assert.rejects(task, /Could not sign in/); await tick();
      if (phase !== 'before') f.change('new-user'); gate.resolve(); await rejected;
      assert.equal(f.calls.some(item => item[0] === 'setSession'), false); assert.equal(f.session.user.id, 'new-user'); clean(f);
    });
  }
  await test('login then logout in another tab invalidates the pending callback', async () => { const gate = deferred(), f = fixture({ exchange: () => gate.promise }); await f.start(); const task = f.complete(f.callback()); await tick(); f.change('other'); f.change(null); gate.resolve(); await assert.rejects(task); assert.equal(f.calls.some(item => item[0] === 'setSession'), false); clean(f); });
  await test('unmount while exchanging never installs the late result', async () => { const gate = deferred(), f = fixture({ exchange: () => gate.promise }); await f.start(); const task = f.complete(f.callback()); await tick(); f.stop(); gate.resolve(); await assert.rejects(task); assert.equal(f.calls.some(item => item[0] === 'setSession'), false); clean(f); });
  await test('parallel callbacks cannot exchange a code twice', async () => { const gate = deferred(), f = fixture({ exchange: () => gate.promise }); await f.start(); const url = f.callback(); const first = f.complete(url); await tick(); await reject(f, url); gate.resolve(); await first; assert.equal(f.calls.filter(item => item[0] === 'exchange').length, 1); clean(f); });
  for (const result of [{ data: { session: null, user: null }, error: new Error('private secret') }, { data: { session: { access_token: 'a', refresh_token: 'b', user: { id: 'wrong' } }, user: { id: 'expected' } } }, { data: { session: { access_token: 'a', user: { id: 'user' } }, user: { id: 'user' } } }]) {
    await test(`invalid exchange result ${results.length} cannot be adopted`, async () => { const f = fixture({ result }); await f.start(); await reject(f, f.callback()); assert.equal(f.calls.some(item => item[0] === 'setSession'), false); clean(f); });
  }
  await test('native module stub refuses web navigation and ignores web callback', async () => { const stub = loadSource(root + 'lib/auth/googleWebOAuth.ts'); await assert.rejects(stub.startGoogleWebOAuth(false, false, () => true)); assert.equal(await stub.completeGoogleWebOAuth('anything', () => true), null); });
  await test('web return survives StrictMode effect cleanup without duplicate exchange or activation', async () => {
    const f = returnEffectFixture(); const first = f.run(); first(); const second = f.run(); await tick();
    assert.equal(f.calls.filter(item => item[0] === 'complete').length, 1); assert.equal(f.calls.find(item => item[0] === 'complete')[1](), true);
    f.gate.resolve({ user: { id: 'fixture' } }); await tick();
    assert.equal(f.calls.filter(item => item[0] === 'finish').length, 1);
    second(); const third = f.run(); await tick(); assert.equal(f.calls.filter(item => item[0] === 'finish').length, 1); third();
  });
  await test('leaving the auth screen invalidates the return and suppresses late UI writes', async () => {
    const f = returnEffectFixture(), cleanup = f.run(); await tick(); cleanup(); const count = f.calls.length;
    assert.equal(f.calls.find(item => item[0] === 'complete')[1](), false); f.gate.resolve({ user: { id: 'fixture' } }); await tick(); assert.equal(f.calls.length, count);
  });
  await test('cancelled Google return finishes busy state without an app session', async () => {
    const f = returnEffectFixture(), cleanup = f.run(); f.gate.resolve(null); await tick(); assert.equal(f.calls.some(item => item[0] === 'finish'), false); assert.deepEqual(f.calls.at(-1), ['busy', false]); cleanup();
  });
  for (const options of [{ platform: 'android' }, { platform: 'ios' }, { configured: false }, { restored: false }, { url: 'https://fixture.example.test/auth?provider=apple' }, { url: 'https://fixture.example.test/auth?mode=recovery' }]) {
    await test(`web callback effect stays inert for ${JSON.stringify(options)}`, async () => { const f = returnEffectFixture(options); assert.equal(f.run(), undefined); await tick(); assert.equal(f.calls.length, 0); });
  }
  for (const accepted of [false, true]) {
    await test(`API finalization receives only verified adapter consent (${accepted})`, async () => {
      const file = root + 'lib/api/auth.ts', source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const fn = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'finishGoogleWebOAuth');
      const calls = []; const session = { user: { id: 'fixture' } };
      const finish = evaluate(`${fn.getText(source)}\nmodule.exports = finishGoogleWebOAuth;`, 'finalize.ts', { globals: {
        isSupabaseAuthEnabled: () => true, completeGoogleWebOAuth: async () => ({ session, acceptLegalPolicies: accepted }),
        finalizeGoogleSupabaseSession: async (...args) => { calls.push(args); return 'finished'; },
      } });
      assert.equal(await finish('url-with-fake-consent', () => true), 'finished'); assert.equal(calls[0][1], accepted); assert.equal(calls[0][0].session, session);
    });
  }
  await test('installed Supabase SDK generates S256 and exchanges the matching verifier with fake transport only', async () => {
    const requests = [];
    const token = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: 'google-user', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.fixture`;
    const session = { access_token: token, refresh_token: 'fake-refresh', expires_in: 3600, token_type: 'bearer', user: { id: 'google-user', identities: [{ provider: 'google' }] } };
    const f = fixture({ realSdk: true, fetch: async (url, init) => { requests.push([String(url), JSON.parse(init.body)]); return new Response(JSON.stringify(session), { status: 200, headers: { 'Content-Type': 'application/json' } }); } });
    await f.start(); const authorize = new URL(f.calls.find(item => item[0] === 'navigate')[1]);
    assert.equal(authorize.searchParams.get('code_challenge_method'), 's256');
    assert.equal(authorize.searchParams.get('provider'), 'google'); assert.equal(authorize.searchParams.get('prompt'), 'select_account');
    const returned = await f.complete(f.callback()); assert.equal(returned.session.user.id, 'google-user');
    assert.equal(requests.length, 1); assert.equal(requests[0][0], 'https://fixture.supabase.co/auth/v1/token?grant_type=pkce');
    assert.equal(requests[0][1].auth_code, 'fixture-code');
    assert.equal(crypto.createHash('sha256').update(requests[0][1].code_verifier).digest('base64url'), authorize.searchParams.get('code_challenge'));
    clean(f);
  });
  console.log(JSON.stringify({ suite: 'google-web-oauth', passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, networkRequests: 0, providerActivated: false, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
})();
