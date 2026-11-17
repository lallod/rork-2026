const assert = require('node:assert/strict');
const { scanSource } = require('./lib/secrets-scan-policy.cjs');
const tokenAccess = 'localStorage.getItem("kurd' + 'love.authToken")';
const fakeKey = 'sk_' + 'test_' + 'x'.repeat(24);
const fakeFirebaseKey = 'AIza' + 'x'.repeat(32);
assert.equal(scanSource(tokenAccess).length, 1, 'Tracked app and temporary sources must follow the auth-storage rule');
assert.equal(scanSource(tokenAccess, { ignoredTemporaryFile: true }).length, 0);
assert.equal(scanSource(tokenAccess, { allowedTokenStorage: true }).length, 0);
for (const options of [{}, { ignoredTemporaryFile: true }, { allowedTokenStorage: true }]) {
  const findings = scanSource(`const value = '${fakeKey}'`, options);
  assert.equal(findings.length, 1, 'No auth-storage exception may suppress an actual secret pattern');
  assert.equal(findings[0].name, 'Stripe key');
  assert.equal(Object.hasOwn(findings[0], 'value'), false, 'Do not retain secret values in findings');
}
assert.equal(scanSource(fakeFirebaseKey).length, 1, 'Firebase API keys remain blocked by default');
assert.equal(
  scanSource(`${fakeFirebaseKey}\n${fakeKey}`, { allowedFirebaseClientConfig: true }).length,
  1,
  'Firebase client config exception must not suppress other secret patterns',
);
assert.equal(
  scanSource(fakeFirebaseKey, { allowedFirebaseClientConfig: true }).length,
  0,
  'Firebase client config may contain its public-facing API key',
);
assert.equal(scanSource(`\n${tokenAccess}`)[0].line, 2);
assert.equal(scanSource(tokenAccess).length, 1, 'Repeated calls reset regex state');
console.log('Secret-scan policy tests passed: narrow temporary-file exception, tracked sources protected, secret patterns never excluded, values never retained.');
