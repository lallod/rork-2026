const assert = require('node:assert/strict');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/(tabs)/profile/settings.tsx';
const routes = variableInitializer(file, 'settingsRoutes');
const sections = variableInitializer(file, 'SECTIONS');
const rows = [];
function visit(node) {
  if (ts.isObjectLiteralExpression(node)) {
    const label = node.properties.find(property => property.name?.getText(sections.source) === 'label');
    if (label && ts.isStringLiteral(label.initializer) && label.initializer.text === 'Data & Access') rows.push(node);
  }
  ts.forEachChild(node, visit);
}
visit(sections.node);
assert.equal(rows.length, 1, 'Settings must expose exactly one Data & Access entry');
assert(rows[0].properties.some(property => property.name?.getText(sections.source) === 'type' && property.initializer.getText(sections.source).startsWith('"navigate"')));
let handler;
function findHandler(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleSettingsItemPress') handler = node;
  ts.forEachChild(node, findHandler);
}
findHandler(routes.source);
assert(handler);
const navigations = [];
const api = evaluate(`const settingsRoutes = ${routes.node.getText(routes.source)}; export ${handler.getText(routes.source)}`, file, {
  globals: { isConfirmingAction:false, Haptics:{impactAsync:async()=>{},ImpactFeedbackStyle:{Light:'Light'}},router:{push:route=>navigations.push(route)} },
});
api.handleSettingsItemPress('Data & Access', 'navigate');
assert.deepEqual(JSON.parse(JSON.stringify(navigations)), [{pathname:'/settings-detail',params:{section:'data'}}]);
console.log(JSON.stringify({suite:'settings-data-access',passed:3,failed:0,checks:['One visible navigation entry','Navigation item, not a destructive action','Actual handler opens existing data section'],boundary:'Source assertions and real handler with isolated navigation; browser acceptance recorded separately.'}));
