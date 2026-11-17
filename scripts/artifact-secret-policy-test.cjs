const assert = require('node:assert/strict');
const { projectSecrets, scanArtifact, expectedArtifactProject } = require('./lib/artifact-secret-policy.cjs');
const projectRef = 'abcdefghijklmnopqrst';
const jwt = (payload) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.fixture`;
const options = { projectRef };
assert.equal(expectedArtifactProject({ EXPO_PUBLIC_SUPABASE_URL: `https://${projectRef}.supabase.co`, SUPABASE_TARGET_PROJECT_REF: 'xxxxxxxxxxxxxxxxxxxx' }), projectRef);
assert.equal(expectedArtifactProject({ ARTIFACT_EXPECTED_PROJECT_REF: 'xxxxxxxxxxxxxxxxxxxx', EXPO_PUBLIC_SUPABASE_URL: `https://${projectRef}.supabase.co` }), 'xxxxxxxxxxxxxxxxxxxx');
assert.throws(() => expectedArtifactProject({ SUPABASE_TARGET_PROJECT_REF: projectRef }), /build target/);
assert.throws(() => expectedArtifactProject({ ARTIFACT_EXPECTED_PROJECT_REF: '' }), /Invalid/);
assert.throws(() => expectedArtifactProject({ EXPO_PUBLIC_SUPABASE_URL: `https://${projectRef}.supabase.co.attacker.test` }), /build target/);
const privateToken = ['sb', 'secret', 'x'.repeat(24)].join('_');
const cases = [
  [JSON.stringify(privateToken), '.js', 'supabase-secret-key'],
  ['"\\x73' + privateToken.slice(1) + '"', '.js', 'supabase-secret-key'],
  [JSON.stringify({ token: privateToken }), '.json', 'supabase-secret-key'],
  [JSON.stringify(jwt({ role: 'service_role', ref: projectRef })), '.js', 'supabase-service-role-jwt'],
  [JSON.stringify(jwt({ role: 'authenticated', sub: 'fixture' })), '.js', 'embedded-session-or-unclassified-jwt'],
  [JSON.stringify(jwt({ role: 'anon', ref: 'xxxxxxxxxxxxxxxxxxxx' })), '.js', 'unexpected-supabase-project'],
  [JSON.stringify(['sk', 'test', 'x'.repeat(24)].join('_')), '.js', 'stripe-secret-key'],
  [JSON.stringify(['-----BEGIN ', 'PRIVATE KEY-----'].join('')), '.js', 'private-key-block'],
  [JSON.stringify('postgres://fixture:fixture@localhost/db'), '.js', 'database-credential-url'],
];
for (const [source, extension, finding] of cases) assert.ok(scanArtifact(source, extension, options).findings.includes(finding), finding);
assert.deepEqual(scanArtifact(JSON.stringify(jwt({ role: 'anon', ref: projectRef })), '.js', options).findings, []);
assert.deepEqual(scanArtifact(JSON.stringify(['pk', 'live', 'x'.repeat(24)].join('_')), '.js', options).findings, []);
assert.equal(scanArtifact(JSON.stringify(`https://${projectRef}.supabase.co`), '.js', options).matchingSupabaseOrigin, true);
assert.equal(scanArtifact('"https://example.invalid"', '.js', options).matchingSupabaseOrigin, false);
assert.throws(() => scanArtifact('function {', '.js', options), /parsed/);
assert.throws(() => scanArtifact('{broken', '.json', options));
const known = 'opaque-fixture-only-value';
assert.deepEqual(projectSecrets({ CLIENT_SECRET: known, EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt({ role: 'anon', ref: projectRef }), JWT_SECRET: '<replace-this-value>' }), [known]);
const result = scanArtifact(JSON.stringify(known), '.js', { ...options, knownSecrets: [known] });
assert.deepEqual(result.findings, ['known-project-secret']);
assert.ok(!JSON.stringify(result).includes(known));
console.log('Artifact secret policy passed: raw/escaped secrets, privileged/session JWTs, wrong projects, known opaque secrets, safe public keys, malformed input and value-free findings.');
