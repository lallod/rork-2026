const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { q } = require('./b01-profile-sign143-20261112.cjs');
const root = q.root;
const build = path.join(root, 'docs/verification/b01-profile-error144-2026-11-12');
const out = path.join(root, 'docs/verification/b01-profile-error144-native-2026-11-12');
const read = file => JSON.parse(fs.readFileSync(file));
const save = (name, data) => { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' }); };
function sources() {
  const controls = read(path.join(build, 'candidate.json')).sourceControls;
  assert.equal(Object.keys(controls).length, 517);
  for (const [file, value] of Object.entries(controls)) assert.equal(q.t.base.h.hash(path.join(root, 'rork-2026-main/expo', file)), value, file);
  return controls;
}
async function install() {
  sources();
  const before = await q.nav.controls();
  const prior = read(path.join(root, 'docs/verification/b01-profile-sign143-2026-11-12/original-build-postflight.json'));
  for (const key of ['first', 'second', 'settings', 'sessions', 'database']) assert.deepEqual(before[key], prior[key], key);
  assert.equal(before.first.version, 143);
  const signed = read(path.join(build, 'signing.json'));
  assert.equal(signed.versionCode, 144); assert(signed.privateFileRemoved);
  assert.equal(signed.certificateSha256, '62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df');
  assert.equal(q.t.base.h.hash(path.join(root, signed.apk)), signed.sha256);
  save('install-before', { at: new Date().toISOString(), ...before, profile: await q.p.profileState(), media: await q.photo.mediaState(), sources: sources() });
  const started = Date.now();
  const result = await exec(path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'),
    ['-s', 'emulator-5570', 'install', '-r', '--no-streaming', '--dexopt-compiler-filter', 'speed-profile', path.join(root, signed.apk)],
    { timeout: 600000, windowsHide: true, maxBuffer: 5e6 });
  save('install-result', { at: new Date().toISOString(), elapsedMs: Date.now() - started, stdout: result.stdout.trim(), stderr: result.stderr.trim() });
  assert.match(result.stdout, /Success/);
  await verify();
}
async function verify() {
  sources();
  const before = read(path.join(out, 'install-before.json'));
  const after = await q.nav.controls();
  const signed = read(path.join(build, 'signing.json'));
  assert.equal(after.first.version, 144);
  assert.deepEqual({ ...after.first, version: 143 }, before.first);
  for (const key of ['second', 'settings', 'sessions', 'database']) assert.deepEqual(after[key], before[key], key);
  assert.deepEqual(await q.p.profileState(), before.profile);
  assert.deepEqual(await q.photo.mediaState(), before.media);
  const apk = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).replace(/^package:/, '').trim();
  assert.equal((await q.h.device('shell', 'sha256sum', apk)).split(/\s/)[0], signed.sha256);
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  save('installed-controls', { at: new Date().toISOString(), ...after, profileMediaPreserved: true, sourceControls: 517, apkSha256: signed.sha256 });
  console.log('ANDROID144_INSTALLED_EXISTING_MEMBER_DATA_PRESERVED');
}
module.exports = { sources, install, verify };
if (require.main === module) ({ install, verify }[process.argv[2]])().catch(e => { console.error(e.message); process.exitCode = 1; });
