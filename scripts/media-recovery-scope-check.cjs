const assert = require('node:assert/strict');
const { fixture } = require('./report-media-safety-check.cjs');
const { OWNER, OTHER } = require('./lib/community-client-fixture.cjs');

const legacy = 'kurdlove:media-upload-recovery:v1';
const project = 'https://media-fixture.supabase.co';
const scopedKey = (origin = project, owner = OWNER) => 'kurdlove:media-upload-recovery:v2:' + JSON.stringify([origin, owner]);
const item = () => ({ version: 1, userId: OWNER, bucket: 'post-media', path: `${OWNER}/image.jpg`, createdAt: '2026-09-27T00:00:00.000Z' });
const envelope = (items) => JSON.stringify({ version: 2, project, userId: OWNER, items });

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
  }
  for (const raw of ['broken-json', JSON.stringify([item()])]) {
    await test(`Legacy journal remains unopened and unchanged (${raw[0] === '[' ? 'valid' : 'corrupt'})`, async () => {
      const f = fixture(); f.memory.set(legacy, raw);
      await f.recovery.recoverPendingMediaUploads();
      assert.equal(f.memory.get(legacy), raw);
      assert.equal(f.storageCalls.some((call) => call.name === legacy), false);
      assert.equal(f.calls.some((call) => call.phase === 'remove' || call.phase === 'table'), false);
    });
  }
  await test('New journals are account/project scoped and do not rewrite legacy data', async () => {
    const f = fixture(); f.memory.set(legacy, 'legacy');
    await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/new.jpg`);
    assert.equal(f.memory.get(legacy), 'legacy');
    const saved = JSON.parse(f.memory.get(scopedKey()));
    assert.equal(saved.project, project); assert.equal(saved.userId, OWNER); assert.equal(saved.items.length, 1);
  });
  for (const raw of ['invalid', envelope([item(), { bad: true }]), envelope([item(), item()])]) {
    await test(`Invalid scoped journal is preserved and blocks writes (${raw.slice(0, 12)})`, async () => {
      const f = fixture(); f.memory.set(scopedKey(), raw);
      await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/new.jpg`));
      assert.equal(f.memory.get(scopedKey()), raw);
      assert.equal(f.storageCalls.some((call) => call.operation !== 'get'), false);
    });
  }
  await test('Shared storage cannot recover another backend journal', async () => {
    const memory = new Map(), a = fixture({ memory }), b = fixture({ memory, project: 'https://other-fixture.supabase.co' });
    await a.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/image.jpg`);
    const before = [...memory];
    const result = await b.recovery.recoverPendingMediaUploads();
    assert.equal(result.checked, 0); assert.deepEqual([...memory], before);
    assert.equal(b.calls.some((call) => call.phase === 'table' || call.phase === 'remove'), false);
  });
  await test('A stale caller cannot write or clear a different account journal', async () => {
    const f = fixture(); await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/image.jpg`);
    const before = [...f.memory]; f.changeAccount(OTHER);
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/other.jpg`));
    await assert.rejects(() => f.recovery.clearPendingMediaUpload('post-media', `${OWNER}/image.jpg`));
    assert.deepEqual([...f.memory], before);
  });
  for (const malformed of [
    { ...item(), userId: OTHER }, { ...item(), path: `${OTHER}/image.jpg` },
    { ...item(), bucket: 'unexpected-bucket' }, { ...item(), path: `${OWNER}/../file` },
    { ...item(), path: `${OWNER}/a%2ffile` }, { ...item(), path: `${OWNER}/a\\file` },
    { ...item(), path: `${OWNER}//file` }, { ...item(), createdAt: 'not-a-date' },
  ]) {
    await test(`Malformed entry cannot cause reads or deletion (${JSON.stringify(malformed)})`, async () => {
      const f = fixture(), raw = envelope([malformed]); f.memory.set(scopedKey(), raw);
      await assert.rejects(() => f.recovery.recoverPendingMediaUploads());
      assert.equal(f.memory.get(scopedKey()), raw);
      assert.equal(f.calls.some((call) => call.phase === 'table' || call.phase === 'remove'), false);
    });
  }
  for (const altered of [{ version: 3 }, { project: 'https://foreign.supabase.co' }, { userId: OTHER }]) {
    await test(`Wrong envelope metadata is preserved (${JSON.stringify(altered)})`, async () => {
      const f = fixture(), raw = JSON.stringify({ ...JSON.parse(envelope([item()])), ...altered });
      f.memory.set(scopedKey(), raw);
      await assert.rejects(() => f.recovery.clearPendingMediaUpload('post-media', item().path));
      assert.equal(f.memory.get(scopedKey()), raw);
    });
  }
  await test('Oversized and over-capacity journals are retained without truncation', async () => {
    for (const raw of [' '.repeat(512001), envelope(Array.from({ length: 101 }, (_, i) => ({ ...item(), path: `${OWNER}/${i}.jpg` })))]) {
      const f = fixture(); f.memory.set(scopedKey(), raw);
      await assert.rejects(() => f.recovery.recoverPendingMediaUploads());
      assert.equal(f.memory.get(scopedKey()), raw);
    }
  });
  for (const next of [OTHER, null, 'back-to-owner']) {
    await test(`Account transition during a read prevents local and server mutation (${next})`, async () => {
      const f = fixture({ read: ({ changeAccount }) => {
        changeAccount(next === 'back-to-owner' ? OTHER : next);
        if (next === 'back-to-owner') changeAccount(OWNER);
      } });
      f.memory.set(scopedKey(), envelope([item()]));
      await assert.rejects(() => f.recovery.recoverPendingMediaUploads());
      assert.equal(f.storageCalls.some((call) => call.operation !== 'get'), false);
      assert.equal(f.calls.some((call) => call.phase === 'table' || call.phase === 'remove'), false);
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('A changed project while awaiting storage stops the operation', async () => {
    const f = fixture({ read: () => { f.environment.EXPO_PUBLIC_SUPABASE_URL = 'https://changed.supabase.co'; } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path));
    assert.equal(f.memory.size, 0); assert.equal(f.listeners.size, 0);
  });
  for (const invalidProject of ['', 'not-a-url', 'https://user:secret@fixture.test', 'https://fixture.test/path', 'https://fixture.test/?key=value']) {
    await test(`Invalid project does not fall back to global storage (${invalidProject})`, async () => {
      const f = fixture({ project: invalidProject });
      await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path));
      assert.equal(f.memory.size, 0); assert.equal(f.storageCalls.length, 0);
    });
  }
  await test('Read failure leaves all data untouched', async () => {
    const f = fixture({ read: () => { throw new Error('storage offline'); } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path), /offline/);
    assert.equal(f.storageCalls.some((call) => call.operation !== 'get'), false);
  });
  await test('Changed bytes before write are not overwritten', async () => {
    let reads = 0;
    const changed = envelope([{ ...item(), path: `${OWNER}/newer.jpg` }]);
    const f = fixture({ read: ({ name, memory }) => { if (++reads === 2) memory.set(name, changed); } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path));
    assert.equal(f.memory.get(scopedKey()), changed);
  });
  await test('A failed write does not poison later mutations', async () => {
    let fail = true;
    const f = fixture({ write: () => { if (fail) throw new Error('quota'); } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path), /quota/);
    assert.equal(f.memory.size, 0); fail = false;
    await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path);
    assert.equal(f.pending().length, 1);
  });
  await test('A lost write acknowledgement retries the exact item without duplication', async () => {
    let fail = true;
    const f = fixture({ afterWrite: () => { if (fail) throw new Error('lost acknowledgement'); } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path));
    const saved = f.memory.get(scopedKey()); fail = false;
    await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path);
    assert.equal(f.pending().length, 1); assert.equal(f.memory.get(scopedKey()), saved);
  });
  await test('Failed read-back verification is not reported as saved', async () => {
    const f = fixture({ afterWrite: ({ memory, name }) => { memory.set(name, 'conflicting'); } });
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path), /confirm/);
    assert.equal(f.memory.get(scopedKey()), 'conflicting');
  });
  await test('Clearing one item preserves other items and the other owner', async () => {
    const f = fixture(); const foreign = envelope([item()]); f.memory.set(scopedKey(project, OTHER), foreign);
    await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path);
    await f.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/second.jpg`);
    assert.equal(await f.recovery.clearPendingMediaUpload('post-media', item().path), true);
    assert.equal(JSON.parse(f.memory.get(scopedKey())).items[0].path, `${OWNER}/second.jpg`);
    assert.equal(f.memory.get(scopedKey(project, OTHER)), foreign);
  });
  await test('Capacity failure does not discard an older pending item', async () => {
    const f = fixture(), raw = envelope(Array.from({ length: 100 }, (_, i) => ({ ...item(), path: `${OWNER}/${i}.jpg` })));
    f.memory.set(scopedKey(), raw);
    await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path), /Too many/);
    assert.equal(f.memory.get(scopedKey()), raw);
  });
  for (const navigator of [undefined, { locks: { request: async (_name, _options, run) => run(null) } }]) {
    await test(`Unavailable browser lock fails closed (${navigator ? 'busy' : 'unsupported'})`, async () => {
      const f = fixture({ platform: 'web', navigator });
      await assert.rejects(() => f.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path));
      assert.equal(f.storageCalls.length, 0); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Cooperating tabs use the same lock and retain both uploads after retry', async () => {
    let busy = false, release, entered;
    const names = [], waiting = new Promise((resolve) => { release = resolve; }), start = new Promise((resolve) => { entered = resolve; });
    const navigator = { locks: { request: async (name, options, run) => {
      names.push(name); assert.equal(options.ifAvailable, true);
      if (busy) return run(null);
      busy = true; try { return await run({}); } finally { busy = false; }
    } } };
    const memory = new Map(); let firstRead = true;
    const a = fixture({ memory, platform: 'web', navigator, read: async () => { if (firstRead) { firstRead = false; entered(); await waiting; } } });
    const b = fixture({ memory, platform: 'web', navigator });
    const first = a.recovery.trackPendingMediaUpload(OWNER, 'post-media', item().path);
    await start;
    await assert.rejects(() => b.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/second.jpg`), /another tab/);
    release(); await first;
    await b.recovery.trackPendingMediaUpload(OWNER, 'post-media', `${OWNER}/second.jpg`);
    assert.equal(new Set(names).size, 1); assert.equal(a.pending().length, 2);
  });
  await test('Confirmed publication is not rolled back if local tracking cleanup fails', async () => {
    let committed = false;
    const f = fixture({ write: () => { if (committed) throw new Error('local cleanup unavailable'); } });
    const result = await f.sharedStorage.uploadMediaObjectSet({ ownerId: OWNER, bucket: 'profile-photos',
      objects: [{ path: item().path, blob: { type: 'image/jpeg', size: 4 } }],
      persist: async () => { committed = true; return 'saved'; },
    });
    assert.equal(result, 'saved'); assert.equal(f.objects.size, 1); assert.equal(f.pending().length, 1);
    assert.equal(f.calls.some((call) => call.phase === 'remove'), false);
  });
  await test('Changed recovery snapshot stops remote removal before acting on stale entries', async () => {
    const f = fixture(); await f.seed('post-media', false);
    const changed = envelope([{ ...item(), path: `${OWNER}/newer.jpg` }]);
    f.state.fail = (q) => { if (q.table === 'media_variants') f.memory.set(scopedKey(), changed); return null; };
    await assert.rejects(() => f.recovery.recoverPendingMediaUploads());
    assert.equal(f.memory.get(scopedKey()), changed);
    assert.equal(f.objects.size, 1); assert.equal(f.calls.some((call) => call.phase === 'remove'), false);
  });
  const failed = results.filter((row) => row.status === 'FAIL');
  console.log(JSON.stringify({ checked: results.length, passed: results.length - failed.length, failures: failed,
    scope: 'Real recovery/account sources with isolated storage and transport. No live user data or native OS.' }, null, 2));
  if (failed.length) process.exitCode = 1;
}
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 2; });
