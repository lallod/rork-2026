const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const photoId = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, '0')}`;

function fixture({ authorized = true, rpcError = false, omitIds = [], blur = false, flagError = false } = {}) {
  const state = { rpcCalls: [], signed: [], invocations: 0, legacyCalls: 0, flagReads: 0 };
  let handler;
  const serviceClient = { storage: { from(bucket) { return { async createSignedUrl(storagePath, ttl) {
    state.signed.push({ bucket, storagePath, ttl });
    return { data: { signedUrl: `https://fixture.invalid/${storagePath}` }, error: null };
  } }; } } };
  const authenticatedClient = { async rpc(name, args) {
    assert.equal(name, 'resolve_profile_photo_media');
    state.rpcCalls.push(args);
    return { error: rpcError ? { message: 'Fixture permission denied' } : null,
      data: args.photo_ids_value.filter((id) => !omitIds.includes(id)).map((id) => ({
        profile_photo_id: id, owner_id: 'fixture-owner', access_level: blur ? 'blur' : 'full',
        variant_kind: blur ? 'blur' : args.requested_kind_value, bucket: 'profile-photos',
        storage_path: `fixture-owner/v2/${id}/${blur ? 'blur' : args.requested_kind_value}.jpg`,
        can_request_access: blur, pixel_width: 100, pixel_height: 100,
      })),
    };
  } };
  loadSource('supabase/functions/resolve-profile-media/index.ts', {
    globals: { Deno: { serve: (callback) => { handler = callback; } } },
    imports: {
      '../_shared/cors.ts': { jsonResponse: (body, init) => new Response(JSON.stringify(body), init), optionsResponse: () => new Response(null, { status: 204 }) },
      '../_shared/supabase.ts': {
        getUserFromRequest: async () => authorized ? { id: 'fixture-viewer' } : null,
        createAuthenticatedClient: () => authenticatedClient, createServiceClient: () => serviceClient,
      },
    },
  });
  const supabase = {
    async rpc() { state.flagReads += 1; return { data: flagError ? null : true, error: flagError ? new Error('Fixture flag unavailable') : null }; },
    functions: { async invoke(name, { body }) {
      assert.equal(name, 'resolve-profile-media');
      state.invocations += 1;
      const response = await handler(new Request('https://fixture.invalid/resolve-profile-media', { method: 'POST', body: JSON.stringify(body) }));
      const data = await response.json();
      return { data, error: response.ok ? null : new Error(data.message) };
    } },
  };
  const flags = loadSource('rork-2026-main/expo/lib/media/mediaPipelineFlags.ts', { imports: { '@/lib/supabase/client': { supabase } } });
  const client = loadSource('rork-2026-main/expo/lib/supabase/profilePhotoMedia.ts', {
    imports: {
      '@/lib/media/mediaPipelineFlags': flags,
      '@/lib/supabase/client': { supabase },
      '@/lib/supabase/mediaUrls': {
        isSafeExternalMediaUrl: (url) => typeof url === 'string' && url.startsWith('https://'),
        createSignedSupabaseMediaUrl: async () => { state.legacyCalls += 1; return 'https://fixture.invalid/legacy-original.jpg'; },
      },
    },
  });
  return { state, handler, client };
}

async function main() {
  const results = [];
  async function test(name, callback) {
    try { await callback(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const count of [1, 50, 51, 120]) {
    await test(`Client and Edge source preserve ${count} authorized photo results`, async () => {
      const { client } = fixture();
      const photos = Array.from({ length: count }, (_, index) => ({ id: photoId(index + 1) }));
      const result = await client.resolveProfilePhotoReferences(photos, 'card');
      assert.equal(result.filter((photo) => photo.url).length, count, 'Authorized photos were silently lost at the batch limit');
      assert.deepEqual(Array.from(result, (photo) => photo.photoId), photos.map((photo) => photo.id));
    });
  }
  await test('Empty photo list performs no network or legacy calls', async () => {
    const { client, state } = fixture();
    assert.equal((await client.resolveProfilePhotoReferences([], 'card')).length, 0);
    assert.equal(state.flagReads + state.invocations + state.legacyCalls, 0);
  });
  await test('Unauthorized request is rejected before data lookup or signing', async () => {
    const { client, state } = fixture({ authorized: false });
    await assert.rejects(() => client.resolveProfilePhotoReferences([{ id: photoId(1) }], 'full'), /Unauthorized/);
    assert.equal(state.rpcCalls.length + state.signed.length + state.legacyCalls, 0);
  });
  await test('RPC denial does not fall back to original media', async () => {
    const { client, state } = fixture({ rpcError: true });
    await assert.rejects(() => client.resolveProfilePhotoReferences([{ id: photoId(1) }], 'full'), /permission denied/);
    assert.equal(state.signed.length + state.legacyCalls, 0);
  });
  await test('Server-omitted photo stays unavailable without original fallback', async () => {
    const { client, state } = fixture({ omitIds: [photoId(1)] });
    const [result] = await client.resolveProfilePhotoReferences([{ id: photoId(1), storage_path: 'fixture-owner/original.jpg' }], 'full');
    assert.equal(result.url, '');
    assert.equal(result.accessLevel, 'blur');
    assert.equal(state.legacyCalls, 0);
  });
  await test('Blur authorization signs only the blur variant, including full requests', async () => {
    const { client, state } = fixture({ blur: true });
    const [result] = await client.resolveProfilePhotoReferences([{ id: photoId(1) }], 'full');
    assert.equal(result.accessLevel, 'blur');
    assert.ok(state.signed.every((item) => item.storagePath.endsWith('/blur.jpg')));
  });
  await test('Full and card URL lifetimes match the current explicit policy', async () => {
    for (const [kind, ttl] of [['full', 300], ['card', 300]]) {
      const { client, state } = fixture();
      await client.resolveProfilePhotoReferences([{ id: photoId(1) }], kind);
      assert.equal(state.signed[0].ttl, ttl);
    }
  });
  await test('Feature lookup failure must not downgrade privacy resolution to legacy', async () => {
    const { client, state } = fixture({ flagError: true });
    await client.resolveProfilePhotoReferences([{ id: photoId(1), storage_path: 'fixture-owner/v2/full.jpg' }], 'full').catch(() => undefined);
    assert.equal(state.legacyCalls, 0, 'A failed feature query selected the legacy original-image path');
  });
  await test('One missing photo ID must not downgrade other identified photos to legacy', async () => {
    const { client, state } = fixture();
    await client.resolveProfilePhotoReferences([{ id: photoId(1), storage_path: 'fixture-owner/v2/full.jpg' }, { storage_path: 'fixture-owner/legacy.jpg' }], 'full').catch(() => undefined);
    assert.ok(state.legacyCalls < 2, 'One missing ID bypassed the resolver for the entire batch');
  });
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok,
    scope: 'Actual profile client, feature cache and Edge handler connected to in-memory auth/RPC/storage fixtures. RPC access decisions are mocked, not live privacy or signed-URL revocation proof.',
    results,
  }, null, 2));
  if (!ok) process.exitCode = 1;
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
