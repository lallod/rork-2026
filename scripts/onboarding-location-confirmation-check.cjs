const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const { ts, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/onboarding-profile.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function callback(name, globals) {
  const found = variableInitializer(file, name);
  return evaluate('module.exports = ' + found.node.getText(found.source), file, { globals: { useCallback: fn => fn, ...globals } });
}
function expressionFor(id) {
  let found;
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'testID' && node.initializer?.text === id) {
      let parent = node;
      while (parent && !ts.isJsxExpression(parent)) parent = parent.parent;
      assert(parent?.expression); found = parent.expression;
    }
    ts.forEachChild(node, visit);
  }
  visit(source); assert(found); return found.getText(source);
}
function render(resolved, editing, disabled = false) {
  const city = 'هەولێر, عێراق';
  const code = ts.transpileModule('module.exports = (' + expressionFor('onboarding-location-confirmation') + ');', {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const module = { exports: {} }, editCurrentLocation = () => {};
  vm.runInNewContext(code, { module, React: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) },
    View: 'View', Text: 'Text', MapPin: 'MapPin', Pencil: 'Pencil', TouchableOpacity: 'TouchableOpacity',
    hasResolvedPublicLocation: () => resolved, location: city, latitude: 36.2, longitude: 44,
    showLocationFallback: editing, isFieldDisabled: disabled, editCurrentLocation, t: text => text,
    styles: {}, colors: { primary: '#123456' } });
  return { tree: module.exports, city, editCurrentLocation };
}
function find(tree, id) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.props?.testID === id) return tree;
  for (const child of tree.children ?? []) { const result = find(child, id); if (result) return result; }
  return null;
}

test('resolved city remains visible before profile submission, with place text preserved', () => {
  const { tree, city } = render(true, false);
  const label = find(tree, 'onboarding-resolved-city');
  assert.equal(label.children[0], city); assert.equal(label.props.translate, false);
});
test('missing or actively edited location is not presented as confirmed', () => {
  assert.equal(render(false, false).tree, null); assert.equal(render(true, true).tree, null);
});
test('edit control has an accessible name and a stable 48-point target', () => {
  const h = render(true, false), button = find(h.tree, 'onboarding-edit-location');
  assert.equal(button.props.accessibilityRole, 'button');
  assert.equal(button.props.accessibilityLabel, 'Edit: Current city and country');
  assert.equal(button.props.style.minWidth, 48); assert.equal(button.props.style.minHeight, 48);
  assert.equal(button.props.onPress, h.editCurrentLocation);
});
test('edit control remains disabled while the form is busy', () => {
  const button = find(render(true, false, true).tree, 'onboarding-edit-location');
  assert.equal(button.props.disabled, true); assert.equal(button.props.accessibilityState.disabled, true);
});
for (const [name, saving, current] of [['active', false, true], ['saving', true, true], ['departed account', false, false]]) {
  test('opening city editor: ' + name, () => {
    const calls = [], automatic = { current: false };
    callback('editCurrentLocation', { isSaving: saving, account: { isCurrent: () => current }, autoLocationRequestedRef: automatic,
      setShowLocationFallback: value => calls.push(['editor', value]), setLocationStatus: value => calls.push(['status', value]) })();
    assert.deepEqual(calls, !saving && current ? [['editor', true], ['status', null]] : []);
    assert.equal(automatic.current, !saving && current);
  });
}
test('manual city edit invalidates old coordinates and pending lookup without starting GPS', () => {
  const calls = [], automatic = { current: false }, request = { current: 7 }, busy = { current: true };
  callback('updateManualLocation', { location: 'Berlin, Germany', autoLocationRequestedRef: automatic,
    locationRequestIdRef: request, locationBusyRef: busy,
    ...Object.fromEntries(['setIsLocating', 'setIsResolvingManualLocation', 'setManualLocation', 'setLocation', 'setLatitude', 'setLongitude', 'setLocationStatus'].map(name => [name, value => calls.push([name, value])])),
  })('Oslo, Norway');
  assert.equal(automatic.current, true); assert.equal(request.current, 8); assert.equal(busy.current, false);
  assert(calls.some(([name, value]) => name === 'setLocation' && value === ''));
  assert(calls.some(([name, value]) => name === 'setLatitude' && value === undefined));
  assert(calls.some(([name, value]) => name === 'setLongitude' && value === undefined));
  assert(calls.some(([name, value]) => name === 'setLocationStatus' && value === null));
});
test('manual editor is available even when a previously resolved location exists', () => {
  assert.match(expressionFor('onboarding-location-fallback'), /^showLocationFallback\s*\?/);
});

