const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const runtimeCache = new Map();
function touchableTransfersDisabled(root) {
  if (runtimeCache.has(root)) return runtimeCache.get(root);
  if (!fs.existsSync(path.join(root, 'package.json'))) return false;
  let supported = false;
  try {
    const rn = path.dirname(require.resolve('react-native/package.json', { paths: [path.resolve(root)] }));
    const web = path.dirname(require.resolve('react-native-web/package.json', { paths: [path.resolve(root)] }));
    const nativeSource = fs.readFileSync(path.join(rn, 'Libraries/Components/Touchable/TouchableOpacity.js'), 'utf8');
    const webSource = fs.readFileSync(path.join(web, 'dist/exports/TouchableOpacity/index.js'), 'utf8');
    supported = /this\.props\.disabled != null\s*\?\s*\{\s*\.\.\._accessibilityState,\s*disabled: this\.props\.disabled,?\s*\}\s*:\s*_accessibilityState/.test(nativeSource)
      && /accessibilityState=\{_accessibilityState\}/.test(nativeSource)
      && /accessibilityDisabled:\s*disabled/.test(webSource);
  } catch { /* Unknown runtime keeps the existing explicit-state requirement. */ }
  runtimeCache.set(root, supported);
  return supported;
}

function localizedTouchablePreservesProps(root) {
  try {
    const text = fs.readFileSync(path.join(root, 'components/LocalizedText.tsx'), 'utf8');
    const source = ts.createSourceFile('LocalizedText.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const localizer = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'useLocalizedAccessibility');
    const returned = localizer?.body?.statements.find(ts.isReturnStatement)?.expression;
    if (!returned || !ts.isObjectLiteralExpression(returned)) return false;
    const [spread, ...rest] = returned.properties;
    if (!spread || !ts.isSpreadAssignment(spread) || spread.expression.getText(source) !== 'props') return false;
    if (!rest.every(prop => ts.isPropertyAssignment(prop) && ['accessibilityLabel', 'accessibilityHint', 'aria-label'].includes(prop.name.text))) return false;
    return /function LocalizedTouchableOpacity\(props, ref\)\s*\{\s*return <NativeTouchableOpacity ref=\{ref\} \{\.\.\.useLocalizedAccessibility\(props\)\} \/>;\s*\}/.test(text)
      && /TouchableOpacity as NativeTouchableOpacity/.test(text);
  } catch { return false; }
}

function requiredCall(expression) {
  while (expression && (ts.isParenthesizedExpression(expression) || ts.isVoidExpression(expression))) expression = expression.expression;
  if (!expression || !ts.isCallExpression(expression) || expression.questionDotToken || ts.isOptionalChain(expression)) return false;
  let target = expression.expression;
  while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
    if (target.questionDotToken || ts.isOptionalChain(target)) return false;
    target = target.expression;
  }
  return !ts.isIdentifier(target) || target.text !== 'console';
}

// Only exempt optional observer callbacks when every handler path still calls an action.
function guaranteesAction(node) {
  if (!node) return false;
  if (ts.isExpressionStatement(node) || ts.isReturnStatement(node)) return requiredCall(node.expression);
  if (ts.isIfStatement(node)) return Boolean(node.elseStatement && guaranteesAction(node.thenStatement) && guaranteesAction(node.elseStatement));
  if (ts.isBlock(node)) {
    for (const statement of node.statements) {
      if (guaranteesAction(statement)) return true;
      if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement) || ts.isIfStatement(statement)
        || ts.isTryStatement(statement) || ts.isSwitchStatement(statement)) return false;
    }
    return false;
  }
  return requiredCall(node);
}

function buttonFacts(text, filename, root) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nativeTouchables = new Set();
  if (touchableTransfersDisabled(root)) {
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      for (const item of bindings.elements) {
        const imported = (item.propertyName ?? item.name).text;
        if (statement.moduleSpecifier.text === 'react-native' && imported === 'TouchableOpacity'
          || statement.moduleSpecifier.text === '@/components/LocalizedText' && imported === 'LocalizedTouchableOpacity' && localizedTouchablePreservesProps(root)) nativeTouchables.add(item.name.text);
      }
    }
  }
  const facts = new Map();
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const props = node.attributes.properties;
      const attr = name => {
        const index = props.findLastIndex(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === name);
        return index >= 0 && !props.slice(index + 1).some(ts.isJsxSpreadAttribute) ? props[index] : undefined;
      };
      const disabled = attr('disabled');
      const alwaysDisabled = Boolean(disabled && (!disabled.initializer || ts.isJsxExpression(disabled.initializer) && disabled.initializer.expression?.kind === ts.SyntaxKind.TrueKeyword));
      const handlers = ['onPress', 'onLongPress'].map(name => attr(name)?.initializer).filter(Boolean);
      const guaranteedAction = handlers.some(value => ts.isJsxExpression(value) && value.expression
        && (ts.isArrowFunction(value.expression) || ts.isFunctionExpression(value.expression)) && guaranteesAction(value.expression.body));
      facts.set(node.getStart(source), { alwaysDisabled, guaranteedAction, disabledStateFromRuntime: nativeTouchables.has(node.tagName.getText(source)) });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return facts;
}

module.exports = { buttonFacts, touchableTransfersDisabled, localizedTouchablePreservesProps };
