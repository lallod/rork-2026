const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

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

if (failures.length) {
  console.error('Active app auth-session integrity check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Auth-session source markers and recovery classification cases passed. This does not prove account-cache isolation, rendered recovery behavior or live session revocation; run the separate account-isolation behavior check.');
