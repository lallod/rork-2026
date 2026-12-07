const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { ts, evaluate } = require('./lib/isolated-source-test.cjs');
const { translator } = require('./admin-language-profile-display-check.cjs');

const root = path.resolve(__dirname, '..');
const evidence = 'docs/verification/c02-source-delta-2026-10-15';
const baseline = 'tmp/c02-source-delta-20261015/before.json';
const admin = 'apps/web/app/admin/';
const app = 'rork-2026-main/expo/';
const city = app + 'lib/onboarding/cityLookup.ts';
const birthday = app + 'components/BirthdaySelector.tsx';
const history = 'docs/verification/c02-dictionary-provenance-2026-10-08/readback.json';
const supplement = 'docs/i18n/translation-source-supplements.json';
const changedSources = [app + 'app.json', app + 'app/auth.tsx', app + 'lib/api/auth.ts',
  app + 'lib/media/mediaUploadRecovery.ts', app + 'lib/supabase/auth.ts'];
const cityTexts = [
  'The city service is temporarily unavailable. Your entries are kept. Try again shortly.',
  'Your phone could not get a location. Try again or enter your city and country.',
];
const birthdayTexts = ['day', 'month', 'year'].flatMap(part => [`Choose ${part}`, `Birthday ${part}`]);
const read = file => fs.readFileSync(path.join(root, file));
const json = file => JSON.parse(read(file));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const normalizedHash = file => hash(read(file).toString('utf8').replace(/\r\n?/g, '\n'));
const write = (file, value) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const current = () => ({ catalog: json(admin + 'language-catalog.generated.json'),
  mapping: json(admin + 'language-export.generated.json'), source: json(admin + 'language-source.generated.json') });
