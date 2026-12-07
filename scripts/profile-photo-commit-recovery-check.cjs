const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/lib/supabase/profilePhotos.ts';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'replaceSupabaseProfilePhotos');
assert(fn);
const results = [];
const clone = value => JSON.parse(JSON.stringify(value));
function fixture(options = {}) {
  const original = { storage_path: 'a/original.jpg', sort_order: 0, is_primary: true };
  const rows = [original], calls = [];
  let current = true, uploads = 0, commits = 0, readbacks = 0;
  function assertCurrent() { if (!current) throw Error('Not signed in'); }
  const client = {
    from(table) {
      assert.equal(table, 'profile_photos');
      let projection = '', action = 'select'; const filters = [];
      const query = {
        select(value) { projection = value; return this; },
        eq(...args) { filters.push(['eq', ...args]); return this; },
        is(...args) { filters.push(['is', ...args]); return this; },
        in(...args) { filters.push(['in', ...args]); return this; },
        order(...args) { filters.push(['order', ...args]); return this; },
        update() { action = 'update'; return this; },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            calls.push({ action, projection, filters });
            assert(filters.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === 'a'));
            assert(filters.some(f => f[0] === 'is' && f[1] === 'deleted_at' && f[2] === null));
            if (action === 'update') {
              assert(options.allowCompensation, 'Uncertain commit must not be compensated');
              const paths = filters.find(f => f[0] === 'in' && f[1] === 'storage_path')[2];
              rows.splice(0, rows.length, ...rows.filter(row => !paths.includes(row.storage_path)));
              return { error: null };
            }
            if (projection !== 'storage_path') {
              readbacks++;
              if (options.switchDuringReadback) current = false;
              if (options.readbackThrows) throw Error('Readback unavailable');
              if (options.readbackError) return { data: clone(rows), error: Error('Readback failed') };
              return { data: options.readback ? options.readback(clone(rows)) : clone(rows), error: null };
            }
            return { data: clone(rows), error: null };
          }).then(resolve, reject);
        },
      };
      return query;
    },
    async rpc(name, args) {
      assert.equal(name, 'commit_profile_photo_replacement'); commits++;
      const committed = Array.from(args.storage_paths_value, (storage_path, sort_order) => ({ storage_path, sort_order, is_primary: sort_order === 0 }));
      if (options.apply !== false) rows.splice(0, rows.length, ...committed);
      if (options.switchAfterCommit) current = false;
      if (options.outcome === 'throw') throw Error('Response lost after commit');
      if (options.outcome === 'error') return { data: null, error: Error('Response lost after commit') };
      return { data: Object.hasOwn(options, 'ack') ? options.ack : clone(committed), error: null };
    },
  };
  const replace = evaluate(fn.getText(source), file, { globals: {
    PROFILE_PHOTOS_BUCKET: 'profile-photos',
    withProfilePhotoAccount: async (id, run) => { assert.equal(id, 'a'); assertCurrent(); return run({ client, assertCurrent }); },
    extractSupabaseStoragePathFromSignedUrl: (bucket, uri) => uri.startsWith('storage:') ? uri.slice(8) : null,
    uploadSupabaseProfilePhotoForOwner: async (id, uri, sortOrder, primary, account) => {
      assert.equal(id, 'a'); assert.match(uri, /^file:new(?:-two)?\.jpg$/); assert.equal(primary, false); assert.equal(account.client, client);
      if (options.failSecondUpload && uploads === 1) throw Error('Second upload interrupted');
      const storage_path = `a/upload-${++uploads}.jpg`; rows.push({ storage_path, sort_order: sortOrder, is_primary: false }); return 'storage:' + storage_path;
    },
    createSignedSupabaseMediaUrl: async (bucket, storagePath, account) => { assert.equal(account.client, client); account.assertCurrent(); if (options.failSigning) throw Error('Signing unavailable'); return 'storage:' + storagePath; },
  } }).replaceSupabaseProfilePhotos;
  return { replace, calls, rows, get counts() { return { uploads, commits, readbacks }; } };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  const input = ['storage:a/original.jpg', 'file:new.jpg'];
  await test('Normal complete acknowledgement needs no reconciliation or repeated upload', async () => {
    const f = fixture(); assert.equal((await f.replace('a', input)).length, 2); assert.deepEqual(f.counts, { uploads: 1, commits: 1, readbacks: 0 });
  });
  for (const outcome of ['error', 'throw']) await test(`Committed replacement with ${outcome} acknowledgement is confirmed by one owner-bound read`, async () => {
    const f = fixture({ outcome }); assert.deepEqual(Array.from(await f.replace('a', input)), ['storage:a/original.jpg', 'storage:a/upload-1.jpg']);
    assert.deepEqual(f.counts, { uploads: 1, commits: 1, readbacks: 1 }); assert(!f.calls.some(c => c.action === 'update'));
  });
  for (const ack of [null, {}, [], [{}, {}], [{ storage_path: 'wrong' }, { storage_path: 'wrong' }]]) await test(`Malformed acknowledgement ${JSON.stringify(ack)} requires authoritative readback`, async () => {
    const f = fixture({ ack }); assert.equal((await f.replace('a', input)).length, 2); assert.equal(f.counts.readbacks, 1);
  });
  const badReadbacks = {
    empty: () => [], missing: rows => rows.slice(0, 1), extra: rows => [...rows, { storage_path: 'a/extra.jpg', sort_order: 2, is_primary: false }],
    duplicate: rows => [rows[0], rows[0]], wrongPath: rows => rows.map((r, i) => i ? { ...r, storage_path: 'a/other.jpg' } : r),
    reversed: rows => rows.reverse(), wrongOrder: rows => rows.map(r => ({ ...r, sort_order: 9 })), wrongPrimary: rows => rows.map(r => ({ ...r, is_primary: false })),
    stringOrder: rows => rows.map(r => ({ ...r, sort_order: String(r.sort_order) })), stringPrimary: rows => rows.map(r => ({ ...r, is_primary: String(r.is_primary) })),
    null: () => null, nonRows: () => [null, null],
  };
  for (const [name, readback] of Object.entries(badReadbacks)) await test(`Uncertain response with ${name} readback is not reported as saved`, async () => {
    const f = fixture({ outcome: 'error', readback }); await assert.rejects(f.replace('a', input)); assert.equal(f.counts.readbacks, 1); assert(!f.calls.some(c => c.action === 'update'));
  });
  for (const option of ['readbackError', 'readbackThrows']) await test(`${option} preserves uncertainty and never compensates a possible commit`, async () => {
    const f = fixture({ outcome: 'throw', [option]: true }); await assert.rejects(f.replace('a', input)); assert.equal(f.counts.readbacks, 1); assert(!f.calls.some(c => c.action === 'update'));
  });
  for (const option of ['switchAfterCommit', 'switchDuringReadback']) await test(`${option} cannot return old-account image URLs`, async () => {
    const f = fixture({ outcome: 'error', [option]: true }); await assert.rejects(f.replace('a', input), /Not signed in/); assert.equal(f.counts.readbacks, option === 'switchAfterCommit' ? 0 : 1);
  });
  await test('Uncommitted primary-photo change remains an error after readback', async () => {
    const f = fixture({ outcome: 'error', apply: false }); await assert.rejects(f.replace('a', input.toReversed())); assert.equal(f.counts.readbacks, 1);
  });
  await test('Already-persisted unchanged photo set can recover without any upload', async () => {
    const f = fixture({ outcome: 'error', apply: false }); assert.deepEqual(Array.from(await f.replace('a', [input[0]])), [input[0]]); assert.deepEqual(f.counts, { uploads: 0, commits: 1, readbacks: 1 });
  });
  for (const failure of ['readbackError', 'readbackThrows', 'failSigning']) await test(`Two new local photos survive ${failure} for one explicit retry without another upload`, async () => {
    const options = { outcome: failure === 'failSigning' ? undefined : 'throw', [failure]: true };
    const f = fixture(options), draft = [...input, 'file:new-two.jpg']; let retryRefs;
    await assert.rejects(f.replace('a', draft, undefined, refs => { retryRefs = Array.from(refs); }));
    assert.deepEqual(retryRefs, ['storage:a/original.jpg', 'storage:a/upload-1.jpg', 'storage:a/upload-2.jpg']);
    assert.equal(f.counts.uploads, 2); assert.equal(f.counts.commits, 1);
    options.outcome = undefined; options[failure] = false;
    assert.deepEqual(Array.from(await f.replace('a', retryRefs)), retryRefs);
    assert.equal(f.counts.uploads, 2); assert.equal(f.counts.commits, 2);
    assert(!f.calls.some(c => c.action === 'update'));
  });
  await test('Failure before the final commit keeps local draft and compensates only the first completed upload', async () => {
    const f = fixture({ failSecondUpload: true, allowCompensation: true }); let offered = false;
    await assert.rejects(f.replace('a', [...input, 'file:new-two.jpg'], undefined, () => { offered = true; }), /Second upload/);
    assert.equal(offered, false); assert.equal(f.counts.commits, 0); assert.equal(f.rows.length, 1);
    assert.equal(f.calls.filter(c => c.action === 'update').length, 1);
  });
  for (const option of ['switchAfterCommit', 'switchDuringReadback']) await test(`${option} cannot hand retry references to another account`, async () => {
    const f = fixture({ outcome: 'throw', [option]: true }); let offered = false;
    await assert.rejects(f.replace('a', input, undefined, () => { offered = true; }), /Not signed in/);
    assert.equal(offered, false);
  });
  await test('Successful or authoritatively recovered commits never invoke the failure-only draft callback', async () => {
    for (const options of [{}, { outcome: 'throw' }]) {
      const f = fixture(options); let offered = false;
      await f.replace('a', input, undefined, () => { offered = true; }); assert.equal(offered, false);
    }
  });
  const report = { check: 'profile-photo-commit-recovery', scope: 'Actual replacement function with deterministic owner-bound API fixtures. No network, native acceptance, credentials or backend writes.', passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length, results };
  const i = process.argv.indexOf('--output'); if (i >= 0) { const destination = path.resolve(process.argv[i + 1]); fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); process.exitCode = report.failed ? 1 : 0;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
