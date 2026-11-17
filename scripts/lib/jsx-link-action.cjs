const ts = require('typescript');

// Expo Link asChild passes its navigation handler to its single direct child.
function linkedActionOffsets(text, filename = 'screen.tsx') {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const links = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== 'expo-router') continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if ((element.propertyName ?? element.name).text === 'Link') links.add(element.name.text);
    }
  }
  const offsets = new Set();
  function visit(node) {
    if (ts.isJsxElement(node) && links.has(node.openingElement.tagName.getText(source))) {
      const attributes = node.openingElement.attributes.properties;
      const attr = name => attributes.find(item => ts.isJsxAttribute(item) && item.name.getText(source) === name);
      const asChild = attr('asChild');
      const href = attr('href')?.initializer;
      const enabled = asChild && (!asChild.initializer
        || (ts.isJsxExpression(asChild.initializer) && asChild.initializer.expression?.kind === ts.SyntaxKind.TrueKeyword));
      const hasHref = href && (ts.isStringLiteral(href) ? href.text.trim().length > 0
        : ts.isJsxExpression(href) && href.expression
          && !['null', 'undefined', 'false', '""', "''"].includes(href.expression.getText(source)));
      const children = node.children.filter(child => !(ts.isJsxText(child) && !child.text.trim())
        && !(ts.isJsxExpression(child) && !child.expression));
      if (enabled && hasHref && children.length === 1) {
        const child = children[0];
        if (ts.isJsxElement(child)) offsets.add(child.openingElement.getStart(source));
        else if (ts.isJsxSelfClosingElement(child)) offsets.add(child.getStart(source));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return offsets;
}

module.exports = { linkedActionOffsets };
