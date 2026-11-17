const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/lib/onboarding/cityLookup.ts';
const screen = 'rork-2026-main/expo/app/onboarding-profile.tsx';
const project = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const fixture = { city: 'Stockholm', country: 'Sweden', latitude: 59.3293, longitude: 18.0686 };
const row = { lat: '59.3293', lon: '18.0686', address: { city: 'Stockholm', country: 'Sweden' } };
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const gate = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function mobile({ platform = 'android', config = { url: 'https://city.fixture.test/v1/city', supabaseUrl: project }, location = {}, transport, session } = {}) {
  const calls = [], timers = new Map(); let serial = 0;
  const api = loadSource(file, { imports: {
    'react-native': { Platform: { OS: platform } },
    'expo-location': {
      Accuracy: { Balanced: 3 },
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getCurrentPositionAsync: async () => ({ coords: fixture }),
      getLastKnownPositionAsync: async () => null,
      reverseGeocodeAsync: async () => [{ city: fixture.city, country: fixture.country }], ...location,
    },
    './cityLookupConfig': { CITY_LOOKUP_CONFIGURATION: config },
    '@/lib/supabase/client': { supabase: { auth: { getSession: session || (async () => ({ data: { session: { access_token: 'fixture.token.only' } } })) } } },
    '@/lib/api/client': { requestPublicJsonUrl: async (url, options) => {
      calls.push({ url, options: copy(options) });
      return transport ? transport(url, options) : { result: fixture, attribution: 'OpenStreetMap' };
    } },
  }, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } },
    setTimeout: (fn, ms) => { const id = ++serial; timers.set(id, { fn, ms }); return id; }, clearTimeout: id => timers.delete(id) } });
  return { api: { ...api,
    resolveCityCountry: (lat, lon, isCurrent = () => true) => api.resolveCityCountry(lat, lon, isCurrent),
    resolveManualCityCountry: (query, isCurrent = () => true) => api.resolveManualCityCountry(query, isCurrent),
  }, calls, timers };
}
function callback(name, globals) {
  const { node, source } = variableInitializer(screen, name);
  return evaluate('module.exports = ' + node.getText(source), screen, { globals: { useCallback: fn => fn, ...globals } });
}

