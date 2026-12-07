const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo/';
const maps = loadSource(app + 'lib/services/mapInfo.ts');
const mapFile = app + 'app/service-map.tsx';
const canvasFile = app + 'components/ServiceMapCanvas.tsx';
const results = [];
const element = (type, props, ...children) => ({ type, props: { ...props, children } });
const globals = {
  React: { createElement: element }, View: 'View', Text: 'Text', ServiceMapCanvas: 'ServiceMapCanvas',
  useTheme: () => ({ colors: {} }), styles: {}, getServiceMapInfo: maps.getServiceMapInfo,
  isServiceMapAvailable: () => true,
  router: { push: () => { throw new Error('No navigation in source test'); } },
};

// Execute the real component/function bodies with inert platform adapters, not a copied map implementation.
function functions(file, names, extra = {}) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(declarations.length, names.length);
  const compiled = ts.transpileModule(declarations.map(node => node.getText(source)).join('\n') + `\nmodule.exports = { ${names.join(', ')} };`, {
    fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, { ...globals, ...extra, module, exports: module.exports }, { filename: file, timeout: 2000 });
  return module.exports;
}
const screen = functions(mapFile, ['normalizeLocationText', 'hasPhysicalLocation', 'ProviderMapOverview']);
const canvas = functions(canvasFile, ['getMapPoints', 'getNativeRegion', 'getBounds', 'NativeMap'], {
  getNativeMapModule: () => ({ default: 'MapView', Marker: 'Marker' }),
  StyleSheet: { absoluteFill: {} }, EmptyMap: 'EmptyMap',
});
const nativeModule = { default: 'MapView', Marker: 'Marker' };
function nativeLoader(platform, capability, moduleError = false) {
  const calls = [];
  const loader = functions(canvasFile, ['getNativeMapModule'], {
    Platform: { OS: platform },
    requireOptionalNativeModule: name => {
      calls.push(name);
      if (capability instanceof Error) throw capability;
      return capability;
    },
    require: name => {
      calls.push(name);
      if (moduleError) throw new Error('Module absent');
      return nativeModule;
    },
  });
  return { result: loader.getNativeMapModule(), calls };
}
const provider = (id, location) => ({ id, location, businessName: `Fixture ${id}` });
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...(tree.props?.children ?? []).flat(Infinity).flatMap(nodes)];
}
function texts(tree) {
  return nodes(tree).filter(node => node.type === 'Text').flatMap(node => node.props.children.flat(Infinity)).filter(value => typeof value === 'string');
}
function check(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

for (const [label, capability] of [
  ['absent native module', null], ['missing metadata', { googleMapsConfigured: false }],
  ['incomplete capability', {}], ['non-boolean flag', { googleMapsConfigured: 'true' }],
  ['native capability failure', new Error('Unavailable')],
]) check(`Android must not load the map SDK with ${label}`, () => {
  const attempt = nativeLoader('android', capability);
  assert.equal(attempt.result, null);
  assert.deepEqual(attempt.calls, ['KurdLoveMapCapabilities']);
});
check('Android with verified native metadata can load the map module', () => {
  const attempt = nativeLoader('android', { googleMapsConfigured: true });
  assert.equal(attempt.result, nativeModule);
  assert.deepEqual(attempt.calls, ['KurdLoveMapCapabilities', 'react-native-maps']);
});
check('iOS keeps the default Apple map path without an Android key', () => {
  const attempt = nativeLoader('ios', null);
  assert.equal(attempt.result, nativeModule);
  assert.deepEqual(attempt.calls, ['react-native-maps']);
});
check('Web never loads the native map module', () => {
  const attempt = nativeLoader('web', null);
  assert.equal(attempt.result, null);
  assert.deepEqual(attempt.calls, []);
});
check('A missing map library fails closed even with configured Android metadata', () => {
  assert.equal(nativeLoader('android', { googleMapsConfigured: true }, true).result, null);
});
check('A configured location with an unavailable map is not mislabeled as a missing address', () => {
  const unavailable = functions(canvasFile, ['NativeMap', 'EmptyMap'], {
    getNativeMapModule: () => null, MapPin: 'MapPin',
  });
  const tree = unavailable.NativeMap({ points: [{ id: 'fixture', latitude: 1, longitude: 2 }] });
  assert.equal(tree.props.unavailable, true);
  assert.deepEqual(texts(unavailable.EmptyMap({ unavailable: true })), ['Map unavailable']);
  assert.deepEqual(texts(unavailable.EmptyMap({})), ['No physical location available']);
});
check('Unavailable native maps do not claim that markers are displayed', () => {
  const unavailable = functions(mapFile, ['ProviderMapOverview'], { isServiceMapAvailable: () => false });
  const tree = unavailable.ProviderMapOverview({ providers: [provider('known', 'Berlin, Germany')] });
  assert(texts(tree).includes('Map unavailable'));
  assert.equal(texts(tree).some(text => text.includes('locations on map')), false);
});
check('An unavailable map is not covered by the service profile name overlay', () => {
  const file = app + 'app/service-profile.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const guards = [];
  function visit(node) {
    if (ts.isConditionalExpression(node) && node.condition.getText(source) === 'isServiceMapAvailable()' && node.whenTrue.getText(source).includes('styles.mapLabel')) guards.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(guards.length, 1);
  const compiled = ts.transpileModule('module.exports = ' + guards[0].getText(source), {
    fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  for (const available of [false, true]) {
    const module = { exports: {} };
    vm.runInNewContext(compiled.outputText, { ...globals, colors: {}, provider: { businessName: 'Fixture provider' }, isServiceMapAvailable: () => available, module }, { timeout: 2000 });
    assert.equal(module.exports !== null, available);
    if (available) assert.deepEqual(texts(module.exports), ['Fixture provider']);
  }
});

for (const location of ['London, Canada', 'Berlin, United States', 'East London, South Africa', 'New Berlin, Wisconsin', 'Oslofjord', 'London, England, Canada']) {
  check(`Conflicting place is kept in the list without a guessed pin: ${location}`, () => {
    const item = provider('conflict', location);
    const info = maps.getServiceMapInfo(location);
    assert.equal(info.latitude, undefined);
    assert.equal(info.longitude, undefined);
    assert.equal(info.query, location);
    assert.equal(screen.hasPhysicalLocation(item), true);
    assert.equal(canvas.getMapPoints([item]).length, 0);
  });
}
for (const [location, latitude, longitude] of [
  ['Berlin, Germany', 52.52, 13.405], ['Stockholm, Sweden', 59.3293, 18.0686],
  ['Oslo, Norway', 59.9139, 10.7522], ['Erbil, Iraq', 36.1911, 44.0092],
  ['Slemani, Kurdistan Region', 35.565, 45.4329], ['Halabja, IQ', 35.1778, 45.9861],
]) check(`Supported city and country resolve to the established city center: ${location}`, () => {
  const [point] = canvas.getMapPoints([provider('known', location)]);
  assert.equal(point.latitude, latitude);
  assert.equal(point.longitude, longitude);
  assert.equal(point.label, 'Fixture known');
});
for (const location of ['Online', ' online ', 'Remote', 'Online service', '']) check(`No physical marker for remote or absent location: ${location}`, () => {
  const item = provider('remote', location);
  assert.equal(screen.hasPhysicalLocation(item), false);
  assert.equal(canvas.getMapPoints([item]).length, 0);
});
for (const location of ['Soran, Iraq', 'Unknown fixture city, Norway', '91, 20', '0, 181']) check(`Unknown or invalid coordinates stay unpinned: ${location}`, () => {
  const info = maps.getServiceMapInfo(location);
  assert.equal(info.latitude, undefined);
  assert.equal(info.longitude, undefined);
  assert.equal(info.query, location);
});
check('Explicit valid coordinates retain the provided label rather than a guessed city', () => {
  const info = maps.getServiceMapInfo('36.1, 44.2 Test venue');
  assert.equal(info.latitude, 36.1);
  assert.equal(info.longitude, 44.2);
  assert.equal(info.area, 'Test venue');
});
check('Mixed-country native map contains provider coordinates, not the member position', () => {
  const points = canvas.getMapPoints([provider('berlin', 'Berlin, Germany'), provider('erbil', 'Erbil, Iraq')]);
  const tree = canvas.NativeMap({ points });
  assert.equal(tree.type, 'MapView');
  for (const key of ['showsUserLocation', 'followsUserLocation', 'onUserLocationChange']) assert.equal(tree.props[key], undefined);
  const markers = nodes(tree).filter(node => node.type === 'Marker');
  assert.equal(markers.length, 2);
  assert.deepEqual(markers.map(marker => marker.props.coordinate.latitude), [52.52, 36.1911]);
});
check('No location permission or tracking API is imported by service discovery or map', () => {
  for (const file of [mapFile, canvasFile, app + 'app/(tabs)/(feed)/discover.tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(/expo-location|navigator\.geolocation|requestForegroundPermissionsAsync|watchPosition|showsUserLocation\s*[:=]\s*true/.test(source), false, file);
  }
});
for (const [name, locations, expected] of [
  ['empty', [], '0 of 0 locations on map'],
  ['known', ['Berlin, Germany'], '1 of 1 locations on map'],
  ['unknown', ['Soran, Iraq'], '0 of 1 locations on map'],
  ['mixed-country and conflicting', ['Berlin, Germany', 'Erbil, Iraq', 'London, Canada'], '2 of 3 locations on map'],
  ['limited visible pins', Array(10).fill('Stockholm, Sweden'), '8 of 10 locations on map'],
]) check(`Overview reports actual plotted/total counts without claiming proximity: ${name}`, () => {
  const providers = locations.map((location, index) => provider(String(index), location));
  const tree = screen.ProviderMapOverview({ providers });
  const labels = texts(tree);
  assert(labels.includes(expected), JSON.stringify(labels));
  assert.equal(labels.some(label => /nearby/i.test(label)), false);
  const map = nodes(tree).find(node => node.type === 'ServiceMapCanvas');
  assert.equal(map.props.providers.length, Math.min(providers.length, 8));
});

console.log(JSON.stringify({ total: results.length, passed: results.filter(row => row.status === 'PASS').length,
  testType: 'Actual source functions/components with controlled platform adapters; no device permission, live network or member session exercised.', results }, null, 2));
if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
