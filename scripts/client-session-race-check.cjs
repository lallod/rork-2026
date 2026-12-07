const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const identity = JSON.stringify([2, 'api', 'https://fixture.invalid', 'https://fixture.invalid']);
const storageKey = `kurdlove.api.auth.v2.${createHash('sha256').update(identity).digest('hex')}.token`;

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function flush() {
  for (let count = 0; count < 40; count += 1) await Promise.resolve();
}

function fixture(platform) {
  const state = { expired: 0, storage: new Map(), legacyStorage: new Map(), readGate: null, writeGate: null };
  const response = deferred();
  const sent = deferred();
  const store = (memory) => ({
    async getItem(key) {
      const value = memory.get(key) ?? null;
      if (state.readGate && key === storageKey) await state.readGate.promise;
      return value;
    },
    async setItem(key, value) {
      const gate = state.writeGate;
      state.writeGate = null;
      if (gate) await gate.promise;
      memory.set(key, value);
    },
    async removeItem(key) {
      const gate = state.writeGate;
      state.writeGate = null;
      if (gate) await gate.promise;
      memory.delete(key);
    },
  });
  const nativeStore = store(state.storage);
  const api = loadSource('rork-2026-main/expo/lib/api/client.ts', {
    imports: {
      'expo-constants': { default: {} },
      '@/lib/api/authStorageScope': loadSource('rork-2026-main/expo/lib/api/authStorageScope.ts', { globals: { URL } }),
      'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (algorithm, value) => createHash(algorithm).update(value).digest('hex') },
      '@react-native-async-storage/async-storage': { default: store(platform === 'web' ? state.storage : state.legacyStorage) },
      'expo-secure-store': {
        WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
        isAvailableAsync: async () => platform !== 'web',
        getItemAsync: nativeStore.getItem, setItemAsync: nativeStore.setItem, deleteItemAsync: nativeStore.removeItem,
      },
      'react-native': { Platform: { OS: platform } },
      '@/lib/api/authSessionEvents': { notifyAuthSessionExpired() { state.expired += 1; } },
    },
    globals: {
      process: { env: { EXPO_PUBLIC_API_URL: 'https://fixture.invalid' } },
      URL, URLSearchParams, Headers, AbortController, setTimeout, clearTimeout,
      fetch: async () => { sent.resolve(); return response.promise; },
    },
  });
  return { api, state, response, sent };
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const platform of ['web', 'ios']) {
    await test(`${platform}: stale account cleanup cannot clear a replacement token`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-old');
      const scope = await item.api.captureApiAuthScope();
      await item.api.setApiAuthToken('fixture-new');
      await scope.clear();
      assert.equal(await item.api.getApiAuthToken(), 'fixture-new');
      assert.equal(scope.isCurrent(), false);
      assert.equal(item.state.expired, 0);
    });
    await test(`${platform}: delayed account cleanup cannot expire a newer login`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-old');
      const scope = await item.api.captureApiAuthScope();
      const gate = deferred();
      item.state.writeGate = gate;
      const clearing = scope.clear();
      await flush();
      const login = item.api.setApiAuthToken('fixture-new');
      gate.resolve();
      await Promise.all([clearing, login]);
      assert.equal(await item.api.getApiAuthToken(), 'fixture-new');
      assert.equal(item.state.expired, 0);
    });
    await test(`${platform}: current account cleanup still expires its own token`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-current');
      const scope = await item.api.captureApiAuthScope();
      await scope.clear();
      assert.equal(await item.api.getApiAuthToken(), null);
      assert.equal(item.state.expired, 1);
    });
    await test(`${platform}: old 401 cannot sign out a new session`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-old');
      const pending = item.api.requestJson('/account').catch((error) => error);
      await item.sent.promise;
      await item.api.setApiAuthToken('fixture-new');
      item.response.resolve(new Response('{}', { status: 401 }));
      await pending;
      assert.equal(await item.api.getApiAuthToken(), 'fixture-new');
      assert.equal(item.state.expired, 0);
    });
    await test(`${platform}: current 401 still expires the session`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-current');
      const pending = item.api.requestJson('/account').catch((error) => error);
      await item.sent.promise;
      item.response.resolve(new Response('{}', { status: 401 }));
      await pending;
      assert.equal(await item.api.getApiAuthToken(), null);
      assert.equal(item.state.expired, 1);
    });
    await test(`${platform}: custom authorization cannot expire stored credentials`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-current');
      const pending = item.api.requestJson('/account', { headers: { Authorization: 'Bearer fixture-other' } }).catch((error) => error);
      await item.sent.promise;
      item.response.resolve(new Response('{}', { status: 401 }));
      await pending;
      assert.equal(await item.api.getApiAuthToken(), 'fixture-current');
      assert.equal(item.state.expired, 0);
    });
    await test(`${platform}: pending storage read cannot restore a signed-out token`, async () => {
      const item = fixture(platform);
      item.state.storage.set(storageKey, 'fixture-old');
      item.state.readGate = deferred();
      const pending = item.api.getApiAuthToken();
      await flush();
      await item.api.setApiAuthToken(null);
      item.state.readGate.resolve();
      assert.equal(await pending, null);
      assert.equal(await item.api.getApiAuthToken(), null);
    });
    await test(`${platform}: storage writes preserve latest session ordering`, async () => {
      const item = fixture(platform);
      const gate = deferred();
      item.state.writeGate = gate;
      const first = item.api.setApiAuthToken('fixture-old');
      await flush();
      const second = item.api.setApiAuthToken('fixture-new');
      await flush();
      gate.resolve();
      await Promise.all([first, second]);
      assert.equal(await item.api.getApiAuthToken(), 'fixture-new');
      assert.equal(item.state.storage.get(storageKey), 'fixture-new');
    });
    await test(`${platform}: delayed expiry notification cannot erase a fresh login`, async () => {
      const item = fixture(platform);
      await item.api.setApiAuthToken('fixture-old');
      const pending = item.api.requestJson('/account').catch((error) => error);
      await item.sent.promise;
      const gate = deferred();
      item.state.writeGate = gate;
      item.response.resolve(new Response('{}', { status: 401 }));
      await flush();
      const login = item.api.setApiAuthToken('fixture-new');
      gate.resolve();
      await Promise.all([pending, login]);
      assert.equal(await item.api.getApiAuthToken(), 'fixture-new');
      assert.equal(item.state.expired, 0);
    });
  }
  console.log(JSON.stringify({ scope: 'isolated source, no accounts or network', results }, null, 2));
  if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
