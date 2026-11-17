const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const reconciliation = require('../apps/web/app/admin/language-source.generated.json');
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (cache.has(file)) return cache.get(file);
  if (!file.startsWith(root + path.sep)) throw new Error('Unexpected test module');
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!file.endsWith('.ts')) file += '.ts';
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const { createLanguageReviewIndex, languageReviewIndex: index } = load('apps/web/app/admin/languageReviewMetadata.ts');
const checks = [];
const check = (name, fn) => { try { fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } };
check('Every runtime, dynamic and resource row is retained with its exact source identity', () => {
  assert.equal(index.available, true);
  for (const row of [...catalog.rows, ...mapping.dynamic, ...mapping.resources]) {
    const result = index.get(row.id, row.source); assert.ok(result);
    assert.equal(result.sourceHash, row.sourceHash); assert.equal(result.mappingHash, mapping.sourceHash);
    assert.equal(result.reviewReady, false); assert.equal(result.reviewClass, 'unclassified');
    assert.equal(result.screenLimit, null); assert.equal(result.pluralRule, null);
  }
});
check('Every recorded context keeps ID, exact/normalized provenance, file and recorded lines', () => {
  let total = 0;
  for (const row of catalog.rows) {
    const expected = mapping.contexts.filter(context => context.runtimeId === row.id);
    const result = index.get(row.id); assert.deepEqual(result.contexts, expected); total += result.contexts.length;
    assert.equal(index.hasRecordedContext(row.id), expected.length > 0);
    assert.ok(result.contexts.every(context => context.status === 'recorded-context-not-fresh-location-proof'));
  }
  assert.equal(total, mapping.counts.mappedContexts);
});
check('Missing contexts are distinguishable from hidden rows or human-approved screens', () => {
  assert.equal(catalog.rows.filter(row => !index.hasRecordedContext(row.id)).length, mapping.counts.withoutContext);
  assert.equal(index.get('not-a-source'), null); assert.equal(index.hasRecordedContext('not-a-source'), false);
});
check('Current source occurrences preserve file hashes and remain distinct from recorded locations', () => {
  assert.equal(index.sourceAvailable, true);
  let total = 0;
  for (const row of catalog.rows) {
    const metadata = index.get(row.id); assert.equal(metadata.sourceCheckAvailable, true);
    const expected = reconciliation.occurrences.filter(occurrence => occurrence.runtimeId === row.id);
    assert.equal(metadata.currentOccurrences.length, expected.length); total += expected.length;
    assert.equal(metadata.sourceCheckHash, reconciliation.sourceHash);
    assert.equal(index.hasCurrentOccurrence(row.id), expected.length > 0);
    for (const occurrence of metadata.currentOccurrences) {
      assert.equal(occurrence.fileHash, reconciliation.sources.find(file => file.file === occurrence.file).sha256);
    }
    for (const context of metadata.contexts) assert.equal(metadata.recordedSourceStatus[context.id], reconciliation.contexts.find(item => item.id === context.id).status);
  }
  assert.equal(total, reconciliation.counts.occurrences);
  assert.equal(catalog.rows.filter(row => !index.hasRecordedContext(row.id) && index.hasCurrentOccurrence(row.id)).length, reconciliation.counts.recoveredUnmappedEntries);
});
check('Supplemental notification messages expose exact source evidence but remain unapproved', () => {
  const file = 'rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts';
  const occurrences = reconciliation.occurrences.filter(row => row.file === file);
  assert.equal(occurrences.length, 3);
  for (const occurrence of occurrences) {
    const metadata = index.get(occurrence.runtimeId);
    assert.equal(metadata.contexts.length, 0); assert.equal(metadata.currentOccurrences.length, 1);
    assert.equal(metadata.currentOccurrences[0].match, 'exact');
    assert.equal(metadata.currentOccurrences[0].file, file);
    assert.equal(metadata.reviewReady, false); assert.equal(metadata.reviewClass, 'unclassified');
    assert.equal(metadata.screenLimit, null); assert.equal(metadata.pluralRule, null);
  }
});
check('Stale or malformed source evidence is withheld without erasing the historical inventory', () => {
  const first = reconciliation.occurrences[0];
  const invalid = [undefined, { ...reconciliation, catalogHash: '0'.repeat(64) },
    { ...reconciliation, mappingHash: '0'.repeat(64) }, { ...reconciliation, schemaVersion: 99 },
    { ...reconciliation, schemaVersion: 5, ruleVersion: 'kurdlove.source-occurrence.v5' },
    { ...reconciliation, sources: [...reconciliation.sources, reconciliation.sources[0]] },
    { ...reconciliation, occurrences: [...reconciliation.occurrences, first] },
    { ...reconciliation, occurrences: [{ ...first, line: 0 }, ...reconciliation.occurrences.slice(1)] },
    { ...reconciliation, occurrences: [{ ...first, file: 'missing' }, ...reconciliation.occurrences.slice(1)] },
    { ...reconciliation, occurrences: [{ ...first, render: { maxLines: -1, ellipsizeMode: null } }, ...reconciliation.occurrences.slice(1)] },
    { ...reconciliation, occurrences: [{ ...first, quantityBranch: { selector: 'count', line: 1, peerId: 'missing' } }, ...reconciliation.occurrences.slice(1)] },
    { ...reconciliation, contexts: reconciliation.contexts.slice(1) },
    { ...reconciliation, contexts: reconciliation.contexts.map((row, i) => i ? row : { ...row, occurrenceIds: ['missing'], status: 'found-in-recorded-file' }) }];
  for (const current of invalid) {
    const result = createLanguageReviewIndex(catalog, mapping, current);
    assert.equal(result.available, true); assert.equal(result.sourceAvailable, false);
    assert.equal(result.hasCurrentOccurrence(first.runtimeId), false);
    assert.deepEqual(result.get(first.runtimeId).currentOccurrences, []);
    assert.equal(result.get(first.runtimeId).reviewReady, false);
  }
});
check('Resources cannot inherit static or dynamic occurrence proof', () => {
  for (const row of mapping.resources) {
    const value = index.get(row.id); assert.equal(value.sourceCheckAvailable, false);
    assert.deepEqual(value.currentOccurrences, []); assert.equal(value.sourceCheckHash, null);
  }
});
check('JSON config pointers are visible as source-only evidence with no native, screen or review approval', () => {
  const occurrences = reconciliation.occurrences.filter(row => row.kind === 'json-string-value');
  assert.ok(occurrences.length > 0);
  for (const occurrence of occurrences) {
    const entry = index.get(occurrence.runtimeId);
    assert.ok(entry.currentOccurrences.some(row => row.id === occurrence.id && row.jsonPointer === occurrence.jsonPointer));
    assert.equal(entry.reviewReady, false); assert.equal(entry.rules.approval, 'blocked');
    assert.equal(occurrence.render, null); assert.equal(occurrence.quantityBranch, null);
  }
  const ui = fs.readFileSync('apps/web/app/admin/LanguageReviewDetails.tsx', 'utf8');
  assert.ok(ui.includes('JSON field:') && ui.includes('dictionary translation does not change system dialogs'));
});
check('Malformed JSON pointers or source-kind substitution withhold evidence', () => {
  const first = reconciliation.occurrences.find(row => row.kind === 'json-string-value');
  for (const changes of [{ jsonPointer: undefined }, { jsonPointer: '' }, { jsonPointer: 'not/a/pointer' },
    { jsonPointer: '/broken~2' }, { jsonPointer: '/bad\0key' }, { jsonPointer: '/' + 'x'.repeat(4096) },
    { kind: 'literal-value', jsonPointer: undefined }, { file: 'rork-2026-main/expo/app/example.ts' },
    { render: { maxLines: 1, ellipsizeMode: null } }]) {
    const current = { ...reconciliation, occurrences: reconciliation.occurrences.map(row => row.id === first.id ? { ...row, ...changes } : row) };
    assert.equal(createLanguageReviewIndex(catalog, mapping, current).sourceAvailable, false);
  }
  const ordinary = reconciliation.occurrences.find(row => row.kind === 'literal-value');
  const current = { ...reconciliation, occurrences: reconciliation.occurrences.map(row => row.id === ordinary.id ? { ...row, jsonPointer: '/forged' } : row) };
  assert.equal(createLanguageReviewIndex(catalog, mapping, current).sourceAvailable, false);
});
check('Dynamic locations have their own source proof but no executable parameters or approval', () => {
  let total = 0;
  for (const row of mapping.dynamic) {
    const value = index.get(row.id), expected = reconciliation.dynamicOccurrences.filter(occurrence => occurrence.entryId === row.id);
    assert.equal(value.sourceCheckAvailable, true); assert.equal(value.currentOccurrences.length, expected.length);
    assert.equal(value.sourceCheckHash, reconciliation.sourceHash); assert.equal(value.reviewReady, false);
    assert.equal(value.parameters, null); assert.equal(value.templateRule, null); total += expected.length;
    for (const occurrence of value.currentOccurrences) assert.ok(row.files.split(' | ').includes(occurrence.file));
  }
  assert.equal(total, reconciliation.counts.dynamicOccurrences);
});
check('Malformed dynamic evidence fails closed without borrowing static identities or rules', () => {
  const first = reconciliation.dynamicOccurrences[0];
  for (const changes of [{ entryId: catalog.rows[0].id }, { entryId: 'missing' }, { line: 0 }, { column: 0 },
    { jsonPointer: '/borrowed/configuration' },
    { file: 'missing' }, { kind: 'literal-value' }, { match: 'unique-whitespace-normalized' }, { literalHash: 'invalid' },
    { render: { maxLines: 2, ellipsizeMode: null } }, { quantityBranch: { selector: 'count', line: 1, peerId: null } },
    { id: reconciliation.occurrences[0].id }]) {
    const current = { ...reconciliation, dynamicOccurrences: [{ ...first, ...changes }, ...reconciliation.dynamicOccurrences.slice(1)] };
    const result = createLanguageReviewIndex(catalog, mapping, current);
    assert.equal(result.sourceAvailable, false); assert.deepEqual(result.get(first.entryId).currentOccurrences, []);
  }
  const duplicate = createLanguageReviewIndex(catalog, mapping, { ...reconciliation, dynamicOccurrences: [...reconciliation.dynamicOccurrences, first] });
  assert.equal(duplicate.sourceAvailable, false);
});
check('Mismatched source strings never inherit the context of a different translation', () => {
  const row = catalog.rows[0]; assert.equal(index.get(row.id, row.source + ' changed'), null);
  assert.equal(index.get(row.id, ''), null);
});
check('Located plain registry values stay review-only and cannot accept normalized or forged literal proof', () => {
  const literal = reconciliation.dynamicOccurrences.find(row => row.kind === 'registered-literal');
  assert.ok(literal);
  const row = index.get(literal.entryId);
  assert.equal(row.kind, 'dynamic'); assert.equal(row.reviewReady, false); assert.equal(row.parameters, null);
  assert.equal(row.rules.plural.mode, 'adapter-required'); assert.equal(row.rules.approval, 'blocked');
  for (const changes of [{ match: 'literal-whitespace-normalized' }, { literalHash: '0'.repeat(64) }]) {
    const changed = { ...reconciliation, dynamicOccurrences: reconciliation.dynamicOccurrences.map(value => value.id === literal.id ? { ...value, ...changes } : value) };
    const invalid = createLanguageReviewIndex(catalog, mapping, changed);
    assert.equal(invalid.sourceAvailable, false); assert.deepEqual(invalid.get(literal.entryId).currentOccurrences, []);
  }
  const expression = reconciliation.dynamicOccurrences.find(row => row.kind === 'template-expression');
  const disguised = { ...reconciliation, dynamicOccurrences: reconciliation.dynamicOccurrences.map(value => value.id === expression.id
    ? { ...value, kind: 'registered-literal', match: 'exact', literalHash: mapping.dynamic.find(row => row.id === value.entryId).sourceHash } : value) };
  assert.equal(createLanguageReviewIndex(catalog, mapping, disguised).sourceAvailable, false);
});
check('Stale catalog identity, duplicated IDs and orphaned contexts make the index unavailable', () => {
  const cases = [
    [catalog, { ...mapping, catalogHash: '0'.repeat(64) }],
    [{ ...catalog, rows: [...catalog.rows, catalog.rows[0]] }, mapping],
    [catalog, { ...mapping, contexts: [...mapping.contexts, mapping.contexts[0]] }],
    [catalog, { ...mapping, contexts: [...mapping.contexts, { ...mapping.contexts[0], id: 'new', runtimeId: 'missing' }] }],
  ];
  for (const args of cases) { const result = createLanguageReviewIndex(...args);
    assert.equal(result.available, false); assert.equal(result.get(catalog.rows[0].id), null);
    assert.equal(result.hasRecordedContext(mapping.contexts[0].runtimeId), false);
  }
});
check('Documented correction shows original and full source separately without granting runtime or review approval', () => {
  const correction = reconciliation.corrections[0], original = mapping.dynamic.find(row => row.id === correction.entryId);
  const row = index.get(original.id, original.source);
  assert.deepEqual(row.sourceCorrection, correction); assert.equal(row.source, original.source);
  assert.equal(row.sourceHash, correction.recordedSourceHash); assert.equal(row.parameters, null); assert.equal(row.reviewReady, false);
  assert.equal(index.get(original.id, correction.currentSource), null);
  assert.equal(row.currentOccurrences[0].match, 'documented-source-correction');
  for (const entry of [...catalog.rows, ...mapping.resources]) assert.equal(index.get(entry.id).sourceCorrection, null);
});
check('Missing, duplicate or changed correction records withhold evidence rather than invent source authority', () => {
  const correction = reconciliation.corrections[0];
  const cases = [undefined, [], [correction, correction], ...[
    { currentSource: correction.currentSource + ' changed' }, { reason: 'approved' }, { file: 'other' },
    { entryId: catalog.rows[0].id }, { recordedSourceHash: '0'.repeat(64) }, { currentSourceHash: '0'.repeat(64) },
    { id: '0'.repeat(64) }, { extra: 'unexpected' },
  ].map(changes => [{ ...correction, ...changes }])];
  for (const corrections of cases) {
    const result = createLanguageReviewIndex(catalog, mapping, { ...reconciliation, corrections });
    assert.equal(result.sourceAvailable, false); assert.equal(result.get(correction.entryId).sourceCorrection, null);
    assert.deepEqual(result.get(correction.entryId).currentOccurrences, []);
    assert.equal(result.get(correction.entryId).source, mapping.dynamic.find(row => row.id === correction.entryId).source);
  }
});
check('Correction proof cannot be borrowed by another entry, syntax, hash or ordinary occurrence', () => {
  const occurrence = reconciliation.dynamicOccurrences.find(row => row.correctionId);
  for (const changes of [{ correctionId: undefined }, { correctionId: '0'.repeat(64) }, { match: 'exact' },
    { literalHash: '0'.repeat(64) }, { kind: 'jsx-composite' }, { entryId: mapping.dynamic[0].id }]) {
    const current = { ...reconciliation, dynamicOccurrences: reconciliation.dynamicOccurrences.map(row => row.id === occurrence.id ? { ...row, ...changes } : row) };
    assert.equal(createLanguageReviewIndex(catalog, mapping, current).sourceAvailable, false);
  }
  const current = { ...reconciliation, occurrences: reconciliation.occurrences.map((row, i) => i ? row : { ...row, correctionId: occurrence.correctionId }) };
  assert.equal(createLanguageReviewIndex(catalog, mapping, current).sourceAvailable, false);
});
check('Parameter display preserves braces and repeated occurrences and rejects unsupported templates', () => {
  const row = catalog.rows.find(row => row.parameters.length);
  const modified = { ...catalog, rows: [{ ...row, source: '{{name}} / {name} / {{name}}' }] };
  const result = createLanguageReviewIndex(modified, { ...mapping, contexts: [], dynamic: [], resources: [] });
  assert.deepEqual(result.get(row.id).parameters, ['{name}', '{{name}}', '{{name}}'].sort());
  const invalid = createLanguageReviewIndex({ ...modified, rows: [{ ...row, source: '{{{name}}}' }] }, { ...mapping, contexts: [], dynamic: [], resources: [] });
  assert.equal(invalid.get(row.id).parameters, null);
});
check('Dynamic expressions and native/store/push resources stay separate from executable rules', () => {
  for (const row of mapping.dynamic) {
    const result = index.get(row.id); assert.equal(result.kind, 'dynamic'); assert.equal(result.parameters, null);
    assert.deepEqual(result.sourceFiles, row.files.split(' | ')); assert.equal(result.templateRule, null);
  }
  for (const row of mapping.resources) {
    const result = index.get(row.id); assert.equal(result.kind, 'resource'); assert.equal(result.parameters, null);
    assert.deepEqual(result.sourceFiles, [row.file]); assert.equal(result.delivery, row.delivery);
  }
});
check('Catalog and workbook diff use the same bounded, non-writing review component', () => {
  for (const file of ['LanguageCenter.tsx', 'WorkbookReviewPanel.tsx']) {
    assert.match(fs.readFileSync(path.join('apps/web/app/admin', file), 'utf8'), /<LanguageReviewDetails/);
  }
  const ui = fs.readFileSync('apps/web/app/admin/LanguageReviewDetails.tsx', 'utf8');
  assert.ok(ui.includes('slice(page * 6, page * 6 + 6)'));
  for (const file of ['LanguageReviewDetails.tsx', 'languageReviewMetadata.ts']) {
    const source = fs.readFileSync(path.join('apps/web/app/admin', file), 'utf8');
    assert.ok(!/dangerouslySetInnerHTML|localStorage|sessionStorage|fetch\(|\.rpc\(|\.from\(|setInterval\(/.test(source));
  }
});
check('Context regression remains a local master-runner check', () => {
  const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_context_view');
  assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/admin-language-context-check.cjs');
});
const files = ['apps/web/app/admin/language-source.generated.json', 'apps/web/app/admin/languageTextRules.ts', 'apps/web/app/admin/languageReviewMetadata.ts', 'apps/web/app/admin/LanguageReviewDetails.tsx',
  'apps/web/app/admin/LanguageCenter.tsx', 'apps/web/app/admin/WorkbookReviewPanel.tsx', 'apps/web/app/admin/LanguageCenter.module.css'];
const report = { checkedAt: new Date().toISOString(), scope: 'Local recorded-context and inventoried source occurrence presentation; no runtime rendering or human review approval.',
  ok: checks.every(row => row.status === 'PASS'), counts: mapping.counts, checks,
  sources: files.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })) };
if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'context-results.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
