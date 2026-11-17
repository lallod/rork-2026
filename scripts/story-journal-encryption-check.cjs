const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { fixture, A, B, IMAGE } = require('./story-publication-journal-check.cjs');
const { fixture: uploadFixture } = require('./story-upload-recovery-check.cjs');

const MAX = 512000;
const ROOT = 'kurdlove:story-publication:v1:';
const PROJECT = 'https://staging.example.test';
const address = (request, owner = A, project = PROJECT) => `${ROOT}${encodeURIComponent(project)}:${owner}:${request}`;
const keyAddress = key => 'kurdlove.private-draft.v1.' + createHash('sha256').update(key).digest('hex');
const marker = (owner = A) => `kurdlove:story-deletion:v1:${encodeURIComponent(PROJECT)}:${owner}`;
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
const results = [];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const snapshot = f => [...f.storage];
const canonical = value => JSON.parse(JSON.stringify(value));
const plain = (version = 2, fields = {}) => ({ version, userId: A, requestId: randomUUID(), mediaAssetId: IMAGE, createdAt: Date.now() - 1000, ...fields });
function seed(f, record = plain()) {
  const raw = JSON.stringify(record), key = address(record.requestId);
  f.storage.set(key, raw);
  return { key, raw, record };
}
const decode = (f, key) => f.protection.api.readDraftRecord(key, f.storage.get(key), MAX);
function encrypted(raw) { assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft'); assert.doesNotMatch(raw, /createdAt|mediaAssetId|userId|requestId/); }
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    for (const version of [1, 2]) {
      await check(`version ${version} encrypts new records and restores immutable identity after restart`, async () => {
        const f = fixture({ platform }), j = f.journal(), request = randomUUID();
        const record = await j.retainStoryPublication(A, request, IMAGE, version), raw = f.storage.get(address(request));
        encrypted(raw); assert.deepEqual(JSON.parse(await decode(f, address(request))), canonical(record));
        const next = f.journal(); assert.deepEqual(canonical((await next.readStoryRecovery(A))[0].record), canonical(record));
        assert.deepEqual(canonical(await next.retainStoryPublication(A, request, IMAGE, version)), canonical(record));
        await next.requireStoryPublication(record); assert.equal(f.storage.get(address(request)), raw);
        assert.equal(f.protection.secrets.size, 1); assert.equal(f.calls.length, 0);
      });
      await check(`version ${version} migration preserves exact legacy bytes and unknown Unicode fields`, async () => {
        const f = fixture({ platform }), record = plain(version, { future: '\u0626\u06d5\u0633\u0644\u06ce\u0645\u0627\u0646\u06cc' });
        const key = address(record.requestId), raw = JSON.stringify(record, null, 2); f.storage.set(key, raw);
        const [entry] = await f.journal().readStoryRecovery(A); encrypted(f.storage.get(key));
        assert.equal(await decode(f, key), raw); assert.equal(entry.record.createdAt, record.createdAt);
        assert.equal(entry.observedDigest, undefined); assert.equal(f.calls.length, 0);
      });
    }
    for (const operation of ['retain', 'require']) await check(`${operation} protects a proven legacy record without changing identity`, async () => {
      const f = fixture({ platform }), saved = seed(f), j = f.journal();
      if (operation === 'retain') await j.retainStoryPublication(A, saved.record.requestId, IMAGE, 2);
      else await j.requireStoryPublication(saved.record);
      encrypted(f.storage.get(saved.key)); assert.equal(await decode(f, saved.key), saved.raw);
    });
    for (const field of ['version', 'mediaAssetId']) await check(`conflicting ${field} retains exact legacy data without migration`, async () => {
      const f = fixture({ platform }), saved = seed(f);
      await assert.rejects(f.journal().retainStoryPublication(A, saved.record.requestId, field === 'mediaAssetId' ? B : IMAGE, field === 'version' ? 1 : 2));
      assert.equal(f.storage.get(saved.key), saved.raw); assert.equal(f.protection.secrets.size, 0);
    });
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
      for (const legacy of [false, true]) await check(`${phase} failure preserves ${legacy ? 'legacy bytes' : 'empty address'} without a remote action`, async () => {
        const f = fixture({ platform }), saved = legacy ? seed(f) : { record: plain(), key: null };
        f.protection.state.hook = async name => { if (name === phase) throw Error('key interrupted'); };
        const before = snapshot(f);
        await assert.rejects(f.journal().retainStoryPublication(A, saved.record.requestId, IMAGE, 2), /Could not restore story/);
        assert.deepEqual(snapshot(f), before); assert.equal(f.calls.length, 0);
      });
    }
    await check('lost secure-key acknowledgement is verified before the first encrypted write', async () => {
      const f = fixture({ platform }); f.protection.state.hook = async name => { if (name === 'key-written') throw Error('lost'); };
      await f.journal().retainStoryPublication(A, A, IMAGE, 2); encrypted(f.storage.get(address(A)));
      assert.equal(f.protection.secrets.size, 1);
    });
    for (const damage of ['unavailable', 'missing-key', 'invalid-key', 'wrong-key', 'tamper', 'truncated', 'version']) await check(`${damage} cannot become a removable malformed entry or overwrite authority`, async () => {
      const f = fixture({ platform }), j = f.journal(); await j.retainStoryPublication(A, A, IMAGE, 2);
      const [entry] = await j.readStoryRecovery(A), key = address(A), secret = keyAddress(key);
      if (damage === 'unavailable') f.protection.state.available = false;
      if (damage === 'missing-key') f.protection.secrets.delete(secret);
      if (damage === 'invalid-key') f.protection.secrets.set(secret, 'broken');
      if (damage === 'wrong-key') f.protection.secrets.set(secret, 'ab'.repeat(32));
      if (damage === 'tamper') { const row = JSON.parse(f.storage.get(key)); const bytes = Buffer.from(row.combined, 'base64'); bytes[20] ^= 1; row.combined = bytes.toString('base64'); f.storage.set(key, JSON.stringify(row)); }
      if (damage === 'truncated') f.storage.set(key, f.storage.get(key).slice(0, -9));
      if (damage === 'version') { const row = JSON.parse(f.storage.get(key)); row.version = 8; f.storage.set(key, JSON.stringify(row)); }
      const before = snapshot(f);
      await assert.rejects(j.readStoryRecovery(A));
      await assert.rejects(j.retainStoryPublication(A, A, IMAGE, 2));
      await assert.rejects(j.requireStoryPublication(entry.record));
      await assert.rejects(j.removeStoryRecoveryEntry(A, entry));
      const observedDigest = createHash('sha256').update(JSON.stringify([key, f.storage.get(key)])).digest('hex');
      await assert.rejects(j.removeStoryRecoveryEntry(A, { key, record: null, observedDigest }));
      assert.deepEqual(snapshot(f), before); assert.equal(f.calls.length, 0);
    });
    for (const target of ['owner', 'project', 'request']) await check(`${target} transplant fails authentication even with a copied key`, async () => {
      const f = fixture({ platform }); await f.journal().retainStoryPublication(A, A, IMAGE, 2);
      const source = address(A), otherProject = target === 'project' ? 'https://other.test' : PROJECT;
      const otherOwner = target === 'owner' ? B : A, request = target === 'request' ? B : A;
      const dest = address(request, otherOwner, otherProject);
      f.storage.set(dest, f.storage.get(source)); f.protection.secrets.set(keyAddress(dest), f.protection.secrets.get(keyAddress(source)));
      f.env.EXPO_PUBLIC_SUPABASE_URL = otherProject; const before = snapshot(f);
      await assert.rejects(f.journal().readStoryRecovery(otherOwner)); assert.deepEqual(snapshot(f), before);
    });
    await check('malformed legacy bytes retain the explicit digest-bound removal contract without creating a key', async () => {
      const f = fixture({ platform }), key = address(A), raw = '{private unknown'; f.storage.set(key, raw);
      const j = f.journal(), [entry] = await j.readStoryRecovery(A);
      assert.equal(entry.record, null); assert.doesNotMatch(JSON.stringify(entry), /private unknown/);
      assert.equal(f.protection.secrets.size, 0); await j.removeStoryRecoveryEntry(A, entry); assert.equal(f.storage.size, 0);
    });
    await check('authenticated but malformed payload may be explicitly removed only while still decryptable', async () => {
      const f = fixture({ platform }), key = address(A);
      await f.protection.api.writeDraftRecord(key, null, JSON.stringify({ private: 'old unknown' }), MAX, () => {});
      const j = f.journal(), [entry] = await j.readStoryRecovery(A), raw = f.storage.get(key), secret = f.protection.secrets.get(keyAddress(key));
      assert.equal(entry.record, null); assert.doesNotMatch(JSON.stringify(entry), /old unknown/);
      f.protection.secrets.delete(keyAddress(key)); await assert.rejects(j.removeStoryRecoveryEntry(A, entry)); assert.equal(f.storage.get(key), raw);
      f.protection.secrets.set(keyAddress(key), secret); await j.removeStoryRecoveryEntry(A, entry); assert.equal(f.storage.has(key), false);
    });
    await check('old malformed consent cannot remove repaired valid ciphertext at the same address', async () => {
      const f = fixture({ platform }), key = address(A); f.storage.set(key, '{old'); const j = f.journal(), [entry] = await j.readStoryRecovery(A);
      const valid = plain(2, { requestId: A }); await f.protection.api.writeDraftRecord(key, '{old', JSON.stringify(valid), MAX, () => {});
      const raw = f.storage.get(key); await assert.rejects(j.removeStoryRecoveryEntry(A, entry)); assert.equal(f.storage.get(key), raw);
    });
    await check('unproven/foreign/unknown-address rows are neither opened nor encrypted', async () => {
      const f = fixture({ platform });
      for (const key of ['kurdlove:story-publication:v1:' + A, address(A, B), address(A, A, 'https://other.test'), address(A) + ':extra']) f.storage.set(key, '{private');
      const before = snapshot(f); assert.equal((await f.journal().readStoryRecovery(A)).length, 0);
      assert.deepEqual(snapshot(f), before); assert.equal(f.protection.state.calls.length, 0);
    });
    for (const phase of ['encrypt', 'decrypt']) await check(`project departure during ${phase} cannot return or commit a story record`, async () => {
      const f = fixture({ platform }), saved = seed(f); if (phase === 'decrypt') await f.journal().readStoryRecovery(A);
      const before = snapshot(f); f.protection.state.hook = async name => { if (name === phase) f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://other.test'; };
      await assert.rejects(f.journal().readStoryRecovery(A)); assert.deepEqual(snapshot(f), before); assert.equal(f.calls.length, 0);
      assert.ok(f.storage.has(saved.key));
    });
    await check('concurrent replacement during migration is retained, never blindly overwritten', async () => {
      const f = fixture({ platform }), saved = seed(f);
      f.protection.state.hook = async phase => { if (phase === 'encrypt') f.storage.set(saved.key, '{newer'); };
      await assert.rejects(f.journal().readStoryRecovery(A)); assert.equal(f.storage.get(saved.key), '{newer');
    });
    await check('replacement during decryption blocks both require and explicit removal', async () => {
      for (const action of ['require', 'remove']) {
        const f = fixture({ platform }), j = f.journal(); const record = await j.retainStoryPublication(A, A, IMAGE, 2);
        f.protection.state.hook = async phase => { if (phase === 'decrypt') f.storage.set(address(A), '{replacement'); };
        await assert.rejects(action === 'require' ? j.requireStoryPublication(record) : j.clearStoryPublication(record));
        assert.equal(f.storage.get(address(A)), '{replacement');
      }
    });
    for (const phase of ['set', 'set-ack']) await check(`migration ${phase} failure preserves readable identity and retry never refreshes the timestamp`, async () => {
      const f = fixture({ platform }), saved = seed(f); f.state.hook = async name => { if (name === phase) throw Error('lost write'); };
      await assert.rejects(f.journal().readStoryRecovery(A));
      if (phase === 'set') assert.equal(f.storage.get(saved.key), saved.raw); else encrypted(f.storage.get(saved.key));
      f.state.hook = async () => {}; const [entry] = await f.journal().readStoryRecovery(A);
      assert.equal(entry.record.createdAt, saved.record.createdAt); assert.equal(await decode(f, saved.key), saved.raw);
    });
    await check('corrupted write acknowledgement never reports durable success', async () => {
      const f = fixture({ platform }); f.state.hook = async (phase, key) => { if (phase === 'set-ack') f.storage.set(key, '{corrupt'); };
      await assert.rejects(f.journal().retainStoryPublication(A, A, IMAGE, 2)); assert.equal(f.storage.get(address(A)), '{corrupt');
    });
    await check('large Unicode legacy record uses decoded bounds instead of ciphertext bounds', async () => {
      const f = fixture({ platform }), saved = seed(f, plain(2, { extension: '\u0626'.repeat(210000) }));
      assert.ok(saved.raw.length < MAX); await f.journal().readStoryRecovery(A);
      assert.ok(f.storage.get(saved.key).length > MAX); assert.equal(await decode(f, saved.key), saved.raw);
      assert.equal((await f.journal().readStoryRecovery(A))[0].record.requestId, saved.record.requestId);
    });
    await check('oversized plaintext is preserved as unreadable rather than migrated or truncated', async () => {
      const f = fixture({ platform }), saved = seed(f, plain(2, { extension: 'x'.repeat(MAX) }));
      const [entry] = await f.journal().readStoryRecovery(A); assert.equal(entry.record, null);
      assert.equal(f.storage.get(saved.key), saved.raw); assert.equal(f.protection.secrets.size, 0);
      await assert.rejects(f.journal().retainStoryPublication(A, saved.record.requestId, IMAGE, 2));
    });
    for (const mode of ['same-runtime', 'other-runtime']) await check(`${mode} account deletion wins an encryption-in-progress migration`, async () => {
      const f = fixture({ platform }), saved = seed(f), writer = f.journal(), cleaner = mode === 'same-runtime' ? writer : f.journal();
      let deleting;
      f.protection.state.hook = async phase => { if (phase === 'encrypt') { f.protection.state.hook = async () => {}; deleting = cleaner.captureStoryRecoveryDeletion(A)(); if (mode === 'other-runtime') await deleting; } };
      assert.equal((await writer.readStoryRecovery(A)).length, 0); await deleting;
      assert.equal(f.storage.get(marker()), deleted); assert.equal(f.storage.has(saved.key), false);
      assert.equal((await f.journal().readStoryRecovery(A)).length, 0);
    });
    await check('late ciphertext behind a cross-runtime deletion marker remains blocked and maintenance erases it', async () => {
      const f = fixture({ platform }), writer = f.journal(), cleaner = f.journal(); let first = true;
      f.state.hook = async (phase, key) => { if (phase === 'set' && key === address(A) && first) { first = false; await cleaner.captureStoryRecoveryDeletion(A)(); } };
      await assert.rejects(writer.retainStoryPublication(A, A, IMAGE, 2));
      assert.equal((await f.journal().readStoryRecovery(A)).length, 0); assert.equal(f.storage.get(marker()), deleted);
      await f.journal().retryStoryRecoveryDeletions(); assert.equal(f.storage.has(address(A)), false);
    });
    await check('accepted account cleanup does not require keys and retains foreign/unknown data', async () => {
      const f = fixture({ platform }), j = f.journal(); await j.retainStoryPublication(A, A, IMAGE, 2); await j.retainStoryPublication(B, B, IMAGE, 2);
      const foreign = f.storage.get(address(B, B)); f.storage.set(address(A) + ':unknown', '{unknown'); f.protection.state.available = false;
      await j.captureStoryRecoveryDeletion(A)(); assert.equal(f.storage.has(address(A)), false); assert.equal(f.storage.get(address(B, B)), foreign);
      assert.equal(f.storage.get(address(A) + ':unknown'), '{unknown'); assert.equal(f.storage.get(marker()), deleted);
    });
    await check('malformed deletion decision blocks access and cannot erase encrypted data', async () => {
      const f = fixture({ platform }), j = f.journal(); await j.retainStoryPublication(A, A, IMAGE, 2); f.storage.set(marker(), '{bad'); const before = snapshot(f);
      await assert.rejects(j.readStoryRecovery(A)); await assert.rejects(j.retainStoryPublication(A, A, IMAGE, 2));
      assert.equal(await j.retryStoryRecoveryDeletions(), false); assert.deepEqual(snapshot(f), before);
    });
    await check('failed explicit clear keeps ciphertext and retries without touching other attempts', async () => {
      const f = fixture({ platform }), j = f.journal(); const record = await j.retainStoryPublication(A, A, IMAGE, 2); await j.retainStoryPublication(A, B, IMAGE, 2);
      const before = snapshot(f); f.state.hook = async phase => { if (phase === 'remove') throw Error('disk'); };
      await assert.rejects(j.clearStoryPublication(record)); assert.deepEqual(snapshot(f), before);
      f.state.hook = async () => {}; await f.journal().clearStoryPublication(record); assert.equal(f.storage.size, 1); assert.ok(f.storage.has(address(B)));
    });
    for (const phase of ['file-ack', 'metadata-ack', 'story-ack']) await check(`full upload restart after uncertain ${phase} retains one request, file, asset and story`, async () => {
      const f = uploadFixture({ platform }), c = f.client(), attempt = c.fresh(); let interrupted = false;
      f.state.hook = async name => { if (name === phase) { interrupted = true; throw Error('lost response'); } if (interrupted && ['file-list', 'asset-read', 'story-read'].includes(name)) throw Error('offline'); };
      await assert.rejects(c.run(attempt)); assert.equal(f.count('navigate'), 0); assert.equal(f.local.size, 1); encrypted([...f.local.values()][0]);
      f.state.hook = async () => {}; const next = f.client(), [entry] = await next.journal.readStoryRecovery(A);
      assert.equal(entry.record.requestId, attempt.requestId); await next.run(next.api.restoreDirectStoryAttempt(entry.record));
      assert.equal(f.objects.size, 1); assert.equal(f.assets.size, 1); assert.equal(f.stories.size, 1);
      assert.equal(f.count('file-before'), 1); assert.equal(f.count('metadata-before'), 1); assert.equal(f.count('story-before'), 1); assert.equal(f.local.size, 0);
    });
    await check('key failure stops a fresh upload before reading or writing remote data', async () => {
      const f = uploadFixture({ platform }), c = f.client(); f.protection.state.available = false;
      await assert.rejects(c.run(c.fresh()));
      assert.equal(f.objects.size + f.assets.size + f.stories.size, 0);
      assert.ok(!f.calls.some(x => ['decode', 'file-list', 'story-read', 'asset-read', 'navigate'].includes(x)));
    });
    await check('lost journal acknowledgement preserves identity; cold restart requires the photo and warm retry uploads once', async () => {
      const f = uploadFixture({ platform }), c = f.client(), attempt = c.fresh();
      f.state.hook = async name => { if (name === 'journal-ack') throw Error('lost'); };
      await assert.rejects(c.run(attempt)); assert.equal(f.objects.size, 0); const raw = [...f.local.values()][0]; encrypted(raw);
      f.state.hook = async () => {}; const next = f.client(), [entry] = await next.journal.readStoryRecovery(A);
      await assert.rejects(next.run(next.api.restoreDirectStoryAttempt(entry.record)), /Story photo needs to be chosen again/);
      assert.equal(f.objects.size, 0); assert.equal(f.stories.size, 0);
      await c.run(attempt); assert.equal(f.objects.size, 1); assert.equal(f.stories.size, 1);
      assert.equal(f.count('file-before'), 1); assert.equal(attempt.recovery.createdAt, entry.record.createdAt);
    });
    await check('key loss after confirmed publication cannot roll back or duplicate the story', async () => {
      const f = uploadFixture({ platform }), c = f.client(); let saved;
      f.state.hook = async name => { if (name === 'story-ack') { saved = new Map(f.protection.secrets); f.protection.secrets.clear(); } };
      await c.run(c.fresh()); assert.equal(f.stories.size, 1); assert.equal(f.count('navigate'), 1); assert.equal(f.local.size, 1);
      const before = f.calls.length; await assert.rejects(f.client().journal.readStoryRecovery(A)); assert.equal(f.calls.length, before);
      for (const [key, value] of saved) f.protection.secrets.set(key, value);
      f.state.hook = async () => {}; const next = f.client(), [entry] = await next.journal.readStoryRecovery(A);
      await next.run(next.api.restoreDirectStoryAttempt(entry.record)); assert.equal(f.count('story-before'), 1); assert.equal(f.local.size, 0);
    });
    await check('account departure during encryption blocks upload and late navigation', async () => {
      const f = uploadFixture({ platform }), c = f.client(); f.protection.state.hook = async phase => { if (phase === 'encrypt') f.state.owner = B; };
      await assert.rejects(c.run(c.fresh())); assert.equal(f.objects.size + f.stories.size, 0); assert.equal(f.count('navigate'), 0);
      if (f.local.size) encrypted([...f.local.values()][0]);
    });
  }
  await test('web remains JSON without native key APIs', async () => {
    const f = fixture(), j = f.journal(); await j.retainStoryPublication(A, A, IMAGE, 2);
    assert.equal(JSON.parse(f.storage.get(address(A))).version, 2); assert.equal(f.protection.state.calls.length, 0);
    await j.clearStoryPublication((await j.readStoryRecovery(A))[0].record); assert.equal(f.storage.size, 0);
  });
  const sources = ['rork-2026-main/expo/lib/stories/storyPublicationJournal.ts', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
    'scripts/story-publication-journal-check.cjs', 'scripts/story-upload-recovery-check.cjs', 'scripts/story-journal-encryption-check.cjs'].map(file => ({ file, sha256: hash(file) }));
  const report = { checkedAt: new Date().toISOString(), total: results.length, passed: results.filter(r => r.status === 'PASS').length,
    scope: 'Actual story journal/upload/recovery/encryption sources; Node AES-GCM and simulated OS storage/transport. No live actions or physical-device acceptance.', results, sources };
  if (process.argv.includes('--save-evidence')) {
    const dir = 'docs/verification/b05-story-journal-2026-10-04'; fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
