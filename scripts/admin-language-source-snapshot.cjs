const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { csv } = require('./admin-language-export-snapshot.cjs');
const root = path.resolve(__dirname, '..');
const output = 'apps/web/app/admin/language-source.generated.json';
const inventoryInputs = ['docs/i18n/translation-context-catalog-draft.csv', 'docs/i18n/active-app-sorani-coverage.csv',
  'docs/i18n/translation-source-supplements.json'];
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const normalize = text => text.replace(/\r\n?/g, '\n');
const whitespace = text => text.replace(/\s+/g, ' ').trim();
const surfaces = new Set(['mobile-app', 'mobile-components', 'mobile-constants', 'mobile-context', 'mobile-runtime', 'backend-edge', 'backend-sql', 'native-config']);
const jsonConfigFiles = new Set(['rork-2026-main/expo/app.json', 'rork-2026-main/expo/public/manifest.webmanifest']);
// These named production handlers contain guard messages, not synthetic fixture data.
const recordedApiSources = new Set(['rork-2026-main/expo/lib/api/syntheticComments.ts',
  'rork-2026-main/expo/lib/api/syntheticInteractions.ts', 'rork-2026-main/expo/lib/api/syntheticActivity.ts',
  'supabase/functions/admin-create-synthetic-users/index.ts',
  'supabase/functions/admin-generate-curated-synthetic-users/index.ts',
  'supabase/functions/admin-upload-synthetic-photo/index.ts']);
// Reviewed C02 expressions only: historical extraction and translated welcome titles.
// Original export identities stay intact; any further expression change stops matching.
const documentedCorrections = [{
  entryId: 'dynamic.4ebe62bf2a6fc7702b4e9cdde0be44d5fe3eeab6368bfd22f2c8a23a046e6ea2',
  file: 'rork-2026-main/expo/app/settings-detail.tsx',
  recordedSourceHash: '4ebe62bf2a6fc7702b4e9cdde0be44d5fe3eeab6368bfd22f2c8a23a046e6ea2',
  currentSource: 'Verification was rejected{verificationQuery.data?.rejectionReason ? `: ${verificationQuery.data.rejectionReason}` : "."} Submit a clearer selfie to try again.',
  reason: 'historical-extraction-truncated',
}, {
  entryId: 'dynamic.e3e2ef9891175847549f4c1b38a11e9a2391270745d4110f0ea90f6344a55740',
  file: 'rork-2026-main/expo/app/welcome.tsx',
  recordedSourceHash: 'e3e2ef9891175847549f4c1b38a11e9a2391270745d4110f0ea90f6344a55740',
  currentSource: '{t(item.title)} in KurdLove',
  reason: 'welcome-accessibility-title-localized-2026-10-12',
}, {
  entryId: 'dynamic.add5de8f7d1711f2408f241ba467dfdc7297baa3d60bd1e66677e9d658c9a488',
  file: 'rork-2026-main/expo/app/welcome.tsx',
  recordedSourceHash: 'add5de8f7d1711f2408f241ba467dfdc7297baa3d60bd1e66677e9d658c9a488',
  currentSource: '{t(selectedFunction.title)} in KurdLove',
  reason: 'welcome-accessibility-title-localized-2026-10-12',
}, {
  entryId: 'dynamic.98e1a1648e0ddebf68c59c3dc37dee8f6c18d6662fc5d096493444ac52840773',
  file: 'rork-2026-main/expo/app/welcome.tsx',
  recordedSourceHash: '98e1a1648e0ddebf68c59c3dc37dee8f6c18d6662fc5d096493444ac52840773',
  currentSource: 'Read more about {t(item.title)}',
  reason: 'welcome-accessibility-title-localized-2026-10-12',
}].map(row => ({ ...row, id: hash(JSON.stringify(row)), currentSourceHash: hash(row.currentSource) }));

function eligible(file) {
  if (!/^(?:rork-2026-main\/expo|supabase)\/[A-Za-z0-9_+()./\[\] -]+$/.test(file) || file.split('/').some(part => part === '..' || part === '.')) throw new Error('Invalid inventoried source path');
  if (recordedApiSources.has(file)) return true;
  return !/\/lib\/i18n\/|(?:synthetic|seed|fixture|localProfiles|localCurrentUser)|(?:^|\/)(?:__tests__|tests)(?:\/|$)|\.(?:test|spec)\./i.test(file);
}

