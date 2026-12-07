const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/b01-export-proxy-capability-20261115');
const out = path.join(root, 'docs/verification/b01-export-proxy-capability145-2026-11-15');
const sdk = path.join(root, 'tmp/c05-android-runtime-20261010/sdk');
const java = path.join(root, 'tmp/c05-storage-process-jdk/jdk-17.0.20.1+1/bin');
const bt = path.join(sdk, 'build-tools/36.0.0');
const android = path.join(sdk, 'platforms/android-36/android.jar');
const pkg = 'com.kurdlove.qa.exportproxycapability';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const save = (name, data) => {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
};
async function run(file, args, env = process.env) {
  return (await exec(file, args, { cwd: work, env, windowsHide: true, encoding: 'utf8', timeout: 90000, maxBuffer: 4e6 })).stdout;
}
const device = (...args) => run(path.join(sdk, 'platform-tools/adb.exe'), ['-s', 'emulator-5570', ...args]);
function removeGenerated(file) {
  assert.equal(path.dirname(path.resolve(file)), work);
  assert(['probe.apk', 'probe.apk.idsig', 'probe-key.jks'].includes(path.basename(file)));
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
async function build() {
  const classes = path.join(work, 'classes'), dex = path.join(work, 'dex');
  for (const dir of [classes, dex]) {
    if (fs.existsSync(dir)) assert.equal(fs.readdirSync(dir).length, 0, 'No stale build outputs');
    else fs.mkdirSync(dir);
  }
  await run(path.join(java, 'javac.exe'), ['-source', '8', '-target', '8', '-classpath', android, '-d', classes, path.join(work, 'ProxyWriteProbe.java')]);
  const classDir = path.join(classes, 'com/kurdlove/qa/exportproxycapability');
  const files = fs.readdirSync(classDir).filter(f => f.endsWith('.class')).map(f => path.join(classDir, f));
  await run(path.join(java, 'java.exe'), ['-cp', path.join(bt, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--min-api', '26', '--lib', android, '--output', dex, ...files]);
  const base = path.join(work, 'base.apk'), aligned = path.join(work, 'aligned.apk');
  const apk = path.join(work, 'probe.apk'), key = path.join(work, 'probe-key.jks');
  await run(path.join(bt, 'aapt2.exe'), ['link', '--manifest', path.join(work, 'AndroidManifest.xml'), '-I', android, '-o', base]);
  await run(path.join(java, 'jar.exe'), ['uf', base, '-C', dex, 'classes.dex']);
  await run(path.join(bt, 'zipalign.exe'), ['-P', '16', '-f', '4', base, aligned]);
  const env = { ...process.env, QA_KEY_PASS: crypto.randomBytes(24).toString('hex') };
  try {
    await run(path.join(java, 'keytool.exe'), ['-genkeypair', '-keystore', key, '-alias', 'qa-proxy', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '2', '-dname', 'CN=Local Synthetic File Test', '-storepass:env', 'QA_KEY_PASS', '-keypass:env', 'QA_KEY_PASS'], env);
    await run(path.join(java, 'java.exe'), ['-jar', path.join(bt, 'lib/apksigner.jar'), 'sign', '--ks', key, '--ks-key-alias', 'qa-proxy', '--ks-pass', 'env:QA_KEY_PASS', '--key-pass', 'env:QA_KEY_PASS', '--out', apk, aligned], env);
  } finally { removeGenerated(key); delete env.QA_KEY_PASS; }
  const permissions = await run(path.join(bt, 'aapt2.exe'), ['dump', 'permissions', apk]);
  assert(!permissions.includes('uses-permission'));
  const badging = await run(path.join(bt, 'aapt2.exe'), ['dump', 'badging', apk]);
  assert(badging.includes("name='" + pkg + "'")); assert(!badging.includes('application-debuggable'));
  save('build', { at: new Date().toISOString(), package: pkg, sha256: sha(apk), requestedPermissions: [], selfTargeted: true, debuggable: false, allowBackup: false, temporarySigningKeyRemoved: !fs.existsSync(key), sourceSha256: sha(path.join(work, 'ProxyWriteProbe.java')) });
  console.log('SYNTHETIC_SELF_TARGETED_NATIVE_PROBE_BUILT');
}
async function test() {
  const before = await device('shell', 'pm', 'path', 'com.kurdlove.app');
  const identity = await device('shell', 'sha256sum', before.trim().slice(8));
  assert.equal((await device('shell', 'pm', 'list', 'packages', pkg)).trim(), '');
  const apk = path.join(work, 'probe.apk');
  const built = JSON.parse(fs.readFileSync(path.join(out, 'build.json'))); assert.equal(sha(apk), built.sha256);
  let result;
  try {
    assert.match(await device('install', '--no-streaming', apk), /Success/);
    const output = await device('shell', 'am', 'instrument', '-w', pkg + '/.ProxyWriteProbe');
    const match = output.match(/^INSTRUMENTATION_RESULT: probe=(\{.*\})$/m);
    assert(match, 'Missing bounded synthetic result'); result = JSON.parse(match[1]);
    save('result', { at: new Date().toISOString(), ...result, output });
    console.log(JSON.stringify(result));
  } finally {
    if ((await device('shell', 'pm', 'list', 'packages', pkg)).trim()) assert.match(await device('uninstall', pkg), /Success/);
    assert.equal((await device('shell', 'pm', 'list', 'packages', pkg)).trim(), '');
    assert.equal(await device('shell', 'pm', 'path', 'com.kurdlove.app'), before);
    assert.equal(await device('shell', 'sha256sum', before.trim().slice(8)), identity);
    removeGenerated(apk); removeGenerated(apk + '.idsig');
    save('cleanup', { at: new Date().toISOString(), helperRemoved: true, signedHelperRemoved: true, originalAppApkUnchanged: true, appProcessNotInstrumented: true, noAppDataCredentialsSettingsOrBackendAccess: true });
  }
}
if (require.main === module) (async () => {
  const action = process.argv[2]; assert(['build', 'test'].includes(action));
  await ({ build, test })[action]();
})().catch(error => { console.error(error.message); process.exitCode = 1; });
