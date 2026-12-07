const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, server, A, B, id, payload, input } = require('./lib/report-recovery-fixture.cjs');
const { fixture: formFixture, expression } = require('./report-draft-safety-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const results = [], clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
function connect(store, backend, saved = null, count = 0) {
  const form = formFixture(), g = form.globals;
  Object.assign(g, store.api, backend.api, { durableReports: true, authUserId: A, liveCurrentUserId: A, account: { userId: A, isCurrent: g.account.isCurrent },
    targetType: 'event', targetId: payload().entityId, reason: payload().reason, details: payload().details, liveTargetIsSynthetic: true,
    selectedReportCategory: { slug: 'other', severity: 'medium' }, randomUUID: () => id(90),
    evidenceImageUris: Array.from({ length: count }, (_, i) => `file:///fixture${i}.jpg`),
    uploadSupabaseReportImages: async () => { form.calls.push('upload'); return input(count).images; },
    pendingReport: saved, pendingReportRef: { current: saved }, reportAttempted: { current: Boolean(saved) },
    useCallback: callback => callback,
    ReportRecoveryPhotoMissingError: store.photoStore.ReportRecoveryPhotoMissingError,
  });
  for (const name of ['PendingReport', 'RecoveryPhase', 'SubmitError', 'Submitted', 'SubmissionUncertain', 'MissingRecoveryPhoto']) {
    const key = name[0].toLowerCase() + name.slice(1);
    g['set' + name] = value => { g[key] = value; form.effects.push([name, value]); };
  }
  return form;
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['android', 'ios']) {
    for (const interruptedIndex of [0, 1, 2]) await test(`${platform}: process loss during image ${interruptedIndex + 1} keeps text, photos and IDs; explicit retry uploads only unfinished photos`, async () => {
      const f = fixture(platform), backend = server(), form = connect(f, backend, null, 3); let calls = 0;
      f.state.hook = async phase => { if (phase === 'photo-upload' && calls++ === interruptedIndex) throw Error('Process stopped'); };
      await form.run('handleSubmit'); assert.equal(backend.state.rows.size, 0); assert.equal(f.uploaded.size, interruptedIndex);
      const saved = await f.api.readReportRecovery(A, () => true); assert.equal(saved.uploads.length, 3); assert.equal(saved.submission.details, payload().details);
      assert.equal(f.photos.size, 3); assert.equal(form.globals.submitted, false);
      const restarted = f.fork(), next = connect(restarted, backend); let resumedUploads = 0;
      restarted.state.hook = async phase => { if (phase === 'photo-upload') resumedUploads++; };
      await next.run('loadReportRecovery'); assert.equal(resumedUploads, 0); assert.equal(backend.state.rows.size, 0);
      assert.deepEqual(clone(next.globals.pendingReport), clone(saved));
      await next.run('handleResumeReport'); assert.equal(next.globals.submitted, true); assert.equal(resumedUploads, 3 - interruptedIndex);
      assert.equal(f.uploaded.size, 3); assert.equal(backend.state.rows.size, 1); assert.equal(f.photos.size, 0);
      assert.deepEqual(backend.state.rows.get(id(90)).evidence_media_asset_ids, clone(saved.submission.evidenceMediaAssetIds));
    });
    await test(`${platform}: lost final upload acknowledgement resumes from stable IDs, without extra bytes`, async () => {
      const f = fixture(platform), backend = server(), form = connect(f, backend, null, 1);
      f.state.hook = async phase => { if (phase === 'photo-uploaded') throw Error('Lost reply'); };
      await form.run('handleSubmit'); assert.equal(f.uploaded.size, 1); assert.equal(backend.state.rows.size, 0);
      const restarted = f.fork(), next = connect(restarted, backend); restarted.state.hook = async phase => { if (phase === 'photo-upload') throw Error('Must not upload again'); };
      await next.run('loadReportRecovery'); await next.run('handleResumeReport'); assert.equal(next.globals.submitted, true); assert.equal(f.uploaded.size, 1);
    });
    await test(`${platform}: evicted private cache blocks report submission and requests an explicit same-photo replacement`, async () => {
      const f = fixture(platform), backend = server(), form = connect(f, backend, null, 1);
      f.state.hook = async phase => { if (phase === 'photo-upload') throw Error('Offline'); };
      await form.run('handleSubmit'); f.photos.clear();
      const restarted = f.fork(), next = connect(restarted, backend);
      await next.run('loadReportRecovery'); await next.run('handleResumeReport');
      assert.equal(next.globals.missingRecoveryPhoto, 0); assert.equal(backend.state.rows.size, 0);
      await restarted.api.replaceReportRecoveryPhoto(next.globals.pendingReport, 0, 'file:///fixture0.jpg', () => true);
      assert.equal(backend.state.rows.size, 0); await next.run('handleResumeReport'); assert.equal(next.globals.submitted, true);
    });
    await test(`${platform}: account deletion clears scoped private copies and does not touch another owner`, async () => {
      const f = fixture(platform);
      await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['one'], () => true);
      await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['two'], () => true);
      assert.equal(f.photos.size, 2); await f.api.captureReportRecoveryDeletion(A)(); assert.equal(f.photos.size, 1);
      assert.equal((await f.api.readReportRecovery(B, () => true)).ownerId, B);
    });
    await test(`${platform}: cancelling a captured deletion preserves the pending report and its private photos across restart`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      const disk = [...f.disk], photos = [...f.photos];
      f.api.captureReportRecoveryDeletion(A);
      assert.deepEqual([...f.disk], disk); assert.deepEqual([...f.photos], photos);
      assert.deepEqual(clone(await f.fork().api.readReportRecovery(A, () => true)), clone(saved));
    });
    for (const partial of [false, true]) await test(`${platform}: accepted deletion with ${partial ? 'partial' : 'failed'} file cleanup is denied on restart and retried without touching the other owner`, async () => {
      const f = fixture(platform);
      await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['one', 'two'], () => true);
      const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['other'], () => true);
      const remove = f.photoStore.removeReportRecoveryPhotos;
      f.photoStore.removeReportRecoveryPhotos = namespace => {
        if (partial) remove(namespace, [id(30)]);
        throw Error('Private deletion failed');
      };
      await assert.rejects(f.api.captureReportRecoveryDeletion(A)(), /Private deletion failed/);
      assert.equal(f.photos.size, partial ? 2 : 3);
      const next = f.fork();
      await assert.rejects(() => next.api.readReportRecovery(A, () => true));
      await assert.rejects(() => next.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['new'], () => true));
      assert.equal(await next.api.retryReportRecoveryDeletions(), true);
      assert.equal(f.photos.size, 1);
      assert.deepEqual(clone(await next.api.readReportRecovery(B, () => true)), clone(other));
      assert.equal(await next.api.retryReportRecoveryDeletions(), true); assert.equal(f.photos.size, 1);
    });
    await test(`${platform}: deletion stopped after its durable marker cannot restore or upload the old report`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      f.state.hook = async phase => { if (phase === 'remove') throw Error('Process stopped'); };
      await assert.rejects(f.api.captureReportRecoveryDeletion(A)(), /Process stopped/);
      assert.equal(f.photos.size, 1);
      const next = f.fork();
      await assert.rejects(() => next.api.resumeReportRecoveryUploads(saved, () => true));
      assert.equal(f.uploaded.size, 0); assert.equal(await next.api.retryReportRecoveryDeletions(), true);
      assert.equal(f.photos.size, 0); await assert.rejects(() => next.api.readReportRecovery(A, () => true));
    });
    await test(`${platform}: a lost deletion-marker acknowledgement reconciles before private file cleanup`, async () => {
      const f = fixture(platform); await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      f.state.hook = async (phase, key) => { if (phase === 'written' && key.endsWith('.deleted')) throw Error('Lost acknowledgement'); };
      await f.api.captureReportRecoveryDeletion(A)();
      assert.equal(f.photos.size, 0); await assert.rejects(() => f.fork().api.readReportRecovery(A, () => true));
    });
    await test(`${platform}: late cleanup stays bound to its captured owner and project`, async () => {
      const f = fixture(platform); await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['old-project'], () => true);
      const remove = f.api.captureReportRecoveryDeletion(A);
      f.state.project = 'https://different.test';
      const replacement = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['new-project'], () => true);
      const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['other-owner'], () => true);
      await remove(); assert.equal(f.photos.size, 2);
      assert.deepEqual(clone(await f.api.readReportRecovery(A, () => true)), clone(replacement));
      assert.deepEqual(clone(await f.api.readReportRecovery(B, () => true)), clone(other));
    });
    await test(`${platform}: accepted deletion prevents an in-progress local preparation from resurrecting a report`, async () => {
      const f = fixture(platform); let entered, release;
      const started = new Promise(resolve => entered = resolve), gate = new Promise(resolve => release = resolve);
      f.state.hook = async phase => { if (phase === 'photo-save') { entered(); await gate; } };
      const preparing = f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      const rejected = assert.rejects(preparing); await started;
      const removing = f.api.captureReportRecoveryDeletion(A)(); release();
      await rejected; await removing;
      assert.equal(f.photos.size, 0); assert.equal(f.uploaded.size, 0);
      await assert.rejects(() => f.fork().api.readReportRecovery(A, () => true));
    });
    for (const accepted of [false, true]) await test(`${platform}: ${accepted ? 'accepted late' : 'rejected'} server deletion uses the real scoped report cleanup without clearing the replacement account`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['other'], () => true);
      const auth = authFixture({ userId: A, reportRecovery: f.api });
      const pending = auth.api.deleteLiveAccount(A, () => true), result = accepted ? pending : assert.rejects(pending);
      await tick(); auth.switchUser(B);
      auth.response.resolve({ data: { data: accepted ? deletionReceipt() : {} }, error: null }); await result;
      assert.equal(auth.calls.some(call => ['logout', 'clear', 'purchases'].includes(call[0])), false);
      assert.deepEqual(clone(await f.api.readReportRecovery(B, () => true)), clone(other));
      if (accepted) { assert.equal(f.photos.size, 1); await assert.rejects(() => f.fork().api.readReportRecovery(A, () => true)); }
      else { assert.equal(f.photos.size, 2); assert.deepEqual(clone(await f.api.readReportRecovery(A, () => true)), clone(saved)); }
    });
    for (const partial of [false, true]) await test(`${platform}: ${partial ? 'partial' : 'failed'} private file cleanup keeps the journal for a cold retry and preserves the other owner`, async () => {
      const f = fixture(platform);
      const saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['one', 'two', 'three'], () => true);
      const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['other'], () => true);
      const remove = f.photoStore.removeReportRecoveryPhotos;
      f.photoStore.removeReportRecoveryPhotos = (namespace, ids) => {
        if (partial) remove(namespace, ids.slice(0, 1));
        throw Error('Private delete failed');
      };
      await assert.rejects(() => f.api.clearReportRecovery(saved, () => true), /Private delete failed/);
      assert.equal(f.photos.size, partial ? 3 : 4);
      const next = f.fork();
      assert.deepEqual(clone(await next.api.readReportRecovery(A, () => true)), clone(saved));
      await next.api.clearReportRecovery(saved, () => true);
      assert.equal(await next.api.readReportRecovery(A, () => true), null);
      assert.equal(f.photos.size, 1);
      assert.deepEqual(clone(await next.api.readReportRecovery(B, () => true)), clone(other));
    });
    await test(`${platform}: a stop after file cleanup retains the journal and a cold retry finishes without needing the photos`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      f.state.hook = async phase => { if (phase === 'remove') throw Error('Stopped before journal removal'); };
      await assert.rejects(() => f.api.clearReportRecovery(saved, () => true), /Stopped before journal removal/);
      assert.equal(f.photos.size, 0);
      const next = f.fork();
      assert.deepEqual(clone(await next.api.readReportRecovery(A, () => true)), clone(saved));
      await next.api.clearReportRecovery(saved, () => true);
      assert.equal(await next.api.readReportRecovery(A, () => true), null);
    });
    await test(`${platform}: a lost journal-remove acknowledgement leaves neither the journal nor private files`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      f.state.hook = async phase => { if (phase === 'removed') throw Error('Lost local acknowledgement'); };
      await f.api.clearReportRecovery(saved, () => true);
      assert.equal(f.photos.size, 0); assert.equal(await f.fork().api.readReportRecovery(A, () => true), null);
    });
    await test(`${platform}: account change during file cleanup does not remove the journal or another owner's files`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      const other = await f.api.prepareReportRecovery({ ownerId: B, submission: payload() }, ['other'], () => true);
      let current = true;
      const remove = f.photoStore.removeReportRecoveryPhotos;
      f.photoStore.removeReportRecoveryPhotos = (...args) => { remove(...args); current = false; };
      await assert.rejects(() => f.api.clearReportRecovery(saved, () => current));
      const next = f.fork();
      assert.deepEqual(clone(await next.api.readReportRecovery(A, () => true)), clone(saved));
      assert.deepEqual(clone(await next.api.readReportRecovery(B, () => true)), clone(other));
      assert.equal(f.photos.size, 1);
      await next.api.clearReportRecovery(saved, () => true); assert.equal(f.photos.size, 1);
    });
    await test(`${platform}: a stale clear cannot delete photos from a newer report`, async () => {
      const f = fixture(platform), old = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['old'], () => true);
      await f.api.clearReportRecovery(old, () => true);
      const saved = await f.api.prepareReportRecovery({ ownerId: A, submission: { ...payload(), clientActionId: id(91) } }, ['new'], () => true);
      const before = [...f.photos.keys()];
      await assert.rejects(() => f.api.clearReportRecovery(old, () => true));
      assert.deepEqual([...f.photos.keys()], before);
      assert.deepEqual(clone(await f.api.readReportRecovery(A, () => true)), clone(saved));
    });
    await test(`${platform}: concurrent successful clears remove only the confirmed report's copies`, async () => {
      const f = fixture(platform), saved = await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral'], () => true);
      const first = f.api.clearReportRecovery(saved, () => true), second = f.api.clearReportRecovery(saved, () => true);
      await first; await second;
      assert.equal(f.photos.size, 0); assert.equal(await f.api.readReportRecovery(A, () => true), null);
    });
    await test(`${platform}: encrypted report and exact three image references survive a fresh module`, async () => {
      const f = fixture(platform), record = await f.api.retainReportRecovery(input(3), () => true), next = f.fork();
      assert.deepEqual(clone(await next.api.readReportRecovery(A, () => true)), clone(record));
      assert.equal(next.writes.length, 0); const disk = [...f.disk.values()].join('');
      for (const secret of ['Neutral private report', A, id(30), 'fixture.png']) assert.equal(disk.includes(secret), false);
      assert.deepEqual(clone(await next.api.retainReportRecovery(input(3), () => true)), clone(record)); assert.equal(next.writes.length, 0);
    });
    await test(`${platform}: other owner, project and replacement attempt cannot take the saved report`, async () => {
      const f = fixture(platform), saved = await f.api.retainReportRecovery(input(1), () => true), before = [...f.disk];
      assert.equal(await f.api.readReportRecovery(B, () => true), null); f.state.project = 'https://different.test';
      assert.equal(await f.api.readReportRecovery(A, () => true), null); f.state.project = 'https://project.test';
      await assert.rejects(() => f.api.retainReportRecovery({ ...input(), submission: { ...payload(), clientActionId: id(91) } }, () => true));
      await assert.rejects(() => f.api.clearReportRecovery({ ...saved, ownerId: B }, () => true));
      await assert.rejects(() => f.api.requireReportRecovery(saved, () => false)); assert.deepEqual([...f.disk], before);
    });
    for (const count of [0, 1, 3]) for (const committed of [false, true]) await test(`${platform}: real form/store/API recover ${count} images ${committed ? 'after' : 'before'} commit without a duplicate or new upload`, async () => {
      const store = fixture(platform), backend = server(), first = connect(store, backend, null, count);
      backend.state.hook = async phase => { if (phase === (committed ? 'response' : 'insert')) throw Error('Interrupted'); };
      await first.run('handleSubmit'); assert.equal(first.globals.submitted, false);
      assert.equal(backend.state.rows.size, committed ? 1 : 0);
      const nextStore = store.fork(), next = connect(nextStore, backend);
      backend.state.hook = async () => {}; const before = backend.state.inserts;
      await next.run('loadReportRecovery'); assert.ok(next.globals.pendingReport); assert.equal(backend.state.inserts, before);
      assert.equal(expression('isFormLocked', next.globals), true);
      await next.run('handleResumeReport'); await next.run('handleResumeReport');
      assert.equal(next.globals.submitted, true); assert.equal(backend.state.rows.size, 1);
      assert.equal(backend.state.inserts - before, committed ? 0 : 1); assert.equal(next.calls.includes('upload'), false);
      assert.deepEqual(backend.state.rows.get(id(90)).evidence_media_asset_ids, input(count).submission.evidenceMediaAssetIds);
      assert.equal(await nextStore.fork().api.readReportRecovery(A, () => true), null);
    });
    await test(`${platform}: accepted deletion clears only this owner; durable tombstone retries after a process restart`, async () => {
      const f = fixture(platform); await f.api.retainReportRecovery(input(1), () => true); await f.api.retainReportRecovery(input(1, B), () => true);
      const remove = f.api.captureReportRecoveryDeletion(A), before = [...f.disk]; assert.deepEqual([...f.disk], before);
      f.state.hook = async phase => { if (phase === 'remove') throw Error('Disk failure'); };
      await assert.rejects(remove); const next = f.fork(); assert.equal(await next.api.retryReportRecoveryDeletions(), true);
      await assert.rejects(() => next.api.readReportRecovery(A, () => true));
      assert.equal((await next.api.readReportRecovery(B, () => true)).ownerId, B);
    });
    for (const corrupt of ['{broken', 'null', '{}', 'plaintext']) await test(`${platform}: malformed/plaintext journal is preserved, never replaced`, async () => {
      const f = fixture(platform); await f.api.retainReportRecovery(input(), () => true); const key = f.writes[0]; f.disk.set(key, corrupt);
      await assert.rejects(() => f.api.readReportRecovery(A, () => true));
      await assert.rejects(() => f.api.retainReportRecovery(input(), () => true)); assert.equal(f.disk.get(key), corrupt);
    });
  }
  await test('Web does not persist sensitive report text in plaintext', async () => {
    const f = fixture('web'); await assert.rejects(() => f.api.retainReportRecovery(input(), () => true)); assert.equal(f.disk.size, 0);
  });
  for (const phase of ['encrypt', 'key-write']) await test(`${phase} failure blocks sending; no plaintext fallback`, async () => {
    const f = fixture(), backend = server(), form = connect(f, backend);
    f.protection.state.hook = async p => { if (p === phase) throw Error('Unavailable'); };
    await form.run('handleSubmit'); assert.equal(backend.state.reads, 0); assert.equal(f.disk.size, 0); assert.equal(form.globals.recoveryPhase, 'error');
  });
  await test('Lost local write/remove acknowledgement is reconciled', async () => {
    const f = fixture(); f.state.hook = async p => { if (p === 'written' || p === 'removed') throw Error('Lost acknowledgement'); };
    const record = await f.api.retainReportRecovery(input(3), () => true); await f.api.clearReportRecovery(record, () => true); assert.equal(f.disk.size, 0);
  });
  await test('A failed local save can be safely re-read and retried when no attempt was persisted', async () => {
    const f = fixture(), backend = server(), form = connect(f, backend);
    f.state.hook = async phase => { if (phase === 'write') throw Error('Disk full'); };
    await form.run('handleSubmit'); assert.equal(form.globals.recoveryPhase, 'error'); assert.equal(backend.state.reads, 0);
    f.state.hook = async () => {}; await form.run('loadReportRecovery');
    assert.equal(form.globals.pendingReport, null); assert.equal(expression('isFormLocked', form.globals), false);
    await form.run('handleSubmit'); assert.equal(form.globals.submitted, true); assert.equal(backend.state.rows.size, 1);
  });
  for (const phase of ['read', 'write']) await test(`Account change during ${phase} prevents dispatch`, async () => {
    const f = fixture(), backend = server(), form = connect(f, backend); f.state.hook = async p => { if (p === phase) form.stale(); };
    await form.run('handleSubmit'); assert.equal(backend.state.reads, 0); assert.equal(backend.state.inserts, 0);
  });
  const invalid = [
    value => value.ownerId = 'invalid', value => value.submission.clientActionId = '', value => value.submission.entityType = 'arbitrary',
    value => value.submission.entityId = 'not-a-uuid', value => value.submission.details = 'x'.repeat(4001), value => value.submission.extra = 'field',
    value => value.submission.evidenceMediaAssetIds.push(id(30)), value => value.images[0].path = `${B}/report-100-0-fixture.png`,
    value => value.images[0].path = 'https://private.test/signed', value => value.images[0].id = id(44),
    value => value.submission.severity = 'unknown', value => value.images[0].path = `${A}/../fixture.png`,
    value => value.uploads = [{ ...value.images[0], sha256: 'a'.repeat(64), byteSize: 3, mimeType: 'image/jpeg' }],
    value => { value.images[0].path = `${A}/report-100-0-fixture.jpg`; value.uploads = [{ ...value.images[0], sha256: 'wrong', byteSize: 3, mimeType: 'image/jpeg' }]; },
    value => { value.images[0].path = `${A}/report-100-0-fixture.jpg`; value.uploads = [{ ...value.images[0], sha256: 'a'.repeat(64), byteSize: 6 * 1024 * 1024, mimeType: 'image/jpeg' }]; },
    value => { value.images[0].path = `${A}/report-100-0-fixture.jpg`; value.uploads = [{ ...value.images[0], sha256: 'a'.repeat(64), byteSize: 3, mimeType: 'image/jpeg', uri: 'file:///unrelated' }]; },
  ];
  for (const [i, change] of invalid.entries()) await test(`Strict schema rejects malformed recovery input ${i + 1}`, async () => {
    const f = fixture(), value = input(1); change(value);
    await assert.rejects(() => f.api.retainReportRecovery(value, () => true)); assert.equal(f.disk.size, 0);
  });
  for (const field of ['id', 'reporter_id', 'target_id', 'target_type', 'target_user_id', 'category', 'reason', 'details', 'evidence_media_asset_ids', 'severity']) await test(`Same-ID record mismatch in ${field} is not success or a new insert`, async () => {
    const f = server(); await f.api.createLiveReport(payload(), A); const before = f.state.inserts;
    f.state.rows.get(id(90))[field] = 'changed'; await assert.rejects(() => f.api.createLiveReport(payload(), A)); assert.equal(f.state.inserts, before + (field === 'reporter_id' ? 1 : 0));
    assert.equal(f.state.rows.size, 1);
  });
  for (const value of [undefined, {}, [], { id: id(90) }]) await test(`Uncertain lookup ${JSON.stringify(value)} never dispatches`, async () => {
    const f = server(); f.state.hook = async (phase, result) => { if (phase === 'read-response') result.data = value; };
    await assert.rejects(() => f.api.createLiveReport(payload(), A)); assert.equal(f.state.inserts, 0);
  });
  await test('Missing/foreign initial account is rejected before publication lookup', async () => {
    const f = server(); f.state.owner = B; await assert.rejects(() => f.api.createLiveReport(payload(), A)); assert.equal(f.state.reads, 0);
  });
  for (const phase of ['read', 'insert', 'response']) await test(`Account epoch change during ${phase} cannot confirm another session`, async () => {
    const f = server(); f.state.hook = async p => { if (p === phase) f.state.epoch++; };
    await assert.rejects(() => f.api.createLiveReport(payload(), A));
  });
  await test('Two simultaneous explicit retries use one primary key', async () => {
    const f = server(); const results = await Promise.all([f.api.createLiveReport(payload(), A), f.api.createLiveReport(payload(), A)]);
    assert.deepEqual(results, [id(90), id(90)]); assert.equal(f.state.rows.size, 1);
  });
  await test('Lost insert error response confirms only an exact committed record', async () => {
    const f = server(); f.state.hook = async (phase, result) => { if (phase === 'response') { result.error = { message: 'Lost response' }; result.data = null; } };
    assert.equal(await f.api.createLiveReport(payload(), A), id(90)); assert.equal(f.state.rows.size, 1);
  });
  for (const field of ['submitPending', 'recoveryLoading', 'reportConfirmed']) await test(`Recovery respects synchronous ${field}`, async () => {
    const f = fixture(), backend = server(), saved = await f.api.retainReportRecovery(input(), () => true), form = connect(f, backend, saved);
    form.globals[field].current = true; await form.run('handleResumeReport'); assert.equal(backend.state.reads, 0);
  });
  await test('Recovery remains available if original content is no longer visible; existing receipt is read-only', async () => {
    const f = fixture(), backend = server(); await backend.api.createLiveReport(payload(), A);
    const saved = await f.api.retainReportRecovery(input(), () => true), form = connect(f, backend, saved); const before = backend.state.inserts;
    Object.assign(form.globals, { hasValidTarget: false, targetType: 'post', targetId: id(99) });
    await form.run('handleResumeReport'); assert.equal(form.globals.submitted, true); assert.equal(backend.state.inserts, before);
    await form.run('handleSafetyActionAfterReport', 'block'); assert.equal(form.calls.includes('safety'), false);
  });
  await test('Repeated retry callback shares one running request', async () => {
    const f = fixture(), backend = server(), saved = await f.api.retainReportRecovery(input(), () => true), form = connect(f, backend, saved);
    let release; const gate = new Promise(resolve => release = resolve); backend.state.hook = async phase => { if (phase === 'read') await gate; };
    const first = form.run('handleResumeReport'); await tick(); await form.run('handleResumeReport'); release(); await first; assert.equal(backend.state.inserts, 1);
  });
  for (const phase of ['clear', 'finalize']) await test(`Confirmed success survives ${phase} failure and cannot resend`, async () => {
    const f = fixture(), backend = server(), saved = await f.api.retainReportRecovery(input(1), () => true), form = connect(f, backend, saved);
    form.globals[phase === 'clear' ? 'clearReportRecovery' : 'finalizeSupabaseReportImages'] = async () => { throw Error('Disk failure'); };
    await form.run('handleResumeReport'); assert.equal(form.globals.submitted, true); await form.run('handleResumeReport'); assert.equal(backend.state.inserts, 1);
  });
  await test('Changed durable record cannot be sent by a stale restored form', async () => {
    const f = fixture(), backend = server(), old = await f.api.retainReportRecovery(input(), () => true);
    const form = connect(f, backend, old); await f.api.clearReportRecovery(old, () => true);
    await f.api.retainReportRecovery({ ...input(), submission: { ...payload(), clientActionId: id(91) } }, () => true);
    await form.run('handleResumeReport'); assert.equal(backend.state.reads, 0); assert.equal((await f.api.readReportRecovery(A, () => true)).submission.clientActionId, id(91));
  });
  for (const accepted of [false, true]) await test(`Only ${accepted ? 'accepted' : 'rejected'} deletion receipt controls report cleanup`, async () => {
    let removed = 0; const f = authFixture({ userId: A, reportRecovery: { captureReportRecoveryDeletion: () => async () => { removed++; } } });
    const pending = f.api.deleteLiveAccount(A, () => true), result = accepted ? pending : assert.rejects(pending);
    f.response.resolve({ data: { data: accepted ? deletionReceipt() : {} }, error: null }); await result; assert.equal(removed, accepted ? 1 : 0);
  });
  await test('Recovery vocabulary has explicit Sorani translations', () => {
    const source = fs.readFileSync('rork-2026-main/expo/lib/i18n/soraniManual.ts', 'utf8');
    for (const text of ['Could not restore report', 'Unconfirmed report', 'Check and continue', 'Your saved report has not been changed. Try again.', 'Could not confirm report. Your saved report has not been changed.', 'Check the saved report and send it only if it was not received. No new photos will be uploaded.']) assert.ok(source.includes(JSON.stringify(text) + ':'), text);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
