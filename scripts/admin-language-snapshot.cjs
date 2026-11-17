const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const base = 'rork-2026-main/expo/lib/i18n/';
const inputs = [base + 'index.ts', base + 'soraniLegacy.generated.ts', base + 'soraniManual.ts', base + 'soraniDynamic.ts',
  base + 'typography.ts', 'rork-2026-main/expo/app.json', 'docs/i18n/active-app-sorani-coverage-summary.json'];
const output = 'apps/web/app/admin/language-catalog.generated.json';
const normalize = value => value.replace(/\r\n?/g, '\n');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

// Read trusted source literals without executing app code or following imports.
function literal(node) {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return literal(node.expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return normalize(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (ts.isObjectLiteralExpression(node)) {
    const value = Object.create(null);
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || !(ts.isStringLiteral(property.name) || ts.isIdentifier(property.name))) throw new Error('Non-literal catalog property');
      const key = property.name.text;
      if (Object.hasOwn(value, key)) throw new Error(`Duplicate catalog property: ${key}`);
      value[key] = literal(property.initializer);
    }
    return value;
  }
  throw new Error('Catalog metadata must use static literals');
}

function declaration(content, name) {
  const source = ts.createSourceFile('catalog.ts', content, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) throw new Error('Catalog source contains a syntax error');
  const found = source.statements.filter(ts.isVariableStatement).flatMap(statement => [...statement.declarationList.declarations])
    .filter(node => ts.isIdentifier(node.name) && node.name.text === name);
  if (found.length !== 1 || !found[0].initializer) throw new Error(`Missing or ambiguous catalog declaration: ${name}`);
  return found[0].initializer;
}

function translations(content, name) {
  const values = literal(declaration(content, name));
  if (!values || Array.isArray(values) || typeof values !== 'object' || !Object.keys(values).length) throw new Error('Empty translation dictionary');
  for (const [source, translation] of Object.entries(values)) {
    if (!source.trim() || typeof translation !== 'string' || !translation.trim() || source.length > 32767 || translation.length > 32767) throw new Error('Invalid catalog text');
    if (/-----BEGIN[^\n]*PRIVATE KEY|\b(?:sb_secret_|github_pat_|sntrys_)[A-Za-z0-9_-]{12,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(source + '\n' + translation)) throw new Error('Credential-shaped content in source dictionary');
  }
  return values;
}

function fontFiles(content) {
  const node = declaration(content, 'SORANI_FONTS');
  if (!ts.isObjectLiteralExpression(node)) throw new Error('Unsupported font metadata');
  return node.properties.map(property => {
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || !ts.isCallExpression(property.initializer)
      || property.initializer.expression.getText() !== 'require' || property.initializer.arguments.length !== 1
      || !ts.isStringLiteral(property.initializer.arguments[0])) throw new Error('Unsupported font source');
    const file = property.initializer.arguments[0].text;
    if (!/^\.\.\/\.\.\/assets\/fonts\/[A-Za-z0-9-]+\.ttf$/.test(file)) throw new Error('Font path must stay in the bundled font directory');
    return { family: property.name.text, file: file.split('/').pop() };
  });
}

function createSnapshot(contents) {
  for (const input of inputs) if (typeof contents[input] !== 'string') throw new Error(`Missing catalog input: ${input}`);
  const definitions = literal(declaration(contents[base + 'index.ts'], 'APP_LANGUAGES'));
  if (!Array.isArray(definitions) || definitions.length !== 2 || definitions[0].code !== 'en' || definitions[1].code !== 'ckb') throw new Error('Language registry changed; review the admin adapter before continuing');
  const fonts = fontFiles(contents[base + 'typography.ts']);
  if (!fonts.some(font => font.family === 'RudawRegular') || !fonts.some(font => font.family === 'SoraniBold')) throw new Error('Expected runtime font families not found');
  const version = JSON.parse(contents['rork-2026-main/expo/app.json']).expo?.version;
  if (!/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(version || '')) throw new Error('Invalid source app version');
  const legacy = translations(contents[base + 'soraniLegacy.generated.ts'], 'soraniLegacyTranslations');
  const manual = translations(contents[base + 'soraniManual.ts'], 'soraniManualTranslations');
  const merged = { ...legacy, ...manual };
  const rows = Object.entries(merged).map(([source, translation]) => ({
    id: `runtime.${hash(source)}`, sourceHash: hash(source), source, translation,
    origin: Object.hasOwn(manual, source) ? 'manual' : 'legacy',
    file: base + (Object.hasOwn(manual, source) ? 'soraniManual.ts' : 'soraniLegacy.generated.ts'),
    parameters: [...new Set([...source.matchAll(/\{\{?([A-Za-z0-9_]+)\}?\}/g)].map(match => match[1]))].sort(),
  })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate runtime identity');
  const recorded = JSON.parse(contents['docs/i18n/active-app-sorani-coverage-summary.json']);
  const coverageKeys = ['activeSourcesReused', 'activeSourcesTranslatedManually', 'activeSourcesTranslatedDynamically', 'activeSourcesMissing', 'activeUserVisibleSources'];
  for (const key of coverageKeys) if (!Number.isSafeInteger(recorded[key]) || recorded[key] < 0) throw new Error('Invalid recorded coverage');
  if (coverageKeys.slice(0, 4).reduce((sum, key) => sum + recorded[key], 0) !== recorded.activeUserVisibleSources) throw new Error('Inconsistent recorded coverage');
  const sources = inputs.map(file => ({ file, sha256: hash(normalize(contents[file])) }));
  return {
    schemaVersion: 1, sourceAppVersion: version, sourceHash: hash(JSON.stringify(sources)), sources,
    languages: definitions.map(definition => {
      if (typeof definition.label !== 'string' || !definition.label.trim()
        || typeof definition.nativeLabel !== 'string' || !definition.nativeLabel.trim() || !['ltr', 'rtl'].includes(definition.direction)
        || Intl.getCanonicalLocales(definition.locale)[0] !== definition.locale) throw new Error('Invalid language metadata');
      return { code: definition.code, locale: definition.locale, name: definition.label, nativeName: definition.nativeLabel,
        direction: definition.direction, fallback: definition.code === 'en' ? null : 'en',
        font: definition.code === 'ckb' ? fonts.map(font => `${font.family} (${font.file})`).join(' / ') : 'System default',
        delivery: 'bundled', review: 'not-recorded', remoteDrafts: 'not-implemented', packCompatibility: 'not-implemented' };
    }),
    recordedCoverage: Object.fromEntries(coverageKeys.map(key => [key, recorded[key]])), rows,
  };
}

function syncSnapshot(check = false) {
  const contents = Object.fromEntries(inputs.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const snapshot = createSnapshot(contents);
  const serialized = JSON.stringify(snapshot) + '\n';
  const target = path.join(root, output);
  if (check) {
    if (!fs.existsSync(target) || normalize(fs.readFileSync(target, 'utf8')) !== serialized) throw new Error('Admin language snapshot is stale. Run node scripts/admin-language-snapshot.cjs');
  } else if (!fs.existsSync(target) || normalize(fs.readFileSync(target, 'utf8')) !== serialized) {
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    try { fs.writeFileSync(temporary, serialized, { flag: 'wx' }); fs.renameSync(temporary, target); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  return snapshot;
}

if (require.main === module) {
  try { const value = syncSnapshot(process.argv.includes('--check')); console.log(`Admin language snapshot: ${value.languages.length} bundled languages, ${value.rows.length} exact dictionary entries. Not a new coverage or review approval.`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createSnapshot, syncSnapshot, inputs, output, literal, declaration, fontFiles };
