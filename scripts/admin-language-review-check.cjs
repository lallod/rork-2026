const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const root = path.resolve(__dirname, '..');
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (cache.has(file)) return cache.get(file);
  assert.ok(file.startsWith(root + path.sep) && file.endsWith('.ts'));
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const wire = load('packages/shared/src/languageDraftContract.ts');
const readWire = load('packages/shared/src/languageDraftReadContract.ts');
const { createLanguageDraftHandler } = load('supabase/candidates/c02-language-drafts/gateway.ts');
const { createLanguageDraftReadHandler } = load('supabase/candidates/c02-language-drafts/readGateway.ts');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const textId = n => `runtime.${n.toString(16).padStart(64, '0')}`;
const base = { locale: 'ckb-IQ', catalogHash: 'c'.repeat(64), mappingHash: 'd'.repeat(64) };
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const checks = [];
let sequence = 100;
const envelope = operation => ({ format: wire.LANGUAGE_DRAFT_FORMAT, operation, requestId: id(sequence++) });
const reviewInput = () => ({ kind: 'external-review', reviewer: 'Isolated reviewer fixture', evidenceHash: 'e'.repeat(64),
  reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } });
const change = (n = 1, value = 'Revised {{name}}') => ({ id: textId(n), field: 'translation', value });
const create = (changes = [change()]) => ({ ...envelope('create'), base, changes });
const command = (receipt, operation, extra = {}) => ({ ...envelope(operation), draftId: receipt.result.draftId,
  expectedRevision: receipt.result.revision, ...extra });
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const db = new PGlite();
  const sql = async (text, args = []) => (await db.query(text, args)).rows;
  const tables = ['language_private.catalog_versions', 'language_private.registry', 'language_private.drafts',
    'language_private.revisions', 'language_private.receipts', 'language_private.create_intents', 'public.admin_actions'];
  const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async table => [table,
    sha(JSON.stringify(await sql(`select to_jsonb(t) as row from ${table} t order by to_jsonb(t)::text collate "C"`)))])));
  // The only profile is an in-memory fixture. No Auth user or network client is created.
  const execute = async (payload, rpc = 'admin_language_draft_command', claims = { sub: id(1), role: 'authenticated' }) => {
    await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
    await db.exec('set role authenticated');
    try { return (await sql(`select public.${rpc}($1::jsonb) value`, [JSON.stringify(payload)]))[0].value; }
    finally { await db.exec('reset role'); }
  };
  const denied = async (payload, message, claims) => {
    const before = await snapshot();
    await assert.rejects(() => execute(payload, 'admin_language_draft_command', claims), error => error.message === message);
    assert.deepEqual(await snapshot(), before, 'Denied request must leave every draft/evidence/receipt/audit unchanged');
  };
  const handler = createLanguageDraftHandler({ authorize: async () => ({ execute: async payload => {
    try { return { data: await execute(payload), error: null }; }
    catch (error) { return { data: null, error: { code: error.code, message: error.message } }; }
  } }) });
  const send = async payload => {
    const response = await handler(new Request('https://fixture.invalid', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }));
    const body = await response.json(); assert.equal(response.status, 200, JSON.stringify(body)); return body;
  };
  const check = async (name, fn) => {
    try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  let created, submitted, recorded, approved, recordRequest;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${id(1)}','super_admin','active',null,false);`);
    await check('Candidate schema/read companion compile without changing the six-table boundary', async () => {
      await db.exec(fs.readFileSync('supabase/candidates/c02-language-drafts/schema.sql', 'utf8'));
      await db.exec(fs.readFileSync('supabase/candidates/c02-language-drafts/read.sql', 'utf8'));
      assert.equal((await sql("select count(*)::int n from pg_tables where schemaname='language_private'"))[0].n, 6);
    });
    const classes = ['general', 'auth', 'safety', 'legal', 'billing', 'deletion'];
    const entries = Object.fromEntries(classes.map((reviewClass, n) => [textId(n + 1),
      { source: 'Hello {{name}}', translation: 'Hello {{name}}', reviewReady: true, reviewOnly: false, reviewClass }]));
    entries[textId(7)] = { ...entries[textId(1)], reviewReady: false };
    entries[textId(8)] = { ...entries[textId(1)], reviewClass: 'unknown' };
    entries[textId(9)] = { ...entries[textId(1)], reviewOnly: true };
    entries[`resource.${'a'.repeat(64)}`] = { ...entries[textId(1)] };
    await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
      [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify(entries)]);
    await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
    await check('Current real source catalog is still review-blocked, not silently approved', () => {
      for (const locale of createDraftCatalogBundle().locales) {
        assert.equal(locale.draftEnabled, false);
        assert.ok(Object.values(locale.entries).every(row => row.reviewReady === false));
      }
    });
    await check('Review regression is registered as a local check without a live connection', () => {
      const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_draft_review');
      assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/admin-language-review-check.cjs');
    });
    await check('Review command parses and its full proof is part of canonical intent', () => {
      const request = { ...envelope('record-review'), draftId: id(20), expectedRevision: 2, snapshotHash: 'f'.repeat(64), review: reviewInput() };
      const parse = value => wire.decodeLanguageDraftCommand(JSON.stringify(value));
      assert.deepEqual(parse(request).command, request);
      const reversed = { ...request, review: Object.fromEntries(Object.entries(request.review).reverse()) };
      assert.equal(parse(request).canonicalPayload, parse(reversed).canonicalPayload);
      for (const [key, value] of [['kind', 'self-review'], ['reviewer', 'Another reviewer'], ['evidenceHash', 'a'.repeat(64)], ['reviewedAt', '2026-01-01T00:00:00.000Z']]) {
        assert.notEqual(parse(request).canonicalPayload, parse({ ...request, review: { ...request.review, [key]: value } }).canonicalPayload);
      }
      assert.equal(wire.languageDraftTransition('submitted', 'record-review'), 'submitted');
      for (const state of ['draft', 'approved', 'archived', null]) assert.throws(() => wire.languageDraftTransition(state, 'record-review'));
    });
    await check('Proof shape, dates, Unicode, confirmations and unknown authority fail closed in both decoders', async () => {
      const template = { ...envelope('record-review'), draftId: id(20), expectedRevision: 2, snapshotHash: 'f'.repeat(64), review: reviewInput() };
      const cases = [
        { ...template, isApproved: true }, { ...template, snapshotHash: 'bad' },
        ...[{ kind: 'automated' }, { reviewer: '' }, { reviewer: 'x'.repeat(201) }, { reviewer: 'bad\u0000' },
          { evidenceHash: 'bad' }, { reviewedAt: '2026-02-30T12:00:00.000Z' }, { reviewedAt: '2026-01-01T24:00:00.000Z' },
          { reviewedAt: '2026-01-01' }, { approved: true }, { confirmations: { linguistic: true, context: true, critical: false } },
          { confirmations: { linguistic: true, context: true } }, { confirmations: { linguistic: 'true', context: true, critical: true } }]
          .map(patch => ({ ...template, review: { ...template.review, ...patch } })),
      ];
      for (const payload of cases) {
        assert.throws(() => wire.decodeLanguageDraftCommand(JSON.stringify(payload)));
        // PostgreSQL rejects embedded NUL at JSON parsing, before the RPC runs.
        if (payload.review.reviewer.includes('\u0000')) continue;
        await denied(payload, 'INVALID_REQUEST');
      }
    });
    await check('Comment-only, unmapped, unknown-risk and external resource drafts cannot submit', async () => {
      const changes = [[{ ...change(), field: 'comment', value: 'Only a note' }], [change(7)], [change(8)], [change(9)],
        [{ ...change(), id: `resource.${'a'.repeat(64)}` }]];
      for (const cells of changes) {
        const draft = await send(create(cells)); await denied(command(draft, 'submit'), 'REVIEW_NOT_READY');
      }
    });
    await check('Submit locks the exact content revision without recording human approval', async () => {
      created = await send(create([change(1), change(2)])); submitted = await send(command(created, 'submit'));
      assert.equal(submitted.result.state, 'submitted'); assert.equal(submitted.result.revision, 2);
      assert.equal(submitted.result.snapshotHash, created.result.snapshotHash);
      assert.equal(submitted.result.reviewEvidenceId, undefined);
      await denied(command(submitted, 'edit', { base, changes: [change(1, 'Changed {{name}}')] }), 'INVALID_TRANSITION');
      await denied(command(submitted, 'approve', { reviewEvidenceId: id(40) }), 'REVIEW_EVIDENCE_INVALID');
    });
    await check('Stale review revision/hash and implausible proof dates cannot record evidence', async () => {
      const make = () => command(submitted, 'record-review', { snapshotHash: submitted.result.snapshotHash, review: reviewInput() });
      await denied({ ...make(), expectedRevision: 1 }, 'REVISION_CONFLICT');
      await denied({ ...make(), snapshotHash: 'a'.repeat(64) }, 'REVIEW_SNAPSHOT_CONFLICT');
      for (const reviewedAt of ['2020-01-01T00:00:00.000Z', new Date(Date.now() + 600000).toISOString()]) {
        const payload = make(); payload.review.reviewedAt = reviewedAt; await denied(payload, 'REVIEW_EVIDENCE_INVALID');
      }
    });
    await check('Review intake binds an immutable attestation to content/revision and produces minimal audit', async () => {
      recordRequest = command(submitted, 'record-review', { snapshotHash: submitted.result.snapshotHash, review: reviewInput() });
      recorded = await send(recordRequest);
      assert.equal(recorded.result.state, 'submitted'); assert.equal(recorded.result.revision, 3);
      assert.match(recorded.result.reviewEvidenceId, /^[a-f0-9-]{36}$/);
      const proof = (await sql('select review_evidence from language_private.revisions where draft_id=$1 and revision=3', [created.result.draftId]))[0].review_evidence;
      assert.equal(proof.reviewedRevision, 2); assert.equal(proof.recordedRevision, 3);
      assert.equal(proof.recordedBy, id(1)); assert.equal(proof.snapshotHash, submitted.result.snapshotHash);
      assert.deepEqual(proof.review, recordRequest.review);
      const audit = (await sql('select metadata from public.admin_actions where id=$1', [recorded.result.auditId]))[0].metadata;
      assert.equal(audit.review_evidence_id, proof.id); assert.ok(!JSON.stringify(audit).includes('reviewer'));
      const before = await snapshot(); const replay = await send(recordRequest);
      assert.equal(replay.replayed, true); assert.deepEqual(replay.result, recorded.result); assert.deepEqual(await snapshot(), before);
    });
    await check('No other proof or modified replay can approve the draft', async () => {
      await denied(command(recorded, 'approve', { reviewEvidenceId: id(40) }), 'REVIEW_EVIDENCE_INVALID');
      await denied({ ...recordRequest, review: { ...recordRequest.review, reviewer: 'Altered' } }, 'IDEMPOTENCY_CONFLICT');
    });
    await check('Approval persists the exact proof but does not activate any language', async () => {
      const before = (await snapshot())['language_private.registry'];
      approved = await send(command(recorded, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId }));
      assert.equal(approved.result.state, 'approved'); assert.equal(approved.result.revision, 4);
      assert.equal(approved.result.snapshotHash, created.result.snapshotHash);
      assert.equal(approved.result.reviewEvidenceId, recorded.result.reviewEvidenceId);
      assert.equal((await snapshot())['language_private.registry'], before);
      await denied(command(approved, 'edit', { base, changes: [change()] }), 'INVALID_TRANSITION');
    });
    await check('Read/history recover proof identity; history never exposes the reviewer document metadata', async () => {
      const gateway = createLanguageDraftReadHandler({ authorize: async () => ({ execute: async query => ({
        data: await execute(query, 'admin_language_draft_read'), error: null,
      }) }) });
      const read = async query => {
        const response = await gateway(new Request('https://fixture.invalid', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(query) }));
        const body = await response.json(); assert.equal(response.status, 200, JSON.stringify(body)); return body;
      };
      const result = await read({ format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'read', draftId: created.result.draftId, revision: 4, after: null, limit: 50 });
      assert.equal(result.revision.reviewEvidenceId, recorded.result.reviewEvidenceId);
      assert.deepEqual(result.revision.reviewEvidence.review, recordRequest.review);
      const history = await read({ format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'history', draftId: created.result.draftId, before: null, limit: 50 });
      assert.equal(history.items[0].reviewEvidenceId, recorded.result.reviewEvidenceId);
      assert.ok(!JSON.stringify(history).includes(recordRequest.review.reviewer));
      assert.ok(!JSON.stringify(history).includes(recordRequest.review.evidenceHash));
      const query = { format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'read', draftId: created.result.draftId, revision: 4, after: null, limit: 50 };
      for (const patch of [{ snapshotHash: 'a'.repeat(64) }, { recordedRevision: 2 }, { id: id(40) }]) {
        assert.throws(() => readWire.projectLanguageDraftRead({ ...result, revision: { ...result.revision,
          reviewEvidence: { ...result.revision.reviewEvidence, ...patch } } }, query));
      }
    });
    await check('Reopen/edit/resubmit removes the former approval even if content is later identical', async () => {
      const reopened = await send(command(approved, 'reopen', { reason: 'Correct context before approval' }));
      const row = (await sql('select reason,review_evidence from language_private.revisions where draft_id=$1 and revision=$2', [reopened.result.draftId, reopened.result.revision]))[0];
      assert.equal(row.reason, 'Correct context before approval'); assert.equal(row.review_evidence, null);
      const edited = await send(command(reopened, 'edit', { base, changes: [change(1, 'Temporary revision {{name}}')] }));
      const restored = await send(command(edited, 'edit', { base, changes: [change(1)] }));
      assert.notEqual(edited.result.snapshotHash, approved.result.snapshotHash);
      const again = await send(command(restored, 'submit'));
      assert.equal(again.result.snapshotHash, approved.result.snapshotHash);
      await denied(command(again, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId }), 'REVIEW_EVIDENCE_INVALID');
      const replay = await send(recordRequest);
      assert.equal(replay.result.revision, 3); assert.equal(replay.head.revision, again.result.revision);
      assert.equal(replay.head.state, 'submitted');
      submitted = again;
    });
    await check('Disabled source blocks new review actions, but reopen remains available', async () => {
      await db.exec('update language_private.registry set draft_enabled=false');
      try {
        await denied(command(submitted, 'record-review', { snapshotHash: submitted.result.snapshotHash, review: reviewInput() }), 'STALE_CATALOG');
        await denied(command(submitted, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId }), 'STALE_CATALOG');
        const reopened = await send(command(submitted, 'reopen', { reason: 'Source disabled' }));
        assert.equal(reopened.result.state, 'draft'); created = reopened;
      } finally { await db.exec('update language_private.registry set draft_enabled=true'); }
    });
    await check('All six review classes need every explicit human confirmation', async () => {
      for (let n = 1; n <= classes.length; n++) {
        const draft = await send(create([change(n, `Class ${n} {{name}}`)]));
        const ready = await send(command(draft, 'submit'));
        for (const key of ['linguistic', 'context', 'critical']) {
          const input = reviewInput(); input.confirmations[key] = false;
          await denied(command(ready, 'record-review', { snapshotHash: ready.result.snapshotHash, review: input }), 'INVALID_REQUEST');
        }
      }
    });
    await check('Revoked role, inactive profile and caller identity cannot record or replay review', async () => {
      for (const claims of [{ sub: id(2), role: 'authenticated' }, { sub: id(1), role: 'service_role' }, { role: 'authenticated' }]) {
        await denied(recordRequest, claims.sub ? 'FORBIDDEN' : 'UNAUTHORIZED', claims);
      }
      await db.exec("update public.profiles set status='suspended'");
      try { await denied(recordRequest, 'FORBIDDEN'); }
      finally { await db.exec("update public.profiles set status='active'"); }
    });
    await check('Audit and receipt failure roll back review evidence, state and head together', async () => {
      submitted = await send(command(created, 'submit'));
      for (const table of ['admin_actions', 'language_private.receipts']) {
        const payload = command(submitted, 'record-review', { snapshotHash: submitted.result.snapshotHash, review: reviewInput() });
        await db.exec(`create or replace function public.fail_review_test() returns trigger language plpgsql as $$ begin raise exception 'fixture failure'; end $$;
          create trigger fail_review_test before insert on ${table} for each row execute function public.fail_review_test()`);
        try { await denied(payload, 'DRAFT_UNAVAILABLE'); }
        finally { await db.exec(`drop trigger fail_review_test on ${table}`); }
      }
    });
    await check('Same-revision contenders cannot overwrite the first recorded proof', async () => {
      const a = command(submitted, 'record-review', { snapshotHash: submitted.result.snapshotHash, review: reviewInput() });
      const b = { ...a, requestId: id(sequence++), review: { ...a.review, reviewer: 'Competing fixture' } };
      const first = await send(a); await denied(b, 'REVISION_CONFLICT');
      const value = (await sql('select review_evidence from language_private.revisions where draft_id=$1 and revision=$2', [first.result.draftId, first.result.revision]))[0].review_evidence;
      assert.equal(value.review.reviewer, a.review.reviewer);
      recorded = first;
      // Sequential contenders prove CAS, not independent concurrent PostgreSQL connections.
    });
    await check('An old timestamp is not accepted for a newly submitted revision', async () => {
      const payload = command(recorded, 'record-review', { snapshotHash: recorded.result.snapshotHash,
        review: { ...reviewInput(), reviewedAt: new Date(Date.parse(recorded.result.committedAt) - 1).toISOString() } });
      await denied(payload, 'REVIEW_EVIDENCE_INVALID');
    });
    await check('A new self-review supersedes earlier evidence; proof cannot transfer to another draft', async () => {
      const previous = recorded;
      recorded = await send(command(recorded, 'record-review', { snapshotHash: recorded.result.snapshotHash,
        review: { ...reviewInput(), kind: 'self-review' } }));
      assert.notEqual(recorded.result.reviewEvidenceId, previous.result.reviewEvidenceId);
      await denied(command(recorded, 'approve', { reviewEvidenceId: previous.result.reviewEvidenceId }), 'REVIEW_EVIDENCE_INVALID');
      const another = await send(create([change(1, 'Different draft {{name}}')]));
      const otherSubmitted = await send(command(another, 'submit'));
      await denied(command(otherSubmitted, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId }), 'REVIEW_EVIDENCE_INVALID');
    });
    await check('Replacing the trusted source prevents approval of an already reviewed draft', async () => {
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [id(11), base.locale, 'a'.repeat(64), base.mappingHash, JSON.stringify(entries)]);
      await sql('update language_private.registry set catalog_id=$1', [id(11)]);
      try {
        await denied(command(recorded, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId }), 'STALE_CATALOG');
        await denied(command(recorded, 'record-review', { snapshotHash: recorded.result.snapshotHash, review: reviewInput() }), 'STALE_CATALOG');
      } finally { await sql('update language_private.registry set catalog_id=$1', [id(10)]); }
    });
    await check('Approval is atomic when either its audit or its receipt cannot be stored', async () => {
      for (const table of ['admin_actions', 'language_private.receipts']) {
        const payload = command(recorded, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId });
        await db.exec(`create trigger fail_review_test before insert on ${table} for each row execute function public.fail_review_test()`);
        try { await denied(payload, 'DRAFT_UNAVAILABLE'); }
        finally { await db.exec(`drop trigger fail_review_test on ${table}`); }
      }
    });
    await check('Malformed review receipts and private extras are rejected or stripped at the gateway', async () => {
      const payload = command(recorded, 'approve', { reviewEvidenceId: recorded.result.reviewEvidenceId });
      const receipt = await send(payload);
      const request = () => new Request('https://fixture.invalid', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      for (const patch of [{ reviewEvidenceId: id(40) }, { reviewEvidenceId: null }, { state: 'submitted' }]) {
        const broken = createLanguageDraftHandler({ authorize: async () => ({ execute: async () => ({ data: {
          ...receipt, result: { ...receipt.result, ...patch } }, error: null }) }) });
        const response = await broken(request()); assert.equal(response.status, 503);
        assert.ok(!(await response.text()).includes(recorded.result.reviewEvidenceId));
      }
      const extra = createLanguageDraftHandler({ authorize: async () => ({ execute: async () => ({ data: {
        ...receipt, private: 'fixture-secret', result: { ...receipt.result, review: { reviewer: 'fixture-secret' } } }, error: null }) }) });
      const response = await extra(request()); assert.equal(response.status, 200);
      assert.ok(!(await response.text()).includes('fixture-secret'));
      approved = receipt;
    });
    await check('Historical proof remains pinned; list projection omits proof and reviewer details', async () => {
      const readQuery = { format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'read', draftId: approved.result.draftId,
        revision: recorded.result.revision, after: null, limit: 50 };
      const value = await execute(readQuery, 'admin_language_draft_read');
      const result = readWire.projectLanguageDraftRead(value, readQuery);
      assert.equal(result.revision.state, 'submitted');
      assert.equal(result.revision.reviewEvidenceId, recorded.result.reviewEvidenceId);
      assert.equal(result.draft.state, 'approved');
      for (const patch of [{ recordedBy: id(2) }, { recordedRevision: result.revision.revision - 1 }]) {
        assert.throws(() => readWire.projectLanguageDraftRead({ ...value, revision: { ...value.revision,
          reviewEvidence: { ...value.revision.reviewEvidence, ...patch } } }, readQuery));
      }
      const listQuery = { format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'list', locale: base.locale, state: 'all', after: null, limit: 50 };
      const list = readWire.projectLanguageDraftRead(await execute(listQuery, 'admin_language_draft_read'), listQuery);
      assert.ok(!JSON.stringify(list).includes('reviewEvidence'));
      assert.ok(!JSON.stringify(list).includes('reviewer'));
    });
    await check('Archiving an approved draft clears current proof and cannot be reversed by a review command', async () => {
      const archived = await send(command(approved, 'archive', { reason: 'Local fixture complete' }));
      assert.equal(archived.result.state, 'archived'); assert.equal(archived.result.reviewEvidenceId, undefined);
      for (const op of ['submit', 'record-review', 'approve', 'reopen']) {
        const extra = op === 'record-review' ? { snapshotHash: archived.result.snapshotHash, review: reviewInput() }
          : op === 'approve' ? { reviewEvidenceId: recorded.result.reviewEvidenceId }
          : op === 'reopen' ? { reason: 'Not permitted' } : {};
        await denied(command(archived, op, extra), 'INVALID_TRANSITION');
      }
      const query = { format: readWire.LANGUAGE_DRAFT_READ_FORMAT, operation: 'history', draftId: archived.result.draftId, before: null, limit: 50 };
      const history = await execute(query, 'admin_language_draft_read');
      history.items[0].reviewEvidenceId = recorded.result.reviewEvidenceId;
      assert.throws(() => readWire.projectLanguageDraftRead(history, query));
    });
    await check('Proof records are immutable and client roles cannot read/write private tables directly', async () => {
      await assert.rejects(() => db.exec("update language_private.revisions set review_evidence=null where review_evidence is not null"), /IMMUTABLE_HISTORY/);
      for (const role of ['anon', 'authenticated', 'service_role']) {
        assert.equal((await sql("select has_table_privilege($1,'language_private.revisions','SELECT,INSERT,UPDATE,DELETE') allowed", [role]))[0].allowed, false);
      }
      assert.equal((await sql('select count(*)::int n from profiles'))[0].n, 1);
      assert.equal((await sql("select count(*)::int n from information_schema.tables where table_schema='auth'"))[0].n, 0);
    });
  } catch (error) {
    if (!checks.some(row => row.status === 'FAIL')) checks.push({ name: 'Setup', status: 'FAIL', detail: error.message });
  } finally { await db.close(); }
  const files = ['packages/shared/src/languageDraftContract.ts', 'packages/shared/src/languageDraftReadContract.ts',
    'supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
    'supabase/candidates/c02-language-drafts/gateway.ts', 'scripts/admin-language-review-check.cjs'];
  const report = { checkedAt: new Date().toISOString(), scope: 'Local PGlite, real candidate handlers and isolated claims; no Auth/login, live change, UI, signature verification or activation.',
    ok: checks.every(row => row.status === 'PASS'), checks,
    sources: files.map(file => ({ file, sha256: sha(fs.readFileSync(file)) })) };
  if (out) {
    fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'review-results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