function unlinked({ catalog, mapping, source }) {
  const found = new Set([...mapping.contexts, ...source.occurrences].map(row => row.runtimeId));
  return catalog.rows.filter(row => !found.has(row.id));
}
function prepare() {
  const data = current();
  const earlier = json(history);
  const oldIds = new Set(earlier.rows.map(row => row.id));
  assert.equal(oldIds.size, 1536);
  assert.deepEqual(unlinked(data).filter(row => !oldIds.has(row.id)).map(row => row.source).sort(),
    [...cityTexts, ...birthdayTexts].sort());
  assert.deepEqual(data.source.sources.filter(row => normalizedHash(row.file) !== row.sha256).map(row => row.file).sort(),
    [...changedSources].sort());
  const candidate = json('docs/verification/b01-auth-app-2026-10-14/candidate.json');
  const files = new Set([...candidate.inventory.map(row => app + row.file),
    ...data.source.sources.map(row => row.file), ...data.catalog.rows.map(row => row.file), city, birthday,
    history, admin + 'languageWorkbook.ts', admin + 'languageImport.ts', admin + 'languageAdminDeployment.ts',
    'docs/i18n/translation-context-catalog-draft.csv', 'docs/i18n/active-app-sorani-coverage.csv',
    'tmp/b01-auth-app-20261014.apk', 'tmp/b01-auth-web-test-20261014.zip',
    'docs/verification/c02-excel-client-2026-10-15/prepared.json',
    'docs/verification/c02-excel-client-2026-10-15/verification-after-close.json']);
  const controls = [...files].sort().map(file => ({ file, sha256: hash(read(file)) }));
  write(baseline, { ...data, supplement: json(supplement), controls });
  write(evidence + '/baseline.json', { task: 'C02', scope: 'Eight entries added to the unmapped set since the accepted October 8 reconciliation; not a full scan.',
    baseline, baselineSha256: hash(read(baseline)), controls, changedSources,
    sourceHash: data.source.sourceHash, catalogHash: data.catalog.sourceHash, mappingHash: data.mapping.sourceHash,
    counts: data.source.counts });
  console.log(JSON.stringify({ prepared: true, deltaEntries: 8, protectedFiles: controls.length }));
}
function verify() {
  const receipt = json(evidence + '/baseline.json');
  assert.equal(hash(read(baseline)), receipt.baselineSha256);
  const before = json(baseline), after = current(), checks = [], classifications = [];
  function test(name, run) {
    try { run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
  }
  test('Dictionary texts, IDs, translations and historical mapping are unchanged', () => {
    for (const name of ['catalog', 'mapping']) {
      assert.deepEqual(Object.keys(after[name]), Object.keys(before[name]));
      for (const key of Object.keys(after[name]).filter(key => !['sources', 'sourceHash', 'catalogHash'].includes(key))) {
        assert.deepEqual(after[name][key], before[name][key], `${name}.${key}`);
      }
      assert.deepEqual(after[name].sources.filter(row => row.file !== app + 'app.json'),
        before[name].sources.filter(row => row.file !== app + 'app.json'));
      assert.equal(after[name].sources.find(row => row.file === app + 'app.json').sha256, normalizedHash(app + 'app.json'));
    }
    assert.equal(after.mapping.catalogHash, after.catalog.sourceHash);
    assert.equal(after.source.catalogHash, after.catalog.sourceHash);
    assert.equal(after.source.mappingHash, after.mapping.sourceHash);
  });
  test('Exactly one explicitly inventoried source is added without rewriting historical inventories', () => {
    const next = json(supplement);
    assert.deepEqual(next.files.slice(0, -1), before.supplement.files);
    assert.equal(next.files.at(-1).file, city);
    assert.equal(next.files.at(-1).surface, 'mobile-runtime');
    assert.deepEqual(after.source.sources.filter(row => row.file !== city).map(row => row.file), before.source.sources.map(row => row.file));
  });
  test('All unaffected source records and occurrences are preserved exactly', () => {
    for (const key of ['sources', 'occurrences', 'dynamicOccurrences']) {
      assert.deepEqual(after.source[key].filter(row => row.file !== city && !changedSources.includes(row.file)),
        before.source[key].filter(row => !changedSources.includes(row.file)), key);
    }
    assert.deepEqual(after.source.corrections, before.source.corrections);
    assert.deepEqual(after.source.contexts.map(row => row.id), before.source.contexts.map(row => row.id));
  });
  test('Five already changed auth/config/media sources use their real current fingerprints', () => {
    for (const file of changedSources) assert.equal(after.source.sources.find(row => row.file === file).sha256, normalizedHash(file), file);
  });
  test('Two location error entries now have exact AST locations, not inferred runtime approval', () => {
    for (const source of cityTexts) {
      const row = after.catalog.rows.find(item => item.source === source);
      const occurrences = after.source.occurrences.filter(item => item.runtimeId === row.id && item.file === city);
      assert.equal(occurrences.length, 1);
      assert.equal(occurrences[0].match, 'exact');
      assert.equal(occurrences[0].literalHash, hash(source));
      assert.equal(occurrences[0].render, null);
      classifications.push({ id: row.id, source, classification: 'exact-source-location-added', file: city, line: occurrences[0].line });
    }
    const additions = after.source.occurrences.filter(row => row.file === city);
    assert.equal(additions.length, 3); // Includes the already linked permission-denied message.
  });
  test('Six birthday values are source expressions, not six missing literal translations', () => {
    const text = read(birthday).toString('utf8');
    const tree = ts.createSourceFile(birthday, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    assert.equal(tree.parseDiagnostics.length, 0);
    const expressions = [];
    const visit = node => {
      if (ts.isTemplateExpression(node) && ['`Choose ${openPart}`', '`${label} ${part}`'].includes(node.getText(tree))) expressions.push(node);
      ts.forEachChild(node, visit);
    };
    visit(tree);
    assert.equal(expressions.length, 2);
    for (const expression of expressions) for (const part of ['day', 'month', 'year']) {
      const source = evaluate('module.exports = ' + expression.getText(tree), 'birthday-expression.ts', {
        globals: { openPart: part, part, label: 'Birthday' },
      });
      assert.ok(birthdayTexts.includes(source));
      const row = after.catalog.rows.find(item => item.source === source);
      assert.ok(row && row.translation.trim());
      classifications.push({ id: row.id, source, classification: 'finite-composed-default-birthday-label', file: birthday,
        expression: expression.getText(tree), line: tree.getLineAndCharacterOfPosition(expression.getStart(tree)).line + 1,
        boundary: 'Default Birthday label and day/month/year only. Existing installed acceptance is retained; no new native or screen-reader acceptance.' });
    }
    assert.equal(new Set(classifications.map(row => row.id)).size, 8);
  });
  test('Existing translator preserves English and resolves the eight exact values to the retained Sorani dictionary', () => {
    const { api, visible } = translator();
    for (const source of [...cityTexts, ...birthdayTexts]) {
      const row = after.catalog.rows.find(item => item.source === source);
      assert.equal(api.translate(source, undefined, 'en'), source);
      assert.equal(api.translate(source, undefined, 'ckb'), row.translation);
      assert.equal(visible(source, 'ckb'), row.translation);
    }
  });
  test('No unrelated unmapped entry is removed, relabeled unused or accepted', () => {
    const old = json(history).rows.map(row => row.id).sort();
    const remaining = unlinked(after);
    const birthdayIds = new Set(classifications.filter(row => row.file === birthday).map(row => row.id));
    assert.equal(remaining.length, 1542);
    assert.deepEqual(remaining.filter(row => !birthdayIds.has(row.id)).map(row => row.id).sort(), old);
    assert.equal(after.source.counts.stillUnmappedEntries, 1542);
  });
  test('Application, backend, inventories, test builds and prior Excel attempt are byte-preserved', () => {
    for (const control of before.controls) assert.equal(hash(read(control.file)), control.sha256, control.file);
  });
  const difference = {};
  for (const key of ['occurrences', 'dynamicOccurrences', 'contexts']) {
    const left = new Map(before.source[key].map(row => [row.id, row]));
    const right = new Map(after.source[key].map(row => [row.id, row]));
    difference[key] = { added: after.source[key].filter(row => !left.has(row.id)),
      removed: before.source[key].filter(row => !right.has(row.id)),
      changedIds: after.source[key].filter(row => left.has(row.id) && JSON.stringify(left.get(row.id)) !== JSON.stringify(row)).map(row => row.id) };
  }
  const result = { task: 'C02', ok: checks.every(row => row.status === 'PASS'), checks, classifications, difference,
    counts: after.source.counts, sourceHash: after.source.sourceHash, catalogHash: after.catalog.sourceHash, mappingHash: after.mapping.sourceHash,
    boundary: 'Local source provenance and existing translator only. No translation edits, hosted activation, workbook-client success, new device acceptance or completeness claim.' };
  // Preserve the initial too-strict app.json metadata assertion as failed test-tool evidence.
  const target = evidence + '/verification-corrected.json';
  if (fs.existsSync(path.join(root, target))) assert.deepEqual(json(target), result, 'Repeated delta verification changed');
  else write(target, result);
  console.log(JSON.stringify({ ok: result.ok, checks, counts: result.counts, evidence: target }, null, 2));
  if (!result.ok) process.exitCode = 1;
}
try {
  assert.equal(process.argv.length, 3);
  assert.ok(['prepare', 'verify'].includes(process.argv[2]));
  if (process.argv[2] === 'prepare') prepare(); else verify();
} catch (error) { console.error(error.message); process.exitCode = 1; }
