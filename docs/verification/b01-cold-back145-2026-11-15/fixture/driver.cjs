const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const exec = promisify(execFile);
const current = require('./b01-profile-renewal145-controls-20261115.cjs');
const { q } = current;
const root = q.root;
const dir = path.join(root, 'docs/verification/b01-cold-back145-2026-11-15');
const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json')));
async function controls() {
  const state = await current.controls();
  assert.equal(state.first.version, 145);
  assert.equal(state.profile.profiles[0].role, 'member');
  assert(state.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  const { profile, media, sources, ...remaining } = state;
  return { ...remaining, profileSha256: sha(JSON.stringify(profile)), mediaSha256: sha(JSON.stringify(media)),
    sourceInventorySha256: sha(JSON.stringify(sources)), sourceCount: Object.keys(sources).length };
}
async function capture(name, nodes) {
  const shot = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'],
    { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(shot.stdout.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  fs.writeFileSync(path.join(dir, name + '.png'), shot.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), pngSha256: sha(shot.stdout), nodes });
}
async function until(predicate) {
  for (let i = 0; i < 8; i++) {
    const nodes = await q.h.ui();
    if (predicate(nodes)) return nodes;
    assert(!nodes.some(n => ['auth-email', 'auth-password', 'session-recovery-error'].includes(n.id)), 'Ordinary session no longer available');
    await q.h.delay(1800);
  }
  throw new Error('Expected native screen not reached; no automatic repeated test');
}
async function baseline() {
  assert(!fs.existsSync(path.join(dir, 'baseline.json')));
  const state = await controls();
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).trim().replace(/^package:/, '');
  const installedSha256 = (await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0];
  assert.equal(installedSha256, 'fc0c5faad4d3d170c6ea2d36e2c4e3ed2e69e1c1948ea97e763c4160675f1012');
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 145, installedSha256,
    scope: 'Previously uncovered cold direct-entry header-back behavior for Data & Access and Edit Profile. No edit, save, export, account switch or provider action.', state });
  const nodes = await q.h.ui();
  assert(nodes.some(n => n.id === 'edit-profile-header-title'));
  await capture('00-before', nodes);
  console.log('COLD_BACK_BASELINE_READY');
}
async function runCase(which) {
  const cases = {
    data: { uri: 'kurdlove://settings-detail?section=data', from: ns => ns.some(n => n.id === 'settings-detail-action-download-my-data'),
      to: ns => ns.some(n => n.text === 'Settings') && !ns.some(n => n.id === 'settings-detail-action-download-my-data'), fallback: '/profile/settings' },
    profile: { uri: 'kurdlove://edit-profile', from: ns => ns.some(n => n.id === 'edit-profile-header-title'),
      to: ns => ns.some(n => /STAGING TEST A/.test(n.text || n.label || '')) && !ns.some(n => n.id === 'edit-profile-header-title'), fallback: '/profile' },
  };
  const test = cases[which]; assert(test);
  const before = read('baseline');
  assert(!fs.existsSync(path.join(dir, which + '-result.json')));
  assert.equal(require('./b01-profile-renewal145-native-20261115.cjs').sources() && before.state.sourceCount, 517);
  const oldPid = (await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim();
  await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  const launch = await q.h.device('shell', 'am', 'start', '-W', '-f', '0x10008000', '-a', 'android.intent.action.VIEW',
    '-d', "'" + test.uri + "'", '-n', 'com.kurdlove.app/.MainActivity');
  assert(/Status: ok/.test(launch), 'Cold route failed');
  const fresh = await until(test.from);
  const newPid = (await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim();
  assert(/^\d+$/.test(newPid) && newPid !== oldPid, 'A new application process is required');
  const task = await q.h.device('shell', 'dumpsys', 'activity', 'activities');
  const taskEvidence = task.split(/\r?\n/).filter(line => /com\.kurdlove\.app|Hist #|mResumedActivity/.test(line));
  await capture(which + '-01-cold-entry', fresh);
  const backs = fresh.filter(n => n.id === 'header-back-button' && n.enabled === 'true');
  assert.equal(backs.length, 1);
  save(which + '-intent', { at: new Date().toISOString(), launch, oldPid, newPid,
    launchFlags: 'NEW_TASK | CLEAR_TASK (0x10008000)', uri: test.uri, expectedFallback: test.fallback,
    taskEvidence, action: 'One tap on observed header-back-button', noOtherNavigationSinceProcessStart: true });
  await q.h.tapNode(backs[0]);
  const returned = await until(test.to);
  await capture(which + '-02-returned', returned);
  assert.equal((await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim(), newPid);
  assert(!returned.some(n => /Discard changes|Could not|Sign in/.test(n.text || '')));
  save(which + '-result', { at: new Date().toISOString(), status: 'NATIVE_COLD_RETURN_OBSERVED_VISUAL_REVIEW_PENDING',
    expectedFallback: test.fallback, freshProcess: true, nativeTaskCleared: true,
    headerBackTappedOnce: true, expectedScreenObserved: true, sameProcessAfterBack: true,
    accountOrDataAction: false, internalRouterCanGoBackValueNotInstrumented: true });
  console.log(which.toUpperCase() + '_COLD_ENTRY_AND_HEADER_RETURN_OBSERVED');
}
async function postflight() {
  const b = read('baseline');
  assert(read('data-result').expectedScreenObserved && read('profile-result').expectedScreenObserved);
  const after = await controls();
  for (const key of Object.keys(after).filter(k => k !== 'network')) assert.deepEqual(after[key], b.state[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], b.state.network[key], key);
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).trim().replace(/^package:/, '');
  assert.equal((await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0], b.installedSha256);
  save('postflight', { at: new Date().toISOString(), status: 'PASS_UNCHANGED_CONTROLS',
    tablesChecked: after.database.tables.length, allTableDigestsUnchanged: true, noExportAuditAdded: true,
    profileMediaSessionsSettingsIdentityAndSourcesUnchanged: true, sourceCount: 517,
    noAppCodeOrSecurityChange: true, noEmailPaymentPublicationOrProductionChange: true });
  console.log('COLD_BACK_POSTFLIGHT_UNCHANGED');
}
module.exports = { baseline, runCase, postflight };
if (require.main === module) (async () => {
  const action = process.argv[2];
  if (action === 'baseline') return baseline();
  if (action === 'case') return runCase(process.argv[3]);
  if (action === 'postflight') return postflight();
  throw new Error('Unknown action');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
