const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');

const sourcePath = 'rork-2026-main/expo/lib/release/nativeReleasePolicy.ts';
const { evaluateNativeReleasePolicy: evaluate } = loadSource(sourcePath, { globals: { URL } });
const NOW = Date.parse('2026-10-11T12:00:00.000Z');
const URL_FIXTURE = 'https://release.example.test/kurdlove/android';
const scope = { platform: 'android', applicationId: 'com.kurdlove.app', environment: 'preview',
  projectId: '11111111-1111-4111-8111-111111111111', backendOrigin: 'https://fixture.supabase.co' };
const context = () => ({ scope: { ...scope }, installed: { version: '1.0.0', build: '3' },
  nowMs: NOW, lastAcceptedRevision: 4, allowedUpdateUrls: [URL_FIXTURE] });
const policy = () => ({ schemaVersion: 1, revision: 5,
  issuedAt: '2026-10-11T11:00:00.000Z', expiresAt: '2026-10-11T13:00:00.000Z', scope: { ...scope },
  mode: 'required', minimum: { version: '1.0.0', build: '4' }, latest: { version: '1.0.0', build: '5' }, updateUrl: URL_FIXTURE });
const results = [];
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function unavailable(p, c = context(), reason) {
  const actual = evaluate(p, c);
  assert.equal(actual.status, 'unavailable');
  if (reason) assert.equal(actual.reason, reason);
  assert.equal(Object.hasOwn(actual, 'updateUrl'), false);
  assert.equal(Object.hasOwn(actual, 'target'), false);
}

