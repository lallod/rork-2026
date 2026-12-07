// Offline evidence reconciliation, not a new source scan or translation approval.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const { load, sha } = require(path.join(root, 'scripts/admin-language-workflow-fixture.cjs'));
const { csv } = require(path.join(root, 'scripts/admin-language-export-snapshot.cjs'));
const inputs = new Map();
function read(file) {
  const bytes = fs.readFileSync(path.join(root, file));
  inputs.set(file, { file, bytes: bytes.length, sha256: sha(bytes) });
  return bytes;
}
const json = file => JSON.parse(read(file).toString('utf8'));
const dictionaryFile = file => file.replaceAll('\\', '/').includes('/lib/i18n/');

function reconcile(rows, linked, history, database) {
  const ids = new Set();
  for (const row of rows) {
    assert.equal(typeof row.id, 'string');
    assert.equal(typeof row.source, 'string');
    assert.ok(!ids.has(row.id), 'Duplicate dictionary identity');
    ids.add(row.id);
  }
  const historical = new Map(), captured = new Map();
  for (const row of history) {
    if (dictionaryFile(row.file)) continue;
    const list = historical.get(row.source_text) || [];
    list.push({ id: row.context_id, surface: row.surface, file: row.file,
      lines: row.lines, context: row.property_or_context, disposition: row.final_disposition });
    historical.set(row.source_text, list);
  }
  for (const row of database) {
    const list = captured.get(row.source) || [];
    list.push({ id: row.id, table: row.table, column: row.column, active: row.active });
    captured.set(row.source, list);
  }
  return rows.filter(row => !linked.has(row.id)).map(row => ({
    id: row.id, source: row.source, translationPresent: typeof row.translation === 'string' && !!row.translation.trim(),
    status: 'unresolved-runtime-source',
    historicalContexts: historical.get(row.source) || [],
    capturedDatabaseFields: captured.get(row.source) || [],
  }));
}

