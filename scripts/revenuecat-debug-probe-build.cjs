const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const candidate = path.join(root, 'tmp/h07-debug-probe-20261019');
const evidence = path.join(root, 'docs/verification/h07-debug-build-2026-10-19');
const sdk = path.join(root, 'tmp/c05-android-runtime-20261010/sdk');
const javaHome = path.join(root, 'tmp/c05-storage-process-jdk/jdk-17.0.20.1+1');
const fixture = path.join(__dirname, 'fixtures/revenuecat-test-store');
const mode = process.argv[2];
const slash = value => value.replaceAll('\\', '/');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const saveJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const resolve = id => require.resolve(id, { paths: [app] });
const version = id => JSON.parse(fs.readFileSync(resolve(`${id}/package.json`))).version;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/SENTRY|SUPABASE|EXPO_|APP_ENV|APP_RELEASE|TOKEN|SECRET|API_KEY|PASSWORD|CREDENTIAL|GRADLE|ANDROID|JAVA_HOME/i.test(key)));
Object.assign(env, {
  EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', NODE_ENV: 'production',
  SENTRY_DISABLE_AUTO_UPLOAD: 'true', JAVA_HOME: javaHome,
  ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, GRADLE_USER_HOME: path.join(root, 'tmp/g'),
  CMAKE_BUILD_PARALLEL_LEVEL: '2',
});

function run(command, args, name, cwd = candidate, timeout = 45 * 60 * 1000) {
  fs.mkdirSync(evidence, { recursive: true });
  const log = fs.openSync(path.join(evidence, `${name}.log`), 'w');
  const started = Date.now();
  console.log(`START ${name}`);
  let result;
  try { result = spawnSync(command, args, { cwd, env, windowsHide: true, stdio: ['ignore', log, log], timeout }); }
  finally { fs.closeSync(log); }
  console.log(`END ${name}: ${result.status}; ${Math.round((Date.now() - started) / 1000)}s`);
  if (result.error || result.status !== 0) throw result.error || new Error(`${name} failed; inspect its log`);
}

