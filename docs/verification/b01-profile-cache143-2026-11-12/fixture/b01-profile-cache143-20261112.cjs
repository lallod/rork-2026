const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const q = require('./b01-package1-process143retry-20261112.cjs');
const { h, p, t, x, root } = q;
const folder = 'docs/verification/b01-profile-cache143-2026-11-12';
const out = path.join(root, folder);
const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json')));
const save = (name, value) => {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const online = n => Boolean(n.activeDefaultNetwork && !/^(none|null|-1)$/i.test(n.activeDefaultNetwork));
const radio = n => ({ airplane: n.airplane, wifi: n.wifi, mobileData: n.mobileData });
async function capture(name, nodes) {
  nodes ??= await h.ui();
  const image = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(image.stdout.readUInt32BE(0), 0x89504e47);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.png'), image.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), nodes });
  console.log(JSON.stringify({ capture: name, nodes: nodes.filter(n => n.text || n.label).map(n => ({ id: n.id, text: n.text, label: n.label, enabled: n.enabled, bounds: n.bounds })) }));
  return nodes;
}
async function controls() {
  return { ...await q.nav.controls(), sources: require('./b01-earlyphotos143-native-20261111.cjs').sources(), scopeLock: t.base.h.hash(path.join(root, 'docs/plan-lock.json')) };
}
async function begin() {
  assert(!fs.existsSync(path.join(out, 'before.json')));
  const before = await controls();
  assert.equal(before.first.version, 143);
  assert.equal(before.network.airplane, '0');
  assert(online(before.network));
  const profile = await p.profileState(), media = await q.photo.mediaState();
  assert.equal(profile.profiles[0].role, 'member');
  assert(profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  assert.equal(media.photos.filter(v => !v.deleted_at).length, 1);
  save('before', { at: new Date().toISOString(), ...before, profile, media, taskId: 'B01', package: 1,
    scope: 'Native existing neutral profile photo after Settings Clear cache, old process termination and natural five-minute signing lifetime; offline load error then online recovery. No full-data clear, account switch or signed URL extraction.',
    notRepeated: ['Previous chat-image cache case', 'Ordinary unchanged cold-start tests', 'Accepted upload/process-death cases'],
    limitations: ['No claim about individual token server denial, continuously open-screen refresh, logout cache revocation, all signing failures or iOS.'] });
  await q.nav.editor();
  const nodes = await capture('01-original-photo');
  assert.equal(q.photo.photos(nodes).length, 1);
  const previousPid = await h.device('shell', 'pidof', 'com.kurdlove.app');
  assert(previousPid);
  await h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  assert.equal((await h.device('shell', 'sh', '-c', "'pidof com.kurdlove.app || true'")).trim(), '');
  const stoppedAt = Date.now();
  save('process-stopped', { at: new Date(stoppedAt).toISOString(), previousPid, noAppProcess: true, userDataCleared: false,
    bootId: await h.device('shell', 'cat', '/proc/sys/kernel/random/boot_id'),
    uptimeSeconds: Number((await h.device('shell', 'cat', '/proc/uptime')).split(/\s/)[0]),
    notBeforeUtc: new Date(stoppedAt + 310000).toISOString(), individualSignedUrlNotRead: true });
  await h.device('shell', 'am', 'start', '-a', 'android.settings.APPLICATION_DETAILS_SETTINGS', '-d', 'package:com.kurdlove.app');
  await h.delay(1800);
  await capture('02-app-info');
}
async function restoreNetwork() {
  const before = read('before').network;
  await h.device('shell', 'svc', 'data', before.mobileData === '1' ? 'enable' : 'disable');
  await h.device('shell', 'svc', 'wifi', before.wifi === '1' ? 'enable' : 'disable');
  for (let i = 0; i < 12; i++) {
    const current = await x.prior.networkState();
    if (JSON.stringify(radio(current)) === JSON.stringify(radio(before)) && online(current)) return current;
    await h.delay(1500);
  }
  throw Error('Original radio state not restored');
}
async function clearCache() {
  const nodes = await h.ui();
  assert.equal(nodes.find(n => n.id === 'com.android.settings:id/entity_header_title')?.text, 'KurdLove');
  const button = nodes.find(n => n.id === 'com.android.settings:id/button2');
  assert.equal(button?.text, 'Clear cache'); assert.equal(button.enabled, 'true');
  await h.tapNode(button);
  await h.delay(1500);
  const after = await capture('04-cache-cleared');
  const index = after.findIndex(n => n.text === 'Cache'); assert(index >= 0);
  const value = after.slice(index + 1).find(n => n.id === 'android:id/summary')?.text;
  assert.match(value, /^0 (?:B|bytes?)$/);
  assert.equal((await h.device('shell', 'sh', '-c', "'pidof com.kurdlove.app || true'")).trim(), '');
  save('cache-cleared', { at: new Date().toISOString(), passed: true, beforeCache: '360 MB', afterCache: value,
    onlyClearCacheTapped: true, clearStorageTapped: false, originalAppProcessNotRunning: true,
    deviceUIEvidence: ['03-storage-before.json', '04-cache-cleared.json'] });
  console.log('ONLY_APP_CACHE_CLEARED_CONFIRMED');
}
async function confirmClearedCache() {
  const after = read('04-cache-cleared').nodes;
  const index = after.findIndex(n => n.text === 'Cache'); assert(index >= 0);
  const value = after.slice(index + 1).find(n => n.id === 'android:id/summary')?.text;
  assert.equal(value, '0 byte');
  assert.equal(after.find(n => n.id === 'com.android.settings:id/button2')?.enabled, 'false');
  assert.equal((await h.device('shell', 'sh', '-c', "'pidof com.kurdlove.app || true'")).trim(), '');
  save('cache-cleared', { at: new Date().toISOString(), passed: true, beforeCache: '360 MB', afterCache: value,
    onlyClearCacheTapped: true, clearStorageTapped: false, originalAppProcessNotRunning: true,
    observationOnlyNoRepeatedClear: true, byteIdenticalUserDataNotClaimed: true,
    harnessNote: 'First readback expected 0 B; actual Android label is 0 byte. The preserved UI proves the single clear action completed.',
    deviceUIEvidence: ['03-storage-before.json', '04-cache-cleared.json'] });
  console.log('EXISTING_ZERO_BYTE_CACHE_OBSERVATION_CONFIRMED');
}
async function offline() {
  const stopped = read('process-stopped');
  assert(Date.now() >= Date.parse(stopped.notBeforeUtc), 'Natural lifetime boundary not yet reached');
  assert(read('cache-cleared').passed);
  assert.equal((await h.device('shell', 'sh', '-c', "'pidof com.kurdlove.app || true'")).trim(), '');
  assert.equal(await h.device('shell', 'cat', '/proc/sys/kernel/random/boot_id'), stopped.bootId);
  const uptime = Number((await h.device('shell', 'cat', '/proc/uptime')).split(/\s/)[0]);
  assert(uptime - stopped.uptimeSeconds >= 310);
  assert(Math.abs((Date.now() - Date.parse(stopped.at)) / 1000 - (uptime - stopped.uptimeSeconds)) < 30);
  try {
    await h.device('shell', 'svc', 'wifi', 'disable');
    await h.device('shell', 'svc', 'data', 'disable');
    let network;
    for (let i = 0; i < 10; i++) { network = await x.prior.networkState(); if (!online(network) && network.wifi === '0' && network.mobileData === '0') break; await h.delay(1000); }
    assert(!online(network)); assert.equal(network.wifi, '0'); assert.equal(network.mobileData, '0');
    save('offline-network', { at: new Date().toISOString(), network, naturalElapsedSeconds: uptime - stopped.uptimeSeconds });
    await h.device('shell', 'am', 'start', '-n', 'com.kurdlove.app/.MainActivity');
    await h.delay(20000);
    const nodes = await p.waitFor(n => n.some(v => v.id === 'live-current-user-retry' || /Could not load (your )?profile/i.test(v.text || '')));
    await capture('05-offline-load-result', nodes);
    assert(!nodes.some(n => n.id === 'profile-edit-button' || n.id?.startsWith('edit-profile-primary-photo-')));
    assert.deepEqual(await p.profileState(), read('before').profile);
    assert.deepEqual(await q.photo.mediaState(), read('before').media);
    save('offline-readback', { at: new Date().toISOString(), passed: true, loadErrorObserved: true, noSuccessfulProfileScreen: true, profileAndMediaUnchanged: true,
      scope: 'Cold empty-cache profile load without network, not an isolated signing-endpoint failure.' });
  } finally {
    const network = await restoreNetwork();
    save('network-restored', { at: new Date().toISOString(), network, radioSettingsRestored: true });
    console.log('ORIGINAL_EMULATOR_NETWORK_RESTORED');
  }
}
async function recover() {
  assert(read('offline-readback').passed);
  assert(read('retry-network-restored').radioSettingsRestored);
  const nodes = await capture('06-online-before-retry');
  const retry = nodes.find(n => n.id === 'session-recovery-retry') ?? nodes.find(n => n.id === 'live-current-user-retry');
  if (retry) {
    assert.equal(retry.enabled, 'true');
    await h.tapNode(retry);
  } else {
    assert(nodes.some(n => n.id === 'bottom-nav-profile'), 'Expected retry or existing member navigation');
  }
  await h.delay(18000);
  await p.waitFor(n => !n.some(v => ['live-current-user-retry', 'session-recovery-retry'].includes(v.id)) && n.some(v => v.id === 'bottom-nav-profile'));
  await q.nav.editor();
  const ready = await capture('07-recovered-photo');
  assert.equal(q.photo.photos(ready).length, 1);
  assert.deepEqual(await p.profileState(), read('before').profile);
  assert.deepEqual(await q.photo.mediaState(), read('before').media);
  save('recovery-readback', { at: new Date().toISOString(), passed: true, oneExplicitRetry: Boolean(retry), recoveredOnReconnect: !retry, oneOriginalPhotoReference: true, noProfileOrMediaMutation: true, visualPhotoReviewRequired: true });
}
async function confirmRecoveryAfterNavigation() {
  assert(read('offline-readback').passed);
  assert(read('retry-network-restored').radioSettingsRestored);
  assert(read('06b-online-retry-result').nodes.some(n => n.id === 'welcome-login'));
  const nodes = await h.ui();
  assert(nodes.some(n => n.id === 'bottom-nav-profile'), 'Existing member navigation required; do not create a new session');
  await q.nav.editor();
  const ready = await capture('07-recovered-photo');
  assert.equal(q.photo.photos(ready).length, 1);
  assert.deepEqual(await p.profileState(), read('before').profile);
  assert.deepEqual(await q.photo.mediaState(), read('before').media);
  assert.deepEqual(await t.base.prior.state(), read('before').sessions);
  save('recovery-readback', { at: new Date().toISOString(), passed: true, oneExplicitRetry: true, recoveredOnReconnect: false,
    explicitNavigationAfterRetry: true, automaticReturnToMemberNavigationAccepted: false,
    oneOriginalPhotoReference: true, noProfileOrMediaMutation: true, sessionMetadataUnchanged: true, visualPhotoReviewRequired: true,
    harnessNote: 'Online retry returned to the public welcome route. A subsequent normal member deep link opened the authenticated feed; then the profile editor was opened. No new sign-in, token injection, reinstall or data clear occurred.' });
}
async function confirmRecoveryFromImage() {
  const review = read('visual-review');
  assert(review.originalNeutralPhotoVisible && review.editorVisible && review.photoCount === 1);
  assert.equal(review.imageSha256, t.base.h.hash(path.join(out, '07-recovered-photo.png')));
  assert(read('offline-readback').passed);
  assert(read('retry-network-restored').radioSettingsRestored);
  assert(read('06b-online-retry-result').nodes.some(n => n.id === 'welcome-login'));
  assert.deepEqual(await p.profileState(), read('before').profile);
  assert.deepEqual(await q.photo.mediaState(), read('before').media);
  assert.deepEqual(await t.base.prior.state(), read('before').sessions);
  save('recovery-readback', { at: new Date().toISOString(), passed: true, oneExplicitRetry: true, recoveredOnReconnect: false,
    explicitNavigationAfterRetry: true, automaticReturnToMemberNavigationAccepted: false,
    oneOriginalPhotoReference: true, noProfileOrMediaMutation: true, sessionMetadataUnchanged: true, visualPhotoReviewCompleted: true,
    harnessNote: 'Online retry returned to welcome. A normal member deep link opened authenticated feed, followed by the profile editor. Two fresh UI-tree requests failed; further requests stopped. Direct screenshots were inspected instead. No new sign-in, token injection, reinstall or data clear occurred.' });
}
async function offlineSessionRetry() {
  assert(read('network-restored').radioSettingsRestored);
  assert(read('05a-after-restored-network').nodes.some(n => n.id === 'session-recovery-retry'));
  try {
    await h.device('shell', 'svc', 'wifi', 'disable');
    await h.device('shell', 'svc', 'data', 'disable');
    let network;
    for (let i = 0; i < 10; i++) { network = await x.prior.networkState(); if (!online(network) && network.wifi === '0' && network.mobileData === '0') break; await h.delay(1000); }
    assert(!online(network)); assert.equal(network.wifi, '0'); assert.equal(network.mobileData, '0');
    save('offline-session-network', { at: new Date().toISOString(), network });
    const nodes = await h.ui();
    const retry = nodes.find(n => n.id === 'session-recovery-retry'); assert.equal(retry?.enabled, 'true');
    await h.tapNode(retry);
    await h.delay(18000);
    const result = await p.waitFor(n => n.some(v => v.text === 'Connection needed') && n.some(v => v.id === 'session-recovery-retry' && v.enabled === 'true'));
    await capture('05b-offline-session-retry', result);
    assert(!result.some(n => n.id === 'bottom-nav-profile' || n.id === 'profile-edit-button' || n.id?.startsWith('edit-profile-primary-photo-')));
    assert.deepEqual(await p.profileState(), read('before').profile);
    assert.deepEqual(await q.photo.mediaState(), read('before').media);
    save('offline-readback', { at: new Date().toISOString(), passed: true, connectionGateObservedWithRadiosOff: true,
      offlineSessionRetryCount: 1, noMemberProfileOrPhotoControls: true, retryReenabled: true, profileAndMediaUnchanged: true,
      firstAttemptDisposition: 'Initial driver waited for the later profile-fetch gate, but the actual app stopped at session-recovery-retry. Its first screenshot followed network restoration, so initial offline error timing is not accepted.',
      scope: 'Observed offline session retry after the same empty-cache cold start, not an isolated signing-endpoint failure.' });
  } finally {
    const network = await restoreNetwork();
    save('retry-network-restored', { at: new Date().toISOString(), network, radioSettingsRestored: true });
    console.log('ORIGINAL_EMULATOR_NETWORK_RESTORED_AFTER_SCOPED_RETRY');
  }
}
async function finish() {
  const before = read('before');
  assert(read('recovery-readback').passed);
  assert(read('visual-review').originalNeutralPhotoVisible);
  const after = await controls();
  for (const key of ['first', 'second', 'settings', 'database', 'sessions', 'sources', 'scopeLock']) assert.deepEqual(after[key], before[key], key);
  assert.deepEqual(radio(after.network), radio(before.network)); assert(online(after.network));
  assert.deepEqual(await p.profileState(), before.profile);
  assert.deepEqual(await q.photo.mediaState(), before.media);
  await capture('08-restored-editor', []);
  save('postflight', { at: new Date().toISOString(), ...after, profileMediaUnchanged: true, radioSettingsRestored: true });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', relatedTaskIds: ['A04', 'B02'], package: 1,
    status: 'PASS_BOUNDED_PROFILE_COLD_CACHE_OFFLINE_RECOVERY', accepted: true, androidBuild: 143,
    closesOnly: 'Existing neutral profile photo after Android Clear cache, app-process termination, natural five-minute boundary, session verification gate, one observed offline session retry and online recovery with explicit navigation after retry. Original member/profile/photo restored and unchanged.',
    explicitRetryUsed: read('recovery-readback').oneExplicitRetry,
    sourceControls: 517, tableControls: after.database.tables.length, secondEmulatorTested: false,
    evidence: ['before.json', '01-original-photo.png', 'process-stopped.json', 'cache-cleared.json', 'offline-network.json', '05a-after-restored-network.json', 'offline-session-network.json', '05b-offline-session-retry.png', 'offline-readback.json', 'network-restored.json', 'retry-network-restored.json', '06-online-before-retry.png', '06b-online-retry-result.png', '06d-member-route-screen.png', 'online-retry-state.json', 'bounded-log-summary.json', '07-recovered-photo.png', 'recovery-readback.json', 'visual-review.json', 'postflight.json'],
    limitations: [...before.limitations, 'Five-minute boundary measured from the old process stopping; individual signed tokens and their server status were not extracted or observed.', 'The initial offline screen was captured only after network restoration; only the subsequent explicit offline session retry has verified offline UI evidence.', 'Automatic return to member navigation after online retry is not accepted. The welcome route remained; explicit member navigation opened authenticated content without a new sign-in.', 'No proof of the exact image-cache deletion lifetime after logout or profile-access revocation.'],
    boundaries: { productCodeChanged: false, backendWrites: false, securityChanged: false, newBuild: false, appDataCleared: false, productionChanged: false, emailSent: false, purchased: false, published: false, fullPackage1Accepted: false, package2Started: false } });
  console.log('PASS_BOUNDED_PROFILE_COLD_CACHE_OFFLINE_RECOVERY');
}
module.exports = { q, out, read, save, capture, begin, offline, recover, finish, restoreNetwork };
if (require.main === module) {
  const actions = { begin, clearCache, confirmClearedCache, offline, offlineSessionRetry, recover, confirmRecoveryAfterNavigation, confirmRecoveryFromImage, finish, inspect: () => capture(process.argv[3]) };
  assert(actions[process.argv[2]]);
  actions[process.argv[2]]().catch(error => { console.error(error.message); process.exitCode = 1; });
}
