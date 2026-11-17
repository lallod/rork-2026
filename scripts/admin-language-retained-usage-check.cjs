const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { csv } = require('./admin-language-export-snapshot.cjs');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo/';
const paths = {
  previous: 'docs/verification/c02-dictionary-provenance-2026-10-08/readback.json',
  legacy: 'docs/i18n/legacy-sorani-source-catalog.csv',
  catalog: 'apps/web/app/admin/language-catalog.generated.json',
  mapping: 'apps/web/app/admin/language-export.generated.json',
  source: 'apps/web/app/admin/language-source.generated.json',
  candidate: 'docs/verification/b01-auth-app-2026-10-14/candidate.json',
  manual: app + 'lib/i18n/soraniManual.ts',
  legacyRuntime: app + 'lib/i18n/soraniLegacy.generated.ts',
};
const output = 'docs/verification/c02-retained-usage-2026-10-15/readback.json';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const normalize = value => value.replace(/\r\n?/g, '\n');
const inputs = new Map();
function read(file) {
  assert.ok(!path.isAbsolute(file) && !file.split(/[\\/]/).some(part => part === '..' || part === '.'), 'Invalid input path');
  const resolved = fs.realpathSync(path.join(root, file));
  assert.ok(resolved.startsWith(fs.realpathSync(root) + path.sep), 'Input leaves workspace');
  const bytes = fs.readFileSync(resolved);
  assert.ok(bytes.length <= 5 * 1024 * 1024, 'Oversized input');
  const sha256 = hash(bytes);
  if (inputs.has(file)) assert.equal(inputs.get(file).sha256, sha256, 'Input changed during reconciliation');
  inputs.set(file, { file, sha256 });
  return bytes.toString('utf8');
}
const json = file => JSON.parse(read(file));

function dictionary(text, name) {
  const tree = ts.createSourceFile(name + '.ts', text, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0);
  const declaration = tree.statements.filter(ts.isVariableStatement)
    .flatMap(node => [...node.declarationList.declarations]).find(node => node.name.getText(tree) === name);
  assert.ok(declaration && ts.isObjectLiteralExpression(declaration.initializer), 'Missing dictionary');
  const result = new Map();
  for (const node of declaration.initializer.properties) {
    assert.ok(ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && ts.isStringLiteral(node.initializer));
    // Object-literal order is significant: a later manual entry may replace an earlier value.
    result.set(node.name.text, { translation: node.initializer.text,
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 });
  }
  return result;
}

