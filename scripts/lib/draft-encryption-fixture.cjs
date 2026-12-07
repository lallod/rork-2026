const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');

// Execute the real draft adapter with authenticated Node AES-GCM; only OS storage is simulated.
function draftEncryptionFixture(storage, platform = 'ios', secrets = new Map(), options = {}) {
  const state = { available: true, hook: async () => {}, calls: [] };
  async function call(name, ...args) { state.calls.push(name); await state.hook(name, ...args); }
  class Key {
    constructor(bytes) { this.bytes = Buffer.from(bytes); }
    static async generate() { await call('generate'); return new Key(crypto.randomBytes(32)); }
    static async import(value, encoding) {
      await call('import'); assert.equal(encoding, 'hex');
      assert.match(value, /^[a-f0-9]{64}$/i); return new Key(Buffer.from(value, encoding));
    }
    async encoded(encoding) { return this.bytes.toString(encoding); }
  }
  class Sealed {
    constructor(bytes) { this.bytes = Buffer.from(bytes); }
    static fromCombined(value) {
      if (platform === 'android') assert.ok(ArrayBuffer.isView(value), 'Android fromCombined requires bytes');
      return new Sealed(Buffer.from(value, typeof value === 'string' ? 'base64' : undefined));
    }
    async combined(encoding) { return this.bytes.toString(encoding); }
  }
  const imports = {
    'base64-js': require('../../rork-2026-main/expo/node_modules/base64-js'),
    ...(options.coverStorage ? { '@/lib/events/localEventCoverStorage': options.coverStorage } : {}),
    '@react-native-async-storage/async-storage': { default: storage },
    'react-native': { Platform: { OS: platform } },
    'expo-secure-store': {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only',
      isAvailableAsync: async () => { await call('available'); return state.available; },
      getItemAsync: async (key, options) => {
        assert.equal(options.keychainService, 'kurdlove.private-draft.v1');
        assert.equal(options.keychainAccessible, 'device-only');
        await call('key-read', key); return secrets.get(key) ?? null;
      },
      setItemAsync: async (key, value, options) => {
        assert.equal(options.keychainAccessible, 'device-only'); assert.match(key, /^[\w.-]+$/);
        assert.match(value, /^[a-f0-9]{64}$/i);
        await call('key-write', key, value); secrets.set(key, value); await call('key-written', key, value);
      },
    },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      digestStringAsync: async (algorithm, value) => crypto.createHash(algorithm).update(value).digest('hex'),
      AESEncryptionKey: Key, AESSealedData: Sealed,
      aesEncryptAsync: async (value, key, { additionalData }) => {
        await call('encrypt'); const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key.bytes, iv);
        cipher.setAAD(Buffer.from(additionalData));
        const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
        return new Sealed(Buffer.concat([iv, bytes, cipher.getAuthTag()]));
      },
      aesDecryptAsync: async (sealed, key, { additionalData }) => {
        await call('decrypt'); const bytes = sealed.bytes;
        const decipher = crypto.createDecipheriv('aes-256-gcm', key.bytes, bytes.subarray(0, 12));
        decipher.setAAD(Buffer.from(additionalData)); decipher.setAuthTag(bytes.subarray(-16));
        return new Uint8Array(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]));
      },
    },
  };
  const reload = () => loadSource('rork-2026-main/expo/lib/onboarding/draftEncryption.ts', { imports, globals: { TextEncoder, TextDecoder } });
  const api = reload();
  return { api, state, secrets, reload,
    async readRecord(key, max = 65536) {
      const raw = await storage.getItem(key);
      return raw === null ? null : JSON.parse(await api.readDraftRecord(key, raw, max));
    },
  };
}

// Existing outbox regression fixtures exercise the unchanged web contract. Native tests
// pass a shared encryption fixture explicitly so key state survives simulated restarts.
function loadOutbox(options, protection = draftEncryptionFixture(options.imports['@react-native-async-storage/async-storage'].default, 'web')) {
  return loadSource('rork-2026-main/expo/lib/messages/messageOutbox.ts', { ...options, imports: {
    ...options.imports, '@/lib/onboarding/draftEncryption': protection.api,
  } });
}

function loadChatDraft(options, protection = draftEncryptionFixture(options.imports['@react-native-async-storage/async-storage'].default, 'web')) {
  return loadSource('rork-2026-main/expo/lib/messages/chatDraft.ts', { ...options, imports: {
    ...options.imports, '@/lib/onboarding/draftEncryption': protection.api,
  } });
}

function loadLocalEventStore(file, options, protection = draftEncryptionFixture(
  options.imports['@react-native-async-storage/async-storage'].default, 'web', new Map(),
  { coverStorage: options.imports['@/lib/events/localEventCoverStorage'] },
)) {
  if (!/\/lib\/events\/(localEvents|localRsvps|localEventVisibilityState)\.ts$/.test(file)) throw Error('Unexpected event store');
  return loadSource(file, { ...options, imports: { ...options.imports, '@/lib/onboarding/draftEncryption': protection.api } });
}

function loadLocalFeedStore(file, options, protection = draftEncryptionFixture(
  options.imports['@react-native-async-storage/async-storage'].default, 'web', new Map(),
  { coverStorage: options.imports['@/lib/events/localEventCoverStorage'] },
)) {
  if (!/\/lib\/feed\/(localFeed|localComments|localCommentLikes|localLikes|localHiddenPosts|localStoryLikes)\.ts$/.test(file)) throw Error('Unexpected feed store');
  const storage = loadSource('rork-2026-main/expo/lib/feed/localFeedStorage.ts', { imports: {
    '@react-native-async-storage/async-storage': options.imports['@react-native-async-storage/async-storage'],
    '@/lib/onboarding/draftEncryption': protection.api,
  } });
  return loadSource(file, { ...options, imports: { ...options.imports, '@/lib/feed/localFeedStorage': storage } });
}

function loadPrivateLocalStore(file, options, protection = draftEncryptionFixture(
  options.imports['@react-native-async-storage/async-storage'].default, 'web', new Map(),
  { coverStorage: options.imports['@/lib/events/localEventCoverStorage'] },
)) {
  if (!/\/lib\/(services\/(localServices|localServiceReviews|localServiceReviewState)|membership\/localMembership)\.ts$/.test(file)) throw Error('Unexpected private local store');
  const storage = loadSource('rork-2026-main/expo/lib/storage/privateLocalRecord.ts', { imports: {
    '@react-native-async-storage/async-storage': options.imports['@react-native-async-storage/async-storage'],
    '@/lib/onboarding/draftEncryption': protection.api,
  } });
  return loadSource(file, { ...options, imports: { ...options.imports, '@/lib/storage/privateLocalRecord': storage } });
}

module.exports = { draftEncryptionFixture, loadOutbox, loadChatDraft, loadLocalEventStore, loadLocalFeedStore, loadPrivateLocalStore };