function inventoryFiles(contents) {
  const files = new Set();
  for (const row of csv(contents[inventoryInputs[0]], ['file', 'surface', 'final_disposition'])) {
    if (row.final_disposition !== 'exclude' && surfaces.has(row.surface) && eligible(row.file)) files.add(row.file);
  }
  for (const row of csv(contents[inventoryInputs[1]], ['files', 'surfaces'])) {
    if (!row.surfaces.split(' | ').some(surface => surfaces.has(surface))) continue;
    for (const file of row.files.split(' | ')) if (eligible(file)) files.add(file);
  }
  // Add only explicitly inventoried omissions. Do not expand to directory scans or imports.
  const supplement = JSON.parse(contents[inventoryInputs[2]]);
  if (supplement.schemaVersion !== 1 || !Array.isArray(supplement.files) || supplement.files.length > 100) throw new Error('Invalid source supplement');
  const additions = new Set();
  for (const row of supplement.files) {
    if (!row || typeof row.file !== 'string' || !surfaces.has(row.surface) || !eligible(row.file)
      || typeof row.reason !== 'string' || !row.reason.trim() || row.reason.length > 500
      || additions.has(row.file) || files.has(row.file)) throw new Error('Invalid or duplicate supplemental source');
    additions.add(row.file); files.add(row.file);
  }
  if (!files.size || files.size > 1500) throw new Error('Inventoried source count outside bound');
  return [...files].sort();
}

function isTextValue(node) {
  const parent = node.parent;
  if (ts.isStringLiteral(node)) {
    if ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) return false;
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) || ts.isLiteralTypeNode(parent) || ts.isElementAccessExpression(parent)) return false;
    if (ts.isCallExpression(parent) && parent.expression.getText() === 'require') return false;
  }
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node);
}

function dynamicText(node, tree) {
  let parts, kind;
  if (ts.isTemplateExpression(node) && !ts.isTaggedTemplateExpression(node.parent)) {
    parts = [{ text: node.head.text }, ...node.templateSpans.flatMap(span => [
      { expression: span.expression.getText(tree) }, { text: span.literal.text }])];
    kind = 'template-expression';
  } else if (ts.isJsxElement(node) && node.children.some(ts.isJsxExpression)
    && node.children.every(child => ts.isJsxText(child) || ts.isJsxExpression(child) && child.expression)) {
    parts = node.children.map(child => ts.isJsxText(child) ? { text: child.text } : { expression: child.expression.getText(tree) });
    kind = 'jsx-composite';
  } else return null;
  // Normalize literal spacing only. Changing whitespace inside code can change its meaning.
  const assemble = compact => parts.map(part => part.expression !== undefined ? `{${part.expression}}`
    : compact ? part.text.replace(/\s+/g, ' ') : part.text).join('');
  return { value: normalize(assemble(false)), compact: normalize(assemble(true)).trim(), kind };
}

