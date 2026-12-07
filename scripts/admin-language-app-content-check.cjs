const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { parse } = require('csv-parse/sync');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const compile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
function load(file) {
  file = path.resolve(root, file); assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compile(fs.readFileSync(file, 'utf8')))(name => {
    if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name));
    throw Error('No network or external dependencies allowed: ' + name);
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
function sourceFunction(file, name, dependencies = {}) {
  const parsed = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found.push(node);
    ts.forEachChild(node, visit);
  }
  visit(parsed); assert.equal(found.length, 1, name);
  return new Function(...Object.keys(dependencies), compile(found[0].getText(parsed)) + `\nreturn ${name};`)(...Object.values(dependencies));
}
const id = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const block = (n, overrides = {}) => ({ id: id(n), slug: `block-${n}`, area: 'welcome', title: 'Services',
  body: 'Find providers in your community.', cta_label: null, cta_target: null, image_key: null,
  locale: 'en', active: true, sort_order: n, ...overrides });
const fixture = () => ({ format: 'kurdlove.app-content-source.v1',
  scope: { environment: 'local-fixture', project: 'isolated-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
  blocks: [block(1), block(2, { area: 'settings-help', title: ' Help ', cta_label: ' Open Safety Center ', cta_target: '/safety' }),
    block(3, { active: false, title: '', body: ' ', cta_label: '', image_key: 'retired' }),
    block(4, { area: 'settings-privacy', title: 'Privacy', body: 'Ask {name} about {{topic}}.', cta_label: 'Contact support', cta_target: '/settings-detail?section=help' })] });
const sorani = '\u0626\u06d5\u0645 \u062e\u0632\u0645\u06d5\u062a\u06d5';
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-app-content-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('packages/shared/src/appContentReview.ts');
  const sources = [...api.APP_CONTENT_SOURCE_FILES, 'packages/shared/src/appContentReview.ts',
    'packages/shared/src/languageTemplateRules.ts', 'apps/web/app/admin/language-catalog.generated.json',
    'apps/web/app/admin/language-export.generated.json', 'rork-2026-main/expo/app.json'].map(file => ({ file, sha256: hash(read(file)) }));
  const checks = [], source = fixture(); let catalog, proposal, preview, seededBlocks;
  const check = async (name, run) => { try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  await check('Exactly the three registered system-localize fields enter review; identity and links do not', () => {
    const registered = parse(read(api.APP_CONTENT_SOURCE_FILES[0]), { columns: true })
      .filter(row => row.table === 'app_content_blocks' && row.disposition === 'system-localize');
    assert.deepEqual(registered.map(row => row.column).sort(), api.APP_CONTENT_FIELDS.map(row => row.column).sort());
    assert.equal(registered.length, 3);
  });
  await check('Actual isolated schema, release guard and five policy seed rows retain existing constraints', async () => {
    const sql = read('supabase/migrations/202606280012_admin_dashboard_v2.sql');
    const start = sql.indexOf('create table if not exists public.app_content_blocks (');
    const end = sql.indexOf('\n);', start) + 3; assert.ok(start >= 0 && end > start);
    const guard = read('supabase/migrations/202607100016_master_data_release_guards.sql');
    const markerStart = guard.indexOf('create or replace function public.text_has_preview_marker(');
    const markerEnd = guard.indexOf('$$;', markerStart) + 3;
    const releaseStart = guard.indexOf('create or replace function public.guard_app_content_block_release()');
    assert.ok(markerStart >= 0 && markerEnd > markerStart && releaseStart > markerEnd);
    const db = new PGlite();
    try {
      await db.exec(sql.slice(start, end)); await db.exec(guard.slice(markerStart, markerEnd)); await db.exec(guard.slice(releaseStart));
      const columns = (await db.query("select column_name,udt_name,is_nullable from information_schema.columns where table_schema='public' and table_name='app_content_blocks'")).rows;
      for (const field of api.APP_CONTENT_FIELDS) {
        const actual = columns.find(row => row.column_name === field.column);
        assert.equal(actual.udt_name, field.storage); assert.equal(actual.is_nullable, field.nullable ? 'YES' : 'NO');
      }
      const constraints = (await db.query("select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.app_content_blocks'::regclass")).rows;
      assert.ok(constraints.some(row => row.definition === 'UNIQUE (slug)'));
      await db.exec(read('supabase/migrations/202607100040_settings_policy_content_blocks.sql'));
      seededBlocks = (await db.query('select id,slug,area,title,body,cta_label,cta_target,image_key,locale,active,sort_order from public.app_content_blocks order by slug')).rows;
      assert.equal(seededBlocks.length, 5);
      await assert.rejects(db.query("insert into public.app_content_blocks(slug,area,title,body) values ('short','welcome','Title','short')"));
      await assert.rejects(db.query("insert into public.app_content_blocks(slug,area,title,body) values ('marker','welcome','Test content','Long enough body')"));
      await assert.rejects(db.query("insert into public.app_content_blocks(slug,area,title,body,locale) values ($1,'welcome','Title','Long enough body','ckb-IQ')", [seededBlocks[0].slug]));
      await db.query("insert into public.app_content_blocks(slug,area,title,body,active) values ('inactive','welcome','','',false)");
      fs.writeFileSync(path.join(out, 'schema-evidence.json'), JSON.stringify({ columns, constraints, policySeedCount: 5,
        isolated: true, noLiveRows: true, guardPreserved: true }, null, 2) + '\n');
    } finally { await db.close(); }
  });
  await check('Current API reads English source locales without fetching executable targets or image keys', () => {
    const parsed = ts.createSourceFile('content.ts', read('rork-2026-main/expo/lib/api/content.ts'), ts.ScriptTarget.Latest, true);
    const calls = [];
    function visit(node) {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression))
        calls.push({ name: node.expression.name.text, args: node.arguments.map(value => ts.isStringLiteral(value) ? value.text : value.getText(parsed)) });
      ts.forEachChild(node, visit);
    }
    visit(parsed);
    assert.deepEqual(calls.filter(row => row.name === 'select').map(row => row.args[0]), ['slug,area,title,body,cta_label,locale']);
    assert.deepEqual(calls.filter(row => row.name === 'eq').reverse().map(row => row.args[0]), ['active', 'area']);
    assert.deepEqual(calls.filter(row => row.name === 'in').map(row => row.args), [['locale', '["en", "en-US"]']]);
    assert.deepEqual(calls.filter(row => row.name === 'order').reverse().map(row => row.args[0]), ['sort_order', 'title']);
  });
  await check('Source-bound rows cover active and inactive text, distinguishing null and blank fields', async () => {
    catalog = await api.createAppContentCatalog(source, 'ckb-IQ');
    assert.equal(catalog.rows.length, 8); assert.equal(new Set(catalog.rows.map(row => row.id)).size, 8);
    assert.equal(catalog.omittedFields.length, 4); assert.equal(catalog.omittedFields[0].reason, 'null');
    assert.equal(catalog.sourceFingerprint, hash(JSON.stringify(api.checkedAppContentSource(source))));
    assert.equal(catalog.direction, 'rtl'); assert.equal(catalog.sourceCompleteness, 'not-proven-by-snapshot');
    assert.ok(catalog.rows.every(row => row.review === 'human-required'));
    assert.equal(catalog.approval, 'not-granted'); assert.equal(catalog.activation, 'not-requested');
    const retired = fixture(); retired.blocks[2].title = 'Retired';
    assert.equal((await api.createAppContentCatalog(retired, 'ckb-IQ')).rows.find(row => row.recordId === id(3)).active, false);
  });
  if (catalog) {
    await check('Partial Sorani proposal has explicit missing text and leaves original behavior values intact', async () => {
      proposal = { format: api.APP_CONTENT_FORMAT, sourceFingerprint: catalog.sourceFingerprint, locale: 'ckb-IQ',
        changes: catalog.rows.filter(row => (row.recordId === id(1) && row.column === 'title') || (row.recordId === id(2) && row.column === 'cta_label'))
          .map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: sorani })) };
      preview = await api.previewAppContentProposal(source, proposal);
      assert.equal(preview.missing.length, 6); assert.equal(preview.blocks[0].display.title.display, sorani);
      assert.equal(preview.blocks[0].display.body.status, 'missing-translation');
      assert.equal(preview.blocks[0].display.body.display, source.blocks[0].body);
      assert.equal(preview.blocks[1].behavior.actionLabel, 'Open Safety Center');
      assert.equal(preview.blocks[1].source.cta_label, ' Open Safety Center ');
      assert.equal(preview.blocks[2].display.ctaLabel.display, ''); assert.equal(preview.blocks[0].display.ctaLabel.display, null);
      assert.equal(preview.blocks[2].currentAppEligibility, false); assert.equal(preview.runtimeReady, false);
    });
    await check('Actual welcome classifier retains its service image using original title, not translated display', () => {
      const classify = sourceFunction('rork-2026-main/expo/app/welcome.tsx', 'getWelcomeVisualKey');
      const current = preview.blocks[0];
      assert.equal(classify({ slug: current.behavior.slug, title: current.behavior.visualTitle }), 'services');
      assert.equal(classify({ slug: current.behavior.slug, title: current.display.title.display }), 'dating');
    });
    await check('Actual settings dispatcher, account guard and pending lock still use original action label', () => {
      const routes = [], pending = new Set(); let current = true;
      const handle = sourceFunction('rork-2026-main/expo/app/settings-detail.tsx', 'handleAction', {
        settingsAccount: { isCurrent: () => current }, pendingActionLabels: pending, router: { push: route => routes.push(route) } });
      handle(preview.blocks[1].display.ctaLabel.display); assert.equal(routes.length, 0);
      handle(preview.blocks[1].behavior.actionLabel); assert.deepEqual(routes, [{ pathname: '/settings-detail', params: { section: 'safety-center' } }]);
      pending.add('Open Safety Center'); handle(preview.blocks[1].behavior.actionLabel); assert.equal(routes.length, 1);
      pending.clear(); current = false; handle(preview.blocks[1].behavior.actionLabel); assert.equal(routes.length, 1);
      const config = sourceFunction('rork-2026-main/expo/app/settings-detail.tsx', 'configWithLiveContentBlocks');
      const result = config({ sections: [] }, [{ title: source.blocks[1].title, body: source.blocks[1].body, ctaLabel: source.blocks[1].cta_label }]);
      assert.equal(result.sections[0].actionLabel, preview.blocks[1].behavior.actionLabel);
    });
    await check('Policy seed source has all 15 texts and all five CTA labels use explicit local destinations', async () => {
      assert.ok(seededBlocks);
      const seeded = { ...fixture(), blocks: seededBlocks }, result = await api.createAppContentCatalog(seeded, 'ckb-IQ');
      assert.equal(result.rows.length, 15); assert.ok(result.rows.every(row => row.review === 'human-required'));
      const results = seededBlocks.map(row => {
        const routes = [];
        const handle = sourceFunction('rork-2026-main/expo/app/settings-detail.tsx', 'handleAction', {
          settingsAccount: { isCurrent: () => true }, pendingActionLabels: new Set(), router: { push: route => routes.push(route) } });
        handle(row.cta_label); return { slug: row.slug, sourceLabel: row.cta_label, storedTarget: row.cta_target, actualRoutes: routes };
      });
      const destinations = { 'Report a concern': 'help', 'Open Safety Center': 'safety-center',
        'Review privacy settings': 'safety', 'Contact support': 'help', 'Read safety guidance': 'guidelines' };
      for (const row of results) assert.deepEqual(row.actualRoutes,
        [{ pathname: '/settings-detail', params: { section: destinations[row.sourceLabel] } }]);
      fs.writeFileSync(path.join(out, 'current-action-boundary.json'), JSON.stringify({ localSeedOnly: true, results,
        limitation: 'Actual source dispatch is executed locally. A concern without a content target opens support; privacy opens controls, not the policy page. No live rows, native navigation or language/policy approval is proven. Stored targets remain opaque evidence.' }, null, 2) + '\n');
    });
    await check('Every content/control/source-scope change invalidates old proposals', async () => {
      for (const mutate of [s => s.blocks[0].title += ' changed', s => s.blocks[0].body += ' changed', s => s.blocks[0].cta_label = 'New',
        s => s.blocks[0].slug += '-new', s => s.blocks[0].id = id(99), s => s.blocks[0].area = 'settings-help',
        s => s.blocks[0].cta_target = '/other', s => s.blocks[0].image_key = 'other', s => s.blocks[0].locale = 'en-US',
        s => s.blocks[0].active = false, s => s.blocks[0].sort_order++, s => s.blocks.reverse(),
        s => s.scope.project = 'another', s => s.scope.environment = 'staging', s => s.capturedAt = '2026-10-07T01:00:00.000Z']) {
        const input = fixture(); mutate(input); await assert.rejects(api.previewAppContentProposal(input, proposal), /source changed/);
      }
    });
    await check('Unknown/duplicate proposal rows, stale hashes, unexpected fields and locales fail closed', async () => {
      for (const mutate of [p => p.changes[0].id = 'app-content.' + '0'.repeat(64), p => p.changes.push({ ...p.changes[0] }),
        p => p.changes[0].sourceHash = '0'.repeat(64), p => p.changes[0].column = 'cta_target', p => p.locale = 'ar',
        p => p.approved = true, p => p.format = 'other', p => p.sourceFingerprint = '', p => p.changes = 'wrong']) {
        const input = structuredClone(proposal); mutate(input); await assert.rejects(api.previewAppContentProposal(source, input));
      }
    });
    await check('Missing, renamed, repeated and reformatted parameters cannot change template meaning', async () => {
      const row = catalog.rows.find(row => row.recordId === id(4) && row.column === 'body');
      const withText = translation => ({ ...proposal, changes: [{ id: row.id, sourceHash: row.sourceHash, translation }] });
      const valid = await api.previewAppContentProposal(source, withText(sorani + ' {{topic}} {name}'));
      assert.equal(valid.blocks[3].display.body.proposed, sorani + ' {{topic}} {name}');
      for (const value of ['{name}', '{{topic}} {sender}', '{{topic}} {name} {name}', '{topic} {name}', '{{topic}} {{name}}', '{name, plural, one{x} other{y}}'])
        await assert.rejects(api.previewAppContentProposal(source, withText(value)));
    });
    await check('Invalid Unicode, control characters, blank or oversized translations are rejected', async () => {
      for (const translation of ['', ' ', '\ud800', '\udc00', '\u0000', '\u007f', '\u0085', 'x'.repeat(32768), '{sender}']) {
        const input = structuredClone(proposal); input.changes[0].translation = translation;
        await assert.rejects(api.previewAppContentProposal(source, input));
      }
    });
    await check('Sorani joining characters, literal markup and formula-like strings remain inert exact text', async () => {
      const input = structuredClone(proposal); input.changes[0].translation = sorani + '\u200c\u200d =SUM(A1) <b>literal</b>';
      const result = await api.previewAppContentProposal(source, input);
      assert.equal(result.blocks[0].display.title.display, input.changes[0].translation);
    });
    await check('Empty source snapshots and English proposals do not imply translation approval', async () => {
      const empty = await api.createAppContentCatalog({ ...source, blocks: [] }, 'en-US');
      assert.equal(empty.rows.length, 0); assert.equal(empty.sourceCompleteness, 'not-proven-by-snapshot');
      const result = await api.previewAppContentProposal(source, { ...proposal, locale: 'en-US', changes: [] });
      assert.equal(result.direction, 'ltr'); assert.equal(result.missing.length, 8); assert.equal(result.approval, 'not-granted');
    });
    await check('Caller changes during hashing and changes to returned models cannot mutate accepted source', async () => {
      const input = fixture(), value = structuredClone(proposal), pending = api.previewAppContentProposal(input, value);
      input.blocks[0].title = 'MUTATED'; input.scope.project = 'mutated'; value.locale = 'en-US';
      value.sourceFingerprint = '0'.repeat(64); value.changes[0].translation = 'MUTATED';
      assert.deepEqual(await pending, preview);
      const result = await api.previewAppContentProposal(source, proposal); result.blocks[0].source.title = 'MUTATED';
      result.sourceScope.project = 'mutated'; assert.deepEqual(source, fixture());
    });
    await check('Globally unique slug, valid UUID, integer state and canonical source timestamp are enforced', () => {
      for (const mutate of [s => s.blocks[0].id = 'bad', s => s.blocks[1].id = s.blocks[0].id,
        s => s.blocks[1].slug = s.blocks[0].slug, s => s.blocks[0].locale = 'ckb-IQ', s => s.blocks[0].active = 'true',
        s => s.blocks[0].sort_order = 1.5, s => s.blocks[0].sort_order = 2147483648,
        s => s.blocks[0].title = null, s => s.blocks[0].body = null, s => s.blocks[0].area = ' ',
        s => s.scope.sourceLocale = 'ckb-IQ', s => s.capturedAt = '2026-02-30T00:00:00.000Z']) {
        const input = fixture(); mutate(input); assert.throws(() => api.checkedAppContentSource(input));
      }
    });
    await check('Metadata, private properties, prototypes, symbols and accessors never enter the model', () => {
      let reads = 0;
      for (const mutate of [s => s.blocks[0].metadata = { secret: 'PRIVATE' }, s => s.blocks[0].email = 'PRIVATE',
        s => Object.defineProperty(s.blocks[0], 'hidden', { value: 'PRIVATE' }), s => s.blocks[0][Symbol('private')] = 'PRIVATE',
        s => Object.setPrototypeOf(s.blocks[0], { inherited: 'PRIVATE' }),
        s => Object.defineProperty(s.blocks[0], 'title', { enumerable: true, get() { reads++; return 'PRIVATE'; } })]) {
        const input = fixture(); mutate(input); assert.throws(() => api.checkedAppContentSource(input));
      }
      assert.equal(reads, 0); assert.doesNotMatch(JSON.stringify(preview), /PRIVATE/);
    });
    await check('Sparse/decorated/accessor arrays cannot skip validation or invoke getters', async () => {
      let reads = 0;
      for (const mutate of [list => delete list[0], list => list.extra = 'unexpected',
        list => Object.defineProperty(list, '0', { get() { reads++; return source.blocks[0]; }, enumerable: true })]) {
        const input = fixture(); mutate(input.blocks); assert.throws(() => api.checkedAppContentSource(input));
        const value = structuredClone(proposal); mutate(value.changes); await assert.rejects(api.previewAppContentProposal(source, value));
      }
      assert.equal(reads, 0);
    });
    await check('Record count, source text and proposal text have independent bounded limits', async () => {
      for (const blocks of [Array(2001).fill(block(1)), Array.from({ length: 40 }, (_, i) => block(i, { body: 'x'.repeat(32767) })), [block(1, { title: 'x'.repeat(32768) })]])
        assert.throws(() => api.checkedAppContentSource({ ...fixture(), blocks }));
      const input = { ...fixture(), blocks: Array.from({ length: 40 }, (_, i) => block(i)) };
      const large = await api.createAppContentCatalog(input, 'ckb-IQ');
      await assert.rejects(api.previewAppContentProposal(input, { ...proposal, sourceFingerprint: large.sourceFingerprint,
        changes: large.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: 'x'.repeat(32767) })) }), /proposal exceeds/);
      await assert.rejects(api.previewAppContentProposal(source, { ...proposal, changes: Array(6001).fill(proposal.changes[0]) }), /oversized/);
    });
    await check('Opaque links and image keys remain exact evidence, never executable or translatable', async () => {
      const input = fixture(); input.blocks[0].cta_target = 'javascript:shouldNeverRun()'; input.blocks[0].image_key = '__proto__';
      const result = await api.createAppContentCatalog(input, 'ckb-IQ');
      const value = await api.previewAppContentProposal(input, { ...proposal, sourceFingerprint: result.sourceFingerprint, changes: [] });
      assert.equal(value.blocks[0].source.cta_target, input.blocks[0].cta_target);
      assert.equal(value.blocks[0].source.image_key, '__proto__'); assert.equal(value.blocks[0].targetUsage, 'not-fetched-by-current-app-do-not-execute');
      assert.ok(value.rows.every(row => !['cta_target', 'image_key', 'locale', 'slug', 'area'].includes(row.column)));
      assert.equal(value.runtimeReady, false);
    });
    await check('A complete review preserves source identity and still cannot authorize activation or publication', async () => {
      const result = await api.previewAppContentProposal(source, { ...proposal,
        changes: catalog.rows.map(row => ({ id: row.id, sourceHash: row.sourceHash, translation: sorani + ' ' + row.source })) });
      assert.equal(result.missing.length, 0); assert.equal(result.approval, 'not-granted'); assert.equal(result.activation, 'not-requested');
      assert.equal(result.runtimeReady, false); assert.equal(result.previewOnly, true);
      assert.deepEqual(result.blocks.map(row => row.source), source.blocks); assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
      fs.writeFileSync(path.join(out, 'local-fixture-review.json'), JSON.stringify(result, null, 2) + '\n');
    });
  }
  await check('App, schema, source register, catalogs and configuration are unchanged; scan stage is local only', () => {
    for (const row of sources) assert.equal(hash(read(row.file)), row.sha256);
    assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_app_content').risk, 'local');
  });
  fs.writeFileSync(path.join(out, 'field-contract.json'), JSON.stringify({ fields: api.APP_CONTENT_FIELDS, sources, liveRowsRead: 0,
    runtimeReady: false, notes: ['Global unique slug, not a per-locale key.', 'Current API reads only en/en-US source rows and does not fetch CTA targets/image keys.',
      'Welcome visuals and settings actions depend on original strings.', 'Blank/null text stays explicit; unknown metadata is excluded.',
      'Actual database source, legal review and activation are not proven by these local fixtures. Workbook/UI evidence is recorded separately.'] }, null, 2) + '\n');
  const result = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, sources,
    scope: 'C02 three registered app_content_blocks text fields. Local adapter/source reconciliation, current app-source execution and isolated SQL only. No live access or activation.' };
  fs.writeFileSync(path.join(out, 'app-content-results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
