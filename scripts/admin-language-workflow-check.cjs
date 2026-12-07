const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { loadSavedLanguageDraft, draftMatchesProposal, proposalDraftChanges } = load('apps/web/app/admin/languageSavedDraft.ts');
const { createLanguageAdminClient } = load('apps/web/app/admin/languageAdminClient.ts');
const checks = [];
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const f = await fixture(); let client = f.create(), saved, approved, firstPin;
  const create = value => ({ operation: 'create', base: f.config.base,
    changes: [{ id: f.proposal.changes[0].id, field: 'translation', value }] });
  const refresh = async draftId => { saved = await loadSavedLanguageDraft(client, draftId, () => true); return saved; };
  const change = (operation, extra = {}) => client.write({ operation, draftId: saved.draft.draftId, expectedRevision: saved.draft.revision, ...extra });
  const document = new TextEncoder().encode('PRIVATE REVIEW FIXTURE');
  const upload = () => client.upload({ draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
    snapshotHash: saved.draft.snapshotHash, sha256: sha(document) }, document);
  const review = { kind: 'self-review', reviewer: 'Isolated reviewer', evidenceHash: sha(document),
    reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } };
  const check = async (name, fn) => {
    try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  try {
    await check('Default deployment remains null; app release pin remains null; no browser backend credentials', () => {
      assert.match(fs.readFileSync('apps/web/app/admin/languageAdminDeployment.ts', 'utf8'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT: LanguageAdminConfiguration \| null = null/);
      assert.match(fs.readFileSync('rork-2026-main/expo/lib/i18n/languagePackRelease.ts', 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null/);
      const code = fs.readFileSync('apps/web/app/admin/languageAdminClient.ts', 'utf8');
      assert.doesNotMatch(code, /service_role|SUPABASE_SERVICE|postgresql:\/\//);
    });
    await check('Real client/gateway/SQL saves proposal, reads the actual revision and exact change set', async () => {
      const result = await client.write(create(f.proposal.changes[0].after)); await refresh(result.draftId);
      assert.equal(saved.draft.state, 'draft'); assert.equal(saved.draft.revision, 1);
      assert.equal(draftMatchesProposal(client, saved, f.proposal), true); assert.equal(f.memory.size, 0);
      assert.deepEqual(saved.items, proposalDraftChanges(f.proposal));
    });
    await check('Submission, deterministic file upload and replay after recreating client retain one binding', async () => {
      await refresh((await change('submit')).draftId); assert.equal(saved.draft.state, 'submitted');
      const result = await upload(); assert.equal(result.replayed, false);
      client.close(); client = f.create(); const replay = await upload(); assert.equal(replay.replayed, true);
      assert.equal(replay.evidence.requestId, result.evidence.requestId);
      assert.equal((await f.sql('select count(*)::int n from language_release_private.evidence_bindings'))[0].n, 1);
    });
    await check('Server review receipt binds approval to exact saved revision; approval does not activate', async () => {
      review.reviewedAt = new Date().toISOString();
      await refresh((await change('record-review', { snapshotHash: saved.draft.snapshotHash, review })).draftId);
      assert.equal(saved.revision.reviewEvidence.reviewedRevision, 2);
      await refresh((await change('approve', { reviewEvidenceId: saved.revision.reviewEvidenceId })).draftId);
      approved = structuredClone(saved); assert.equal(saved.draft.state, 'approved'); assert.equal(saved.draft.revision, 4);
      assert.equal((await client.state()).sequence, 0);
    });
    await check('Explicit activation returns trusted pin, excludes private evidence and reads release sequence', async () => {
      await client.release({ operation: 'activate', expectedSequence: 0, reason: 'Fixture acceptance', draftId: saved.draft.draftId, revision: 4 });
      const state = await client.state(); assert.equal(state.sequence, 1); firstPin = state.release.active;
      const artifact = (await f.sql("select artifact->>'body' body from language_release_private.artifacts"))[0].body;
      assert.ok(!artifact.includes('PRIVATE')); assert.ok(!artifact.includes('Isolated reviewer'));
    });
    await check('Known stale revision and invalid transition failures clear pending without writing', async () => {
      const count = (await f.sql('select count(*)::int n from language_private.revisions'))[0].n;
      await assert.rejects(() => client.write({ operation: 'submit', draftId: saved.draft.draftId, expectedRevision: 1 }), /draft changed/i);
      assert.equal(client.pending(), null);
      await assert.rejects(() => change('submit'), /unavailable for the current draft/i); assert.equal(client.pending(), null);
      assert.equal((await f.sql('select count(*)::int n from language_private.revisions'))[0].n, count);
    });
    await check('Lost write response persists original ID across client reload and retries without duplicate rows', async () => {
      let lost = true;
      client = f.create({ fetch: async (url, init) => {
        const response = await f.dispatch(url, init); if (lost && url === f.config.writeUrl) { lost = false; throw new Error('SECRET network detail'); } return response;
      } });
      const before = (await f.sql('select count(*)::int n from language_private.drafts'))[0].n;
      await assert.rejects(() => client.write(create('Second proposal')), /unconfirmed/);
      const prior = client.pending(); assert.ok(prior); assert.ok(!JSON.stringify([...f.memory]).includes(f.token));
      await assert.rejects(() => client.write(create('Forbidden extra proposal')), /earlier request/);
      client.close(); client = f.create(); const result = await client.retry(); assert.equal(result.replayed, true);
      assert.equal(f.requests.filter(r => r.body?.requestId === prior.payload.requestId).length, 2);
      assert.equal((await f.sql('select count(*)::int n from language_private.drafts'))[0].n, before + 1);
      assert.equal(f.memory.size, 0); await refresh(result.draftId);
    });
    await check('Second approved package, rollback to exact prior pin, then bundled fallback use version checks', async () => {
      await refresh((await change('submit')).draftId); await upload();
      review.reviewedAt = new Date().toISOString();
      await refresh((await change('record-review', { snapshotHash: saved.draft.snapshotHash, review })).draftId);
      await refresh((await change('approve', { reviewEvidenceId: saved.revision.reviewEvidenceId })).draftId);
      await client.release({ operation: 'activate', expectedSequence: 1, reason: 'Second fixture', draftId: saved.draft.draftId, revision: saved.draft.revision });
      assert.equal((await client.state()).release.fallback.sha256, firstPin.sha256);
      await client.release({ operation: 'rollback', expectedSequence: 2, reason: 'Fixture rollback', targetSha256: firstPin.sha256 });
      assert.equal((await client.state()).release.active.sha256, firstPin.sha256);
      await client.release({ operation: 'bundled', expectedSequence: 3, reason: 'Fixture bundled' });
      assert.equal((await client.state()).release.active, null); assert.equal((await client.state()).sequence, 4);
    });
    await check('Mutated pending inputs cannot change a command awaiting session resolution', async () => {
      let proceed; let first = true;
      client = f.create({ session: async () => { if (first) { first = false; await new Promise(resolve => { proceed = resolve; }); } return { actorId: f.actor, token: f.token }; } });
      const command = create('Captured proposal'); const work = client.write(command);
      command.changes[0].value = 'Mutated proposal'; proceed(); await refresh((await work).draftId);
      assert.equal(saved.items[0].value, 'Captured proposal');
    });
    await check('Cross-account response cannot clear journal or expose loaded data', async () => {
      let calls = 0;
      client = f.create({ session: async () => ({ actorId: ++calls >= 3 ? id(2) : f.actor, token: f.token }) });
      await assert.rejects(() => client.write(create('Account switch fixture')), /session changed/); assert.ok(client.pending());
      client.close(); client = f.create(); assert.equal((await client.retry()).replayed, true);
    });
    await check('Unknown or malformed responses stay unconfirmed; error text is not reflected', async () => {
      for (const response of [new Response('SECRET HTML', { status: 500, headers: { 'Content-Type': 'text/html' } }),
        Response.json({ error: 'PRIVATE SQL SECRET' }, { status: 400 }), Response.json({ ok: true })]) {
        const memory = new Map(), journal = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
        const broken = f.create({ journal, fetch: async () => response });
        await assert.rejects(() => broken.write(create('Malformed fixture')), error => error.uncertain && !/SECRET|PRIVATE|SQL/.test(error.message));
        assert.ok(broken.pending()); broken.close();
      }
      const broken = f.create({ session: async () => { throw new Error('PRIVATE SDK ERROR'); } });
      await assert.rejects(() => broken.state(), error => !error.message.includes('PRIVATE')); broken.close();
    });
    await check('Storage failure refuses dispatch; missing/changed evidence bytes cannot retry upload', async () => {
      let dispatched = 0;
      const broken = f.create({ journal: { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} },
        fetch: async () => { dispatched++; return Response.json({}); } });
      await assert.rejects(() => broken.write(create('Storage fixture'))); assert.equal(dispatched, 0); broken.close();
      const lost = f.create({ fetch: async () => { throw new Error('offline'); } });
      const meta = { draftId: id(99), reviewedRevision: 2, snapshotHash: 'a'.repeat(64), sha256: sha(document) };
      await assert.rejects(() => lost.upload(meta, document));
      await assert.rejects(() => lost.retry(), /original review document/);
      await assert.rejects(() => lost.retry(new Uint8Array([1])), /original review document/);
      assert.ok(lost.pending()); lost.close(); f.memory.clear();
    });
    await check('Request close aborts stalled response and retains pending operation; concurrent writes refused', async () => {
      let started; const startedPromise = new Promise(resolve => { started = resolve; });
      const stalled = f.create({ fetch: async () => { started(); return new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'application/json' } }); } });
      const work = stalled.write(create('Stalled fixture')); await startedPromise;
      await assert.rejects(() => stalled.write(create('Concurrent fixture')), /current action/); stalled.close();
      await assert.rejects(() => work, /unconfirmed/); assert.ok(stalled.pending()); f.memory.clear();
    });
    await check('Proposal mismatch, stale source and revision pagination cannot silently approve wrong text', async () => {
      assert.equal(draftMatchesProposal(f.create(), approved, { ...f.proposal, changes: [{ ...f.proposal.changes[0], after: 'different' }] }), false);
      assert.equal(draftMatchesProposal(f.create(), { ...approved, draft: { ...approved.draft, sourceCurrent: false } }, f.proposal), false);
      let calls = 0;
      const first = { ...approved, items: [{ id: f.proposal.changes[0].id, field: 'comment', value: 'comment' }], next: `${f.proposal.changes[0].id}:comment` };
      const second = { ...approved, next: null };
      const read = { read: async query => { calls++; if (calls === 2) assert.equal(query.revision, approved.draft.revision); return calls === 1 ? first : second; } };
      assert.equal((await loadSavedLanguageDraft(read, approved.draft.draftId, () => true)).items.length, 2);
      calls = 0; second.draft = { ...approved.draft, revision: 5 };
      await assert.rejects(() => loadSavedLanguageDraft(read, approved.draft.draftId, () => true), /changed while loading/);
      await assert.rejects(() => loadSavedLanguageDraft(read, approved.draft.draftId, () => false), /Selection changed/);
    });
    await check('HTTPS configuration is exact and cannot silently accept URL tokens or changed source', () => {
      for (const readUrl of ['http://fixture.invalid/read', 'https://fixture.invalid/read?token=x', 'https://user:pass@fixture.invalid/read', 'https://fixture.invalid/read/']) {
        assert.throws(() => createLanguageAdminClient({ ...f.config, readUrl }, { session: async () => null, journal: f.journal }));
      }
      assert.throws(() => createLanguageAdminClient({ ...f.config, base: { ...f.config.base, catalogHash: '0'.repeat(64) } }, { session: async () => null, journal: f.journal }));
    });
    await check('A rejected retry or pre-dispatch session switch cannot erase an earlier uncertain commit', async () => {
      const lost = f.create({ fetch: async (url, init) => { await f.dispatch(url, init); throw new Error('lost'); } });
      await assert.rejects(() => lost.write(create('Retained uncertain commit'))); const original = lost.pending(); lost.close();
      const rejected = f.create({ fetch: async () => Response.json({ error: 'FORBIDDEN' }, { status: 403 }) });
      await assert.rejects(() => rejected.retry()); assert.equal(rejected.pending().payload.requestId, original.payload.requestId); rejected.close();
      let calls = 0;
      const switched = f.create({ session: async () => ({ actorId: ++calls > 1 ? id(2) : f.actor, token: f.token }) });
      await assert.rejects(() => switched.retry()); assert.equal(switched.pending().payload.requestId, original.payload.requestId); switched.close();
      client = f.create(); assert.equal((await client.retry()).replayed, true);
    });
    await check('Response byte limits, invalid UTF-8 and corrupt receipts retain the pending request', async () => {
      for (const body of ['x'.repeat(8193), new Uint8Array([0xff]), JSON.stringify({ requestId: id(8), result: {}, head: {} })]) {
        const memory = new Map(), journal = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
        const broken = f.create({ journal, fetch: async () => new Response(body, { headers: { 'Content-Type': 'application/json' } }) });
        await assert.rejects(() => broken.write(create('Malformed bytes fixture')), /unconfirmed/); assert.ok(broken.pending()); broken.close();
      }
    });
    await check('Bounded session timeout cannot dispatch after a late session answer', async () => {
      const originalTimer = global.setTimeout; let proceed, calls = 0;
      const late = f.create({ session: () => new Promise(resolve => { proceed = resolve; }), fetch: async () => { calls++; return Response.json({}); } });
      try {
        global.setTimeout = (fn, ms, ...args) => originalTimer(fn, ms === 30000 ? 5 : ms, ...args);
        await assert.rejects(() => late.write(create('Timed out session')), /unconfirmed/);
      } finally { global.setTimeout = originalTimer; }
      proceed({ actorId: f.actor, token: f.token }); await new Promise(resolve => originalTimer(resolve, 10));
      assert.equal(calls, 0); assert.equal(f.memory.size, 0); late.close();
    });
  } finally {
    client.close(); await f.close();
    const report = { checkedAt: new Date().toISOString(), ok: checks.length === 18 && checks.every(row => row.status === 'PASS'),
      scope: 'Isolated PGlite + actual client, draft/read/release gateways and SQL. Synthetic session only; no account, live network or deployment.', checks };
    if (out) fs.writeFileSync(path.join(out, 'workflow-results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
