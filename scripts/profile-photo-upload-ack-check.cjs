const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/lib/supabase/profilePhotos.ts';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const names = ['createProfilePhotoRetryState', 'uploadSupabaseProfilePhotoForOwner', 'replaceSupabaseProfilePhotos'];
const code = names.map(name => {
  const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert(fn, name);
  return fn.getText(source).replace(/^async function /, 'export async function ');
}).join('\n');
const results = [];
function fixture(options = {}) {
  const original = { storage_path: 'a/original.jpg', media_asset_id: 'original', sort_order: 0, is_primary: true, deleted_at: null };
  const rows = [original], calls = [];
  let uploads = 0, commits = 0, current = true, insertCount = 0, identities = 0;
  const assertCurrent = () => { if (!current) throw Error('Not signed in'); };
  const client = {
    from(table) {
      assert.equal(table, 'profile_photos');
      let action = 'select', value; const filters = [];
      const query = {
        select() { return this; }, eq(...args) { filters.push(['eq', ...args]); return this; },
        is(...args) { filters.push(['is', ...args]); return this; }, in(...args) { filters.push(['in', ...args]); return this; },
        order() { return this; }, maybeSingle() { this.single = true; return this; },
        insert(payload) { action = 'insert'; value = payload; return this; },
        update(payload) { action = 'update'; value = payload; return this; },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            calls.push({ action, filters, value });
            if (action === 'insert') {
              insertCount++;
              if (rows.some(row => row.id === value.id)) return { data: null, error: { code: '23505', message: 'Existing primary key' } };
              const fail = insertCount === (options.failAt ?? 1);
              if (!fail || options.persist !== false) rows.push({ ...value, deleted_at: null });
              if (fail && options.transportReplay) {
                if (value.id) return { data: null, error: { code: '23505', message: 'Replayed primary key' } };
                rows.push({ ...value, deleted_at: null });
                return { data: null, error: null };
              }
              if (fail && options.switchAt === 'insert') current = false;
              if (fail && options.outcome === 'throw') throw Error('Photo acknowledgement lost');
              return { data: null, error: fail && options.outcome === 'error' ? Error('Photo acknowledgement lost') : null };
            }
            const selected = rows.filter(row => filters.every(([op, key, value]) => key === 'user_id' ? value === 'a' : op === 'in' ? value.includes(row[key]) : row[key] === value));
            if (action === 'update') { selected.forEach(row => Object.assign(row, value)); return { error: null }; }
            if (query.single) {
              if (options.switchAt === 'readback') current = false;
              if (options.readbackThrows) throw Error('Readback unavailable');
              if (options.readbackError) return { data: null, error: Error('Readback unavailable') };
              return { data: options.wrongRow ? { ...selected[0], media_asset_id: 'other' } : selected[0] ?? null, error: null };
            }
            return { data: selected, error: null };
          }).then(resolve, reject);
        },
      };
      return query;
    },
    async rpc(name, args) {
      assert.equal(name, 'commit_profile_photo_replacement'); commits++;
      rows.forEach(row => { if (!args.storage_paths_value.includes(row.storage_path)) row.deleted_at = 'fixture'; });
      assert.equal(rows.filter(row => !row.deleted_at).length, args.storage_paths_value.length, 'Duplicate rows prevent final photo-set commit');
      const data = args.storage_paths_value.map((storage_path, sort_order) => {
        const row = rows.find(row => row.storage_path === storage_path && !row.deleted_at);
        assert(row); Object.assign(row, { sort_order, is_primary: sort_order === 0 }); return row;
      });
      return { data, error: null };
    },
  };
  const account = { client, assertCurrent };
  const api = evaluate(code, file, { globals: {
    PROFILE_PHOTOS_BUCKET: 'profile-photos', withProfilePhotoAccount: async (id, run) => { assert.equal(id, 'a'); return run(account); },
    Crypto: { randomUUID: () => 'photo-' + ++identities },
    isMediaPipelineFeatureEnabled: async () => false,
    imageReferenceToBlob: async () => new Blob(['neutral'], { type: 'image/jpeg' }), extensionFromMimeType: () => 'jpg',
    uploadMediaAsset: async request => {
      assert.strictEqual(request.client, client); assertCurrent();
      if (options.uploadFailAt === uploads + 1) throw Error('Second upload interrupted');
      uploads++; return { id: 'asset-' + uploads, path: request.path };
    },
    createSignedSupabaseMediaUrl: async (bucket, storagePath) => { assertCurrent(); if (options.signingError) throw Error('Signing unavailable'); return 'storage:' + storagePath; },
    extractSupabaseStoragePathFromSignedUrl: (bucket, uri) => uri.startsWith('storage:') ? uri.slice(8) : null,
  } });
  return { ...api, account, rows, calls, get counts() { return { uploads, commits, insertCount }; } };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  const input = ['storage:a/original.jpg', 'file:first.jpg', 'file:second.jpg'];
  for (const failAt of [1, 2]) for (const outcome of ['error', 'throw']) {
    await test(`Lost photo ${failAt} ${outcome} acknowledgement with authoritative readback completes one set`, async () => {
      const f = fixture({ outcome, failAt });
      const refs = await f.replaceSupabaseProfilePhotos('a', input);
      assert.equal(refs.length, 3); assert.deepEqual(f.counts, { uploads: 2, commits: 1, insertCount: 2 });
      assert.equal(f.rows.filter(row => !row.deleted_at).length, 3);
      assert(!f.calls.some(call => call.action === 'update'));
      const read = f.calls.find(call => call.action === 'select' && call.filters.some(v => v[1] === 'media_asset_id'));
      assert(read); for (const key of ['user_id', 'storage_path', 'media_asset_id', 'deleted_at']) assert(read.filters.some(v => v[1] === key));
    });
  }
  for (const options of [{ persist: false }, { readbackError: true }, { readbackThrows: true }, { wrongRow: true }]) {
    await test(`Unconfirmed earlier photo is never successful: ${JSON.stringify(options)}`, async () => {
      const f = fixture({ outcome: 'error', ...options });
      await assert.rejects(f.replaceSupabaseProfilePhotos('a', input)); assert.equal(f.counts.commits, 0); assert.equal(f.counts.uploads, 1);
    });
  }
  for (const failAt of [1, 2]) await test(`Transport replay of photo ${failAt} is constrained by the same primary key`, async () => {
    const f = fixture({ transportReplay: true, failAt });
    assert.equal((await f.replaceSupabaseProfilePhotos('a', input)).length, 3);
    assert.equal(f.rows.filter(row => !row.deleted_at).length, 3);
    const inserts = f.calls.filter(call => call.action === 'insert');
    assert(inserts.every(call => call.value.id)); assert.notEqual(inserts[0].value.id, inserts[1].value.id);
  });
  for (const switchAt of ['insert', 'readback']) await test(`Account change during ${switchAt} cannot expose recovered photo`, async () => {
    const f = fixture({ outcome: 'error', switchAt });
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input), /Not signed in/); assert.equal(f.counts.commits, 0);
  });
  for (const failAt of [1, 2]) await test(`Explicit retry after photo ${failAt} acknowledgement and readback loss reuses uploaded media`, async () => {
    const options = { outcome: 'error', failAt, readbackError: true };
    const f = fixture(options);
    const state = f.createProfilePhotoRetryState('a');
    let retryPhotos = input;
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, refs => { retryPhotos = refs; }, state));
    assert.equal(f.counts.commits, 0, 'Unavailable readback must not claim success');
    options.readbackError = false;
    options.failAt = 99;
    const refs = await f.replaceSupabaseProfilePhotos('a', retryPhotos, undefined, undefined, state);
    assert.equal(refs.length, 3);
    assert.equal(f.counts.uploads, 2, 'Explicit retry must not upload the same selected photo again');
    assert.equal(f.rows.length, 3, 'Only the original and two selected photo rows should exist');
    assert.equal(state.uploads.size, 0, 'Successful commit releases retry identities');
  });
  await test('Repeated unavailable readback retains one identity without another upload or false success', async () => {
    const options = { outcome: 'error', readbackError: true }, f = fixture(options), state = f.createProfilePhotoRetryState('a');
    for (let i = 0; i < 3; i++) await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state));
    assert.equal(f.counts.uploads, 1); assert.equal(f.counts.commits, 0); assert.equal(f.rows.length, 2); assert.equal(state.uploads.size, 1);
  });
  await test('Retry inserts an unpersisted photo identity using the already uploaded asset', async () => {
    const options = { outcome: 'error', persist: false }, f = fixture(options), state = f.createProfilePhotoRetryState('a');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state));
    options.failAt = 99;
    await f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state);
    assert.equal(f.counts.uploads, 2); assert.equal(f.rows.length, 3);
    const inserts = f.calls.filter(call => call.action === 'insert');
    assert.equal(inserts[0].value.id, inserts[1].value.id); assert.equal(inserts[0].value.media_asset_id, inserts[1].value.media_asset_id);
  });
  await test('A changed photo order on retry keeps upload identity and commits the new order', async () => {
    const options = { outcome: 'error', readbackError: true }, f = fixture(options), state = f.createProfilePhotoRetryState('a');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state));
    options.readbackError = false; options.failAt = 99;
    const first = f.rows[1].storage_path;
    const refs = await f.replaceSupabaseProfilePhotos('a', [input[1], input[0], input[2]], undefined, undefined, state);
    assert.equal(refs[0], 'storage:' + first); assert.equal(f.rows[1].sort_order, 0); assert(f.rows[1].is_primary); assert.equal(f.counts.uploads, 2);
  });
  await test('A soft-deleted uncertain photo is not resurrected by retry', async () => {
    const options = { outcome: 'error', readbackError: true }, f = fixture(options), state = f.createProfilePhotoRetryState('a');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state));
    f.rows[1].deleted_at = 'removed'; options.readbackError = false;
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state));
    assert.equal(f.counts.uploads, 1); assert.equal(f.counts.commits, 0); assert.equal(f.rows[1].deleted_at, 'removed');
  });
  await test('Retry state from another owner is rejected before any I/O', async () => {
    const f = fixture(), state = f.createProfilePhotoRetryState('b');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state), /another account/);
    assert.equal(f.calls.length, 0); assert.equal(f.counts.uploads, 0);
  });
  await test('An account change does not send retained photos to the old screen', async () => {
    const f = fixture({ outcome: 'error', switchAt: 'readback' }), state = f.createProfilePhotoRetryState('a'); let calls = 0;
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, () => calls++, state), /Not signed in/);
    assert.equal(calls, 0); assert.equal(f.counts.commits, 0);
  });
  await test('Signing failure after insertion retries the same media and photo identity', async () => {
    const options = { signingError: true }, f = fixture(options), state = f.createProfilePhotoRetryState('a');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state), /Signing unavailable/);
    options.signingError = false;
    await f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state);
    assert.equal(f.counts.uploads, 2); assert.equal(f.rows.length, 3);
  });
  await test('Known second-transfer failure still compensates confirmed first upload and clears its retry identity', async () => {
    const f = fixture({ uploadFailAt: 2 }), state = f.createProfilePhotoRetryState('a');
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input, undefined, undefined, state), /Second upload interrupted/);
    assert.equal(f.counts.commits, 0); assert.equal(f.rows.filter(row => !row.deleted_at).length, 1); assert.equal(state.uploads.size, 0);
  });
  await test('Second upload failure compensates the first photo recovered from its lost acknowledgement', async () => {
    const f = fixture({ outcome: 'error', uploadFailAt: 2 });
    await assert.rejects(f.replaceSupabaseProfilePhotos('a', input), /Second upload interrupted/);
    assert.equal(f.counts.commits, 0); assert.equal(f.rows.filter(row => !row.deleted_at).length, 1);
    assert.equal(f.calls.filter(call => call.action === 'update').length, 1);
  });
  await test('Confirmed per-photo upload does not add a reconciliation read', async () => {
    const f = fixture(); assert.equal((await f.replaceSupabaseProfilePhotos('a', input)).length, 3);
    assert.equal(f.calls.filter(call => call.action === 'select').length, 1);
  });
  const report = { check: 'profile-photo-upload-ack', scope: 'Actual legacy upload and replacement functions, isolated owner-bound fixtures. No network/native acceptance.', passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length, results };
  const i = process.argv.indexOf('--output'); if (i >= 0) { const output = path.resolve(process.argv[i + 1]); fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); process.exitCode = report.failed ? 1 : 0;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
