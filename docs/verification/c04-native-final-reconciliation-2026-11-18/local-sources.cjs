'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-native-final-reconciliation-2026-11-18';
const base = 'rork-2026-main/expo/node_modules/';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const rules = [
  ['libNitroGoogleSignin.so', 'react-native-nitro-google-signin', 'android/CMakeLists.txt', 'NitroGoogleSignin'],
  ['libNitroModules.so', 'react-native-nitro-modules', 'android/CMakeLists.txt', 'NitroModules'],
  ['libexpo-modules-core.so', 'expo-modules-core', 'android/cmake/main.cmake', 'expo-modules-core'],
  ['libgesturehandler.so', 'react-native-gesture-handler', 'android/src/main/jni/CMakeLists.txt', 'gesturehandler'],
  ['libreanimated.so', 'react-native-reanimated', 'android/CMakeLists.txt', 'reanimated'],
  ['libworklets.so', 'react-native-worklets', 'android/CMakeLists.txt', 'worklets'],
  ['librnscreens.so', 'react-native-screens', 'android/CMakeLists.txt', 'rnscreens'],
  ['libreact_codegen_rnscreens.so', 'react-native-screens', 'android/src/main/jni/CMakeLists.txt', 'rnscreens'],
  ['libreact_codegen_rnsvg.so', 'react-native-svg', 'android/src/main/jni/CMakeLists.txt', 'react_codegen_rnsvg'],
  ['libreact_codegen_safeareacontext.so', 'react-native-safe-area-context', 'android/src/main/jni/CMakeLists.txt', 'safeareacontext'],
];
function main() {
  const output = path.join(__dirname, 'local-sources.json');
  assert.ok(!fs.existsSync(output), 'Do not overwrite retained source evidence');
  const capture = (original) => {
    const resolved = path.resolve(root, original);
    assert.ok(resolved.startsWith(root + path.sep));
    const bytes = fs.readFileSync(resolved), sha256 = hash(bytes);
    const file = `${folder}/sources/${sha256}.txt`;
    fs.writeFileSync(path.join(root, file), bytes);
    return { original, file, sha256, bytes: bytes.length };
  };
  const npm = rules.map(([library, name, file, target]) => {
    const pkg = capture(`${base}${name}/package.json`);
    const meta = JSON.parse(fs.readFileSync(path.join(root, pkg.file)));
    const cmake = capture(`${base}${name}/${file}`);
    const text = fs.readFileSync(path.join(root, cmake.file), 'utf8');
    assert.ok(text.includes(target), `Target ${target}`);
    assert.ok(text.includes('add_library('), `Library recipe ${library}`);
    return { library, name, version: meta.version, target, package: pkg, cmake };
  });
  const buildRoot = 'tmp/b01-location-alerts122-20261106/android';
  const app = [
    capture(`${base}react-native/ReactAndroid/cmake-utils/default-app-setup/CMakeLists.txt`),
    capture(`${base}react-native/ReactAndroid/cmake-utils/ReactNative-application.cmake`),
    capture(`${buildRoot}/app/.cxx/RelWithDebInfo/1q1k1g1k/arm64-v8a/CMakeCache.txt`),
    capture(`${buildRoot}/app/.cxx/RelWithDebInfo/1q1k1g1k/x86_64/CMakeCache.txt`),
    capture(`${buildRoot}/build/generated/autolinking/autolinking.json`),
  ];
  const inventory = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json')));
  const transformed = [];
  for (const [coordinate, library] of [['androidx.datastore:datastore-core-android:1.1.7', 'libdatastore_shared_counter.so'], ['com.squareup.zstd:zstd-kmp-android:0.4.0', 'libzstd-kmp.so']]) {
    const entry = inventory.libraries.find((l) => l.coordinate === coordinate);
    assert.equal(entry.transformedJars.length, 1);
    const dir = path.dirname(path.dirname(entry.transformedJars[0]));
    const files = ['arm64-v8a', 'x86_64'].map((abi) => {
      const original = `${dir.replaceAll('\\', '/')}/jni/${abi}/${library}`;
      const bytes = fs.readFileSync(path.join(root, original));
      return { original, abi, bytes: bytes.length, sha256: hash(bytes) };
    });
    transformed.push({ coordinate, library, files, scope: 'Retained Gradle transformed AAR; not an independent binary rebuild.' });
  }
  fs.writeFileSync(output, JSON.stringify({ taskIds: ['B06', 'C04'], npm, app, transformed }, null, 2) + '\n');
  console.log(JSON.stringify({ npmTargets: npm.length, appInputs: app.length, transformedOwners: transformed.length }));
}
if (require.main === module) main();
module.exports = { rules };
