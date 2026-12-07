const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ts } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo';
const target = 'expo-router/react-navigation';
const affected = [
  'app/(tabs)/profile/index.tsx',
  'app/my-events.tsx',
  'contexts/MemberTranslationContext.tsx',
  ...[
    'AiPostMemberCommentTranslation', 'AiServiceMemberReviewTranslation',
    'MemberTranslationField', 'QuestionTextTranslation', 'SharedMemberTranslation',
    'SharedSyntheticPostTranslation', 'StoryCaptionTranslation',
    'SyntheticEventTranslation', 'SyntheticPostTranslation', 'SyntheticServiceTranslation',
  ].map(name => `components/translation/${name}.tsx`),
];
const harnesses = [
  'chat-context', 'chat-extras', 'fields', 'lists', 'previews', 'profile',
  'questions', 'runtime', 'service-secondary', 'story', 'synthetic-events',
  'synthetic-posts', 'synthetic-services',
].map(name => `scripts/member-translation-${name}-browser-check.cjs`);
const hashes = [];
const results = [];
const hash = text => crypto.createHash('sha256').update(text).digest('hex');

for (const relative of affected) {
  const file = `${app}/${relative}`;
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imports = ast.statements.filter(ts.isImportDeclaration);
  assert(!imports.some(node => node.moduleSpecifier.text.startsWith('@react-navigation/')), file);
  const focusImports = imports.filter(node => node.importClause?.namedBindings
    && ts.isNamedImports(node.importClause.namedBindings)
    && node.importClause.namedBindings.elements.some(item => (item.propertyName ?? item.name).text === 'useIsFocused'));
  assert.equal(focusImports.length, 1, file);
  assert.equal(focusImports[0].moduleSpecifier.text, target, file);
  hashes.push({ path: file, sha256: hash(text) });
  results.push({ path: file, status: 'PASS', check: 'Focus hook uses installed Expo Router navigation context' });
}

for (const file of harnesses) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  assert(text.includes(`'${target}':`), file);
  assert(!text.includes("'@react-navigation/native':"), file);
  hashes.push({ path: file, sha256: hash(text) });
  results.push({ path: file, status: 'PASS', check: 'Existing isolated test port follows the same import path' });
}

const packageJson = JSON.parse(fs.readFileSync(path.join(root, app, 'node_modules/expo-router/package.json'), 'utf8'));
const navigationEntry = fs.readFileSync(path.join(root, app, 'node_modules/expo-router/react-navigation.js'), 'utf8');
assert.match(packageJson.version, /^57\./);
assert.match(navigationEntry, /react-navigation/);
results.push({ status: 'PASS', check: 'SDK 57 navigation entry exists without disabling compatibility checks' });

const receipt = {
  taskId: 'B01', status: 'PASS_ROUTER_IMPORT_COMPATIBILITY',
  passed: results.length, sourceFiles: hashes, results,
  packageVersion: packageJson.version, checkSha256: hash(fs.readFileSync(__filename)),
  limits: ['Import regression only; route behavior and actual member acceptance are recorded separately.'],
};
console.log(JSON.stringify(receipt, null, 2));
