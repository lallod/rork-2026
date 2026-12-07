const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Module = require('node:module');
const current = require('./b01-profile-renewal145-controls-20261115.cjs');
let source = fs.readFileSync(path.join(__dirname, 'b01-package1-partial139-20261109.cjs'), 'utf8');
const replace = (a, b) => { assert(source.includes(a), a); source = source.replaceAll(a, () => b); };
replace('b01-package1-partial139-2026-11-09', 'b01-secondphoto145-2026-11-15');
replace('KurdLove-B01-Partial139-20261109', 'KurdLove-B01-Second145-20261115');
replace("require('./b01-profile-priority139-native-20261109.cjs')", "require('./b01-profile-renewal145-native-20261115.cjs')");
replace('controls.first.version,139', 'controls.first.version,145');
replace('assert.equal(controls.second.version,129);', 'assert.equal(controls.second,null);');
replace('STAGING TEST A. B01 later retry.', 'STAGING TEST A. B01 second-photo retry.');
replace('Neutral staging text retained until explicit retry.', 'Neutral second-photo acknowledgement test.');
replace("read('attempt2-before')", "read('before')");
replace('suppress final photo-commit acknowledgement and recovery reads', 'suppress second new photo insertion acknowledgement and recovery reads');
replace("await nav.tap('edit-profile-pick-photo');await capture('03-picker');", "await nav.tap('edit-profile-pick-photo');await p.waitFor(n=>n.some(v=>v.text==='Photos'&&v.selected==='true')||n.some(v=>v.label?.startsWith('Photo taken on')));await capture('03-picker');");
replace('await h.delay(90000);', 'await h.delay(1800);');
replace('Stop unreliable cleanup UI driver: first section toggle hid fields, then a missing leading character was caught before Save. Only known test mutations restored from baseline; no new acceptance test.', 'Exact compensated restoration of only this test, preserving previous rows and normal retention. Not a native cleanup-save acceptance.');
replace('if(require.main===module)', 'if(false)');
const loaded = new Module(__filename, module);
loaded.filename = __filename;
loaded.paths = module.paths;
loaded._compile(source, __filename);
const q = loaded.exports;
const fields = { 'edit-profile-bio': 'STAGING TEST A. B01 second-photo retry.', 'edit-profile-about-me': 'Neutral second-photo acknowledgement test.' };
async function begin() {
  const installed = (await q.h.device('shell', 'pm', 'path', 'com.kurdlove.app')).replace(/^package:/, '').trim();
  const digest = (await q.h.device('shell', 'sha256sum', installed)).split(/\s/)[0];
  assert.equal(digest, 'fc0c5faad4d3d170c6ea2d36e2c4e3ed2e69e1c1948ea97e763c4160675f1012');
  await q.begin();
}
async function open() {
  await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  await q.h.route('kurdlove://edit-profile');
  await q.p.waitFor(n => n.some(v => v.id === 'edit-profile-header-title') && n.some(v => v.id === 'edit-profile-remove-photo-0'));
  await q.capture('01a-editor');
}
async function interrupted() {
  const nodes = await q.p.waitFor(n => n.some(v => v.text === 'Could not upload photos'));
  await q.capture('05-interrupted', nodes);
  assert(nodes.some(n => n.text?.includes('Your draft is still here')));
  const added = q.additions(await q.photo.mediaState());
  for (const k of ['photos', 'assets', 'objects']) assert.equal(added[k].length, 2, k);
  assert.equal(added.queue.length, 0);
  const now = await q.p.profileState();
  for (const k of ['profiles', 'kurdish_culture_info', 'dating_preferences', 'user_locations']) assert.deepEqual(now[k], q.read('before').profile[k]);
  const cut = q.read('ack-cut');
  assert.equal(cut.photoRowsAtCut, 2); assert.equal(cut.objectRowsAtCut, 2); assert(cut.withheldBytes > 0);
  q.save('interrupted-readback', { at: new Date().toISOString(), passed: true, added, textFieldsNotCommitted: true, unavailableRecoveryRead: true });
  const ok = nodes.find(n => n.id === 'android:id/button1' || n.text === 'OK'); assert(ok);
  await q.h.tapNode(ok);
  const draft = await q.capture('06-draft-retained');
  assert.equal(q.photo.photos(draft).length, 3);
  assert.equal(draft.find(n => n.id === 'edit-profile-save')?.enabled, 'true');
  await q.nav.tap('edit-profile-section-about'); await q.nav.find('edit-profile-bio');
  const text = await q.capture('07-text-retained');
  for (const [id, value] of Object.entries(fields)) assert.equal(text.find(n => n.id === id)?.text, value);
  await q.nav.find('edit-profile-section-photos', 'up'); await q.nav.tap('edit-profile-section-photos');
}
async function retry() {
  assert(q.read('interrupted-readback').passed);
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  const beforeRetry = q.additions(await q.photo.mediaState());
  assert.deepEqual(beforeRetry, q.read('interrupted-readback').added);
  const button = (await q.h.ui()).find(n => n.id === 'edit-profile-save'); assert.equal(button?.enabled, 'true');
  await q.h.tapNode(button);
  const nodes = await q.p.waitFor(n => n.some(v => v.id === 'profile-edit-button' || v.id === 'android:id/alertTitle'));
  await q.capture('08-retry-result', nodes); assert(nodes.some(n => n.id === 'profile-edit-button'));
  const added = q.additions(await q.photo.mediaState());
  for (const k of ['photos', 'assets', 'objects']) assert.deepEqual(added[k].map(v => v.id).sort(), beforeRetry[k].map(v => v.id).sort(), k + ' identities must be reused');
  assert.equal(added.queue.length, 0);
  const profile = await q.p.profileState();
  assert.equal(profile.profiles[0].bio, fields['edit-profile-bio']); assert.equal(profile.profiles[0].about, fields['edit-profile-about-me']);
  q.save('retry-readback', { at: new Date().toISOString(), passed: true, added, bothPhotoIdentitiesReused: true, noAdditionalAssetsOrObjects: true, twoFieldsPersisted: true, explicitRetryCount: 1 });
  await q.nav.editor();
  const photos = await q.capture('09-reopened-photos'); assert.equal(q.photo.photos(photos).length, 3);
  await q.nav.tap('edit-profile-section-about'); await q.nav.find('edit-profile-bio');
  const text = await q.capture('10-reopened-text');
  for (const [id, value] of Object.entries(fields)) assert.equal(text.find(n => n.id === id)?.text, value);
  q.save('reopened', { at: new Date().toISOString(), passed: true, photos: 3, textFields: 2 });
}
async function finish() {
  for (const f of ['interrupted-readback', 'retry-readback', 'reopened', 'cleanup']) assert(q.read(f).passed);
  const before = q.read('before'), after = await current.controls(), added = q.read('cleanup').added;
  for (const k of ['first', 'second', 'settings', 'sessions', 'sources', 'scopeLock']) assert.deepEqual(after[k], before[k], k);
  assert.deepEqual(after.database.settings, before.database.settings);
  const map = { 'public.profile_photos': added.photos, 'public.media_assets': added.assets, 'public.media_deletion_queue': added.queue, 'storage.objects': added.objects };
  const changes = after.database.tables.filter(row => JSON.stringify(row) !== JSON.stringify(before.database.tables.find(v => v.name === row.name)));
  const checks = await q.x.database(async db => {
    const result = [];
    for (const row of changes) {
      assert(map[row.name]?.length, row.name);
      const old = before.database.tables.find(v => v.name === row.name), ids = map[row.name].map(v => v.id);
      assert.equal(row.rows - old.rows, ids.length);
      const kept = (await db.query(`select count(*)::int as rows,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from ${row.name} t where not(id=any($1::uuid[]))`, [ids])).rows[0];
      assert.deepEqual(kept, { rows: old.rows, digest: old.digest });
      result.push({ table: row.name, neutralRows: ids.length, priorRowsUnchanged: true });
    }
    return result;
  });
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  const relay = q.read('relay-final'); assert(relay.rejected > 0 && relay.androidProxyRestored && relay.temporaryReverseRemoved);
  q.save('postflight', { at: new Date().toISOString(), ...after, checks, tablesChecked: after.database.tables.length, sourceFilesChecked: Object.keys(after.sources).length, networkRestored: true });
  q.save('completion', { at: new Date().toISOString(), taskId: 'B01', relatedTaskIds: ['A03', 'A04'], package: 1, status: 'NATIVE_SECOND_PHOTO_ACK_RETRY_OBSERVED_VISUAL_REVIEW_PENDING', accepted: false, androidBuild: 145, scope: 'Second of two new profile photo insertions committed before lost response and unavailable recovery. One explicit retry, stable photo/asset/object IDs, two text fields persisted, reopened, test data restored.', evidence: ['before.json', 'draft-ready.json', 'ack-cut.json', 'interrupted-readback.json', 'relay-final.json', 'retry-readback.json', 'reopened.json', 'cleanup.json', 'postflight.json'], checks, limitations: ['Not account switch, all other partial writes, export, iOS or physical acceptance.', 'Two removed neutral test photos retain normal 14-day deletion history; physical purge is not claimed.', 'Cleanup is an exact compensated test-data restoration, not native deletion acceptance.'], boundaries: { appCodeChanged: false, newBuild: false, productionChanged: false, securityChanged: false, emailSent: false, payment: false, published: false, package1Complete: false, package2Started: false } });
  console.log('SECOND_PHOTO_NATIVE_CONTROLS_PASS');
}
module.exports = { ...q, begin, open, interrupted, retry, finish };
if (require.main === module) {
  const [mode, ...args] = process.argv.slice(2);
  const actions = { begin, open, draft: q.draft, select: () => q.select(args), inspect: () => q.capture(args[0]), interrupted, retry, cleanup: q.cleanup, finish };
  assert(actions[mode]); actions[mode]().catch(e => { console.error(e.stack); process.exitCode = 1; });
}
