const assert = require('node:assert/strict');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { fitLocations, projectLocation, screenPoint, visibleTiles, moveCamera, TILE_SIZE, MIN_ZOOM, MAX_ZOOM } =
  loadSource('rork-2026-main/expo/lib/services/visibleMapTiles.ts');
const { getServiceMapInfo } = loadSource('rork-2026-main/expo/lib/services/mapInfo.ts');
const size = { width: 378, height: 242 };
const city = name => projectLocation(getServiceMapInfo(name));
const home = city('Zakho');
const camera = fitLocations([home], size);
const projectedCenter = screenPoint(home, camera, size);
assert.equal(projectedCenter.x, size.width / 2);
assert.equal(projectedCenter.y, size.height / 2);
assert.equal(camera.zoom, 12);
const moved = moveCamera(camera, 52, -38);
const p = screenPoint(home, moved, size);
assert(Math.abs(p.x - projectedCenter.x - 52) < 0.001);
assert(Math.abs(p.y - projectedCenter.y + 38) < 0.001);
assert.equal(moveCamera(moved, 0, 0, 99).zoom, MAX_ZOOM);
assert.equal(moveCamera(moved, 0, 0, -99).zoom, MIN_ZOOM);
const plus = screenPoint(home, moveCamera(moved, 0, 0, 1), size);
assert(Math.abs(plus.x - projectedCenter.x - 104) < 0.001);
const nearDateLine = [179.995, -179.995].map(longitude => projectLocation({ latitude: 40, longitude }));
const across = fitLocations(nearDateLine, size);
assert(across.zoom > 10);
for (const points of [nearDateLine, [home, home], [city('Erbil'), home, city('London'), city('Oslo')]]) {
  const fit = fitLocations(points, size);
  for (const point of points) {
    const z = screenPoint(point, fit, size);
    assert(z.x >= 22 && z.x <= size.width - 22 && z.y >= 22 && z.y <= size.height - 22);
  }
}
let viewports = 0;
for (const latitude of [-90, 0, 37, 90]) for (const longitude of [-180, 0, 179.999, 180]) {
  for (const zoom of [MIN_ZOOM, 8, 12, MAX_ZOOM]) {
    const tiles = visibleTiles({ ...projectLocation({ latitude, longitude }), zoom }, size);
    assert(tiles.length && tiles.length <= 6);
    for (const tile of tiles) {
      const match = /^https:\/\/tile\.openstreetmap\.org\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(tile.uri);
      assert(match && Number(match[1]) === zoom);
      assert(Number(match[2]) < 2 ** zoom && Number(match[3]) < 2 ** zoom);
      assert(tile.left < size.width && tile.left + TILE_SIZE > 0);
      assert(tile.top < size.height && tile.top + TILE_SIZE > 0);
    }
    viewports++;
  }
}
// Verify the actual canvas dispatch, including retaining native iOS and configured Android.
const file = 'components/ServiceMapCanvas.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(path.resolve(__dirname, '../rork-2026-main/expo', file), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const canvas = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'ServiceMapCanvas');
const compiled = ts.transpileModule(canvas.getText(source), {
  fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
let dispatch = 0;
for (const [os, hasSdk, expected] of [
  ['android', false, 'tiles'], ['android', true, 'native'], ['ios', true, 'native'], ['web', false, 'web'],
]) {
  const exports = {};
  vm.runInNewContext(compiled.outputText, {
    exports, Platform: { OS: os }, getNativeMapModule: () => hasSdk ? {} : null,
    getMapPoints: items => items, useMemo: init => init(), React: { createElement: (type, props) => ({ type, props }) },
    WebMap: 'web', NativeMap: 'native', AndroidServiceMap: 'tiles', EmptyMap: 'empty',
  });
  const onProviderPress = () => {};
  const onUnavailableChange = () => {};
  const rendered = exports.default({ providers: [home], onProviderPress, onUnavailableChange });
  assert.equal(rendered.type, expected);
  assert.equal(rendered.props.onProviderPress, onProviderPress);
  if (expected === 'tiles') assert.equal(rendered.props.onUnavailableChange, onUnavailableChange);
  assert.equal(exports.default({ providers: [] }).type, 'empty');
  dispatch++;
}
console.log(JSON.stringify({ result: 'PASS', viewports, dispatch, controls: ['city fit', 'pan', 'zoom', 'date line', 'only visible tiles', 'no names or coordinates in URL'] }));