async function main() {
  for (const platform of ['android', 'ios', 'web']) await test(`${platform}: human permission has no network deadline`, async () => {
    const permission = gate(); let positions = 0;
    const h = mobile({ platform, location: { requestForegroundPermissionsAsync: () => permission.promise,
      getCurrentPositionAsync: async () => { positions++; return { coords: fixture }; } } });
    const operation = h.api.locatePhone(() => true); await flush();
    assert.equal(h.timers.size, 0); assert.equal(positions, 0);
    permission.resolve({ status: 'granted' });
    assert.equal((await operation).latitude, fixture.latitude); assert.equal(positions, 1);
  });
  await test('Account departure while permission is open never starts GPS', async () => {
    const permission = gate(); let current = true;
    const h = mobile({ location: { requestForegroundPermissionsAsync: () => permission.promise,
      getCurrentPositionAsync: () => { throw new Error('must not start'); } } });
    const operation = h.api.locatePhone(() => current); current = false; permission.resolve({ status: 'granted' });
    assert.equal(await operation, null);
  });
  await test('Permission denial is distinct from unavailable position', async () => {
    const h = mobile({ location: { requestForegroundPermissionsAsync: async () => ({ status: 'denied' }) } });
    await assert.rejects(h.api.locatePhone(() => true), error => error.message === h.api.LOCATION_DENIED);
  });
  await test('GPS timeout uses only a bounded recent/approximate fallback', async () => {
    let options;
    const h = mobile({ location: { getCurrentPositionAsync: () => gate().promise,
      getLastKnownPositionAsync: async value => { options = copy(value); return { coords: fixture }; } } });
    const operation = h.api.locatePhone(() => true); await flush();
    const timer = [...h.timers.values()].find(t => t.ms === 12000); assert.ok(timer); timer.fn();
    assert.equal((await operation).longitude, fixture.longitude);
    assert.deepEqual(options, { maxAge: 300000, requiredAccuracy: 5000 });
  });
  await test('Missing GPS does not tell an already-authorized user to grant permission', async () => {
    const h = mobile({ location: { getCurrentPositionAsync: async () => null } });
    await assert.rejects(h.api.locatePhone(() => true), error => error.message === h.api.LOCATION_UNAVAILABLE);
  });
  await test('Late position after account departure is discarded', async () => {
    const position = gate(); let current = true;
    const h = mobile({ location: { getCurrentPositionAsync: () => position.promise } });
    const operation = h.api.locatePhone(() => current); await flush(); current = false;
    position.resolve({ coords: fixture }); assert.equal(await operation, null);
  });
  await test('Native reverse lookup avoids third party network on complete result', async () => {
    const h = mobile(); assert.equal((await h.api.resolveCityCountry(59, 18)).city, 'Stockholm'); assert.equal(h.calls.length, 0);
  });
  await test('Partial native city cannot be accepted as a full city and country', async () => {
    const h = mobile({ location: { reverseGeocodeAsync: async () => [{ country: 'Sweden' }] } });
    assert.equal((await h.api.resolveCityCountry(59.329345, 18.068699)).city, 'Stockholm');
    assert.deepEqual(JSON.parse(h.calls[0].options.body), { latitude: 59.33, longitude: 18.07 });
  });
  await test('Native reverse lookup timeout proceeds without hanging onboarding', async () => {
    const h = mobile({ location: { reverseGeocodeAsync: () => gate().promise } });
    const operation = h.api.resolveCityCountry(59, 18); await flush();
    [...h.timers.values()].find(t => t.ms === 6000).fn(); assert.ok(await operation); assert.equal(h.calls.length, 1);
  });
  await test('Web bypasses unavailable native geocoder and uses scoped gateway', async () => {
    const h = mobile({ platform: 'web', location: { reverseGeocodeAsync: () => { throw new Error('not on web'); } } });
    assert.ok(await h.api.resolveCityCountry(59, 18)); assert.equal(h.calls.length, 1);
  });
  await test('Manual lookup is explicit POST city/country with initiating token, bounded time and no redirect', async () => {
    const h = mobile(); assert.deepEqual(copy(await h.api.resolveManualCityCountry(' Stockholm , Sweden ')), fixture);
    assert.deepEqual(h.calls[0], { url: 'https://city.fixture.test/v1/city', options: { method: 'POST', timeoutMs: 20000, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fixture.token.only' }, body: JSON.stringify({ city: 'Stockholm', country: 'Sweden' }) } });
  });
  for (const query of ['Stockholm', 'Stockholm,', 'Stockholm, Sweden, Extra', 'email@example.com, Sweden', '123 Main St, Sweden']) {
    await test(`Non-city input is never sent: ${query}`, async () => {
      const h = mobile(); assert.equal(await h.api.resolveManualCityCountry(query), null); assert.equal(h.calls.length, 0);
    });
  }
  for (const query of ['هەولێر, عێراق', 'Saint\u2011Louis, Senegal', 'Abidjan, C\u00f4te d\u2019Ivoire']) {
    await test(`Unicode place names are preserved: ${query}`, async () => {
      const h = mobile(); assert.ok(await h.api.resolveManualCityCountry(query)); assert.equal(h.calls.length, 1);
      assert.equal(Object.values(JSON.parse(h.calls[0].options.body)).join(', '), query);
    });
  }
  for (const config of [null, { url: 'https://city.fixture.test/v1/city', supabaseUrl: 'https://other.supabase.co' },
    { url: 'http://city.fixture.test/v1/city', supabaseUrl: project }, { url: 'https://u:p@city.fixture.test/v1/city', supabaseUrl: project },
    { url: 'https://city.fixture.test/v1/city?redirect=other', supabaseUrl: project }, { url: 'https://city.fixture.test/other', supabaseUrl: project }]) {
    await test(`Disabled or foreign gateway configuration is blocked: ${JSON.stringify(config)}`, async () => {
      const h = mobile({ config }); await assert.rejects(h.api.resolveManualCityCountry('Oslo, Norway')); assert.equal(h.calls.length, 0);
    });
  }
  for (const result of [undefined, { ...fixture, latitude: 91 }, { ...fixture, longitude: NaN }, { ...fixture, city: '' }, { ...fixture, country: 3 }]) {
    await test(`Malformed gateway result rejected: ${JSON.stringify(result)}`, async () => {
      const h = mobile({ transport: () => ({ result, attribution: 'OpenStreetMap' }) });
      await assert.rejects(h.api.resolveManualCityCountry('Oslo, Norway'));
    });
  }
  await test('Empty results differ from service/authorization failures', async () => {
    assert.equal(await mobile({ transport: () => ({ result: null, attribution: 'OpenStreetMap' }) }).api.resolveManualCityCountry('Oslo, Norway'), null);
    const h = mobile({ transport: () => { throw new Error('sensitive provider detail'); } });
    await assert.rejects(h.api.resolveManualCityCountry('Oslo, Norway'), e => e.message === h.api.CITY_LOOKUP_UNAVAILABLE);
  });
  await test('Missing session never sends a gateway request', async () => {
    const h = mobile({ session: async () => ({ data: { session: null } }) });
    await assert.rejects(h.api.resolveManualCityCountry('Oslo, Norway')); assert.equal(h.calls.length, 0);
  });
  await test('Account/request changes during session loading cannot send old city data as a new account', async () => {
    const session = gate(); let current = true;
    const h = mobile({ session: () => session.promise });
    const operation = h.api.resolveManualCityCountry('Oslo, Norway', () => current); await flush();
    current = false; session.resolve({ data: { session: { access_token: 'other.account.token' } } });
    await assert.rejects(operation); assert.equal(h.calls.length, 0);
  });
  for (const type of ['manual', 'automatic']) await test(`${type}: same-render double press sends once and clears busy state`, async () => {
    const pending = gate(), calls = [], busy = { current: false }; let lookupCount = 0;
    const globals = { account: { isCurrent: () => true }, isSaving: false, locationBusyRef: busy, locationRequestIdRef: { current: 0 }, manualLocation: 'Stockholm, Sweden',
      CITY_LOOKUP_UNAVAILABLE: 'unavailable', LOCATION_UNAVAILABLE: 'position', LOCATION_DENIED: 'denied',
      ...Object.fromEntries(['setIsLocating', 'setShowLocationFallback', 'setLocationStatus', 'setLatitude', 'setLongitude', 'setLocation', 'setManualLocation', 'setIsResolvingManualLocation'].map(n => [n, v => calls.push([n, v])])),
      locatePhone: async () => fixture, resolveCityCountry: () => { lookupCount++; return pending.promise; },
      resolveManualCityCountry: () => { lookupCount++; return pending.promise; }, formatCityCountry: () => 'Stockholm, Sweden' };
    const fn = callback(type === 'manual' ? 'findManualLocation' : 'detectCurrentLocation', globals);
    const first = fn(), second = fn(); await flush(); assert.equal(lookupCount, 1);
    pending.resolve(fixture); await first; await second; assert.equal(busy.current, false);
    assert.equal(calls.filter(([name]) => name === 'setLocation').length, 1);
  });

  const { default: worker, CityQueue, parseLookup, normalizePlace } = await import(pathToFileURL(path.resolve('services/city-lookup/worker.mjs')));
  const originals = { fetch: global.fetch, now: Date.now, timeout: global.setTimeout };
  let now = 1800000000000;
  Date.now = () => now;
  global.setTimeout = (fn, ms) => { now += ms; queueMicrotask(fn); return 0; };
  const env = { ENABLED: 'true', SUPABASE_URL: project, SUPABASE_ANON_KEY: 'public-fixture', ALLOWED_ORIGINS: 'https://app.fixture.test',
    PROVIDER_BASE_URL: 'https://nominatim.openstreetmap.org/', PROVIDER_USER_AGENT: 'KurdLove/1.0 (https://kurdlove-beta.pages.dev)' };
  function queue(storage = new Map()) {
    const state = { storage: { get: async key => storage.has(key) ? copy(storage.get(key)) : undefined,
      put: async (key, value) => storage.set(key, copy(value)), delete: async key => storage.delete(key), setAlarm: async () => {} } };
    const q = new CityQueue(state, env);
    return { q, storage, send: (lookup = { city: 'Stockholm', country: 'Sweden' }, actor = 'a'.repeat(64)) => q.fetch(new Request('https://internal/lookup', { method: 'POST', body: JSON.stringify({ lookup, actor }) })) };
  }
  const request = ({ body = { city: 'Stockholm', country: 'Sweden' }, headers = {}, method = 'POST', url = 'https://gateway.fixture.test/v1/city' } = {}) => new Request(url, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${'a'.repeat(40)}`, ...headers },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  try {
    await test('Provider normalization rejects missing city, fabricated fallback names and invalid coordinates', async () => {
      assert.deepEqual(normalizePlace(row), fixture);
      for (const value of [{ ...row, lat: '' }, { ...row, lon: '181' }, { ...row, address: { country: 'Sweden' } }]) assert.equal(normalizePlace(value), null);
      assert.deepEqual(parseLookup({ latitude: 59.329344, longitude: 18.068612 }), { latitude: 59.33, longitude: 18.07 });
      assert.equal(parseLookup({ city: 'Stockholm', country: 'Sweden', secret: 'no' }), null);
      assert.deepEqual(parseLookup({ city: 'Abidjan', country: 'C\u00f4te d\u2019Ivoire' }), { city: 'Abidjan', country: 'C\u00f4te d\u2019Ivoire' });
    });
    for (const [name, req, overrides, expected] of [
      ['disabled', request(), { ENABLED: 'false' }, 503], ['foreign project', request(), { SUPABASE_URL: 'https://other.supabase.co' }, 503],
      ['missing token', request({ headers: { Authorization: '' } }), {}, 401], ['foreign origin', request({ headers: { Origin: 'https://evil.test' } }), {}, 403],
      ['oversize body', request({ body: 'x'.repeat(513) }), {}, 400], ['invalid JSON', request({ body: '{' }), {}, 400],
      ['unknown fields', request({ body: { city: 'Stockholm', country: 'Sweden', token: 'no' } }), {}, 400],
      ['wrong method', request({ method: 'GET' }), {}, 405], ['unknown path', request({ url: 'https://gateway.fixture.test/other' }), {}, 404],
    ]) await test(`Gateway rejects ${name} before any external access`, async () => {
      global.fetch = () => { throw new Error('must not fetch'); };
      assert.equal((await worker.fetch(req, { ...env, ...overrides })).status, expected);
    });
    for (const status of [401, 403, 500]) await test(`Auth ${status} is never forwarded to the provider`, async () => {
      global.fetch = async url => { assert.equal(url, `${project}/auth/v1/user`); return new Response('', { status }); };
      assert.equal((await worker.fetch(request(), env)).status, status < 500 ? 401 : 503);
    });
    await test('Authenticated boundary sends only normalized data and daily hash to one shared queue', async () => {
      let internal;
      global.fetch = async (url, options) => {
        assert.equal(url, `${project}/auth/v1/user`); assert.equal(options.redirect, 'manual');
        return Response.json({ id: 'fixture-user', email_confirmed_at: '2026-01-01' });
      };
      const response = await worker.fetch(request({ headers: { Origin: 'https://app.fixture.test' } }), { ...env, CITY_QUEUE: {
        idFromName: name => { assert.equal(name, 'all-city-lookups'); return name; }, get: () => ({ fetch: async req => { internal = await req.json(); return Response.json({ result: fixture }); } }),
      } });
      assert.equal(response.status, 200); assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://app.fixture.test');
      assert.deepEqual(Object.keys(internal).sort(), ['actor', 'lookup']); assert.match(internal.actor, /^[a-f0-9]{64}$/);
      assert.equal(JSON.stringify(internal).includes('fixture-user'), false);
    });
    await test('Auth redirects are rejected without forwarding credentials or calling the queue', async () => {
      const calls = [];
      global.fetch = async (url, options) => { calls.push({ url, options }); return new Response(null, { status: 302, headers: { Location: 'https://untrusted.fixture.test/' } }); };
      assert.equal((await worker.fetch(request(), env)).status, 503);
      assert.equal(calls.length, 1); assert.equal(calls[0].options.redirect, 'manual');
    });
    await test('Provider redirects are rejected without follow-up or cached success', async () => {
      const h = queue(), calls = [];
      global.fetch = async (url, options) => { calls.push({ url, options }); return new Response(null, { status: 307, headers: { Location: 'https://untrusted.fixture.test/' } }); };
      assert.equal((await h.send()).status, 503); assert.equal(h.storage.has('cache'), false);
      assert.equal(calls.length, 1); assert.equal(calls[0].options.redirect, 'manual');
      assert.equal(calls[0].options.headers.Authorization, undefined);
    });
    await test('Global serialization, identified provider calls and persistent cache', async () => {
      const h = queue(), requests = [];
      global.fetch = async (url, options) => { requests.push({ time: now, url: String(url), headers: options.headers }); return Response.json([row]); };
      await Promise.all([h.send(), h.send({ city: 'Oslo', country: 'Norway' })]);
      assert.equal(requests.length, 2); assert.ok(requests[1].time - requests[0].time >= 1100);
      assert.equal(requests[0].headers['User-Agent'], env.PROVIDER_USER_AGENT); assert.equal(requests[0].headers.Authorization, undefined);
      assert.ok(requests[0].url.includes('city=Stockholm')); assert.ok(requests[0].url.includes('country=Sweden'));
      const restarted = queue(h.storage); assert.equal((await restarted.send()).status, 200); assert.equal(requests.length, 2);
    });
    await test('Queue caps concurrent requests, per-account quota and daily app quota', async () => {
      const h = queue(), held = gate(); let started = 0;
      global.fetch = async () => { started++; await held.promise; return Response.json([row]); };
      const pending = Array.from({ length: 4 }, () => h.send()); await flush();
      assert.equal((await h.send()).status, 429); held.resolve(); await Promise.all(pending); assert.equal(started, 1);
      for (let i = 4; i < 20; i++) assert.equal((await h.send()).status, 200);
      assert.equal((await h.send()).status, 429);
      h.storage.set('quota', { day: Math.floor(now / 86400000), total: 500, actors: {} });
      assert.equal((await h.send(undefined, 'b'.repeat(64))).status, 429);
    });
    await test('403/429 open a provider cooldown; no retry loop or false not-found', async () => {
      for (const status of [403, 429]) {
        const h = queue(); let requests = 0;
        global.fetch = async () => { requests++; return new Response('denied', { status }); };
        assert.equal((await h.send()).status, 503); assert.equal((await h.send({ city: 'Oslo', country: 'Norway' })).status, 503);
        assert.equal(requests, 1);
      }
    });
    await test('Provider/network failure releases the queue and never stores a success', async () => {
      const h = queue(); global.fetch = async () => { throw new Error('network'); };
      assert.equal((await h.send()).status, 503); assert.equal(h.q.pending, 0); assert.equal(h.storage.has('cache'), false);
      global.fetch = async () => Response.json([row]); assert.equal((await h.send()).status, 200);
    });
    await test('Empty search result is cached briefly and expires', async () => {
      const h = queue(); let requests = 0;
      global.fetch = async () => { requests++; return Response.json([]); };
      assert.equal((await (await h.send()).json()).result, null); await h.send(); assert.equal(requests, 1);
      now += 301000; await h.send(); assert.equal(requests, 2);
    });
    await test('Malformed upstream response is service failure, not a guessed city', async () => {
      const h = queue(); global.fetch = async () => Response.json([{ ...row, address: { country: 'Sweden' } }]);
      assert.equal((await h.send()).status, 503); assert.equal(h.storage.has('cache'), false);
    });
    await test('Expired cache and daily counters are removed without deleting active counters', async () => {
      const h = queue(); global.fetch = async () => Response.json([row]); await h.send();
      await h.q.alarm(); assert.equal(h.storage.get('quota').total, 1);
      now += 86400001; await h.q.alarm(); assert.equal(h.storage.get('cache').length, 0); assert.equal(h.storage.has('quota'), false);
    });
  } finally { global.fetch = originals.fetch; Date.now = originals.now; global.setTimeout = originals.timeout; }
  await test('No direct public geocoder or four-second permission timer remains in onboarding', async () => {
    const source = fs.readFileSync(screen, 'utf8');
    assert.equal(/nominatim\.openstreetmap|api\.bigdatacloud|requestForegroundPermissionsAsync\(\),\s*4000/.test(source), false);
    assert.ok(source.includes('onboarding-city-attribution'));
    assert.ok(source.includes('onboarding-location-progress'));
    const config = JSON.parse(fs.readFileSync('services/city-lookup/wrangler.jsonc', 'utf8'));
    assert.equal(config.vars.ENABLED, 'false'); assert.equal(config.observability.enabled, false);
    assert.equal(config.vars.SUPABASE_URL, project);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
