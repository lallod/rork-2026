const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { hookFixture } = require('./direct-story-recovery-check.cjs');
const root = 'rork-2026-main/expo/';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const IMAGE = '33333333-3333-4333-8333-333333333333';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(options = {}) {
  const storage = new Map(), stories = new Map(), calls = [];
  const env = { EXPO_PUBLIC_SUPABASE_URL: 'https://staging.example.test' };
  const state = { owner: A, current: true, hook: async () => {}, asset: { id: IMAGE, owner_id: A, bucket: 'story-media', status: 'approved', deleted_at: null }, readError: false };
  const localStorage = {
    getAllKeys: async () => { await state.hook('keys'); return [...storage.keys()]; },
    getItem: async key => { await state.hook('get', key); return storage.get(key) ?? null; },
    setItem: async (key, value) => { await state.hook('set', key, value); storage.set(key, value); await state.hook('set-ack', key, value); },
    removeItem: async key => { await state.hook('remove', key); storage.delete(key); },
  };
  const protection = draftEncryptionFixture(localStorage, options.platform ?? 'web');
  const journal = () => loadSource(root + 'lib/stories/storyPublicationJournal.ts', { globals: { URL, Error, process: { env } }, imports: {
    '@/lib/onboarding/draftEncryption': protection.reload(),
    'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => {
      await state.hook('digest'); return createHash('sha256').update(value).digest('hex');
    } },
    '@react-native-async-storage/async-storage': { default: localStorage },
  } });
  const client = () => {
    const j = journal();
    const recovery = loadSource(root + 'lib/stories/storyPublicationRecovery.ts', { imports: {
      './storyPublicationJournal': j,
      '@/lib/api/publicationAccount': { withPublicationAccount: async (owner, fn) => {
        const check = () => { if (!state.current || owner !== state.owner) throw new Error('account'); };
        check(); const result = await fn({ userId: owner, assertCurrent: check, client: { from: table => {
          const filters = {};
          const query = { select: () => query, eq: (field, value) => { filters[field] = value; return query; }, maybeSingle: async () => {
            calls.push(['read', table, filters]); await state.hook(table);
            if (state.readError) return { error: new Error('offline'), data: null };
            const row = table === 'stories' ? stories.get(filters.id) : state.asset?.id === filters.id ? state.asset : null;
            return { error: null, data: row ?? null };
          } }; return query;
        } } }); check(); return result;
      } },
    } });
    const api = loadSource(root + 'lib/stories/directStory.ts', { imports: {
      'expo-crypto': { randomUUID }, 'expo-router': { router: { replace: value => { calls.push(['navigate', value]); } } },
      '@/lib/api/social': {
        createLiveStory: async payload => {
          assert.equal(payload.userId, state.owner); calls.push(['create', payload]);
          if (!stories.has(payload.clientActionId)) stories.set(payload.clientActionId, { id: payload.clientActionId, author_id: payload.userId,
            media_asset_id: payload.mediaAssetId, caption: payload.caption, status: 'approved', deleted_at: null, expires_at: new Date(Date.now() + 86400000).toISOString() });
          await state.hook('create'); return payload.clientActionId;
        },
        fetchLiveStory: async id => { await state.hook('display'); return { id, userId: A }; },
      },
      '@/lib/api/queryKeys': loadSource(root + 'lib/api/queryKeys.ts'),
      '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
      '@/lib/feed/localFeed': {}, '@/lib/media/uploadMedia': {},
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true },
      './storyUploadRecovery': { resumeDirectStoryUpload: async record => {
        if (state.asset?.id !== record.mediaAssetId) {
          calls.push(['upload']);
          state.asset = { id: record.mediaAssetId, owner_id: record.userId, bucket: 'story-media', status: 'approved', deleted_at: null, storage_path: j.storyUploadPath(record) };
          await state.hook('upload');
        }
        return { id: record.mediaAssetId, url: '' };
      } },
      './storyPublicationJournal': j, './storyPublicationRecovery': recovery,
    } });
    const run = attempt => api.createDirectStoryFromUri({ attempt, uri: attempt.uri, liveCurrentUserId: A, dataSourceMode: 'live',
      currentUser: { id: A, name: 'Private name', avatar: 'https://private.test/avatar' }, isCurrent: () => state.current,
      queryClient: { setQueryData: () => calls.push(['cache']), invalidateQueries: async () => {} } });
    return { j, recovery, api, run, fresh: () => api.createDirectStoryAttempt(A, 'live', 'file:///private-photo.jpg') };
  };
  return { storage, stories, calls, state, env, journal, client, protection, count: name => calls.filter(row => row[0] === name).length };
}
async function main() {
  await test('Journal stores only version, owner, request, asset and timestamp', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const raw = [...f.storage.values()][0]; assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['createdAt','mediaAssetId','requestId','userId','version']);
    assert.doesNotMatch(raw, /file:|https:|token|caption|avatar|Private/);
  });
  await test('Separate runtimes restore the same immutable request after a lost creation response', async () => {
    const f = fixture(), first = f.client(); f.state.hook = async phase => { if (phase === 'create') throw new Error('lost'); };
    await assert.rejects(first.run(first.fresh())); assert.equal(f.storage.size, 1);
    f.state.hook = async () => {}; const second = f.client(), [entry] = await second.j.readStoryRecovery(A);
    await second.run(second.api.restoreDirectStoryAttempt(entry.record));
    assert.equal(f.count('upload'), 1); assert.equal(f.count('create'), 1); assert.equal(f.count('navigate'), 1); assert.equal(f.storage.size, 0);
  });
  await test('Restart before publication reuses uploaded asset and original request', async () => {
    const f = fixture(), first = f.client(); f.state.hook = async phase => { if (phase === 'upload') f.state.readError = true; }; const attempt = first.fresh();
    await assert.rejects(first.run(attempt)); assert.equal(f.count('create'), 0); assert.equal(f.storage.size, 1);
    f.state.readError = false; const second = f.client(), [entry] = await second.j.readStoryRecovery(A);
    await second.run(second.api.restoreDirectStoryAttempt(entry.record));
    assert.equal(f.count('upload'), 1); assert.equal(f.count('create'), 1); assert.ok(f.stories.has(attempt.requestId));
  });
  await test('Failed durable write stops before publication', async () => {
    const f = fixture(), c = f.client(); f.state.hook = async phase => { if (phase === 'set') throw new Error('disk'); };
    await assert.rejects(c.run(c.fresh()), /disk/); assert.equal(f.count('create'), 0); assert.equal(f.count('navigate'), 0);
  });
  await test('Failed cleanup after acknowledgement retains recovery without repeating the write', async () => {
    const f = fixture(), c = f.client(); f.state.hook = async phase => { if (phase === 'remove') throw new Error('disk'); };
    await c.run(c.fresh()); assert.equal(f.count('navigate'), 1); assert.equal(f.storage.size, 1);
    f.state.hook = async () => {}; const next = f.client(), [entry] = await next.j.readStoryRecovery(A);
    await next.run(next.api.restoreDirectStoryAttempt(entry.record)); assert.equal(f.count('create'), 1); assert.equal(f.storage.size, 0);
  });
  await test('Lost local write acknowledgement preserves the original journal timestamp on retry', async () => {
    const f = fixture(), c = f.client(), attempt = c.fresh();
    f.state.hook = async phase => { if (phase === 'set-ack') throw new Error('disk response lost'); };
    await assert.rejects(c.run(attempt), /disk response lost/); assert.equal(f.count('create'), 0);
    const raw = [...f.storage.values()][0]; f.state.hook = async () => {};
    await c.run(attempt); assert.equal(f.count('upload'), 1); assert.equal(f.count('create'), 1);
    assert.equal(attempt.recovery.createdAt, JSON.parse(raw).createdAt);
  });
  for (const field of ['userId', 'requestId', 'mediaAssetId']) await test(`Mismatched attempt/recovery ${field} stops before storage or backend access`, async () => {
    const f = fixture(), c = f.client(), record = await c.j.retainStoryPublication(A, randomUUID(), IMAGE);
    const attempt = c.api.restoreDirectStoryAttempt(record); attempt.recovery = { ...record, [field]: B };
    await assert.rejects(c.run(attempt), /Could not restore story/); assert.equal(f.calls.length, 0);
  });
  await test('A previously removed recovery record cannot be republished by a stale confirmation', async () => {
    const f = fixture(), c = f.client(), record = await c.j.retainStoryPublication(A, randomUUID(), IMAGE);
    await c.j.clearStoryPublication(record);
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record)), /Could not restore story/);
    assert.equal(f.count('create'), 0); assert.equal(f.count('upload'), 0); assert.equal(f.storage.size, 0);
  });
  await test('Another owner and another project cannot read the journal', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    assert.equal((await j.readStoryRecovery(B)).length, 0); f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://production.example.test';
    assert.equal((await f.journal().readStoryRecovery(A)).length, 0); assert.equal(f.storage.size, 1);
  });
  await test('Concurrent distinct requests retain separate entries', async () => {
    const f = fixture(), j = f.journal(); await Promise.all([j.retainStoryPublication(A, randomUUID(), IMAGE), j.retainStoryPublication(A, randomUUID(), IMAGE)]);
    assert.equal((await j.readStoryRecovery(A)).length, 2);
  });
  await test('Same request keeps its timestamp; another asset cannot overwrite it', async () => {
    const f = fixture(), j = f.journal(), id = randomUUID(); const a = await j.retainStoryPublication(A, id, IMAGE);
    assert.deepEqual(await j.retainStoryPublication(A, id, IMAGE), a);
    await assert.rejects(j.retainStoryPublication(A, id, B)); assert.equal(JSON.parse([...f.storage.values()][0]).mediaAssetId, IMAGE);
  });
  for (const mutation of ['broken-json', 'owner', 'request', 'asset', 'version', 'future', 'timestamp']) await test(`Corrupt ${mutation} remains visible as unreadable and is not silently replaced`, async () => {
    const f = fixture(), j = f.journal(), id = randomUUID(); await j.retainStoryPublication(A, id, IMAGE);
    const [key, raw] = [...f.storage][0], row = JSON.parse(raw);
    if (mutation === 'owner') row.userId = B; if (mutation === 'request') row.requestId = randomUUID();
    if (mutation === 'asset') row.mediaAssetId = 'not-id'; if (mutation === 'version') row.version = 9;
    if (mutation === 'future') row.createdAt = Date.now() + 86400000; if (mutation === 'timestamp') row.createdAt = 'yesterday';
    f.storage.set(key, mutation === 'broken-json' ? '{' : JSON.stringify(row));
    const [entry] = await j.readStoryRecovery(A); assert.equal(entry.record, null); await assert.rejects(j.retainStoryPublication(A, id, IMAGE));
    await j.removeStoryRecoveryEntry(A, entry); assert.equal(f.storage.size, 0);
  });
  await test('Explicit removal affects only the selected local entry, not backend or other attempts', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const [entry] = await j.readStoryRecovery(A); await j.removeStoryRecoveryEntry(A, entry);
    assert.equal(f.storage.size, 1); assert.equal(f.calls.length, 0); await assert.rejects(j.requireStoryPublication(entry.record));
  });
  for (const replacement of ['valid', 'different-invalid', 'other-owner', 'other-asset']) await test(`Old unreadable confirmation preserves replacement: ${replacement}`, async () => {
    const f = fixture(), j = f.journal(), id = randomUUID(); await j.retainStoryPublication(A, id, IMAGE);
    const [key, original] = [...f.storage][0]; f.storage.set(key, '{old'); const [entry] = await j.readStoryRecovery(A);
    const row = JSON.parse(original);
    if (replacement === 'other-owner') row.userId = B;
    if (replacement === 'other-asset') row.mediaAssetId = B;
    const raw = replacement === 'different-invalid' ? '{new' : JSON.stringify(row); f.storage.set(key, raw);
    await assert.rejects(j.removeStoryRecoveryEntry(A, entry), /Could not restore story/);
    assert.equal(f.storage.get(key), raw); assert.equal(f.calls.length, 0);
  });
  await test('Unreadable observation contains only a digest, not private stored bytes', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const key = [...f.storage.keys()][0]; f.storage.set(key, '{private token file:///photo');
    const [entry] = await j.readStoryRecovery(A);
    assert.match(entry.observedDigest, /^[a-f0-9]{64}$/); assert.doesNotMatch(JSON.stringify(entry), /private|token|file:/);
    const copy = JSON.parse(JSON.stringify(entry)); await j.removeStoryRecoveryEntry(A, copy); assert.equal(f.storage.size, 0);
  });
  for (const digest of [undefined, '', 'invalid', '0'.repeat(64)]) await test(`Missing or incorrect snapshot proof cannot remove unreadable data: ${String(digest)}`, async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const key = [...f.storage.keys()][0]; f.storage.set(key, '{invalid'); const [entry] = await j.readStoryRecovery(A);
    await assert.rejects(j.removeStoryRecoveryEntry(A, { ...entry, observedDigest: digest })); assert.equal(f.storage.get(key), '{invalid');
  });
  await test('Digest from a different owned key is not removal authority', async () => {
    const f = fixture(), j = f.journal();
    await j.retainStoryPublication(A, randomUUID(), IMAGE); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    for (const key of f.storage.keys()) f.storage.set(key, '{same');
    const [a, b] = await j.readStoryRecovery(A);
    await assert.rejects(j.removeStoryRecoveryEntry(A, { ...b, observedDigest: a.observedDigest })); assert.equal(f.storage.size, 2);
  });
  await test('Already removed unreadable entry is an idempotent no-op', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const key = [...f.storage.keys()][0]; f.storage.set(key, '{invalid'); const [entry] = await j.readStoryRecovery(A);
    await j.removeStoryRecoveryEntry(A, entry); await j.removeStoryRecoveryEntry(A, entry); assert.equal(f.storage.size, 0);
  });
  await test('Digest failure preserves records and a later read can recover', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const key = [...f.storage.keys()][0]; f.storage.set(key, '{invalid');
    f.state.hook = async phase => { if (phase === 'digest') throw Error('hash unavailable'); };
    await assert.rejects(j.readStoryRecovery(A)); assert.equal(f.storage.get(key), '{invalid');
    f.state.hook = async () => {}; assert.equal((await j.readStoryRecovery(A))[0].record, null);
  });
  await test('A replacement during hashing is checked again before removal', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const key = [...f.storage.keys()][0]; f.storage.set(key, '{old'); const [entry] = await j.readStoryRecovery(A);
    f.state.hook = async phase => { if (phase === 'digest') f.storage.set(key, '{new'); };
    await assert.rejects(j.removeStoryRecoveryEntry(A, entry)); assert.equal(f.storage.get(key), '{new');
  });
  await test('Unknown suffixes are neither recovery requests nor removable entries', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE);
    const known = [...f.storage.keys()][0], prefix = known.slice(0, known.lastIndexOf(':') + 1);
    for (const suffix of ['settings', '../other', randomUUID() + ':extra', '']) f.storage.set(prefix + suffix, '{private');
    assert.equal((await j.readStoryRecovery(A)).length, 1);
    for (const key of [...f.storage.keys()].filter(key => key !== known)) {
      await assert.rejects(j.removeStoryRecoveryEntry(A, { key, record: null, observedDigest: '0'.repeat(64) }));
      assert.equal(f.storage.get(key), '{private');
    }
  });
  await test('Cross-owner remove and mixed entry/record are rejected', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, randomUUID(), IMAGE); const [entry] = await j.readStoryRecovery(A);
    await assert.rejects(j.removeStoryRecoveryEntry(B, entry)); await assert.rejects(j.removeStoryRecoveryEntry(A, { ...entry, record: { ...entry.record, userId: B } }));
    assert.equal(f.storage.size, 1);
  });
  for (const phase of ['set', 'stories', 'media_assets', 'create']) await test(`Account departure during ${phase} prevents later UI/navigation`, async () => {
    const f = fixture(), c = f.client(); f.state.hook = async name => { if (name === phase) f.state.current = false; };
    await assert.rejects(c.run(c.fresh()), /account|Not signed in/); assert.equal(f.count('navigate'), 0); assert.equal(f.count('cache'), 0);
    if (phase !== 'create') assert.equal(f.count('create'), 0);
  });
  for (const field of ['author_id', 'media_asset_id', 'caption', 'status', 'deleted_at', 'expires_at']) await test(`Existing story conflict in ${field} is never overwritten or recreated`, async () => {
    const f = fixture(), c = f.client(); const record = await c.j.retainStoryPublication(A, randomUUID(), IMAGE);
    const row = { id: record.requestId, author_id: A, media_asset_id: IMAGE, caption: '', status: 'approved', deleted_at: null, expires_at: new Date(Date.now() + 86400000).toISOString() };
    row[field] = field === 'expires_at' ? new Date(0).toISOString() : 'changed'; f.stories.set(record.requestId, row);
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record))); assert.equal(f.count('create'), 0); assert.equal(f.count('navigate'), 0); assert.equal(f.storage.size, 1);
  });
  for (const field of ['id', 'owner_id', 'bucket', 'status', 'deleted_at']) await test(`Invalid recovered asset ${field} cannot be published`, async () => {
    const f = fixture(), c = f.client(), record = await c.j.retainStoryPublication(A, randomUUID(), IMAGE); f.state.asset[field] = 'changed';
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record))); assert.equal(f.count('create'), 0);
  });
  await test('An expired missing story cannot be published after restart', async () => {
    const f = fixture(), c = f.client(), record = await c.j.retainStoryPublication(A, randomUUID(), IMAGE);
    record.createdAt -= 86400001; f.storage.set([...f.storage.keys()][0], JSON.stringify(record));
    await assert.rejects(c.run(c.api.restoreDirectStoryAttempt(record)), /expired/); assert.equal(f.count('create'), 0); assert.equal(f.storage.size, 1);
  });
  await test('Storage read errors are not treated as an empty journal', async () => {
    const f = fixture(), j = f.journal(); f.state.hook = async phase => { if (phase === 'keys') throw new Error('storage unavailable'); };
    await assert.rejects(j.readStoryRecovery(A), /storage unavailable/);
  });
  const entry = { key: 'owned-entry', record: { version: 1, userId: 'a', requestId: 'request-1', mediaAssetId: 'asset-a', createdAt: Date.now() } };
  await test('Recovery is offered, never automatically submitted by mounting or opening picker', async () => {
    const f = hookFixture({ entries: [entry] }); assert.equal(f.recovery().visible, true); assert.equal(f.created.size, 0);
    f.open(); await tick(); assert.equal(f.calls.includes('picker'), false); assert.equal(f.created.size, 0);
    f.recovery().onResume(); assert.equal(f.created.size, 0); f.prompts[0][3](); await tick(); assert.equal(f.created.size, 1);
  });
  for (const action of ['onResume', 'onRemove']) await test(`Stale ${action} confirmation cannot affect a new account`, async () => {
    const f = hookFixture({ entries: [entry] }); f.recovery()[action](); const confirm = f.prompts[0][3]; f.switchUser('b');
    const before = f.calls.length; confirm(); await tick(); assert.equal(f.calls.length, before);
  });
  await test('Removal requires confirmation and removes one local entry without publication', async () => {
    const f = hookFixture({ entries: [entry] }); f.recovery().onRemove(); assert.equal(f.calls.length, 0);
    f.prompts[0][3](); f.prompts[0][3](); await tick(); assert.equal(f.calls.filter(x => x === 'recovery-remove').length, 1); assert.equal(f.created.size, 0);
  });
  await test('Unreadable entry has a removable error state, not a new publication', async () => {
    const f = hookFixture({ entries: [{ key: 'owned-entry', record: null }] }); assert.equal(f.recovery().error, true); assert.equal(f.recovery().canRemove, true);
    f.recovery().onResume(); assert.equal(f.prompts.length, 0); assert.equal(f.created.size, 0);
    assert.equal(f.calls.filter(x => x === 'recovery-refetch').length, 1); assert.equal(f.alerts.length, 0);
  });
  await test('Stale unreadable retry cannot read the new account', async () => {
    const f = hookFixture({ entries: [{ key: 'owned-entry', record: null }] }), retry = f.recovery().onResume;
    f.switchUser('b'); retry(); assert.equal(f.calls.includes('recovery-refetch'), false);
  });
  console.log(JSON.stringify({ check: 'story-publication-journal', results, passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, A, B, IMAGE };
