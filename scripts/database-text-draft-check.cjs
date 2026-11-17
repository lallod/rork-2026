const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
function load(file, override) {
  const target = path.resolve(root, file.endsWith('.ts') ? file : file + '.ts');
  assert.ok(target.startsWith(root + path.sep));
  if (override === undefined && cache.has(target)) return cache.get(target);
  const module = { exports: {} }, code = ts.transpileModule(override ?? fs.readFileSync(target, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    if (!name.startsWith('.')) throw Error('External module forbidden: ' + name);
    return load(path.resolve(path.dirname(target), name));
  }, module, module.exports);
  if (override === undefined) cache.set(target, module.exports); return module.exports;
}
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const priorBase = { locale: 'ckb-IQ', catalogHash: 'a'.repeat(64), mappingHash: 'b'.repeat(64) };
const priorEntries = { ['runtime.' + 'c'.repeat(64)]: { source: 'Welcome', sourceHash: hash('Welcome'),
  translation: 'Welcome', reviewOnly: false, reviewReady: false } };
const scope = { environment: 'local-fixture', project: 'isolated-draft-check', sourceLocale: 'en-US' };
const capturedAt = '2026-10-07T00:00:00.000Z';
function fixture() {
  return {
    profileChoices: { format: 'kurdlove.profile-choice-source.v1', scope: { ...scope }, capturedAt,
      groups: [{ id: id(1), slug: 'occupation', label: 'Occupation', description: 'Work and study', active: true, sort_order: 0 }],
      options: [{ id: id(2), group_slug: 'occupation', value: 'engineer', label: 'Engineer', keywords: ['Engineering'], active: true, sort_order: 0 }] },
    appContent: { format: 'kurdlove.app-content-source.v1', scope: { ...scope }, capturedAt,
      blocks: [{ id: id(3), slug: 'settings-help', area: 'settings-help', title: 'Help', body: 'Ask {name} about support.',
        cta_label: 'Contact support', cta_target: '/settings-detail?section=help', image_key: null, locale: 'en', active: true, sort_order: 0 }] },
  };
}
const sorani = '\u0626\u06d5\u0645\u200c\u200d';
const copy = value => JSON.parse(JSON.stringify(value));
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/database-text-draft-check');
  fs.mkdirSync(out, { recursive: true });
  const checks = [], api = load('packages/shared/src/databaseTextDraft.ts');
  const profiles = load('packages/shared/src/profileChoiceReview.ts'), contents = load('packages/shared/src/appContentReview.ts');
  const contract = load('packages/shared/src/languageDraftContract.ts'), reads = load('packages/shared/src/languageDraftReadContract.ts');
  const check = async (name, fn) => {
    try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message, code: error.code }); throw error; }
  };
  const files = ['packages/shared/src/databaseTextDraft.ts', 'apps/web/app/admin/databaseTextSavedDraft.ts',
    'apps/web/app/admin/languageSavedDraft.ts', 'packages/shared/src/profileChoiceReview.ts',
    'packages/shared/src/appContentReview.ts', 'packages/shared/src/languageDraftContract.ts',
    'packages/shared/src/languageDraftReadContract.ts', 'supabase/candidates/c02-language-drafts/schema.sql',
    'supabase/candidates/c02-language-drafts/read.sql', 'rork-2026-main/expo/lib/i18n/languagePackRelease.ts',
    'apps/web/app/admin/languageAdminDeployment.ts'];
  const sources = files.map(file => ({ file, sha256: hash(read(file)) }));
  let db, binding, composed, profileProposal, contentProposal, preparedProfile, preparedContent, saved, edited, reopened, emptyDraft, fatal = null;
  let sequence = 100;
  const dbPath = path.join(root, 'tmp', `c02-database-text-pglite-${Date.now()}`);
  const actor = id(90);
  const sql = async (query, args = []) => (await db.query(query, args)).rows;
  const call = async (name, payload, claims = { sub: actor, role: 'authenticated', aal: 'aal1' }, role = 'authenticated') => {
    await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
    await db.exec(`set role ${role}`);
    try { return (await sql(`select public.${name}($1::jsonb) as value`, [JSON.stringify(payload)]))[0].value; }
    finally { await db.exec('reset role'); }
  };
  const write = payload => call('admin_language_draft_command', payload);
  const command = (prepared, patch = {}) => ({ format: contract.LANGUAGE_DRAFT_FORMAT, requestId: id(sequence++), operation: 'create', ...prepared, ...patch });
  async function readSaved(draftId, revision = null) {
    let after = null, result, items = [];
    do {
      const query = { format: reads.LANGUAGE_DRAFT_READ_FORMAT, operation: 'read', draftId, revision, after, limit: 2 };
      const raw = await call('admin_language_draft_read', query);
      result = reads.projectLanguageDraftRead(raw, reads.decodeLanguageDraftQuery(JSON.stringify(query)));
      revision = result.revision.revision; items.push(...result.items); after = result.next;
    } while (after);
    return { ...result, items };
  }
  try {
    await check('New binding and existing imported contracts pass strict TypeScript', () => {
      const program = ts.createProgram(['packages/shared/src/databaseTextDraft.ts', 'apps/web/app/admin/databaseTextSavedDraft.ts'], { target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, strict: true, noEmit: true, skipLibCheck: true });
      assert.deepEqual(ts.getPreEmitDiagnostics(program).filter(row => row.category === ts.DiagnosticCategory.Error)
        .map(row => ts.flattenDiagnosticMessageText(row.messageText, '\n')), []);
    });
    await check('Both registered domains share one source-bound mapping and retain all seven source fields', async () => {
      binding = await api.createDatabaseTextDraftBinding(fixture(), priorBase);
      assert.equal(binding.mappings.length, 7); assert.equal(new Set(binding.mappings.map(row => row.id)).size, 7);
      assert.ok(binding.mappings.every(row => /^dynamic\.[a-f0-9]{64}$/.test(row.id)));
      assert.notEqual(binding.base.mappingHash, priorBase.mappingHash); assert.equal(binding.base.catalogHash, priorBase.catalogHash);
      const again = await api.createDatabaseTextDraftBinding(fixture(), priorBase);
      assert.deepEqual(again.base, binding.base); assert.deepEqual(again.mappings, binding.mappings);
    });
    await check('Composition preserves dictionary entries and forces database fields to review-only/default-off', () => {
      composed = binding.composeCatalog({ base: priorBase, entries: priorEntries });
      assert.equal(Object.keys(composed.entries).length, 8); assert.equal(composed.draftEnabled, false);
      for (const [key, value] of Object.entries(priorEntries)) assert.deepEqual(composed.entries[key], value);
      for (const row of binding.mappings) assert.deepEqual(composed.entries[row.id], { source: row.source,
        sourceHash: row.sourceHash, translation: '', reviewOnly: true, reviewReady: false });
      const collision = { ...priorEntries, [binding.mappings[0].id]: Object.values(priorEntries)[0] };
      assert.throws(() => binding.composeCatalog({ base: priorBase, entries: collision }));
      assert.throws(() => binding.composeCatalog({ base: { ...priorBase, mappingHash: 'f'.repeat(64) }, entries: priorEntries }));
    });
    await check('Checked profile and content proposals become existing-contract cells without changing stored values or targets', async () => {
      const p = await profiles.createProfileChoiceCatalog(fixture().profileChoices, 'ckb-IQ');
      const c = await contents.createAppContentCatalog(fixture().appContent, 'ckb-IQ');
      profileProposal = { format: profiles.PROFILE_CHOICE_FORMAT, sourceFingerprint: p.sourceFingerprint, locale: 'ckb-IQ',
        changes: p.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: sorani + ' ' + row.source })) };
      contentProposal = { format: contents.APP_CONTENT_FORMAT, sourceFingerprint: c.sourceFingerprint, locale: 'ckb-IQ',
        changes: c.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: sorani + ' ' + row.source })) };
      preparedProfile = await binding.prepare('profile-choice', profileProposal,
        [{ id: p.rows[0].id, sourceHash: p.rows[0].sourceHash, comment: '=SUM(A1) <b>literal</b>\r\n' + sorani }]);
      preparedContent = await binding.prepare('app-content', contentProposal);
      assert.equal(preparedProfile.changes.length, 5); assert.equal(preparedContent.changes.length, 3);
      assert.deepEqual(preparedProfile.base, preparedContent.base);
      for (const prepared of [preparedProfile, preparedContent]) contract.decodeLanguageDraftCommand(JSON.stringify(command(prepared)));
      const restored = await binding.restore(binding.base, [...preparedProfile.changes, ...preparedContent.changes]);
      const profile = restored.restored.find(row => row.kind === 'profile-choice').preview;
      assert.equal(profile.groups[0].options[0].selection.valueMode, 'engineer');
      assert.equal(profile.groups[0].options[0].selection.legacyLabelMode, 'Engineer');
      const content = restored.restored.find(row => row.kind === 'app-content').preview;
      assert.equal(content.blocks[0].behavior.actionLabel, 'Contact support');
      assert.equal(content.blocks[0].source.cta_target, '/settings-detail?section=help');
      assert.equal(restored.approval, 'not-granted'); assert.equal(restored.activation, 'not-requested');
    });
    await check('Every source/control/scope change invalidates prior saved cells, including changes in the other domain', async () => {
      for (const mutate of [s => s.profileChoices.options[0].value = 'other', s => s.profileChoices.groups[0].active = false,
        s => s.profileChoices.options[0].keywords.push('new'), s => s.appContent.blocks[0].cta_target = '/other',
        s => s.appContent.blocks[0].locale = 'en-US', s => s.appContent.blocks[0].image_key = 'new',
        s => s.appContent.blocks[0].body += ' Changed', s => s.appContent.capturedAt = '2026-10-07T00:00:01.000Z']) {
        const input = fixture(); mutate(input); const changed = await api.createDatabaseTextDraftBinding(input, priorBase);
        assert.notEqual(changed.base.mappingHash, binding.base.mappingHash);
        await assert.rejects(changed.restore(binding.base, preparedProfile.changes));
      }
    });
    await check('Mixed environments/projects, missing domains and unregistered locales cannot create a binding', async () => {
      for (const mutate of [s => s.appContent.scope.project = 'other', s => s.appContent.scope.environment = 'production',
        s => s.appContent = undefined, s => { s.profileChoices = null; s.appContent = null; }, s => s.extra = true]) {
        const input = fixture(); mutate(input); await assert.rejects(api.createDatabaseTextDraftBinding(input, priorBase));
      }
      await assert.rejects(api.createDatabaseTextDraftBinding(fixture(), { ...priorBase, locale: 'ar' }));
      const only = await api.createDatabaseTextDraftBinding({ profileChoices: null, appContent: fixture().appContent }, priorBase);
      assert.equal(only.mappings.length, 3); await assert.rejects(only.prepare('profile-choice', profileProposal));
    });
    await check('Unknown, duplicate, cross-domain and stale comments are rejected without modifying prepared cells', async () => {
      const row = binding.mappings[0], other = binding.mappings.find(row => row.kind === 'app-content');
      const valid = { id: row.sourceId, sourceHash: row.sourceHash, comment: 'Review' };
      for (const comments of [[{ ...valid, id: 'unknown' }], [valid, valid], [{ ...valid, id: other.sourceId, sourceHash: other.sourceHash }],
        [{ ...valid, sourceHash: '0'.repeat(64) }], [{ ...valid, comment: 'x'.repeat(2001) }], [{ ...valid, comment: '\ud800' }],
        [{ ...valid, hidden: true }]]) await assert.rejects(binding.prepare('profile-choice', profileProposal, comments));
      let reads = 0; const getter = { ...valid }; Object.defineProperty(getter, 'comment', { enumerable: true, get() { reads++; return 'unsafe'; } });
      await assert.rejects(binding.prepare('profile-choice', profileProposal, [getter])); assert.equal(reads, 0);
    });
    await check('Empty/oversized proposals and wrong source or locale cannot become save requests', async () => {
      for (const proposal of [{ ...profileProposal, changes: [] }, { ...profileProposal, locale: 'en-US' },
        { ...profileProposal, sourceFingerprint: 'f'.repeat(64) }, { ...profileProposal, changes: Array(12001).fill(profileProposal.changes[0]) }])
        await assert.rejects(binding.prepare('profile-choice', proposal));
      const invalid = copy(contentProposal); invalid.changes.find(row => row.translation.includes('{name}')).translation = 'lost parameter';
      await assert.rejects(binding.prepare('app-content', invalid));
    });
    await check('Rehydration rejects malformed, duplicate, foreign, translated-ID and invalid template cells', async () => {
      const cell = preparedContent.changes[0];
      for (const cells of [[cell, cell], [{ ...cell, id: Object.keys(priorEntries)[0] }], [{ ...cell, id: contentProposal.changes[0].id }],
        [{ ...cell, field: 'cta_target' }], [{ ...cell, value: '' }], [{ ...cell, extra: true }]]) await assert.rejects(binding.restore(binding.base, cells));
      const body = binding.mappings.find(row => row.source.includes('{name}'));
      await assert.rejects(binding.restore(binding.base, [{ id: body.id, field: 'translation', value: 'Lost parameter' }]));
      for (const field of ['locale', 'catalogHash', 'mappingHash']) await assert.rejects(binding.restore({ ...binding.base, [field]: field === 'locale' ? 'en-US' : 'f'.repeat(64) }, preparedContent.changes));
      const empty = await binding.restore(binding.base, []); assert.ok(empty.restored.every(row => row.preview.missing.length > 0));
    });
    await check('Sparse/accessor cells and comments cannot evade validation or run getters', async () => {
      let reads = 0;
      for (const mutate of [list => delete list[0], list => list.extra = true,
        list => Object.defineProperty(list, '0', { enumerable: true, get() { reads++; return {}; } })]) {
        const cells = [preparedContent.changes[0]]; mutate(cells); await assert.rejects(binding.restore(binding.base, cells));
        const comments = [{ id: profileProposal.changes[0].id, sourceHash: profileProposal.changes[0].sourceHash, comment: 'x' }];
        mutate(comments); await assert.rejects(binding.prepare('profile-choice', profileProposal, comments));
      }
      assert.equal(reads, 0);
    });
    await check('Caller changes during hashing/preparation and mutations of returned metadata cannot change the captured binding', async () => {
      const source = fixture(), original = copy(priorBase), pending = api.createDatabaseTextDraftBinding(source, original);
      source.appContent.blocks[0].title = 'MUTATED'; original.mappingHash = 'f'.repeat(64);
      const result = await pending; assert.deepEqual(result.base, binding.base);
      result.base.mappingHash = 'f'.repeat(64); result.mappings[0].source = 'MUTATED';
      const proposal = copy(contentProposal), waiting = result.prepare('app-content', proposal);
      proposal.changes[0].translation = 'MUTATED'; const saved = await waiting;
      assert.deepEqual(saved, preparedContent);
      const display = await result.restore(binding.base, saved.changes); display.restored[0].preview.rows[0].source = 'MUTATED';
      assert.deepEqual(await result.prepare('app-content', contentProposal), preparedContent);
    });
    await check('The actual registered dictionary catalog composes additively without replacing any prior entry', async () => {
      const actual = require('./admin-language-draft-catalog.cjs').createDraftCatalogBundle().locales.find(row => row.locale === 'ckb-IQ');
      const base = { locale: actual.locale, catalogHash: actual.catalogHash, mappingHash: actual.mappingHash };
      const bound = await api.createDatabaseTextDraftBinding(fixture(), base);
      const combined = bound.composeCatalog({ base, entries: actual.entries });
      for (const [id, entry] of Object.entries(actual.entries)) assert.deepEqual(combined.entries[id], entry);
      assert.equal(Object.keys(combined.entries).length, Object.keys(actual.entries).length + 7);
      assert.equal(combined.draftEnabled, false); assert.equal(combined.catalogHash, actual.catalogHash);
    });
    await check('Existing SQL candidates install only into a new disk-backed isolated database', async () => {
      db = new PGlite(dbPath);
      await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
        create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
        create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
        create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
        create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
          action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
        insert into public.profiles values('${actor}','super_admin','active',null,false);`);
      await db.exec(read('supabase/candidates/c02-language-drafts/schema.sql'));
      await db.exec(read('supabase/candidates/c02-language-drafts/read.sql'));
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [id(80), composed.locale, composed.catalogHash, composed.mappingHash, JSON.stringify(composed.entries)]);
      await sql('insert into language_private.registry values($1,$2,false)', [composed.locale, id(80)]);
      await assert.rejects(write(command(preparedProfile)), { message: 'STALE_CATALOG' });
      await sql('update language_private.registry set draft_enabled=true where locale=$1', [composed.locale]);
    });
    await check('Existing SQL saves both proposal kinds in one draft and paginated read reconstructs exact Sorani/comments', async () => {
      const payload = command({ base: binding.base, changes: [...preparedProfile.changes, ...preparedContent.changes] });
      saved = await write(payload);
      const result = await readSaved(saved.result.draftId); assert.equal(result.draft.state, 'draft'); assert.equal(result.items.length, 8);
      const restored = await binding.restore(result.draft.base, result.items);
      assert.equal(restored.restored.find(row => row.kind === 'profile-choice').comments[0].comment, '=SUM(A1) <b>literal</b>\r\n' + sorani);
      assert.equal(restored.restored.find(row => row.kind === 'app-content').proposal.changes.length, 3);
      const replay = await write(payload); assert.equal(replay.replayed, true); assert.equal(replay.result.draftId, saved.result.draftId);
      assert.equal((await sql('select count(*)::int n from language_private.drafts'))[0].n, 1);
    });
    await check('Edits preserve the other domain, old revisions stay immutable, and stale revisions cannot overwrite', async () => {
      const next = copy(contentProposal); next.changes[0].translation += ' changed'; const prepared = await binding.prepare('app-content', next);
      const payload = command(prepared, { operation: 'edit', draftId: saved.result.draftId, expectedRevision: 1 });
      edited = await write(payload); assert.equal(edited.result.revision, 2);
      await assert.rejects(write({ ...payload, requestId: id(sequence++) }), { message: 'REVISION_CONFLICT' });
      const old = await readSaved(saved.result.draftId, 1), current = await readSaved(saved.result.draftId);
      const before = await binding.restore(old.draft.base, old.items), after = await binding.restore(current.draft.base, current.items);
      assert.deepEqual(after.restored.find(row => row.kind === 'profile-choice'), before.restored.find(row => row.kind === 'profile-choice'));
      assert.notDeepEqual(after.restored.find(row => row.kind === 'app-content'), before.restored.find(row => row.kind === 'app-content'));
      assert.equal((await sql('select count(*)::int n from language_private.revisions'))[0].n, 2);
    });
    await check('Both domains remain blocked from submit/review/approval and do not enter runtime packages', async () => {
      await assert.rejects(write({ format: contract.LANGUAGE_DRAFT_FORMAT, requestId: id(sequence++), operation: 'submit',
        draftId: saved.result.draftId, expectedRevision: 2 }), { message: 'REVIEW_NOT_READY' });
      await assert.rejects(write({ format: contract.LANGUAGE_DRAFT_FORMAT, requestId: id(sequence++), operation: 'approve',
        draftId: saved.result.draftId, expectedRevision: 2, reviewEvidenceId: id(60) }), { message: 'INVALID_TRANSITION' });
      assert.equal((await sql("select count(*)::int n from language_private.revisions where state <> 'draft'"))[0].n, 0);
    });
    await check('Database restart preserves cells, revision, audit and idempotent receipt', async () => {
      const before = await readSaved(saved.result.draftId), audits = await sql('select id,action,target_id from public.admin_actions order by id');
      const receipts = await sql('select request_id,result from language_private.receipts order by request_id');
      await db.close(); db = new PGlite(dbPath); reopened = await readSaved(saved.result.draftId);
      assert.deepEqual(reopened, before); assert.deepEqual(await sql('select id,action,target_id from public.admin_actions order by id'), audits);
      assert.deepEqual(await sql('select request_id,result from language_private.receipts order by request_id'), receipts);
      assert.deepEqual(await binding.restore(reopened.draft.base, reopened.items), await binding.restore(before.draft.base, before.items));
    });
    await check('Private rows cannot be read directly and unknown/authless actors cannot write or read the draft', async () => {
      const payload = command(preparedContent), query = { format: reads.LANGUAGE_DRAFT_READ_FORMAT, operation: 'read',
        draftId: saved.result.draftId, revision: null, after: null, limit: 50 };
      for (const sub of [null, id(99)]) {
        await assert.rejects(call('admin_language_draft_command', payload, { sub, role: 'authenticated', aal: 'aal1' }));
        await assert.rejects(call('admin_language_draft_read', query, { sub, role: 'authenticated', aal: 'aal1' }));
      }
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await db.exec(`set role ${role}`);
        try { await assert.rejects(sql('select * from language_private.revisions'), { code: '42501' }); }
        finally { await db.exec('reset role'); }
      }
    });
    await check('A changed registered source stops writes, marks saved source stale, and preserves old rows', async () => {
      const input = fixture(); input.appContent.blocks[0].body += ' changed';
      const nextBinding = await api.createDatabaseTextDraftBinding(input, priorBase), next = nextBinding.composeCatalog({ base: priorBase, entries: priorEntries });
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [id(81), next.locale, next.catalogHash, next.mappingHash, JSON.stringify(next.entries)]);
      await sql('update language_private.registry set catalog_id=$1 where locale=$2', [id(81), next.locale]);
      await assert.rejects(write(command(preparedContent)), { message: 'STALE_CATALOG' });
      const old = await readSaved(saved.result.draftId); assert.equal(old.draft.sourceCurrent, false);
      await assert.rejects(nextBinding.restore(old.draft.base, old.items)); assert.deepEqual(old.items, reopened.items);
    });
    await check('Empty comment reverts survive readback while omitted translations remain explicit partial updates', async () => {
      await sql('update language_private.registry set catalog_id=$1 where locale=$2', [id(80), composed.locale]);
      const row = binding.mappings[0];
      const emptyProposal = { ...profileProposal, changes: [] };
      const commentOnly = await binding.prepare('profile-choice', emptyProposal, [{ id: row.sourceId, sourceHash: row.sourceHash, comment: 'Note' }]);
      const draft = await write(command(commentOnly));
      const remove = await binding.prepare('profile-choice', emptyProposal, [{ id: row.sourceId, sourceHash: row.sourceHash, comment: '' }]);
      await write(command(remove, { operation: 'edit', draftId: draft.result.draftId, expectedRevision: 1 }));
      const value = await readSaved(draft.result.draftId); assert.deepEqual(value.items, []);
      emptyDraft = draft.result.draftId;
      assert.ok((await binding.restore(value.draft.base, value.items)).restored.every(row => row.preview.missing.length > 0));
      assert.equal(preparedContent.changes.length, 3); // A partial edit never invents deletions of another domain.
    });
    const admin = load('apps/web/app/admin/databaseTextSavedDraft.ts');
    const memory = new Map(), requests = [];
    const config = { base: binding.base, build: { scope: 'e'.repeat(64), sourceHash: binding.base.catalogHash,
      appVersion: '1.0.0', locale: 'ckb-IQ', direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fixture-font',
      publicOrigin: 'https://fixture.invalid', sources: ['Welcome'] },
      writeUrl: 'https://fixture.invalid/write', readUrl: 'https://fixture.invalid/read', releaseUrl: 'https://fixture.invalid/release',
      draftEnabled: true, releaseEnabled: false };
    const rpc = name => async payload => {
      try { return { data: await call(name, payload), error: null }; }
      catch (error) { return { data: null, error: { code: error.code, message: error.message } }; }
    };
    const writeHandler = load('supabase/candidates/c02-language-drafts/gateway.ts').createLanguageDraftHandler({
      authorize: async () => ({ execute: rpc('admin_language_draft_command') }) });
    const readHandler = load('supabase/candidates/c02-language-drafts/readGateway.ts').createLanguageDraftReadHandler({
      authorize: async () => ({ execute: rpc('admin_language_draft_read') }) });
    let loseReply = false, afterResponse = () => {};
    const client = load('apps/web/app/admin/languageAdminClient.ts').createLanguageAdminClient(config, {
      session: async () => ({ actorId: actor, token: 'local-fixture-not-a-live-token' }),
      journal: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) },
      fetch: async (url, init) => {
        assert.ok([config.writeUrl, config.readUrl].includes(url));
        requests.push(JSON.parse(init.body)); const request = new Request(url, init);
        const response = await (url === config.writeUrl ? writeHandler(request) : readHandler(request)); afterResponse();
        if (loseReply && url === config.writeUrl) { loseReply = false; throw Error('Lost local test receipt'); }
        return response;
      },
    });
    try {
      await check('Actual admin helper/client/gateway/SQL save and reload checked proposals without a parallel storage path', async () => {
        const proposal = copy(contentProposal); proposal.changes[0].translation += ' admin';
        const result = await admin.saveDatabaseTextDraft(client, binding, { kind: 'app-content', proposal, comments: [] }, () => true);
        const loaded = await admin.loadDatabaseTextDraft(client, binding, result.draftId, () => true);
        assert.equal(loaded.saved.draft.state, 'draft'); assert.equal(loaded.review.restored[1].proposal.changes.length, 3);
        assert.equal(memory.size, 0); assert.equal(loaded.review.activation, 'not-requested');
      });
      await check('Reproduced empty-revision read defect is fixed without relaxing nonempty cell validation', async () => {
        const file = 'apps/web/app/admin/languageSavedDraft.ts';
        const previous = load(file, read(file).replace('if (saved.items.length) decodeLanguageDraftCommand', 'decodeLanguageDraftCommand'));
        await assert.rejects(previous.loadSavedLanguageDraft(client, emptyDraft, () => true), { code: 'INVALID_REQUEST' });
        const result = await admin.loadDatabaseTextDraft(client, binding, emptyDraft, () => true);
        assert.deepEqual(result.saved.items, []); assert.ok(result.review.restored.every(row => row.preview.missing.length > 0));
      });
      await check('Selection/source changes stop writes before dispatch and discard late readback', async () => {
        const input = { kind: 'app-content', proposal: contentProposal, comments: [] };
        const count = requests.length;
        await assert.rejects(admin.saveDatabaseTextDraft(client, binding, input, () => false));
        const changed = { ...binding, base: { ...binding.base, mappingHash: 'f'.repeat(64) } };
        await assert.rejects(admin.saveDatabaseTextDraft(client, changed, input, () => true));
        let selected = true; const pending = admin.saveDatabaseTextDraft(client, binding, input, () => selected); selected = false;
        await assert.rejects(pending); assert.equal(requests.length, count);
        selected = true; afterResponse = () => { selected = false; };
        await assert.rejects(admin.loadDatabaseTextDraft(client, binding, saved.result.draftId, () => selected));
        afterResponse = () => {};
      });
      await check('Lost save receipt keeps the original client request, blocks a new write and retries without duplicates', async () => {
        const proposal = copy(contentProposal); proposal.changes[0].translation += ' uncertain';
        const input = { kind: 'app-content', proposal, comments: [] };
        const before = (await sql('select count(*)::int n from language_private.drafts'))[0].n;
        loseReply = true; await assert.rejects(admin.saveDatabaseTextDraft(client, binding, input, () => true));
        assert.equal(memory.size, 1); const pendingId = client.pending().payload.requestId;
        await assert.rejects(admin.saveDatabaseTextDraft(client, binding, input, () => true));
        assert.equal(client.pending().payload.requestId, pendingId);
        const receipt = await client.retry(); assert.equal(receipt.replayed, true); assert.equal(memory.size, 0);
        assert.equal((await sql('select count(*)::int n from language_private.drafts'))[0].n, before + 1);
        const result = await admin.loadDatabaseTextDraft(client, binding, receipt.draftId, () => true);
        assert.ok(result.review.restored[1].proposal.changes.some(row => row.translation.endsWith(' uncertain')));
      });
    } finally { client.close(); }
    await check('Existing SQL/auth/catalog flags are unchanged and no source is installed or activated', () => {
      for (const file of sources) assert.equal(hash(read(file.file)), file.sha256);
      assert.match(read('rork-2026-main/expo/lib/i18n/languagePackRelease.ts'), /PINNED_LANGUAGE_RELEASE[^=]*= null;/);
      assert.match(read('apps/web/app/admin/languageAdminDeployment.ts'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT[^=]*= null;/);
    });
  } catch (error) { fatal = error.message; console.error(error); }
  finally {
    if (db) await db.close();
    const result = { checkedAt: new Date().toISOString(), ok: !fatal && checks.length > 0 && checks.every(row => row.status === 'PASS'), fatal, checks, sources,
      scope: 'C02 offline binding to existing SQL draft contracts. Disk-backed isolated fixtures only, no live source intake, UI save/load connection, installed catalog, new real administrator, MFA change, runtime approval or activation.' };
    fs.writeFileSync(path.join(out, 'draft-binding-results.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ ok: result.ok, passed: checks.filter(row => row.status === 'PASS').length, total: checks.length,
      failures: checks.filter(row => row.status === 'FAIL') }, null, 2));
    if (!result.ok) process.exitCode = 1;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
