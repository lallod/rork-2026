const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyExport } = require('./admin-pages-export.cjs');
const { writeHeaders } = require('./lib/admin-pages-headers.cjs');
const { inlineScriptHashes, createHeaders, verifyHeaders } = require('./lib/admin-pages-headers.cjs');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const parent = path.join(root, 'tmp');
fs.mkdirSync(parent, { recursive: true });
const directory = fs.mkdtempSync(path.join(parent, 'admin-pages-export-check-'));
const project = 'abcdefghijklmnopqrst';
const env = { NEXT_PUBLIC_SUPABASE_URL: `https://${project}.supabase.co` };
const jwt = payload => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.fixture`;
let checks = 0;
try {
  fs.mkdirSync(path.join(directory, 'admin'));
  fs.mkdirSync(path.join(directory, '_next', 'static'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'admin', 'index.html'), '<h1>KurdLove Admin Dashboard</h1><form class="admin-login-card"></form>');
  fs.writeFileSync(path.join(directory, 'index.html'), '<a href="/admin">Admin</a>');
  writeHeaders(directory, env);
  const script = path.join(directory, '_next', 'static', 'app.js');
  const safe = `const url=${JSON.stringify(env.NEXT_PUBLIC_SUPABASE_URL)};const key=${JSON.stringify(jwt({ role: 'anon', ref: project }))};`;
  const verify = extra => { fs.writeFileSync(script, safe + extra); return verifyExport(directory, env); };
  assert.equal(verify('const help="Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY; service_role; PRIVATE KEY";').matchingProject, true); checks++;
  for (const [value, finding] of [
    [jwt({ role: 'service_role', ref: project }), 'supabase-service-role-jwt'],
    [jwt({ role: 'authenticated', sub: 'fixture' }), 'embedded-session-or-unclassified-jwt'],
    [jwt({ role: 'anon', ref: 'xxxxxxxxxxxxxxxxxxxx' }), 'unexpected-supabase-project'],
    ['sb_secret_' + 'x'.repeat(24), 'supabase-secret-key'],
    ['postgres://fixture:fixture@localhost/db', 'database-credential-url'],
    ['-----BEGIN ' + 'PRIVATE KEY-----', 'private-key-block'],
  ]) {
    assert.throws(() => verify(`const bad=${JSON.stringify(value)};`), error => error.message.includes(finding) && !error.message.includes(value)); checks++;
  }
  assert.throws(() => verify('function {'), /parsed/); checks++;
  fs.writeFileSync(script, 'const label="Missing SUPABASE_SERVICE_ROLE_KEY";');
  assert.throws(() => verifyExport(directory, env), /expected Supabase project/); checks++;
  fs.writeFileSync(script, safe + 'const value="opaque-fixture-secret";');
  assert.throws(() => verifyExport(directory, env, ['opaque-fixture-secret']), /known-project-secret/); checks++;
  fs.writeFileSync(script, safe);
  fs.writeFileSync(path.join(directory, '_headers'), '/*\n X-Test: sb_secret_' + 'y'.repeat(24));
  assert.throws(() => verifyExport(directory, env), /supabase-secret-key/); checks++;
  assert.throws(() => verifyExport(directory, { NEXT_PUBLIC_SUPABASE_URL: 'https://wrong.invalid' }), /build target/); checks++;
  writeHeaders(directory, env);
  const html = path.join(directory, 'admin', 'index.html');
  const original = fs.readFileSync(html, 'utf8');
  const code = 'self.__next_f.push([1,"a&b"]);\n';
  const expected = `'sha256-${createHash('sha256').update(code).digest('base64')}'`;
  assert.deepEqual(inlineScriptHashes(`<script>${code}</script><script>${code}</script><script src="/_next/app.js"></script>`), [expected]); checks++;
  assert.deepEqual(inlineScriptHashes(`<script>${code.replace('\n', '\r\n')}</script>`), [expected]); checks++;
  for (const unsafe of ['<div onclick="alert(1)">', '<a href="javascript:alert(1)">', '<script src="//foreign.example/script.js"></script>', '<script src="https://foreign.example/script.js"></script>']) {
    assert.throws(() => inlineScriptHashes(unsafe), /inline handler|same-origin/);
  }
  checks++;
  fs.writeFileSync(html, original + `<script>${code}</script>`);
  assert.throws(() => verifyHeaders(directory, env), /stale/); checks++;
  const policy = writeHeaders(directory, env);
  assert.equal(verifyExport(directory, env).securityHeaders.rules, 7);
  const adminRule = policy.rules.find(rule => rule.path === '/admin/');
  assert.ok(adminRule.headers['Content-Security-Policy'].includes(expected));
  assert.match(adminRule.headers['Content-Security-Policy'], /default-src 'none'/);
  assert.doesNotMatch(adminRule.headers['Content-Security-Policy'].split(';').map(d => d.trim()).find(d => d.startsWith('script-src ')), /unsafe-inline|unsafe-eval|https:/);
  assert.match(adminRule.headers['Content-Security-Policy'], /worker-src 'self'/);
  assert.deepEqual(policy.connectSources, ["'self'", env.NEXT_PUBLIC_SUPABASE_URL, `wss://${project}.supabase.co`]); checks++;
  for (const alias of ['/', '/index.html', '/admin', '/admin/', '/admin/index.html']) {
    assert.ok(policy.routes.some(item => item.route === alias));
  }
  assert.equal(policy.rules[0].headers['X-Frame-Options'], 'DENY');
  assert.equal(policy.rules[0].headers['Referrer-Policy'], 'no-referrer');
  assert.equal(policy.rules[0].headers['Strict-Transport-Security'], 'max-age=31536000');
  assert.equal(policy.rules.find(rule => rule.path === '/admin/*').headers['Cache-Control'], 'no-store'); checks++;
  const sentry = createHeaders(directory, { ...env, NEXT_PUBLIC_SENTRY_DSN: 'https://public-key@o123.ingest.sentry.io/45' });
  assert.ok(sentry.connectSources.includes('https://o123.ingest.sentry.io'));
  assert.ok(!sentry.content.includes('public-key'));
  assert.throws(() => createHeaders(directory, { ...env, NEXT_PUBLIC_SENTRY_DSN: 'http://o123.ingest.sentry.io/45' }), /HTTPS/); checks++;
  fs.writeFileSync(html, original + Array.from({ length: 40 }, (_, i) => `<script>self.test=${i};</script>`).join(''));
  assert.throws(() => createHeaders(directory, env), /line limit/); checks++;
  fs.writeFileSync(html, original);
  for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(directory, `extra-${i}.html`), '<h1>fixture</h1>');
  assert.throws(() => createHeaders(directory, env), /rule limit/); checks++;
  console.log(`Admin Pages export checks passed: ${checks}; artifact secrets/targets, exact CSP script hashes, route coverage, stale headers and provider limits checked.`);
} finally {
  if (path.dirname(directory) !== parent || !path.basename(directory).startsWith('admin-pages-export-check-')) throw new Error('Unsafe fixture cleanup');
  fs.rmSync(directory, { recursive: true, force: true });
}
