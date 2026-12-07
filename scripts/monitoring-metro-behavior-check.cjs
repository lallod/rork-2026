const assert = require('node:assert/strict');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/metro.config.js';
const calls = [];
const sentryConfig = { serializer: { sentryDebugIds: true }, transformer: { existing: true } };
const wrapped = { ...sentryConfig, rork: true };
let options;
const result = loadSource(file, {
  globals: { __dirname: path.resolve(__dirname, '../rork-2026-main/expo') },
  imports: {
    './metro-transformer': {},
    './metro-image-size-guard.cjs': {},
    '@sentry/react-native/metro': {
      getSentryExpoConfig(projectRoot, configuration) {
        calls.push('sentry');
        assert.equal(projectRoot, path.resolve(__dirname, '../rork-2026-main/expo'));
        options = configuration;
        return sentryConfig;
      },
    },
    '@rork-ai/toolkit-sdk/metro': {
      withRorkMetro(config) {
        calls.push('rork');
        assert.equal(config, sentryConfig, 'Keep the Sentry serializer in the existing Rork integration');
        return wrapped;
      },
    },
  },
});
assert.deepEqual(calls, ['sentry', 'rork']);
assert.equal(result, wrapped);
assert.equal(options.includeWebReplay, false);
assert.equal(options.enableSourceContextInDevelopment, false);
assert.ok(!Object.hasOwn(options, 'authToken') && !Object.hasOwn(options, 'dsn'));
console.log('Monitoring Metro behavior passed: root, integration order, serializer preservation, no web replay, no source-context middleware, no credentials.');