function findLiterals(file, text, entries) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, `Invalid source: ${file}`);
  const found = [];
  function visit(node) {
    const parent = node.parent;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
      const isKey = (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node;
      const isModule = ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)
        || ts.isCallExpression(parent) && (parent.expression.getText(tree) === 'require' || parent.expression.kind === ts.SyntaxKind.ImportKeyword);
      if (!isKey && !isModule && !ts.isLiteralTypeNode(parent) && !ts.isElementAccessExpression(parent) && !ts.isTaggedTemplateExpression(parent)) {
        const literal = normalize(node.text);
        const value = ts.isJsxText(node) ? literal.replace(/\s+/g, ' ').trim() : literal;
        const entry = entries.get(value);
        if (entry) {
          const position = tree.getLineAndCharacterOfPosition(node.getStart(tree));
          found.push({ entryId: entry.id, file, line: position.line + 1, column: position.character + 1,
            kind: ts.isJsxText(node) ? 'jsx-text' : 'literal-value', parentKind: ts.SyntaxKind[parent.kind],
            match: value === literal ? 'exact' : 'jsx-whitespace-normalized', literalHash: hash(literal) });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return found;
}

function reconcile() {
  const checks = [];
  const check = (name, run) => { run(); checks.push({ name, status: 'PASS' }); };
  check('Literal matching ignores comments, imports, property keys, types, selectors and tagged templates', () => {
    const entries = new Map([['Save', { id: 'save' }]]);
    const source = '// "Save"\nimport thing from "Save"; export { thing } from "Save";\n'
      + 'type T = "Save"; const x = { "Save": "Save" }; const y = thing["Save"];\n'
      + 'require("Save"); import("Save"); tag`Save`; const a = "save"; const b = "Save now";\n'
      + 'const c = " Save "; const d = `Save`; const e = <Text> Save </Text>;';
    const found = findLiterals('fixture.tsx', source, entries);
    assert.equal(found.length, 3);
    assert.equal(found.filter(row => row.match === 'jsx-whitespace-normalized').length, 1);
    assert.throws(() => findLiterals('broken.ts', 'const = ;', entries));
  });
  const previous = json(paths.previous), catalog = json(paths.catalog), mapping = json(paths.mapping);
  const source = json(paths.source), candidate = json(paths.candidate);
  const legacy = csv(read(paths.legacy), ['source_text', 'sorani', 'legacy_key', 'legacy_files']);
  const legacyByText = new Map(legacy.map((row, index) => [row.source_text, { ...row, ordinal: index + 1 }]));
  const dictionaries = {
    manual: dictionary(read(paths.manual), 'soraniManualTranslations'),
    legacy: dictionary(read(paths.legacyRuntime), 'soraniLegacyTranslations'),
  };
  const byId = new Map(catalog.rows.map(row => [row.id, row]));
  const selected = previous.rows.map(row => byId.get(row.id));
  check('Only the 1536 preserved unresolved identities are selected; no new translation backlog is created', () => {
    assert.equal(selected.length, 1536);
    assert.equal(new Set(previous.rows.map(row => row.id)).size, selected.length);
    assert.equal(legacyByText.size, legacy.length);
    const linked = new Set([...mapping.contexts, ...source.occurrences].map(row => row.runtimeId));
    selected.forEach((row, index) => {
      assert.ok(row);
      assert.equal(row.id, 'runtime.' + hash(row.source));
      assert.equal(row.source, previous.rows[index].source);
      assert.equal(linked.has(row.id), false);
      assert.ok(row.translation.trim());
    });
    assert.equal(source.counts.stillUnmappedEntries, 1542);
    assert.equal(source.sourceHash, '8568e02f6ec6aad3af00c52a5d2ced4176bc8a6b23b471f62052ff6a27ff2b86');
  });
  check('Existing source evidence is fresh and reused without reparsing its completed source inventory', () => {
    const { sourceHash, ...payload } = source;
    assert.equal(hash(JSON.stringify(payload)), sourceHash);
    assert.equal(source.catalogHash, catalog.sourceHash);
    assert.equal(source.mappingHash, mapping.sourceHash);
    for (const row of source.sources) {
      assert.notEqual(row.status, 'missing');
      assert.equal(hash(normalize(read(row.file))), row.sha256, row.file);
    }
  });
  const knownFiles = new Set(source.sources.map(row => row.file));
  const extraAppFiles = candidate.inventory.map(row => app + row.file)
    .filter(file => /\.[jt]sx?$/.test(file) && !file.includes('/i18n/') && !knownFiles.has(file));
  const historicalFiles = [...new Set(previous.rows.flatMap(row => row.historicalContexts.map(context => context.file)))];
  const historicalCodeFiles = historicalFiles.filter(file => /\.[cm]?[jt]sx?$/.test(file));
  const files = [...new Set([...extraAppFiles, ...historicalCodeFiles])].sort();
  check('Source reads are bounded by the existing candidate and named historical contexts, never directory traversal', () => {
    assert.equal(extraAppFiles.length, 81);
    assert.equal(historicalCodeFiles.length, 39);
    assert.equal(files.length, 119);
    assert.ok(files.every(file => !file.includes('/i18n/')));
  });
  const byText = new Map(selected.map(row => [row.source, row]));
  const occurrences = files.flatMap(file => findLiterals(file, read(file), byText));
  const linkedNow = new Map();
  occurrences.forEach((row, index) => {
    const list = linkedNow.get(row.entryId) || [];
    list.push(index); linkedNow.set(row.entryId, list);
  });
  const rows = selected.map(row => {
    const imported = legacyByText.get(row.source);
    const definition = dictionaries[row.origin]?.get(row.source);
    assert.ok(definition, `Missing dictionary definition: ${row.id}`);
    assert.equal(definition.translation, row.translation, `Dictionary mismatch: ${row.id}`);
    return { id: row.id, origin: row.origin, dictionaryLine: definition.line,
      legacyImportOrdinal: imported?.ordinal ?? null,
      legacyKey: imported?.legacy_key ?? null,
      currentSourceOccurrences: linkedNow.get(row.id) || [],
      usageStatus: linkedNow.has(row.id) ? 'located-in-bounded-source-not-runtime-accepted' : 'not-located-in-bounded-source',
      runtimeAccepted: false, unused: false };
  });
  const counts = {
    retainedEntries: rows.length,
    legacyImportOrigins: rows.filter(row => row.legacyImportOrdinal !== null).length,
    manualOnlyOrigins: rows.filter(row => row.legacyImportOrdinal === null).length,
    effectiveLegacyTranslations: rows.filter(row => row.origin === 'legacy').length,
    effectiveManualTranslations: rows.filter(row => row.origin === 'manual').length,
    locatedInBoundedSources: linkedNow.size,
    currentSourceOccurrences: occurrences.length,
    notLocatedInBoundedSources: rows.length - linkedNow.size,
    existingInventoryFilesReused: source.sources.length,
    additionalAppFilesParsed: extraAppFiles.length,
    historicalCodeFilesParsed: historicalCodeFiles.length,
    uniqueFilesParsed: files.length,
    rawUnmappedUnchanged: source.counts.stillUnmappedEntries,
    runtimeAccepted: 0, deleted: 0,
  };
  check('Imported origin and effective translation remain separate, preserving the existing manual override', () => {
    assert.equal(counts.legacyImportOrigins, 1416);
    assert.equal(counts.manualOnlyOrigins, 120);
    assert.equal(counts.effectiveLegacyTranslations, 1415);
    assert.equal(counts.effectiveManualTranslations, 121);
    assert.equal(rows.filter(row => row.origin === 'manual' && row.legacyImportOrdinal !== null).length, 1);
  });
  check('Literal locations do not imply current app rendering, translation approval, deletion or activation', () => {
    assert.equal(new Set(rows.map(row => row.id)).size, selected.length);
    assert.ok(rows.every(row => row.runtimeAccepted === false && row.unused === false));
    assert.ok(occurrences.every(row => byId.has(row.entryId)));
    assert.equal(occurrences.filter(row => extraAppFiles.includes(row.file)).length, 1);
    assert.equal(byId.get(occurrences.find(row => extraAppFiles.includes(row.file)).entryId).source, 'Current user');
  });
  const controls = [app + 'lib/i18n/languagePackRelease.ts', 'apps/web/app/admin/languageAdminDeployment.ts',
    app + 'lib/i18n/language-pack-build.generated.json',
    'docs/verification/c02-source-delta-2026-10-15/export/kurdlove-language-ckb-v3-8568e02f6ec6.xlsx'];
  controls.forEach(read);
  check('All consumed source, catalog, workbook, release and deployment bytes are unchanged', () => {
    for (const item of inputs.values()) assert.equal(hash(fs.readFileSync(path.join(root, item.file))), item.sha256, item.file);
  });
  const result = { schemaVersion: 1, task: 'C02', status: 'source-provenance-only',
    boundary: 'Existing 1536-entry remainder only. Imports establish origin, not current use. Named source matches are not execution, app rendering, human review or release approval. No network, directory scan, translation edit, deletion, activation or deployment.',
    catalogHash: catalog.sourceHash, sourceHash: source.sourceHash, counts, checks,
    inputs: [...inputs.values()].sort((a, b) => a.file.localeCompare(b.file)),
    parsedFiles: files, nonCodeHistoricalContextsRetained: historicalFiles.filter(file => !historicalCodeFiles.includes(file)),
    occurrences, rows };
  return result;
}

if (require.main === module) {
  try {
    assert.ok(process.argv.length === 2 || process.argv.length === 3 && process.argv[2] === '--write');
    const result = reconcile(), target = path.join(root, output);
    if (process.argv[2] === '--write') {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (fs.existsSync(target)) assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), result, 'Recorded evidence changed');
      else fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    }
    console.log(JSON.stringify({ counts: result.counts, checks: result.checks,
      evidence: process.argv[2] === '--write' ? output : null }, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { dictionary, findLiterals, reconcile };
