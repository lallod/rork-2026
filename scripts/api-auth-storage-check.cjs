const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const scopeModule = loadSource('rork-2026-main/expo/lib/api/authStorageScope.ts', { globals: { URL } });
const scopeIdentity = JSON.stringify([2, 'api', 'https://fixture.invalid', 'https://fixture.invalid']);
const keyPrefix = `kurdlove.api.auth.v2.${createHash('sha256').update(scopeIdentity).digest('hex')}`;
const key = `${keyPrefix}.token`;
const removalKey = `${keyPrefix}.removal`;
const removed = JSON.stringify({ version: 1, removed: true });
const message = 'Could not access secure sign-in storage. Please try again.';
const results = [];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(platform = 'ios', durable = {}, config = {}) {
  const plain = durable.plain ?? new Map(), secure = durable.secure ?? new Map(), calls = [];
  const state = { available: true, digestResult: undefined, hook: async () => {}, afterHook: async () => {}, onExpired: () => {} };
  const env = config.env ?? { EXPO_PUBLIC_API_URL: 'https://fixture.invalid' };
  const extra = config.extra ?? {};
  const requests = [], keyOptions = [];
  let scope = null;
  try { scope = scopeModule.resolveApiAuthStorageScope({ provider: env.EXPO_PUBLIC_AUTH_PROVIDER, supabaseUrl: env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    apiBaseUrl: scopeModule.normalizeApiBaseUrl(env.EXPO_PUBLIC_API_URL ?? env.EXPO_PUBLIC_RORK_API_BASE_URL ?? extra.apiBaseUrl) }); } catch {}
  const prefix = scope ? `kurdlove.api.auth.v2.${createHash('sha256').update(scope.identity).digest('hex')}` : null;
  const operation = async (type, k, value) => { calls.push([type, k]); await state.hook(type, k, value); };
  const api = loadSource('rork-2026-main/expo/lib/api/client.ts', { imports: {
    'expo-constants': { default: { expoConfig: { extra } } },
    'react-native': { Platform: { OS: platform } },
    '@/lib/api/authSessionEvents': { notifyAuthSessionExpired: () => { calls.push(['expired']); state.onExpired(); } },
    '@/lib/api/authStorageScope': scopeModule,
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (algorithm, value) => { await operation('digest'); return state.digestResult ?? createHash(algorithm).update(value).digest('hex'); } },
    '@react-native-async-storage/async-storage': { default: {
      async getItem(k) { await operation('plain-read', k); const value = plain.get(k) ?? null; await state.afterHook('plain-read', k, value); return value; },
      async setItem(k, value) { await operation('plain-write', k, value); plain.set(k, value); await state.afterHook('plain-write', k, value); },
      async removeItem(k) { await operation('plain-remove', k); plain.delete(k); await state.afterHook('plain-remove', k); },
    } },
    'expo-secure-store': {
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
      async isAvailableAsync() { await operation('available'); return state.available; },
      async getItemAsync(k, options) { keyOptions.push(['read', options]); await operation('secure-read', k); return secure.get(k) ?? null; },
      async setItemAsync(k, value, options) { keyOptions.push(['write', options]); await operation('secure-write', k, value); secure.set(k, value); await state.afterHook('secure-write', k, value); },
      async deleteItemAsync(k, options) { keyOptions.push(['remove', options]); await operation('secure-remove', k); secure.delete(k); await state.afterHook('secure-remove', k); },
    },
  }, globals: { process: { env }, URL, URLSearchParams, Headers, setTimeout, clearTimeout, AbortController,
    fetch: async (url, options) => { requests.push({ url, authorization: new Headers(options.headers).get('Authorization') }); await state.afterHook('fetch'); return new Response('{}'); },
  } });
  return { api, plain, secure, calls, state, env, requests, keyOptions, scope, tokenKey: prefix && `${prefix}.token`, markerKey: prefix && `${prefix}.removal`,
    restart: (next = { ...config, env }) => fixture(platform, { plain, secure }, next) };
}
async function rejectsStorage(work) { await assert.rejects(work, error => error.message === message); }
async function scopeChecks() {
  const apiEnv = { EXPO_PUBLIC_API_URL: 'https://fixture.invalid' };
  const supabaseEnv = { ...apiEnv, EXPO_PUBLIC_AUTH_PROVIDER: 'supabase', EXPO_PUBLIC_SUPABASE_URL: 'https://project-one.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture-public-key' };
  const boundaries = [
    ['API origin', apiEnv, { ...apiEnv, EXPO_PUBLIC_API_URL: 'https://second.invalid' }],
    ['API base path', apiEnv, { ...apiEnv, EXPO_PUBLIC_API_URL: 'https://fixture.invalid/tenant/api' }],
    ['API port', apiEnv, { ...apiEnv, EXPO_PUBLIC_API_URL: 'https://fixture.invalid:8443' }],
    ['API scheme', apiEnv, { ...apiEnv, EXPO_PUBLIC_API_URL: 'http://fixture.invalid' }],
    ['provider', apiEnv, supabaseEnv],
    ['Supabase project', supabaseEnv, { ...supabaseEnv, EXPO_PUBLIC_SUPABASE_URL: 'https://project-two.invalid' }],
    ['Supabase API destination', supabaseEnv, { ...supabaseEnv, EXPO_PUBLIC_API_URL: 'https://second.invalid' }],
  ];
  const invalidConfigs = [
    ['missing API origin', {}],
    ['unknown provider', { ...apiEnv, EXPO_PUBLIC_AUTH_PROVIDER: 'other' }],
    ...['https://user:private@fixture.invalid', 'https://fixture.invalid?token=private', 'https://fixture.invalid#private', 'ftp://fixture.invalid', 'not-a-url'].map(url => ['unsafe API address', { ...apiEnv, EXPO_PUBLIC_API_URL: url }]),
    ['missing Supabase key', { ...supabaseEnv, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' }],
    ['missing Supabase project', { ...supabaseEnv, EXPO_PUBLIC_SUPABASE_URL: '' }],
    ...['https://project-one.invalid/path', 'https://project-one.invalid?private=1', 'https://user:private@project-one.invalid', 'ftp://project-one.invalid'].map(url => ['unsafe Supabase address', { ...supabaseEnv, EXPO_PUBLIC_SUPABASE_URL: url }]),
    ['oversized identity', { ...apiEnv, EXPO_PUBLIC_API_URL: `https://fixture.invalid/${'a'.repeat(4096)}` }],
  ];
  for (const platform of ['ios', 'android', 'web']) {
    for (const [name, aEnv, bEnv] of boundaries) {
      await test(`${platform}: ${name} changes isolate credential restoration, requests and logout`, async () => {
        const a = fixture(platform, {}, { env: { ...aEnv } }); await a.api.setApiAuthToken('account-a-fixture');
        const b = a.restart({ env: { ...bEnv } }); assert.notEqual(a.tokenKey, b.tokenKey);
        assert.equal(await b.api.getApiAuthToken(), null); await b.api.requestJson('/api/probe');
        assert.equal(b.requests[0].authorization, null);
        await b.api.setApiAuthToken('account-b-fixture'); await b.api.requestJson('/api/probe');
        assert.equal(b.requests[1].authorization, 'Bearer account-b-fixture');
        assert.equal(b.requests[1].url, `${b.scope.apiBaseUrl}/api/probe`);
        await b.api.setApiAuthToken(null); assert.equal(await b.restart().api.getApiAuthToken(), null);
        assert.equal(await a.restart().api.getApiAuthToken(), 'account-a-fixture');
        assert.equal(b.calls.some(([, k]) => k === a.tokenKey || k === a.markerKey), false);
      });
    }
    await test(`${platform}: canonical origin variants share only their intended scope`, async () => {
      const a = fixture(platform); await a.api.setApiAuthToken('canonical-fixture');
      for (const url of [' HTTPS://FIXTURE.INVALID:443/api/ ', 'https://fixture.invalid/', 'https://fixture.invalid/api']) {
        const b = a.restart({ env: { EXPO_PUBLIC_API_URL: url, EXPO_PUBLIC_AUTH_PROVIDER: ' API ' } });
        assert.equal(await b.api.getApiAuthToken(), 'canonical-fixture'); assert.equal(b.tokenKey, a.tokenKey);
      }
      const nested = fixture(platform, {}, { env: { EXPO_PUBLIC_API_URL: 'https://fixture.invalid/gateway/api/api' } });
      assert.equal(nested.api.getApiBaseUrl(), 'https://fixture.invalid/gateway/api');
      await nested.api.setApiAuthToken('nested-fixture'); assert.equal(await nested.restart().api.getApiAuthToken(), 'nested-fixture');
    });
    await test(`${platform}: legacy global credentials and removal markers stay unopened during the full session lifecycle`, async () => {
      const f = fixture(platform); const legacy = ['kurdlove.authToken', 'kurdlove.api.auth.removal.v1'];
      for (const k of legacy) { f.plain.set(k, 'legacy-private-fixture'); f.secure.set(k, 'legacy-private-fixture'); }
      assert.equal(await f.api.getApiAuthToken(), null); await f.api.setApiAuthToken('new-fixture'); await f.api.setApiAuthToken(null);
      for (const k of legacy) { assert.equal(f.plain.get(k), 'legacy-private-fixture'); assert.equal(f.secure.get(k), 'legacy-private-fixture'); }
      assert.equal(f.calls.some(([, k]) => legacy.includes(k)), false);
    });
    for (const [index, [name, env]] of invalidConfigs.entries()) {
      await test(`${platform}: ${name} (${index + 1}) fails before storage or network access`, async () => {
        const f = fixture(platform, {}, { env });
        await rejectsStorage(f.api.getApiAuthToken()); await rejectsStorage(f.api.setApiAuthToken('private-fixture'));
        await assert.rejects(f.api.requestJson('/api/probe'));
        assert.equal(f.calls.length, 0); assert.equal(f.requests.length, 0);
      });
    }
    await test(`${platform}: configuration precedence matches actual API requests`, async () => {
      for (const config of [
        { env: { EXPO_PUBLIC_API_URL: 'https://fixture.invalid/api', EXPO_PUBLIC_RORK_API_BASE_URL: 'https://ignored.invalid' }, extra: { apiBaseUrl: 'https://also-ignored.invalid' } },
        { env: { EXPO_PUBLIC_RORK_API_BASE_URL: 'https://fixture.invalid/api' }, extra: { apiBaseUrl: 'https://ignored.invalid' } },
        { env: {}, extra: { apiBaseUrl: 'https://fixture.invalid/api' } },
      ]) {
        const f = fixture(platform, {}, config); await f.api.setApiAuthToken('config-fixture'); await f.api.requestJson('/api/probe');
        assert.equal(f.tokenKey, key); assert.equal(f.requests[0].url, 'https://fixture.invalid/api/probe');
      }
      const empty = fixture(platform, {}, { env: { EXPO_PUBLIC_API_URL: '' }, extra: { apiBaseUrl: 'https://fixture.invalid' } });
      await rejectsStorage(empty.api.getApiAuthToken()); assert.equal(empty.calls.length, 0);
    });
    await test(`${platform}: observed runtime drift invalidates cached sessions and captured cleanup until restart`, async () => {
      const f = fixture(platform); await f.api.setApiAuthToken('original-fixture'); const captured = await f.api.captureApiAuthScope();
      f.env.EXPO_PUBLIC_API_URL = 'https://second.invalid'; assert.equal(captured.isCurrent(), false);
      await rejectsStorage(f.api.getApiAuthToken()); await rejectsStorage(f.api.setApiAuthToken('wrong-environment-fixture'));
      await rejectsStorage(f.api.requestJson('/api/probe')); await captured.clear(); assert.equal(f.requests.length, 0);
      f.env.EXPO_PUBLIC_API_URL = apiEnv.EXPO_PUBLIC_API_URL;
      await rejectsStorage(f.api.getApiAuthToken()); assert.equal(await f.restart().api.getApiAuthToken(), 'original-fixture');
      assert.equal(f.calls.some(([type]) => type === 'expired'), false);
    });
    for (const stage of ['digest', 'read', 'write', 'response']) {
      await test(`${platform}: environment drift during ${stage} cannot return old credentials, accept login or publish a stale response`, async () => {
        const f = fixture(platform), entered = deferred(), gate = deferred();
        const tokenStore = platform === 'web' ? f.plain : f.secure; tokenStore.set(f.tokenKey, 'existing-fixture');
        const typeToPause = stage === 'read' ? (platform === 'web' ? 'plain-read' : 'secure-read')
          : stage === 'write' ? (platform === 'web' ? 'plain-write' : 'secure-write') : stage === 'response' ? 'fetch' : 'digest';
        const hook = async (type, k) => { if (type === typeToPause && (!['read', 'write'].includes(stage) || k === f.tokenKey)) { entered.resolve(); await gate.promise; } };
        if (stage === 'response') f.state.afterHook = hook; else f.state.hook = hook;
        const work = rejectsStorage(stage === 'write' ? f.api.setApiAuthToken('new-fixture') : f.api.requestJson('/api/probe'));
        await entered.promise; f.env.EXPO_PUBLIC_API_URL = 'https://second.invalid'; gate.resolve(); await work;
        assert.equal(f.requests.length, stage === 'response' ? 1 : 0);
        const second = f.restart(); assert.equal(await second.api.getApiAuthToken(), null);
        assert.equal([...f.secure.keys(), ...f.plain.keys()].includes(second.tokenKey), false);
      });
    }
    await test(`${platform}: Supabase session cache works without an API bridge and excludes anonymous key rotation from project identity`, async () => {
      const env = { ...supabaseEnv, EXPO_PUBLIC_API_URL: '' };
      const f = fixture(platform, {}, { env }); await f.api.setApiAuthToken('supabase-fixture');
      const rotated = f.restart({ env: { ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'rotated-public-fixture', EXPO_PUBLIC_SUPABASE_URL: 'HTTPS://PROJECT-ONE.INVALID:443/' } });
      assert.equal(await rotated.api.getApiAuthToken(), 'supabase-fixture');
      await assert.rejects(rotated.api.requestJson('/api/probe'), /API base URL is not configured/); assert.equal(rotated.requests.length, 0);
      assert.equal(rotated.scope.identity.includes('public-fixture'), false);
    });
    for (const failure of ['throws', 'invalid-hash']) {
      await test(`${platform}: scope digest ${failure} is sanitized and can be retried without fallback storage`, async () => {
        const f = fixture(platform);
        if (failure === 'throws') f.state.hook = async type => { if (type === 'digest') throw Error('PRIVATE CRYPTO DETAILS'); };
        else f.state.digestResult = 'INVALID-HASH';
        await rejectsStorage(f.api.setApiAuthToken('failed-fixture'));
        assert.equal(f.plain.size + f.secure.size, 0); assert.equal(f.calls.some(([type]) => type !== 'digest'), false);
        f.state.hook = async () => {}; f.state.digestResult = undefined;
        await f.api.setApiAuthToken('retry-fixture'); assert.equal(await f.restart().api.getApiAuthToken(), 'retry-fixture');
        assert.match(f.tokenKey, /^kurdlove\.api\.auth\.v2\.[a-f0-9]{64}\.token$/);
      });
    }
    if (platform !== 'web') {
      await test(`${platform}: every native key operation retains the same explicit device-only service policy`, async () => {
        const f = fixture(platform); assert.equal(await f.api.getApiAuthToken(), null);
        await f.api.setApiAuthToken('first-fixture'); await f.api.setApiAuthToken(null); await f.api.setApiAuthToken('replacement-fixture');
        for (const operation of ['read', 'write', 'remove']) assert.ok(f.keyOptions.some(([type]) => type === operation));
        for (const [, options] of f.keyOptions) assert.equal(JSON.stringify(options), JSON.stringify({ keychainService: 'kurdlove.api.auth.v2', keychainAccessible: 7 }));
        const restarted = f.restart(); await restarted.api.setApiAuthToken(null); await restarted.api.getApiAuthToken();
        assert.ok(restarted.keyOptions.every(([, options]) => options.keychainService === 'kurdlove.api.auth.v2' && options.keychainAccessible === 7));
      });
    }
  }
}
async function main() {
  await scopeChecks();
  for (const platform of ['ios', 'android']) {
    for (const stop of ['secure-remove', 'plain-remove']) {
      await test(`${platform}: restart after interrupted ${stop} cannot restore or migrate the old credential`, async () => {
        const f = fixture(platform); f.secure.set(key, 'old-secure-fixture'); f.plain.set(key, 'old-plain-fixture');
        f.state.hook = async (type, k) => { if (type === stop && k === key) throw Error('interrupted cleanup'); };
        await rejectsStorage(f.api.setApiAuthToken(null));
        assert.equal(f.plain.get(removalKey), removed);
        const restarted = f.restart(); assert.equal(await restarted.api.getApiAuthToken(), null);
        assert.equal(f.secure.has(key), false); assert.equal(f.plain.has(key), false);
        assert.equal(f.plain.get(removalKey), removed);
        assert.equal(restarted.calls.some(([type]) => type === 'secure-write' || type === 'secure-read'), false);
      });
    }
    await test(`${platform}: an unavailable keystore still leaves a durable logout barrier`, async () => {
      const f = fixture(platform); f.secure.set(key, 'old-secure-fixture'); f.state.available = false;
      await rejectsStorage(f.api.setApiAuthToken(null)); assert.equal(f.plain.get(removalKey), removed);
      assert.equal(await f.restart().api.getApiAuthToken(), null);
    });
    await test(`${platform}: lost logout-marker acknowledgement still blocks restart restoration`, async () => {
      const f = fixture(platform); f.secure.set(key, 'old-secure-fixture');
      f.state.afterHook = async (type, k) => { if (type === 'plain-write' && k === removalKey) throw Error('lost acknowledgement'); };
      await rejectsStorage(f.api.setApiAuthToken(null)); assert.equal(f.secure.get(key), 'old-secure-fixture');
      assert.equal(await f.restart().api.getApiAuthToken(), null);
    });
  }
  for (const platform of ['ios', 'android']) {
    for (const failure of ['false', 'throw']) {
      await test(`${platform}: ${failure} availability cannot persist a plaintext token or retain the failed login in memory`, async () => {
        const f = fixture(platform); f.state.available = false;
        if (failure === 'throw') f.state.hook = async type => { if (type === 'available') throw Error('PRIVATE NATIVE ERROR'); };
        await rejectsStorage(f.api.setApiAuthToken('fixture-token'));
        assert.equal(f.plain.size, 0); assert.equal(f.secure.size, 0);
        assert.equal(await f.api.getApiAuthToken(), null);
        assert.equal(f.calls.some(c => /^(plain|secure)-/.test(c[0]) && c[1] === key), false);
      });
      await test(`${platform}: ${failure} availability cannot restore an old plaintext token`, async () => {
        const f = fixture(platform); f.plain.set(key, 'legacy-fixture'); f.state.available = false;
        if (failure === 'throw') f.state.hook = async type => { if (type === 'available') throw Error('PRIVATE NATIVE ERROR'); };
        await rejectsStorage(f.api.getApiAuthToken()); assert.equal(f.plain.get(key), 'legacy-fixture');
        assert.equal(f.calls.some(c => /^(plain|secure)-/.test(c[0]) && c[1] === key), false);
      });
    }
    await test(`${platform}: normal sign-in uses secure storage and removes a legacy plaintext copy`, async () => {
      const f = fixture(platform); f.plain.set(key, 'legacy-fixture');
      await f.api.setApiAuthToken('fresh-fixture'); assert.equal(f.secure.get(key), 'fresh-fixture'); assert.equal(f.plain.has(key), false);
      assert.equal(await f.api.getApiAuthToken(), 'fresh-fixture'); assert.equal(f.calls.some(c => c[0] === 'plain-write'), false);
    });
    await test(`${platform}: secure write failure is sanitized, preserves the old copy, and clears only this failed session`, async () => {
      const f = fixture(platform); f.plain.set(key, 'legacy-fixture');
      f.state.hook = async type => { if (type === 'secure-write') throw Error('PRIVATE TOKEN DETAIL'); };
      await rejectsStorage(f.api.setApiAuthToken('new-fixture')); assert.equal(await f.api.getApiAuthToken(), null);
      assert.equal(f.plain.get(key), 'legacy-fixture'); assert.equal(f.calls.some(c => c[0] === 'plain-write'), false);
    });
    await test(`${platform}: native reads do not import a plaintext credential into the new scope`, async () => {
      const f = fixture(platform); f.plain.set(key, 'legacy-fixture');
      assert.equal(await f.api.getApiAuthToken(), null);
      assert.equal(f.secure.has(key), false); assert.equal(f.plain.get(key), 'legacy-fixture');
      assert.equal(f.calls.some(([type]) => type === 'secure-write' || type === 'plain-remove'), false);
    });
    await test(`${platform}: obsolete unbound credentials remain unopened and unchanged`, async () => {
      const f = fixture(platform); f.plain.set(key, 'legacy-fixture');
      f.plain.set('kurdlove.authToken', 'old-plain-fixture'); f.secure.set('kurdlove.authToken', 'old-secure-fixture');
      f.state.hook = async type => { if (type === 'secure-write') throw Error('private failure'); };
      assert.equal(await f.api.getApiAuthToken(), null);
      assert.equal(f.plain.get(key), 'legacy-fixture'); assert.equal(f.plain.get('kurdlove.authToken'), 'old-plain-fixture');
      assert.equal(f.secure.get('kurdlove.authToken'), 'old-secure-fixture');
      assert.equal(f.calls.some(([, address]) => address === 'kurdlove.authToken'), false);
    });
    await test(`${platform}: failed secure read does not fall back to plaintext`, async () => {
      const f = fixture(platform); f.plain.set(key, 'legacy-fixture');
      f.state.hook = async type => { if (type === 'secure-read') throw Error('private failure'); };
      await rejectsStorage(f.api.getApiAuthToken()); assert.equal(f.calls.some(c => c[0] === 'plain-read' && c[1] === key), false);
    });
  }
  for (const platform of ['ios', 'android']) {
    for (const action of ['restore', 'login', 'logout']) {
      for (const value of ['broken-json', '{"version":2,"removed":true}', '{"version":1,"removed":false}']) {
        await test(`${platform}: ${action} preserves and rejects unknown logout marker ${value}`, async () => {
          const f = fixture(platform); f.plain.set(removalKey, value); f.secure.set(key, 'existing-fixture'); f.plain.set(key, 'legacy-fixture');
          const work = action === 'restore' ? f.api.getApiAuthToken() : f.api.setApiAuthToken(action === 'login' ? 'new-fixture' : null);
          await rejectsStorage(work);
          assert.equal(f.plain.get(removalKey), value); assert.equal(f.secure.get(key), 'existing-fixture'); assert.equal(f.plain.get(key), 'legacy-fixture');
          assert.equal(f.calls.some(([type]) => /write|remove/.test(type)), false);
        });
      }
      await test(`${platform}: ${action} does not bypass an unreadable logout marker`, async () => {
        const f = fixture(platform); f.secure.set(key, 'existing-fixture');
        f.state.hook = async (type, k) => { if (type === 'plain-read' && k === removalKey) throw Error('PRIVATE MARKER ERROR'); };
        const work = action === 'restore' ? f.api.getApiAuthToken() : f.api.setApiAuthToken(action === 'login' ? 'new-fixture' : null);
        await rejectsStorage(work); assert.equal(f.secure.get(key), 'existing-fixture');
        assert.equal(f.calls.some(([type]) => /write|remove|secure-read/.test(type)), false);
      });
    }
    await test(`${platform}: failure before the first durable marker remains visibly incomplete`, async () => {
      const f = fixture(platform); f.secure.set(key, 'existing-fixture');
      f.state.hook = async (type, k) => { if (type === 'plain-write' && k === removalKey) throw Error('disk unavailable'); };
      await rejectsStorage(f.api.setApiAuthToken(null)); await rejectsStorage(f.api.getApiAuthToken());
      assert.equal(f.plain.has(removalKey), false); assert.equal(f.secure.get(key), 'existing-fixture');
      // No device protocol can guarantee restart intent before any persistent write succeeds.
      assert.equal(await f.restart().api.getApiAuthToken(), 'existing-fixture');
    });
    await test(`${platform}: silent marker-write failure is detected before credential removal`, async () => {
      const f = fixture(platform); f.secure.set(key, 'existing-fixture');
      f.state.afterHook = async (type, k) => { if (type === 'plain-write' && k === removalKey) f.plain.delete(k); };
      await rejectsStorage(f.api.setApiAuthToken(null)); assert.equal(f.secure.get(key), 'existing-fixture');
      assert.equal(f.calls.some(([type]) => type === 'secure-remove'), false);
    });
    for (const stop of ['secure-remove', 'plain-remove']) {
      await test(`${platform}: restart resumes after lost ${stop} acknowledgement`, async () => {
        const f = fixture(platform); f.secure.set(key, 'existing-fixture'); f.plain.set(key, 'legacy-fixture');
        f.state.afterHook = async (type, k) => { if (type === stop && k === key) throw Error('lost delete acknowledgement'); };
        await rejectsStorage(f.api.setApiAuthToken(null)); assert.equal(f.plain.get(removalKey), removed);
        assert.equal(await f.restart().api.getApiAuthToken(), null); assert.equal(f.secure.has(key), false); assert.equal(f.plain.has(key), false);
      });
    }
    await test(`${platform}: startup cleanup failure stays blocked and can be retried`, async () => {
      const f = fixture(platform); f.plain.set(removalKey, removed); f.secure.set(key, 'existing-fixture'); f.state.available = false;
      await rejectsStorage(f.api.getApiAuthToken()); assert.equal(f.secure.get(key), 'existing-fixture');
      assert.equal(f.calls.some(([type]) => type === 'secure-read' || type === 'secure-write'), false);
      f.state.available = true; assert.equal(await f.api.getApiAuthToken(), null); assert.equal(f.secure.has(key), false);
      assert.equal(f.plain.get(removalKey), removed);
    });
    await test(`${platform}: repeated restart/logout keeps only the non-secret barrier and unrelated data`, async () => {
      const f = fixture(platform); f.secure.set(key, 'existing-fixture'); f.plain.set('fixture-draft', 'keep'); f.secure.set('fixture-other-key', 'keep');
      await f.api.setApiAuthToken(null);
      for (let i = 0; i < 3; i++) {
        const restarted = f.restart(); assert.equal(await restarted.api.getApiAuthToken(), null); await restarted.api.setApiAuthToken(null);
      }
      assert.deepEqual([...f.plain], [['fixture-draft', 'keep'], [removalKey, removed]]);
      assert.deepEqual([...f.secure], [['fixture-other-key', 'keep']]);
    });
    await test(`${platform}: a fresh verified login clears the barrier only after secure persistence and legacy cleanup`, async () => {
      const f = fixture(platform); f.plain.set(removalKey, removed); f.plain.set(key, 'legacy-fixture'); f.secure.set(key, 'old-fixture');
      await f.api.setApiAuthToken('new-fixture'); assert.equal(f.plain.has(removalKey), false); assert.equal(f.plain.has(key), false);
      assert.equal(await f.restart().api.getApiAuthToken(), 'new-fixture');
      const index = (type, k) => f.calls.findIndex(c => c[0] === type && c[1] === k);
      assert.ok(index('secure-write', key) < index('secure-read', key));
      assert.ok(index('secure-read', key) < index('plain-remove', key));
      assert.ok(index('plain-remove', key) < index('plain-remove', removalKey));
    });
    for (const stop of ['secure-write', 'plain-remove', 'marker-remove']) {
      await test(`${platform}: failed fresh login at ${stop} cannot release the logout barrier`, async () => {
        const f = fixture(platform); f.plain.set(removalKey, removed); f.secure.set(key, 'old-fixture'); f.plain.set(key, 'legacy-fixture');
        f.state.hook = async (type, k) => { if (stop === 'marker-remove' ? type === 'plain-remove' && k === removalKey : type === stop && k === key) throw Error('login interrupted'); };
        await rejectsStorage(f.api.setApiAuthToken('new-fixture')); assert.equal(f.plain.get(removalKey), removed);
        assert.equal(await f.restart().api.getApiAuthToken(), null);
      });
    }
    await test(`${platform}: a secure write that does not match cannot release the barrier`, async () => {
      const f = fixture(platform); f.plain.set(removalKey, removed);
      f.state.afterHook = async type => { if (type === 'secure-write') f.secure.set(key, 'wrong-fixture'); };
      await rejectsStorage(f.api.setApiAuthToken('new-fixture')); assert.equal(f.plain.get(removalKey), removed);
      assert.equal(await f.restart().api.getApiAuthToken(), null);
    });
    await test(`${platform}: unacknowledged barrier removal never restores the previous credential`, async () => {
      const f = fixture(platform); f.plain.set(removalKey, removed); f.secure.set(key, 'old-fixture');
      f.state.afterHook = async (type, k) => { if (type === 'plain-remove' && k === removalKey) throw Error('lost commit acknowledgement'); };
      await rejectsStorage(f.api.setApiAuthToken('new-fixture')); assert.equal(await f.api.getApiAuthToken(), null);
      // The new credential was verified before the barrier was removed, even if its acknowledgement was lost.
      assert.equal(await f.restart().api.getApiAuthToken(), 'new-fixture');
    });
    await test(`${platform}: startup recovery cannot erase a newer queued login`, async () => {
      const f = fixture(platform), entered = deferred(), gate = deferred(); f.plain.set(removalKey, removed); f.secure.set(key, 'old-fixture');
      f.state.hook = async type => { if (type === 'secure-remove') { entered.resolve(); await gate.promise; } };
      const restoring = f.api.getApiAuthToken(); await entered.promise; const login = f.api.setApiAuthToken('new-fixture'); gate.resolve();
      await login; assert.equal(await restoring, 'new-fixture'); assert.equal(f.secure.get(key), 'new-fixture');
      assert.equal(await f.restart().api.getApiAuthToken(), 'new-fixture');
    });
    await test(`${platform}: a stale removal-marker snapshot cannot clear the replacement session`, async () => {
      const f = fixture(platform), entered = deferred(), gate = deferred(); f.plain.set(removalKey, removed); let first = true;
      f.state.afterHook = async (type, k) => { if (type === 'plain-read' && k === removalKey && first) { first = false; entered.resolve(); await gate.promise; } };
      const restoring = f.api.getApiAuthToken(); await entered.promise; await f.api.setApiAuthToken('new-fixture'); gate.resolve();
      assert.equal(await restoring, 'new-fixture'); assert.equal(f.secure.get(key), 'new-fixture');
      assert.equal(f.calls.some(([type]) => type === 'secure-remove'), false);
    });
    for (const stop of ['marker-write', 'secure-remove', 'plain-remove']) {
      await test(`${platform}: retrying failed ${stop} through auth capture finishes logout once`, async () => {
        const f = fixture(platform); f.secure.set(key, 'existing-fixture'); f.plain.set(key, 'legacy-fixture');
        f.state.hook = async (type, k) => { if (stop === 'marker-write' ? type === 'plain-write' && k === removalKey : type === stop && k === key) throw Error('temporary storage failure'); };
        await rejectsStorage(f.api.setApiAuthToken(null)); await rejectsStorage(f.api.captureApiAuthScope());
        assert.equal(f.calls.some(([type]) => type === 'expired'), false);
        f.state.hook = async () => {};
        const captured = await f.api.captureApiAuthScope(); assert.equal(captured.token, null);
        assert.equal(await f.api.getApiAuthToken(), null); assert.equal(f.calls.filter(([type]) => type === 'expired').length, 1);
        assert.equal(f.secure.has(key), false); assert.equal(f.plain.has(key), false); assert.equal(f.plain.get(removalKey), removed);
        assert.equal(await f.restart().api.getApiAuthToken(), null);
      });
    }
    await test(`${platform}: delayed retry completion cannot expire a newer account`, async () => {
      const f = fixture(platform), entered = deferred(), gate = deferred(); f.secure.set(key, 'existing-fixture'); f.state.available = false;
      await rejectsStorage(f.api.setApiAuthToken(null)); f.state.available = true;
      f.state.hook = async type => { if (type === 'secure-remove') { entered.resolve(); await gate.promise; } };
      const retrying = f.api.captureApiAuthScope(); await entered.promise;
      const login = f.api.setApiAuthToken('replacement-fixture'); gate.resolve(); await login;
      assert.equal((await retrying).token, 'replacement-fixture'); assert.equal(f.secure.get(key), 'replacement-fixture');
      assert.equal(f.calls.some(([type]) => type === 'expired'), false);
    });
    await test(`${platform}: concurrent retry readers emit only one expiry and preserve the logout barrier`, async () => {
      const f = fixture(platform); f.secure.set(key, 'existing-fixture'); f.state.available = false;
      await rejectsStorage(f.api.setApiAuthToken(null)); f.state.available = true;
      assert.deepEqual(await Promise.all([f.api.getApiAuthToken(), f.api.getApiAuthToken()]), [null, null]);
      assert.equal(f.calls.filter(([type]) => type === 'expired').length, 1); assert.equal(f.plain.get(removalKey), removed);
    });
    await test(`${platform}: actual API logout action can finish an earlier failed logout without reusing credentials`, async () => {
      const f = fixture(platform), requests = []; let current = true;
      f.secure.set(key, 'existing-fixture'); f.state.onExpired = () => { current = false; };
      const source = ts.createSourceFile('auth.ts', fs.readFileSync('rork-2026-main/expo/lib/api/auth.ts', 'utf8'), ts.ScriptTarget.Latest, true);
      const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'logoutLiveUser'); assert.ok(fn);
      const logout = evaluate(`${fn.getText(source)}\nmodule.exports = logoutLiveUser;`, 'logout-action.ts', { globals: {
        captureApiAuthScope: f.api.captureApiAuthScope, isSupabaseAuthEnabled: () => false,
        requestJson: async (url, options) => { requests.push(url); assert.equal(options.headers.Authorization, 'Bearer existing-fixture'); return { user: { id: 'fixture-user' } }; },
        disconnectNativePurchases: async () => {},
      } });
      f.state.hook = async type => { if (type === 'secure-remove') throw Error('temporary failure'); };
      await rejectsStorage(logout('fixture-user', () => current)); assert.equal(current, true);
      f.state.hook = async () => {};
      await logout('fixture-user', () => current); assert.equal(current, false);
      assert.deepEqual(requests, ['/api/auth/me']); assert.equal(f.calls.filter(([type]) => type === 'expired').length, 1);
      assert.equal(await f.restart().api.getApiAuthToken(), null);
    });
    await test(`${platform}: actual access restoration shows pending cleanup failure and resets access after retry`, async () => {
      const f = fixture(platform), states = [];
      f.plain.set(removalKey, removed); f.secure.set(key, 'existing-fixture'); f.state.available = false;
      const { node, source } = variableInitializer('rork-2026-main/expo/contexts/AppAccessContext.tsx', 'restoreStoredAccess');
      const globals = {
        mountedRef: { current: true }, restoreAttemptRef: { current: 0 }, isSupabaseAuthEnabled: () => false,
        getApiAuthToken: f.api.getApiAuthToken, fetchStoredApiAuthUser: () => { throw Error('Must not authenticate a removed session'); },
        ...loadSource('rork-2026-main/expo/lib/auth/sessionRecovery.ts'),
        resetAccess: () => states.push(['reset']), adoptAuthenticatedUser: () => { throw Error('Must not adopt a removed session'); },
      };
      for (const name of ['HasLoadedStoredAccess', 'HasSessionRestoreError', 'RoleState', 'DataSourceModeState', 'HasLiveAuthSession', 'RequiresLegalConsent', 'VerifiedAuthUserId']) globals[`set${name}`] = value => states.push([name, value]);
      const restore = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'restore-access.ts', { globals });
      await restore(); assert.ok(states.some(([name, value]) => name === 'HasSessionRestoreError' && value === true));
      assert.equal(states.some(([name]) => name === 'reset'), false);
      states.length = 0; f.state.available = true; await restore(); assert.ok(states.some(([name]) => name === 'reset'));
      assert.equal(states.some(([name, value]) => name === 'HasSessionRestoreError' && value === true), false);
      assert.equal(f.secure.has(key), false);
    });
  }
  await test('A late failed login cannot clear the newer queued account', async () => {
    const f = fixture(), gate = deferred(), entered = deferred(); let first = true;
    f.state.hook = async type => { if (type === 'available' && first) { first = false; entered.resolve(); await gate.promise; throw Error('first unavailable'); } };
    const rejected = rejectsStorage(f.api.setApiAuthToken('first-fixture')); await entered.promise;
    const saved = f.api.setApiAuthToken('second-fixture'); gate.resolve(); await rejected; await saved;
    assert.equal(await f.api.getApiAuthToken(), 'second-fixture'); assert.equal(f.secure.get(key), 'second-fixture');
  });
  await test('A late failed restore cannot replace or reject a newer successful login', async () => {
    const f = fixture(), gate = deferred(), entered = deferred();
    f.state.hook = async type => { if (type === 'secure-read') { entered.resolve(); await gate.promise; throw Error('stale read'); } };
    const loading = f.api.getApiAuthToken(); await entered.promise; await f.api.setApiAuthToken('new-fixture'); gate.resolve();
    assert.equal(await loading, 'new-fixture');
  });
  await test('Secure-store availability can recover for a deliberate new login after failure', async () => {
    const f = fixture(); f.state.available = false; await rejectsStorage(f.api.setApiAuthToken('failed-fixture'));
    f.state.available = true; await f.api.setApiAuthToken('retry-fixture'); assert.equal(await f.api.getApiAuthToken(), 'retry-fixture');
  });
  await test('Successful sign-out still clears both stores and the in-memory session', async () => {
    const f = fixture(); await f.api.setApiAuthToken('fixture'); f.plain.set(key, 'old-fixture'); await f.api.setApiAuthToken(null);
    assert.equal(f.plain.has(key), false); assert.equal(f.plain.get(removalKey), removed);
    assert.equal(f.secure.size, 0); assert.equal(await f.api.getApiAuthToken(), null);
  });
  await test('Unavailable secure storage makes sign-out failure visible without restoring this runtime session', async () => {
    const f = fixture(); await f.api.setApiAuthToken('fixture'); f.state.available = false;
    await rejectsStorage(f.api.setApiAuthToken(null)); await rejectsStorage(f.api.getApiAuthToken());
    assert.equal(f.secure.get(key), 'fixture'); assert.equal(f.plain.get(removalKey), removed);
    assert.equal(await f.restart().api.getApiAuthToken(), null);
  });
  await test('Web uses scoped AsyncStorage and never calls native SecureStore', async () => {
    const f = fixture('web'); f.plain.set(key, 'web-fixture'); assert.equal(await f.api.getApiAuthToken(), 'web-fixture');
    await f.api.setApiAuthToken('new-web-fixture'); assert.equal(f.plain.get(key), 'new-web-fixture'); await f.api.setApiAuthToken(null);
    assert.equal(f.plain.size, 0); assert.equal(f.calls.some(c => c[0] === 'available' || c[0].startsWith('secure-')), false);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
