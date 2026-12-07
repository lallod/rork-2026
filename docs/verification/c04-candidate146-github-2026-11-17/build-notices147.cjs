'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const priorWork = path.join(root, 'tmp/b01-location-alerts122-20261106');
const work = path.join(root, 'tmp/c04-notices147');
const folder = 'c04-notices147-2026-11-18';
const output = path.join(root, 'docs/verification', folder);
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = file => crypto.createHash('sha256').update(read(file)).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const record = file => ({ file: relative(file), sha256: hash(file) });
const save = (name, value) => fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const previous = json('docs/verification/b01-feed-startup146-build-2026-11-17/candidate.json');
const acceptance = json(path.join(__dirname, 'distribution-notice-local-check.json'));
const notices = 'assets/legal/third_party_notices.json';
const mode = process.argv[2];
assert(['prepare', 'build', 'sign'].includes(mode));
assert.equal(previous.versionCode, 146);
assert.equal(previous.inventory.length, 517);
assert.equal(acceptance.summary.passed, 12);
assert.equal(acceptance.summary.failed, 0);
for (const item of acceptance.artifacts.filter(item => !item.file.startsWith('tmp/'))) assert.equal(hash(item.file), item.sha256);
const priorApk = json('docs/verification/b01-feed-startup146-build-2026-11-17/signing.json');
assert.equal(hash(priorApk.apk), priorApk.sha256);
const sourceControls = Object.fromEntries(Object.keys(previous.sourceControls).map(file => [file, hash(path.join(app, file))]));
assert.deepEqual(Object.keys(sourceControls).filter(file => sourceControls[file] !== previous.sourceControls[file]), ['app.json', 'eas.json']);
const frozenSource = path.join(root, 'tmp/c04-reviewed-candidate-20261117/source/rork-2026-main/expo');
assert.equal(sourceControls['eas.json'], hash(path.join(frozenSource, 'eas.json')), 'Retain the reviewed EAS configuration');
sourceControls[notices] = hash(path.join(app, notices));
const procedures = ['tmp/google-native-app-20261012.cjs', 'tmp/c05-android-local-sign-20261012.cjs',
  'tmp/c05-event-insets-resources-20261012.gradle'].map(file => record(path.join(root, file)));

async function prepare() {
  assert(!fs.existsSync(work) && !fs.existsSync(output), 'Never replace an earlier candidate or receipt');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  const inventory = [];
  for (const file of [...Object.keys(previous.sourceControls), notices]) {
    let bytes = read(path.join(app, file));
    if (file === 'app.json') {
      const config = JSON.parse(bytes);
      config.expo.android.versionCode = 147;
      bytes = Buffer.from(JSON.stringify(config, null, 2) + '\n');
    }
    const target = path.join(work, file);
    assert(target.startsWith(work + path.sep));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
    inventory.push({ file, bytes: bytes.length, sha256: hash(target) });
  }
  fs.symlinkSync(path.join(app, 'node_modules'), path.join(work, 'node_modules'), 'junction');
  const nativeInputs = [];
  function copyGenerated(directory, destination) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (['build', '.gradle', '.cxx', '.kotlin'].includes(entry.name)) continue;
      const source = path.join(directory, entry.name);
      const target = path.join(destination, entry.name);
      assert(!entry.isSymbolicLink(), 'Generated Android inputs must not link elsewhere');
      if (entry.isDirectory()) { fs.mkdirSync(target, { recursive: true }); copyGenerated(source, target); }
      else if (entry.isFile()) {
        fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
        nativeInputs.push({ source: relative(source), file: relative(target), sha256: hash(target) });
      }
    }
  }
  const android = path.join(work, 'android');
  fs.mkdirSync(android);
  copyGenerated(path.join(priorWork, 'android'), android);
  const gradleFile = path.join(android, 'app/build.gradle');
  const gradle = read(gradleFile).toString('utf8');
  assert.equal((gradle.match(/versionCode 146/g) || []).length, 1);
  fs.writeFileSync(gradleFile, gradle.replace('versionCode 146', 'versionCode 147'));
  const requireApp = Module.createRequire(path.join(app, 'package.json'));
  const plugin = requireApp('expo-asset/app.plugin').default;
  const config = json(path.join(work, 'app.json')).expo;
  const entry = config.plugins.find(p => Array.isArray(p) && p[0] === 'expo-asset');
  const configured = plugin({ ...config, _internal: { projectRoot: work } }, entry[1]);
  await configured.mods.android.dangerous({ ...configured, modResults: {},
    modRequest: { projectRoot: work, platformProjectRoot: android, platform: 'android', modName: 'dangerous', introspect: false } });
  assert.equal(hash(path.join(android, 'app/src/main/assets/third_party_notices.json')), sourceControls[notices]);
  const candidate = { taskIds: ['B06', 'C04'], at: new Date().toISOString(), candidate: relative(work), versionCode: 147,
    priorAndroidVersion: 146, sourceCount: inventory.length, inventory, sourceControls,
    sourceCandidateBase: '26ae97ca3f47752759bc33b620943f3f5f607575',
    sourceCandidateBaseEvidence: 'docs/verification/c04-candidate146-github-2026-11-17/reviewed-candidate-completion.json',
    productDelta: ['app.json: existing expo-asset configuration', notices],
    reusedConfiguration: ['eas.json: already included in the frozen reviewed candidate; not a new change'],
    candidateOnlyChanges: ['app.json: android.versionCode=147'],
    generatedNativeChanges: ['android/app/build.gradle: versionCode 146 -> 147', 'android/app/src/main/assets/third_party_notices.json'],
    copiedNativeInputs: nativeInputs, procedures,
    reusedAcceptance: 'docs/verification/c04-candidate146-github-2026-11-17/distribution-notice-local-check.json',
    oldCandidateAndApkPreserved: true, noNewGitCandidate: true, noPublication: true };
  candidate.sourceCandidateBase = json(path.join(__dirname, 'reviewed-candidate-completion.json')).candidate.commit;
  save('candidate', candidate);
  save('preflight', { at: candidate.at, result: 'SEPARATE_NATIVE_NOTICE_BUILD_PREPARED', versionCode: 147,
    controlledSources: inventory.length, previousSourcesReused: 515, reviewedEasConfigurationReused: true, noticesSha256: sourceControls[notices],
    previousBuildDirectoryChanged: false, previousSignedApkChanged: false, dependencyInstall: false, providerMutation: false,
    prebuildMethod: 'Copy existing generated Android source inputs without build/cache output; apply only version number and official notice asset mod.' });
  console.log(JSON.stringify({ result: 'PREPARED', versionCode: 147, controlledSources: inventory.length, previousBuildPreserved: true }));
}