function unwrap(node) {
  while (node && ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}
function quantitySelector(node) {
  node = unwrap(node);
  if (!node || !ts.isBinaryExpression(node) || ![ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.GreaterThanToken,
    ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken].includes(node.operatorToken.kind)) return null;
  const sides = [unwrap(node.left), unwrap(node.right)];
  if (!sides.some(ts.isNumericLiteral)) return null;
  const selector = sides.find(value => ts.isIdentifier(value) && /^(?:count|total|quantity|[a-z]+Count|[a-z]+Total)$/.test(value.text)
    || ts.isPropertyAccessExpression(value) && value.name.text === 'length' && ts.isIdentifier(value.expression));
  return selector ? selector.getText().slice(0, 120) : null;
}
function occurrenceRules(node, tree, exact) {
  let parent = node.parent, quantityBranch = null;
  if (ts.isConditionalExpression(parent) && (parent.whenTrue === node || parent.whenFalse === node)) {
    const selector = quantitySelector(parent.condition), peer = parent.whenTrue === node ? parent.whenFalse : parent.whenTrue;
    if (selector) quantityBranch = { selector, line: tree.getLineAndCharacterOfPosition(parent.getStart(tree)).line + 1,
      peerId: (ts.isStringLiteral(peer) || ts.isNoSubstitutionTemplateLiteral(peer)) ? exact.get(normalize(peer.text))?.id || null : null };
  }
  // Only direct JSX text/value paths qualify. Event handlers and input maxLength are not label limits.
  let value = node;
  if (ts.isCallExpression(parent) && ['translate', 'translateStatic'].includes(parent.expression.getText()) && parent.arguments[0] === value) { value = parent; parent = value.parent; }
  if (ts.isConditionalExpression(parent) && (parent.whenTrue === value || parent.whenFalse === value)) { value = parent; parent = value.parent; }
  if (ts.isJsxExpression(parent)) { value = parent; parent = value.parent; }
  if (!ts.isJsxElement(parent) || !parent.children.includes(value)) return { render: null, quantityBranch };
  const tag = parent.openingElement;
  if (!['Text', 'AppText'].includes(tag.tagName.getText()) || tag.attributes.properties.some(ts.isJsxSpreadAttribute)) return { render: null, quantityBranch };
  const attributes = tag.attributes.properties.filter(ts.isJsxAttribute);
  const lines = attributes.find(attribute => attribute.name.getText() === 'numberOfLines')?.initializer;
  const expression = lines && ts.isJsxExpression(lines) ? unwrap(lines.expression) : null;
  const maxLines = expression && ts.isNumericLiteral(expression) ? Number(expression.text) : null;
  const mode = attributes.find(attribute => attribute.name.getText() === 'ellipsizeMode')?.initializer;
  const ellipsizeMode = mode && ts.isStringLiteral(mode) && ['head', 'middle', 'tail', 'clip'].includes(mode.text) ? mode.text : null;
  return { render: maxLines !== null && Number.isSafeInteger(maxLines) && maxLines > 0 ? { maxLines, ellipsizeMode } : null, quantityBranch };
}

function jsonConfigValues(file, text) {
  // JSON.parse rejects comments/trailing commas; the existing TS parser supplies locations.
  const parsed = JSON.parse(text), tree = ts.parseJsonText(file, text), values = [];
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' || tree.parseDiagnostics.length
    || tree.statements.length !== 1 || !ts.isObjectLiteralExpression(tree.statements[0].expression)) {
    throw new Error(`Cannot parse inventoried JSON config: ${file}`);
  }
  function visit(node, pointer, depth) {
    if (depth > 64 || pointer.length > 4096 || /[\u0000-\u001f\u007f]/.test(pointer)) throw new Error('JSON config nesting or pointer outside bound');
    if (ts.isObjectLiteralExpression(node)) {
      const names = new Set();
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)) throw new Error('Invalid JSON property');
        const name = JSON.parse(property.name.getText(tree));
        if (names.has(name)) throw new Error(`Duplicate JSON config key: ${file}`);
        names.add(name);
        visit(property.initializer, `${pointer}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`, depth + 1);
      }
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((element, index) => visit(element, `${pointer}/${index}`, depth + 1));
    } else if (ts.isStringLiteral(node)) {
      values.push({ node, value: normalize(JSON.parse(node.getText(tree))), jsonPointer: pointer });
    }
  }
  visit(tree.statements[0].expression, '', 0);
  return { tree, values };
}

