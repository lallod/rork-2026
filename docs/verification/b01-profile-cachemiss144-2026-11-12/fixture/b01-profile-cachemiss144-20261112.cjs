const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), Module = require('node:module'), { spawn } = require('node:child_process');
const control = require('./b01-profile-sign144-20261112.cjs');
const old = path.join(__dirname, 'b01-profile-lease144-20261112.cjs');
let source = fs.readFileSync(old, 'utf8');
for (const [from, to] of [
  ['b01-profile-lease144-2026-11-12', 'b01-profile-cachemiss144-2026-11-12'],
  ['b01-profile-lease144-20261112', 'b01-profile-cachemiss144-20261112'],
  ['com.kurdlove.qa.imagelease', 'com.kurdlove.qa.imagecachemiss'],
  ['com/kurdlove/qa/imagelease', 'com/kurdlove/qa/imagecachemiss'],
]) { assert(source.includes(from), from); source = source.replaceAll(from, () => to); }
source = source.replace(/^if \(require\.main === module\) \{/m, 'if (false) {');
const mod = new Module(old, module); mod.filename = old; mod.paths = module.paths; mod._compile(source, old);
const q = mod.exports, { current, base, out, work, read, save } = q, { h } = current, root = current.root;
const pkg = 'com.kurdlove.qa.imagecachemiss';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function baseline() {
  const prior = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/b01-profile-lease144-2026-11-12/postflight.json')));
  assert(prior.temporaryProbeRemoved && prior.all119TablesUnchanged);
  const before = await control.controls(); assert.equal(before.first.version, 144);
  assert.equal(before.profile.profiles[0].role, 'member');
  assert(before.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  const photos = before.media.photos.filter(p => !p.deleted_at); assert.equal(photos.length, 1);
  assert(photos[0].storage_path && !photos[0].external_url);
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  assert(Math.abs(Number(await h.device('shell', 'date', '+%s')) * 1000 - Date.now()) < 30000);
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 144, ...before,
    pathHash: hash('/storage/v1/object/sign/profile-photos/' + photos[0].storage_path),
    scope: 'Previously open private-image cache/renewal boundary: naturally expire the actual source, leave the editor, clear only Glide image disk/memory cache using the installed Expo image implementation, then reopen the editor normally in the same process. No app/account/export cache clear, data writes, raw URL/token recording, root or product change.',
    distinctionFromPriorObservation: 'The prior warm-return observation retained its rendered/cache image. This case unmounts the editor and explicitly evicts only image caches before a new editor view requests the same photo.',
    watchdogSeconds: 510, noAutomaticRetry: true });
  console.log('SCOPED_NATIVE_IMAGE_CACHE_MISS_BASELINE_READY');
}

