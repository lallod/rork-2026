const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.join(__dirname, '../rork-2026-main/expo/app/_layout.tsx');
const source = fs.readFileSync(filename, 'utf8');
const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const gate = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'AccessReadyGate');
assert(gate, 'Actual access gate must be present');
const compiled = ts.transpileModule(gate.getText(ast), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;
const Stack = Symbol('ThemedStack');
const Data = Symbol('AppDataProvider');
const Fragment = Symbol('Fragment');
const View = Symbol('View');
let access, route, mode, effects;
const createElement = (type, props, ...children) => ({ type, props: props || {}, children });
const evaluate = new Function('React', 'useTheme', 'useAppAccess', 'usePathname', 'useGlobalSearchParams', 'useEffect', 'router', 'E2E_AUTH_ENABLED', 'REQUIRE_AUTH', 'ThemedStack', 'AppDataProvider', 'PushNotificationRuntime', 'View', 'StatusBar', 'ActivityIndicator', 'Text', 'TouchableOpacity', 'RefreshCw', 'styles', compiled + '\nreturn AccessReadyGate;')(
  { createElement, Fragment }, () => ({ colors: {} }), () => access, () => route, () => ({ mode }),
  callback => effects.push(callback), { replace: target => effects.push(target) }, false, true,
  Stack, Data, Symbol('Push'), View, Symbol('StatusBar'), Symbol('Spinner'), Symbol('Text'), Symbol('Button'), Symbol('Refresh'), {},
);
function render(overrides = {}, pathname = '/auth', routeMode = 'login') {
  access = { dataSourceMode: 'live', hasLoadedStoredAccess: true, hasLiveAuthSession: false, hasSessionRestoreError: false, requiresLegalConsent: false, retryStoredAccess() {}, ...overrides };
  route = pathname; mode = routeMode; effects = [];
  const result = evaluate();
  const callbacks = effects.slice();
  callbacks.forEach(callback => callback());
  return { result, redirects: effects.filter(value => typeof value === 'string') };
}
const checks = [];
function check(name, run) { run(); checks.push(name); }
check('Google return keeps the same navigation root when the real session arrives', () => {
  assert.equal(render().result.type, Stack);
  assert.equal(render({ hasLiveAuthSession: true }).result.type, Stack);
});
check('Public welcome keeps its navigation root unchanged as session state changes', () => {
  assert.equal(render({}, '/welcome').result.type, Stack);
  assert.equal(render({ hasLiveAuthSession: true }, '/welcome').result.type, Stack);
});
check('Current legal consent remains mandatory after sign-in', () => {
  const state = render({ hasLiveAuthSession: true, requiresLegalConsent: true });
  assert.equal(state.result.type, View);
  assert.deepEqual(state.redirects, ['/legal-consent']);
});
check('Signed-out private route remains blocked', () => {
  const state = render({}, '/onboarding-profile');
  assert.equal(state.result.type, View);
  assert.deepEqual(state.redirects, ['/welcome']);
});
check('Authenticated private routes retain push and navigation inside the stable outer data provider', () => {
  const state = render({ hasLiveAuthSession: true }, '/onboarding-profile');
  assert.equal(state.result.type, Fragment);
  assert.equal(state.result.children.length, 2);
});
check('Data provider wraps the gate itself so a new member screen cannot render without its context', () => {
  const root = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'RootLayoutNav');
  const rootJs = ts.transpileModule(root.getText(ast), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  const Access = Symbol('AppAccessProvider'), Gate = Symbol('AccessReadyGate'), Translation = Symbol('MemberTranslationProvider');
  const renderRoot = new Function('React', 'ThemeProvider', 'AppAccessProvider', 'AppDataProvider', 'MemberTranslationProvider', 'AccessReadyGate', rootJs + '\nreturn RootLayoutNav;')({ createElement }, Symbol('Theme'), Access, Data, Translation, Gate);
  const tree = renderRoot();
  assert.equal(tree.children[0].type, Access);
  assert.equal(tree.children[0].children[0].type, Data);
  assert.equal(tree.children[0].children[0].children[0].type, Translation);
  assert.equal(tree.children[0].children[0].children[0].children[0].type, Gate);
});
check('Recovery retains its separate secure route', () => {
  const state = render({ hasLiveAuthSession: true, requiresLegalConsent: true }, '/auth', 'recovery');
  assert.equal(state.result.type, Stack);
  assert.deepEqual(state.redirects, []);
});
check('Unverified startup still waits', () => assert.equal(render({ hasLoadedStoredAccess: false }).result.type, View));
check('Session restore failure remains an error screen', () => assert.equal(render({ hasSessionRestoreError: true }).result.type, View));
console.log(JSON.stringify({ passed: true, checks, scope: 'Actual AccessReadyGate source with isolated hook and UI stubs; not real OAuth or native acceptance.' }, null, 2));