if (mode === 'prepare') {
  if (fs.existsSync(candidate)) throw new Error('Candidate already exists; do not overwrite');
  fs.mkdirSync(candidate, { recursive: true });
  for (const file of ['index.tsx', 'probe.ts']) fs.copyFileSync(path.join(fixture, file), path.join(candidate, file));
  fs.symlinkSync(path.join(app, 'node_modules'), path.join(candidate, 'node_modules'), 'junction');
  const allowed = ['expo', 'react', 'react-native', 'expo-application', 'expo-asset', 'expo-constants', 'expo-font', 'react-native-purchases'];
  const original = JSON.parse(fs.readFileSync(path.join(app, 'package.json')));
  saveJson(path.join(candidate, 'package.json'), {
    name: 'kurdlove-h07-test-store-probe', version: '1.0.0', private: true, main: 'index.tsx',
    dependencies: Object.fromEntries(allowed.map(name => [name, version(name)])),
    expo: { autolinking: { exclude: Object.keys(original.dependencies).filter(name => !allowed.includes(name)) } },
  });
  saveJson(path.join(candidate, 'app.json'), { expo: {
    name: 'KurdLove Payment Test', slug: 'kurdlove-h07-probe', version: '1.0.0', platforms: ['android'],
    android: { package: 'com.kurdlove.h07test', versionCode: 1, allowBackup: false,
      blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.VIBRATE'],
    },
  } });
  saveJson(path.join(candidate, 'tsconfig.json'), { extends: 'expo/tsconfig.base', compilerOptions: { strict: true, noEmit: true }, include: ['*.ts', '*.tsx'] });
  fs.writeFileSync(path.join(candidate, 'babel.config.js'), "module.exports = { presets: ['babel-preset-expo'] };\n");
  fs.writeFileSync(path.join(candidate, 'metro.config.js'), "const { getDefaultConfig } = require('expo/metro-config');\nmodule.exports = getDefaultConfig(__dirname);\n");
  run(process.execPath, [resolve('typescript/bin/tsc'), '--project', 'tsconfig.json'], 'typecheck');
  run(process.execPath, [resolve('expo/bin/cli'), 'prebuild', '--no-install', '--platform', 'android', '--skip-dependency-update', 'react,react-native,expo'], 'prebuild');
  const gradleFile = path.join(candidate, 'android/app/build.gradle');
  let gradle = fs.readFileSync(gradleFile, 'utf8');
  if (!gradle.includes('react {') || /sentry|google-services/i.test(gradle)) throw new Error('Unexpected Gradle template');
  gradle = gradle.replace('react {', 'react {\n    debuggableVariants = []');
  gradle += '\nandroidComponents {\n    beforeVariants(selector().withBuildType("release")) { variant -> variant.enable = false }\n}\n';
  fs.writeFileSync(gradleFile, gradle);
  const mainFile = path.join(candidate, 'android/app/src/main/java/com/kurdlove/h07test/MainApplication.kt');
  let main = fs.readFileSync(mainFile, 'utf8');
  if (!main.includes('context = applicationContext,')) throw new Error('Unexpected MainApplication template');
  main = main.replace('context = applicationContext,', 'context = applicationContext,\n        useDevSupport = false,');
  fs.writeFileSync(mainFile, main);
  fs.writeFileSync(path.join(candidate, 'android/app/src/debug/AndroidManifest.xml'),
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">\n'
    + '  <application android:usesCleartextTraffic="false" tools:replace="android:usesCleartextTraffic" />\n</manifest>\n');
  fs.writeFileSync(path.join(candidate, 'android/local.properties'), `sdk.dir=${slash(sdk)}\n`);
  saveJson(path.join(evidence, 'preparation.json'), {
    taskId: 'H07', purpose: 'Isolated native SDK probe, not the member app', package: 'com.kurdlove.h07test',
    sdkVersion: version('react-native-purchases'), variant: 'debug', releaseVariantDisabled: true,
    offlineBundle: true, metroDevSupport: false, embeddedProviderKey: false,
    backend: false, memberLogin: false, installed: false, published: false,
    fixtureHashes: Object.fromEntries(['index.tsx', 'probe.ts'].map(file => [file, hash(path.join(fixture, file))])),
  });
} else if (mode === 'build') {
  if (!fs.existsSync(path.join(evidence, 'preparation.json'))) throw new Error('Prepare first');
  run(path.join(javaHome, 'bin/java.exe'), [
    '-Dorg.gradle.appname=gradlew', '-classpath', path.join(candidate, 'android/gradle/wrapper/gradle-wrapper.jar'),
    'org.gradle.wrapper.GradleWrapperMain', ':app:assembleDebug', '--no-daemon', '--no-parallel', '--console=plain', '--max-workers=2',
    '--init-script', path.join(root, 'tmp/c05-event-insets-resources-20261012.gradle'),
    '-PreactNativeArchitectures=x86_64,arm64-v8a', '-Pandroid.cmakeVersion=3.30.5',
    '-Pkotlin.compiler.execution.strategy=in-process',
    '-Dorg.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -XX:ActiveProcessorCount=4 -Dfile.encoding=UTF-8',
  ], 'assemble-debug', path.join(candidate, 'android'));
} else if (mode === 'inspect') {
  const apk = path.join(candidate, 'android/app/build/outputs/apk/debug/app-debug.apk');
  const aapt = path.join(sdk, 'build-tools/36.0.0/aapt2.exe');
  run(aapt, ['dump', 'badging', apk], 'apk-badging');
  run(aapt, ['dump', 'xmltree', apk, '--file', 'AndroidManifest.xml'], 'apk-manifest');
  const badging = fs.readFileSync(path.join(evidence, 'apk-badging.log'), 'utf8');
  const manifest = fs.readFileSync(path.join(evidence, 'apk-manifest.log'), 'utf8');
  if (!badging.includes("package: name='com.kurdlove.h07test'") || !badging.includes('application-debuggable')) throw new Error('Not an isolated debug artifact');
  if (!/android:debuggable[^\n]*(?:0xffffffff|true)/.test(manifest)) throw new Error('Manifest debug flag missing');
  if (!/android:allowBackup[^\n]*(?:0x0|false)/.test(manifest)) throw new Error('Backup protection missing');
  if (!/android:usesCleartextTraffic[^\n]*(?:0x0|false)/.test(manifest)) throw new Error('Cleartext protection missing');
  if (/android\.permission\.(READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|SYSTEM_ALERT_WINDOW|VIBRATE)/.test(badging)) throw new Error('Unnecessary permission');
  run('powershell.exe', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip = [System.IO.Compression.ZipFile]::OpenRead('${apk.replaceAll("'", "''")}'); try { $zip.GetEntry('assets/index.android.bundle').Length } finally { $zip.Dispose() }`,
  ], 'bundle-length');
  const bundleBytes = Number(fs.readFileSync(path.join(evidence, 'bundle-length.log'), 'utf8').trim());
  if (!Number.isFinite(bundleBytes) || bundleBytes < 10000) throw new Error('Offline JS bundle missing');
  const source = fs.readFileSync(path.join(candidate, 'index.tsx'), 'utf8');
  if (/supabase|fetch\(|process\.env|dangerousSettings/i.test(source)) throw new Error('Unexpected integration');
  const prepared = JSON.parse(fs.readFileSync(path.join(evidence, 'preparation.json')));
  for (const [file, expected] of Object.entries(prepared.fixtureHashes)) {
    if (hash(path.join(candidate, file)) !== expected || hash(path.join(fixture, file)) !== expected) throw new Error(`Fixture changed after preparation: ${file}`);
  }
  const packageList = fs.readFileSync(path.join(candidate, 'android/app/build/generated/autolinking/src/main/java/com/facebook/react/PackageList.java'), 'utf8');
  if (!packageList.includes('new com.revenuecat.purchases.react.RNPurchasesPackage()') || /sentry|google|maps|notifications/i.test(packageList)) throw new Error('Unexpected native package list');
  const sourceMap = JSON.parse(fs.readFileSync(path.join(candidate, 'android/app/build/intermediates/sourcemaps/react/debug/index.android.bundle.packager.map')));
  if (sourceMap.sources.some(file => /rork-2026-main[\\/]expo[\\/](app|lib|contexts|components)[\\/]/.test(file))) throw new Error('Member app module bundled');
  if (sourceMap.sourcesContent.some(value => /\btest_[A-Za-z0-9]{20,}\b/.test(value || ''))) throw new Error('Embedded Test Store key');
  if (!badging.includes("'arm64-v8a'") || !badging.includes("'x86_64'")) throw new Error('Architecture missing');
  const previous = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/h07-test-store-2026-10-19/preflight.json')));
  for (const [file, expected] of Object.entries(previous.sourceControls)) {
    if (hash(path.join(root, file)) !== expected) throw new Error(`Protected source changed: ${file}`);
  }
  if (hash(path.join(root, previous.apkInspection.file)) !== previous.apkInspection.sha256) throw new Error('Existing member APK changed');
  if (fs.existsSync(path.join(candidate, 'android/app/build/outputs/apk/release'))) throw new Error('Release output found');
  const destination = path.join(root, 'tmp/h07-test-store-debug-20261019.apk');
  fs.copyFileSync(apk, destination);
  saveJson(path.join(evidence, 'artifact.json'), {
    taskId: 'H07', apk: 'tmp/h07-test-store-debug-20261019.apk', sha256: hash(apk), bytes: fs.statSync(apk).size,
    applicationId: 'com.kurdlove.h07test', versionCode: 1, androidDebuggable: true, allowBackup: false, cleartextTraffic: false,
    architectures: ['x86_64', 'arm64-v8a'], embeddedBundleBytes: bundleBytes,
    providerKeyEmbedded: false, releaseVariantDisabled: true, sdkVersion: version('react-native-purchases'),
    nativePurchasesBridgeLinked: true, fixtureHashes: prepared.fixtureHashes,
    bundledModules: sourceMap.sources.length, memberAppModulesBundled: false,
    protectedSourceHashesUnchanged: previous.sourceControls, existingMemberApkUnchanged: true,
    staticTests: 12, typecheckPassed: true, nativeBuildPassed: true,
    installed: false, launched: false, sdkNetworkTested: false, purchaseTested: false, restoreTested: false,
    memberAppChanged: false, backendChanged: false, providerSettingsChanged: false, published: false,
    acceptance: 'Packaging only; H07 runtime, real store, server and T17 remain open.',
  });
  console.log('Verified isolated debug APK with offline bundle; no install or provider call.');
} else {
  throw new Error('Use prepare, build or inspect');
}