function runExistingProcedure() {
  const meta = json(path.join(output, 'candidate.json'));
  assert.deepEqual(meta.sourceControls, sourceControls);
  for (const item of meta.inventory) assert.equal(hash(path.join(work, item.file)), item.sha256, item.file);
  for (const item of meta.procedures) assert.equal(hash(item.file), item.sha256, item.file);
  const filename = path.join(root, mode === 'build' ? 'tmp/google-native-app-20261012.cjs' : 'tmp/c05-android-local-sign-20261012.cjs');
  let source = read(filename).toString('utf8');
  const replace = (from, to) => { assert(source.includes(from), 'Existing procedure marker: ' + from); source = source.replaceAll(from, () => to); };
  if (mode === 'build') {
    replace('tmp/google-native-app-candidate-20261012', relative(work));
    replace('docs/verification/c01-google-native-app-2026-10-12', 'docs/verification/' + folder);
    replace("':app:assembleRelease', '--no-daemon'", "':app:assembleRelease', '--offline', '--no-daemon'");
    // Reuse the previously accepted public Google client bindings; no account/configuration mutation.
    const ids = { WEB: '927812738547-7l6mc5k7dgfiq9bs0rg7j8cm31jaiv60.apps.googleusercontent.com',
      ANDROID: '927812738547-sle30lbvtbsb9lgvn3229f2e90kjds6k.apps.googleusercontent.com',
      IOS: '927812738547-gijus1ohavma5t91k6m86k48qh3begrj.apps.googleusercontent.com' };
    replace("EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'false'", "EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED: 'true', EXPO_PUBLIC_APP_RELEASE: 'kurdlove-notices147@2026-11-18', " + Object.entries(ids).map(([p,id]) => `EXPO_PUBLIC_GOOGLE_${p}_CLIENT_ID: '${id}'`).join(', '));
    replace("for (const platform of ['WEB', 'IOS', 'ANDROID']) assert.equal(env[`EXPO_PUBLIC_GOOGLE_${platform}_CLIENT_ID`], undefined);", `for (const [platform,id] of Object.entries(${JSON.stringify(ids)})) assert.equal(env[\`EXPO_PUBLIC_GOOGLE_\${platform}_CLIENT_ID\`], id);`);
    replace('googleEnabled: false', 'googleEnabled: true');
    replace('localBuildOnly: true, cloudBuildStarted: false', 'localBuildOnly: true, offlineGradle: true, cloudBuildStarted: false');
    process.argv = [process.argv[0], filename, 'build', process.argv[3] || '01'];
  } else {
    assert.equal(json(path.join(output, 'artifact-check.json')).result, 'PASS_NOTICE_IN_UNSIGNED_APK');
    replace('docs/verification/c05-android-local-build-2026-10-12', 'docs/verification/' + folder);
    replace('tmp/c05-event-transition-candidate-20261012/android', relative(work) + '/android');
    replace('tmp/c05-event-transition-local-20261012.apk', 'tmp/c04-notices147-20261118.apk');
    replace("['x86_64']", "['x86_64', 'arm64-v8a']");
    replace("versionCode='16'", "versionCode='147'");
    replace('versionCode: 16', 'versionCode: 147');
    replace('candidate16-', 'candidate147-');
    replace("/native-code: 'x86_64'/", "/native-code: 'arm64-v8a' 'x86_64'/");
    replace('tmp/c05-publication-normal-20261011.apk', priorApk.apk);
    replace('41ea4b0ecd1681d930e64abdd5d7b469ae06243b8f76935d339d0f840f09d8b7', priorApk.sha256);
    replace("task: 'C05/H08'", "task: 'B06/C04'");
    process.argv = [process.argv[0], filename, process.argv[3] || '01'];
  }
  const loaded = new Module(filename, module); loaded.filename = filename; loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(source, filename);
}
if (mode === 'prepare') prepare().catch(error => { console.error(error.stack); process.exitCode = 1; });
else runExistingProcedure();
