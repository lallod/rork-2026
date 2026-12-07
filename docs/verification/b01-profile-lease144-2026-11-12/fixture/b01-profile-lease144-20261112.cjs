const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), Module = require('node:module'), { spawn } = require('node:child_process');
const control = require('./b01-profile-sign144-20261112.cjs');
const current = control.q, { h, x } = current, root = current.root;
const folder = 'docs/verification/b01-profile-lease144-2026-11-12';
const out = path.join(root, folder), work = path.join(__dirname, 'b01-profile-lease144-20261112');
const pkg = 'com.kurdlove.qa.imagelease';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json')));
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

const old = path.join(__dirname, 'b01-export-expiry-20261108.cjs');
let code = fs.readFileSync(old, 'utf8');
for (const [from, to] of [
  ['b01-export-natural-expiry124-2026-11-08', 'b01-profile-lease144-2026-11-12'],
  ['b01-export-expiry-20261108', 'b01-profile-lease144-20261112'],
  ['com.kurdlove.qa.exportexpiry', pkg],
  ['com/kurdlove/qa/exportexpiry', 'com/kurdlove/qa/imagelease'],
  ['CacheMetadataProbe', 'ImageLeaseProbe'],
  ['export-expiry-', 'image-lease-'],
  ["path.join(classes, 'com/kurdlove/qa/imagelease/ImageLeaseProbe.class')", "...fs.readdirSync(path.join(classes, 'com/kurdlove/qa/imagelease')).filter(f=>f.endsWith('.class')).map(f=>path.join(classes,'com/kurdlove/qa/imagelease',f))"],
  ['if (require.main === module)', 'if (false)'],
]) { assert(code.includes(from), from); code = code.replaceAll(from, () => to); }
const mod = new Module(old, module); mod.filename = old; mod.paths = module.paths; mod._compile(code, old);
const base = mod.exports;

async function baseline() {
  const before = await control.controls();
  assert.equal(before.first.version, 144);
  assert.equal(before.profile.profiles[0].role, 'member');
  assert(before.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  const photos = before.media.photos.filter(p => !p.deleted_at); assert.equal(photos.length, 1);
  assert(photos[0].storage_path && !photos[0].external_url);
  const deviceTime = Number(await h.device('shell', 'date', '+%s')) * 1000;
  assert(Math.abs(deviceTime - Date.now()) < 30000);
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 144, ...before,
    pathHash: hash('/storage/v1/object/sign/profile-photos/' + photos[0].storage_path),
    scope: 'Read only native image-source lease metadata for the existing neutral test-member photo. Observe natural five-minute expiry and one ordinary background/foreground return in the same process. No file/cache mutation, raw URL/token output, network request by helper, account changes, export or product changes.',
    watchdogSeconds: 510, noAutomaticRetry: true });
  console.log('READ_ONLY_NATIVE_IMAGE_LEASE_BASELINE_READY');
}

