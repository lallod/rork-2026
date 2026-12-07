const crypto = require('node:crypto');
const ts = require('typescript');

const primitives = new Set(['Text', 'TextInput', 'TouchableOpacity', 'TouchableWithoutFeedback', 'Pressable', 'Switch', 'ActivityIndicator', 'Image', 'Alert']);
const reviewedFile = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const reviewedBannerHash = 'd552169d1daaf16b6f581942953768012435950e6bc12dde413fb421d8d4efd2';

function reviewedNativeImport(file, parsed, imported, local) {
  if (file !== reviewedFile || imported !== 'TouchableOpacity' || local !== 'NativeTouchableOpacity') return false;
  const banner = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'SharedContextBanner');
  if (!banner) return false;
  // This exact reviewed banner translates its label once and preserves the member's title.
  // Any implementation change requires another review; unrelated raw controls stay forbidden.
  const hash = crypto.createHash('sha256').update(banner.getText(parsed).replace(/\r\n/g, '\n')).digest('hex');
  if (hash !== reviewedBannerHash) return false;
  const uses = [];
  function visit(node) {
    if (ts.isIdentifier(node) && node.text === local) uses.push(node);
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return uses.length === 2 && uses.some(node => ts.isImportSpecifier(node.parent) && node.parent.name === node)
    && uses.some(node => node.pos >= banner.pos && node.end <= banner.end);
}

function rawReactNativePrimitives(file, source) {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (parsed.parseDiagnostics.length) return ['Unparseable localization source'];
  const raw = [];
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'react-native') continue;
    if (statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      raw.push('react-native namespace import');
    } else if (bindings && ts.isNamedImports(bindings)) {
      for (const item of bindings.elements) {
        if (item.isTypeOnly) continue;
        const imported = item.propertyName?.text ?? item.name.text;
        if (primitives.has(imported) && !reviewedNativeImport(file, parsed, imported, item.name.text)) raw.push(imported);
      }
    }
  }
  return raw;
}

module.exports = { rawReactNativePrimitives };