async function main() {
  assert.ok(process.argv.slice(2).every(arg => arg === '--write'), 'Only --write is supported');
  const checks = [];
  const check = (name, action) => { action(); checks.push(name); };
  const sample = [{ id: 'one', source: 'Save', translation: 'Translated' }, { id: 'two', source: 'Saved' }];
  const history = [{ context_id: 'old', source_text: 'Save', file: 'apps/mobile/app/old.tsx',
    surface: 'legacy-mobile-review', lines: '12', property_or_context: 'label', final_disposition: 'translate' }];
  check('linked identities excluded without dropping unresolved rows', () =>
    assert.deepEqual(reconcile(sample, new Set(['one']), history, []).map(row => row.id), ['two']));
  check('exact matching only: no case, whitespace or substring inference', () => {
    for (const source_text of ['save', ' Save', 'Save ', 'Save changes']) {
      assert.equal(reconcile(sample, new Set(), [{ ...history[0], source_text }], [])[0].historicalContexts.length, 0);
    }
  });
  check('dictionary self references are excluded for both path separators', () => {
    for (const file of ['expo/lib/i18n/sorani.ts', 'expo\\lib\\i18n\\sorani.ts']) {
      assert.equal(reconcile(sample, new Set(), [{ ...history[0], file }], [])[0].historicalContexts.length, 0);
    }
  });
  check('historical exclusions remain evidence, never fresh runtime proof', () => {
    const row = reconcile(sample, new Set(), [{ ...history[0], final_disposition: 'exclude' }], [])[0];
    assert.equal(row.historicalContexts[0].disposition, 'exclude');
    assert.equal(row.status, 'unresolved-runtime-source');
  });
  check('inactive database matches do not imply runtime delivery or approval', () => {
    const row = reconcile(sample, new Set(), [], [{ id: 'fixture', source: 'Save', active: false,
      table: 'profile_options', column: 'label' }])[0];
    assert.equal(row.capturedDatabaseFields[0].active, false);
    assert.equal(row.status, 'unresolved-runtime-source');
  });
  check('duplicate dictionary identities rejected', () =>
    assert.throws(() => reconcile([sample[0], sample[0]], new Set(), [], [])));
  check('no mutation of input evidence', () => {
    const before = JSON.stringify({ sample, history });
    reconcile(sample, new Set(), history, []);
    assert.equal(JSON.stringify({ sample, history }), before);
  });

  const catalog = json('apps/web/app/admin/language-catalog.generated.json');
  const mapping = json('apps/web/app/admin/language-export.generated.json');
  const source = json('apps/web/app/admin/language-source.generated.json');
  const historicalRows = csv(read('docs/i18n/translation-context-catalog-draft.csv').toString('utf8'),
    ['context_id', 'source_text', 'file', 'surface', 'final_disposition', 'lines', 'property_or_context']);
  assert.equal(new Set(historicalRows.map(row => row.context_id)).size, historicalRows.length);
  const receipt = json('docs/verification/c02-database-source-live-2026-10-07/acceptance.json');
  const readback = json('docs/verification/c02-database-source-live-2026-10-07/local-readback.json');
  assert.equal(receipt.ok, true);
  assert.equal(readback.ok, true);
  assert.equal(receipt.projectRef, 'jajzwkfwuoxkvisvznet');
  const captured = ['profileChoices', 'appContent'].map(name => {
    const file = `tmp/c02-database-source-capture-2026-10-07/${name}.json`;
    const bytes = read(file), expected = receipt.artifacts.find(item => item.file === file);
    assert.ok(expected, 'Missing capture receipt');
    assert.equal(bytes.length, expected.bytes);
    assert.equal(sha(bytes), expected.sha256, 'Retained capture changed');
    const value = JSON.parse(bytes.toString('utf8'));
    assert.deepEqual(value.scope, { environment: 'staging', project: receipt.projectRef, sourceLocale: 'en-US' });
    assert.equal(value.capturedAt, receipt.capturedAt);
    return value;
  });
  checks.push('both retained captures match original bytes, hashes, project and capture time');
  const profiles = await load('packages/shared/src/profileChoiceReview.ts').createProfileChoiceCatalog(captured[0], 'en-US');
  const content = await load('packages/shared/src/appContentReview.ts').createAppContentCatalog(captured[1], 'en-US');
  check('existing field validators reproduce captured counts including inactive and empty fields', () => {
    const previous = readback.locales.find(locale => locale.locale === 'en-US');
    assert.equal(profiles.rows.length, previous.profileFields);
    assert.equal(content.rows.length, previous.contentFields);
    assert.equal(content.omittedFields.length, previous.emptyContentFieldsAccountedFor);
    assert.equal([...profiles.rows, ...content.rows].filter(row => !row.active).length, previous.inactiveFieldsIncluded);
  });
  const linked = new Set([...mapping.contexts, ...source.occurrences].map(row => row.runtimeId));
  const database = [...profiles.rows, ...content.rows];
  const rows = reconcile(catalog.rows, linked, historicalRows, database);
  const withHistory = rows.filter(row => row.historicalContexts.length);
  const counts = { dictionaryEntries: catalog.rows.length, unresolvedRuntimeSources: rows.length,
    withHistoricalContextOnly: withHistory.length, withoutHistoricalContext: rows.length - withHistory.length,
    capturedDatabaseFieldsCompared: database.length,
    withCapturedDatabaseMatch: rows.filter(row => row.capturedDatabaseFields.length).length,
    withNonemptyDictionaryTranslation: rows.filter(row => row.translationPresent).length };
  check('every current unresolved identity accounted for exactly once', () => {
    assert.equal(rows.length, source.counts.stillUnmappedEntries);
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
    assert.equal(counts.withHistoricalContextOnly + counts.withoutHistoricalContext, rows.length);
  });
  const bySurface = {};
  for (const row of withHistory) for (const surface of new Set(row.historicalContexts.map(item => item.surface))) {
    bySurface[surface] = (bySurface[surface] || 0) + 1;
  }
  for (const file of [...new Set(catalog.rows.map(row => row.file)),
    'rork-2026-main/expo/lib/i18n/languagePackRelease.ts', 'apps/web/app/admin/languageAdminDeployment.ts',
    'scripts/admin-language-export-snapshot.cjs', 'scripts/admin-language-workflow-fixture.cjs',
    'packages/shared/src/profileChoiceReview.ts', 'packages/shared/src/appContentReview.ts',
    'packages/shared/src/languageTemplateRules.ts']) read(file);
  check('all consumed sources, translations and disabled bindings remain byte-identical', () => {
    for (const input of inputs.values()) assert.equal(sha(fs.readFileSync(path.join(root, input.file))), input.sha256);
  });
  const result = { ok: true, task: 'C02', kind: 'offline-provenance-reconciliation',
    boundary: 'Historical and retained-capture evidence only. No current runtime use, unused-text decision, linguistic approval or completeness is inferred. No network, source traversal, deletion, product edit, deployment or activation.',
    counts, historicalSurfaceCountsOverlap: bySurface, captureDate: receipt.capturedAt,
    inputs: [...inputs.values()], checks, rows };
  const output = path.join(__dirname, 'readback.json');
  const serialized = JSON.stringify(result, null, 2) + '\n';
  if (process.argv.includes('--write')) {
    fs.writeFileSync(output, serialized, { flag: 'wx' });
  } else assert.equal(fs.readFileSync(output, 'utf8'), serialized, 'Reconciliation differs from recorded evidence');
  console.log(JSON.stringify({ ok: true, counts, checks: checks.length, report: path.relative(root, output),
    reportSha256: sha(serialized), toolSha256: sha(fs.readFileSync(__filename)) }, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
