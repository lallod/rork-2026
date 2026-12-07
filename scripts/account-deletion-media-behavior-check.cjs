const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const original = { id: 'fixture-asset', owner_id: 'fixture-owner', bucket: 'profile-photos', storage_path: 'fixture-owner/original.jpg' };
const variants = ['thumbnail', 'display'].map((kind) => ({
  id: `fixture-${kind}`, media_asset_id: original.id, kind,
  bucket: original.bucket, storage_path: `fixture-owner/${kind}.jpg`, deleted_at: null,
}));
const objectKey = (item) => `${item.bucket}/${item.storage_path}`;

function fixture({ includeVariants = false, storageError = false, claimError = false, claimThrows = false,
  heartbeatError = false, heartbeatThrows = false, retryThrows = false, emptyQueue = false,
  allowAdmin = true, cleanupEnabled = false, productionReady = false,
  workerRoot = 'supabase/functions', claimRows } = {}) {
  const objects = new Set([original, ...(includeVariants ? variants : [])].map(objectKey));
  objects.add('profile-photos/other-owner/keep.jpg');
  const state = { objects, authDeletes: [], completed: [], failed: [], removed: [], reads: [], rpcCalls: [], rpcArguments: [], events: [], clients: 0, heartbeats: [], warnings: [] };
  const client = {
    from(table) {
      state.reads.push(table);
      const filters = [];
      const query = {
        select() { return this; },
        eq(key, value) { filters.push((row) => row[key] === value); return this; },
        is(key, value) { filters.push((row) => row[key] === value); return this; },
        in(key, values) { filters.push((row) => values.includes(row[key])); return this; },
        maybeSingle() { return this.then((result) => ({ ...result, data: result.data[0] ?? null })); },
        then(resolve, reject) {
          let rows;
          if (table === 'media_assets') rows = [{ ...original }];
          else if (table === 'media_variants') rows = includeVariants ? variants.map((row) => ({ ...row })) : [];
          else if (table === 'feature_flags') rows = [{ key: 'media_cleanup_enabled', enabled: cleanupEnabled, metadata: { production_ready: productionReady } }];
          else throw new Error(`Unmocked table: ${table}`);
          return Promise.resolve({ data: rows.filter((row) => filters.every((filter) => filter(row))), error: null }).then(resolve, reject);
        },
      };
      return query;
    },
    storage: { from(bucket) { return { async remove(paths) {
      if (storageError) return { error: new Error('Fixture storage failure') };
      state.events.push('remove');
      for (const path of paths) { objects.delete(`${bucket}/${path}`); state.removed.push(`${bucket}/${path}`); }
      return { error: null };
    } }; } },
    auth: { admin: { async deleteUser(id) { state.events.push('delete-user'); state.authDeletes.push(id); return { error: null }; } } },
    async rpc(name, args) {
      state.rpcCalls.push(name);
      state.rpcArguments.push({ name, args });
      if (name === 'service_record_operation_heartbeat') {
        state.heartbeats.push(args);
        if (heartbeatThrows) throw new Error('Private heartbeat failure details');
        return { error: heartbeatError ? new Error('Private heartbeat failure details') : null };
      }
      if (name.startsWith('service_claim_') && claimThrows) throw new Error('Private claim failure details');
      if (name === 'service_claim_account_deletions' || name === 'service_claim_account_deletion_scoped') return {
        data: claimRows ?? (emptyQueue ? [] : [{ request_id: 'fixture-request', target_user_id: original.owner_id, failure_count: 0 }]),
        error: claimError ? new Error('Fixture claim failure') : null,
      };
      if (name === 'service_claim_media_deletions' || name === 'service_claim_media_deletion_scoped') return {
        data: claimRows ?? (emptyQueue ? [] : [{ queue_id: 'fixture-queue', media_asset_id: original.id, bucket: original.bucket, storage_path: original.storage_path, attempt_count: 1 }]),
        error: claimError ? new Error('Fixture claim failure') : null,
      };
      if (name === 'service_complete_account_deletion' || name === 'service_complete_media_deletion') { state.events.push('complete'); state.completed.push(args); }
      else if (name === 'service_fail_account_deletion' || name === 'service_fail_media_deletion') {
        if (retryThrows) throw new Error('Private retry failure details');
        state.failed.push(args);
      }
      else throw new Error(`Unmocked RPC: ${name}`);
      return { error: null };
    },
  };
  function worker(name) {
    let handler;
    loadSource(`${workerRoot}/${name}/index.ts`, {
      globals: { Deno: { env: { get: () => undefined }, serve: (value) => { handler = value; } }, crypto: webcrypto, TextEncoder,
        console: { warn: (...args) => state.warnings.push(args) } },
      imports: {
        '../_shared/workerScope.ts': loadSource(`${workerRoot}/_shared/workerScope.ts`),
        '../_shared/cors.ts': { jsonResponse: (body, init) => new Response(JSON.stringify(body), { status: init?.status ?? 200 }), optionsResponse: () => new Response(null, { status: 204 }) },
        '../_shared/supabase.ts': {
          createServiceClient() { state.clients += 1; return client; },
          async requireActiveAdmin(_request, options) {
            assert.equal(options.superAdminOnly, true);
            return { error: allowAdmin ? null : { status: 403, message: 'Fixture access denied' } };
          },
        },
      },
    });
    assert.equal(typeof handler, 'function');
    return async (method = 'POST', body = {}) => {
      const response = await handler(new Request('https://fixture.invalid/worker', { method, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }));
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
  }
  return { state, worker };
}

async function main() {
  const results = [];
  async function test(name, callback) {
    try { await callback(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const workerName of ['process-account-deletions', 'process-media-deletions']) {
    await test(`${workerName}: denies unauthorized requests before accessing data`, async () => {
      const { state, worker } = fixture({ allowAdmin: false });
      assert.equal((await worker(workerName)()).status, 403);
      assert.equal(state.clients, 0);
    });
    await test(`${workerName}: GET cannot perform deletion`, async () => {
      const { state, worker } = fixture();
      assert.equal((await worker(workerName)('GET')).status, 405);
      assert.equal(state.clients, 0);
    });
  }
  await test('account deletion: original is removed before completion and foreign file remains', async () => {
    const { state, worker } = fixture();
    const response = await worker('process-account-deletions')();
    assert.equal(response.body.data.completed, 1);
    assert.equal(state.objects.has(objectKey(original)), false);
    assert.equal(state.objects.has('profile-photos/other-owner/keep.jpg'), true);
    assert.equal(state.authDeletes[0], original.owner_id);
    assert.ok(state.events.indexOf('remove') < state.events.indexOf('delete-user'));
    assert.ok(state.events.indexOf('delete-user') < state.events.indexOf('complete'));
  });
  await test('account deletion: all variant files must be removed before completion', async () => {
    const { state, worker } = fixture({ includeVariants: true });
    const response = await worker('process-account-deletions')();
    assert.equal(response.body.data.completed, 1);
    const remaining = variants.filter((row) => state.objects.has(objectKey(row))).length;
    assert.equal(remaining, 0, `Account marked completed with ${remaining} variant files still present in the simulated storage`);
  });
  await test('account deletion: storage error prevents auth deletion and completion', async () => {
    const { state, worker } = fixture({ storageError: true });
    const response = await worker('process-account-deletions')();
    assert.equal(response.body.data.failed, 1);
    assert.equal(state.authDeletes.length, 0);
    assert.equal(state.completed.length, 0);
  });
  await test('account deletion: claim error fails without removing files', async () => {
    const { state, worker } = fixture({ claimError: true });
    assert.equal((await worker('process-account-deletions')()).status, 400);
    assert.equal(state.removed.length, 0);
  });
  for (const [enabled, ready] of [[false, false], [true, false], [false, true]]) {
    await test(`media cleanup: flag pair ${enabled}/${ready} prevents deletion`, async () => {
      const { state, worker } = fixture({ cleanupEnabled: enabled, productionReady: ready });
      assert.equal((await worker('process-media-deletions')()).status, 409);
      assert.equal(state.removed.length, 0);
      assert.equal(state.rpcCalls.includes('service_claim_media_deletions'), false);
    });
  }
  await test('media cleanup: enabled worker removes original and active variants in fixture', async () => {
    const { state, worker } = fixture({ includeVariants: true, cleanupEnabled: true, productionReady: true });
    const response = await worker('process-media-deletions')();
    assert.equal(response.body.data.filesRemoved, 3);
    assert.equal(state.objects.size, 1);
    assert.equal(state.objects.has('profile-photos/other-owner/keep.jpg'), true);
  });
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, scope: 'Actual worker source executed with in-memory storage, RPC and auth mocks; no deployed worker invoked', results }, null, 2));
  if (!ok) process.exitCode = 1;
}

module.exports = { fixture };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
