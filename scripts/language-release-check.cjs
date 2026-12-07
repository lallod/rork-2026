const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const root = path.resolve(__dirname, '..');
const loaded = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (!path.extname(file)) file += '.ts';
  assert.ok(file.startsWith(root + path.sep) && file.endsWith('.ts'));
  if (loaded.has(file)) return loaded.get(file);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  loaded.set(file, module.exports); return module.exports;
}
const producer = load('supabase/candidates/c02-language-release/producer.ts');
const service = load('supabase/candidates/c02-language-release/service.ts');
const contract = load('packages/shared/src/languagePackContract.ts');
const { createLanguagePackLoader } = load('rork-2026-main/expo/lib/i18n/languagePackLoader.ts');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const textId = n => `runtime.${n.toString(16).padStart(64, '0')}`;
const copy = value => JSON.parse(JSON.stringify(value));
const build = { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0',
  locale: 'ckb-IQ', direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fonts-fixture',
  publicOrigin: 'https://fixture.invalid', sources: Array.from({ length: 55 }, (_, n) => `Source ${n + 1} {{name}}`) };
const base = { locale: build.locale, catalogHash: build.sourceHash, mappingHash: 'c'.repeat(64) };
const document = new TextEncoder().encode('PRIVATE ISOLATED REVIEW DOCUMENT');
const documentHash = sha(document);
let serial = 100;
const checks = [];
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const db = new PGlite();
  const sql = async (query, values = [], client = db) => (await client.query(query, values)).rows;
  let failAt = null, evidence = document, authorized = true, patchSaved = value => value, patchCatalog = value => value;
  const check = async (name, fn) => {
    try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  const command = (operation, extra = {}) => ({ format: service.LANGUAGE_RELEASE_COMMAND_FORMAT,
    requestId: id(serial++), scope: build.scope, expectedSequence: 0,
    reason: 'Isolated fixture acceptance', operation, ...extra });
  const snapshot = async () => (await sql(`select jsonb_build_object(
    'head',(select value from release_test.head),
    'artifacts',(select coalesce(jsonb_agg(value order by hash),'[]') from release_test.artifacts),
    'audit',(select coalesce(jsonb_agg(value order by sequence),'[]') from release_test.audit),
    'receipts',(select coalesce(jsonb_agg(value order by actor,request),'[]') from release_test.receipts)) value`))[0].value;
  const ports = client => ({
    sha256: async value => sha(value),
    readEvidence: async (hash, maxBytes) => { assert.equal(hash, documentHash); assert.equal(maxBytes, 10 * 1024 * 1024); return evidence; },
    snapshotDigest: async (draftBase, cells) => (await sql(`select language_private.digest(jsonb_build_object(
      'catalog',$1::text,'mapping',$2::text,'locale',$3::text,'cells',$4::jsonb)) hash`,
    [draftBase.catalogHash, draftBase.mappingHash, draftBase.locale,
      JSON.stringify(Object.fromEntries(cells.map(cell => [`${cell.id}:${cell.field}`, cell.value])))], client))[0].hash,
    loadCatalog: async () => {
      const row = (await sql('select c.*,r.draft_enabled,r.catalog_id from language_private.catalog_versions c join language_private.registry r on r.locale=c.locale where c.id=$1', [id(10)], client))[0];
      return patchCatalog({ ...base, appVersion: build.appVersion, current: row.draft_enabled && row.id === row.catalog_id, entries: row.entries });
    },
    loadDraft: async (draftId, revision) => {
      const row = (await sql(`select d.id,d.created_at draft_created_at,d.revision head_revision,c.locale,c.catalog_hash,c.mapping_hash,
        h.state head_state,h.snapshot_hash head_hash,h.created_at updated_at,
        r.*,g.catalog_id=c.id and g.draft_enabled source_current
        from language_private.drafts d join language_private.catalog_versions c on c.id=d.catalog_id
        join language_private.registry g on g.locale=c.locale
        join language_private.revisions h on h.draft_id=d.id and h.revision=d.revision
        join language_private.revisions r on r.draft_id=d.id and r.revision=$2 where d.id=$1`, [draftId, revision], client))[0];
      if (!row) throw new Error('Missing fixture revision');
      return patchSaved({ draft: { draftId, base: { locale: row.locale, catalogHash: row.catalog_hash, mappingHash: row.mapping_hash },
        revision: Number(row.head_revision), state: row.head_state, snapshotHash: row.head_hash,
        createdAt: new Date(row.draft_created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(), sourceCurrent: row.source_current },
      revision: { revision: Number(row.revision), state: row.state, snapshotHash: row.snapshot_hash, actorId: row.actor_id,
        reason: row.reason, createdAt: new Date(row.created_at).toISOString(),
        ...(row.review_evidence ? { reviewEvidenceId: row.review_evidence.id, reviewEvidence: row.review_evidence } : {}) },
      cells: Object.entries(row.cells).map(([key, value]) => { const [id, field] = key.split(':'); return { id, field, value }; }) });
    },
  });
  const repository = { transact: async (scope, run) => {
    assert.equal(scope, build.scope);
    return db.transaction(async client => {
      const read = async (query, values = []) => sql(query, values, client);
      const stop = name => { if (failAt === name) throw new Error(`Injected ${name} failure`); };
      return run({ ...ports(client), authorize: async () => { if (!authorized) throw new Error('FORBIDDEN'); return { actorId: id(1) }; },
        readRelease: async () => copy((await read('select value from release_test.head'))[0].value),
        readReceipt: async (actor, request) => (await read('select value from release_test.receipts where actor=$1 and request=$2', [actor, request]))[0]?.value ?? null,
        readArtifact: async hash => (await read('select value from release_test.artifacts where hash=$1', [hash]))[0]?.value ?? null,
        saveArtifact: async artifact => {
          const existing = (await read('select value from release_test.artifacts where hash=$1', [artifact.pin.sha256]))[0]?.value;
          if (existing) assert.deepEqual(existing, artifact);
          else await read('insert into release_test.artifacts values($1,$2::jsonb)', [artifact.pin.sha256, JSON.stringify(artifact)]);
          stop('artifact');
        },
        appendAudit: async event => { await read('insert into release_test.audit values($1,$2::jsonb)', [event.sequence, JSON.stringify(event)]); stop('audit'); },
        writeRelease: async value => { await read('update release_test.head set value=$1::jsonb', [JSON.stringify(value)]); stop('head'); },
        saveReceipt: async (actor, request, value) => { await read('insert into release_test.receipts values($1,$2,$3::jsonb)', [actor, request, JSON.stringify(value)]); stop('receipt'); },
      });
    });
  } };
  const candidate = service.createLanguageReleaseCandidate(build, repository);
  const send = cmd => candidate(JSON.stringify(cmd));
  const denied = async (cmd, code) => {
    const before = await snapshot();
    await assert.rejects(() => send(cmd), error => !code || error.message === code);
    assert.deepEqual(await snapshot(), before);
  };
  const draftCommand = async payload => (await sql('select public.admin_language_draft_command($1::jsonb) result', [JSON.stringify(payload)]))[0].result.result;
  const approve = async (label, count = 2) => {
    let result = await draftCommand({ format: 'kurdlove.language-draft.v1', requestId: id(serial++), operation: 'create', base,
      changes: [...Array.from({ length: count }, (_, n) => ({ id: textId(n + 1), field: 'translation', value: `${label} ${n + 1} {{name}}` })),
        { id: textId(1), field: 'comment', value: 'PRIVATE TRANSLATOR NOTE' }] });
    const existing = operation => ({ format: 'kurdlove.language-draft.v1', requestId: id(serial++), operation,
      draftId: result.draftId, expectedRevision: result.revision });
    result = await draftCommand(existing('submit'));
    result = await draftCommand({ ...existing('record-review'), snapshotHash: result.snapshotHash,
      review: { kind: 'external-review', reviewer: 'PRIVATE REVIEWER', evidenceHash: documentHash,
        reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
    return draftCommand({ ...existing('approve'), reviewEvidenceId: result.reviewEvidenceId });
  };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${id(1)}','super_admin','active',null,false);`);
    await db.exec(fs.readFileSync('supabase/candidates/c02-language-drafts/schema.sql', 'utf8'));
    await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(1), role: 'authenticated' })]);
    const entries = Object.fromEntries(build.sources.map((source, n) => [textId(n + 1),
      { source, translation: source, reviewReady: true, reviewOnly: false, reviewClass: n ? 'general' : 'auth' }]));
    await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
      [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify(entries)]);
    await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
    await db.exec(`create schema release_test;
      create table release_test.head(value jsonb not null);
      create table release_test.artifacts(hash text primary key,value jsonb not null);
      create table release_test.audit(sequence integer primary key,value jsonb not null);
      create table release_test.receipts(actor text,request text,value jsonb not null,primary key(actor,request));`);
    await sql('insert into release_test.head values($1::jsonb)', [JSON.stringify({ sequence: 0, release: { scope: build.scope, active: null, fallback: null } })]);
    const first = await approve('First', 55), second = await approve('Second'), third = await approve('Third');
    const selection = { draftId: first.draftId, revision: first.revision, version: 1 };
    const produce = () => producer.produceReviewedLanguagePackage(build, selection, ports(db));
    let artifact;
    await check('Real local SQL submit/review/approval feeds a complete 56-cell package across read-page limits', async () => {
      artifact = await produce(); assert.equal(JSON.parse(artifact.body).messages.length, 55);
      assert.equal(artifact.provenance.snapshotHash, first.snapshotHash); assert.equal(artifact.pin.sha256, sha(artifact.body));
      assert.equal(artifact.pin.bytes, Buffer.byteLength(artifact.body));
    });
    await check('Production is deterministic and public bytes contain no reviewer, document, comments, IDs or audit metadata', async () => {
      assert.deepEqual(await produce(), artifact);
      for (const secret of ['PRIVATE', first.draftId, first.reviewEvidenceId, documentHash, 'provenance']) assert.ok(!artifact.body.includes(secret));
      contract.decodeLanguagePack(artifact.body, build, artifact.pin);
    });
    await check('Existing client loader consumes produced bytes and reuses the verified package offline', async () => {
      const cache = new Map(); let downloads = 0;
      const loader = createLanguagePackLoader(build, { scope: build.scope, active: artifact.pin, fallback: null }, {
        storage: { getItem: async key => cache.get(key) ?? null, setItem: async (key, value) => { cache.set(key, value); } },
        sha256: async value => sha(value), download: async () => { downloads++; return artifact.body; },
      });
      const online = await loader.load(); assert.equal(online.kind, 'package'); assert.equal(online.messages[build.sources[0]], 'First 1 {{name}}');
      const offline = await loader.load({ offline: true }); assert.equal(offline.kind, 'package'); assert.equal(downloads, 1);
    });
    await check('Missing, altered, empty or oversized retained evidence fails even with an approved database row', async () => {
      for (const value of [null, new Uint8Array(), new TextEncoder().encode('Other document'), new Uint8Array(10 * 1024 * 1024 + 1)]) {
        evidence = value; await assert.rejects(produce, { message: 'EVIDENCE_UNAVAILABLE' });
      } evidence = document;
    });
    await check('Stale catalog, locale, app, mapping and source identities fail closed', async () => {
      for (const patch of [{ current: false }, { locale: 'en-US' }, { appVersion: '2.0.0' }, { mappingHash: 'f'.repeat(64) }, { catalogHash: 'f'.repeat(64) }]) {
        patchCatalog = value => ({ ...value, ...patch }); await assert.rejects(produce, { message: 'STALE_SOURCE' });
      } patchCatalog = value => value;
    });
    await check('A submitted, reopened, stale or forged approval cannot become a package', async () => {
      for (const patch of [value => ({ ...value, draft: { ...value.draft, state: 'draft' } }),
        value => ({ ...value, draft: { ...value.draft, revision: value.draft.revision + 1, state: 'draft' } }),
        value => ({ ...value, revision: { ...value.revision, reviewEvidence: undefined } }),
        value => ({ ...value, revision: { ...value.revision, reviewEvidence: { ...value.revision.reviewEvidence, snapshotHash: 'f'.repeat(64) } } })]) {
        patchSaved = patch; await assert.rejects(produce);
      } patchSaved = value => value;
    });
    await check('Removed or modified saved cells cannot reuse the reviewed snapshot hash', async () => {
      for (const edit of [cells => cells.slice(1), cells => cells.map((cell, n) => n ? cell : { ...cell, value: 'Changed {{name}}' })]) {
        patchSaved = value => ({ ...value, cells: edit(value.cells) }); await assert.rejects(produce, { message: 'SNAPSHOT_MISMATCH' });
      } patchSaved = value => value;
    });
    await check('Unknown, duplicate, unmapped, review-only and unclassified source entries are rejected', async () => {
      for (const patch of [{ reviewReady: false }, { reviewOnly: true }, { reviewClass: 'unknown' },
        { source: build.sources[1] }, { source: 'Not in this build' }, { source: 'Changed {token}' }]) {
        patchCatalog = value => ({ ...value, entries: { ...value.entries, [textId(1)]: { ...value.entries[textId(1)], ...patch } } });
        await assert.rejects(produce);
      } patchCatalog = value => value;
    });
    await check('Sorani joining characters and exact translator spacing survive production unchanged', async () => {
      const sorani = '\u0626\u06ce\u0645\u06d5\u200c\u062a\u0627\u0646';
      const draft = await approve(`  ${sorani}  `, 1);
      const result = await producer.produceReviewedLanguagePackage(build,
        { draftId: draft.draftId, revision: draft.revision, version: 1 }, ports(db));
      assert.equal(JSON.parse(result.body).messages[0].value, `  ${sorani}   1 {{name}}`);
    });
    await check('An approved package exceeding the consumer byte limit cannot be prepared', async () => {
      const draft = await approve('\u0633'.repeat(21000), 55);
      await assert.rejects(() => producer.produceReviewedLanguagePackage(build,
        { draftId: draft.draftId, revision: draft.revision, version: 1 }, ports(db)), { message: 'PACK_TOO_LARGE' });
    });
    const activate = command('activate', { draftId: first.draftId, revision: first.revision });
    await check('Release request rejects extra authority, malformed IDs, unbounded reasons and unexpected operations', async () => {
      for (const patch of [{ admin: true }, { requestId: 'bad' }, { scope: 'bad' }, { expectedSequence: -1 },
        { expectedSequence: 0.5 }, { reason: '' }, { reason: '\ud800' }, { reason: 'x'.repeat(1001) },
        { operation: 'publish' }, { revision: 0 }, { draftId: 'bad' }]) await denied({ ...activate, ...patch }, 'INVALID_REQUEST');
      await assert.rejects(() => candidate('x'.repeat(8193)), { message: 'INVALID_REQUEST' });
    });
    await check('Authorization is mandatory before any release write or receipt replay', async () => {
      authorized = false; await denied(activate, 'FORBIDDEN'); authorized = true;
    });
    await check('Artifact, audit, head and receipt write failures each roll back every release write', async () => {
      for (const name of ['artifact', 'audit', 'head', 'receipt']) { failAt = name; await denied(activate, `Injected ${name} failure`); }
      failAt = null;
    });
    let activated;
    await check('Activation atomically records exact reviewed package, minimal audit, release head and receipt', async () => {
      activated = await send(activate); assert.equal(activated.result.sequence, 1); assert.deepEqual(activated.result.release.active, artifact.pin);
      const state = await snapshot(); assert.equal(state.artifacts.length, 1); assert.equal(state.audit.length, 1); assert.equal(state.receipts.length, 1);
      assert.equal(state.audit[0].provenance.reviewEvidenceId, first.reviewEvidenceId);
      assert.ok(!JSON.stringify(state.audit).includes('PRIVATE')); assert.ok(!JSON.stringify(activated).includes('reviewer'));
    });
    await check('Identical replay writes nothing, changed intent conflicts, revoked actor cannot replay', async () => {
      const before = await snapshot(); assert.equal((await send(activate)).replayed, true); assert.deepEqual(await snapshot(), before);
      await denied({ ...activate, reason: 'Changed reason' }, 'IDEMPOTENCY_CONFLICT');
      authorized = false; await denied(activate, 'FORBIDDEN'); authorized = true;
    });
    await check('A stale sequence and reactivating the same approved revision do not advance the head', async () => {
      await denied({ ...activate, requestId: id(serial++) }, 'RELEASE_CONFLICT');
      await denied({ ...activate, requestId: id(serial++), expectedSequence: 1 }, 'NO_CHANGE');
    });
    let winner;
    await check('Two concurrent local activations with one expected sequence yield only one committed winner', async () => {
      const results = await Promise.allSettled([second, third].map(draft => send(command('activate', {
        draftId: draft.draftId, revision: draft.revision, expectedSequence: 1 }))));
      assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
      assert.equal(results.find(row => row.status === 'rejected').reason.message, 'RELEASE_CONFLICT');
      winner = results.find(row => row.status === 'fulfilled').value;
      assert.deepEqual(winner.result.release.fallback, artifact.pin); assert.equal((await snapshot()).audit.length, 2);
    });
    await check('Replay returns original result plus the current head, never presents old result as current', async () => {
      const replay = await send(activate); assert.equal(replay.result.sequence, 1); assert.equal(replay.head.sequence, 2);
    });
    await check('Rollback accepts only the explicit prior package and rechecks retained review evidence', async () => {
      await denied(command('rollback', { expectedSequence: 2, targetSha256: 'e'.repeat(64) }), 'INVALID_RELEASE');
      evidence = null; await denied(command('rollback', { expectedSequence: 2, targetSha256: artifact.pin.sha256 }), 'EVIDENCE_UNAVAILABLE'); evidence = document;
      const rolled = await send(command('rollback', { expectedSequence: 2, targetSha256: artifact.pin.sha256 }));
      assert.equal(rolled.result.sequence, 3); assert.equal(rolled.result.release.active.version, 1);
      assert.equal(rolled.result.release.fallback, null);
    });
    await check('Explicit bundled rollback needs no document and removes both downloadable pins', async () => {
      evidence = null; const bundled = await send(command('bundled', { expectedSequence: 3 })); evidence = document;
      assert.equal(bundled.result.sequence, 4); assert.equal(bundled.result.release.active, null); assert.equal(bundled.result.release.fallback, null);
      await denied(command('bundled', { expectedSequence: 4 }), 'NO_CHANGE');
    });
    await check('Reopening an approved draft blocks producing its historical approval even with identical text', async () => {
      await draftCommand({ format: 'kurdlove.language-draft.v1', requestId: id(serial++), operation: 'reopen',
        draftId: first.draftId, expectedRevision: first.revision, reason: 'Fixture correction' });
      await denied(command('activate', { expectedSequence: 4, draftId: first.draftId, revision: first.revision }), 'APPROVAL_REQUIRED');
    });
    await check('A corrupt stored prior artifact cannot be retained as fallback or selected for rollback', async () => {
      await send(command('activate', { expectedSequence: 4, draftId: second.draftId, revision: second.revision }));
      const before = await snapshot(), pin = before.head.release.active;
      await sql("update release_test.artifacts set value=jsonb_set(value,'{body}',to_jsonb('corrupt'::text)) where hash=$1", [pin.sha256]);
      await denied(command('activate', { expectedSequence: 5, draftId: third.draftId, revision: third.revision }), 'INVALID_RELEASE');
      await sql('update release_test.artifacts set value=$2::jsonb where hash=$1', [pin.sha256, JSON.stringify(before.artifacts.find(row => row.pin.sha256 === pin.sha256))]);
      await send(command('activate', { expectedSequence: 5, draftId: third.draftId, revision: third.revision }));
      await sql("update release_test.artifacts set value=jsonb_set(value,'{body}',to_jsonb('corrupt'::text)) where hash=$1", [pin.sha256]);
      await denied(command('rollback', { expectedSequence: 6, targetSha256: pin.sha256 }), 'INVALID_RELEASE');
      await sql('update release_test.artifacts set value=$2::jsonb where hash=$1', [pin.sha256, JSON.stringify(before.artifacts.find(row => row.pin.sha256 === pin.sha256))]);
    });
    await check('Revoked historical approval cannot be a rollback target, while bundled recovery stays possible', async () => {
      await draftCommand({ format: 'kurdlove.language-draft.v1', requestId: id(serial++), operation: 'reopen',
        draftId: second.draftId, expectedRevision: second.revision, reason: 'Fixture approval withdrawn' });
      const before = await snapshot();
      await denied(command('rollback', { expectedSequence: 6, targetSha256: before.head.release.fallback.sha256 }), 'APPROVAL_REQUIRED');
      const recovered = await send(command('bundled', { expectedSequence: 6 })); assert.equal(recovered.head.release.active, null);
    });
    await check('Caller-supplied scope cannot access a different build or release history', async () => {
      await denied(command('bundled', { expectedSequence: 7, scope: 'f'.repeat(64) }), 'INVALID_REQUEST');
    });
    await check('A lost reply after commit is reconciled by exact receipt replay without a second activation', async () => {
      let lost = false;
      const unreliable = service.createLanguageReleaseCandidate(build, { transact: async (scope, run) => {
        const result = await repository.transact(scope, run);
        if (!lost) { lost = true; throw new Error('Simulated reply lost after commit'); } return result;
      } });
      const cmd = command('activate', { expectedSequence: 7, draftId: third.draftId, revision: third.revision });
      await assert.rejects(() => unreliable(JSON.stringify(cmd)), { message: 'Simulated reply lost after commit' });
      const committed = await snapshot(); assert.equal(committed.head.sequence, 8);
      const replay = await unreliable(JSON.stringify(cmd)); assert.equal(replay.replayed, true);
      assert.equal(replay.head.sequence, 8); assert.deepEqual(await snapshot(), committed);
    });
    await check('Actual catalogs and app release remain disabled; no deployable endpoint or migration is added', () => {
      for (const locale of createDraftCatalogBundle().locales) {
        assert.equal(locale.draftEnabled, false); assert.ok(Object.values(locale.entries).every(row => row.reviewReady === false));
      }
      assert.match(fs.readFileSync('rork-2026-main/expo/lib/i18n/languagePackRelease.ts', 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null/);
      assert.deepEqual(fs.readdirSync('supabase/candidates/c02-language-release').sort(),
        ['auth.ts', 'delivery.ts', 'deliveryServer.ts', 'deliveryStorage.sql', 'gateway.ts', 'http.ts', 'pool.ts', 'producer.ts', 'repository.ts', 'server.ts', 'service.ts', 'storage.sql']);
      const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'language_release_candidate');
      assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/language-release-check.cjs');
    });
  } finally {
    await db.close();
    const report = { generatedAt: new Date().toISOString(), status: checks.some(row => row.status === 'FAIL') ? 'FAIL' : 'PASS',
      scope: 'Local in-memory PostgreSQL fixture only. No Auth user, live connection, deployed adapter or publication.',
      checks, sourceHashes: Object.fromEntries([...loaded.keys(), __filename,
        path.join(root, 'supabase/candidates/c02-language-drafts/schema.sql'), path.join(root, 'scripts/master-scan-runner.cjs')]
        .map(file => [path.relative(root, file).replaceAll('\\', '/'), sha(fs.readFileSync(file))])) };
    if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'release-results.json'), JSON.stringify(report, null, 2) + '\n'); }
    console.log(JSON.stringify({ passed: checks.filter(row => row.status === 'PASS').length,
      failed: checks.filter(row => row.status === 'FAIL').length, report: out ? path.relative(root, out) : null }));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
