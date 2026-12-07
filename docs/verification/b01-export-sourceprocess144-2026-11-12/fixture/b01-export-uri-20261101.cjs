const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto'), Module = require('node:module');
const { execFile } = require('node:child_process'), { promisify } = require('node:util');
const previous = require('./b01-export-visual-20261101.cjs'), h = previous.h, { root } = h, exec = promisify(execFile);
const folder = 'docs/verification/b01-native-export-uri-2026-11-01', out = path.join(root, folder), work = path.join(root, 'tmp/b01-export-uri-20261101');
const packages = { guard: 'com.kurdlove.qa.exportguard', observer: 'com.kurdlove.qa.exportunselected' };
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(path.join(out, file), 'utf8'));
function save(file, value) { const full = path.resolve(out, file); assert(full.startsWith(out + path.sep)); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }
async function snapshot(name) {
  assert.match(name, /^[a-z0-9-]+$/); const nodes = await h.settled(); save('ui/' + name + '.json', { at: new Date().toISOString(), nodes });
  const { stdout } = await exec(path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'), ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(stdout.subarray(0, 8).toString('hex'), '89504e470d0a1a0a'); const file = path.join(out, 'screenshots', name + '.png'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, stdout, { flag: 'wx' });
  save('screenshots/' + name + '.json', { at: new Date().toISOString(), sha256: hash(stdout), width: stdout.readUInt32BE(16), height: stdout.readUInt32BE(20) }); return nodes;
}
async function baseline() {
  assert.equal(previous.read('postflight.json').status, 'PASS'); const lock = previous.read('native89/source-lock.json'), signed = previous.read('native89/signing.json');
  for (const [file, digest] of Object.entries(lock.sourceControls)) assert.equal(h.sha(path.join(root, 'rork-2026-main/expo', file)), digest);
  const pkg = await h.device('shell', 'dumpsys', 'package', 'com.kurdlove.app'); assert(/versionCode=89\b/.test(pkg)); assert(/(?:userId|appId)=10217\b/.test(pkg));
  const apk = (await h.device('shell', 'pm', 'path', 'com.kurdlove.app')).slice(8), digest = (await h.device('shell', 'sha256sum', apk)).split(/\s/)[0]; assert.equal(digest, signed.sha256);
  for (const value of Object.values(packages)) assert.equal(await h.device('shell', 'pm', 'list', 'packages', value), '');
  assert.equal(await h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null'); assert.equal(await h.device('reverse', '--list'), '');
  save('baseline.json', { at: new Date().toISOString(), taskId: 'B01', screenId: 'S21', androidBuild: 89, uid: 10217, apkSha256: digest, sourceControls: lock.sourceControls, settings: await h.settings(), state: await h.state(), network: await h.connectivity(), timezone: await h.zoneState(), chooser: await previous.old.chooser(), scope: 'One ordinary member export. Two temporary networkless receiver UIDs test selected/unselected read access, non-truncating write-open denial, persistable-grant denial, sibling URI isolation and ordinary finish/relaunch revocation. No private payload saved/copied, no account/security change, no source-cache clearing, no email, cloud recipient, production or publication.' });
  save('before.json', { at: new Date().toISOString(), entries: ['PLAN.md', 'apps/web/app/admin/launch-status.generated.json', 'docs/i18n/current-inventory-acceptance.json', 'docs/plan-lock.json'].map(file => ({ file, content: fs.readFileSync(path.join(root, file), 'utf8'), sha256: h.sha(path.join(root, file)) })) });
  await snapshot('89-baseline'); console.log(JSON.stringify({ status: 'PASS', baseline: true, androidBuild: 89, sourceFiles: 488 }));
}
async function build(role) {
  assert(Object.hasOwn(packages, role)); const target = path.join(work, role); fs.mkdirSync(target, { recursive: true });
  for (const file of ['ReceiverActivity.java', 'AndroidManifest.xml']) {
    let source = fs.readFileSync(path.join(out, 'fixture', file), 'utf8');
    if (role === 'observer') source = source.replaceAll(packages.guard, packages.observer).replaceAll('KL Export Guard', 'KL Unselected Probe');
    fs.writeFileSync(path.join(target, file), source, { flag: 'wx' });
  }
  const old = fs.readFileSync(path.join(root, 'tmp/b01-export-transfer-20261101.cjs'), 'utf8');
  const start = old.indexOf('async function build(){'), end = old.indexOf('async function install(){'); assert(start > 0 && end > start);
  const moduleFile = path.join(root, 'tmp/b01-export-transfer-20261101.cjs'), loaded = new Module(moduleFile, module); loaded.paths = module.paths;
  const prefix = "const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFile}=require('node:child_process'),{promisify}=require('node:util');const exec=promisify(execFile);const root=" + JSON.stringify(root) + ",work=" + JSON.stringify(target) + ",receiver=" + JSON.stringify(packages[role]) + ";const sha=file=>require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');const save=(file,value)=>module.parent.exports.save(" + JSON.stringify(role + '/') + "+file,value);\n";
  module.exports.save = save; loaded._compile(prefix + old.slice(start, end) + '\nmodule.exports=build;', moduleFile); await loaded.exports();
}
async function install(role) {
  assert(Object.hasOwn(packages, role)); const built = read(role + '/receiver-build.json'); assert.equal(h.sha(path.join(root, built.apk)), built.sha256); assert.deepEqual(built.requestedPermissions, []); assert(built.temporaryTestSigningKeyDeleted);
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', packages[role]), ''); const output = await h.device('install', '--no-streaming', path.join(root, built.apk)); assert(output.includes('Success'));
  const dump = await h.device('shell', 'dumpsys', 'package', packages[role]), uid = Number(dump.match(/(?:userId|appId)=(\d+)/)[1]); assert(uid !== 10217);
  save(role + '/installed.json', { at: new Date().toISOString(), package: packages[role], uid, apkSha256: built.sha256, permissions: [], networkPermission: false }); console.log(JSON.stringify({ installed: role, uid }));
}
async function receipt(role, name) {
  assert(Object.hasOwn(packages, role)); assert.match(name, /^[a-z0-9-]+$/);
  const data = JSON.parse(await h.device('shell', 'cat', '/sdcard/Android/data/' + packages[role] + '/files/receipt.json'));
  const { sourceUri, ...redacted } = data; assert.equal(hash(sourceUri), redacted.sourceUriSha256); save(role + '/' + name + '.json', redacted); return { data: redacted, sourceUri };
}
async function inspectOnly() { console.log(JSON.stringify(await h.ui())); }
async function tap(label) { const nodes = await h.settled(), target = nodes.find(n => (n.label === label || n.text === label) && n.enabled === 'true' && n.clickable === 'true'); assert(target, label); await h.tapNode(target); }
module.exports = { root, out, folder, work, packages, h, read, save, snapshot, receipt, tap, hash };
if (require.main === module) (async () => {
  const [action, role, name] = process.argv.slice(2);
  if (action === 'baseline') return baseline(); if (action === 'build') return build(role); if (action === 'install') return install(role);
  if (action === 'inspect') return inspectOnly(); if (action === 'snapshot') return snapshot(role); if (action === 'tap') return tap(role);
  if (action === 'receipt') return console.log(JSON.stringify((await receipt(role, name)).data)); throw Error('Unknown action');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
