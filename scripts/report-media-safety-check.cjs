const assert = require('node:assert/strict');
const { fixture: database, OWNER, OTHER, POST, id } = require('./lib/community-client-fixture.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');

function fixture(options = {}) {
  const f = database({ media_variants: [] });
  const memory = options.memory ?? new Map(), objects = new Map(), listeners = new Set(), calls = [];
  const storageCalls = [];
  const environment = { EXPO_PUBLIC_SUPABASE_URL: options.project ?? 'https://media-fixture.supabase.co' };
  const key = (bucket, path) => `${bucket}/${path}`;
  const changeAccount = (user) => {
    f.state.user = user;
    for (const listener of listeners) listener(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null);
  };
  f.supabase.auth.getSession = async () => {
    await options.session?.({ f, changeAccount });
    return { data: { session: f.state.user ? { user: { id: f.state.user }, access_token: f.state.user } : null }, error: null };
  };
  f.supabase.auth.onAuthStateChange = (listener) => {
    listeners.add(listener);
    return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
  };
  const storage = (identity) => ({ from: (bucket) => ({
    async upload(path, blob) {
      calls.push({ phase: 'upload', identity, bucket, path });
      objects.set(key(bucket, path), blob);
      await options.upload?.({ f, changeAccount, path });
      return { error: null };
    },
    async remove(paths) {
      calls.push({ phase: 'remove', identity, bucket, paths });
      await options.remove?.({ f, changeAccount });
      for (const path of paths) objects.delete(key(bucket, path));
      return { error: null };
    },
  }) });
  f.supabase.storage = storage('global');
  const createAccountSupabaseClient = (identity) => {
    calls.push({ phase: 'client', identity });
    return {
      from: (table) => { calls.push({ phase: 'table', identity, table }); return f.supabase.from(table); },
      storage: storage(identity),
      rpc: async (name, args) => {
        calls.push({ phase: 'rpc', identity, name });
        await options.rpc?.({ f, changeAccount });
        return f.supabase.rpc(name, args);
      },
    };
  };
  const client = { supabase: f.supabase, createAccountSupabaseClient, isSupabaseAuthEnabled: () => true };
  const accountScope = loadSource('rork-2026-main/expo/lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource('rork-2026-main/expo/lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': client, '@/lib/supabase/accountScope': accountScope,
  } });
  const queue = loadSource('rork-2026-main/expo/lib/media/mediaUploadRecoveryQueue.ts');
  const localStorage = {
    getItem: async (name) => {
      storageCalls.push({ operation: 'get', name });
      await options.read?.({ name, memory, changeAccount });
      return memory.get(name) ?? null;
    },
    setItem: async (name, value) => {
      storageCalls.push({ operation: 'set', name });
      await options.write?.({ name, value, memory, changeAccount });
      memory.set(name, value);
      await options.afterWrite?.({ name, value, memory, changeAccount });
    },
    removeItem: async (name) => { storageCalls.push({ operation: 'remove', name }); memory.delete(name); },
  };
  // Historical transport tests keep JSON; native crypto tests opt into the actual adapter branch.
  const protection = draftEncryptionFixture(localStorage, options.encryptionPlatform ?? 'web', options.secrets);
  const recovery = loadSource('rork-2026-main/expo/lib/media/mediaUploadRecovery.ts', { imports: {
    '@/lib/supabase/client': client,
    '@/lib/supabase/accountScope': accountScope,
    '@/lib/api/publicationAccount': publication,
    '@/lib/media/mediaUploadRecoveryQueue': queue,
    '@/lib/onboarding/draftEncryption': protection.api,
    'react-native': { Platform: { OS: options.platform ?? 'ios' } },
    '@react-native-async-storage/async-storage': { default: localStorage },
  }, globals: { URL, process: { env: environment }, navigator: options.navigator } });
  const sharedStorage = loadSource('rork-2026-main/expo/lib/media/storage.ts', { imports: {
    './storageUploadBody': loadSource('rork-2026-main/expo/lib/media/storageUploadBody.ts'),
    '@/lib/supabase/client': client,
    '@/lib/media/mediaUploadRecovery': recovery,
    '@/lib/media/mediaUploadRecoveryQueue': queue,
    '@/lib/media/resumableMediaAsset': loadSource('rork-2026-main/expo/lib/media/resumableMediaAsset.ts', { imports: { './storageUploadBody': loadSource('rork-2026-main/expo/lib/media/storageUploadBody.ts') } }),
    '@/lib/media/mediaUploadTransaction': loadSource('rork-2026-main/expo/lib/media/mediaUploadTransaction.ts'),
  } });
  const media = loadSource('rork-2026-main/expo/lib/supabase/reportMedia.ts', { imports: {
    '@/lib/supabase/client': client,
    '@/lib/api/publicationAccount': publication,
    '@/lib/media/storage': sharedStorage,
    '@/lib/media/mediaUploadRecovery': recovery,
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async (uri) => {
      await options.decode?.({ f, changeAccount, uri });
      return { type: uri === 'invalid' ? 'application/pdf' : 'image/jpeg', size: 4 };
    } },
  } });
  const reports = loadSource('rork-2026-main/expo/lib/api/reports.ts', { imports: {
    '@/lib/supabase/client': client, './publicationAccount': publication,
    '@/lib/api/client': { apiClient: {} },
    '@/lib/api/syntheticActivity': { rawSyntheticActivityId: () => null },
  } });
  return {
    ...f, media, sharedStorage, recovery, reports, queue, objects, calls, changeAccount, listeners, memory, environment, storageCalls, protection,
    pending: () => [...memory.values()].flatMap((value) => { const data = JSON.parse(value); return Array.isArray(data) ? data : data.items; }),
    async seed(bucket = 'reports-media', asset = true) {
      const path = `${OWNER}/fixture.jpg`, image = { id: id(50), path };
      objects.set(key(bucket, path), { type: 'image/jpeg', size: 4 });
      if (asset) f.state.rows.media_assets.push({ id: image.id, owner_id: OWNER, bucket, storage_path: path, deleted_at: null });
      await recovery.trackPendingMediaUpload(OWNER, bucket, path);
      return image;
    },
  };
}

