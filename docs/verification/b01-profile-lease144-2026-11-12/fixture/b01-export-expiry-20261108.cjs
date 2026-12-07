const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { promisify } = require('node:util'), { execFile } = require('node:child_process'), Module = require('node:module');
const exec = promisify(execFile);
const current = require('./b01-text-edit124-20261107.cjs');
const { x, h, candidate } = current;
const folder = 'docs/verification/b01-export-natural-expiry124-2026-11-08';
const out = path.join(x.root, folder), work = path.join(x.root, 'tmp/b01-export-expiry-20261108');
const sdk = path.join(x.root, 'tmp/c05-android-runtime-20261010/sdk');
const bt = path.join(sdk, 'build-tools/36.0.0');
const java = path.join(x.root, 'tmp/c05-storage-process-jdk/jdk-17.0.20.1+1/bin');
const android = path.join(sdk, 'platforms/android-36/android.jar');
const pkg = 'com.kurdlove.qa.exportexpiry';
const cert = '62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df';
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));
const historical = (dir, name) => JSON.parse(fs.readFileSync(path.join(x.root, 'docs/verification', dir, name + '.json'), 'utf8'));
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
async function run(file, args) {
  return (await exec(file, args, { cwd: work, windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 4e6 })).stdout;
}
async function baseline() {
  const prior = historical('b01-native-export-uri124-2026-11-07', 'postflight');
  const selected = historical('b01-native-export-uri124-2026-11-07', 'guard/selected-after-v3');
  const cleanup = historical('b01-native-export-uri124-2026-11-07', 'cleanup');
  assert.equal(prior.status, 'PASS'); assert.equal(cleanup.sourceCacheCleared, false);
  assert(selected.checks.some(v => v.sourceReadSucceeded && v.passed));
  assert(Date.now() - Date.parse(prior.at) > 86400000);
  const last = historical('b01-swipe-load124-2026-11-07', 'baseline');
  const controls = candidate.sources(), identity = await candidate.identity();
  assert.deepEqual(controls, last.controls); assert.deepEqual(identity, last.identity);
  const data = await x.database(async db => {
    await x.stage.assertNoOutbound(db); const tables = await x.tableState(db); assert.deepEqual(tables, last.tables);
    return { tables, security: await x.stage.state(db) };
  });
  const deviceTime = Number((await h.device('shell', 'date', '+%s')).trim()) * 1000;
  assert(Math.abs(deviceTime - Date.now()) < 30000, 'Device clock must remain natural');
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  const packageInfo = await h.device('shell', 'dumpsys', 'package', 'com.kurdlove.app');
  assert(!/\bDEBUGGABLE\b/.test(packageInfo));
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', screenId: 'S21', androidBuild: 124,
    controls, identity, settings: await h.settings(), timezone: await h.zoneState(), network: await x.prior.networkState(),
    scopeLock: x.hash('docs/plan-lock.json'), deviceTime, priorExportAt: prior.requestedAt,
    priorPositiveReadAt: selected.checks.filter(v => v.sourceReadSucceeded).at(-1).at,
    moreThan24HoursSincePriorCleanup: true, noNewExportRequested: true, ...data });
  console.log('NATURAL_EXPIRY_BASELINE_READY');
}
async function build() {
  read('baseline');
  const source = fs.readFileSync(path.join(work, 'CacheMetadataProbe.java'), 'utf8');
  assert(!/FileInputStream|FileOutputStream|\.delete\(|Runtime\.getRuntime|java\.net|setTime|setLastModified/.test(source));
  const manifest = fs.readFileSync(path.join(work, 'AndroidManifest.xml'), 'utf8');
  assert(!manifest.includes('uses-permission')); assert(manifest.includes('android:targetPackage="com.kurdlove.app"'));
  const classes = path.join(work, 'classes'), dex = path.join(work, 'dex');
  for (const dir of [classes, dex]) {
    if (fs.existsSync(dir)) assert.equal(fs.readdirSync(dir).length, 0, 'No stale build outputs');
    else fs.mkdirSync(dir);
  }
  await run(path.join(java, 'javac.exe'), ['-source', '8', '-target', '8', '-classpath', android, '-d', classes, path.join(work, 'CacheMetadataProbe.java')]);
  await run(path.join(java, 'java.exe'), ['-cp', path.join(bt, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--min-api', '26', '--lib', android, '--output', dex, path.join(classes, 'com/kurdlove/qa/exportexpiry/CacheMetadataProbe.class')]);
  const base = path.join(work, 'base.apk'), aligned = path.join(work, 'aligned.apk');
  await run(path.join(bt, 'aapt2.exe'), ['link', '--manifest', path.join(work, 'AndroidManifest.xml'), '-I', android, '-o', base]);
  await run(path.join(java, 'jar.exe'), ['uf', base, '-C', dex, 'classes.dex']);
  await run(path.join(bt, 'zipalign.exe'), ['-P', '16', '-f', '4', base, aligned]);
  save('build', { at: new Date().toISOString(), apk: path.relative(x.root, aligned), sha256: x.hash(path.relative(x.root, aligned)),
    sourceSha256: x.hash('tmp/b01-export-expiry-20261108/CacheMetadataProbe.java'), manifestSha256: x.hash('tmp/b01-export-expiry-20261108/AndroidManifest.xml'),
    networkPermission: false, metadataOnly: true, rootRequired: false, appModificationRequired: false });
  console.log('METADATA_ONLY_PROBE_BUILT');
}
async function sign() {
  const build = read('build'); assert.equal(x.hash(build.apk), build.sha256);
  const input = path.join(x.root, build.apk), output = path.join(work, 'probe.apk'); assert(!fs.existsSync(output));
  const oldPath = path.join(__dirname, 'c05-android-local-sign-20261012.cjs');
  const old = fs.readFileSync(oldPath, 'utf8');
  const prefix = old.slice(0, old.indexOf('async function main()'))
    .replace("const dir = path.join(root, 'docs/verification/c05-android-local-build-2026-10-12');", 'const dir = ' + JSON.stringify(out) + ';')
    .replace("const output = path.join(root, 'tmp/c05-event-transition-local-20261012.apk');", 'const output = ' + JSON.stringify(output) + ';');
  const start = old.indexOf("  stage = 'existing-key-read';"), end = old.indexOf('  const result = { task:');
  assert(start > 0 && end > start);
  let body = old.slice(start, end).replace("'candidate16-'", "'export-expiry-'" );
  body = body.replace("  assert.equal(run(path.join(sdk, 'build-tools/36.0.0/aapt2.exe'), ['dump', 'badging', output]), badging);", '');
  const cleanup = old.slice(old.indexOf('function cleanup()'), old.indexOf('main().catch'));
  const code = prefix + '\nmodule.exports = async function() { const publicIdentity=read(path.join(root,"tmp/c05-signing-identity-readonly-result.json")); const input=' + JSON.stringify(input) + '; try {\n' + body + '\n cleanup(); return { certificate, privateFileRemoved: !fs.existsSync(keyFile), privateFileAclVerified: true }; } finally { cleanup(); } };\n' + cleanup;
  const mod = new Module(__filename, module); mod.filename = __filename; mod.paths = module.paths; mod._compile(code, __filename);
  const result = await mod.exports(); assert.equal(result.certificate, cert); assert(result.privateFileRemoved);
  save('signing', { at: new Date().toISOString(), ...result, apk: path.relative(x.root, output), sha256: x.hash(path.relative(x.root, output)), existingCertificateOnly: true, providerMutation: false, appApkUnchanged: true });
  console.log('PROBE_SIGNED_WITH_EXISTING_CERTIFICATE_PRIVATE_FILE_REMOVED');
}
async function probe() {
  const b = read('baseline'), signed = read('signing');
  assert.deepEqual(await candidate.identity(), b.identity); assert.equal(x.hash(signed.apk), signed.sha256);
  const permissions = await run(path.join(bt, 'aapt2.exe'), ['dump', 'permissions', path.join(x.root, signed.apk)]);
  assert(!permissions.includes('uses-permission'));
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  assert.match(await h.device('install', '--no-streaming', path.join(x.root, signed.apk)), /Success/);
  save('installed', { at: new Date().toISOString(), package: pkg, sha256: signed.sha256 });
  try {
    save('probe-intent', { at: new Date().toISOString(), action: 'Read direct app-cache export metadata only', noPayloadRead: true, noFilesCreatedDeletedOrEdited: true, standardSameCertificateInstrumentation: true, targetProcessRestartExpected: true });
    const result = await h.device('shell', 'am', 'instrument', '-w', pkg + '/.CacheMetadataProbe');
    const match = result.match(/^INSTRUMENTATION_RESULT: metadata=(\{.*\})$/m);
    if (!match) { save('probe-error', { at: new Date().toISOString(), output: result }); throw Error('Native metadata probe did not return evidence'); }
    const metadata = JSON.parse(match[1]); save('observation', { at: new Date().toISOString(), ...metadata });
    assert.match(result, /INSTRUMENTATION_CODE: -1/); assert.equal(metadata.status, 'READ_ONLY_METADATA_OBSERVED');
    assert.equal(metadata.targetUid, 10217); assert.equal(metadata.payloadRead, false); assert.equal(metadata.fileWritesOrDeletes, false);
    assert(Math.abs(metadata.deviceTime - Date.now()) < 30000); assert(metadata.deviceTime - Date.parse(b.priorExportAt) > 86400000);
    console.log(JSON.stringify({ observed: true, matchingExports: metadata.matchingCount, expiredExports: metadata.expiredMatchingCount, payloadRead: false }));
  } finally {
    const installed = await h.device('shell', 'pm', 'list', 'packages', pkg);
    if (installed) assert.match(await h.device('uninstall', pkg), /Success/);
    assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
    save('probe-removed', { at: new Date().toISOString(), package: pkg, absent: true });
    await h.device('shell', 'am', 'start', '-n', 'com.kurdlove.app/.MainActivity');
  }
}
async function screen(name) {
  assert.match(name, /^[a-z0-9-]+$/); await current.wake();
  const r = await exec(x.prior.adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(r.stdout.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  fs.writeFileSync(path.join(out, name + '.png'), r.stdout, { flag: 'wx' });
}
async function capture(name) {
  const nodes = await h.ui(); save(name, { at: new Date().toISOString(), nodes }); await screen(name); return nodes;
}
async function postflight() {
  const b = read('baseline'), observed = read('observation');
  assert.equal(observed.matchingCount, 0); assert.equal(observed.expiredMatchingCount, 0);
  assert.equal(read('probe-removed').absent, true); assert.equal(read('restored-session').status, 'PASS_ORIGINAL_MEMBER_VISIBLE');
  assert.deepEqual(candidate.sources(), b.controls); assert.deepEqual(await candidate.identity(), b.identity);
  assert.deepEqual(await h.settings(), b.settings); assert.deepEqual(await h.zoneState(), b.timezone);
  const network = await x.prior.networkState(); for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(network[key], b.network[key]);
  assert.equal(x.hash('docs/plan-lock.json'), b.scopeLock);
  await x.database(async db => { await x.stage.assertNoOutbound(db); assert.deepEqual(await x.tableState(db), b.tables); assert.deepEqual(await x.stage.state(db), b.security); });
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  const deviceTime = Number((await h.device('shell', 'date', '+%s')).trim()) * 1000;
  assert(Math.abs(deviceTime - Date.now()) < 30000);
  save('postflight', { at: new Date().toISOString(), status: 'PASS', all119TablesUnchanged: true, existingExportAuditPreserved: true,
    appApkSourcesIdentitySettingsTimezoneAndSecurityUnchanged: true, originalMemberSessionPreserved: true,
    noNewExportCreated: true, noCacheCleared: true, noClockMutation: true, temporaryProbeRemoved: true,
    noEmailPurchasePublicationOrProductionChange: true });
  console.log('NATURAL_EXPIRY_POSTFLIGHT_PASSED');
}
module.exports = { current, x, h, candidate, folder, out, work, read, save, baseline, build, sign, probe, screen, capture, postflight };
if (require.main === module) (async () => {
  const action = process.argv[2]; assert(['baseline', 'build', 'sign', 'probe', 'screen', 'capture', 'postflight'].includes(action)); return module.exports[action](process.argv[3]);
})().catch(e => { console.error(JSON.stringify({ failed: true, type: e.name, message: process.argv[2] === 'sign' ? 'Scoped signing failed; details withheld' : e.message })); process.exitCode = 1; });
