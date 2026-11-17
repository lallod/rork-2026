const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');

const app = 'rork-2026-main/expo/';
const filename = app + 'lib/api/profiles.ts';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'fetchSupabaseCurrentUserProfile');
assert(declaration);
const code = declaration.getText(source) + '\nmodule.exports = fetchSupabaseCurrentUserProfile;';
const publicDeclaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'fetchLiveCurrentUser');
assert(publicDeclaration);
const queryNames = ['get_my_private_profile', 'profile_active_interests', 'user_locations', 'kurdish_culture_info', 'dating_preferences', 'profile_photos'];
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const results = [];

function fixture(options = {}) {
  let session = { user: { id: 'account-a', email: 'fixture@example.invalid' }, access_token: 'fixture-token-a' };
  let sharedReads = 0, mediaCalls = 0, scopesCreated = 0, disposed = 0;
  const listeners = new Set(), queries = [], clients = [], mediaAccounts = [];
  const supabase = {
    auth: {
      async getSession() { sharedReads++; if (options.onRead) await options.onRead(sharedReads, emit); return { data: { session }, error: options.sessionError }; },
      onAuthStateChange(callback) { listeners.add(callback); return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } }; },
    },
    from() { throw new Error('Private profile read used the shared session queue'); },
    rpc() { throw new Error('Private profile read used the shared session queue'); },
  };
  function emit(event, nextSession) { session = nextSession; for (const callback of listeners) callback(event, session); }
  const transportClient = options.network && loadSource(app + 'lib/supabase/client.ts', { globals: {
    AbortController, setTimeout, clearTimeout, URLSearchParams,
    process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture-key' } },
    fetch: async (input, init) => {
      const network = options.network, entry = { input, signal: init.signal, aborted: false };
      network.calls.push(entry);
      const media = input.endsWith('/media');
      if (network.phase === 'queries' && !media || network.phase === 'media' && media) {
        network.active.add(entry);
        return new Promise((_resolve, reject) => {
          const abort = () => {
            entry.aborted = true; network.active.delete(entry);
            reject(Object.assign(new Error('Transport cancelled'), { name: 'AbortError' }));
          };
          if (init.signal.aborted) abort();
          else init.signal.addEventListener('abort', abort, { once: true });
        });
      }
      return { ok: true };
    },
  }, imports: {
    '@supabase/supabase-js': { createClient: (_url, _key, config) => config.accessToken ? { request: config.global.fetch } : supabase },
    'react-native': { Platform: { OS: 'android' } }, './authStorage': { authStorage: {} },
  } });
  const realCapture = loadSource(app + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': { supabase } } }).captureSupabaseAccount;
  const load = evaluate(code, filename, { globals: {
    supabase,
    async getSupabaseSessionUser() { const { data, error } = await supabase.auth.getSession(); if (error || !data.session) throw error ?? new Error('Not signed in'); return data.session.user; },
    async captureSupabaseAccount(id, signal) {
      const scope = await realCapture(id, signal); scopesCreated++;
      const dispose = scope.dispose;
      return { ...scope, dispose() { disposed++; dispose(); } };
    },
    createAccountSupabaseClient(token, signal) {
      if (options.clientError) throw options.clientError;
      const client = { token, signal };
      if (transportClient) client.request = transportClient.createAccountSupabaseClient(token, signal).request;
      const query = (name, args) => {
        const entry = { name, args, filters: [], token }; queries.push(entry);
        const builder = { then(resolve, reject) {
          const data = name === 'get_my_private_profile' ? { display_name: 'Fixture', status: 'active' }
            : name === 'profile_photos' ? [{ id: 'photo-fixture', storage_path: 'account-a/fixture', is_primary: true }] : null;
          const request = client.request ? client.request('https://fixture.invalid/' + name) : options.waitForQueries?.promise;
          return Promise.resolve(request).then(() => ({ data, error: options.queryErrorName === name ? options.queryError : null })).then(resolve, reject);
        } };
        for (const method of ['select', 'eq', 'is', 'order', 'maybeSingle']) builder[method] = (...values) => { entry.filters.push({ method, values }); return builder; };
        return builder;
      };
      client.from = name => query(name); client.rpc = (name, args) => query(name, args);
      clients.push(client); return client;
    },
    async resolveProfilePhotoReferences(photos, purpose, account) {
      mediaCalls++; mediaAccounts.push(account);
      assert.equal(purpose, 'full'); assert.equal(account.userId, 'account-a');
      assert.strictEqual(account.client, clients[clients.length - 1]);
      account.assertCurrent();
      if (account.client.request) await account.client.request('https://fixture.invalid/media');
      if (options.waitForMedia) await options.waitForMedia.promise;
      if (options.mediaError) throw options.mediaError;
      return photos.map(() => ({ url: 'https://fixture.invalid/private-image' }));
    },
    emptyCurrentProfile: (id, email) => ({ id, email, gender: 'unknown' }),
    normalizeLiveProfile: value => value,
    stringValue: (value, fallback = '') => typeof value === 'string' ? value : fallback,
    stringArray: value => Array.isArray(value) ? value : [],
    ageFromBirthDate: () => 30,
    dialectDisplayValue: () => '',
    EMPTY_KURDISH_CULTURE: {}, EMPTY_DATING: {},
  } });
  const loadPublic = evaluate(publicDeclaration.getText(source) + '\nmodule.exports = fetchLiveCurrentUser;', filename, { globals: {
    isSupabaseAuthEnabled: () => true,
    fetchSupabaseCurrentUserProfile: load,
  } });
  return { load, loadPublic, emit, queries, clients, mediaAccounts, listeners,
    get counts() { return { sharedReads, mediaCalls, scopesCreated, disposed }; } };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
const signedOut = null;
const accountB = { user: { id: 'account-b' }, access_token: 'fixture-token-b' };

async function main() {
  for (const file of ['app/auth.tsx', 'app/onboarding-profile.tsx']) await test(file + ' passes only the query abort signal to the profile API', async () => {
    const ast = ts.createSourceFile(file, fs.readFileSync(app + file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const candidates = [];
    function visit(node) {
      if (ts.isPropertyAssignment(node) && node.name.getText(ast) === 'queryFn' && node.initializer.getText(ast).includes('fetchLiveCurrentUser')) candidates.push(node.initializer);
      ts.forEachChild(node, visit);
    }
    visit(ast); assert.equal(candidates.length, 1);
    const controller = new AbortController(); let calls = 0;
    const query = evaluate('module.exports = ' + candidates[0].getText(ast), file, { globals: {
      fetchLiveCurrentUser(signal) { calls++; assert.strictEqual(signal, controller.signal); return Promise.resolve('profile'); },
    } });
    assert.equal(await query({ signal: controller.signal, queryKey: ['fixture'] }), 'profile'); assert.equal(calls, 1);
  });
  for (const phase of ['queries', 'media']) await test('Real deadline, account and fetch wrappers cancel ' + phase + ' before a successful retry', async () => {
    const network = { phase, calls: [], active: new Set() }, f = fixture({ network });
    const timers = new Set();
    const { loadCurrentProfile } = loadSource(app + 'lib/profiles/currentProfileLoad.ts', { globals: {
      AbortController, Error,
      setTimeout(fn, delay) { assert.equal(delay, 12_000); timers.add(fn); return fn; },
      clearTimeout(fn) { timers.delete(fn); },
    } });
    const parent = new AbortController();
    const pending = loadCurrentProfile(f.loadPublic, parent.signal);
    const rejected = assert.rejects(pending, error => error.message === 'Could not load profile');
    await flush();
    assert.equal(network.active.size, phase === 'queries' ? 6 : 1);
    for (const expire of [...timers]) expire();
    await rejected; await flush();
    assert.equal(network.active.size, 0); assert.equal(f.listeners.size, 0); assert.equal(timers.size, 0);
    assert.equal(network.calls.filter(row => row.aborted).length, phase === 'queries' ? 6 : 1);
    assert.equal(f.counts.mediaCalls, phase === 'queries' ? 0 : 1);
    const oldCalls = network.calls.length;
    network.phase = 'ready';
    assert.equal((await loadCurrentProfile(f.loadPublic, parent.signal)).id, 'account-a');
    assert.equal(network.calls.length - oldCalls, 7);
    assert.equal(network.active.size, 0); assert.equal(f.listeners.size, 0); assert.equal(timers.size, 0);
    assert.equal(parent.signal.aborted, false);
  });
  await test('A pre-cancelled profile read starts no session or private network work', async () => {
    const f = fixture(), controller = new AbortController(); controller.abort();
    await assert.rejects(f.load(controller.signal));
    assert.equal(f.counts.sharedReads, 0); assert.equal(f.clients.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const stoppedRead of [1, 2]) await test('Cancellation during session read ' + stoppedRead + ' prevents all private queries', async () => {
    const gate = deferred(), controller = new AbortController();
    const f = fixture({ onRead(n) { if (n === stoppedRead) return gate.promise; } });
    const pending = f.load(controller.signal); await flush();
    controller.abort(); gate.resolve();
    await assert.rejects(pending);
    assert.equal(f.counts.sharedReads, stoppedRead); assert.equal(f.clients.length, 0); assert.equal(f.queries.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('The public loader carries its attempt signal through all six private queries and media', async () => {
    const f = fixture(), controller = new AbortController();
    assert.equal((await f.loadPublic(controller.signal)).id, 'account-a');
    assert.strictEqual(f.clients[0].signal, controller.signal);
    assert.strictEqual(f.mediaAccounts[0].client.signal, controller.signal);
    assert.equal(f.queries.length, 6); assert.equal(f.listeners.size, 0);
  });
  await test('Cancelling pending profile queries immediately releases the account subscription and prevents media reads', async () => {
    const gate = deferred(), f = fixture({ waitForQueries: gate }), controller = new AbortController();
    const pending = f.load(controller.signal); await flush();
    assert.equal(f.queries.length, 6); controller.abort();
    assert.equal(f.listeners.size, 0, 'The abandoned account subscription must be released without waiting for network');
    gate.resolve(); await assert.rejects(pending);
    assert.equal(f.counts.mediaCalls, 0); assert.equal(f.counts.disposed, 1);
  });
  await test('Cancellation during media resolution rejects late results from the abandoned attempt', async () => {
    const gate = deferred(), f = fixture({ waitForMedia: gate }), controller = new AbortController();
    const pending = f.load(controller.signal); await flush();
    assert.equal(f.counts.mediaCalls, 1); controller.abort(); gate.resolve();
    await assert.rejects(pending); assert.equal(f.listeners.size, 0); assert.equal(f.counts.disposed, 1);
  });
  await test('Six profile queries and media share one captured client with only two shared session reads', async () => {
    const f = fixture(), profile = await f.load();
    assert.equal(profile.id, 'account-a'); assert.equal(profile.name, 'Fixture'); assert.equal(profile.avatar, 'https://fixture.invalid/private-image');
    assert.deepEqual(f.queries.map(item => item.name), queryNames);
    assert.deepEqual(f.counts, { sharedReads: 2, mediaCalls: 1, scopesCreated: 1, disposed: 1 });
    assert.equal(f.clients.length, 1); assert.equal(f.listeners.size, 0);
    assert(f.queries.every(item => item.token === 'fixture-token-a'));
    for (const item of f.queries.filter(item => item.name.includes('_') && !item.name.startsWith('get_') && item.name !== 'profile_active_interests')) {
      assert(item.filters.some(filter => filter.method === 'eq' && filter.values[0] === 'user_id' && filter.values[1] === 'account-a'));
    }
    assert.throws(() => f.mediaAccounts[0].assertCurrent(), /Not signed in/);
  });
  await test('Queries start in parallel without rereading secure session storage for each request', async () => {
    const gate = deferred(), f = fixture({ waitForQueries: gate });
    const pending = f.load(); await flush();
    assert.equal(f.queries.length, 6); assert.equal(f.counts.sharedReads, 2); assert.equal(f.counts.mediaCalls, 0);
    gate.resolve(); await pending;
  });
  await test('Missing session never creates a private client or query', async () => {
    const f = fixture(); f.emit('SIGNED_OUT', signedOut);
    await assert.rejects(f.load(), /Not signed in/); assert.equal(f.clients.length, 0); assert.equal(f.queries.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Account changed between initial session and capture is rejected before any private read', async () => {
    const f = fixture({ onRead(n, emit) { if (n === 2) emit('SIGNED_IN', accountB); } });
    await assert.rejects(f.load(), /Not signed in/); assert.equal(f.queries.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const [event, nextSession] of [['SIGNED_OUT', signedOut], ['SIGNED_IN', accountB]]) {
    await test(event + ' during profile queries prevents photo resolution and rejects the old profile', async () => {
      const gate = deferred(), f = fixture({ waitForQueries: gate }), pending = f.load(); await flush();
      f.emit(event, nextSession); gate.resolve();
      await assert.rejects(pending, /Not signed in/); assert.equal(f.counts.mediaCalls, 0); assert.equal(f.counts.disposed, 1); assert.equal(f.listeners.size, 0);
    });
    await test(event + ' during photo resolution prevents the old profile from being returned', async () => {
      const gate = deferred(), f = fixture({ waitForMedia: gate }), pending = f.load(); await flush();
      assert.equal(f.counts.mediaCalls, 1); f.emit(event, nextSession); gate.resolve();
      await assert.rejects(pending, /Not signed in/); assert.equal(f.counts.disposed, 1); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Same-account token refresh does not replace the captured request identity', async () => {
    const gate = deferred(), f = fixture({ waitForQueries: gate }), pending = f.load(); await flush();
    f.emit('TOKEN_REFRESHED', { user: { id: 'account-a' }, access_token: 'fixture-token-refreshed' }); gate.resolve();
    assert.equal((await pending).id, 'account-a'); assert.equal(f.clients[0].token, 'fixture-token-a'); assert.equal(f.listeners.size, 0);
  });
  for (const name of queryNames) await test(name + ' errors remain visible and always release the account subscription', async () => {
    const queryError = new Error('Expected query failure'), f = fixture({ queryErrorName: name, queryError });
    await assert.rejects(f.load(), error => error === queryError); assert.equal(f.counts.mediaCalls, 0); assert.equal(f.counts.disposed, 1); assert.equal(f.listeners.size, 0);
  });
  for (const field of ['clientError', 'mediaError']) await test(field + ' always releases its account subscription', async () => {
    const error = new Error('Expected failure'), f = fixture({ [field]: error });
    await assert.rejects(f.load(), value => value === error); assert.equal(f.counts.disposed, 1); assert.equal(f.listeners.size, 0);
  });
  await test('Temporary startup diagnostics are absent from all production source files', async () => {
    for (const file of ['lib/api/profiles.ts', 'lib/profiles/currentProfileLoad.ts', 'lib/supabase/authStorage.ts']) {
      assert(!fs.readFileSync(app + file, 'utf8').includes('B01_STARTUP_TIMING'), file);
    }
  });
  const failed = results.filter(row => row.status === 'FAIL').length;
  const report = { check: 'current-profile-account-read', scope: 'Actual private-profile loader and real account-scope helper; controlled API fixtures; no live network or account data', passed: results.length - failed, failed, results };
  const output = process.argv.indexOf('--output');
  if (output !== -1) { const file = path.resolve(process.argv[output + 1]); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); process.exitCode = failed ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
