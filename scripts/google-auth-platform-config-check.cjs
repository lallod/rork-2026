const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/auth.tsx';
const names = [
  'GOOGLE_WEB_CLIENT_ID', 'GOOGLE_IOS_CLIENT_ID', 'GOOGLE_ANDROID_CLIENT_ID',
  'GOOGLE_CLIENT_ID', 'IS_GOOGLE_NATIVE_ENABLED', 'IS_GOOGLE_AUTH_CONFIGURED', 'IS_APPLE_AUTH_ENABLED', 'HAS_SOCIAL_SIGN_IN',
];
const declarations = names.map(name => {
  const { node, source } = variableInitializer(file, name);
  return `const ${name} = ${node.getText(source)};`;
}).join('\n');
const code = `${declarations}\nmodule.exports = { clientId: GOOGLE_CLIENT_ID, google: IS_GOOGLE_AUTH_CONFIGURED, social: HAS_SOCIAL_SIGN_IN };`;
const keys = {
  web: 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  ios: 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
  android: 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
};
const results = [];

function config(platform, env, executionEnvironment = 'standalone', supabase = true) {
  return evaluate(code, 'google-platform-config.ts', { globals: {
    process: { env },
    Platform: { OS: platform, select: choices => choices[platform] ?? choices.default },
    Constants: { executionEnvironment },
    ExecutionEnvironment: { StoreClient: 'storeClient' },
    isSupabaseAuthEnabled: () => supabase,
  } });
}

function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

for (let mask = 0; mask < 8; mask += 1) {
  const env = Object.fromEntries(Object.entries(keys).flatMap(([platform, key], index) =>
    mask & (1 << index) ? [[key, `${platform}.apps.googleusercontent.com`]] : []));
  for (const platform of ['web', 'ios', 'android', 'windows']) {
    test(`${platform}: client combination ${mask} cannot borrow another platform's ID`, () => {
      const actual = config(platform, { ...env, EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true' });
      const expected = env[keys[platform]];
      const configured = Boolean(expected && (platform === 'web' || env[keys.web]));
      assert.equal(actual.clientId, expected);
      assert.equal(actual.google, configured);
      assert.equal(actual.social, configured);
    });
  }
}

for (const platform of ['web', 'ios', 'android']) {
  for (const value of ['', '   ', '\t\n']) {
    test(`${platform}: blank ID ${JSON.stringify(value)} stays unavailable`, () => {
      const actual = config(platform, { [keys[platform]]: value });
      assert.equal(actual.clientId, undefined);
      assert.equal(actual.google, false);
      assert.equal(actual.social, false);
    });
  }
  test(`${platform}: surrounding whitespace is normalized`, () => {
    const expected = `${platform}.apps.googleusercontent.com`;
    const actual = config(platform, { [keys.web]: 'web.apps.googleusercontent.com', [keys[platform]]: `  ${expected}\n`, EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true' });
    assert.equal(actual.clientId, expected);
    assert.equal(actual.google, true);
  });
}

for (const platform of ['android', 'ios']) {
  for (const enabled of [undefined, '', 'false', 'TRUE', ' true ']) {
    test(`${platform}: no implicit native activation with flag ${JSON.stringify(enabled)}`, () => {
      const actual = config(platform, { [keys.web]: 'web.apps.googleusercontent.com', [keys[platform]]: 'native.apps.googleusercontent.com', EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: enabled });
      assert.equal(actual.google, false);
    });
  }
  test(`${platform}: Expo Go cannot expose an unavailable native provider`, () => {
    const actual = config(platform, { [keys.web]: 'web.apps.googleusercontent.com', [keys[platform]]: 'native.apps.googleusercontent.com', EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true' }, 'storeClient');
    assert.equal(actual.google, false);
  });
}

for (const platform of ['web', 'ios', 'android', 'windows']) {
  test(`${platform}: Apple availability remains independent of missing Google IDs`, () => {
    const actual = config(platform, { EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED: 'true' });
    assert.equal(actual.google, false);
    assert.equal(actual.social, platform === 'web' || platform === 'ios');
  });
}

test('web: no Google button for an unsupported legacy auth backend', () => {
  assert.equal(config('web', { [keys.web]: 'web.apps.googleusercontent.com' }, 'standalone', false).google, false);
});

const eas = JSON.parse(fs.readFileSync('rork-2026-main/expo/eas.json', 'utf8'));
const previewEnv = eas.build.preview.env;
const testedClientHashes = {
  web: '2b7e0fbd4a9825569da9a7b3ab54695fb2ef09f9c325f16c360f4135cbc2f171',
  android: 'f2a3a4b980c674aec3804010ea142d31f9aa3886c22b1e816201acc2c6831f88',
  ios: 'f66c74435cc3731568c40642f8b93cce6993558ccdb0da404dc1ea9ee0edb85a',
};

test('preview: explicit staging, QA and payment boundaries stay intact', () => {
  assert.equal(eas.build.preview.environment, 'preview');
  assert.equal(eas.build.preview.distribution, 'internal');
  assert.equal(previewEnv.EXPO_PUBLIC_SUPABASE_URL, 'https://jajzwkfwuoxkvisvznet.supabase.co');
  assert.equal(previewEnv.EXPO_PUBLIC_LAUNCH_QA_MODE, 'true');
  assert.equal(previewEnv.EXPO_PUBLIC_PAYMENTS_ENABLED, 'false');
  assert.equal(previewEnv.SENTRY_DISABLE_AUTO_UPLOAD, 'true');
});

for (const platform of ['web', 'android', 'ios']) {
  test(`preview ${platform}: uses the existing Android146-recipe client identity`, () => {
    const value = previewEnv[keys[platform]];
    assert.equal(createHash('sha256').update(value).digest('hex'), testedClientHashes[platform]);
    assert.equal(config(platform, previewEnv).google, true);
  });
}

test('preview: removing native activation or the Android client hides Google', () => {
  assert.equal(config('android', { ...previewEnv, EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: undefined }).google, false);
  assert.equal(config('android', { ...previewEnv, [keys.android]: undefined }).google, false);
  assert.equal(config('android', { ...previewEnv, [keys.web]: undefined }).google, false);
});

test('preview: Expo Go remains unavailable despite the configured native IDs', () => {
  assert.equal(config('android', previewEnv, 'storeClient').google, false);
  assert.equal(config('ios', previewEnv, 'storeClient').google, false);
});

test('preview: release identity cannot impersonate the previously tested APK', () => {
  assert.match(previewEnv.EXPO_PUBLIC_APP_RELEASE, /^kurdlove-preview-c04@\d{4}-\d{2}-\d{2}$/u);
  assert.notEqual(previewEnv.EXPO_PUBLIC_APP_RELEASE, 'kurdlove-feed-startup146@2026-11-17');
});

test('production: preview Google activation and release label do not leak across profiles', () => {
  const env = eas.build.production.env;
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, 'https://eauapgyhgzzasibwfxpp.supabase.co');
  assert.equal(env.EXPO_PUBLIC_LAUNCH_QA_MODE, 'false');
  assert.equal(env.EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED, undefined);
  assert.equal(env.EXPO_PUBLIC_APP_RELEASE, undefined);
  for (const key of Object.values(keys)) assert.equal(env[key], undefined);
});

console.log(JSON.stringify({
  suite: 'google-auth-platform-config',
  source: file,
  passed: results.filter(result => result.status === 'PASS').length,
  failed: results.filter(result => result.status === 'FAIL').length,
  networkRequests: 0,
  results,
}, null, 2));
if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
