const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const file = 'rork-2026-main/expo/components/ProfileChoiceControls.tsx';
const source = fs.readFileSync(path.join(root, file), 'utf8');
const compiled = ts.transpileModule(source, { fileName: file, compilerOptions: {
  jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
} }).outputText;
const results = [];
function check(name, run) {
  try { run(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.message }); }
}
function fixture(component, initial = {}, locale = 'en') {
  const state = [], writes = [], module = { exports: {} }; let cursor = 0;
  const element = (type, props, ...children) => ({ type, props: { ...props, children }, children });
  const react = { createElement: element, useMemo: fn => fn(), useState(initialValue) {
    const i = cursor++; if (!(i in state)) state[i] = initialValue;
    return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
  } };
  const imports = {
    react, 'react-native': { View: 'View', StyleSheet: { create: value => value } },
    '@/components/LocalizedText': { LocalizedTouchableOpacity: 'Button', LocalizedText: 'Text', LocalizedTextInput: 'Input' },
    'lucide-react-native': new Proxy({}, { get: (_, key) => String(key) }),
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: { primary: '#176344', primaryButtonText: '#fff', foreground: '#111', mutedForeground: '#666', card: '#fff', border: '#ccc' } }) },
    '@/contexts/LanguageContext': { useLanguage: () => ({ t: value => locale === 'en' ? value : 'ckb:' + value }) },
    '@/lib/ui/webInput': { WEB_TEXT_INPUT_RESET: {} },
  };
  vm.runInNewContext(compiled, { module, exports: module.exports, require(name) {
    assert(Object.hasOwn(imports, name), name); return imports[name];
  }, fetch() { throw Error('No network in component tests'); } }, { timeout: 2000 });
  let props = { label: 'Education', options: [{ label: 'University', value: 'university' }, { label: 'College', value: 'college' }],
    value: 'university', onChange: value => writes.push(value), testIDPrefix: 'choice', placeholder: 'Choose education', ...initial };
  const flatten = node => {
    if (node === null || node === undefined || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === 'function') return flatten(node.type(node.props));
    return [node, ...node.children.flatMap(flatten)];
  };
  let nodes = [];
  const render = update => { props = { ...props, ...update }; cursor = 0; nodes = flatten(module.exports[component](props)); return nodes; };
  render();
  return { writes, render, nodes: () => nodes, get: id => nodes.find(n => n.props.testID === id) };
}

