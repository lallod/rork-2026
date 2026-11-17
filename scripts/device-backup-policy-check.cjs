const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const appRequire = createRequire(path.join(app, 'package.json'));
const { compileModsAsync, XML } = appRequire('expo/config-plugins');
const { getPrebuildConfigAsync } = appRequire('@expo/prebuild-config');
const plugin = require('../rork-2026-main/expo/plugins/withPrivateDeviceBackup.cjs');
const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const names = ['kurdlove_backup_rules', 'kurdlove_data_extraction_rules'];
const results = [];
let output;
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function validateSection(section) {
  assert.deepEqual(Object.keys(section), ['exclude'], 'No includes or unexpected backup directives are allowed');
  assert.equal(section.exclude.length, domains.length);
  assert.deepEqual(section.exclude.map(item => item.$.domain).sort(), [...domains].sort());
  for (const item of section.exclude) {
    assert.deepEqual(Object.keys(item), ['$']);
    assert.deepEqual(item.$, { domain: item.$.domain, path: '.' });
  }
}
async function compileFixture(attributes = {}, directory) {
  const projectRoot = directory || await fs.mkdtemp(path.join(output, 'fixture-'));
  const manifestPath = path.join(projectRoot, 'android/app/src/main/AndroidManifest.xml');
  if (!directory) {
    await fs.mkdir(path.dirname(manifestPath), { recursive: true });
    await XML.writeXMLAsync({ path: manifestPath, xml: { manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android', package: 'com.example.fixture' },
      application: [{ $: { 'android:name': '.MainApplication', 'android:label': 'Unchanged fixture', ...attributes },
        'meta-data': [{ $: { 'android:name': 'keep-this-metadata', 'android:value': 'fixture' } }] }],
    } } });
  }
  await compileModsAsync(plugin({ name: 'Fixture', slug: 'fixture', android: { allowBackup: false } }), {
    projectRoot, platforms: ['android'],
  });
  return { projectRoot, manifest: await XML.readXMLAsync({ path: manifestPath }) };
}
async function assertGenerated(fixture) {
  const application = fixture.manifest.manifest.application[0];
  assert.equal(application.$['android:allowBackup'], 'false');
  assert.equal(application.$['android:fullBackupContent'], '@xml/' + names[0]);
  assert.equal(application.$['android:dataExtractionRules'], '@xml/' + names[1]);
  assert.equal(application.$['android:label'], 'Unchanged fixture');
  assert.equal(application['meta-data'][0].$['android:name'], 'keep-this-metadata');
  for (const name of names) {
    assert.equal(await fs.readFile(path.join(fixture.projectRoot, 'android/app/src/main/res/xml', name + '.xml'), 'utf8'),
      await fs.readFile(path.join(app, 'plugins/device-backup', name + '.xml'), 'utf8'));
  }
}
async function main() {
  await fs.mkdir(path.join(root, 'tmp'), { recursive: true });
  output = await fs.mkdtemp(path.join(root, 'tmp/device-backup-policy-'));
  const config = JSON.parse(await fs.readFile(path.join(app, 'app.json'), 'utf8')).expo;
  await test('Android backup and iOS AsyncStorage exclusion are explicit in source config', async () => {
    assert.equal(config.android.allowBackup, false);
    assert.equal(config.ios.infoPlist.RCTAsyncStorageExcludeFromBackup, true);
  });
  await test('App-owned backup rules replace SecureStore defaults and run last', async () => {
    const secure = config.plugins.filter(value => (Array.isArray(value) ? value[0] : value) === 'expo-secure-store');
    assert.equal(secure.length, 1); assert.equal(secure[0][1].configureAndroidBackup, false);
    assert.equal(config.plugins.filter(value => value === './plugins/withPrivateDeviceBackup.cjs').length, 1);
    assert.equal(config.plugins.at(-1), './plugins/withPrivateDeviceBackup.cjs');
  });
  const old = await XML.readXMLAsync({ path: path.join(app, 'plugins/device-backup/' + names[0] + '.xml') });
  const modern = await XML.readXMLAsync({ path: path.join(app, 'plugins/device-backup/' + names[1] + '.xml') });
  await test('Android 11 and older: every supported app data domain is excluded', async () => {
    assert.deepEqual(Object.keys(old), ['full-backup-content']); validateSection(old['full-backup-content']);
  });
  await test('Android 12+: cloud backup excludes every app data domain', async () => {
    assert.deepEqual(Object.keys(modern), ['data-extraction-rules']);
    assert.deepEqual(Object.keys(modern['data-extraction-rules']), ['cloud-backup', 'device-transfer']);
    validateSection(modern['data-extraction-rules']['cloud-backup'][0]);
  });
  await test('Android 12+: device transfer has its own complete exclusion policy', async () => {
    validateSection(modern['data-extraction-rules']['device-transfer'][0]);
  });
  for (const mutation of ['include', 'missing-domain', 'narrow-path', 'duplicate-domain']) await test(`Policy validator rejects ${mutation}`, async () => {
    const section = structuredClone(old['full-backup-content']);
    if (mutation === 'include') section.include = [{ $: { domain: 'file', path: '.' } }];
    if (mutation === 'missing-domain') section.exclude.pop();
    if (mutation === 'narrow-path') section.exclude[0].$.path = 'some-folder';
    if (mutation === 'duplicate-domain') section.exclude[1].$.domain = section.exclude[0].$.domain;
    assert.throws(() => validateSection(section));
  });
  for (const allowBackup of [undefined, true, 'false']) await test(`Plugin rejects non-boolean-disabled backup setting: ${String(allowBackup)}`, async () => {
    assert.throws(() => plugin({ name: 'Fixture', slug: 'fixture', android: { allowBackup } }), /allowBackup=false/);
  });
  await test('Actual Expo mods write and reference both XML resources without changing unrelated metadata', async () => {
    const fixture = await compileFixture({ 'android:allowBackup': 'true' }); await assertGenerated(fixture);
    const extra = path.join(fixture.projectRoot, 'android/app/src/main/res/xml/unrelated.xml');
    await fs.writeFile(extra, '<fixture />');
    await assertGenerated(await compileFixture({}, fixture.projectRoot));
    assert.equal(await fs.readFile(extra, 'utf8'), '<fixture />');
  });
  await test('Prebuild safely replaces the previously generated SecureStore resource references', async () => {
    await assertGenerated(await compileFixture({ 'android:fullBackupContent': '@xml/secure_store_backup_rules',
      'android:dataExtractionRules': '@xml/secure_store_data_extraction_rules' }));
  });
  for (const attribute of ['android:fullBackupContent', 'android:dataExtractionRules']) await test(`Unknown ${attribute} requires review, not silent replacement`, async () => {
    await assert.rejects(compileFixture({ [attribute]: '@xml/unknown_policy' }), /Conflicting device backup policy/);
  });
  await test('A custom native backup agent cannot silently bypass the reviewed policy', async () => {
    await assert.rejects(compileFixture({ 'android:backupAgent': '.UnknownAgent' }), /custom backup agent/);
  });
  await test('Installed iOS AsyncStorage consumes the exclusion key and applies the native backup flag', async () => {
    const source = await fs.readFile(path.join(app, 'node_modules/@react-native-async-storage/async-storage/ios/RNCAsyncStorage.mm'), 'utf8');
    assert.match(source, /objectForInfoDictionaryKey:@"RCTAsyncStorageExcludeFromBackup"/);
    assert.match(source, /forKey:NSURLIsExcludedFromBackupKey/);
  });
  await test('Native module sources survive Git/EAS packaging while generated native folders stay excluded', async () => {
    const ignore = appRequire('ignore');
    const moduleRoot = path.join(app, 'modules/private-device-backup');
    for (const ignoreFile of ['.gitignore', '.easignore']) {
      const rules = ignore().add(await fs.readFile(path.join(app, ignoreFile), 'utf8'));
      for (const file of ['expo-module.config.json', 'ios/PrivateEventCoverBackup.swift', 'ios/PrivateDeviceBackupModule.swift',
        'ios/PrivateDeviceBackupAppDelegateSubscriber.swift', 'ios/KurdLovePrivateDeviceBackup.podspec']) {
        assert.equal(rules.ignores('modules/private-device-backup/' + file), false, ignoreFile + ': ' + file);
        assert.ok((await fs.stat(path.join(moduleRoot, file))).isFile());
      }
      assert.equal(rules.ignores('ios/Generated/Info.plist'), true);
      assert.equal(rules.ignores('android/Generated/AndroidManifest.xml'), true);
    }
  });
  for (const value of [undefined, false, 'true']) await test(`iOS prebuild refuses a missing/weakened AsyncStorage flag: ${String(value)}`, async () => {
    const fixture = plugin({ name: 'Fixture', slug: 'fixture', android: { allowBackup: false },
      ios: { bundleIdentifier: 'com.example.fixture', infoPlist: { RCTAsyncStorageExcludeFromBackup: value } } });
    await assert.rejects(compileModsAsync(fixture, { projectRoot: app, platforms: ['ios'], introspect: true }),
      /RCTAsyncStorageExcludeFromBackup=true/);
  });
  await test('Installed Expo autolinking registers the iOS module and startup subscriber in a generated provider', async () => {
    const packageRoot = path.dirname(appRequire.resolve('expo-modules-autolinking/package.json'));
    const { createAutolinkingOptionsLoader } = require(path.join(packageRoot, 'build/commands/autolinkingOptions.js'));
    const { findModulesAsync } = require(path.join(packageRoot, 'build/autolinking/findModules.js'));
    const { resolveModulesAsync } = require(path.join(packageRoot, 'build/autolinking/resolveModules.js'));
    const { generateModulesProviderAsync } = require(path.join(packageRoot, 'build/platforms/apple/apple.js'));
    const loader = createAutolinkingOptionsLoader({ projectRoot: app });
    const appRoot = await loader.getAppRoot(); assert.equal(path.resolve(appRoot), app);
    const options = await loader.getPlatformOptions('apple');
    const found = await findModulesAsync({ autolinkingOptions: options, appRoot });
    const resolved = await resolveModulesAsync(found, options);
    const matches = resolved.filter(value => value.pods.some(pod => pod.podName === 'KurdLovePrivateDeviceBackup'));
    assert.equal(matches.length, 1);
    const module = matches[0];
    assert.deepEqual(module.modules, [{ name: null, class: 'PrivateDeviceBackupModule' }]);
    assert.deepEqual(module.appDelegateSubscribers, ['PrivateDeviceBackupAppDelegateSubscriber']);
    assert.equal(module.debugOnly, false);
    const targetPath = path.join(output, 'ExpoModulesProvider.swift');
    await generateModulesProviderAsync(resolved, targetPath, null, {
      appRoot, targetPath, watchedDirectories: [], inlineModulesTargets: { targets: [] },
    });
    const provider = await fs.readFile(targetPath, 'utf8');
    assert.match(provider, /import KurdLovePrivateDeviceBackup/);
    assert.match(provider, /PrivateDeviceBackupModule\.self/);
    assert.match(provider, /PrivateDeviceBackupAppDelegateSubscriber\.self/);
    const androidOptions = await loader.getPlatformOptions('android');
    const androidFound = await findModulesAsync({ autolinkingOptions: androidOptions, appRoot });
    assert.ok(!Object.keys(androidFound).includes(module.packageName));
    await fs.writeFile(path.join(output, 'ios-native-module.json'), JSON.stringify(module, null, 2));
  });
  await test('Full app plugin pipeline resolves to reviewed Android manifest and iOS Info.plist', async () => {
    const { exp } = await getPrebuildConfigAsync(app, { platforms: ['android', 'ios'] });
    const final = await compileModsAsync(exp, { projectRoot: app, platforms: ['android', 'ios'], introspect: true });
    const android = final._internal.modResults.android.manifest.manifest.application[0].$;
    const ios = final._internal.modResults.ios.infoPlist;
    assert.equal(android['android:allowBackup'], 'false');
    assert.equal(android['android:fullBackupContent'], '@xml/' + names[0]);
    assert.equal(android['android:dataExtractionRules'], '@xml/' + names[1]);
    assert.equal(android['android:backupAgent'], undefined);
    assert.equal(ios.RCTAsyncStorageExcludeFromBackup, true);
    await fs.writeFile(path.join(output, 'resolved-policy.json'), JSON.stringify({ android: {
      allowBackup: android['android:allowBackup'], fullBackupContent: android['android:fullBackupContent'], dataExtractionRules: android['android:dataExtractionRules'],
    }, ios: { RCTAsyncStorageExcludeFromBackup: ios.RCTAsyncStorageExcludeFromBackup } }, null, 2));
  });
  const report = { total: results.length, passed: results.filter(r => r.status === 'PASS').length, output: path.relative(root, output), results };
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