// This proves source occurrences, not execution, rendering, translation coverage or human approval.
function createSourceSnapshot(catalog, mapping, inventory, contents) {
  if (catalog.sourceHash !== mapping.catalogHash) throw new Error('Catalog and mapping identity differ');
  const files = inventoryFiles(inventory), exact = new Map(), normalized = new Map();
  for (const row of catalog.rows) {
    if (row.sourceHash !== hash(row.source) || row.id !== `runtime.${row.sourceHash}` || exact.has(row.source)) throw new Error('Invalid runtime source identity');
    exact.set(row.source, row);
    const key = whitespace(row.source), list = normalized.get(key) || [];
    list.push(row); normalized.set(key, list);
  }
  const dynamic = new Map(), dynamicIds = new Set();
  for (const row of mapping.dynamic || []) {
    if (row.sourceHash !== hash(row.source) || row.id !== `dynamic.${row.sourceHash}` || dynamicIds.has(row.id)) throw new Error('Invalid dynamic source identity');
    dynamicIds.add(row.id);
    const recordedFiles = row.files.split(' | ').filter(eligible);
    const list = dynamic.get(row.source) || [];
    list.push({ ...row, recordedFiles }); dynamic.set(row.source, list);
  }
  const corrections = documentedCorrections.filter(correction => (mapping.dynamic || []).some(row =>
    row.id === correction.entryId && row.sourceHash === correction.recordedSourceHash
    && row.files.split(' | ').includes(correction.file)));
  const sources = [], occurrences = [], dynamicOccurrences = [], ordinals = new Map();
  let totalBytes = 0;
  for (const file of files) {
    if (!Object.hasOwn(contents, file)) throw new Error('Missing source input');
    const raw = contents[file];
    if (raw === null) { sources.push({ file, status: 'missing', sha256: null }); continue; }
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > 2 * 1024 * 1024) throw new Error('Invalid or oversized source input');
    totalBytes += Buffer.byteLength(raw);
    if (totalBytes > 40 * 1024 * 1024) throw new Error('Source inventory exceeds byte bound');
    const text = normalize(raw), sha256 = hash(text);
    if (jsonConfigFiles.has(file)) {
      const { tree, values } = jsonConfigValues(file, text);
      sources.push({ file, status: 'parsed', sha256 });
      for (const { node, value, jsonPointer } of values) {
        const direct = exact.get(value), candidates = normalized.get(whitespace(value)) || [];
        const row = direct || (candidates.length === 1 ? candidates[0] : undefined);
        if (!row) continue;
        const position = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        occurrences.push({ id: hash(`${file}\n${row.id}\n${jsonPointer}`), runtimeId: row.id, file,
          line: position.line + 1, column: position.character + 1, kind: 'json-string-value', jsonPointer,
          match: direct ? 'exact' : 'unique-whitespace-normalized', literalHash: hash(value), render: null, quantityBranch: null });
        if (occurrences.length > 30000) throw new Error('Source occurrence count outside bound');
      }
      continue;
    }
    if (!/\.[jt]sx?$/.test(file)) { sources.push({ file, status: 'unsupported', sha256 }); continue; }
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
      /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : /\.js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
    if (tree.parseDiagnostics.length) throw new Error(`Cannot parse inventoried source: ${file}`);
    sources.push({ file, status: 'parsed', sha256 });
    function addDynamicOccurrence(row, node, value, kind, match, correctionId) {
      const position = tree.getLineAndCharacterOfPosition(node.getStart(tree));
      const key = `${file}\n${row.id}`, ordinal = (ordinals.get(key) || 0) + 1;
      ordinals.set(key, ordinal);
      dynamicOccurrences.push({ id: hash(`${key}\n${ordinal}`), entryId: row.id, file,
        line: position.line + 1, column: position.character + 1, kind, match, literalHash: hash(value),
        render: null, quantityBranch: null, ...(correctionId ? { correctionId } : {}) });
      if (dynamicOccurrences.length > 10000) throw new Error('Dynamic occurrence count outside bound');
    }
    function visit(node) {
      const expression = dynamicText(node, tree);
      if (expression) {
        const direct = (dynamic.get(expression.value) || []).filter(row => row.recordedFiles.includes(file));
        const candidates = direct.length ? direct : (dynamic.get(expression.compact) || []).filter(row => row.recordedFiles.includes(file));
        if (candidates.length === 1) {
          addDynamicOccurrence(candidates[0], node, expression.value, expression.kind, direct.length ? 'exact' : 'literal-whitespace-normalized');
        } else if (!candidates.length && expression.kind === 'template-expression') {
          const correction = corrections.find(row => row.file === file && row.currentSource === expression.value);
          if (correction) addDynamicOccurrence({ id: correction.entryId }, node, expression.value,
            expression.kind, 'documented-source-correction', correction.id);
        }
      }
      if (isTextValue(node)) {
        const value = normalize(node.text), direct = exact.get(value), candidates = normalized.get(whitespace(value)) || [];
        // The historical dynamic registry also contains plain values handled by runtime rules.
        // Braced expression lookalikes and tagged templates must not acquire literal proof.
        const registered = !/[{}]/.test(value) && !ts.isTaggedTemplateExpression(node.parent)
          ? (dynamic.get(value) || []).filter(row => row.recordedFiles.includes(file)) : [];
        if (registered.length === 1) addDynamicOccurrence(registered[0], node, value,
          ts.isJsxText(node) ? 'registered-jsx-text' : 'registered-literal', 'exact');
        const row = direct || (candidates.length === 1 ? candidates[0] : undefined);
        if (row) {
          const position = tree.getLineAndCharacterOfPosition(node.getStart(tree));
          const key = `${file}\n${row.id}`, ordinal = (ordinals.get(key) || 0) + 1;
          ordinals.set(key, ordinal);
          occurrences.push({ id: hash(`${key}\n${ordinal}`), runtimeId: row.id, file,
            line: position.line + 1, column: position.character + 1, kind: ts.isJsxText(node) ? 'jsx-text' : 'literal-value',
            match: direct ? 'exact' : 'unique-whitespace-normalized', literalHash: hash(value), ...occurrenceRules(node, tree, exact) });
          if (occurrences.length > 30000) throw new Error('Source occurrence count outside bound');
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  const indexed = new Map();
  for (const occurrence of occurrences) {
    const key = `${occurrence.file}\n${occurrence.runtimeId}`, list = indexed.get(key) || [];
    list.push(occurrence.id); indexed.set(key, list);
  }
  const byFile = new Map(sources.map(file => [file.file, file]));
  const contexts = mapping.contexts.map(context => {
    const file = byFile.get(context.file), matches = indexed.get(`${context.file}\n${context.runtimeId}`) || [];
    return { id: context.id, status: matches.length ? 'found-in-recorded-file' : file?.status === 'parsed' ? 'not-found-in-recorded-file' : file?.status || 'not-in-inventory', occurrenceIds: matches };
  });
  const found = new Set(occurrences.map(row => row.runtimeId)), recorded = new Set(mapping.contexts.map(row => row.runtimeId));
  const foundDynamic = new Set(dynamicOccurrences.map(row => row.entryId));
  const literalDynamic = dynamicOccurrences.filter(row => row.kind.startsWith('registered-'));
  const data = { schemaVersion: 6, ruleVersion: 'kurdlove.source-occurrence.v6', catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash,
    inventory: inventoryInputs.map(file => ({ file, sha256: hash(normalize(inventory[file])) })),
    sources, occurrences, dynamicOccurrences, corrections, contexts, counts: { inventoriedFiles: sources.length, parsedFiles: sources.filter(row => row.status === 'parsed').length,
      missingFiles: sources.filter(row => row.status === 'missing').length, unsupportedFiles: sources.filter(row => row.status === 'unsupported').length,
      jsonConfigFiles: sources.filter(row => row.status === 'parsed' && jsonConfigFiles.has(row.file)).length,
      jsonConfigOccurrences: occurrences.filter(row => row.kind === 'json-string-value').length,
      occurrences: occurrences.length, locatedEntries: found.size, notLocatedEntries: catalog.rows.length - found.size,
      recoveredUnmappedEntries: [...found].filter(id => !recorded.has(id)).length,
      stillUnmappedEntries: catalog.rows.filter(row => !recorded.has(row.id) && !found.has(row.id)).length,
      confirmedRecordedContexts: contexts.filter(row => row.status === 'found-in-recorded-file').length,
      dynamicOccurrences: dynamicOccurrences.length, locatedDynamicEntries: foundDynamic.size,
      notLocatedDynamicEntries: dynamicIds.size - foundDynamic.size,
      correctedDynamicEntries: new Set(dynamicOccurrences.filter(row => row.correctionId).map(row => row.entryId)).size,
      registeredLiteralOccurrences: literalDynamic.length, registeredLiteralEntries: new Set(literalDynamic.map(row => row.entryId)).size } };
  return { ...data, sourceHash: hash(JSON.stringify(data)) };
}

function syncSourceSnapshot(check = false) {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/app/admin/language-catalog.generated.json'), 'utf8'));
  const mapping = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/app/admin/language-export.generated.json'), 'utf8'));
  const inventory = Object.fromEntries(inventoryInputs.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const contents = Object.create(null);
  for (const file of inventoryFiles(inventory)) {
    const target = path.join(root, file);
    if (!fs.existsSync(target)) { contents[file] = null; continue; }
    if (!fs.realpathSync(target).startsWith(fs.realpathSync(root) + path.sep)) throw new Error('Source leaves workspace');
    if (fs.statSync(target).size > 2 * 1024 * 1024) throw new Error('Oversized source file');
    contents[file] = fs.readFileSync(target, 'utf8');
  }
  const snapshot = createSourceSnapshot(catalog, mapping, inventory, contents);
  const serialized = JSON.stringify(snapshot) + '\n', target = path.join(root, output);
  if (check) {
    if (!fs.existsSync(target) || normalize(fs.readFileSync(target, 'utf8')) !== serialized) throw new Error('Language source reconciliation is stale');
  } else if (!fs.existsSync(target) || normalize(fs.readFileSync(target, 'utf8')) !== serialized) {
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    try { fs.writeFileSync(temporary, serialized, { flag: 'wx' }); fs.renameSync(temporary, target); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  return snapshot;
}
if (require.main === module) {
  try { console.log(JSON.stringify(syncSourceSnapshot(process.argv.includes('--check')).counts, null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createSourceSnapshot, syncSourceSnapshot, inventoryFiles, inventoryInputs, output, documentedCorrections };