for (const component of ['ChoiceGrid', 'DropdownChoicePicker']) {
  check(`${component}: explicit optional clear emits one empty value and disappears after update`, () => {
    const f = fixture(component, { clearable: true }); const button = f.get('choice-clear');
    assert(button, 'Missing optional clear control'); assert.equal(button.props.accessibilityRole, 'button');
    button.props.onPress(); assert.deepEqual(f.writes, ['']); f.render({ value: '' }); assert(!f.get('choice-clear'));
  });
  check(`${component}: required/default selection has no clear control`, () => {
    assert(!fixture(component).get('choice-clear')); assert(!fixture(component, { clearable: false }).get('choice-clear'));
  });
  check(`${component}: empty optional value has no redundant clear action`, () => {
    assert(!fixture(component, { value: '', clearable: true }).get('choice-clear'));
  });
  check(`${component}: obsolete stored option can still be cleared`, () => {
    const f = fixture(component, { value: 'retired-option', clearable: true });
    assert(f.get('choice-clear')); f.get('choice-clear').props.onPress(); assert.deepEqual(f.writes, ['']);
  });
  check(`${component}: disabled clear is inert even when its handler is called directly`, () => {
    const f = fixture(component, { clearable: true, disabled: true }), button = f.get('choice-clear'); assert(button);
    assert.equal(button.props.disabled, true); assert.equal(button.props.accessibilityState.disabled, true);
    button.props.onPress(); assert.deepEqual(f.writes, []);
  });
  check(`${component}: localized field-specific accessible clear label and 44-unit target`, () => {
    const button = fixture(component, { clearable: true }, 'ckb').get('choice-clear'); assert(button);
    assert.equal(button.props.accessibilityLabel, 'ckb:Clear: ckb:Education');
    const style = Object.assign({}, ...[button.props.style].flat(Infinity).filter(Boolean));
    assert(style.minHeight >= 44); assert(style.minWidth >= 44);
  });
  check(`${component}: normal option selection is unchanged`, () => {
    const f = fixture(component, { clearable: true });
    if (component === 'DropdownChoicePicker') { f.get('choice-dropdown').props.onPress(); f.render(); }
    f.get('choice-college').props.onPress(); assert.deepEqual(f.writes, ['college']);
  });
}
check('Single-choice radio does not silently deselect on a second press', () => {
  const f = fixture('ChoiceGrid', { clearable: true }); f.get('choice-university').props.onPress(); assert.deepEqual(f.writes, ['university']);
});
check('Multiselect keeps independent toggles and never gets a single-choice clear action', () => {
  const toggles = [], f = fixture('ChoiceGrid', { clearable: true, values: ['university'], onToggle: value => toggles.push(value) });
  assert(!f.get('choice-clear')); f.get('choice-university').props.onPress(); assert.deepEqual(toggles, ['university']); assert.deepEqual(f.writes, []);
});
check('Read-only single-choice control does not advertise a non-working clear action', () => {
  assert(!fixture('ChoiceGrid', { clearable: true, onChange: undefined }).get('choice-clear'));
});
check('Clearing an open filtered dropdown resets the menu and search for the next opening', () => {
  const f = fixture('DropdownChoicePicker', { clearable: true, searchable: true });
  f.get('choice-dropdown').props.onPress(); f.render(); f.get('choice-search').props.onChangeText('College'); f.render();
  assert(!f.get('choice-university')); assert(f.get('choice-college'));
  assert(f.get('choice-clear')); f.get('choice-clear').props.onPress(); f.render({ value: '' });
  assert(!f.get('choice-search')); f.get('choice-dropdown').props.onPress(); f.render();
  assert.equal(f.get('choice-search').props.value, ''); assert(f.get('choice-university')); assert.deepEqual(f.writes, ['']);
});
check('Open dropdown cannot change or search when a save makes it disabled', () => {
  const f = fixture('DropdownChoicePicker', { clearable: true, searchable: true });
  f.get('choice-dropdown').props.onPress(); f.render({ disabled: true });
  const option = f.get('choice-college'); assert.equal(option.props.disabled, true); option.props.onPress();
  const search = f.get('choice-search'); assert.equal(search.props.editable, false); search.props.onChangeText('College');
  f.render(); assert.equal(f.get('choice-search').props.value, ''); assert.deepEqual(f.writes, []);
});
check('Only seven optional editor fields opt in; required controls retain default semantics', () => {
  const file = path.join(root, 'rork-2026-main/expo/app/edit-profile.tsx');
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), enabled = [];
  const visit = node => {
    if (ts.isJsxSelfClosingElement(node) && ['ChoiceGrid', 'DropdownChoicePicker'].includes(node.tagName.getText(ast))) {
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      if (attrs.some(a => a.name.text === 'clearable' && !a.initializer)) enabled.push(attrs.find(a => a.name.text === 'testIDPrefix')?.initializer?.text);
    }
    ts.forEachChild(node, visit);
  }; visit(ast);
  assert.deepEqual(enabled.sort(), ['edit-profile-region', 'edit-profile-hometown', 'edit-profile-education', 'edit-profile-kurdish-tribe', 'edit-profile-homeland', 'edit-profile-body-type', 'edit-profile-religion'].sort());
});
const result = { passed: results.every(r => r.passed), checks: results.length, results, scope: 'Actual component handlers and editor wiring under isolated render fixtures, not native device acceptance.' };
console.log(JSON.stringify(result, null, 2));
if (process.argv[2]) {
  const destination = path.resolve(process.argv[2]); assert(destination.startsWith(path.join(root, 'docs/verification') + path.sep));
  fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
}
if (!result.passed) process.exitCode = 1;
