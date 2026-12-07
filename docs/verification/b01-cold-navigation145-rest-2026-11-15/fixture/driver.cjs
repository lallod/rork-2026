const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const base = require('./b01-profile-renewal145-controls-20261115.cjs');
const { q } = base;
const root = q.root;
const dir = path.join(root, 'docs/verification/b01-cold-navigation145-rest-2026-11-15');
const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const save = (name, value) => {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
const has = (nodes, id) => nodes.some(node => node.id === id);
const textIs = (nodes, text) => nodes.some(node => node.text === text);
const cases = {
  settings: {
    uri: 'kurdlove://profile/settings', fallback: '/profile',
    from: nodes => textIs(nodes, 'Settings') && textIs(nodes, 'THEME') && has(nodes, 'settings-row-data-access'),
    to: nodes => has(nodes, 'profile-edit-button') && nodes.some(node => /STAGING TEST A/.test(node.text || '')),
  },
  requests: {
    uri: 'kurdlove://message-requests', fallback: '/messages',
    from: nodes => textIs(nodes, 'Message Requests') && textIs(nodes, 'Review before chatting'),
    to: nodes => has(nodes, 'messages-search-input') && textIs(nodes, 'Messages'),
  },
  likes: {
    uri: 'kurdlove://incoming-likes', fallback: '/swipe',
    from: nodes => textIs(nodes, 'See Who Likes You') && has(nodes, 'incoming-likes-list'),
    to: nodes => has(nodes, 'swipe-filter-button') && has(nodes, 'swipe-incoming-likes-button'),
  },
};
async function controls() {
  const state = await base.controls();
  assert.equal(state.first.version, 145);
  assert.equal(state.profile.profiles[0].role, 'member');
  assert(state.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  const { profile, media, sources, ...rest } = state;
  return { ...rest, profileSha256: sha(JSON.stringify(profile)), mediaSha256: sha(JSON.stringify(media)),
    sourceInventorySha256: sha(JSON.stringify(sources)), sourceCount: Object.keys(sources).length };
}
async function capture(name, nodes) {
  const result = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'],
    { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(result.stdout.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  fs.writeFileSync(path.join(dir, name + '.png'), result.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), pngSha256: sha(result.stdout), nodes });
}
async function until(predicate) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const nodes = await q.h.ui();
    if (predicate(nodes)) return nodes;
    assert(!nodes.some(node => ['auth-email', 'auth-password', 'session-recovery-error'].includes(node.id)), 'Ordinary session unavailable');
    await q.h.delay(1800);
  }
  throw new Error('Expected screen not reached; stop this case without automatic repeat');
}
async function baseline() {
  const state = await controls();
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).trim().replace(/^package:/, '');
  const installedSha256 = (await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0];
  assert.equal(installedSha256, 'fc0c5faad4d3d170c6ea2d36e2c4e3ed2e69e1c1948ea97e763c4160675f1012');
  const nodes = await q.h.ui();
  assert(cases.settings.to(nodes), 'Expected original member profile');
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, installedSha256, state,
    scope: 'Remaining cold direct-entry header returns: Settings, Message Requests, Incoming Likes. No content action or settings change.' });
  await capture('00-before', nodes);
  console.log('REMAINING_COLD_NAVIGATION_BASELINE_READY');
}
async function runCase(name) {
  const test = cases[name]; assert(test);
  const prefix = name === 'settings' ? 'settings-corrected' : name;
  read('baseline');
  assert(!fs.existsSync(path.join(dir, prefix + '-intent.json')), 'Do not repeat a started case');
  const oldPid = (await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim();
  await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  const launch = await q.h.device('shell', 'am', 'start', '-W', '-f', '0x10008000', '-a', 'android.intent.action.VIEW',
    '-d', test.uri, '-n', 'com.kurdlove.app/.MainActivity');
  assert(/Status: ok/.test(launch));
  save(prefix + '-intent', { at: new Date().toISOString(), uri: test.uri, expectedFallback: test.fallback,
    flags: 'NEW_TASK | CLEAR_TASK (0x10008000)', launch, oldPid, noOtherNavigation: true });
  const entry = await until(test.from);
  const newPid = (await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim();
  assert(/^\d+$/.test(newPid) && oldPid !== newPid);
  await capture(prefix + '-01-entry', entry);
  const buttons = entry.filter(node => node.id === 'header-back-button' && node.enabled === 'true');
  assert.equal(buttons.length, 1);
  await q.h.tapNode(buttons[0]);
  const returned = await until(test.to);
  await capture(prefix + '-02-returned', returned);
  assert.equal((await q.h.device('shell', 'pidof', 'com.kurdlove.app')).trim(), newPid);
  assert(!returned.some(node => /Discard changes|Could not|Sign in/.test(node.text || '')));
  save(prefix + '-result', { at: new Date().toISOString(), status: 'NATIVE_RETURN_OBSERVED_VISUAL_REVIEW_PENDING',
    route: test.uri, expectedFallback: test.fallback, oldPid, newPid, nativeTaskCleared: true,
    headerTappedOnce: true, expectedScreenObserved: true, sameProcessAfterReturn: true,
    internalRouterHistoryNotInstrumented: true, noDataOrAccountAction: true });
  console.log(name.toUpperCase() + '_NATIVE_RETURN_OBSERVED');
}
async function finish() {
  for (const name of ['requests', 'likes']) assert(read(name + '-result').expectedScreenObserved);
  assert(fs.existsSync(path.join(dir, 'settings-corrected-observed.png')));
  assert(!fs.existsSync(path.join(dir, 'settings-corrected-result.json')));
  await q.h.route('kurdlove://profile');
  const final = await until(cases.settings.to);
  await capture('04-restored-profile', final);
  const before = read('baseline');
  const after = await controls();
  for (const key of Object.keys(after).filter(key => key !== 'network')) assert.deepEqual(after[key], before.state[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], before.state.network[key]);
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).trim().replace(/^package:/, '');
  assert.equal((await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0], before.installedSha256);
  save('postflight', { at: new Date().toISOString(), status: 'PASS_UNCHANGED_CONTROLS',
    tablesChecked: after.database.tables.length, sourceFilesChecked: after.sourceCount,
    observedReturnCases: ['requests', 'likes'], unresolvedCase: 'Settings cold direct-entry internal history/fallback',
    allTableDigestsUnchanged: true, profileMediaSessionsSettingsIdentitySourcesAndScopeUnchanged: true,
    networkPreserved: true, noExportCreated: true, finalScreen: 'Original ordinary member A profile' });
  console.log('REMAINING_COLD_NAVIGATION_POSTFLIGHT_PASS');
}
if (require.main === module) (async () => {
  const action = process.argv[2];
  if (action === 'baseline') return baseline();
  if (action === 'case') return runCase(process.argv[3]);
  if (action === 'finish') return finish();
  throw new Error('Unknown action');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