async function main() {
  const results = [];
  const test = async (name, run) => {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
  };
  await test('Recovery preserves evidence before a pending report is visible', async () => {
    const f = fixture(); await f.seed(); await f.recovery.recoverPendingMediaUploads();
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
    assert.equal(f.calls.filter((x) => x.phase === 'remove' || x.phase === 'rpc').length, 0);
  });
  await test('Recovery preserves unknown metadata instead of inferring an orphan', async () => {
    const f = fixture(); await f.seed('reports-media', false); await f.recovery.recoverPendingMediaUploads();
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
  });
  await test('Recovery clears tracking only for confirmed linked evidence', async () => {
    const f = fixture(); const image = await f.seed();
    f.state.rows.reports.push({ id: id(51), reporter_id: OWNER, evidence_media_asset_ids: [image.id] });
    const result = await f.recovery.recoverPendingMediaUploads();
    assert.equal(result.retained, 1); assert.equal(f.pending().length, 0); assert.equal(f.objects.size, 1);
  });
  for (const table of ['media_assets', 'reports']) {
    await test(`Recovery retains evidence when ${table} read fails`, async () => {
      const f = fixture(); await f.seed(); f.state.fail = (q) => q.table === table ? new Error('offline') : null;
      await f.recovery.recoverPendingMediaUploads();
      assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
    });
  }
  await test('Explicit discard cannot delete evidence already linked to a report', async () => {
    const f = fixture(); const image = await f.seed();
    f.state.rows.reports.push({ id: id(51), reporter_id: OWNER, evidence_media_asset_ids: [image.id] });
    await f.media.discardSupabaseReportImages(OWNER, [image]);
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
  });
  await test('Unacknowledged discard keeps local recovery identity', async () => {
    const f = fixture(); const image = await f.seed();
    f.state.rpc.set('queue_unlinked_report_media_for_deletion', () => ({ data: [], error: null }));
    await f.media.discardSupabaseReportImages(OWNER, [image]);
    assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1);
  });
  await test('Failed discard RPC never removes the private object first', async () => {
    const f = fixture(); const image = await f.seed(); f.state.fail = (q) => q.rpc ? new Error('offline') : null;
    await assert.rejects(() => f.media.discardSupabaseReportImages(OWNER, [image]));
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
  });
  await test('Metadata failure retains private object for later reconciliation', async () => {
    const f = fixture(); f.state.fail = (q) => q.table === 'media_assets' ? new Error('offline') : null;
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']));
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
    assert.equal(f.calls.filter((x) => x.phase === 'remove').length, 0);
  });
  await test('Completed upload uses one pinned account client', async () => {
    const f = fixture(); const images = await f.media.uploadSupabaseReportImages(OWNER, ['one', 'two']);
    assert.equal(images.length, 2);
    assert.equal(f.calls.filter((x) => x.phase === 'client').length, 1);
    assert.ok(f.calls.filter((x) => x.phase === 'upload').every((x) => x.identity === OWNER));
    assert.equal(f.listeners.size, 0);
  });
  for (const next of [OTHER, null]) {
    await test(`Account change during decoding prevents upload (${next ?? 'signed-out'})`, async () => {
      const f = fixture({ decode: ({ changeAccount }) => changeAccount(next) });
      await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /signed in/);
      assert.equal(f.objects.size, 0); assert.equal(f.state.writes.length, 0); assert.equal(f.listeners.size, 0);
    });
    await test(`Account change after storage prevents metadata write (${next ?? 'signed-out'})`, async () => {
      const f = fixture({ upload: ({ changeAccount }) => changeAccount(next) });
      await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /signed in/);
      assert.equal(f.state.rows.media_assets.length, 0); assert.equal(f.objects.size, 1);
      assert.equal(f.pending().length, 1); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Wrong owner cannot discard another account evidence', async () => {
    const f = fixture(); const image = await f.seed(); f.changeAccount(OTHER);
    await assert.rejects(() => f.media.discardSupabaseReportImages(OWNER, [image]), /signed in/);
    assert.equal(f.objects.size, 1); assert.equal(f.calls.filter((x) => x.phase === 'rpc').length, 0);
  });
  await test('Report insertion uses pinned current account transport', async () => {
    const f = fixture(); await f.reports.createLiveReport({ entityType: 'post', entityId: POST, reason: 'Spam' }, OWNER);
    assert.ok(f.calls.some((x) => x.phase === 'table' && x.table === 'reports' && x.identity === OWNER));
    assert.equal(f.listeners.size, 0);
  });
  await test('Partial cleanup acknowledgement clears only the returned asset identity', async () => {
    const f = fixture(); const first = await f.seed(); const second = { id: id(52), path: `${OWNER}/second.jpg` };
    await f.recovery.trackPendingMediaUpload(OWNER, 'reports-media', second.path);
    f.state.rpc.set('queue_unlinked_report_media_for_deletion', () => ({ data: [first.id], error: null }));
    await f.media.discardSupabaseReportImages(OWNER, [first, second]);
    assert.equal(f.pending().length, 1); assert.equal(f.pending()[0].path, second.path);
    assert.equal(f.calls.filter((x) => x.phase === 'remove').length, 0);
  });
  for (const response of [null, {}, ['unknown-id']]) {
    await test(`Malformed or unrelated cleanup acknowledgement preserves tracking (${JSON.stringify(response)})`, async () => {
      const f = fixture(); const image = await f.seed();
      f.state.rpc.set('queue_unlinked_report_media_for_deletion', () => ({ data: response, error: null }));
      await f.media.discardSupabaseReportImages(OWNER, [image]);
      assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1);
    });
  }
  await test('Foreign path is rejected before cleanup RPC', async () => {
    const f = fixture();
    await assert.rejects(() => f.media.discardSupabaseReportImages(OWNER, [{ id: id(50), path: `${OTHER}/image.jpg` }]), /signed in/);
    assert.equal(f.calls.filter((x) => x.phase === 'rpc').length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Account change during cleanup acknowledgement keeps tracking', async () => {
    const f = fixture({ rpc: ({ changeAccount }) => changeAccount(OTHER) }); const image = await f.seed();
    await assert.rejects(() => f.media.discardSupabaseReportImages(OWNER, [image]), /signed in/);
    assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1); assert.equal(f.listeners.size, 0);
  });
  await test('Lost upload response preserves private object and recovery identity', async () => {
    const f = fixture({ upload: () => { throw new Error('response lost'); } });
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /response lost/);
    assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1);
    await f.recovery.recoverPendingMediaUploads();
    assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1);
  });
  for (const readFails of [false, true]) {
    await test(`Lost metadata response ${readFails ? 'with failed reconciliation retains evidence' : 'reconciles existing asset'}`, async () => {
      const f = fixture();
      f.state.fail = (q) => {
        if (q.table !== 'media_assets') return null;
        if (q.operation === 'insert') {
          f.state.rows.media_assets.push({ id: id(55), deleted_at: null, ...q.values });
          return new Error('metadata response lost');
        }
        return readFails ? new Error('read unavailable') : null;
      };
      if (readFails) await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /metadata response lost/);
      else assert.equal((await f.media.uploadSupabaseReportImages(OWNER, ['image']))[0].id, id(55));
      assert.equal(f.state.rows.media_assets.length, 1); assert.equal(f.objects.size, 1);
      assert.equal(f.pending().length, 1); assert.equal(f.calls.filter((x) => x.phase === 'remove').length, 0);
    });
  }
  await test('A to signed-out to A cannot resume the old upload', async () => {
    const f = fixture({ decode: ({ changeAccount }) => { changeAccount(null); changeAccount(OWNER); } });
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /signed in/);
    assert.equal(f.objects.size, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Wrong account cannot begin a private upload', async () => {
    const f = fixture(); f.changeAccount(OTHER);
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['image']), /signed in/);
    assert.equal(f.objects.size, 0); assert.equal(f.pending().length, 0);
  });
  await test('Changed account during second image leaves the first tracked and does not queue cleanup', async () => {
    const f = fixture({ decode: ({ changeAccount, uri }) => { if (uri === 'two') changeAccount(OTHER); } });
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['one', 'two']), /signed in/);
    assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
    assert.equal(f.calls.filter((x) => x.phase === 'rpc').length, 0);
  });
  await test('Non-report orphan cleanup remains available and uses the original account', async () => {
    const f = fixture(); await f.seed('post-media', false);
    const result = await f.recovery.recoverPendingMediaUploads();
    assert.equal(result.recovered, 1); assert.equal(f.pending().length, 0); assert.equal(f.objects.size, 0);
    assert.equal(f.calls.find((x) => x.phase === 'remove').identity, OWNER);
  });
  for (const table of ['media_assets', 'media_variants']) {
    await test(`Recovery rechecks active upload after ${table} response`, async () => {
      const f = fixture(); const image = await f.seed('post-media', false);
      f.state.fail = (q) => { if (q.table === table) f.queue.markMediaUploadActive('post-media', image.path); return null; };
      await f.recovery.recoverPendingMediaUploads();
      assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
      assert.equal(f.calls.filter((x) => x.phase === 'remove').length, 0);
    });
  }
  for (const table of ['media_assets', 'reports', 'media_variants']) {
    await test(`Recovery stops after account change in ${table} response`, async () => {
      const f = fixture(); await f.seed(table === 'media_variants' ? 'post-media' : 'reports-media', table !== 'media_variants');
      f.state.fail = (q) => { if (q.table === table) f.changeAccount(OTHER); return null; };
      await assert.rejects(() => f.recovery.recoverPendingMediaUploads(), /signed in/);
      assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1); assert.equal(f.listeners.size, 0);
      assert.equal(f.calls.filter((x) => x.phase === 'remove').length, 0);
    });
  }
  await test('Recovery never inspects another account journal entries', async () => {
    const f = fixture(); await f.seed(); f.changeAccount(OTHER);
    assert.equal((await f.recovery.recoverPendingMediaUploads()).checked, 0);
    assert.equal(f.pending().length, 1); assert.equal(f.calls.filter((x) => x.phase === 'table').length, 0);
  });
  await test('Recovery does not retire a newly active linked evidence entry', async () => {
    const f = fixture(); const image = await f.seed();
    f.state.rows.reports.push({ id: id(51), reporter_id: OWNER, evidence_media_asset_ids: [image.id] });
    f.state.fail = (q) => { if (q.table === 'reports') f.queue.markMediaUploadActive('reports-media', image.path); return null; };
    await f.recovery.recoverPendingMediaUploads();
    assert.equal(f.pending().length, 1); assert.equal(f.objects.size, 1);
  });
  await test('Report acknowledged after account switch does not return success to the old caller', async () => {
    const f = fixture(); f.state.fail = (q) => { if (q.table === 'reports') f.changeAccount(OTHER); return null; };
    await assert.rejects(() => f.reports.createLiveReport({ entityType: 'post', entityId: POST, reason: 'Spam' }, OWNER), /signed in/);
    assert.equal(f.state.rows.reports[0].reporter_id, OWNER); assert.equal(f.listeners.size, 0);
  });
  await test('Changed account between verified user and account capture prevents report write', async () => {
    const f = fixture(); f.supabase.auth.getUser = async () => {
      f.changeAccount(OTHER); return { data: { user: { id: OWNER } }, error: null };
    };
    await assert.rejects(() => f.reports.createLiveReport({ entityType: 'post', entityId: POST, reason: 'Spam' }, OWNER), /signed in/);
    assert.equal(f.state.writes.length, 0); assert.equal(f.listeners.size, 0);
  });
  const failures = results.filter((x) => x.status !== 'PASS');
  console.log(JSON.stringify({ ok: !failures.length, checked: results.length, failures, scope: 'Actual client/account/upload/recovery sources; mocked storage and database. No SQL/RLS, native or server-worker proof.' }, null, 2));
  if (failures.length) process.exitCode = 1;
}

module.exports = { fixture };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 2; });
