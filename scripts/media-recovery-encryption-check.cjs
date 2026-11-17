const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { fixture: mediaFixture } = require('./report-media-safety-check.cjs');
const { OWNER, OTHER, id } = require('./lib/community-client-fixture.cjs');

const project = 'https://media-fixture.supabase.co';
const address = (origin = project, owner = OWNER) => 'kurdlove:media-upload-recovery:v2:' + JSON.stringify([origin, owner]);
const secretAddress = key => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(key).digest('hex');
const legacy = 'kurdlove:media-upload-recovery:v1';
const clone = value => JSON.parse(JSON.stringify(value));
const item = (bucket = 'reports-media', name = 'private.jpg') => ({
  version: 1, userId: OWNER, bucket, path: `${OWNER}/${name}`, createdAt: '2026-09-27T00:00:00.000Z',
});
const envelope = (items = [item()], extra = {}) => JSON.stringify({ version: 2, project, userId: OWNER, items, ...extra }, null, 2);
const results = [];

function fixture(platform, options = {}) {
  const f = mediaFixture({ ...options, platform, encryptionPlatform: platform });
  return Object.assign(f, {
    restart() {
      const next = fixture(platform, { memory: f.memory, secrets: f.protection.secrets, project: f.environment.EXPO_PUBLIC_SUPABASE_URL });
      for (const [table, rows] of Object.entries(f.state.rows)) next.state.rows[table] = clone(rows);
      for (const [key, value] of f.objects) next.objects.set(key, value);
      return next;
    },
    record: async () => f.protection.readRecord(address(f.environment.EXPO_PUBLIC_SUPABASE_URL), 512000),
    track: (row = item()) => f.recovery.trackPendingMediaUpload(row.userId, row.bucket, row.path),
  });
}

function encrypted(f, key = address()) {
  const raw = f.memory.get(key);
  assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  assert.ok(!raw.includes('private.jpg'));
  return raw;
}

