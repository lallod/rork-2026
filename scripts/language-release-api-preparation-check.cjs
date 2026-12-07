const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { prepareLanguageReleaseCommand } = load('supabase/candidates/c02-language-release/apiPreparation.ts');
const { createPostgresLanguageRepository } = load('supabase/candidates/c02-language-release/repository.ts');
const { createLanguageReleaseCandidate } = load('supabase/candidates/c02-language-release/service.ts');
const { createLanguageReleaseGateway } = load('supabase/candidates/c02-language-release/gateway.ts');
const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
const checks = [], copy = value => JSON.parse(JSON.stringify(value));
let serial = 7000;
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    assert.ok(!fs.existsSync(path.join(out, 'checks.json')), 'Preserve the previous attempt; select a new output directory');
  }
  const f = await fixture(), client = f.create(), build = f.config.build;
  let completed = false;
  const actor = { subject: f.actor, role: 'authenticated', aal: 'aal1', expiresAt: Date.now() / 1000 + 3600 };
  const statements = [];
  const pool = { acquire: async () => {
    await f.db.exec('set role language_release_executor');
    return { query: (text, values) => { statements.push(text); return f.db.query(text, values); },
      release: async discard => { if (discard) await f.db.exec('rollback'); await f.db.exec('reset role'); } };
  } };
  const adapter = createPostgresLanguageRepository(build, { pool, authenticate: async () => actor, sha256: async value => sha(value) });
  const execute = createLanguageReleaseCandidate(build, adapter.repository);
  const command = (operation, extra = {}) => ({ format: 'kurdlove.language-release-command.v1', requestId: id(serial++),
    scope: build.scope, expectedSequence: 0, reason: 'C02 isolated preparation acceptance', operation, ...extra });
  const snapshot = async () => {
    const tables = (await f.sql(`select schemaname,tablename from pg_tables
      where schemaname in ('language_private','language_release_private') order by 1,2`));
    const rows = {};
    for (const { schemaname, tablename } of tables) {
      assert.match(schemaname + '.' + tablename, /^[a-z_.]+$/);
      rows[schemaname + '.' + tablename] = sha(JSON.stringify(await f.sql(
        `select to_jsonb(t) row from ${schemaname}.${tablename} t order by to_jsonb(t)::text collate "C"`)));
    }
    return rows;
  };
  const prepare = (value, patch = {}, identity = actor) => adapter.repository.transact(build.scope, async tx => {
    // Deliberately provide write methods that explode. The candidate must never call them.
    const forbidden = () => { throw new Error('A preparation attempted a database mutation'); };
    const reads = { ...tx, saveArtifact: forbidden, appendAudit: forbidden, writeRelease: forbidden,
      saveReceipt: forbidden, ...patch };
    for (const [key, value] of Object.entries(patch)) if (typeof value === 'function') reads[key] = (...args) => value(tx, ...args);
    return prepareLanguageReleaseCommand(build, typeof value === 'string' ? value : JSON.stringify(value), identity, reads);
  });
  const denied = async (value, patch = {}, code, identity) => {
    const before = await snapshot();
    await assert.rejects(() => prepare(value, patch, identity), error => !code || error.code === code);
    assert.deepEqual(await snapshot(), before);
  };
  const check = async (name, run) => {
    try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  const evidence = new TextEncoder().encode('PRIVATE C02 API PREPARATION REVIEW BYTES');
  const approved = async label => {
    let saved;
    const refresh = async result => { saved = await loadSavedLanguageDraft(client, result.draftId, () => true); };
    const change = (operation, extra = {}) => client.write({ operation, draftId: saved.draft.draftId,
      expectedRevision: saved.draft.revision, ...extra });
    await refresh(await client.write({ operation: 'create', base: f.config.base, changes: [
      { id: f.proposal.changes[0].id, field: 'translation', value: label },
      { id: f.proposal.changes[0].id, field: 'comment', value: 'PRIVATE REVIEW COMMENT' },
    ] }));
    await refresh(await change('submit'));
    await client.upload({ draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, sha256: sha(evidence) }, evidence);
    await refresh(await change('record-review', { snapshotHash: saved.draft.snapshotHash,
      review: { kind: 'self-review', reviewer: 'Isolated C02 reviewer', evidenceHash: sha(evidence),
        reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } }));
    await refresh(await change('approve', { reviewEvidenceId: saved.revision.reviewEvidenceId }));
    return saved;
  };
  const parity = async (cmd, preparation) => {
    assert.equal(preparation.status, 'prepared');
    const result = await execute(JSON.stringify(cmd));
    assert.deepEqual(preparation.proposed, result);
    if (!preparation.writes) { assert.equal(result.replayed, true); return result; }
    const { writes } = preparation;
    assert.deepEqual((await f.sql('select value from language_release_private.heads where scope=$1', [build.scope]))[0].value, writes.head);
    assert.deepEqual((await f.sql('select event from language_release_private.audit where scope=$1 and request_id=$2', [build.scope, cmd.requestId]))[0].event, writes.audit);
    assert.deepEqual((await f.sql('select receipt from language_release_private.receipts where scope=$1 and request_id=$2', [build.scope, cmd.requestId]))[0].receipt, writes.receipt);
    if (writes.artifact) assert.deepEqual((await f.sql('select artifact from language_release_private.artifacts where scope=$1 and sha256=$2',
      [build.scope, writes.artifact.pin.sha256]))[0].artifact, writes.artifact);
    return result;
  };
  try {
    const first = await approved('First isolated translation');
    const firstCmd = command('activate', { draftId: first.draft.draftId, revision: first.draft.revision });
    await check('Invalid command, added authority and wrong build scope fail before any read port', async () => {
      for (const raw of ['not-json', 'x'.repeat(8193), JSON.stringify({ ...firstCmd, admin: true }),
        JSON.stringify({ ...firstCmd, scope: 'f'.repeat(64) })]) {
        let reads = 0;
        await assert.rejects(() => prepareLanguageReleaseCommand(build, raw, actor, new Proxy({}, { get() { reads++; throw new Error('Unexpected port read'); } })));
        assert.equal(reads, 0);
      }
    });
    await check('Expired, missing or wrong-role verified identity cannot enter the read ports', async () => {
      for (const identity of [null, { ...actor, subject: 'not-uuid' }, { ...actor, role: 'service_role' },
        { ...actor, expiresAt: 0 }, { ...actor, aal: 'bypass' }]) {
        let reads = 0;
        await assert.rejects(() => prepareLanguageReleaseCommand(build, JSON.stringify(firstCmd), identity,
          new Proxy({}, { get() { reads++; throw new Error('Unexpected port read'); } })), { code: 'RELEASE_UNAVAILABLE' });
        assert.equal(reads, 0);
      }
    });
    await check('Verified session and current database actor must match', async () => {
      await denied(firstCmd, { authorize: async () => ({ actorId: id(2) }) }, 'RELEASE_UNAVAILABLE');
    });
    await check('The existing disabled-scope and current-role guards still refuse preparation', async () => {
      await f.db.exec('update language_release_private.scopes set enabled=false');
      try { await denied(firstCmd, {}, 'RELEASE_UNAVAILABLE'); }
      finally { await f.db.exec('update language_release_private.scopes set enabled=true'); }
      await f.db.exec("update public.profiles set role='user'");
      try { await denied(firstCmd, {}, 'RELEASE_UNAVAILABLE'); }
      finally { await f.db.exec("update public.profiles set role='super_admin'"); }
    });
    let firstPreparation;
    await check('Real draft approval and retained bytes feed the unchanged producer without a persistence write', async () => {
      const before = await snapshot(), start = statements.length;
      firstPreparation = await prepare(firstCmd);
      assert.deepEqual(await snapshot(), before);
      assert.ok(statements.slice(start).every(query => !/^\s*(insert|update|delete)\b/i.test(query)));
      assert.equal(firstPreparation.status, 'prepared'); assert.equal(firstPreparation.proposed.replayed, false);
      assert.equal(firstPreparation.observations.actorId, f.actor);
      assert.equal(firstPreparation.observations.head.sequence, 0);
      assert.equal(firstPreparation.observations.receipt, null);
      assert.equal(firstPreparation.observations.sources.length, 1);
      assert.equal(firstPreparation.writes.head.sequence, 1);
    });
    await check('The observation binds exact draft, catalog, reviewed bytes and approval identities', async () => {
      const source = firstPreparation.observations.sources[0];
      assert.equal(source.saved.draft.draftId, first.draft.draftId);
      assert.equal(source.saved.revision.revision, 4);
      assert.equal(source.saved.revision.reviewEvidence.id, first.revision.reviewEvidenceId);
      assert.equal(source.saved.revision.reviewEvidence.reviewedRevision, 2);
      assert.equal(source.snapshotDigest, first.draft.snapshotHash);
      assert.equal(source.catalog.catalogHash, build.sourceHash);
      assert.equal(source.catalog.mappingHash, f.config.base.mappingHash);
      assert.deepEqual(source.evidence, { sha256: sha(evidence), bytes: evidence.length });
      assert.deepEqual(firstPreparation.observations.build, build);
    });
    await check('Private evidence bytes are not copied into a proposal or public language package', async () => {
      assert.ok(!JSON.stringify(firstPreparation).includes(new TextDecoder().decode(evidence)));
      const body = firstPreparation.writes.artifact.body;
      for (const value of ['PRIVATE', first.draft.draftId, first.revision.reviewEvidenceId, sha(evidence), 'Isolated C02 reviewer']) {
        assert.ok(!body.includes(value));
      }
      assert.equal(firstPreparation.writes.artifact.pin.sha256, sha(body));
    });
    await check('Returned proposals are detached from inputs and subsequent preparations', async () => {
      const before = copy(firstPreparation); firstPreparation.writes.artifact.body = 'mutated output';
      firstPreparation.observations.sources[0].saved.cells[0].value = 'mutated output';
      assert.deepEqual(await prepare(firstCmd), before); firstPreparation = before;
    });
    await check('Missing, corrupted and oversized retained evidence still fail the real producer', async () => {
      for (const value of [null, new Uint8Array(), new TextEncoder().encode('corrupt'), new Uint8Array(10 * 1024 * 1024 + 1)]) {
        await denied(firstCmd, { readEvidence: async () => value }, 'EVIDENCE_UNAVAILABLE');
      }
    });
    await check('Wrong source identity, unapproved state and altered cells cannot be prepared', async () => {
      for (const patch of [saved => ({ ...saved, draft: { ...saved.draft, draftId: id(99) } }),
        saved => ({ ...saved, draft: { ...saved.draft, state: 'submitted' } }),
        saved => ({ ...saved, revision: { ...saved.revision, reviewEvidence: null } }),
        saved => ({ ...saved, cells: saved.cells.map(cell => cell.field === 'translation' ? { ...cell, value: 'Altered cell' } : cell) })]) {
        await denied(firstCmd, { loadDraft: async (tx, ...args) => patch(await tx.loadDraft(...args)) });
      }
    });
    await check('Stale catalog, review-only entries and wrong runtime mappings remain rejected', async () => {
      for (const patch of [catalog => ({ ...catalog, current: false }), catalog => ({ ...catalog, mappingHash: 'f'.repeat(64) }),
        catalog => ({ ...catalog, entries: Object.fromEntries(Object.entries(catalog.entries).map(([key, entry]) => [key, { ...entry, reviewOnly: true }])) }),
        catalog => ({ ...catalog, entries: Object.fromEntries(Object.entries(catalog.entries).map(([key, entry]) => [key, { ...entry, source: 'Outside this build' }])) })]) {
        await denied(firstCmd, { loadCatalog: async (tx, ...args) => patch(await tx.loadCatalog(...args)) });
      }
    });
    await check('Invalid snapshot and hashing responses cannot produce a success-shaped proposal', async () => {
      await denied(firstCmd, { snapshotDigest: async () => 'f'.repeat(64) }, 'SNAPSHOT_MISMATCH');
      await denied(firstCmd, { snapshotDigest: async () => 'not-hash' }, 'RELEASE_UNAVAILABLE');
      await denied(firstCmd, { sha256: async () => 'not-hash' }, 'RELEASE_UNAVAILABLE');
    });
    await check('Session expiry during production rejects the proposal and performs no write', async () => {
      const originalNow = Date.now;
      try {
        await denied(firstCmd, { sha256: async (tx, value) => {
          const digest = await tx.sha256(value); Date.now = () => (actor.expiresAt + 1) * 1000; return digest;
        } }, 'RELEASE_UNAVAILABLE');
      } finally { Date.now = originalNow; }
    });
    let firstResult;
    await check('First activation proposal exactly matches the existing atomic PostgreSQL adapter', async () => {
      firstResult = await parity(firstCmd, firstPreparation);
    });
    await check('Replay observes the actor-bound receipt without proposing a second write', async () => {
      const before = await snapshot(), prepared = await prepare(firstCmd);
      assert.equal(prepared.proposed.replayed, true); assert.equal(prepared.writes, null);
      assert.equal(prepared.observations.sources.length, 0);
      assert.equal(prepared.observations.receipt.intent, JSON.stringify(firstCmd));
      await parity(firstCmd, prepared); assert.deepEqual(await snapshot(), before);
    });
    await check('Same request ID with altered intent and stale sequence do not become preparations', async () => {
      await denied({ ...firstCmd, reason: 'Different intention' }, {}, 'IDEMPOTENCY_CONFLICT');
      await denied({ ...firstCmd, requestId: id(serial++) }, {}, 'RELEASE_CONFLICT');
    });
    const second = await approved('Second isolated translation');
    const secondCmd = command('activate', { expectedSequence: 1, draftId: second.draft.draftId, revision: second.draft.revision });
    let secondPreparation;
    await check('Replacing a release observes and validates both new and previous approved sources', async () => {
      const before = await snapshot(); secondPreparation = await prepare(secondCmd);
      assert.deepEqual(await snapshot(), before);
      assert.equal(secondPreparation.observations.sources.length, 2);
      assert.deepEqual(secondPreparation.observations.sources.map(source => source.saved.draft.draftId), [second.draft.draftId, first.draft.draftId]);
      assert.equal(secondPreparation.observations.artifacts[0].sha256, firstResult.result.release.active.sha256);
      assert.deepEqual(secondPreparation.writes.head.release.fallback, firstResult.result.release.active);
    });
    await check('An invalid prior approval cannot silently become the new offline fallback', async () => {
      await denied(secondCmd, { loadDraft: async (tx, draftId, revision) => {
        const value = await tx.loadDraft(draftId, revision);
        return draftId === first.draft.draftId ? { ...value, draft: { ...value.draft, state: 'archived' } } : value;
      } });
    });
    await check('Second activation proposal preserves exact artifact, audit, head and receipt parity', async () => {
      await parity(secondCmd, secondPreparation);
    });
    await check('A replay can distinguish its older result from the newer observed head', async () => {
      const prepared = await prepare(firstCmd);
      assert.equal(prepared.proposed.result.sequence, 1); assert.equal(prepared.proposed.head.sequence, 2);
      assert.equal(prepared.writes, null); await parity(firstCmd, prepared);
    });
    await check('Rollback rejects arbitrary packages and only proposes the recorded fallback', async () => {
      await denied(command('rollback', { expectedSequence: 2, targetSha256: 'f'.repeat(64) }), {}, 'INVALID_RELEASE');
      const cmd = command('rollback', { expectedSequence: 2, targetSha256: firstResult.result.release.active.sha256 });
      const before = await snapshot(), prepared = await prepare(cmd);
      assert.deepEqual(await snapshot(), before); assert.equal(prepared.observations.sources.length, 1);
      assert.equal(prepared.writes.head.release.fallback, null); await parity(cmd, prepared);
    });
    await check('Bundled fallback is a bounded head/audit/receipt proposal, never a fabricated package', async () => {
      const cmd = command('bundled', { expectedSequence: 3 }), before = await snapshot();
      const prepared = await prepare(cmd); assert.deepEqual(await snapshot(), before);
      assert.equal(prepared.writes.artifact, null); assert.equal(prepared.observations.sources.length, 0);
      assert.deepEqual(prepared.writes.head.release, { scope: build.scope, active: null, fallback: null });
      await parity(cmd, prepared);
      await denied(command('bundled', { expectedSequence: 4 }), {}, 'NO_CHANGE');
    });
    await check('Preparation has no route, SQL transport, signing key or authoritative commit result', async () => {
      const file = fs.readFileSync('supabase/candidates/c02-language-release/apiPreparation.ts', 'utf8');
      assert.doesNotMatch(file, /\bfetch\s*\(|\bquery\s*\(|\bprocess\.env\b|\bcreateHmac\b|\bDeno\.serve\b/);
      assert.equal(firstPreparation.status, 'prepared');
      for (const key of ['committed', 'signature', 'proof', 'accessToken', 'secret', 'sql']) assert.ok(!Object.hasOwn(firstPreparation, key));
      assert.match(fs.readFileSync('apps/web/app/admin/languageAdminDeployment.ts', 'utf8'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT: LanguageAdminConfiguration \| null = null/);
      assert.match(fs.readFileSync('rork-2026-main/expo/lib/i18n/languagePackRelease.ts', 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null/);
    });
    await check('The real gateway rejects preparation as a commit receipt without leaking private observations', async () => {
      const unavailable = async () => { throw new Error('Not used by this command'); };
      const gateway = createLanguageReleaseGateway(build, { enabled: true, adminOrigin: 'https://fixture.invalid', basePath: '/release' },
        { verify: async () => actor, sha256: async value => sha(value), connect: () => ({ execute: async () => firstPreparation,
          retainEvidence: unavailable, readState: unavailable }) });
      const response = await gateway(new Request('https://fixture.invalid/release/command', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://fixture.invalid' }, body: JSON.stringify(firstCmd) }));
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: 'RELEASE_UNAVAILABLE' });
    });
    completed = true;
  } finally {
    client.close(); await f.close();
    const report = { taskId: 'C02', status: completed && checks.every(check => check.status === 'PASS') ? 'LOCAL_PREPARATION_CHECKS_PASS' : 'FAIL',
      checks, limits: ['Read-only preparation, not an installed RPC adapter or a producer authorization proof.',
        'Uses PGlite and the existing SQL repository as a local oracle; no hosted Auth, PostgREST or real HTTP concurrency test.',
        'Source/role revalidation at atomic API commit, producer authentication, transport and deployment remain unimplemented.',
        'Fixture approval is not human Sorani acceptance. No hosted settings, keys, accounts, data or language activation changed.'] };
    if (out) fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
    process.stdout.write(JSON.stringify({ status: report.status, checks: checks.length, failed: checks.filter(check => check.status === 'FAIL') }, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