test('Strict typecheck of the actual evaluator', () => {
  const program = ts.createProgram([sourcePath], { strict: true, noEmit: true, skipLibCheck: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, types: [] });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
  }));
});
test('Equal marketing versions still compare Android build numbers', () => {
  assert.equal(evaluate(policy(), context()).status, 'update-required');
});
test('Meeting the minimum makes the newer build optional', () => {
  const c = context(); c.installed.build = '4';
  assert.equal(evaluate(policy(), c).status, 'update-available');
});
test('Advisory policy cannot block an older installation', () => {
  const p = policy(); p.mode = 'advisory';
  assert.equal(evaluate(p, context()).status, 'update-available');
});
for (const build of ['5', '6', '10']) test(`Installed Android build ${build} is not downgraded`, () => {
  const c = context(); c.installed.build = build;
  assert.equal(evaluate(policy(), c).status, 'current');
});
test('Android numeric build 10 is above build 9, not string order', () => {
  const p = policy(); p.minimum.build = '9'; p.latest.build = '10'; const c = context(); c.installed.build = '9';
  assert.equal(evaluate(p, c).status, 'update-available');
});
test('Higher marketing version cannot disguise an Android build downgrade', () => {
  const p = policy(); p.minimum.version = p.latest.version = '1.1.0'; p.minimum.build = p.latest.build = '2';
  unavailable(p, context(), 'versions');
});
test('Android cannot downgrade marketing version with a higher build either', () => {
  const c = context(); c.installed.version = '2.0.0'; unavailable(policy(), c, 'versions');
});
test('A new marketing version with a higher Android build can update', () => {
  const p = policy(); p.minimum.version = p.latest.version = '1.1.0';
  assert.equal(evaluate(p, context()).status, 'update-required');
});
test('Minimum cannot exceed the offered version', () => {
  const p = policy(); p.minimum.version = '2.0.0'; unavailable(p, context(), 'versions');
});
test('Minimum cannot exceed the offered Android build', () => {
  const p = policy(); p.minimum.build = '6'; unavailable(p, context(), 'versions');
});
test('Valid disabled policy permits use without inventing an update link', () => {
  const p = policy(); p.mode = 'disabled'; p.minimum = p.latest = p.updateUrl = null;
  assert.equal(evaluate(p, context()).status, 'disabled');
});
test('Disable must itself be explicit and well-formed', () => {
  const p = policy(); p.mode = 'disabled'; unavailable(p, context(), 'schema');
});
for (const [key, value] of Object.entries({ platform: 'ios', applicationId: 'com.other.app', environment: 'production',
  projectId: '22222222-2222-4222-8222-222222222222', backendOrigin: 'https://other.supabase.co' })) {
  test(`Policy cannot cross ${key}`, () => { const p = policy(); p.scope[key] = value; unavailable(p, context(), 'scope'); });
}
for (const raw of [null, undefined, [], true, 'required', {}, { schemaVersion: 2 }]) {
  test(`Missing/malformed envelope ${JSON.stringify(raw)} never blocks`, () => unavailable(raw));
}
for (const change of [p => p.schemaVersion = 2, p => p.mode = true, p => p.mode = 'force', p => p.typo = 1,
  p => p.mode = { toString: () => 'required' }, p => delete p.mode,
  p => p.revision = '5', p => p.revision = 0, p => p.revision = 1.5]) {
  test(`Malformed policy rejected (${change})`, () => { const p = policy(); change(p); unavailable(p, context(), 'schema'); });
}
test('Old revision cannot reintroduce an earlier requirement', () => { const p = policy(); p.revision = 3; unavailable(p, context(), 'revision'); });
test('Same revision can be re-evaluated on a later launch', () => { const p = policy(); p.revision = 4; assert.equal(evaluate(p, context()).status, 'update-required'); });
for (const change of [p => p.expiresAt = new Date(NOW).toISOString(), p => p.issuedAt = new Date(NOW + 1).toISOString(),
  p => p.expiresAt = '2026-10-13T12:00:00.000Z', p => p.issuedAt = '2026-02-30T12:00:00.000Z',
  p => p.expiresAt = '2026-10-11', p => p.expiresAt = 'invalid', p => p.expiresAt = p.issuedAt]) {
  test(`Stale/future/invalid dates fail open (${change})`, () => { const p = policy(); change(p); unavailable(p, context(), 'freshness'); });
}
for (const field of ['version', 'build']) {
  for (const value of ['', '01', ' 3', '3 ', '3\n', '3-beta', '1e2', '-1', 'NaN', '9007199254740993', 3, null]) {
    test(`Invalid ${field} ${JSON.stringify(value)} rejected`, () => { const p = policy(); p.minimum[field] = value; unavailable(p, context(), 'versions'); });
  }
}
for (const build of ['0', '3.1', '2100000001']) test(`Invalid Android build ${build}`, () => {
  const p = policy(); p.minimum.build = build; unavailable(p, context(), 'versions');
});
for (const url of ['http://release.example.test/kurdlove/android', 'javascript:alert(1)', 'file:///app.apk',
  `${URL_FIXTURE}?token=secret`, `${URL_FIXTURE}#fragment`, `${URL_FIXTURE}/other`,
  'https://user:password@release.example.test/kurdlove/android', 'https://evil.example.test/kurdlove/android',
  ` ${URL_FIXTURE}`, 'https://release.example.test\\@evil.example.test/app']) {
  test(`Unknown/unsafe destination ${url}`, () => { const p = policy(); p.updateUrl = url; unavailable(p, context(), 'destination'); });
}
test('Empty build-owned allowlist cannot be supplied by remote policy', () => {
  const c = context(); c.allowedUpdateUrls = []; unavailable(policy(), c, 'destination');
});
test('Exact trusted store query may be used without permitting arbitrary queries', () => {
  const p = policy(); const c = context(); p.updateUrl = 'https://play.google.com/store/apps/details?id=com.kurdlove.app';
  c.allowedUpdateUrls = [p.updateUrl]; assert.equal(evaluate(p, c).status, 'update-required');
});
for (const change of [c => c.nowMs = NaN, c => c.nowMs = 0, c => c.lastAcceptedRevision = -1,
  c => c.scope.platform = 'web', c => c.scope.environment = 'unknown', c => c.installed.build = '',
  c => c.scope.backendOrigin = 'https://fixture.supabase.co/?key=secret', c => c.scope.projectId = '',
  c => c.scope.backendOrigin = Symbol('invalid'),
  c => c.allowedUpdateUrls = ['http://unsafe.test/'], c => c.allowedUpdateUrls = null]) {
  test(`Unproven context rejected (${change})`, () => { const c = context(); change(c); unavailable(policy(), c, 'context'); });
}
function ios() { const p = policy(); const c = context(); p.scope.platform = c.scope.platform = 'ios'; return { p, c }; }
test('iOS dotted builds are compared numerically', () => {
  const { p, c } = ios(); c.installed.build = '3.9'; p.minimum.build = '3.10'; p.latest.build = '3.10.1';
  assert.equal(evaluate(p, c).status, 'update-required');
});
test('iOS equivalent build forms are not a new release', () => {
  const { p, c } = ios(); p.minimum.build = p.latest.build = '3.0.0'; assert.equal(evaluate(p, c).status, 'current');
});
test('iOS new marketing version may start a new build sequence', () => {
  const { p, c } = ios(); p.minimum = p.latest = { version: '1.1.0', build: '1' };
  assert.equal(evaluate(p, c).status, 'update-required');
});
test('iOS marketing versions use numeric ordering', () => {
  const { p, c } = ios(); c.installed.version = '1.10.0'; p.minimum.version = p.latest.version = '1.9.0';
  assert.equal(evaluate(p, c).status, 'current');
});
test('Malformed iOS build cannot create a requirement', () => {
  const { p, c } = ios(); p.latest.build = '3.1.2.4'; unavailable(p, c, 'versions');
});
test('Evaluation preserves input bytes and returns an independent target', () => {
  const p = policy(); const c = context(); const before = JSON.stringify({ p, c }); const result = evaluate(p, c);
  assert.equal(JSON.stringify({ p, c }), before); p.latest.build = '200'; p.updateUrl = 'https://evil.example.test/';
  assert.equal(result.target.build, '5'); assert.equal(result.updateUrl, URL_FIXTURE);
});
test('Policy has no network, persistence, auth, install or OTA dependencies', () => {
  const source = ts.createSourceFile(sourcePath, fs.readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true);
  const imports = source.statements.filter(ts.isImportDeclaration); assert.equal(imports.length, 0);
  assert.doesNotMatch(source.text, /\b(fetch|AsyncStorage|SecureStore|signOut|deleteItem|removeItem|clear|reloadAsync|fetchUpdateAsync)\s*\(/);
  assert.equal(evaluate(policy(), context()).status, 'update-required');
});
test('Android version matrix never returns an equal or lower build as an update', () => {
  for (const installedVersion of ['1.0.0', '1.1.0', '2.0.0']) {
    for (const targetVersion of ['1.0.0', '1.1.0', '2.0.0']) {
      for (let installedBuild = 1; installedBuild <= 7; installedBuild += 1) {
        for (let targetBuild = 1; targetBuild <= 7; targetBuild += 1) {
          const c = context(); const p = policy(); c.installed = { version: installedVersion, build: String(installedBuild) };
          p.minimum = p.latest = { version: targetVersion, build: String(targetBuild) };
          const decision = evaluate(p, c);
          if (decision.status.startsWith('update-')) {
            assert.ok(Number(decision.target.build) > installedBuild);
            assert.ok(targetVersion >= installedVersion);
          }
        }
      }
    }
  }
});

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ task: 'C05/H08', checkedAt: new Date().toISOString(),
    scope: 'Pure native minimum-version evaluator; isolated tests only, not startup acceptance',
    source: sourcePath, sourceSha256: createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),
    testSha256: createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    passed: results.filter(r => r.status === 'PASS').length, total: results.length, results,
    boundaries: { startupExercised: false, networkRequests: false, userStorageAccess: false,
      policyPublished: false, nativeInstallTest: false, rollbackAccepted: false, otaEnabled: false } }, null, 2));
} else {
  for (const result of results) console.log(`${result.status} ${result.name}${result.detail ? `\n${result.detail}` : ''}`);
  console.log(`Native release policy: ${results.filter(r => r.status === 'PASS').length}/${results.length} checks passed.`);
}
if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
