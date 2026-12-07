'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rel = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: rel(path.resolve(root, file)), sha256: hash(read(file))});
const bindingFile = 'docs/verification/c04-web-notices-2026-11-18/source-candidate.json';
const binding = json(bindingFile);
const source = path.resolve(root, binding.candidate.directory);
const manifest = json(binding.candidate.manifest.file);
const work = path.join(root, 'tmp/c04-web-build-20261118');
const app = path.join(work, 'rork-2026-main/expo');
const originalApp = path.join(root, 'rork-2026-main/expo');
const stages = [];
const save = (file, value) => fs.writeFileSync(path.join(__dirname, file), JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
const safePath = file => {
  assert(!path.isAbsolute(file) && !file.split(/[\\/]/).includes('..') && !file.includes('\0'));
  return file;
};
function inventory(dir, prefix = '') {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(item => {
    const full = path.join(dir, item.name), file = prefix + item.name;
    assert(!item.isSymbolicLink(), 'Export output must not contain links');
    return item.isDirectory() ? inventory(full, file + '/') : [{file, bytes: fs.statSync(full).size, sha256: hash(fs.readFileSync(full))}];
  }).sort((a, b) => a.file.localeCompare(b.file));
}
function preserved() {
  for (const item of manifest.files) {
    assert.equal(hash(read(path.join(source, item.file))), item.sha256, item.file);
    assert.equal(hash(read(path.join(work, item.file))), item.sha256, item.file);
  }
  assert.equal(hash(read(binding.candidate.manifest.file)), binding.candidate.manifest.sha256);
  assert.equal(hash(read(binding.android.apk.file)), binding.android.apk.sha256);
}
async function runStage(name, cwd, args, env, publicKey) {
  const started = new Date().toISOString();
  const logFile = path.join(__dirname, name + '.txt');
  const stream = fs.createWriteStream(logFile, {flags: 'wx'});
  let buffered = '';
  const handle = bytes => {
    buffered += bytes.toString('utf8');
    const lines = buffered.split(/\r?\n/); buffered = lines.pop();
    for (const line of lines) {const sanitized = line.replaceAll(publicKey, '[staging-public-key-redacted]'); stream.write(sanitized + '\n'); console.log(sanitized);}
  };
  const child = spawn(process.execPath, args, {cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  child.stdout.on('data', handle); child.stderr.on('data', handle);
  const exit = await new Promise(resolve => {child.on('error', error => resolve({code: null, error: error.code})); child.on('close', (code, signal) => resolve({code, signal}));});
  if (buffered) stream.write(buffered.replaceAll(publicKey, '[staging-public-key-redacted]') + '\n');
  await new Promise(resolve => stream.end(resolve));
  const result = {name, started, finished: new Date().toISOString(), ...exit, log: evidence(logFile)};
  stages.push(result); save(name + '.json', result);
  assert.equal(exit.code, 0, name + ' failed: ' + (exit.error || exit.code));
}
async function main() {
  assert(!fs.existsSync(work), 'Never replace an existing build');
  assert.equal(hash(read(binding.candidate.manifest.file)), binding.candidate.manifest.sha256);
  assert.equal(manifest.commit, binding.candidate.commit);
  const lock = json(path.join(source, 'rork-2026-main/expo/package-lock.json'));
  const installedLockFile = path.join(originalApp, 'node_modules/.package-lock.json');
  const installed = json(installedLockFile);
  for (const [name, item] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert(installed.packages[name], name + ' is not installed');
    for (const key of ['version', 'integrity', 'resolved']) assert.equal(installed.packages[name][key], item[key], name + ': ' + key);
  }
  fs.mkdirSync(work, {recursive: true});
  for (const item of manifest.files) {
    const file = safePath(item.file), bytes = read(path.join(source, file));
    assert.equal(hash(bytes), item.sha256, file);
    const destination = path.join(work, file);
    fs.mkdirSync(path.dirname(destination), {recursive: true}); fs.writeFileSync(destination, bytes, {flag: 'wx'});
  }
  fs.symlinkSync(path.join(originalApp, 'node_modules'), path.join(app, 'node_modules'), 'junction');
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), 'junction');
  const profile = json(path.join(app, 'eas.json')).build.preview.env;
  const {Entry} = require('@napi-rs/keyring');
  const publicKey = new Entry('kurdlove-supabase-anon', 'jajzwkfwuoxkvisvznet').getPassword();
  assert(publicKey && typeof publicKey === 'string');
  const claims = JSON.parse(Buffer.from(publicKey.split('.')[1], 'base64url'));
  assert.equal(claims.ref, 'jajzwkfwuoxkvisvznet'); assert.equal(claims.role, 'anon');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/SENTRY|SUPABASE|EXPO_|APP_ENV|APP_RELEASE|TOKEN|SECRET|API_KEY|PASSWORD|CREDENTIAL|NODE_OPTIONS|NODE_PATH|METRO|RORK_/i.test(key)));
  const cache = path.join(app, '.tmp'); fs.mkdirSync(cache, {recursive: true});
  Object.assign(env, profile, {EXPO_PUBLIC_SUPABASE_ANON_KEY: publicKey, EXPO_PUBLIC_ALLOW_DEMO_ACCESS: 'false',
    EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1', NODE_ENV: 'production', CI: '1',
    SENTRY_DISABLE_AUTO_UPLOAD: 'true', SENTRY_ALLOW_FAILURE: 'false', npm_config_offline: 'true',
    NODE_OPTIONS: '--max-old-space-size=4096 --max-semi-space-size=128', TEMP: cache, TMP: cache, METRO_CACHE: path.join(cache, 'metro-cache')});
  assert.equal(env.SENTRY_AUTH_TOKEN, undefined);
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, 'https://jajzwkfwuoxkvisvznet.supabase.co');
  save('preflight.json', {at: new Date().toISOString(), candidate: binding.candidate.commit, work: rel(work),
    sourceFilesBound: manifest.files.length, installedPackageMetadataMatched: Object.keys(installed.packages).length,
    installedLock: evidence(installedLockFile), previewEnvironment: profile,
    stagingPublicKey: {sha256: hash(publicKey), decodedProject: claims.ref, decodedRole: claims.role, source: 'Existing named Windows staging public-anon entry', signatureVerificationClaimed: false},
    dotenvDisabled: true, telemetryDisabled: true, sentryUploadDisabled: true, expoOffline: true,
    command: 'node node_modules/expo/bin/cli export --platform web --max-workers 1 --clear',
    commandBoundary: 'Same Expo exporter/options as web:smoke; direct installed CLI avoids npx/network resolution and automatic multi-attempt retry. No source-map flag.',
    dependencyInstall: false, frozenSourceChanged: false, references: [evidence(bindingFile), evidence(__filename)]});
  await runStage('export-01', app, [path.join(app, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--max-workers', '1', '--clear'], env, publicKey);
  await runStage('package-01', work, [path.join(work, 'scripts/build-kurdlove-beta-pages.cjs')], env, publicKey);
  preserved();
  const packaged = path.join(work, '.tmp/kurdlove-beta-pages');
  const sourcePayload = path.join(app, 'assets/legal/third_party_notices.json');
  assert.deepEqual(read(path.join(packaged, 'legal/third-party-notices.json')), read(sourcePayload));
  const exportedFiles = inventory(path.join(app, 'dist')), packagedFiles = inventory(packaged);
  assert(!packagedFiles.some(item => item.file.endsWith('.map')), 'Private source maps must not be part of this package');
  const jsFiles = packagedFiles.filter(item => item.file.endsWith('.js'));
  assert(jsFiles.some(item => read(path.join(packaged, item.file)).includes(Buffer.from(publicKey))), 'Expected staging public key in actual web bundle');
  assert(jsFiles.some(item => read(path.join(packaged, item.file)).includes(Buffer.from(profile.EXPO_PUBLIC_SUPABASE_URL))));
  save('artifact-manifest.json', {candidate: binding.candidate.commit, exported: rel(path.join(app, 'dist')), exportedFiles,
    packaged: rel(packaged), packagedFiles, notice: evidence(path.join(packaged, 'legal/third-party-notices.json'))});
  save('completion.json', {format: 'kurdlove.c04-candidate-web-build.v1', taskIds: ['B06', 'C04'], at: new Date().toISOString(),
    result: 'LOCAL_CURRENT_CANDIDATE_WEB_EXPORT_AND_PACKAGE_PASS', candidate: binding.candidate.commit,
    stages, sourceFilesBound: manifest.files.length, exportedFiles: exportedFiles.length, packagedFiles: packagedFiles.length,
    noticeBytes: fs.statSync(sourcePayload).size, noticeSha256: hash(read(sourcePayload)),
    stagingEnvironmentInBundle: true, sourceMapsPackaged: false, frozenCandidateAndAndroid147Preserved: true,
    evidenceReused: 'Six web-packager checks and existing Android147 acceptance; no repeat of app journeys.',
    limits: ['Local Expo export and Pages packaging, not hosted routing, live login, member flow or full release acceptance.',
      'Installed dependencies reused with matching lock metadata; no fresh install or independent dependency-byte audit.',
      'iOS/IPA/signing, exact private submission/free CI and existing rights/other M1 requirements remain open.'],
    boundaries: {providerMutation: false, dependencyInstall: false, newProductChanges: false, publicClientKeyRead: true,
      privateAuthKeysRead: false, push: false, ci: false, publish: false, email: false, purchase: false, appUserJourneysRepeated: 0, newUserJourneysApproved: []},
    references: ['preflight.json', 'artifact-manifest.json'].map(file => evidence(path.join(__dirname, file)))});
  console.log(JSON.stringify({result: 'PASS', candidate: binding.candidate.commit, exportedFiles: exportedFiles.length, packagedFiles: packagedFiles.length, noticeIncluded: true, published: false}));
}
main().catch(error => {
  if (!fs.existsSync(path.join(__dirname, 'failure.json'))) save('failure.json', {at: new Date().toISOString(), result: 'NOT_ACCEPTED', errorType: error.name, message: error.message, stages});
  console.error(error.name + ': ' + error.message); process.exitCode = 1;
});
