const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = path.join(__dirname, '../rork-2026-main/expo/app/create-event.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
function attribute(node, name) {
  return node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === name)?.initializer;
}
function evaluate(node, globals) {
  const code = ts.transpileModule(`const value = (${node.getText(ast)}); value;`, { compilerOptions:{ target:ts.ScriptTarget.ES2022 } }).outputText;
  return vm.runInNewContext(code, globals);
}
const opening = nodes.filter(n => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n));
const frame = opening.find(n => n.tagName.getText(ast) === 'KeyboardAvoidingFrame');
const style = attribute(frame, 'style').expression;
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
for (const platform of ['android', 'ios', 'web']) test(`event keyboard behavior: ${platform}`, () => {
  assert.equal(evaluate(attribute(frame, 'behavior').expression, { Platform: { OS: platform } }), platform === 'android' ? 'padding' : undefined);
});
const frameSource = fs.readFileSync(path.join(__dirname, '../rork-2026-main/expo/components/KeyboardAvoidingFrame.tsx'), 'utf8');
const frameCode = ts.transpileModule(frameSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
for (const [platform, behavior, expected] of [['ios', undefined, 'padding'], ['ios', 'position', 'position'], ['android', undefined, undefined], ['android', 'padding', 'padding'], ['android', 'height', 'height'], ['web', undefined, undefined]]) {
  test(`shared frame preserves default or explicit behavior: ${platform}/${behavior}`, () => {
    const calls = [], exports = {};
    const context = { exports, require(name) {
      if (name === 'react') return { useRef: () => ({ current: { measureInWindow: cb => { calls.push('measure'); cb(0, 136); } } }), useState: () => [0, value => calls.push(value)] };
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === 'react-native') return { View: 'View', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: platform } };
      throw new Error(name);
    } };
    vm.runInNewContext(frameCode, context);
    const element = exports.default({ behavior, style: { flex: 1 }, onLayout: () => calls.push('layout') });
    assert.equal(element.props.children.props.behavior, expected);
    element.props.onLayout({ nativeEvent: { layout: {} } });
    assert.deepEqual(calls, platform === 'ios' || behavior ? ['layout', 'measure', 136] : ['layout']);
  });
}
for (const bottomInset of [0, 16, 34, 48]) for (const bottomNavHeight of [0, 74 + bottomInset, 106 + bottomInset]) {
  test(`footer reserve: inset ${bottomInset}, navigation ${bottomNavHeight}`, () => {
    const value = evaluate(style, { styles:{formFrame:{}}, bottomInset, bottomNavHeight });
    const margin = value[1].marginBottom;
    assert.equal(margin, Math.max(bottomInset, bottomNavHeight));
    assert.ok(margin >= bottomInset);
    // The old margin of zero let the button extend behind the Android system bar.
    const screenBottom = 2400, scale = 2.625, contentPadding = 24;
    const buttonBottom = screenBottom - (margin + contentPadding) * scale;
    assert.ok(buttonBottom <= screenBottom - bottomInset * scale);
  });
}
test('regression witness reproduces the old physical overlap', () => {
  const oldButtonBottom = 2400 - 24 * 2.625;
  assert.ok(oldButtonBottom > 2274);
  const currentMargin = evaluate(style, { styles:{formFrame:{}}, bottomInset:48, bottomNavHeight:0 })[1].marginBottom;
  assert.ok(2400 - (currentMargin + 24) * 2.625 < 2274);
});
const picker = nodes.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'PickerField');
const pickerButton = opening.find(n => n.pos > picker.pos && n.end < picker.end && attribute(n, 'testID')?.getText(ast) === '{testID}');
const press = attribute(pickerButton, 'onPress').expression;
for (const disabled of [false, true]) test(`picker dismisses input before opening; disabled=${disabled}`, () => {
  const calls = [];
  evaluate(press, { disabled, Keyboard:{dismiss:() => calls.push('dismiss')}, setIsOpen:value => calls.push(['open',value]) })();
  assert.deepEqual(calls, disabled ? [] : ['dismiss',['open',true]]);
});
const overlay = opening.find(n => n.pos > picker.pos && n.end < picker.end && attribute(n, 'style')?.getText(ast).includes('styles.pickerOverlay'));
for (const bottomInset of [0,16,34,48]) test(`picker list reserves system bar ${bottomInset}`, () => {
  const value = evaluate(attribute(overlay,'style').expression, { styles:{pickerOverlay:{}},bottomInset });
  assert.equal(value[1].paddingBottom, bottomInset + 16);
});
test('native resize and web date/time inputs remain intact', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname,'../rork-2026-main/expo/app.json')));
  assert.equal(config.expo.android.softwareKeyboardLayoutMode,'resize');
  assert.match(picker.getText(ast), /if \(Platform\.OS === "web"\)/);
  assert.match(picker.getText(ast), /type: mode/);
});
console.log(JSON.stringify({scope:'Actual create-event JSX and picker handler, not native or physical acceptance',passed}));
