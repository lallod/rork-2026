const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const plugin = require(path.join(app, 'plugins/withGoogleNativeSignIn.cjs'));
const results = [];
const priorId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const fixtureId = '123-fixture.apps.googleusercontent.com';
const podfile = "target 'KurdLove' do\n  config = use_native_modules!(config_command)\nend\n";

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function configure(clientId) {
  if (clientId) process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = clientId;
  else delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const config = structuredClone(JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8')).expo);
  config._internal = { projectRoot: app };
  return plugin(config);
}
function mod(config, platform, name, modResults) {
  assert.equal(typeof config.mods?.[platform]?.[name], 'function', `${platform}.${name} must be registered`);
  return config.mods[platform][name]({ ...config, modResults, modRequest: { projectRoot: app, platform, modName: name, introspect: true } });
}

(async () => {
  try {
    for (const id of [undefined, fixtureId]) {
      const label = id ? 'configured' : 'disabled';
      await test(`${label}: real plugin prepares iOS pods without changing app identity or backup guards`, async () => {
        const config = configure(id);
        const result = await mod(config, 'ios', 'podfile', { contents: podfile, language: 'ruby' });
        for (const pod of ['AppCheckCore', 'GoogleUtilities', 'RecaptchaInterop']) assert.ok(result.modResults.contents.includes(`pod '${pod}', :modular_headers => true`));
        const repeated = await mod(config, 'ios', 'podfile', result.modResults);
        assert.equal(repeated.modResults.contents, result.modResults.contents);
        assert.equal(config.ios.bundleIdentifier, 'com.kurdlove.app');
        assert.equal(config.android.package, 'com.kurdlove.app');
        assert.equal(config.android.allowBackup, false);
        assert.equal(config.ios.infoPlist.RCTAsyncStorageExcludeFromBackup, true);
      });
      await test(`${label}: real plugin preserves app scheme and adds Google callback only with an iOS client`, async () => {
        const config = configure(id), plist = { CFBundleURLTypes: [{ CFBundleURLSchemes: ['kurdlove'] }], RCTAsyncStorageExcludeFromBackup: true };
        const result = await mod(config, 'ios', 'infoPlist', plist);
        const schemes = result.modResults.CFBundleURLTypes.flatMap(entry => entry.CFBundleURLSchemes);
        assert.ok(schemes.includes('kurdlove'));
        assert.equal(schemes.includes('com.googleusercontent.apps.123-fixture'), Boolean(id));
        assert.equal(schemes.filter(scheme => scheme.startsWith('com.googleusercontent.apps.')).length, id ? 1 : 0);
        const repeated = await mod(config, 'ios', 'infoPlist', result.modResults);
        assert.deepEqual(repeated.modResults, result.modResults);
      });
    }
  } finally {
    if (priorId === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    else process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = priorId;
  }
  console.log(JSON.stringify({ suite: 'google-native-plugin', passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, plugin: 'installed official plugin executed in memory', iosCompiled: false, fileWrites: 0, networkRequests: 0, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
})();