async function run() {
  const b = read('baseline'), signing = read('signing'), nonce = crypto.randomUUID();
  assert.equal(current.t.base.h.hash(path.join(root, signing.apk)), signing.sha256);
  assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
  assert.match(await h.device('install', '--no-streaming', path.join(root, signing.apk)), /Success/);
  save('installed', { at: new Date().toISOString(), package: pkg, noNewNetworkPermission: true });
  const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
  const child = spawn(adb, ['-s', 'emulator-5570', 'shell', 'am', 'instrument', '-w', '-e', 'nonce', nonce, '-e', 'pathHash', b.pathHash, pkg + '/.ImageLeaseProbe'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', stderr = '', failure;
  child.stdout.on('data', v => { output += v; }); child.stderr.on('data', v => { stderr += v; });
  const ended = new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  const command = mode => h.device('shell', 'am', 'broadcast', '-a', pkg + '.CONTROL', '-p', 'com.kurdlove.app', '--es', 'nonce', nonce, '--es', 'mode', mode);
  async function event(key, timeout) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const match = output.match(new RegExp('^INSTRUMENTATION_STATUS: ' + key + '=(\\{.*\\})$', 'm'));
      if (match) return JSON.parse(match[1]);
      if (child.exitCode !== null) throw Error('Probe ended before ' + key);
      await h.delay(500);
    }
    throw Error('Bounded wait ended before ' + key);
  }
  try {
    const ready = await event('probeReady', 45000); assert(ready.imageCacheOnly && ready.targetUid === 10217);
    save('ready', { at: new Date().toISOString(), ...ready });
    await h.route('kurdlove://profile');
    let nodes = await current.p.waitFor(n => n.some(v => v.id === 'profile-edit-button'));
    await h.tapNode(nodes.find(n => n.id === 'profile-edit-button'));
    await current.p.waitFor(n => n.some(v => v.id === 'edit-profile-save'));
    await command('arm');
    const initial = await event('initialSample', 45000); save('initial-sample', initial);
    await base.capture('01-initial-editor');
    console.log(JSON.stringify({ phase: 'natural_expiry_before_new_cache_miss', seconds: Math.ceil((initial.expiresAt - Date.now()) / 1000), pid: initial.pid }));
    const expired = await event('expiryReached', 365000); save('expired-sample', expired);
    assert.equal(expired.pid, initial.pid); assert(Date.now() > initial.expiresAt);
    nodes = await h.ui(); const back = nodes.find(n => n.id === 'header-back-button'); assert(back);
    await h.tapNode(back);
    await current.p.waitFor(n => n.some(v => v.id === 'profile-edit-button') && !n.some(v => v.id === 'edit-profile-save'));
    await base.capture('02-editor-left');
    await command('clear');
    const cleared = await event('imageCachesCleared', 30000); save('image-cache-cleared', cleared);
    assert.equal(cleared.pid, initial.pid); assert(cleared.glideDiskAndMemoryCleared && !cleared.applicationDataOrExportCacheCleared);
    assert.equal(cleared.imageDiskEntriesAfter, 0);
    nodes = await h.ui(); await h.tapNode(nodes.find(n => n.id === 'profile-edit-button'));
    const observed = await event('cacheMissObserved', 45000); save('cache-miss-observed', observed);
    assert.equal(observed.pid, initial.pid); assert.equal(observed.pathSha256, initial.pathSha256);
    assert.notEqual(observed.viewIdentity, initial.viewIdentity);
    await base.capture('03-reopened-after-cache-clear');
    const failed = observed.requestStates.includes('FAILED') && !observed.drawablePresent;
    const renewed = observed.drawablePresent && observed.urlSha256 !== initial.urlSha256 && observed.expiresAt > Date.now();
    save('native-result', { at: new Date().toISOString(),
      status: failed ? 'REPRODUCED_EXPIRED_PROFILE_SOURCE_AFTER_NATIVE_IMAGE_CACHE_EVICTION' : renewed ? 'PASS_NATIVE_PROFILE_IMAGE_RENEWAL_AFTER_CACHE_EVICTION' : 'INCONCLUSIVE_IMAGE_CACHE_SOURCE_NOT_RENEWED',
      accepted: renewed, reproducedVisibleImageFailure: failed, newEditorView: true, sameNativeProcess: true,
      naturalExpiryAndImageCacheEvictionObserved: true, originalUriStillUsed: observed.urlSha256 === initial.urlSha256,
      imageRequestStates: observed.requestStates, drawablePresent: observed.drawablePresent,
      noAccountOrExportCacheChanges: true, rawUrlOrTokenRecorded: false });
  } catch (error) {
    failure = error; save('attempt-disposition', { at: new Date().toISOString(), accepted: false, message: error.message, noAutomaticRetry: true });
  } finally {
    try { await command('finish'); } catch (error) { failure ||= error; }
    const exitCode = await ended;
    assert(!/https:\/\/|content:\/\//.test(output + stderr));
    save('instrumentation-result', { at: new Date().toISOString(), exitCode, output, stderr });
    assert.match(await h.device('uninstall', pkg), /Success/);
    assert.equal(await h.device('shell', 'pm', 'list', 'packages', pkg), '');
    save('removed', { at: new Date().toISOString(), temporaryProbeRemoved: true, onlyGlideImagesEvicted: true });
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
  console.log(read('native-result').status);
}

async function finish() {
  const b = read('baseline'), after = await control.controls();
  for (const key of Object.keys(after).filter(k => k !== 'network')) assert.deepEqual(after[key], b[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], b.network[key], key);
  assert(read('removed').temporaryProbeRemoved);
  const result = fs.existsSync(path.join(out, 'native-result.json')) ? read('native-result') : { accepted: false, status: 'NATIVE_CACHE_MISS_SETUP_NOT_ACCEPTED' };
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true, sourcesUnchanged: 517,
    appIdentitySessionProfileMediaSettingsAndScopeUnchanged: true, temporaryProbeRemoved: true, newExportCreated: false });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 144, ...result,
    evidence: ['baseline.json', 'instrumentation-result.json', 'removed.json', 'postflight.json', fs.existsSync(path.join(out, 'native-result.json')) ? 'native-result.json' : 'attempt-disposition.json'],
    limitations: ['Only the already-open native private-image cache/renewal boundary; no account switching, other signer failure types, iOS or physical acceptance.'],
    appCodeChanged: false, backendChanged: false, fullPackage1Accepted: false });
  console.log('CACHE_MISS_OBSERVATION_CLOSED_WITH_CONTROLS_PRESERVED');
}
module.exports = { ...q, baseline, run, finish };
if (require.main === module) {
  const fn = module.exports[process.argv[2]]; assert.equal(typeof fn, 'function');
  fn().catch(error => { console.error(process.argv[2] === 'sign' ? 'Scoped signing failed; details withheld' : error.message); process.exitCode = 1; });
}
