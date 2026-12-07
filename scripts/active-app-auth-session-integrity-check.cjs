const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const root = process.cwd();
const failures = [];

function source(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function requireMarkers(file, markers) {
  const contents = source(file);
  for (const marker of markers) {
    if (!contents.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
}

function loadTypeScriptModule(file) {
  const filePath = path.join(root, file);
  const compiled = ts.transpileModule(source(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filePath,
  });
  const moduleRecord = { exports: {} };
  const execute = new Function('exports', 'module', compiled.outputText);
  execute(moduleRecord.exports, moduleRecord);
  return moduleRecord.exports;
}

requireMarkers('rork-2026-main/expo/contexts/AppAccessContext.tsx', [
  'restoreAttemptRef',
  'classifyAuthRecoveryError(error) === "signed_out"',
  'supabase.auth.onAuthStateChange((event, session)',
  'authEventAction(event, Boolean(session))',
  'setApiAuthToken(session.access_token)',
  'queryClient.clear()',
  'retryStoredAccess: () => restoreStoredAccess(true)',
]);
requireMarkers('rork-2026-main/expo/app/_layout.tsx', [
  'testID="session-recovery-error"',
  'testID="session-recovery-retry"',
  'Your saved session could not be verified',
]);
requireMarkers('scripts/supabase-target-full-lifecycle-smoke.cjs', [
  'revokedRefreshTokenRejected',
  '/auth/v1/logout?scope=global',
  'Revoked Supabase refresh token was still accepted',
]);

try {
  const { classifyAuthRecoveryError, authEventAction } = loadTypeScriptModule('rork-2026-main/expo/lib/auth/sessionRecovery.ts');
  const signedOutCases = [
    { status: 401, message: 'unauthorized' },
    { code: 'refresh_token_not_found' },
    { code: 'refresh_token_already_used' },
    { code: 'bad_jwt' },
    { code: 'session_not_found' },
    new Error('Invalid Refresh Token'),
    new Error('JWT expired'),
    new Error('This account is unavailable.'),
  ];
  for (const error of signedOutCases) {
    if (classifyAuthRecoveryError(error) !== 'signed_out') {
      failures.push(`Invalid auth state was not classified as signed out: ${JSON.stringify(error)}`);
    }
  }
  const retryableCases = [
    new TypeError('Failed to fetch'),
    new Error('Network request failed'),
    { status: 500, message: 'temporary gateway failure' },
    { status: 429, message: 'rate limited' },
  ];
  for (const error of retryableCases) {
    if (classifyAuthRecoveryError(error) !== 'retryable') {
      failures.push(`Temporary auth failure was incorrectly treated as signed out: ${JSON.stringify(error)}`);
    }
  }

  const expectedEvents = [
    ['SIGNED_OUT', false, 'signed_out'],
    ['SIGNED_IN', true, 'restore'],
    ['TOKEN_REFRESHED', true, 'restore'],
    ['USER_UPDATED', true, 'restore'],
    ['PASSWORD_RECOVERY', true, 'restore'],
    ['INITIAL_SESSION', true, 'ignore'],
    ['SIGNED_IN', false, 'ignore'],
  ];
  for (const [event, hasSession, expected] of expectedEvents) {
    const actual = authEventAction(event, hasSession);
    if (actual !== expected) failures.push(`Auth event ${event}/${hasSession} returned ${actual}, expected ${expected}.`);
  }
} catch (error) {
  failures.push(`Executable auth-session recovery check failed: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  // Execute the actual gate with inert native elements and effect dependencies.
  // This checks navigation decisions, not a mounted React/native renderer.
  const file = 'rork-2026-main/expo/app/_layout.tsx';
  const ast = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const gate = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'AccessReadyGate');
  assert(gate, 'AccessReadyGate must exist');
  const compiled = ts.transpileModule(gate.getText(ast), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const state = {
    pathname: '/profile', mode: undefined, retries: 0,
    access: { dataSourceMode: 'live', hasLoadedStoredAccess: true, hasLiveAuthSession: false,
      hasSessionRestoreError: true, requiresLegalConsent: false },
  };
  const navigations = [];
  let previousDependencies;
  let pendingEffect;
  const context = {
    REQUIRE_AUTH: true, E2E_AUTH_ENABLED: false, styles: {},
    React: { Fragment: 'Fragment', createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) },
    useTheme: () => ({ colors: {} }),
    useAppAccess: () => ({ ...state.access, retryStoredAccess: () => {
      state.retries += 1;
      state.access.hasLoadedStoredAccess = false;
      state.access.hasSessionRestoreError = false;
    } }),
    usePathname: () => state.pathname,
    useGlobalSearchParams: () => ({ mode: state.mode }),
    router: { replace: (pathname) => { navigations.push(pathname); state.pathname = pathname; } },
    useEffect: (effect, dependencies) => {
      if (!previousDependencies || dependencies.some((value, index) => !Object.is(value, previousDependencies[index]))) {
        pendingEffect = effect;
        previousDependencies = [...dependencies];
      }
    },
  };
  for (const name of ['View', 'Text', 'StatusBar', 'ActivityIndicator', 'TouchableOpacity', 'RefreshCw', 'ThemedStack', 'PushNotificationRuntime']) context[name] = name;
  vm.createContext(context);
  vm.runInContext(compiled + '\nthis.renderGate = AccessReadyGate;', context, { timeout: 2000 });
  function render() {
    const tree = context.renderGate();
    const effect = pendingEffect;
    pendingEffect = undefined;
    effect?.();
    return tree;
  }
  function find(tree, predicate) {
    if (!tree || typeof tree !== 'object') return undefined;
    if (predicate(tree)) return tree;
    for (const child of tree.children ?? []) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  const hasId = (tree, id) => Boolean(find(tree, (node) => node.props.testID === id));
  const hasType = (tree, type) => Boolean(find(tree, (node) => node.type === type));

  let tree = render();
  assert(hasId(tree, 'session-recovery-error'), 'Offline restore must show retry on the protected route');
  assert.deepEqual(navigations, [], 'Offline restore must preserve the protected route');
  find(tree, (node) => node.props.testID === 'session-recovery-retry').props.onPress();
  assert.equal(state.retries, 1);
  assert(hasId(render(), 'access-ready-state'), 'Retry must show loading');
  Object.assign(state.access, { hasLoadedStoredAccess: true, hasSessionRestoreError: true });
  assert(hasId(render(), 'session-recovery-error'), 'A still-offline retry must remain recoverable');
  assert.equal(state.pathname, '/profile');
  Object.assign(state.access, { hasLiveAuthSession: true, hasSessionRestoreError: false });
  tree = render();
  assert(hasType(tree, 'ThemedStack') && hasType(tree, 'PushNotificationRuntime'));
  assert.equal(state.pathname, '/profile', 'Successful recovery must retain the original member route');
  assert.deepEqual(navigations, []);

  // The restore-error dependency alone must trigger a signed-out redirect.
  Object.assign(state.access, { hasLiveAuthSession: false, hasSessionRestoreError: true });
  render();
  state.access.hasSessionRestoreError = false;
  assert(hasId(render(), 'auth-redirect-state'));
  assert.equal(state.pathname, '/welcome', 'Confirmed signed-out state must still be protected');
  assert(hasType(render(), 'ThemedStack'));

  state.pathname = '/auth';
  state.access.hasLiveAuthSession = true;
  tree = render();
  assert.equal(state.pathname, '/auth', 'OAuth completion must remain mounted');
  assert(hasType(tree, 'ThemedStack') && !hasType(tree, 'PushNotificationRuntime'));
  state.pathname = '/welcome';
  assert(hasType(render(), 'ThemedStack'));
  assert.equal(state.pathname, '/welcome', 'No general redirect from public routes');

  state.pathname = '/auth'; state.mode = 'recovery';
  Object.assign(state.access, { hasLoadedStoredAccess: false, hasLiveAuthSession: false, hasSessionRestoreError: true });
  assert(hasType(render(), 'ThemedStack'), 'Password recovery must stay mounted during restoration');
  assert.equal(state.pathname, '/auth');
  state.pathname = '/profile'; state.mode = undefined;
  Object.assign(state.access, { hasLoadedStoredAccess: true, hasLiveAuthSession: true, hasSessionRestoreError: false, requiresLegalConsent: true });
  assert(hasId(render(), 'legal-consent-redirect-state'));
  assert.equal(state.pathname, '/legal-consent', 'Legal consent remains required');
  assert(hasType(render(), 'ThemedStack'));
  state.pathname = '/profile'; state.access.hasSessionRestoreError = true;
  assert(hasId(render(), 'legal-consent-redirect-state'));
  assert.equal(state.pathname, '/legal-consent', 'A refresh error with a live session must not strand the consent redirect');
} catch (error) {
  failures.push(`Executable access-gate recovery check failed: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('Active app auth-session integrity check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Auth-session markers, recovery classifications and actual access-gate navigation checks passed. This does not prove native rendering, account-cache isolation or live session revocation.');