function noRemoteActivity(f) {
  assert.equal(f.calls.filter(row => ['table', 'upload', 'remove', 'rpc'].includes(row.phase)).length, 0);
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    for (const bucket of ['profile-photos', 'post-media', 'story-media', 'service-media', 'event-media', 'message-media', 'reports-media', 'verification-media']) {
      await check(`new ${bucket} tracking is encrypted and stable across restart`, async () => {
        const f = fixture(platform), row = item(bucket), saved = await f.track(row), raw = encrypted(f);
        assert.equal(f.protection.secrets.size, 1);
        const next = f.restart(), retried = await next.track(row);
        assert.deepEqual(clone(retried), clone(saved)); assert.equal(f.memory.get(address()), raw);
        assert.equal((await next.record()).items.length, 1); noRemoteActivity(f); noRemoteActivity(next);
      });
    }
    await check('valid plaintext migrates exact original bytes and preserves extra fields', async () => {
      const f = fixture(platform), raw = envelope([item()], { note: '\u0626\u06d5\u0645\u06d5', older: { retained: true } });
      f.memory.set(address(), raw); const result = await f.track();
      const stored = encrypted(f); assert.equal(await f.protection.api.readDraftRecord(address(), stored, 512000), raw);
      assert.equal(result.createdAt, item().createdAt); noRemoteActivity(f);
    });
    for (const mode of ['create', 'migrate']) for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
      await check(`${mode}: ${phase} failure leaves original intact and permits exact retry`, async () => {
        const f = fixture(platform), before = mode === 'migrate' ? envelope() : undefined;
        if (before) f.memory.set(address(), before);
        f.protection.state.hook = async name => { if (name === phase) throw Error('unavailable'); };
        await assert.rejects(f.track()); assert.equal(f.memory.get(address()), before); noRemoteActivity(f);
        f.protection.state.hook = async () => {};
        const saved = await f.track(); encrypted(f); assert.equal((await f.record()).items.length, 1);
        if (mode === 'migrate') assert.equal(saved.createdAt, item().createdAt);
        assert.equal(f.listeners.size, 0);
      });
    }
    await check('lost secure-key acknowledgement keeps the verified key and upload identity', async () => {
      const f = fixture(platform);
      f.protection.state.hook = async name => { if (name === 'key-written') throw Error('lost key acknowledgement'); };
      const saved = await f.track(); const next = f.restart();
      assert.deepEqual(clone(await next.track()), clone(saved)); encrypted(next);
    });
    for (const fault of ['unavailable', 'missing-key', 'invalid-key', 'wrong-key', 'ciphertext', 'truncated', 'version']) {
      await check(`${fault} stops all entry points without local reset or remote cleanup`, async () => {
        const f = fixture(platform); await f.track();
        if (fault === 'unavailable') f.protection.state.available = false;
        if (fault === 'missing-key') f.protection.secrets.clear();
        if (fault === 'invalid-key') f.protection.secrets.set(secretAddress(address()), 'invalid');
        if (fault === 'wrong-key') f.protection.secrets.set(secretAddress(address()), 'ab'.repeat(32));
        if (fault === 'ciphertext') {
          const value = JSON.parse(f.memory.get(address())); const bytes = Buffer.from(value.combined, 'base64');
          bytes[15] ^= 1; value.combined = bytes.toString('base64'); f.memory.set(address(), JSON.stringify(value));
        }
        if (fault === 'truncated') f.memory.set(address(), f.memory.get(address()).slice(0, -10));
        if (fault === 'version') { const value = JSON.parse(f.memory.get(address())); value.version = 42; f.memory.set(address(), JSON.stringify(value)); }
        const before = f.memory.get(address()), keys = [...f.protection.secrets];
        await assert.rejects(f.track(item('reports-media', 'new.jpg')));
        await assert.rejects(f.recovery.clearPendingMediaUpload(item().bucket, item().path));
        await assert.rejects(f.recovery.recoverPendingMediaUploads());
        assert.equal(f.memory.get(address()), before); assert.deepEqual([...f.protection.secrets], keys);
        noRemoteActivity(f); assert.equal(f.listeners.size, 0);
      });
    }
    for (const target of ['project', 'owner']) {
      await check(`ciphertext and copied key cannot be transplanted to another ${target}`, async () => {
        const f = fixture(platform); await f.track();
        const origin = target === 'project' ? 'https://other-fixture.supabase.co' : project;
        const user = target === 'owner' ? OTHER : OWNER, key = address(origin, user), raw = encrypted(f);
        f.memory.set(key, raw); f.protection.secrets.set(secretAddress(key), f.protection.secrets.get(secretAddress(address())));
        const next = fixture(platform, { memory: f.memory, secrets: f.protection.secrets, project: origin }); next.changeAccount(user);
        await assert.rejects(next.recovery.recoverPendingMediaUploads()); assert.equal(next.memory.get(key), raw); noRemoteActivity(next);
      });
    }
    for (const raw of ['broken-json', envelope([{ ...item(), userId: OTHER }]), envelope([{ ...item(), path: `${OTHER}/private.jpg` }]),
      envelope([item(), item()]), envelope([item()], { project: 'https://other-fixture.supabase.co' }), envelope([item()], { version: 3 })]) {
      await check(`invalid legacy schema remains untouched (${raw.slice(0, 30)})`, async () => {
        const f = fixture(platform); f.memory.set(address(), raw);
        await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.memory.get(address()), raw);
        assert.equal(f.protection.secrets.size, 0); noRemoteActivity(f);
      });
    }
    await check('authenticated but invalid payload is not accepted as a safe cleanup queue', async () => {
      const f = fixture(platform), invalid = envelope([{ ...item(), path: `${OWNER}/../private.jpg` }]);
      const raw = await f.protection.api.writeDraftRecord(address(), null, invalid, 512000, () => {});
      await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.memory.get(address()), raw); noRemoteActivity(f);
    });
    await check('unproven global and foreign journals are never read, migrated or removed', async () => {
      const f = fixture(platform), foreign = address('https://other-fixture.supabase.co');
      f.memory.set(legacy, 'UNPROVEN'); f.memory.set(foreign, 'FOREIGN');
      assert.equal((await f.recovery.recoverPendingMediaUploads()).checked, 0); assert.equal(f.protection.secrets.size, 0);
      await f.track(); encrypted(f);
      assert.equal(f.memory.get(legacy), 'UNPROVEN'); assert.equal(f.memory.get(foreign), 'FOREIGN');
      assert.equal(f.storageCalls.some(call => [legacy, foreign].includes(call.name)), false); noRemoteActivity(f);
    });
    for (const phase of ['encrypt', 'decrypt']) for (const next of ['other', 'logout', 'roundtrip']) {
      await check(`${next} during ${phase} prevents migration and subsequent server actions`, async () => {
        const f = fixture(platform), before = envelope(); f.memory.set(address(), before);
        f.protection.state.hook = async name => {
          if (name !== phase) return;
          f.changeAccount(next === 'logout' ? null : OTHER); if (next === 'roundtrip') f.changeAccount(OWNER);
        };
        await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.memory.get(address()), before);
        noRemoteActivity(f); assert.equal(f.listeners.size, 0);
      });
    }
    await check('project change during encryption prevents commit', async () => {
      const f = fixture(platform), before = envelope(); f.memory.set(address(), before);
      f.protection.state.hook = async name => { if (name === 'encrypt') f.environment.EXPO_PUBLIC_SUPABASE_URL = 'https://changed.supabase.co'; };
      await assert.rejects(f.track()); assert.equal(f.memory.get(address()), before); noRemoteActivity(f);
    });
    await check('concurrent replacement during encryption is not overwritten', async () => {
      const f = fixture(platform), before = envelope(), changed = envelope([item('reports-media', 'newer.jpg')]); f.memory.set(address(), before);
      f.protection.state.hook = async name => { if (name === 'encrypt') f.memory.set(address(), changed); };
      await assert.rejects(f.track()); assert.equal(f.memory.get(address()), changed); noRemoteActivity(f);
    });
    await check('failed storage write preserves the legacy original and a retry migrates it', async () => {
      let fail = true; const f = fixture(platform, { write: () => { if (fail) throw Error('quota'); } }), raw = envelope();
      f.memory.set(address(), raw); await assert.rejects(f.track()); assert.equal(f.memory.get(address()), raw);
      fail = false; await f.track(); encrypted(f); noRemoteActivity(f);
    });
    for (const migration of [false, true]) {
      await check(`lost ${migration ? 'migration' : 'new write'} acknowledgement retries the same bytes and timestamp`, async () => {
        let fail = true; const f = fixture(platform, { afterWrite: () => { if (fail) throw Error('lost acknowledgement'); } });
        if (migration) f.memory.set(address(), envelope());
        await assert.rejects(f.track()); const raw = encrypted(f); fail = false;
        const before = (await f.record()).items[0], next = f.restart(); const retried = await next.track();
        assert.deepEqual(clone(retried), before); assert.equal(f.memory.get(address()), raw); noRemoteActivity(f); noRemoteActivity(next);
      });
    }
    await check('post-write corruption is reported without another upload or blind overwrite', async () => {
      const f = fixture(platform, { afterWrite: ({ memory, name }) => memory.set(name, 'conflicting') });
      await assert.rejects(f.track(), /confirm/); assert.equal(f.memory.get(address()), 'conflicting');
      await assert.rejects(f.track()); assert.equal(f.memory.get(address()), 'conflicting'); noRemoteActivity(f);
    });
    await check('sign-out after persistence never reports success and leaves encrypted data for the owner', async () => {
      const f = fixture(platform, { afterWrite: ({ changeAccount }) => changeAccount(null) });
      await assert.rejects(f.track()); encrypted(f); noRemoteActivity(f); assert.equal(f.listeners.size, 0);
      const next = f.restart(); assert.equal((await next.record()).items.length, 1);
    });
    await check('clearing the last item retains an authenticated empty envelope and keeps other owners', async () => {
      const f = fixture(platform); f.memory.set(address(project, OTHER), 'FOREIGN'); await f.track();
      assert.equal(await f.recovery.clearPendingMediaUpload(item().bucket, item().path), true); const raw = encrypted(f);
      assert.equal((await f.record()).items.length, 0); assert.equal(f.memory.get(address(project, OTHER)), 'FOREIGN');
      assert.equal(await f.restart().recovery.clearPendingMediaUpload(item().bucket, item().path), false); assert.equal(f.memory.get(address()), raw);
    });
    await check('large Sorani envelope crosses the ciphertext limit without truncation', async () => {
      const f = fixture(platform), raw = envelope([item()], { note: '\u0626\u06d5\u0645\u06d5'.repeat(60000) });
      assert.ok(raw.length < 512000); f.memory.set(address(), raw); await f.track();
      const stored = encrypted(f); assert.ok(stored.length > 512000);
      assert.equal(await f.restart().protection.api.readDraftRecord(address(), stored, 512000), raw);
    });
    for (const fault of ['size', 'capacity']) await check(`${fault} overflow retains the entire original`, async () => {
      const f = fixture(platform), raw = fault === 'size' ? envelope([item()], { note: 'x'.repeat(512000) })
        : envelope(Array.from({ length: 101 }, (_, n) => item('reports-media', `${n}.jpg`)));
      f.memory.set(address(), raw); await assert.rejects(f.track()); assert.equal(f.memory.get(address()), raw); noRemoteActivity(f);
    });
    await check('full encrypted queue never drops an older upload to accept a new one', async () => {
      const f = fixture(platform), rows = Array.from({ length: 100 }, (_, n) => item('reports-media', `${n}.jpg`));
      f.memory.set(address(), envelope(rows)); await f.track(rows[0]); const raw = encrypted(f);
      await assert.rejects(f.track(), /Too many/); assert.equal(f.memory.get(address()), raw); assert.equal((await f.record()).items.length, 100);
    });
    for (const asset of [false, true]) await check(`unlinked report evidence stays encrypted and is not remotely removed (asset ${asset})`, async () => {
      const f = fixture(platform); await f.seed('reports-media', asset); const raw = encrypted(f);
      await f.recovery.recoverPendingMediaUploads(); assert.equal(f.memory.get(address()), raw); assert.equal(f.objects.size, 1);
      assert.equal(f.calls.some(call => call.phase === 'remove'), false); assert.equal((await f.record()).items.length, 1);
    });
    await check('positive report linkage retires only tracking and preserves the evidence file', async () => {
      const f = fixture(platform), image = await f.seed();
      f.state.rows.reports.push({ id: id(51), reporter_id: OWNER, evidence_media_asset_ids: [image.id] });
      const next = f.restart(), result = await next.recovery.recoverPendingMediaUploads();
      assert.equal(result.retained, 1); assert.equal(next.objects.size, 1); assert.equal((await next.record()).items.length, 0); encrypted(next);
    });
    await check('orphan cleanup after restart uses the preserved path and owner', async () => {
      const f = fixture(platform), image = await f.seed('post-media', false), next = f.restart();
      const result = await next.recovery.recoverPendingMediaUploads(); assert.equal(result.recovered, 1); assert.equal(next.objects.size, 0);
      const removed = next.calls.find(call => call.phase === 'remove'); assert.equal(removed.identity, OWNER);
      assert.deepEqual(clone(removed.paths), [image.path]); assert.equal((await next.record()).items.length, 0); encrypted(next);
    });
    await check('active upload is skipped and failed metadata lookup preserves the journal', async () => {
      const f = fixture(platform), image = await f.seed('post-media', false); const raw = encrypted(f);
      f.queue.markMediaUploadActive('post-media', image.path); await f.recovery.recoverPendingMediaUploads();
      assert.equal(f.calls.some(call => call.phase === 'table' || call.phase === 'remove'), false);
      f.queue.clearMediaUploadActive('post-media', image.path); f.state.fail = q => q.table === 'media_assets' ? Error('offline') : null;
      await f.recovery.recoverPendingMediaUploads(); assert.equal(f.memory.get(address()), raw); assert.equal(f.objects.size, 1);
    });
    await check('stale ciphertext snapshot during metadata reads prevents remote removal', async () => {
      const f = fixture(platform); await f.seed('post-media', false);
      const other = fixture(platform, { memory: new Map(f.memory), secrets: f.protection.secrets }); await other.track(item('post-media', 'newer.jpg'));
      const changed = encrypted(other); f.state.fail = q => { if (q.table === 'media_variants') f.memory.set(address(), changed); return null; };
      await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.memory.get(address()), changed);
      assert.equal(f.calls.some(call => call.phase === 'remove'), false); assert.equal(f.objects.size, 1);
    });
    await check('key failure prevents the upload pipeline from sending any object', async () => {
      const f = fixture(platform); f.protection.state.available = false; let persisted = false;
      await assert.rejects(f.sharedStorage.uploadMediaObjectSet({ ownerId: OWNER, bucket: 'post-media',
        objects: [{ path: item().path, blob: { type: 'image/jpeg', size: 4 } }], persist: async () => { persisted = true; } }));
      assert.equal(persisted, false); assert.equal(f.objects.size, 0); assert.equal(f.memory.size, 0); noRemoteActivity(f);
      assert.equal(f.queue.isMediaUploadActive('post-media', item().path), false);
    });
    await check('confirmed publication survives a key failure during local tracking cleanup', async () => {
      const f = fixture(platform); const result = await f.sharedStorage.uploadMediaObjectSet({ ownerId: OWNER, bucket: 'profile-photos',
        objects: [{ path: item().path, blob: { type: 'image/jpeg', size: 4 } }],
        persist: async () => { f.protection.state.available = false; return 'published'; } });
      assert.equal(result, 'published'); assert.equal(f.objects.size, 1); encrypted(f);
      assert.equal(f.calls.some(call => call.phase === 'remove'), false); f.protection.state.available = true;
      assert.equal((await f.record()).items.length, 1); assert.equal(f.queue.isMediaUploadActive('profile-photos', item().path), false);
    });
    await check('key failure after remote cleanup retains the encrypted journal for exact-path retry', async () => {
      const f = fixture(platform, { remove: () => { f.protection.state.available = false; } });
      const image = await f.seed('post-media', false), raw = encrypted(f);
      await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.objects.size, 0);
      assert.equal(f.memory.get(address()), raw); const removed = f.calls.filter(call => call.phase === 'remove');
      assert.equal(removed.length, 1); assert.deepEqual(clone(removed[0].paths), [image.path]);
      await assert.rejects(f.recovery.recoverPendingMediaUploads()); assert.equal(f.calls.filter(call => call.phase === 'remove').length, 1);
      const next = f.restart(); const result = await next.recovery.recoverPendingMediaUploads();
      assert.equal(result.recovered, 1); assert.equal((await next.record()).items.length, 0);
      assert.deepEqual(clone(next.calls.find(call => call.phase === 'remove').paths), [image.path]);
    });
    await check('lost cleanup acknowledgement cannot roll back a confirmed publication', async () => {
      let committed = false; const f = fixture(platform, { afterWrite: () => { if (committed) throw Error('lost acknowledgement'); } });
      const result = await f.sharedStorage.uploadMediaObjectSet({ ownerId: OWNER, bucket: 'post-media',
        objects: [{ path: item().path, blob: { type: 'image/jpeg', size: 4 } }], persist: async () => { committed = true; return 'published'; } });
      assert.equal(result, 'published'); assert.equal(f.objects.size, 1); assert.equal(f.calls.some(call => call.phase === 'remove'), false);
      assert.equal((await f.restart().record()).items.length, 0); encrypted(f);
    });
    await check('interrupted removal of one item preserves the other item on retry', async () => {
      let fail = false; const f = fixture(platform, { afterWrite: () => { if (fail) throw Error('lost acknowledgement'); } });
      const second = item('reports-media', 'second.jpg'); await f.track(); await f.track(second); fail = true;
      await assert.rejects(f.recovery.clearPendingMediaUpload(item().bucket, item().path)); const raw = encrypted(f);
      const next = f.restart(); assert.equal(await next.recovery.clearPendingMediaUpload(item().bucket, item().path), false);
      assert.equal(f.memory.get(address()), raw); assert.equal((await next.record()).items[0].path, second.path);
    });
  }
  await test('web keeps JSON and does not use native secure storage', async () => {
    const f = fixture('web', { navigator: { locks: { request: async (_name, _options, run) => run({}) } } });
    f.protection.state.hook = async () => { throw Error('native API called'); };
    await f.track(); assert.equal(JSON.parse(f.memory.get(address())).version, 2);
    await f.recovery.clearPendingMediaUpload(item().bucket, item().path);
    assert.equal(JSON.parse(f.memory.get(address())).items.length, 0); assert.equal(f.protection.state.calls.length, 0);
  });
  const output = { checkedAt: new Date().toISOString(), total: results.length, passed: results.filter(row => row.status === 'PASS').length,
    scope: 'Actual media/account/storage and encryption sources, Node AES-GCM, simulated native storage and transport; no live actions or physical acceptance', results };
  if (process.argv.includes('--save-evidence')) {
    const folder = 'docs/verification/b05-media-recovery-2026-10-03'; fs.mkdirSync(folder, { recursive: true });
    output.sources = ['rork-2026-main/expo/lib/media/mediaUploadRecovery.ts', 'rork-2026-main/expo/lib/media/mediaUploadRecoveryQueue.ts',
      'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/report-media-safety-check.cjs', 'scripts/media-recovery-encryption-check.cjs']
      .map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(folder + '/results.json', JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify(output, null, 2)); if (output.passed !== output.total) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
