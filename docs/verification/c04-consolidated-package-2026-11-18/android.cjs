'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = file => crypto.createHash('sha256').update(read(file)).digest('hex');
const rel = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: rel(path.resolve(root, file)), sha256: hash(file)});
const bindingFile = 'docs/verification/c04-native-final-reconciliation-2026-11-18/source-candidate.json';
const binding = json(bindingFile);
const sourceApp = path.resolve(root, binding.candidate.directory, 'rork-2026-main/expo');
const installedApp = path.join(root, 'rork-2026-main/expo');
const previous = json('docs/verification/c04-notices147-2026-11-18/candidate.json');
const work = path.join(root, 'tmp/c04-notices148');
const output = path.join(__dirname, 'android');
const notice = 'assets/legal/third_party_notices.json';
const mode = process.argv[2];
assert(['prepare', 'build', 'check', 'sign', 'check-signed'].includes(mode));
assert.equal(hash(binding.candidate.manifest.file), binding.candidate.manifest.sha256);
assert.equal(binding.candidate.commit, '66a8fe67e5dec480d6da10bdccef09c9888d6e6f');
const manifest = json(binding.candidate.manifest.file);
const controls = Object.fromEntries(Object.keys(previous.sourceControls).map(file => {
  const entry = manifest.files.find(item => item.file === 'rork-2026-main/expo/' + file);
  assert(entry, file); assert.equal(hash(path.join(sourceApp, file)), entry.sha256, file);
  return [file, entry.sha256];
}));
assert.deepEqual(Object.keys(controls).filter(file => controls[file] !== previous.sourceControls[file]), [notice]);
const procedures = ['tmp/google-native-app-20261012.cjs', 'tmp/c05-android-local-sign-20261012.cjs',
  'tmp/c05-event-insets-resources-20261012.gradle'].map(evidence);
const save = (name, value) => fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});

async function prepare() {
  assert(!fs.existsSync(work) && !fs.existsSync(output), 'Do not overwrite prior work');
  const lock = json(path.join(sourceApp, 'package-lock.json'));
  const installed = json(path.join(installedApp, 'node_modules/.package-lock.json'));
  for (const [name, item] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert(installed.packages[name], name);
    for (const key of ['version', 'integrity', 'resolved']) assert.equal(installed.packages[name][key], item[key], name);
  }
  fs.mkdirSync(work, {recursive: true}); fs.mkdirSync(output, {recursive: true});
  const inventory = [];
  for (const file of Object.keys(controls)) {
    let bytes = read(path.join(sourceApp, file));
    if (file === 'app.json') {
      const config = JSON.parse(bytes); config.expo.android.versionCode = 148;
      bytes = Buffer.from(JSON.stringify(config, null, 2) + '\n');
    }
    const target = path.join(work, file);
    assert(target.startsWith(work + path.sep));
    fs.mkdirSync(path.dirname(target), {recursive: true}); fs.writeFileSync(target, bytes, {flag: 'wx'});
    inventory.push({file, bytes: bytes.length, sha256: hash(target)});
  }
  fs.symlinkSync(path.join(installedApp, 'node_modules'), path.join(work, 'node_modules'), 'junction');
  const nativeInputs = [];
  function copyNative(directory, destination) {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
      if (['build', '.gradle', '.cxx', '.kotlin'].includes(entry.name)) continue;
      assert(!entry.isSymbolicLink());
      const from = path.join(directory, entry.name), to = path.join(destination, entry.name);
      if (entry.isDirectory()) {fs.mkdirSync(to, {recursive: true}); copyNative(from, to);}
      else {fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); nativeInputs.push({source: rel(from), file: rel(to), sha256: hash(to)});}
    }
  }
  const android = path.join(work, 'android'); fs.mkdirSync(android);
  copyNative(path.join(root, 'tmp/c04-notices147/android'), android);
  const gradleFile = path.join(android, 'app/build.gradle');
  const gradle = read(gradleFile).toString('utf8');
  assert.equal((gradle.match(/versionCode 147/g) || []).length, 1);
  fs.writeFileSync(gradleFile, gradle.replace('versionCode 147', 'versionCode 148'));
  const requireApp = Module.createRequire(path.join(installedApp, 'package.json'));
  const plugin = requireApp('expo-asset/app.plugin').default;
  const config = json(path.join(work, 'app.json')).expo;
  const entry = config.plugins.find(p => Array.isArray(p) && p[0] === 'expo-asset');
  const configured = plugin({...config, _internal: {projectRoot: work}}, entry[1]);
  await configured.mods.android.dangerous({...configured, modResults: {},
    modRequest: {projectRoot: work, platformProjectRoot: android, platform: 'android', modName: 'dangerous', introspect: false}});
  assert.equal(hash(path.join(android, 'app/src/main/assets/third_party_notices.json')), controls[notice]);
  save('candidate', {taskIds: ['B06', 'C04'], at: new Date().toISOString(), candidate: rel(work), sourceCandidate: binding.candidate.commit,
    sourceBinding: evidence(bindingFile), versionCode: 148, sourceCount: inventory.length, sourceControls: controls, inventory,
    productDelta: [notice], candidateOnlyChanges: ['app.json: android.versionCode=148'],
    generatedNativeChanges: ['android/app/build.gradle: versionCode 147 -> 148', 'android/app/src/main/assets/third_party_notices.json'],
    copiedNativeInputs: nativeInputs, procedures, reusedAcceptance: 'docs/verification/c04-notices147-2026-11-18/completion.json',
    installedDependencyLockMatched: true, previousArtifactsPreserved: true, newUserJourneysApproved: []});
  console.log(JSON.stringify({result: 'PREPARED', versionCode: 148, sources: inventory.length, sourceCandidate: binding.candidate.commit}));
}

