const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { fixture, A, B, uuid } = require('./verification-recovery-behavior-check.cjs');
const P = 'https://fixture.invalid', Q = 'https://another-project.invalid';
const legacyKey = `kurdlove:verification-attempt:v1:${A}`;
const old = { version: 1, userId: A, requestId: uuid(91), mediaAssetId: uuid(92) };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

function journalFixture(options = {}) {
  const f = { memory: new Map(), operations: [], nextId: 0, hooks: new Map() };
  f.once = (operation, callback) => f.hooks.set(operation, callback);
  const run = async (operation, key, action) => {
    f.operations.push({ operation, key });
    const hook = f.hooks.get(operation);
    f.hooks.delete(operation);
    return hook ? hook(action, key) : action();
  };
  const storage = {
    getAllKeys: () => run('keys', '', () => [...f.memory.keys()]),
    getItem: key => run('get', key, () => f.memory.get(key) ?? null),
    setItem: (key, value) => run('set', key, () => f.memory.set(key, value)),
    removeItem: key => run('remove', key, () => f.memory.delete(key)),
  };
  f.protection = draftEncryptionFixture(storage, options.platform ?? 'web');
  f.runtime = (project = P) => loadSource('rork-2026-main/expo/lib/supabase/verificationAttempt.ts', {
    globals: { URL, Error, process: { env: { EXPO_PUBLIC_SUPABASE_URL: project } } },
    imports: {
      '@react-native-async-storage/async-storage': { default: storage },
      '@/lib/onboarding/draftEncryption': f.protection.reload(),
      'expo-crypto': { randomUUID: () => uuid(++f.nextId) },
    },
  });
  f.journal = f.runtime();
  return f;
}

function seedLegacy(f, stage) {
  f.memory.set(legacyKey, JSON.stringify(old));
  const path = `${A}/requests/${old.requestId}/selfie.jpg`;
  if (stage === 'object') f.objects.set(path, { type: 'image/jpeg', size: 1024 });
  if (stage === 'asset') {
    f.objects.set(path, { type: 'image/jpeg', size: 1024 });
    f.tables.media_assets.push({ id: old.mediaAssetId, owner_id: A, bucket: 'verification-media',
      storage_path: path, mime_type: 'image/jpeg', byte_size: 1024, deleted_at: null });
  }
  if (stage === 'request') f.tables.profile_verifications.push({ id: old.requestId,
    user_id: A, selfie_media_asset_id: old.mediaAssetId, status: 'pending', submitted_at: '2026-09-12T12:00:00Z' });
}