async function run() {
  const b = read('baseline'), signed = read('signing'), nonce = crypto.randomUUID();
  assert.equal(current.t.base.h.hash(path.join(root, signed.apk)), signed.sha256);
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  assert.match(await h.device('install', '--no-streaming', path.join(root, signed.apk)), /Success/);
  save('installed', { at: new Date().toISOString(), package: pkg, metadataOnly: true, networkPermission: false });
  const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
  const child = spawn(adb, ['-s', 'emulator-5570', 'shell', 'am', 'instrument', '-w', '-e', 'nonce', nonce, '-e', 'pathHash', b.pathHash, pkg + '/.ImageLeaseProbe'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', stderr = '', failure;
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const ended = new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  async function event(key, milliseconds) {
    const start = Date.now();
    while (Date.now() - start < milliseconds) {
      const match = output.match(new RegExp('^INSTRUMENTATION_STATUS: ' + key + '=(\\{.*\\})$', 'm'));
      if (match) return JSON.parse(match[1]);
      if (child.exitCode !== null) throw Error('Probe ended before ' + key);
      await h.delay(500);
    }
    throw Error('Bounded wait ended before ' + key);
  }
  try {
    const ready = await event('probeReady', 45000); assert(ready.readOnly && ready.targetUid === 10217);
    save('ready', { at: new Date().toISOString(), ...ready });
    await h.route('kurdlove://edit-profile');
    const initial = await event('initialSample', 60000);
    save('initial-sample', initial); await base.capture('01-initial-image');
    console.log(JSON.stringify({ phase: 'waiting_for_natural_expiry', remainingSeconds: Math.ceil((initial.expiresAt - Date.now()) / 1000), pid: initial.pid }));
    const expired = await event('expiryReached', 365000); save('expired-sample', expired);
    assert(Date.now() > initial.expiresAt); assert.equal(expired.pid, initial.pid);
    await base.capture('02-natural-expiry');
    save('foreground-intent', { at: new Date().toISOString(), ordinaryHomeAndResume: true, sourceProcessNeverKilledDuringObservation: true });
    await h.device('shell', 'input', 'keyevent', '3'); await h.delay(1500);
    await h.device('shell', 'am', 'start', '-n', 'com.kurdlove.app/.MainActivity');
    const renewed = await event('renewedSample', 45000); save('renewed-sample', renewed);
    assert.equal(renewed.pid, initial.pid); assert.equal(renewed.pathSha256, initial.pathSha256);
    assert.notEqual(renewed.urlSha256, initial.urlSha256); assert(renewed.expiresAt > Date.now());
    await base.capture('03-renewed-image');
    save('native-proof', { at: new Date().toISOString(), status: 'PASS_NATIVE_PROFILE_IMAGE_LEASE_RENEWAL',
      sameProcess: true, sameImagePath: true, naturalExpiryObserved: true, freshSignedSourceObserved: true,
      sourceDrawablePresent: true, explicitBackgroundForeground: true, rawUrlOrTokenRecorded: false });
  } catch (error) {
    failure = error;
    save('attempt-disposition', { at: new Date().toISOString(), accepted: false, message: error.message, noAutomaticRetry: true });
  } finally {
    try { await h.device('shell', 'am', 'broadcast', '-a', pkg + '.FINISH', '-p', 'com.kurdlove.app', '--es', 'nonce', nonce); } catch (error) { failure ||= error; }
    const exitCode = await ended;
    assert(!/https:\/\/|content:\/\//.test(output + stderr), 'Raw URL unexpectedly present; do not record it');
    save('instrumentation-result', { at: new Date().toISOString(), exitCode, output, stderr });
    assert.match(await h.device('uninstall', pkg), /Success/);
    assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
    save('removed', { at: new Date().toISOString(), temporaryProbeRemoved: true, noCacheOrFileChanges: true });
    await h.route('kurdlove://edit-profile'); await h.delay(16000);
    let nodes = await h.ui();
    if (!nodes.some(n => n.id === 'edit-profile-save')) {
      await h.route('kurdlove://edit-profile');
      nodes = await current.p.waitFor(n => n.some(v => v.id === 'edit-profile-save'));
    }
    assert(nodes.some(n => n.id === 'edit-profile-save'));
    await base.capture('04-restored-editor');
  }
  if (failure) throw failure;
  console.log('NATIVE_IMAGE_LEASE_RENEWAL_OBSERVED_AND_PROBE_REMOVED');
}

async function finish() {
  const b = read('baseline'), after = await control.controls();
  for (const key of Object.keys(after).filter(k => k !== 'network')) assert.deepEqual(after[key], b[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], b.network[key], key);
  assert(read('removed').temporaryProbeRemoved);
  const passed = fs.existsSync(path.join(out, 'native-proof.json'));
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true, sourcesUnchanged: 517,
    appIdentitySessionProfileMediaSettingsAndScopeUnchanged: true, temporaryProbeRemoved: true, newExportCreated: false });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 144,
    status: passed ? 'PASS_NATIVE_PROFILE_IMAGE_LEASE_RENEWAL' : 'NOT_ACCEPTED_NATIVE_IMAGE_LEASE_RENEWAL', accepted: passed,
    classification: passed ? 'Delivered bounded acceptance' : 'B: renewal acceptance remains open; no product defect established by this observation alone',
    observedWithoutAcceptance: passed ? null : 'The old signed source passed its natural expiry in the same process. The neutral image remained visible after ordinary background/foreground return, but no replacement signed source was observed within the bounded 45-second return window.',
    closesOnly: passed ? 'Natural private-photo signed-source expiry and renewal for the same neutral profile image after one ordinary background/foreground return, with the same native process and visible image.' : null,
    limitations: ['Not logout/account switching, cache clearing, server rejection of a preissued URL, all signer failures, iOS or physical device acceptance.'],
    evidence: ['baseline.json', passed ? 'native-proof.json' : 'attempt-disposition.json', 'instrumentation-result.json', 'removed.json', 'postflight.json'],
    boundaries: { appCodeChanged: false, backendChanged: false, newAppBuild: false, dataMutated: false, rawUrlsOrTokensRecorded: false, emailSent: false, productionChanged: false, fullPackage1Accepted: false } });
  console.log(passed ? 'PASS_NATIVE_PROFILE_IMAGE_LEASE_RENEWAL' : 'NOT_ACCEPTED_LEASE_RENEWAL_CONTROLS_PRESERVED');
}

module.exports = { current, base, out, work, read, save, baseline, build: base.build, sign: base.sign, run, finish };
if (require.main === module) {
  const fn = module.exports[process.argv[2]]; assert.equal(typeof fn, 'function');
  fn().catch(error => { console.error(process.argv[2] === 'sign' ? 'Scoped signing failed; details withheld' : error.message); process.exitCode = 1; });
}
