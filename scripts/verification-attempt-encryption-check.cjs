const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { journalFixture, P, Q, legacyKey, old, seedLegacy } = require('./verification-project-recovery-check.cjs');
const { fixture, A, B, uuid } = require('./verification-recovery-behavior-check.cjs');
const MAX = 512000;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const keyName = address => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex');
const bound = (extra = {}) => ({ ...old, version: 2, project: P, ...extra });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function encrypted(raw) {
  assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
  for (const text of [A, 'requestId', 'mediaAssetId', 'private-selfie-uri']) assert.ok(!raw.includes(text));
}
function seed(f, value = bound()) {
  const key = f.journal.verificationAttemptScope(A), raw = JSON.stringify(value, null, 2);
  f.memory.set(key, raw); return { key, raw };
}
async function unavailable(operation) {
  await assert.rejects(operation, error => error.message === 'Could not restore verification attempt'
    && error.name !== 'InvalidVerificationAttemptError' && error.name !== 'UnprovenVerificationAttemptError');
}
async function main() {
  const results = [];
  const test = async (name, run) => {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', message: error.stack }); }
  };
  for (const platform of ['ios', 'android']) {
    const check = (name, run) => test(`${platform}: ${name}`, run);
    const native = () => journalFixture({ platform });
    await check('new encrypted attempt survives runtime restart with one immutable identity', async () => {
      const f = native(), a = await f.journal.createVerificationAttempt(A), key = f.journal.verificationAttemptScope(A);
      encrypted(f.memory.get(key)); assert.equal(f.nextId, 2);
      assert.deepEqual(await f.protection.readRecord(key), JSON.parse(JSON.stringify(a)));
      assert.equal((await f.runtime().createVerificationAttempt(A)).requestId, a.requestId);
      assert.equal(f.nextId, 2); assert.equal(f.memory.size, 1);
      await f.runtime().clearVerificationAttempt(a); assert.equal(f.memory.size, 0);
    });
    await check('validated v2 migration preserves exact bytes, Unicode and unknown fields', async () => {
      const f = native(), { key, raw } = seed(f, bound({ future: '\u0626\u06ce\u0645\u06d5 private note', extra: { safe: true } }));
      await f.journal.readVerificationAttempt(A); encrypted(f.memory.get(key));
      assert.equal(await f.protection.api.readDraftRecord(key, f.memory.get(key), MAX), raw);
      assert.equal(f.nextId, 0);
    });
    await check('same-runtime concurrent callers share one encrypted identity', async () => {
      const f = native(); const rows = await Promise.all(Array.from({ length: 8 }, () => f.journal.createVerificationAttempt(A)));
      assert.equal(new Set(rows.map(row => row.requestId)).size, 1); assert.equal(f.nextId, 2);
      assert.equal(f.operations.filter(row => row.operation === 'set').length, 1);
    });
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) {
      for (const existing of [false, true]) {
        await check(`${phase} failure retains ${existing ? 'exact v2 plaintext' : 'empty address'}`, async () => {
          const f = native(), key = f.journal.verificationAttemptScope(A), raw = existing ? seed(f).raw : undefined;
          f.protection.state.hook = async name => { if (name === phase) throw Error('private key/provider detail'); };
          await unavailable(() => f.journal.createVerificationAttempt(A)); assert.equal(f.memory.get(key), raw);
          assert.equal(f.operations.filter(x => x.operation === 'set').length, 0);
          f.protection.state.hook = async () => {};
          const attempt = await f.runtime().createVerificationAttempt(A); encrypted(f.memory.get(key));
          if (existing) assert.equal(attempt.requestId, old.requestId);
        });
      }
    }
    await check('lost secure-key acknowledgement is reconciled before ciphertext commit', async () => {
      const f = native(); f.protection.state.hook = async phase => { if (phase === 'key-written') throw Error('lost'); };
      await f.journal.createVerificationAttempt(A); encrypted([...f.memory.values()][0]);
    });
    for (const problem of ['unavailable', 'missing', 'wrong', 'malformed', 'cipher', 'truncated', 'envelope']) {
      await check(`${problem} key/envelope failure cannot become destructive malformed-entry help`, async () => {
        const f = native(), attempt = await f.journal.createVerificationAttempt(A), key = f.journal.verificationAttemptScope(A);
        if (problem === 'unavailable') f.protection.state.available = false;
        if (problem === 'missing') f.protection.secrets.clear();
        if (problem === 'wrong') f.protection.secrets.set(keyName(key), 'aa'.repeat(32));
        if (problem === 'malformed') f.protection.secrets.set(keyName(key), 'broken');
        if (problem === 'cipher') {
          const value = JSON.parse(f.memory.get(key)), bytes = Buffer.from(value.combined, 'base64');
          bytes[15] ^= 1; value.combined = bytes.toString('base64'); f.memory.set(key, JSON.stringify(value));
        }
        if (problem === 'truncated') f.memory.set(key, f.memory.get(key).slice(0, -8));
        if (problem === 'envelope') f.memory.set(key, JSON.stringify({ ...JSON.parse(f.memory.get(key)), version: 9 }));
        const raw = f.memory.get(key), ids = f.nextId;
        await unavailable(() => f.runtime().readVerificationAttempt(A));
        await unavailable(() => f.runtime().createVerificationAttempt(A));
        await unavailable(() => f.runtime().clearVerificationAttempt(attempt));
        assert.equal(f.memory.get(key), raw); assert.equal(f.nextId, ids);
      });
    }
    for (const variant of ['other-account', 'other-project']) {
      await check(`copied ciphertext and key are rejected by address authentication: ${variant}`, async () => {
        const f = native(); await f.journal.createVerificationAttempt(A);
        const from = f.journal.verificationAttemptScope(A), j = f.runtime(variant === 'other-project' ? Q : P);
        const user = variant === 'other-account' ? B : A, to = j.verificationAttemptScope(user);
        f.memory.set(to, f.memory.get(from)); f.protection.secrets.set(keyName(to), f.protection.secrets.get(keyName(from)));
        await unavailable(() => j.readVerificationAttempt(user)); assert.equal(f.memory.get(from), f.memory.get(to));
      });
    }
    for (const change of [{ version: 3 }, { userId: B }, { project: Q }, { requestId: 'bad' }, { legacy: false }]) {
      await check(`invalid legacy v2 remains unmigrated: ${JSON.stringify(change)}`, async () => {
        const f = native(), { key, raw } = seed(f, bound(change));
        await assert.rejects(() => f.journal.readVerificationAttempt(A), { name: 'InvalidVerificationAttemptError' });
        assert.equal(f.memory.get(key), raw); assert.equal(f.protection.secrets.size, 0);
      });
    }
    for (const proof of [undefined, false, 'true', 'error']) {
      await check(`projectless v1 requires positive proof before encryption: ${proof}`, async () => {
        const f = native(), raw = JSON.stringify(old); f.memory.set(legacyKey, raw);
        await assert.rejects(() => f.journal.readVerificationAttempt(A, proof === undefined ? undefined : async () => {
          if (proof === 'error') throw Error('offline'); return proof;
        }));
        assert.equal(f.memory.size, 1); assert.equal(f.memory.get(legacyKey), raw);
        assert.equal(f.protection.state.calls.length + f.nextId, 0);
      });
    }
    await check('proven v1 retains old identity and plaintext obligation until successful clear', async () => {
      const f = native(), raw = JSON.stringify(old); f.memory.set(legacyKey, raw);
      const a = await f.journal.readVerificationAttempt(A, async value => { assert.ok(Object.isFrozen(value)); return true; });
      assert.equal(a.requestId, old.requestId); assert.equal(a.legacy, true);
      encrypted(f.memory.get(f.journal.verificationAttemptScope(A))); assert.equal(f.memory.get(legacyKey), raw);
      assert.equal(f.nextId, 0); await f.runtime().clearVerificationAttempt(a); assert.equal(f.memory.size, 0);
    });
    await check('failed encryption after positive v1 proof retains the projectless original', async () => {
      const f = native(), raw = JSON.stringify(old); f.memory.set(legacyKey, raw);
      f.protection.state.available = false;
      await unavailable(() => f.journal.readVerificationAttempt(A, async () => true));
      assert.equal(f.memory.size, 1); assert.equal(f.memory.get(legacyKey), raw); assert.equal(f.nextId, 0);
      f.protection.state.available = true;
      const a = await f.runtime().readVerificationAttempt(A, async () => true); assert.equal(a.requestId, old.requestId);
    });
    await check('authenticated invalid payload remains schema help without replacement identity', async () => {
      const f = native(), key = f.journal.verificationAttemptScope(A);
      await f.protection.api.writeDraftRecord(key, null, JSON.stringify(bound({ userId: B })), MAX, () => {});
      const raw = f.memory.get(key);
      await assert.rejects(() => f.journal.createVerificationAttempt(A), { name: 'InvalidVerificationAttemptError' });
      assert.equal(f.memory.get(key), raw); assert.equal(f.nextId, 0);
    });
    await check('key loss after ciphertext commit preserves the original identity for later retry', async () => {
      const f = native(), key = f.journal.verificationAttemptScope(A); let keys;
      f.once('set', action => { const result = action(); keys = new Map(f.protection.secrets); f.protection.secrets.clear(); return result; });
      await unavailable(() => f.journal.createVerificationAttempt(A)); const raw = f.memory.get(key); encrypted(raw);
      await unavailable(() => f.runtime().createVerificationAttempt(A)); assert.equal(f.nextId, 2);
      for (const [name, value] of keys) f.protection.secrets.set(name, value);
      assert.equal((await f.runtime().createVerificationAttempt(A)).requestId, uuid(1)); assert.equal(f.memory.get(key), raw);
    });
    for (const existing of [false, true]) {
      await check(`late global legacy change blocks ${existing ? 'proven migration' : 'fresh identity'} after encryption`, async () => {
        const f = native(); if (existing) f.memory.set(legacyKey, JSON.stringify(old));
        const changed = JSON.stringify({ ...old, requestId: uuid(901) });
        f.protection.state.hook = async phase => { if (phase === 'encrypt') f.memory.set(legacyKey, changed); };
        await unavailable(() => existing ? f.journal.readVerificationAttempt(A, async () => true) : f.journal.createVerificationAttempt(A));
        assert.equal(f.memory.size, 1); assert.equal(f.memory.get(legacyKey), changed);
      });
    }
    await check('concurrent encrypted scoped record discovered during legacy proof is decoded safely', async () => {
      const f = native(), key = f.journal.verificationAttemptScope(A); f.memory.set(legacyKey, JSON.stringify(old));
      const a = await f.journal.readVerificationAttempt(A, async () => {
        await f.protection.api.writeDraftRecord(key, null, JSON.stringify(bound({ legacy: true })), MAX, () => {});
        return true;
      });
      assert.equal(a.requestId, old.requestId); encrypted(f.memory.get(key)); assert.equal(f.memory.size, 2);
    });
    for (const committed of [false, true]) {
      for (const migration of [false, true]) {
        await check(`${migration ? 'v2 migration' : 'fresh write'} ${committed ? 'lost acknowledgement' : 'write failure'} is recoverable`, async () => {
          const f = native(), key = f.journal.verificationAttemptScope(A); if (migration) seed(f);
          const before = f.memory.get(key);
          f.once('set', action => { if (committed) action(); throw Error('disk'); });
          await unavailable(() => f.journal.createVerificationAttempt(A));
          if (committed) encrypted(f.memory.get(key)); else assert.equal(f.memory.get(key), before);
          const saved = committed ? await f.protection.readRecord(key) : null;
          const recovered = await f.runtime().createVerificationAttempt(A);
          if (saved) assert.equal(recovered.requestId, saved.requestId);
          if (migration) assert.equal(recovered.requestId, old.requestId);
        });
      }
    }
    await check('concurrent physical replacement during v2 encryption is never overwritten', async () => {
      const f = native(), { key } = seed(f), replacement = JSON.stringify(bound({ requestId: uuid(201) }));
      f.protection.state.hook = async phase => { if (phase === 'encrypt') f.memory.set(key, replacement); };
      await unavailable(() => f.journal.readVerificationAttempt(A)); assert.equal(f.memory.get(key), replacement);
    });
    await check('stale clear after async decryption cannot remove a changed scoped record', async () => {
      const f = native(), a = await f.journal.createVerificationAttempt(A), key = f.journal.verificationAttemptScope(A);
      const replacement = JSON.stringify(bound({ requestId: uuid(211) }));
      f.protection.state.hook = async phase => { if (phase === 'decrypt') f.memory.set(key, replacement); };
      await unavailable(() => f.journal.clearVerificationAttempt(a)); assert.equal(f.memory.get(key), replacement);
    });
    await check('clear validates ciphertext without first rewriting old plaintext', async () => {
      const f = native(), { key } = seed(f); f.protection.state.available = false;
      await f.journal.clearVerificationAttempt(bound()); assert.equal(f.memory.has(key), false);
      assert.equal(f.operations.filter(x => x.operation === 'set').length, 0);
    });
    await check('wrong completion identity never clears an encrypted attempt', async () => {
      const f = native(), a = await f.journal.createVerificationAttempt(A), key = f.journal.verificationAttemptScope(A), raw = f.memory.get(key);
      await f.journal.clearVerificationAttempt({ ...a, mediaAssetId: uuid(500) }); assert.equal(f.memory.get(key), raw);
    });
    await check('failed legacy cleanup keeps encrypted scoped proof for retry', async () => {
      const f = native(); f.memory.set(legacyKey, JSON.stringify(old));
      const a = await f.journal.readVerificationAttempt(A, async () => true), key = f.journal.verificationAttemptScope(A);
      f.once('remove', () => { throw Error('disk'); }); await assert.rejects(() => f.journal.clearVerificationAttempt(a));
      assert.equal(f.memory.size, 2); encrypted(f.memory.get(key));
      await f.runtime().clearVerificationAttempt(a); assert.equal(f.memory.size, 0);
    });
    await check('scoped replacement during legacy removal is preserved for its own completion', async () => {
      const f = native(); f.memory.set(legacyKey, JSON.stringify(old));
      const a = await f.journal.readVerificationAttempt(A, async () => true), key = f.journal.verificationAttemptScope(A);
      const replacement = JSON.stringify(bound({ requestId: uuid(401) }));
      f.once('remove', action => { const result = action(); f.memory.set(key, replacement); return result; });
      await unavailable(() => f.journal.clearVerificationAttempt(a)); assert.equal(f.memory.get(key), replacement);
      assert.equal(f.memory.has(legacyKey), false);
    });
    await check('failed deletion keeps retirement marker and retries owned ciphertext cleanup', async () => {
      const f = native(); await f.journal.createVerificationAttempt(A); const key = f.journal.verificationAttemptScope(A);
      f.once('remove', () => { throw Error('disk'); }); await assert.rejects(() => f.journal.captureVerificationRecoveryDeletion(A)());
      encrypted(f.memory.get(key)); await assert.rejects(() => f.runtime().readVerificationAttempt(A));
      assert.equal(await f.runtime().retryVerificationRecoveryDeletions(), true); assert.equal(f.memory.has(key), false);
    });
    for (const keysAvailable of [false, true]) {
      await check(`confirmed account deletion erases owned ciphertext; legacy proof ${keysAvailable ? 'available' : 'unavailable'}`, async () => {
        const f = native(), other = await f.journal.createVerificationAttempt(B); f.memory.set(legacyKey, JSON.stringify(old));
        await f.journal.readVerificationAttempt(A, async () => true); const key = f.journal.verificationAttemptScope(A);
        const bKey = f.journal.verificationAttemptScope(B), bRaw = f.memory.get(bKey);
        if (!keysAvailable) f.protection.secrets.clear();
        await f.journal.captureVerificationRecoveryDeletion(A)();
        assert.equal(f.memory.has(key), false); assert.equal(f.memory.has(legacyKey), !keysAvailable);
        assert.equal(f.memory.get(bKey), bRaw); assert.equal(other.userId, B);
        await assert.rejects(() => f.runtime().createVerificationAttempt(A));
        assert.equal(await f.runtime().retryVerificationRecoveryDeletions(), true);
      });
    }
    for (const otherRuntime of [false, true]) {
      await check(`account deletion during encryption wins: ${otherRuntime ? 'independent' : 'same'} runtime`, async () => {
        const f = native(), gate = deferred(), reached = deferred();
        f.protection.state.hook = async phase => { if (phase === 'encrypt') { reached.resolve(); await gate.promise; } };
        const writing = f.journal.createVerificationAttempt(A), rejected = assert.rejects(writing);
        await reached.promise;
        const deleting = (otherRuntime ? f.runtime() : f.journal).captureVerificationRecoveryDeletion(A)();
        while (![...f.memory.keys()].some(k => k.startsWith('kurdlove:verification-deletion:'))) await new Promise(r => setImmediate(r));
        gate.resolve(); await rejected; await deleting;
        assert.equal(f.memory.has(f.journal.verificationAttemptScope(A)), false);
        await assert.rejects(() => f.runtime().readVerificationAttempt(A));
      });
    }
    await check('deletion marker does not wait for stalled legacy proof', async () => {
      const f = native(), gate = deferred(), reached = deferred(); f.memory.set(legacyKey, JSON.stringify(old));
      const reading = f.journal.readVerificationAttempt(A, async () => { reached.resolve(); await gate.promise; return true; });
      const rejected = assert.rejects(reading); await reached.promise;
      const deleting = f.journal.captureVerificationRecoveryDeletion(A)();
      while (![...f.memory.keys()].some(k => k.startsWith('kurdlove:verification-deletion:'))) await new Promise(r => setImmediate(r));
      await assert.rejects(() => f.runtime().readVerificationAttempt(A)); gate.resolve(); await rejected; await deleting;
      assert.equal(f.memory.get(legacyKey), JSON.stringify(old));
    });
    await check('late independent-runtime write remains retired and maintenance removes it', async () => {
      const f = native(), key = f.journal.verificationAttemptScope(A), gate = deferred(), reached = deferred();
      f.once('set', async action => { reached.resolve(); await gate.promise; return action(); });
      const writing = f.journal.createVerificationAttempt(A), rejected = assert.rejects(writing); await reached.promise;
      await f.runtime().captureVerificationRecoveryDeletion(A)(); gate.resolve(); await rejected;
      encrypted(f.memory.get(key)); await assert.rejects(() => f.runtime().readVerificationAttempt(A));
      assert.equal(await f.runtime().retryVerificationRecoveryDeletions(), true); assert.equal(f.memory.has(key), false);
    });
    for (const oversized of [false, true]) {
      await check(`decoded record size ${oversized ? 'over limit is preserved' : 'at limit migrates'}`, async () => {
        const f = native(), base = JSON.stringify(bound({ note: '' }));
        const raw = JSON.stringify(bound({ note: '\u0626'.repeat(MAX - base.length + (oversized ? 1 : 0)) }));
        const key = f.journal.verificationAttemptScope(A); f.memory.set(key, raw);
        if (oversized) { await assert.rejects(() => f.journal.readVerificationAttempt(A)); assert.equal(f.memory.get(key), raw); }
        else { await f.journal.readVerificationAttempt(A); encrypted(f.memory.get(key)); assert.equal(await f.protection.api.readDraftRecord(key, f.memory.get(key), MAX), raw); }
      });
    }
    for (const stage of ['storage:upload', 'media_assets:insert', 'profile_verifications:insert', 'profiles:update']) {
      await check(`full flow restarts encrypted attempt after lost ${stage} acknowledgement`, async () => {
        const f = fixture({ platform });
        f.once(stage, action => {
          action(); const follow = { 'storage:upload': 'storage:list', 'media_assets:insert': 'media_assets:read', 'profile_verifications:insert': 'profile_verifications:read' }[stage];
          if (follow) f.once(follow, () => ({ error: Error('offline') })); throw Error('lost');
        });
        await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
        encrypted([...f.memory.values()][0]); const key = f.journal.verificationAttemptScope(A), saved = await f.protection.readRecord(key);
        const api = f.newRuntime(); assert.equal((await api.fetchVerificationResumeState(A)).canResume, true);
        const result = await api.submitSupabaseProfileVerification(A); assert.equal(result.id, saved.requestId); f.assertComplete();
      });
    }
    for (const stage of ['object', 'asset', 'request']) {
      await check(`full flow proves legacy ${stage} and keeps identity through encrypted resume`, async () => {
        const f = fixture({ platform }); seedLegacy(f, stage);
        assert.equal((await f.api.fetchVerificationResumeState(A)).canResume, true);
        encrypted(f.memory.get(f.journal.verificationAttemptScope(A)));
        const result = await f.newRuntime().submitSupabaseProfileVerification(A); assert.equal(result.id, old.requestId);
        assert.equal(f.memory.size, 0); assert.equal(f.tables.profile_verifications.length, 1); assert.equal(f.nextId, 0);
      });
    }
    await check('key failure before new submission prevents selfie reads, uploads and inserts', async () => {
      const f = fixture({ platform }); f.protection.state.available = false;
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'));
      assert.equal(f.reads + f.objects.size + f.tables.media_assets.length + f.tables.profile_verifications.length, 0);
    });
    await check('unavailable encrypted recovery is retryable and not unreadable-entry help', async () => {
      const f = fixture({ platform }); await f.journal.createVerificationAttempt(A); f.protection.state.available = false;
      await unavailable(() => f.api.fetchVerificationResumeState(A)); assert.equal(f.memory.size, 1);
    });
    await check('key loss during confirmed cleanup cannot roll back or duplicate submission', async () => {
      const f = fixture({ platform }); let saved;
      f.once('profiles:update', action => { const result = action(); saved = new Map(f.protection.secrets); f.protection.secrets.clear(); return result; });
      const first = await f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'); assert.equal(first.status, 'pending'); assert.equal(f.memory.size, 1);
      await assert.rejects(() => f.newRuntime().submitSupabaseProfileVerification(A)); assert.equal(f.tables.profile_verifications.length, 1);
      for (const [key, value] of saved) f.protection.secrets.set(key, value);
      assert.equal((await f.newRuntime().submitSupabaseProfileVerification(A)).id, first.id); f.assertComplete();
    });
    await check('account departure during encryption prevents remote write and stale success', async () => {
      const f = fixture({ platform }); f.protection.state.hook = async phase => { if (phase === 'encrypt') f.switchUser(B); };
      await assert.rejects(() => f.api.submitSupabaseProfileVerification(A, 'private-selfie-uri'), /Not signed in/);
      assert.equal(f.objects.size + f.tables.media_assets.length + f.tables.profile_verifications.length, 0);
      assert.equal(f.listeners.size, 0); if (f.memory.size) encrypted([...f.memory.values()][0]);
    });
  }
  await test('web preserves JSON without accessing native key APIs', async () => {
    const f = journalFixture(), a = await f.journal.createVerificationAttempt(A);
    assert.equal(JSON.parse([...f.memory.values()][0]).version, 2); assert.equal(f.protection.state.calls.length, 0);
    await f.journal.clearVerificationAttempt(a); assert.equal(f.memory.size, 0);
  });
  const files = ['rork-2026-main/expo/lib/supabase/verificationAttempt.ts', 'rork-2026-main/expo/lib/supabase/profileVerification.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/verification-project-recovery-check.cjs',
    'scripts/verification-recovery-behavior-check.cjs', 'scripts/verification-attempt-encryption-check.cjs'];
  const report = { checkedAt: new Date().toISOString(), total: results.length, passed: results.filter(r => r.status === 'PASS').length,
    scope: 'Actual verification journal, recovery flow and encryption adapter with Node AES-GCM and simulated OS storage/transport. No live backend or physical-device acceptance.',
    results, sources: files.map(file => ({ file, sha256: hash(file) })) };
  if (process.argv.includes('--save-evidence')) {
    const dir = 'docs/verification/b05-verification-attempt-2026-10-04'; fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2)); if (report.total !== report.passed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
