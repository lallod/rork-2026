const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { parse } = require('csv-parse/sync');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file); assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', source)(name => {
    if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name));
    if (name === '@/lib/supabase/client') return { isSupabaseAuthEnabled: () => { throw Error('No live access in this test'); }, supabase: null };
    if (name === '@/lib/profile/profileOptions') return { isProfileChoiceIconName: () => false };
    throw Error('Unexpected dependency: ' + name);
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const fixture = () => ({ format: 'kurdlove.profile-choice-source.v1',
  scope: { environment: 'local-fixture', project: 'isolated-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
  groups: [
    { id: id(1), slug: 'occupation', label: 'Occupation', description: 'Choose a field of work.', active: true, sort_order: 20 },
    { id: id(2), slug: 'interest_kurdish_culture', label: 'Culture', description: null, active: true, sort_order: 30 },
    { id: id(3), slug: 'retired', label: 'Retired group', description: '', active: false, sort_order: 10 },
  ],
  options: [
    { id: id(11), group_slug: 'occupation', value: 'engineer-code', label: 'Engineer', keywords: ['engineering', 'work', 'work'], active: true, sort_order: 10 },
    { id: id(12), group_slug: 'interest_kurdish_culture', value: 'engineer-code', label: 'Engineer', keywords: ['culture'], active: true, sort_order: 0 },
    { id: id(13), group_slug: 'retired', value: '__proto__', label: 'Unlisted', keywords: [], active: true, sort_order: 1 },
    { id: id(14), group_slug: 'occupation', value: 'old', label: 'Inactive', keywords: [], active: false, sort_order: 2 },
  ] });
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-profile-choice-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('packages/shared/src/profileChoiceReview.ts'), app = load('rork-2026-main/expo/lib/api/profileOptions.ts');
  const sources = [...api.PROFILE_CHOICE_SOURCE_FILES, 'packages/shared/src/profileChoiceReview.ts',
    'apps/web/app/admin/language-catalog.generated.json', 'apps/web/app/admin/language-export.generated.json',
    'rork-2026-main/expo/app.json'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const checks = [], source = fixture(); let catalog, proposal, preview;
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  await check('Exactly four existing registered fields are aligned without translating identity or user data', () => {
    const fields = parse(fs.readFileSync(path.join(root, api.PROFILE_CHOICE_SOURCE_FILES[0])), { columns: true });
    const selected = fields.filter(row => ['profile_option_groups', 'profile_options'].includes(row.table) && row.disposition === 'system-localize');
    assert.deepEqual(selected.map(row => row.table + '.' + row.column).sort(), api.PROFILE_CHOICE_FIELDS.map(row => row.table + '.' + row.column).sort());
    assert.equal(api.PROFILE_CHOICE_FIELDS.length, 4);
  });
  await check('Real local SQL schema confirms nullable description, keyword arrays and stable composite value identity', async () => {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202606280012_admin_dashboard_v2.sql'), 'utf8');
    const start = sql.indexOf('create table if not exists public.profile_option_groups ('), end = sql.indexOf('create table if not exists public.service_category_options (');
    assert.ok(start >= 0 && end > start);
    const db = new PGlite();
    try {
      await db.exec(sql.slice(start, end));
      const columns = (await db.query("select table_name,column_name,udt_name,is_nullable from information_schema.columns where table_name in ('profile_option_groups','profile_options') and table_schema='public'")).rows;
      for (const spec of api.PROFILE_CHOICE_FIELDS) {
        const actual = columns.find(row => row.table_name === spec.table && row.column_name === spec.column);
        assert.equal(actual.udt_name, spec.storage === 'text[]' ? '_text' : 'text'); assert.equal(actual.is_nullable, spec.nullable ? 'YES' : 'NO');
      }
      const constraints = (await db.query("select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.profile_options'::regclass")).rows;
      assert.ok(constraints.some(row => row.definition === 'UNIQUE (group_slug, value)'));
      fs.writeFileSync(path.join(out, 'schema-evidence.json'), JSON.stringify({ columns, constraints, isolated: true }, null, 2) + '\n');
    } finally { await db.close(); }
  });
  await check('Current app fetch excludes descriptions and choice controls use localized labels plus original search aliases', () => {
    const content = fs.readFileSync(path.join(root, 'rork-2026-main/expo/lib/api/profileOptions.ts'), 'utf8');
    const file = ts.createSourceFile('profileOptions.ts', content, ts.ScriptTarget.Latest, true), selections = [];
    const visit = node => { if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'select') selections.push(node.arguments[0].text); ts.forEachChild(node, visit); }; visit(file);
    assert.deepEqual(selections, ['slug,label', 'group_slug,value,label,keywords,metadata']);
    const controls = fs.readFileSync(path.join(root, 'rork-2026-main/expo/components/ProfileChoiceControls.tsx'), 'utf8');
    assert.match(controls, /LocalizedText as Text/); assert.match(controls, /option\.label, t\(option\.label\), option\.value, \.\.\.\(option\.keywords/);
  });
  await check('Source snapshot produces source-bound per-record rows, preserving empty descriptions and duplicate keyword positions', async () => {
    catalog = await api.createProfileChoiceCatalog(source, 'ckb-IQ');
    assert.equal(catalog.rows.length, 12); assert.equal(new Set(catalog.rows.map(row => row.id)).size, 12);
    assert.equal(catalog.rows.filter(row => row.column === 'description').length, 1);
    assert.equal(catalog.rows.filter(row => row.column === 'keywords').length, 4);
    assert.equal(catalog.sourceFingerprint, hash(JSON.stringify(api.checkedProfileChoiceSource(source))));
    assert.equal(catalog.direction, 'rtl'); assert.equal(catalog.sourceCompleteness, 'not-proven-by-snapshot');
    assert.equal(catalog.activation, 'not-requested'); assert.equal(catalog.approval, 'not-granted');
  });
  if (catalog) {
    await check('Partial Sorani preview keeps missing translations explicit and source labels as fallback', async () => {
      const row = catalog.rows.find(row => row.recordId === id(11) && row.column === 'label');
      proposal = { format: api.PROFILE_CHOICE_FORMAT, sourceFingerprint: catalog.sourceFingerprint, locale: 'ckb-IQ',
        changes: [{ id: row.id, sourceHash: row.sourceHash, translation: '\u0626\u06d5\u0646\u062f\u0627\u0632\u06cc\u0627\u0631' }] };
      preview = await api.previewProfileChoiceProposal(source, proposal);
      assert.equal(preview.missing.length, 11); assert.equal(preview.previewOnly, true);
      assert.equal(preview.groups[0].options[0].displayLabel, proposal.changes[0].translation);
      assert.equal(preview.groups[1].options[0].displayLabel, 'Engineer');
      assert.equal(preview.groups[1].description.source, null); assert.equal(preview.groups[2].description.source, '');
      assert.ok(preview.rows.filter(row => row.translation === null).every(row => row.status === 'missing-translation'));
    });
    await check('Existing app selection helpers prove translated labels must never overwrite stored label/value modes', () => {
      const groups = source.groups.map(group => ({ slug: group.slug, label: group.label,
        options: source.options.filter(row => row.group_slug === group.slug).map(row => ({ value: row.value, label: row.label, keywords: row.keywords })) }));
      const current = preview.groups[0].options[0];
      assert.equal(app.profileOptionsForGroup(groups, 'occupation', [], 'label')[0].value, current.selection.legacyLabelMode);
      assert.equal(app.profileOptionsForGroup(groups, 'occupation', [], 'value')[0].value, current.selection.valueMode);
      assert.equal(app.profileInterestGroupsFromMasterData(groups, [])[0].options[0].value, preview.groups[1].options[0].selection.legacyLabelMode);
      assert.notEqual(current.displayLabel, current.selection.legacyLabelMode); assert.notEqual(current.displayLabel, current.selection.valueMode);
    });
    await check('Translated aliases augment rather than replace original keywords, preserving duplicate source positions', async () => {
      const value = structuredClone(proposal);
      const row = catalog.rows.find(row => row.recordId === id(11) && row.column === 'keywords' && row.index === 1);
      value.changes.push({ id: row.id, sourceHash: row.sourceHash, translation: '\u06a9\u0627\u0631' });
      const result = await api.previewProfileChoiceProposal(source, value), option = result.groups[0].options[0];
      assert.deepEqual(option.originalKeywords, ['engineering', 'work', 'work']); assert.deepEqual(option.localizedKeywords, ['\u06a9\u0627\u0631']);
      for (const term of ['Engineer', option.displayLabel, 'engineer-code', 'engineering', 'work', '\u06a9\u0627\u0631']) assert.ok(option.searchTerms.includes(term));
    });
    await check('Inactive groups/options remain marked inactive and no retired option is reactivated', () => {
      assert.equal(preview.groups[2].active, false); assert.equal(preview.groups[2].options[0].active, false);
      assert.equal(preview.groups[0].options[1].active, false);
      assert.equal(preview.groups[2].options[0].selection.valueMode, '__proto__'); assert.equal({}.polluted, undefined);
    });
    await check('Every source change including keyword order, identity, state and scope invalidates proposals', async () => {
      for (const mutate of [s => s.groups[0].label += ' changed', s => s.groups[0].description = null, s => s.options[0].label += ' changed',
        s => s.options[0].value += ' changed', s => s.options[0].keywords.reverse(), s => s.groups[0].active = false,
        s => s.groups[0].sort_order++, s => s.scope.project = 'different', s => s.scope.environment = 'staging', s => s.capturedAt = '2026-10-07T01:00:00.000Z',
        s => s.options[0].id = id(99), s => s.groups.reverse()]) {
        const changed = fixture(); mutate(changed); await assert.rejects(api.previewProfileChoiceProposal(changed, proposal), /source changed/);
      }
    });
    await check('Unknown rows, duplicate proposals, wrong hashes, bad locales and identity edits are rejected', async () => {
      for (const mutate of [p => p.changes[0].id = 'unknown', p => p.changes.push({ ...p.changes[0] }), p => p.changes[0].sourceHash = '0'.repeat(64),
        p => p.changes[0].recordId = id(99), p => p.locale = 'ar', p => p.format = 'other', p => p.sourceFingerprint = '', p => p.approved = true]) {
        const value = structuredClone(proposal); mutate(value); await assert.rejects(api.previewProfileChoiceProposal(source, value));
      }
    });
    await check('Invalid Unicode, oversized translations and added template variables cannot be reviewed', async () => {
      for (const translation of ['', ' ', '\ud800', '\udc00', '\u0000', '\u007f', 'x'.repeat(32768), '{sender}', '{{secret}}']) {
        const value = structuredClone(proposal); value.changes[0].translation = translation; await assert.rejects(api.previewProfileChoiceProposal(source, value));
      }
    });
    await check('Aggregate proposal text is bounded before hashing or review allocation', async () => {
      const input = fixture();
      input.options = Array.from({ length: 70 }, (_, i) => ({ ...input.options[0], id: id(100 + i), value: String(i), keywords: [] }));
      const boundedCatalog = await api.createProfileChoiceCatalog(input, 'ckb-IQ');
      const value = { format: api.PROFILE_CHOICE_FORMAT, sourceFingerprint: boundedCatalog.sourceFingerprint, locale: 'ckb-IQ',
        changes: boundedCatalog.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: 'x'.repeat(32767) })) };
      await assert.rejects(api.previewProfileChoiceProposal(input, value), /proposal exceeds the local review bound/);
    });
    await check('Sorani joining, punctuation, literal markup and formula-like text remain non-executed exact text', async () => {
      const value = structuredClone(proposal); value.changes[0].translation = '\u0626\u200c\u0626\u200d\u0626 "<b>literal</b>" =SUM(A1)';
      assert.equal((await api.previewProfileChoiceProposal(source, value)).groups[0].options[0].displayLabel, value.changes[0].translation);
    });
    await check('All caller data is captured before hashing and output mutation cannot affect the source', async () => {
      const input = fixture(), value = structuredClone(proposal), pending = api.previewProfileChoiceProposal(input, value);
      input.options[0].keywords.push('MUTATED'); value.locale = 'en-US'; value.sourceFingerprint = '0'.repeat(64); value.changes[0].translation = 'MUTATED';
      assert.deepEqual(await pending, preview);
      const result = await api.previewProfileChoiceProposal(source, proposal); result.groups[0].options[0].originalKeywords.push('MUTATED');
      assert.deepEqual(source, fixture());
    });
    await check('English preview uses registered LTR without turning source text into approved translation', async () => {
      const result = await api.previewProfileChoiceProposal(source, { ...proposal, locale: 'en-US', changes: [] });
      assert.equal(result.direction, 'ltr'); assert.equal(result.missing.length, catalog.rows.length);
      assert.equal(result.approval, 'not-granted'); assert.equal(result.groups[0].displayLabel, source.groups[0].label);
    });
    await check('Unknown metadata, private fields and accessor objects never enter the adapter', async () => {
      for (const mutate of [s => s.groups[0].metadata = { token: 'PRIVATE' }, s => s.options[0].email = 'PRIVATE',
        s => s.userProfiles = [], s => Object.defineProperty(s.options[0], 'label', { get: () => { throw Error('Getter must not run'); }, enumerable: true })]) {
        const value = fixture(); mutate(value); assert.throws(() => api.checkedProfileChoiceSource(value), /source shape/);
      }
      assert.doesNotMatch(JSON.stringify(preview), /PRIVATE/);
    });
    await check('Malformed references, duplicate IDs/values, arrays and timestamps are rejected before preview', () => {
      for (const mutate of [s => s.groups[0].id = 'invalid', s => s.groups.push({ ...s.groups[0] }), s => s.groups[1].slug = s.groups[0].slug,
        s => s.options[1].id = s.options[0].id, s => s.options[1].group_slug = 'missing', s => s.options[1].group_slug = 'occupation',
        s => s.options[0].keywords = 'engineering', s => s.options[0].keywords = [null], s => s.groups[0].active = 'true',
        s => s.groups[0].sort_order = NaN, s => s.capturedAt = '2026-02-30T00:00:00.000Z', s => s.scope.sourceLocale = 'ckb-IQ']) {
        const value = fixture(); mutate(value); assert.throws(() => api.checkedProfileChoiceSource(value));
      }
    });
    await check('Group, option, keyword, aggregate text and field-count bounds reject excessive snapshots', () => {
      for (const mutate of [s => s.groups = Array(201).fill(s.groups[0]), s => s.options = Array(5001).fill(s.options[0]),
        s => s.options[0].keywords = Array(101).fill('word'),
        s => s.options = Array.from({ length: 40 }, (_, i) => ({ ...s.options[0], id: id(100 + i), value: String(i), label: 'x'.repeat(32767) })),
        s => s.options = Array.from({ length: 120 }, (_, i) => ({ ...s.options[0], id: id(100 + i), value: String(i), keywords: Array(100).fill('x') }))]) {
        const value = fixture(); mutate(value); assert.throws(() => api.checkedProfileChoiceSource(value));
      }
    });
    await check('JSON roundtrip retains separate display/identity fields and a complete review remains unapproved', async () => {
      const result = await api.previewProfileChoiceProposal(source, { ...proposal, changes: catalog.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: row.source + ' review' })) });
      assert.equal(result.missing.length, 0); assert.equal(result.approval, 'not-granted'); assert.equal(result.activation, 'not-requested');
      assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
      for (const group of result.groups) for (const option of group.options) {
        const original = source.options.find(row => row.id === option.id); assert.equal(option.selection.valueMode, original.value); assert.equal(option.selection.legacyLabelMode, original.label);
      }
      fs.writeFileSync(path.join(out, 'local-fixture-review.json'), JSON.stringify(result, null, 2) + '\n');
    });
  }
  await check('Existing app, source register, SQL, catalogs and configuration stay byte-identical', () => {
    for (const row of sources) assert.equal(hash(fs.readFileSync(path.join(root, row.file))), row.sha256);
    assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_profile_choices').risk, 'local');
  });
  fs.writeFileSync(path.join(out, 'field-contract.json'), JSON.stringify({ fields: api.PROFILE_CHOICE_FIELDS, sources, liveRowsRead: 0,
    note: 'Field register records the keyword base type as text; actual SQL stores text[]. Descriptions are not fetched by the current mobile API. Neither is a claim about live row contents.' }, null, 2) + '\n');
  const result = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, sources,
    scope: 'Four existing fields. Local source alignment and inert preview adapter with synthetic snapshots and isolated SQL only; no live database, Excel row export, admin activation or native UI change.' };
  fs.writeFileSync(path.join(out, 'profile-choice-results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
