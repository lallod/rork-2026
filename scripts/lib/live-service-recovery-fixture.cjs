const crypto = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const { lockFixture, sharedLocks } = require('./event-storage-lock-fixture.cjs');
const root = 'rork-2026-main/expo/';
function fixture(platform = 'android', shared = { disk: new Map(), secrets: new Map(), locks: sharedLocks() }) {
  const state = { project: 'https://project.test', hook: async () => {} }, writes = [];
  const storage = {
    getItem: async key => { await state.hook('read', key); return shared.disk.get(key) ?? null; },
    getAllKeys: async () => [...shared.disk.keys()],
    setItem: async (key, value) => { await state.hook('write', key, value); shared.disk.set(key, value); writes.push(key); await state.hook('written', key, value); },
    removeItem: async key => { await state.hook('remove', key); shared.disk.delete(key); await state.hook('removed', key); },
  };
  const protection = draftEncryptionFixture(storage, platform, shared.secrets, { coverStorage: shared.coverStorage });
  const env = {}; Object.defineProperty(env, 'EXPO_PUBLIC_SUPABASE_URL', { get: () => state.project });
  const api = loadSource(root + 'lib/services/liveServiceRecovery.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => crypto.createHash('sha256').update(value).digest('hex') },
    '@/lib/onboarding/draftEncryption': protection.api,
    '@/lib/events/localEventStorageLock': lockFixture(platform, shared.locks).api,
    '@/lib/events/localEventCoverStorage': shared.coverStorage ?? { createLocalEventCoverStorage: value => value },
    '@/lib/events/localEventCoverOwnership': shared.coverOwnership ?? { isManagedLocalEventCover: uri => platform !== 'web' && /^file:\/\/\/fixture\/kurdlove-event-covers-v1\/[a-f0-9]{64}\/[a-f0-9]{64}\.jpg$/.test(uri) },
    '@/lib/validation/urls': loadSource(root + 'lib/validation/urls.ts', { globals: { URL } }),
  }, globals: { URL, process: { env } } });
  return { api, state, storage, protection, writes, ...shared, fork: () => fixture(platform, shared) };
}
module.exports = { fixture };
