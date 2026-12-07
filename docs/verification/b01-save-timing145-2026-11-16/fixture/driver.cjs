const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { q, controls } = require('./b01-profile-renewal145-controls-20261115.cjs');
const out = path.join(q.root, 'docs/verification/b01-save-timing145-2026-11-16');
const fields = {
  'edit-profile-bio': 'STAGING TEST A. Profile save timing check.',
  'edit-profile-about-me': 'Neutral two-field timing check. No new photos.',
};
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
async function capture(name, nodes) {
  const adb = path.join(q.root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
  const result = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], {
    windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6,
  });
  assert.equal(result.stdout.readUInt32BE(0), 0x89504e47);
  fs.writeFileSync(path.join(out, name + '.png'), result.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), nodes, sha256: q.t.base.h.hash(path.join(out, name + '.png')) });
}
async function fill(id, value) {
  assert(Object.hasOwn(fields, id));
  assert.match(value, /^[A-Za-z0-9 .-]+$/);
  await q.nav.find(id);
  const nodes = await q.h.ui();
  const input = nodes.find(n => n.id === id);
  assert.equal(input?.class, 'android.widget.EditText');
  await q.h.tapNode(input);
  await q.h.device('shell', 'input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_A');
  await q.h.device('shell', 'input', 'keyevent', 'KEYCODE_DEL');
  const empty = (await q.h.ui()).find(n => n.id === id);
  assert.equal(empty?.focused, 'true');
  assert.equal(empty.text, '');
  await q.h.device('shell', 'input', 'text', value.replaceAll(' ', '%s'));
  assert.equal((await q.h.ui()).find(n => n.id === id)?.text, value);
  await q.h.device('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  assert.equal((await q.h.ui()).find(n => n.id === id)?.text, value);
}
async function begin() {
  assert(!fs.existsSync(path.join(out, 'before.json')));
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).replace(/^package:/, '').trim();
  const apk = (await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0];
  assert.equal(apk, 'fc0c5faad4d3d170c6ea2d36e2c4e3ed2e69e1c1948ea97e763c4160675f1012');
  const before = await controls();
  assert.equal(before.first.version, 145);
  assert.equal(before.profile.profiles.length, 1);
  assert.equal(before.profile.profiles[0].role, 'member');
  assert(before.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  assert.equal(before.media.photos.filter(p => !p.deleted_at).length, 1);
  assert.equal(before.network.airplane, '0');
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  save('before', { at: new Date().toISOString(), ...before, apk, taskId: 'B01', package: 1,
    scope: 'One previously unmeasured native two-text-field profile save. Existing photo is retained. Monotonic host timing bounds the interval from before ordinary input to fresh visible profile completion; UI-dump overhead is included, not subtracted.',
    notClaimed: ['Exact server latency', 'Physical-device performance', 'Startup performance', 'A numerical speed-budget pass', 'All save paths'],
  });
  await q.nav.editor();
  await q.nav.tap('edit-profile-section-about');
  for (const [id, value] of Object.entries(fields)) await fill(id, value);
  const draft = await q.h.ui();
  for (const [id, value] of Object.entries(fields)) assert.equal(draft.find(n => n.id === id)?.text, value);
  assert.equal(draft.find(n => n.id === 'edit-profile-save')?.enabled, 'true');
  assert.deepEqual(await q.p.profileState(), before.profile);
  await capture('01-prepared-draft', draft);
  save('prepared', { at: new Date().toISOString(), twoFieldsVerified: true, serverUnchanged: true, fields });
  console.log('ONE_NATIVE_TIMING_SAMPLE_PREPARED_NO_SAVE_YET');
}
async function measure() {
  assert(read('prepared').twoFieldsVerified);
  assert(!fs.existsSync(path.join(out, 'measurement.json')));
  const nodes = await q.h.ui();
  for (const [id, value] of Object.entries(fields)) assert.equal(nodes.find(n => n.id === id)?.text, value);
  const button = nodes.find(n => n.id === 'edit-profile-save');
  assert.equal(button?.enabled, 'true');
  const clockStart = new Date().toISOString();
  const start = performance.now();
  await q.h.tapNode(button);
  const inputReturnedMs = performance.now() - start;
  const observations = [];
  let final;
  for (let attempt = 0; attempt < 8 && performance.now() - start < 90000; attempt++) {
    const inspectionStartedMs = performance.now() - start;
    const current = await q.h.ui();
    const inspectionReturnedMs = performance.now() - start;
    const profileVisible = current.some(n => n.id === 'profile-edit-button');
    const errorVisible = current.some(n => n.id === 'android:id/alertTitle' || /Could not (save|upload photos)/.test(n.text ?? ''));
    observations.push({ inspectionStartedMs, inspectionReturnedMs, profileVisible, errorVisible });
    save('observation-' + attempt, { at: new Date().toISOString(), ...observations.at(-1), nodes: current });
    assert(!errorVisible, 'Native save error shown');
    if (profileVisible) { final = current; break; }
    await q.h.delay(250);
  }
  assert(final, 'Profile completion not observed in the bounded measurement window');
  const upperBoundMs = observations.at(-1).inspectionReturnedMs;
  save('measurement', { startedAt: clockStart, at: new Date().toISOString(), sampleCount: 1,
    inputReturnedMs, completionObservedWithinMs: upperBoundMs, observations,
    timingMeaning: 'Conservative host-side upper bound from before adb tap dispatch to a fresh native hierarchy showing profile completion. Includes command transport and observation cost. Not an exact tap-to-render or network latency measurement.',
  });
  await capture('02-saved-profile', final);
  const state = await q.p.profileState(), before = read('before');
  assert.equal(state.profiles[0].bio, fields['edit-profile-bio']);
  assert.equal(state.profiles[0].about, fields['edit-profile-about-me']);
  const expected = structuredClone(before.profile);
  Object.assign(expected.profiles[0], { bio: fields['edit-profile-bio'], about: fields['edit-profile-about-me'], updated_at: state.profiles[0].updated_at });
  assert.deepEqual(state, expected, 'Only the two neutral text fields and ordinary update timestamp may change');
  assert.deepEqual(await q.photo.mediaState(), before.media);
  save('saved-readback', { at: new Date().toISOString(), twoFieldsPersisted: true, otherProfileFieldsUnchanged: true, mediaUnchanged: true });
  await q.nav.editor();
  await q.nav.tap('edit-profile-section-about');
  await q.nav.find('edit-profile-bio');
  const reopened = await q.h.ui();
  for (const [id, value] of Object.entries(fields)) assert.equal(reopened.find(n => n.id === id)?.text, value);
  await capture('03-reopened-fields', reopened);
  save('reopened', { at: new Date().toISOString(), twoFieldsMatched: true });
  console.log(JSON.stringify({ status: 'NATIVE_MEASUREMENT_OBSERVED', completionObservedWithinMs: upperBoundMs, sampleCount: 1, serverReadback: true, reopened: true }));
}
async function cleanup() {
  const before = read('before'), original = before.profile.profiles[0];
  const current = await q.p.profileState();
  const row = current.profiles[0];
  assert([original.bio, fields['edit-profile-bio']].includes(row.bio));
  assert([original.about, fields['edit-profile-about-me']].includes(row.about));
  if (JSON.stringify(current) !== JSON.stringify(before.profile)) {
    const expected = structuredClone(before.profile);
    Object.assign(expected.profiles[0], { bio: row.bio, about: row.about, updated_at: row.updated_at });
    assert.deepEqual(current, expected, 'Do not compensate an unrelated change');
    await q.x.database(async db => {
      await q.x.stage.assertNoOutbound(db);
      const result = await db.query('update public.profiles set bio=$1,about=$2,updated_at=$3 where user_id=$4 and bio=$5 and about=$6 and updated_at=$7 returning user_id',
        [original.bio, original.about, original.updated_at, q.x.stage.member, row.bio, row.about, row.updated_at]);
      assert.equal(result.rowCount, 1);
    }, true);
  }
  assert.deepEqual(await q.p.profileState(), before.profile);
  assert.deepEqual(await q.photo.mediaState(), before.media);
  await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  await q.h.route('kurdlove://profile');
  const restored = await q.p.waitFor(n => n.some(v => v.id === 'profile-edit-button'));
  await capture('04-restored-profile', restored);
  save('cleanup', { at: new Date().toISOString(), passed: true, originalProfileExactlyRestored: true, mediaUnchanged: true,
    method: 'Compare-and-swap compensation of only this test member two text fields and update timestamp, then ordinary process restart to remove the test draft. Not a native deletion or restore acceptance.' });
  console.log('ORIGINAL_PROFILE_RESTORED');
}
async function finish() {
  assert(read('reopened').twoFieldsMatched);
  assert(read('cleanup').passed);
  const before = read('before'), after = await controls();
  for (const key of ['first', 'second', 'settings', 'sessions', 'database', 'profile', 'media', 'sources', 'scopeLock']) assert.deepEqual(after[key], before[key], key);
  for (const key of ['airplane', 'wifi', 'mobileData']) assert.equal(after.network[key], before.network[key], key);
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  save('postflight', { at: new Date().toISOString(), ...after, sourceFilesChecked: Object.keys(after.sources).length, tablesChecked: after.database.tables.length,
    controlsUnchanged: true, profileExactlyRestored: true, mediaUnchanged: true });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', relatedTaskIds: ['B06', 'T20'], package: 1, androidBuild: 145,
    status: 'NATIVE_SAVE_TIMING_OBSERVED_VISUAL_REVIEW_PENDING', accepted: false, measurement: read('measurement'),
    checks: { twoTextFieldsSaved: true, reopened: true, originalDataRestored: true, sourceAndControlsUnchanged: true },
    limitations: ['One measured emulator sample, not a device performance distribution or speed-budget approval.', 'Uncovered startup, resource and long-run requirements remain.', 'Not partial-write, export, account switch, all-language/theme, iOS or physical acceptance.'],
    boundaries: { appCodeChanged: false, newBuild: false, securityChanged: false, productionChanged: false, emailSent: false, payment: false, published: false, package1Complete: false, package2Started: false } });
  console.log('NATIVE_SAVE_TIMING_CONTROLS_PASS');
}
module.exports = { begin, measure, cleanup, finish, out };
if (require.main === module) {
  const action = { begin, measure, cleanup, finish }[process.argv[2]];
  assert(action);
  action().catch(error => { console.error(error.stack); process.exitCode = 1; });
}