function renderEditor(message, open = true) {
  const code = ts.transpileModule('module.exports = (' + expressionFor('onboarding-location-fallback') + ');', {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, React: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) },
    View: 'View', Text: 'Text', MapPin: 'MapPin', Field: 'Field', TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator',
    hasResolvedPublicLocation: () => false, location: '', latitude: undefined, longitude: undefined,
    showLocationFallback: open, isFieldDisabled: false, isLocating: false, isResolvingManualLocation: false,
    manualLocation: 'Oslo, Norway', locationStatus: message, updateManualLocation() {}, findManualLocation() {}, detectCurrentLocation() {},
    styles: {}, colors: { primary: '#123456', destructive: '#cc0000' } });
  return module.exports;
}

test('city feedback is rendered inside the location editor beside its retry controls', () => {
  const tree = renderEditor('City lookup unavailable');
  assert(find(tree, 'onboarding-resolve-location')); assert(find(tree, 'onboarding-detect-location'));
  const notice = find(tree, 'onboarding-location-status');
  assert(notice); assert.equal(notice.children[0], 'City lookup unavailable');
  assert.equal(notice.props.accessibilityRole, 'alert'); assert.equal(notice.props.accessibilityLiveRegion, 'polite');
  assert.notEqual(notice.props.translate, false);
});

test('empty feedback is absent and a closed city editor cannot show a stale error', () => {
  assert.equal(find(renderEditor(null), 'onboarding-location-status'), null);
  assert.equal(renderEditor('Old error', false), null);
});

function lookupHarness(overrides = {}) {
  const calls = [], request = { current: 0 }, busy = { current: false };
  const fixture = { city: 'Oslo', country: 'Norway', latitude: 59.91, longitude: 10.75 };
  const globals = { Error, account: { isCurrent: () => true }, isSaving: false, locationBusyRef: busy, locationRequestIdRef: request,
    manualLocation: 'Oslo, Norway', CITY_LOOKUP_UNAVAILABLE: 'unavailable', LOCATION_UNAVAILABLE: 'position unavailable', LOCATION_DENIED: 'denied',
    setStatus: () => { throw Error('Location feedback must not change the form footer'); },
    ...Object.fromEntries(['setIsLocating', 'setShowLocationFallback', 'setLocationStatus', 'setLatitude', 'setLongitude', 'setLocation', 'setManualLocation', 'setIsResolvingManualLocation'].map(name => [name, value => calls.push([name, value])])),
    locatePhone: async () => fixture, resolveCityCountry: async () => fixture, resolveManualCityCountry: async () => fixture,
    formatCityCountry: value => value ? 'Oslo, Norway' : '', ...overrides };
  return { calls, request, busy, globals, run: name => callback(name, globals) };
}

for (const [name, overrides, expected] of [
  ['invalid input', { manualLocation: 'Oslo' }, 'Enter both city and country, for example Oslo, Norway.'],
  ['empty result', { resolveManualCityCountry: async () => null }, 'Could not find that city and country. Check the spelling and try again.'],
  ['service failure', { resolveManualCityCountry: async () => { throw Error('private provider detail'); } }, 'unavailable'],
]) test('manual lookup keeps ' + name + ' feedback local to the city field', async () => {
  const h = lookupHarness(overrides); await h.run('findManualLocation')();
  assert.equal(h.calls.filter(([name]) => name === 'setLocationStatus').at(-1)[1], expected);
  assert.equal(h.busy.current, false); assert(!h.calls.some(([name]) => name === 'setLocation'));
});

for (const name of ['findManualLocation', 'detectCurrentLocation']) {
  test(name + ' clears old field feedback when a retry succeeds without changing footer errors', async () => {
    const h = lookupHarness(); await h.run(name)();
    assert.deepEqual(h.calls.filter(([name]) => name === 'setLocationStatus'), [['setLocationStatus', null], ['setLocationStatus', null]]);
    assert(h.calls.some(([name, value]) => name === 'setLocation' && value === 'Oslo, Norway'));
  });
  test(name + ' cannot display a late failure after a newer request or departed account', async () => {
    for (const boundary of ['request', 'account']) {
      let reject, current = true, started = false;
      const pending = new Promise((_, fail) => { reject = fail; });
      const lookup = () => { started = true; return pending; };
      const h = lookupHarness({ account: { isCurrent: () => current }, resolveManualCityCountry: lookup, resolveCityCountry: lookup });
      const operation = h.run(name)();
      for (let i = 0; i < 30; i++) await Promise.resolve();
      assert.equal(started, true);
      if (boundary === 'request') h.request.current++; else current = false;
      const before = h.calls.length; reject(Error('late failure')); await operation;
      assert.equal(h.calls.length, before);
    }
  });
}

test('automatic lookup reports a permission failure locally but preserves silent startup behavior', async () => {
  for (const silent of [false, true]) {
    const h = lookupHarness({ locatePhone: async () => { throw Error('denied'); } });
    await h.run('detectCurrentLocation')({ silent });
    assert.deepEqual(h.calls.filter(([name]) => name === 'setLocationStatus'), silent
      ? [['setLocationStatus', null]] : [['setLocationStatus', null], ['setLocationStatus', 'denied']]);
  }
});
