const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const filename = path.join(__dirname, '../rork-2026-main/expo/app/edit-profile.tsx');
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const title = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'EditProfileHeaderTitle');
assert(title, 'The native profile title must have its own bounded layout');
const compiled = ts.transpileModule(`${title.getText(source)}; module.exports = EditProfileHeaderTitle;`, {
  fileName: 'profile-header.tsx', compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const results = [];
function check(name, run) {
  try { run(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.message }); }
}
function render(width, insets, children, tintColor) {
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, Text: 'LocalizedText', React: { createElement: (type, props, ...children) => ({ type, props, children }) },
    useTheme: () => ({ colors: { foreground: '#123456' } }),
    useWindowDimensions: () => ({ width }), useSafeAreaInsets: () => insets,
  });
  return module.exports({ children, tintColor });
}
for (const width of [320, 360, 390, 412, 844]) for (const left of [0, 44]) {
  check(`Title reserves actions and safe edges at width ${width}, inset ${left}`, () => {
    const result = render(width, { left, right: left }, 'Edit Profile');
    assert.equal(result.props.style.maxWidth, width - 2 * left - 160);
    assert(result.props.style.maxWidth > 0);
    assert.equal(result.props.style.fontSize, 17);
    assert.equal(result.props.numberOfLines, 1);
    assert.equal(result.props.ellipsizeMode, 'tail');
  });
}
check('A temporarily tiny measured width never produces a negative layout width', () => {
  assert.equal(render(100, { left: 44, right: 44 }, 'Edit Profile').props.style.maxWidth, 1);
});
check('Full accessible title and localized text remain available without capping font scaling', () => {
  const label = 'A deliberately long full localized title';
  const result = render(360, { left: 0, right: 0 }, label);
  assert.equal(result.type, 'LocalizedText');
  assert.equal(result.props.accessibilityLabel, label);
  assert.equal(result.props.accessibilityRole, 'header');
  assert.equal(result.children[0], label);
  assert.equal(result.props.allowFontScaling, undefined);
  assert.equal(result.props.maxFontSizeMultiplier, undefined);
  assert.equal(result.props.adjustsFontSizeToFit, undefined);
});
check('Both theme fallback and navigation tint remain supported', () => {
  assert.equal(render(390, { left: 0, right: 0 }, 'Edit Profile').props.style.color, '#123456');
  assert.equal(render(390, { left: 0, right: 0 }, 'Edit Profile', '#fedcba').props.style.color, '#fedcba');
});
check('Only native profile editing replaces the default title; save behavior is retained', () => {
  assert(source.text.includes('...(Platform.OS !== "web" ? { headerTitle: (props) => <EditProfileHeaderTitle {...props} /> } : {})'));
  assert(source.text.includes('onPress={handleSave}'));
  assert(source.text.includes('disabled={!canSave}'));
  assert(source.text.includes('testID="edit-profile-save"'));
});
check('Navigation renders a component instead of invoking its stateful hooks in SceneView', () => {
  let callback;
  function find(node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'headerTitle') callback = node.initializer;
    ts.forEachChild(node, find);
  }
  find(source);
  assert(callback && ts.isArrowFunction(callback));
  assert(ts.isJsxSelfClosingElement(callback.body));
  assert.equal(callback.body.tagName.getText(source), 'EditProfileHeaderTitle');
  assert(callback.body.attributes.properties.some(node => ts.isJsxSpreadAttribute(node) && node.expression.getText(source) === 'props'));
});
console.log(JSON.stringify({ passed: results.every(result => result.passed), results, scope: 'Actual profile header component layout policy, not native rendering acceptance.' }, null, 2));
if (results.some(result => !result.passed)) process.exitCode = 1;