function run() {
  const meta = json(path.join(output, 'candidate.json'));
  assert.deepEqual(meta.sourceControls, controls);
  for (const item of meta.inventory) assert.equal(hash(path.join(work, item.file)), item.sha256, item.file);
  for (const item of meta.procedures) assert.equal(hash(item.file), item.sha256, item.file);
  const check = mode.startsWith('check');
  const filename = path.join(root, check ? 'docs/verification/c04-notices147-2026-11-18/check-apk.cjs' :
    mode === 'build' ? 'tmp/google-native-app-20261012.cjs' : 'tmp/c05-android-local-sign-20261012.cjs');
  let code = read(filename).toString('utf8');
  const replace = (from, to) => {assert(code.includes(from), 'Procedure marker: ' + from); code = code.replaceAll(from, () => to);};
  if (check) {
    replace('const dir = __dirname;', 'const dir = ' + JSON.stringify(output) + ';');
    replace("const app = path.join(root, 'rork-2026-main/expo');", 'const app = ' + JSON.stringify(sourceApp) + ';');
    replace("path.join(dir, 'read-apk-entries.ps1')", "path.join(root, 'docs/verification/c04-notices147-2026-11-18/read-apk-entries.ps1')");
    replace('c04-notices147', 'c04-notices148');
    // The extraction helper remains the retained, unchanged procedure.
    replace('docs/verification/c04-notices148-2026-11-18/read-apk-entries.ps1', 'docs/verification/c04-notices147-2026-11-18/read-apk-entries.ps1');
    replace('versionCode: 147', 'versionCode: 148');
    process.argv = [process.execPath, filename, mode === 'check' ? 'unsigned' : 'signed'];
  } else if (mode === 'build') {
    replace("const app = path.join(root, 'rork-2026-main/expo');", 'const app = ' + JSON.stringify(sourceApp) + ';');
    replace('tmp/google-native-app-candidate-20261012', rel(work));
    replace('docs/verification/c01-google-native-app-2026-10-12', rel(output));
    replace("':app:assembleRelease', '--no-daemon'", "':app:assembleRelease', '--offline', '--no-daemon'");
    const ids = {WEB: '927812738547-7l6mc5k7dgfiq9bs0rg7j8cm31jaiv60.apps.googleusercontent.com',
      ANDROID: '927812738547-sle30lbvtbsb9lgvn3229f2e90kjds6k.apps.googleusercontent.com',
      IOS: '927812738547-gijus1ohavma5t91k6m86k48qh3begrj.apps.googleusercontent.com'};
    replace("EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'false'", "EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true', EXPO_PUBLIC_APP_RELEASE: 'kurdlove-notices148@2026-11-18', " + Object.entries(ids).map(([p,id]) => `EXPO_PUBLIC_GOOGLE_${p}_CLIENT_ID: '${id}'`).join(', '));
    replace("for (const platform of ['WEB', 'IOS', 'ANDROID']) assert.equal(env[`EXPO_PUBLIC_GOOGLE_${platform}_CLIENT_ID`], undefined);", `for (const [platform,id] of Object.entries(${JSON.stringify(ids)})) assert.equal(env[\`EXPO_PUBLIC_GOOGLE_\${platform}_CLIENT_ID\`], id);`);
    replace('googleEnabled: false', 'googleEnabled: true');
    replace('localBuildOnly: true, cloudBuildStarted: false', 'localBuildOnly: true, offlineGradle: true, cloudBuildStarted: false');
    process.argv = [process.execPath, filename, 'build', '01'];
  } else {
    assert.equal(json(path.join(output, 'artifact-check.json')).result, 'PASS_NOTICE_IN_UNSIGNED_APK');
    const priorApk = json('docs/verification/c04-notices147-2026-11-18/signing.json');
    assert.equal(hash(priorApk.apk), priorApk.sha256);
    replace('docs/verification/c05-android-local-build-2026-10-12', rel(output));
    replace('tmp/c05-event-transition-candidate-20261012/android', rel(work) + '/android');
    replace('tmp/c05-event-transition-local-20261012.apk', 'tmp/c04-notices148-20261118.apk');
    replace("['x86_64']", "['x86_64', 'arm64-v8a']");
    replace("versionCode='16'", "versionCode='148'"); replace('versionCode: 16', 'versionCode: 148');
    replace('candidate16-', 'candidate148-');
    replace("/native-code: 'x86_64'/", "/native-code: 'arm64-v8a' 'x86_64'/");
    replace('tmp/c05-publication-normal-20261011.apk', priorApk.apk);
    replace('41ea4b0ecd1681d930e64abdd5d7b469ae06243b8f76935d339d0f840f09d8b7', priorApk.sha256);
    replace("task: 'C05/H08'", "task: 'B06/C04'");
    process.argv = [process.execPath, filename, '01'];
  }
  const loaded = new Module(filename, module); loaded.filename = filename; loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(code, filename);
}
if (mode === 'prepare') prepare().catch(error => {console.error(error.stack); process.exitCode = 1;});
else run();
