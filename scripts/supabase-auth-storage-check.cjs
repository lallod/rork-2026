const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const source = 'rork-2026-main/expo/lib/supabase/authStorage.ts';
const sessionKey = 'sb-fixture-auth-token';
const fixtureValue = JSON.stringify({ fixture: true, description: 'synthetic session only' });
function names(key = sessionKey) {
  const encrypted = `kurdlove.supabase.auth.v1.${crypto.createHash('sha256').update(key).digest('hex')}`;
  return { encrypted, secret: `${encrypted}.key` };
}
function fixture(os = 'ios') {
  const plain = new Map();
  const secrets = new Map();
  const failures = new Set();
  const calls = [];
  const state = { plain, secrets, failures, calls, available: true, hold: null };
  async function call(operation) {
    calls.push(operation);
    if (state.hold?.operation === operation) await state.hold.promise;
    if (failures.has(operation)) throw new Error('fixture private value must not leak');
  }
  class EncryptionKey {
    constructor(bytes) { this.value = Buffer.from(bytes); }
    static async generate() { await call('generate'); return new EncryptionKey(crypto.randomBytes(32)); }
    static async import(value, encoding) {
      await call('import');
      const bytes = Buffer.from(value, encoding);
      assert.equal(bytes.length, 32);
      return new EncryptionKey(bytes);
    }
    async encoded(encoding) { return this.value.toString(encoding); }
  }
  class SealedData {
    constructor(bytes) { this.value = Buffer.from(bytes); }
    static fromCombined(value) {
      // Expo Crypto's Android bridge takes ByteArray here, unlike its public TS signature.
      if (os === 'android') assert.ok(ArrayBuffer.isView(value), 'Android fromCombined requires bytes');
      return new SealedData(Buffer.from(value, typeof value === 'string' ? 'base64' : undefined));
    }
    async combined(encoding) { return this.value.toString(encoding); }
  }
  const imports = {
    'base64-js': require('../rork-2026-main/expo/node_modules/base64-js'),
    '@react-native-async-storage/async-storage': { default: {
      getItem: async (key) => { await call(`get:${key}`); return plain.get(key) ?? null; },
      setItem: async (key, value) => { await call(`set:${key}`); plain.set(key, value); },
      removeItem: async (key) => { await call(`remove:${key}`); plain.delete(key); },
    } },
    'react-native': { Platform: { OS: os } },
    'expo-secure-store': {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'fixture-device-only',
      isAvailableAsync: async () => { await call('available'); return state.available; },
      getItemAsync: async (key, options) => { await call('secret-get'); assert.match(key, /^[\w.-]+$/); assert.equal(options.keychainService, 'kurdlove.supabase.auth'); return secrets.get(key) ?? null; },
      setItemAsync: async (key, value, options) => { await call('secret-set'); assert.equal(options.keychainAccessible, 'fixture-device-only'); assert.ok(value.length < 128); secrets.set(key, value); },
      deleteItemAsync: async (key) => { await call('secret-delete'); secrets.delete(key); },
    },
    'expo-crypto': {
      AESEncryptionKey: EncryptionKey,
      AESSealedData: SealedData,
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      digestStringAsync: async (algorithm, value) => crypto.createHash(algorithm).update(value).digest('hex'),
      aesEncryptAsync: async (plaintext, key, options) => {
        await call('encrypt');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key.value, iv);
        cipher.setAAD(Buffer.from(options.additionalData, typeof options.additionalData === 'string' ? 'base64' : undefined));
        const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
        return new SealedData(Buffer.concat([iv, ciphertext, cipher.getAuthTag()]));
      },
      aesDecryptAsync: async (sealed, key, options) => {
        await call('decrypt');
        const combined = sealed.value;
        const decipher = crypto.createDecipheriv('aes-256-gcm', key.value, combined.subarray(0, 12));
        decipher.setAAD(Buffer.from(options.additionalData, typeof options.additionalData === 'string' ? 'base64' : undefined));
        decipher.setAuthTag(combined.subarray(-16));
        return new Uint8Array(Buffer.concat([decipher.update(combined.subarray(12, -16)), decipher.final()]));
      },
    },
  };
  // Exercise the installed JS adapter too; it currently forwards base64 strings unchanged.
  const nativeCrypto = imports['expo-crypto'];
  const aesAdapter = loadSource('rork-2026-main/expo/node_modules/expo-crypto/src/aes/index.ts', {
    imports: {
      './ExpoCryptoAES': { default: {
        EncryptionKey, SealedData,
        encryptAsync: nativeCrypto.aesEncryptAsync,
        decryptAsync: nativeCrypto.aesDecryptAsync,
      } },
      './aes.types': {},
      './web-utils': loadSource('rork-2026-main/expo/node_modules/expo-crypto/src/aes/web-utils.ts', { globals: { atob, btoa } }),
    },
  });
  Object.assign(nativeCrypto, aesAdapter);
  const load = () => loadSource(source, { imports, globals: { TextEncoder, TextDecoder } }).authStorage;
  return { ...state, state, api: load(), reload: load };
}

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const os of ['ios', 'android']) {
    await test(`${os}: only ciphertext persists outside the secure key store`, async () => {
      const f = fixture(os);
      await f.api.setItem(sessionKey, fixtureValue);
      assert.equal(f.plain.has(sessionKey), false);
      assert.ok(!f.plain.get(names().encrypted).includes('synthetic session'));
      assert.equal(await f.reload().getItem(sessionKey), fixtureValue);
      assert.equal(f.secrets.size, 1);
    });
    await test(`${os}: committed legacy envelope survives reload with the same key`, async () => {
      const f = fixture(os);
      f.plain.set(sessionKey, fixtureValue);
      assert.equal(await f.api.getItem(sessionKey), fixtureValue);
      const encrypted = f.plain.get(names().encrypted);
      const key = f.secrets.get(names().secret);
      assert.equal(await f.reload().getItem(sessionKey), fixtureValue);
      assert.equal(f.plain.get(names().encrypted), encrypted);
      assert.equal(f.secrets.get(names().secret), key);
    });
    await test(`${os}: Unicode session survives cold reload before explicit sign-out`, async () => {
      const f = fixture(os);
      const value = JSON.stringify({ text: '\u0633\u06c6\u0631\u0627\u0646\u06cc'.repeat(2000) });
      await f.api.setItem(sessionKey, value);
      assert.ok(await f.reload().getItem(sessionKey) === value, 'Unicode session must survive reloading');
      await f.api.removeItem(sessionKey);
      assert.equal(await f.reload().getItem(sessionKey), null);
    });
  }
  await test('Large UTF-8 sessions round-trip with a small secure-store key', async () => {
    const f = fixture();
    const value = JSON.stringify({ text: '\u0633\u06c6\u0631\u0627\u0646\u06cc \ud83c\udf0d'.repeat(4000) });
    await f.api.setItem(sessionKey, value);
    assert.equal(await f.api.getItem(sessionKey), value);
  });
  await test('Existing plaintext is migrated and removed only after encrypted commit', async () => {
    const f = fixture();
    f.plain.set(sessionKey, fixtureValue);
    assert.equal(await f.api.getItem(sessionKey), fixtureValue);
    assert.equal(f.plain.has(sessionKey), false);
    assert.ok(f.calls.indexOf(`set:${names().encrypted}`) < f.calls.indexOf(`remove:${sessionKey}`));
    assert.equal(await f.reload().getItem(sessionKey), fixtureValue);
  });
  for (const operation of ['secret-get', 'generate', 'secret-set', 'encrypt', `set:${names().encrypted}`]) {
    await test(`Interrupted migration at ${operation.split(':')[0]} preserves the legacy value`, async () => {
      const f = fixture();
      f.plain.set(sessionKey, fixtureValue);
      f.failures.add(operation);
      await assert.rejects(f.api.getItem(sessionKey), /Could not access secure sign-in storage/);
      assert.equal(f.plain.get(sessionKey), fixtureValue);
      assert.equal(f.plain.has(names().encrypted), false);
      f.failures.clear();
      assert.equal(await f.reload().getItem(sessionKey), fixtureValue);
      assert.equal(f.plain.has(sessionKey), false);
    });
  }
  await test('Interrupted legacy cleanup recovers from the committed ciphertext', async () => {
    const f = fixture();
    f.plain.set(sessionKey, fixtureValue);
    f.failures.add(`remove:${sessionKey}`);
    await assert.rejects(f.api.getItem(sessionKey));
    assert.ok(f.plain.has(names().encrypted));
    f.failures.clear();
    assert.equal(await f.reload().getItem(sessionKey), fixtureValue);
    assert.equal(f.plain.has(sessionKey), false);
  });
  await test('Unavailable secure storage never enables plaintext writes', async () => {
    const f = fixture();
    f.state.available = false;
    await assert.rejects(f.api.setItem(sessionKey, fixtureValue));
    assert.equal(f.plain.size, 0);
    assert.equal(f.secrets.size, 0);
  });
  await test('Transient key-store errors preserve existing encrypted data', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    const before = f.plain.get(names().encrypted);
    f.failures.add('secret-get');
    await assert.rejects(f.api.getItem(sessionKey), (error) => !error.message.includes('fixture private'));
    assert.equal(f.plain.get(names().encrypted), before);
    f.failures.clear();
    assert.equal(await f.api.getItem(sessionKey), fixtureValue);
  });
  await test('Backup without the device key cannot revive leftover plaintext', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    f.secrets.clear();
    f.plain.set(sessionKey, 'old-fixture-session');
    assert.equal(await f.reload().getItem(sessionKey), null);
    assert.equal(f.plain.has(sessionKey), false);
    assert.equal(await f.reload().getItem(sessionKey), null);
    await f.api.setItem(sessionKey, 'new-fixture-session');
    assert.equal(await f.api.getItem(sessionKey), 'new-fixture-session');
  });
  await test('AES-GCM rejects a modified ciphertext, with no legacy fallback', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    const envelope = JSON.parse(f.plain.get(names().encrypted));
    const bytes = Buffer.from(envelope.combined, 'base64');
    bytes[15] ^= 1;
    envelope.combined = bytes.toString('base64');
    f.plain.set(names().encrypted, JSON.stringify(envelope));
    f.plain.set(sessionKey, 'do-not-restore-fixture');
    assert.equal(await f.reload().getItem(sessionKey), null);
    assert.equal(f.plain.has(sessionKey), false);
    await f.api.setItem(sessionKey, 'fresh-fixture-session');
    assert.equal(await f.api.getItem(sessionKey), 'fresh-fixture-session');
  });
  await test('A retained iOS key without app data cannot restore an uninstalled session', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    f.plain.clear();
    assert.equal(await f.reload().getItem(sessionKey), null);
    await f.api.setItem(sessionKey, 'new-install-fixture');
    assert.equal(await f.api.getItem(sessionKey), 'new-install-fixture');
  });
  await test('AAD prevents swapping both the ciphertext and secret between logical keys', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    const target = 'different-fixture-code-verifier';
    f.plain.set(names(target).encrypted, f.plain.get(names().encrypted));
    f.secrets.set(names(target).secret, f.secrets.get(names().secret));
    assert.equal(await f.api.getItem(target), null);
  });
  for (const envelope of ['broken JSON', JSON.stringify({ version: 9, combined: '' }), JSON.stringify({ version: 1, removed: false })]) {
    await test(`Malformed or unsupported envelope fails closed: ${envelope}`, async () => {
      const f = fixture();
      f.plain.set(names().encrypted, envelope);
      f.plain.set(sessionKey, fixtureValue);
      assert.equal(await f.api.getItem(sessionKey), null);
      assert.equal(f.plain.has(sessionKey), false);
    });
  }
  await test('Every update uses a fresh nonce and preserves the encryption key', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    const first = f.plain.get(names().encrypted);
    const key = f.secrets.get(names().secret);
    await f.api.setItem(sessionKey, fixtureValue);
    assert.notEqual(f.plain.get(names().encrypted), first);
    assert.equal(f.secrets.get(names().secret), key);
  });
  await test('Failed ciphertext update leaves the last valid session readable', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    f.failures.add(`set:${names().encrypted}`);
    await assert.rejects(f.api.setItem(sessionKey, 'new-fixture'));
    f.failures.clear();
    assert.equal(await f.api.getItem(sessionKey), fixtureValue);
  });
  for (const operation of [`remove:${sessionKey}`, 'secret-delete']) {
    await test(`Interrupted sign-out at ${operation.split(':')[0]} cannot resurrect a session`, async () => {
      const f = fixture();
      await f.api.setItem(sessionKey, fixtureValue);
      f.plain.set(sessionKey, 'leftover-fixture');
      f.failures.add(operation);
      await assert.rejects(f.api.removeItem(sessionKey));
      f.failures.clear();
      assert.equal(await f.reload().getItem(sessionKey), null);
      await f.api.removeItem(sessionKey);
      assert.equal(f.secrets.size, 0);
      assert.equal(f.plain.has(sessionKey), false);
    });
  }
  await test('Unwritable sign-out reports failure instead of claiming data was removed', async () => {
    const f = fixture();
    await f.api.setItem(sessionKey, fixtureValue);
    f.failures.add(`set:${names().encrypted}`);
    await assert.rejects(f.api.removeItem(sessionKey));
    f.failures.clear();
    assert.equal(await f.api.getItem(sessionKey), fixtureValue);
  });
  await test('Queued writes, reads, and sign-out complete in invocation order', async () => {
    const f = fixture();
    let release;
    f.state.hold = { operation: 'encrypt', promise: new Promise((resolve) => { release = resolve; }) };
    const write = f.api.setItem(sessionKey, fixtureValue);
    const read = f.api.getItem(sessionKey);
    const remove = f.api.removeItem(sessionKey);
    release();
    await write;
    assert.equal(await read, fixtureValue);
    await remove;
    assert.equal(await f.api.getItem(sessionKey), null);
  });
  await test('Empty strings and non-ASCII storage keys retain their values', async () => {
    const f = fixture();
    const key = 'fixture:/\u0633\u06c6\u0631\u0627\u0646\u06cc';
    await f.api.setItem(key, '');
    assert.equal(await f.reload().getItem(key), '');
  });
  await test('Web behavior remains unchanged and never opens the native key store', async () => {
    const f = fixture('web');
    await f.api.setItem(sessionKey, fixtureValue);
    assert.equal(await f.api.getItem(sessionKey), fixtureValue);
    assert.equal(f.plain.get(sessionKey), fixtureValue);
    await f.api.removeItem(sessionKey);
    assert.equal(await f.api.getItem(sessionKey), null);
    assert.ok(f.calls.every((call) => /^(get|set|remove):/.test(call)));
  });
  await test('The actual Supabase client uses the encrypted adapter and preserves auth options', async () => {
    const f = fixture();
    let options;
    loadSource('rork-2026-main/expo/lib/supabase/client.ts', {
      imports: {
        '@supabase/supabase-js': { createClient(_url, _key, value) { options = value; return {}; } },
        './authStorage': { authStorage: f.api },
        'react-native': { Platform: { OS: 'ios' } },
      },
      globals: { process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture-public-key' } } },
    });
    assert.equal(options.auth.storage, f.api);
    assert.equal(options.auth.persistSession, true);
    assert.equal(options.auth.autoRefreshToken, true);
    assert.equal(options.auth.detectSessionInUrl, false);
  });
  console.log(JSON.stringify({ scope: 'isolated storage with Node AES-GCM; no real accounts, native keychain, or network', results }, null, 2));
  if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