async function main() {
  const results = [];
  const test = async (name, callback) => {
    try { await callback(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); }
  };
  await test('Same account in different projects has independent IDs and cleanup', async () => {
    const f = journalFixture(), other = f.runtime(Q);
    const a = await f.journal.createVerificationAttempt(A), b = await other.createVerificationAttempt(A);
    assert.notEqual(a.requestId, b.requestId);
    assert.equal(f.memory.size, 2);
    assert.equal((await f.runtime(P).readVerificationAttempt(A)).requestId, a.requestId);
    await f.journal.clearVerificationAttempt(a);
    assert.equal((await other.readVerificationAttempt(A)).requestId, b.requestId);
    assert.equal(f.memory.size, 1);
  });
  await test('Canonical URL and trailing slash share the same project', async () => {
    const f = journalFixture();
    const a = await f.journal.createVerificationAttempt(A);
    assert.equal((await f.runtime(' HTTPS://FIXTURE.INVALID:443/ ').readVerificationAttempt(A)).requestId, a.requestId);
  });
  await test('Other accounts never read or clear the initiating account journal', async () => {
    const f = journalFixture();
    const a = await f.journal.createVerificationAttempt(A), b = await f.journal.createVerificationAttempt(B);
    await f.journal.clearVerificationAttempt(b);
    assert.equal((await f.journal.readVerificationAttempt(A)).requestId, a.requestId);
  });
  for (const project of ['', 'invalid', 'file:///tmp', 'https://name:password@fixture.invalid',
    'https://fixture.invalid/another-project', 'https://fixture.invalid?project=other', 'https://fixture.invalid#other']) {
    await test(`Invalid project is rejected before storage: ${project || '(empty)'}`, async () => {
      const f = journalFixture();
      await assert.rejects(() => f.runtime(project).createVerificationAttempt(A), /restore/);
      assert.equal(f.operations.length + f.nextId, 0);
    });
  }
  for (const user of ['', 'not-a-uuid', null]) {
    await test(`Invalid account is rejected before storage: ${user}`, async () => {
      const f = journalFixture();
      await assert.rejects(() => f.journal.createVerificationAttempt(user), /restore/);
      assert.equal(f.operations.length + f.nextId, 0);
    });
  }
  await test('Concurrent creation reuses the saved identity within one runtime', async () => {
    const f = journalFixture();
    const attempts = await Promise.all(Array.from({ length: 8 }, () => f.journal.createVerificationAttempt(A)));
    assert.equal(new Set(attempts.map(row => row.requestId)).size, 1);
    assert.equal(f.nextId, 2);
    assert.equal(f.operations.filter(row => row.operation === 'set').length, 1);
  });
  await test('A failed operation releases the queue for a safe retry', async () => {
    const f = journalFixture(); f.once('get', () => { throw new Error('offline disk'); });
    await assert.rejects(() => f.journal.createVerificationAttempt(A));
    const attempt = await f.journal.createVerificationAttempt(A);
    assert.equal((await f.journal.readVerificationAttempt(A)).requestId, attempt.requestId);
  });
  await test('A lost journal write response resumes the committed identity after restart', async () => {
    const f = journalFixture(); f.once('set', action => { action(); throw new Error('lost response'); });
    await assert.rejects(() => f.journal.createVerificationAttempt(A));
    const persisted = JSON.parse([...f.memory.values()][0]);
    assert.equal((await f.runtime().createVerificationAttempt(A)).requestId, persisted.requestId);
    assert.equal(f.nextId, 2);
  });
  await test('Clear must match both request and media identity', async () => {
    const f = journalFixture(), a = await f.journal.createVerificationAttempt(A);
    await f.journal.clearVerificationAttempt({ ...a, mediaAssetId: uuid(99) });
    await f.journal.clearVerificationAttempt({ ...a, requestId: uuid(99) });
    assert.equal(f.memory.size, 1);
    await assert.rejects(() => f.runtime(Q).clearVerificationAttempt(a), /restore/);
    assert.equal(f.memory.size, 1);
  });
  await test('Delayed clear snapshots its caller input', async () => {
    const f = journalFixture(), a = await f.journal.createVerificationAttempt(A), input = { ...a };
    const done = f.journal.clearVerificationAttempt(input);
    input.requestId = uuid(99);
    await done;
    assert.equal(f.memory.size, 0);
  });
  for (const value of ['', '{broken', 'null', '[]', JSON.stringify({ version: 1, ...old }),
    JSON.stringify({ ...old, version: 2, project: Q }), JSON.stringify({ ...old, version: 2, project: P, userId: B }),
    JSON.stringify({ ...old, version: 2, project: P, legacy: false }),
    JSON.stringify({ ...old, version: 2, project: P, mediaAssetId: '' })]) {
    await test(`Corrupt or mismatched scoped journal is preserved: ${value}`, async () => {
      const f = journalFixture(), key = f.journal.verificationAttemptScope(A);
      f.memory.set(key, value);
      await assert.rejects(() => f.journal.createVerificationAttempt(A), /restore/);
      assert.equal(f.memory.get(key), value);
      assert.equal(f.nextId, 0);
    });
  }
  for (const resolver of [undefined, async () => false, async () => 'true', async () => { throw new Error('offline'); }]) {
    await test(`Legacy requires positive project proof: ${String(resolver)}`, async () => {
      const f = journalFixture(); f.memory.set(legacyKey, JSON.stringify(old));
      await assert.rejects(() => f.journal.readVerificationAttempt(A, resolver));
      await assert.rejects(() => f.journal.createVerificationAttempt(A));
      assert.equal(f.memory.size, 1);
      assert.equal(f.nextId, 0);
      assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
    });
  }
  await test('Proven legacy migration preserves IDs and clears old key before scoped key', async () => {
    const f = journalFixture(); f.memory.set(legacyKey, JSON.stringify(old));
    const a = await f.journal.readVerificationAttempt(A, async input => {
      assert.ok(Object.isFrozen(input)); return true;
    });
    assert.equal(a.requestId, old.requestId);
    assert.equal(a.mediaAssetId, old.mediaAssetId);
    assert.equal(a.legacy, true);
    assert.equal(f.memory.size, 2);
    await f.runtime().clearVerificationAttempt(a);
    assert.deepEqual(f.operations.filter(row => row.operation === 'remove').map(row => row.key),
      [legacyKey, f.journal.verificationAttemptScope(A)]);
    assert.equal(f.memory.size, 0);
    assert.equal(f.nextId, 0);
  });
  for (const committed of [false, true]) {
    await test(`Migration write ${committed ? 'lost response' : 'rejection'} retains legacy identity`, async () => {
      const f = journalFixture(); f.memory.set(legacyKey, JSON.stringify(old));
      f.once('set', action => { if (committed) action(); throw new Error('disk'); });
      await assert.rejects(() => f.journal.readVerificationAttempt(A, async () => true));
      assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
      const resumed = await f.runtime().readVerificationAttempt(A, async () => true);
      assert.equal(resumed.requestId, old.requestId);
      await f.journal.clearVerificationAttempt(resumed);
      assert.equal(f.memory.size, 0);
    });
    await test(`Legacy cleanup ${committed ? 'lost response' : 'rejection'} retains scoped recovery`, async () => {
      const f = journalFixture(); f.memory.set(legacyKey, JSON.stringify(old));
      const a = await f.journal.readVerificationAttempt(A, async () => true);
      f.once('remove', action => { if (committed) action(); throw new Error('disk'); });
      await assert.rejects(() => f.journal.clearVerificationAttempt(a));
      assert.ok(f.memory.has(f.journal.verificationAttemptScope(A)));
      const resumed = f.runtime();
      await resumed.clearVerificationAttempt(await resumed.readVerificationAttempt(A));
      assert.equal(f.memory.size, 0);
    });
  }
  await test('Changed legacy input during project proof is preserved, never migrated', async () => {
    const f = journalFixture(), gate = deferred(), reached = deferred();
    f.memory.set(legacyKey, JSON.stringify(old));
    const pending = f.journal.readVerificationAttempt(A, async () => { reached.resolve(); await gate.promise; return true; });
    await reached.promise;
    const replacement = JSON.stringify({ ...old, requestId: uuid(99) });
    f.memory.set(legacyKey, replacement); gate.resolve();
    await assert.rejects(() => pending, /restore/);
    assert.equal(f.memory.size, 1);
    assert.equal(f.memory.get(legacyKey), replacement);
  });
  await test('Cleanup preserves a changed legacy record instead of removing an unrelated attempt', async () => {
    const f = journalFixture(); f.memory.set(legacyKey, JSON.stringify(old));
    const a = await f.journal.readVerificationAttempt(A, async () => true);
    const replacement = JSON.stringify({ ...old, mediaAssetId: uuid(99) });
    f.memory.set(legacyKey, replacement);
    await assert.rejects(() => f.journal.clearVerificationAttempt(a), /restore/);
    assert.equal(f.memory.size, 2);
    assert.equal(f.memory.get(legacyKey), replacement);
  });
  for (const stage of ['object', 'asset', 'request']) {
    await test(`Real verification flow positively reconciles legacy ${stage} without a new identity`, async () => {
      const f = fixture(); seedLegacy(f, stage);
      assert.equal((await f.api.fetchVerificationResumeState(A)).canResume, true);
      const result = await f.newRuntime().submitSupabaseProfileVerification(A);
      assert.equal(result.id, old.requestId);
      assert.equal(f.tables.profile_verifications.length, 1);
      assert.equal(f.tables.profile_verifications[0].selfie_media_asset_id, old.mediaAssetId);
      assert.equal(f.nextId + f.reads + f.memory.size, 0);
      assert.equal(f.calls.filter(row => row.stage === 'storage:upload').length, 0);
      assert.equal(f.listeners.size, 0);
    });
  }
  for (const stage of ['profile_verifications:read', 'media_assets:read', 'storage:list']) {
    await test(`Offline legacy ${stage} does not migrate or submit`, async () => {
      const f = fixture(); seedLegacy(f);
      f.once(stage, () => ({ error: new Error('private provider detail') }));
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'),
        error => !error.message.includes('private provider detail'));
      assert.equal(f.memory.size, 1);
      assert.equal(f.nextId + f.reads, 0);
      assert.equal(f.listeners.size, 0);
    });
    await test(`Account switch during legacy ${stage} leaves the old journal unchanged`, async () => {
      const f = fixture(); seedLegacy(f, 'object');
      f.once(stage, action => { const result = action(); f.switchUser(B); return result; });
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Not signed in/);
      assert.equal(f.memory.size, 1);
      assert.equal(f.nextId + f.reads, 0);
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('Unproven legacy absence blocks replacement, including a fresh selfie', async () => {
    const f = fixture(); seedLegacy(f);
    const state = await f.api.fetchVerificationResumeState(A);
    assert.equal(state.canResume, false);
    assert.equal(state.needsHelp, true);
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /restore/);
    assert.equal(f.memory.size, 1);
    assert.equal(f.nextId + f.reads + f.objects.size, 0);
    assert.equal(f.tables.profile_verifications.length + f.tables.media_assets.length, 0);
  });
  for (const stage of ['profile_verifications:read', 'media_assets:read', 'storage:list']) {
    await test(`Resume lookup failure remains retryable, not unproven: ${stage}`, async () => {
      const f = fixture(); seedLegacy(f);
      f.once(stage, () => ({ error: new Error('offline') }));
      await assert.rejects(() => f.api.fetchVerificationResumeState(A));
      assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
      assert.equal(f.listeners.size, 0);
    });
    await test(`Resume help cannot leak across account switch: ${stage}`, async () => {
      const f = fixture(); seedLegacy(f);
      f.once(stage, action => { const result = action(); f.switchUser(B); return result; });
      await assert.rejects(() => f.api.fetchVerificationResumeState(A), /Not signed in/);
      assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('Help retry recovers once matching project evidence becomes available', async () => {
    const f = fixture(); seedLegacy(f);
    assert.equal((await f.api.fetchVerificationResumeState(A)).needsHelp, true);
    seedLegacy(f, 'object');
    const state = await f.api.fetchVerificationResumeState(A);
    assert.equal(state.canResume, true);
    assert.notEqual(state.needsHelp, true);
    const result = await f.api.submitSupabaseProfileVerification(A);
    assert.equal(result.id, old.requestId);
    assert.equal(f.nextId + f.reads + f.memory.size, 0);
  });
  await test('Help survives restart without creating a replacement identity', async () => {
    const f = fixture(); seedLegacy(f);
    await f.api.fetchVerificationResumeState(A);
    const state = await f.newRuntime().fetchVerificationResumeState(A);
    assert.equal(state.needsHelp, true);
    assert.equal(state.canResume, false);
    assert.equal(f.nextId + f.reads, 0);
    assert.deepEqual([...f.memory.entries()], [[legacyKey, JSON.stringify(old)]]);
    assert.deepEqual(Object.keys(state).sort(), ['canResume', 'needsHelp']);
  });
  await test('Malformed journal offers distinct unreadable help, not a legacy absence claim', async () => {
    const f = fixture(); f.memory.set(legacyKey, '{broken');
    const state = await f.api.fetchVerificationResumeState(A);
    assert.equal(state.needsHelp, true); assert.equal(state.canResume, false); assert.equal(state.helpReason, 'unreadable');
    assert.equal(f.memory.get(legacyKey), '{broken');
  });
  for (const kind of ['json', 'version', 'owner', 'project', 'marker']) await test(`Invalid scoped ${kind} preserves data and blocks replacement selfie`, async () => {
    const f = fixture(), key = f.journal.verificationAttemptScope(A);
    const record = { version: 2, project: P, userId: A, requestId: uuid(91), mediaAssetId: uuid(92) };
    if (kind === 'version') record.version = 9;
    if (kind === 'owner') record.userId = B;
    if (kind === 'project') record.project = Q;
    f.memory.set(key, kind === 'json' ? '{private invalid' : JSON.stringify(record));
    if (kind === 'marker') f.memory.set(key.replace('verification-attempt:v2:', 'verification-deletion:v1:'), '{invalid');
    const before = [...f.memory];
    const result = await f.api.fetchVerificationResumeState(A);
    assert.equal(result.needsHelp, true); assert.equal(result.canResume, false); assert.equal(result.helpReason, 'unreadable');
    assert.deepEqual(Object.keys(result).sort(), ['canResume', 'helpReason', 'needsHelp']);
    await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'file:///new-selfie.jpg'), /restore/);
    assert.deepEqual([...f.memory], before); assert.equal(f.nextId + f.reads, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Unreadable help survives restart without writing or allocating identity', async () => {
    const f = fixture(); f.memory.set(f.journal.verificationAttemptScope(A), '{broken');
    const result = await f.newRuntime().fetchVerificationResumeState(A);
    assert.equal(result.helpReason, 'unreadable'); assert.equal(f.nextId + f.reads, 0); assert.equal(f.memory.size, 1);
  });
  await test('Unreadable help is not returned after an account departure during storage read', async () => {
    const f = fixture(); f.memory.set(legacyKey, '{broken');
    const get = f.memory.get.bind(f.memory);
    f.memory.get = key => { if (key === legacyKey) f.switchUser(B); return get(key); };
    await assert.rejects(() => f.api.fetchVerificationResumeState(A), /Not signed in/); assert.equal(f.listeners.size, 0);
  });
  await test('Temporary local read error remains retryable, not an unreadable help diagnosis', async () => {
    const f = fixture(), get = f.memory.get.bind(f.memory);
    f.memory.get = () => { throw new Error('device temporarily unavailable'); };
    await assert.rejects(() => f.api.fetchVerificationResumeState(A), /temporarily unavailable/);
    f.memory.get = get; assert.equal((await f.api.fetchVerificationResumeState(A)).canResume, false); assert.equal(f.listeners.size, 0);
  });
  await test('Changed legacy snapshot is not presented as a checked help outcome', async () => {
    const f = fixture(); seedLegacy(f);
    const replacement = JSON.stringify({ ...old, requestId: uuid(99) });
    f.once('storage:list', action => { f.memory.set(legacyKey, replacement); return action(); });
    await assert.rejects(() => f.api.fetchVerificationResumeState(A), /restore/);
    assert.equal(f.memory.get(legacyKey), replacement);
  });
  await test('Retirement during proof is not presented as help for an active account', async () => {
    const f = fixture(); seedLegacy(f);
    f.once('storage:list', action => {
      void f.journal.captureVerificationRecoveryDeletion(A)().catch(() => {});
      return action();
    });
    await assert.rejects(() => f.api.fetchVerificationResumeState(A), /restore/);
  });
  for (const mismatch of ['request asset', 'request owner', 'asset path', 'asset bucket', 'asset owner']) {
    await test(`Mismatched legacy evidence blocks fallback: ${mismatch}`, async () => {
      const f = fixture(); seedLegacy(f, 'object');
      if (mismatch.startsWith('request')) {
        f.once('profile_verifications:read', () => ({ data: { id: old.requestId,
          user_id: mismatch === 'request owner' ? B : A,
          selfie_media_asset_id: mismatch === 'request asset' ? uuid(99) : old.mediaAssetId }, error: null }));
      } else {
        f.once('media_assets:read', () => ({ data: { id: old.mediaAssetId,
          owner_id: mismatch === 'asset owner' ? B : A,
          bucket: mismatch === 'asset bucket' ? 'profile-photos' : 'verification-media',
          storage_path: mismatch === 'asset path' ? 'wrong-path' : `${A}/requests/${old.requestId}/selfie.jpg` }, error: null }));
      }
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A), /restore/);
      assert.equal(f.memory.size, 1);
      assert.equal(f.calls.filter(row => row.stage === 'storage:list').length, 0);
    });
  }
  const failed = results.filter(row => row.status === 'FAIL').length;
  console.log(JSON.stringify({ passed: results.length - failed, failed,
    scope: 'Actual-source, isolated storage and transport fixtures; not live RLS, multi-runtime locking or physical-device acceptance.', results }, null, 2));
  if (failed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { journalFixture, P, Q, legacyKey, old, seedLegacy };
