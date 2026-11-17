const crypto = require('node:crypto');
const { loadSource } = require('./isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./draft-encryption-fixture.cjs');
const { lockFixture, sharedLocks } = require('./event-storage-lock-fixture.cjs');
const root = 'rork-2026-main/expo/';
function fixture(platform = 'android', shared = { disk: new Map(), secrets: new Map(), locks: sharedLocks(), photos: new Map(), uploaded: new Map() }) {
  const state = { project: 'https://project.test', hook: async () => {} }, writes = [];
  let photoId = 30;
  class ReportRecoveryPhotoMissingError extends Error { constructor(index) { super('Missing photo'); this.index = index; } }
  const photoStore = {
    ReportRecoveryPhotoMissingError,
    reportPhotoFingerprint: async () => ({ sha256: 'a'.repeat(64) }),
    saveReportRecoveryPhoto: async (namespace, photo, blob, isCurrent) => { if (!isCurrent()) throw Error('Stale'); await state.hook('photo-save', photo); shared.photos.set(namespace + ':' + photo.id, blob); },
    readReportRecoveryPhoto: async (namespace, photo, index, isCurrent) => { if (!isCurrent()) throw Error('Stale'); const blob = shared.photos.get(namespace + ':' + photo.id); if (!blob) throw new ReportRecoveryPhotoMissingError(index); return blob; },
    removeReportRecoveryPhotos: (namespace, ids) => { for (const key of shared.photos.keys()) if (key.startsWith(namespace + ':') && (!ids || ids.includes(key.slice(namespace.length + 1)))) shared.photos.delete(key); },
  };
  const storage = {
    getItem: async key => { await state.hook('read', key); return shared.disk.get(key) ?? null; },
    getAllKeys: async () => [...shared.disk.keys()],
    setItem: async (key, value) => { await state.hook('write', key, value); shared.disk.set(key, value); writes.push(key); await state.hook('written', key, value); },
    removeItem: async key => { await state.hook('remove', key); shared.disk.delete(key); await state.hook('removed', key); },
  };
  const protection = draftEncryptionFixture(storage, platform, shared.secrets);
  const env = {}; Object.defineProperty(env, 'EXPO_PUBLIC_SUPABASE_URL', { get: () => state.project });
  const api = loadSource(root + 'lib/moderation/reportRecovery.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    'expo-crypto': { randomUUID: () => id(photoId++), CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => crypto.createHash('sha256').update(value).digest('hex') },
    'react-native': { Platform: { OS: platform } },
    '@/lib/onboarding/draftEncryption': protection.api,
    '@/lib/events/localEventStorageLock': lockFixture(platform, shared.locks).api,
    './reportRecoveryPhotos': photoStore,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async () => new Blob([Buffer.from([255, 216, 255, 0])], { type: 'image/jpeg' }) },
    '@/lib/api/publicationAccount': { withPublicationAccount: async (ownerId, run) => run({ userId: ownerId, client: {}, assertCurrent: () => {} }) },
    '@/lib/media/storage': { uploadMediaAsset: async options => {
      options.resume.assertCurrent();
      let value = shared.uploaded.get(options.resume.assetId);
      if (!value) {
        const blob = await options.blob(); await state.hook('photo-upload', options);
        value = { id: options.resume.assetId, path: options.path, byteSize: blob.size, mimeType: blob.type }; shared.uploaded.set(value.id, value);
        await state.hook('photo-uploaded', options);
      }
      options.resume.assertCurrent(); options.resume.validateUploaded(value); return value;
    } },
  }, globals: { URL, process: { env } } });
  return { api, state, storage, protection, writes, photoStore, ...shared, fork: () => fixture(platform, shared) };
}
const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const A = id(1), B = id(2);
const payload = () => ({ clientActionId: id(90), entityType: 'event', entityId: `ai:${id(20)}`, reason: 'Other', details: 'Neutral private report', category: 'other', severity: 'medium', evidenceMediaAssetIds: [], isSyntheticTarget: true });
const input = (count = 0, ownerId = A) => ({ ownerId, submission: { ...payload(), evidenceMediaAssetIds: Array.from({ length: count }, (_, i) => id(30 + i)) }, images: Array.from({ length: count }, (_, i) => ({ id: id(30 + i), path: `${ownerId}/report-100-${i}-fixture.png` })) });
function server() {
  const state = { owner: A, epoch: 0, reads: 0, inserts: 0, hook: async () => {}, rows: new Map() };
  const client = { from: table => {
    if (table !== 'reports') throw Error('Unexpected table');
    let inserted, filters = {};
    const query = {
      select: () => query, eq: (key, value) => { filters[key] = value; return query; },
      insert: value => { inserted = JSON.parse(JSON.stringify(value)); return query; },
      maybeSingle: async () => {
        state.reads++; await state.hook('read', filters);
        const row = state.rows.get(filters.id);
        const result = { data: row?.reporter_id === filters.reporter_id ? JSON.parse(JSON.stringify(row)) : null, error: null };
        await state.hook('read-response', result); return result;
      },
      single: async () => {
        state.inserts++; await state.hook('insert', inserted);
        const exists = state.rows.has(inserted.id);
        if (!exists) state.rows.set(inserted.id, inserted);
        const result = { data: exists ? null : JSON.parse(JSON.stringify(inserted)), error: exists ? { code: '23505', message: 'Duplicate' } : null };
        await state.hook('response', result); return result;
      },
    }; return query;
  } };
  const api = loadSource(root + 'lib/api/reports.ts', { imports: {
    '@/lib/api/client': { apiClient: { post: () => { throw Error('Unexpected legacy API'); } } },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: { auth: { getUser: async () => ({ data: { user: { id: state.owner } }, error: null }) } } },
    '@/lib/api/syntheticActivity': { rawSyntheticActivityId: value => value.startsWith('ai:') ? value.slice(3) : null },
    './publicationAccount': { withPublicationAccount: async (userId, run) => {
      const epoch = state.epoch;
      const assertCurrent = () => { if (epoch !== state.epoch || state.owner !== userId) throw Error('Not signed in'); };
      assertCurrent(); return run({ userId, client, assertCurrent });
    } },
  } });
  return { api, state };
}
module.exports = { fixture, server, A, B, id, payload, input };
