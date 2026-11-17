const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const helper = 'apps/web/lib/monitoring/privacy.ts';
const adminPrivacy = fs.existsSync(path.resolve(__dirname, '..', helper)) ? loadSource(helper, { globals: { URL } }) : {};
const files = ['rork-2026-main/expo/lib/monitoring/sentry.ts', 'apps/web/instrumentation-client.ts',
  'apps/web/sentry.server.config.ts', 'apps/web/sentry.edge.config.ts'];
const results = [];
for (const file of files) {
  let config;
  const sentry = { init(value) { config = value; } };
  loadSource(file, {
    globals: { URL, process: { env: {} }, __DEV__: false },
    imports: { '@sentry/react-native': sentry, '@sentry/nextjs': sentry, './lib/monitoring/privacy': adminPrivacy },
  });
  function test(name, run) {
    try { run(); results.push({ file, name, status: 'PASS' }); }
    catch (error) { results.push({ file, name, status: 'FINDING', message: error.message }); }
  }
  test('Relative recovery URL loses its fragment and query', () => {
    const event = config.beforeSend({ request: { method: 'GET', url: '/auth/callback#access_token=fixture-secret' } });
    assert.equal(event.request.url, '/auth/callback');
  });
  test('Credential-bearing errors are scrubbed', () => {
    const event = config.beforeSend({ message: 'Failure for fixture@example.invalid: access_token=fixture-access refresh_token=fixture-refresh',
      exception: { values: [{ value: 'Failed https://fixture.invalid/callback?code=fixture-code#refresh_token=fixture-refresh Bearer fixture-bearer' }] },
      logentry: { message: '{"password":"fixture-password"}', params: ['fixture-private-text'] } });
    const text = JSON.stringify(event);
    for (const secret of ['fixture@example.invalid', 'fixture-access', 'fixture-refresh', 'fixture-code', 'fixture-bearer', 'fixture-password', 'fixture-private-text']) {
      assert.ok(!text.includes(secret), `Sensitive fixture value remains: ${secret}`);
    }
  });
  test('Performance transactions use privacy filtering too', () => {
    assert.equal(typeof config.beforeSendTransaction, 'function');
    const event = config.beforeSendTransaction({ type: 'transaction', transaction: '/auth?code=fixture-code',
      user: { id: 'fixture-id', email: 'fixture@example.invalid' },
      request: { url: 'https://fixture.invalid/auth#access_token=fixture-access', data: 'fixture-body', headers: { cookie: 'fixture-cookie' } },
      extra: { profile: 'fixture-private' },
      spans: [{ description: 'GET https://fixture.invalid/auth?code=fixture-code', data: { 'url.full': 'https://fixture.invalid/auth?token=fixture-access' } }] });
    const text = JSON.stringify(event);
    for (const secret of ['fixture@example.invalid', 'fixture-access', 'fixture-code', 'fixture-body', 'fixture-cookie', 'fixture-private']) {
      assert.ok(!text.includes(secret), `Sensitive fixture value remains: ${secret}`);
    }
    assert.equal(event.user.id, 'fixture-id');
  });
  test('Breadcrumb payloads are not included', () => {
    assert.equal(typeof config.beforeBreadcrumb, 'function');
    const item = config.beforeBreadcrumb({ category: 'http', message: 'fixture-private', data: { token: 'fixture-token' }, level: 'info' });
    assert.equal(item.category, 'http');
    assert.equal(item.message, undefined);
    assert.equal(item.data, undefined);
  });
}
console.log(JSON.stringify({ scope: 'isolated Sentry hooks, no telemetry sent', results }, null, 2));
if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
