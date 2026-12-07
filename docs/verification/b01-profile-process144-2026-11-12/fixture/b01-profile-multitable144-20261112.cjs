const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const prior = require('./b01-profile-sign144-20261112.cjs');
const q = prior.q, root = q.t.root;
const out = path.join(root, 'docs/verification/b01-profile-multitable144-2026-11-12');
const bio = 'STAGING TEST A. B01 partial field recovery.';
const ideal = 'Neutral staging walk after an explicit retry.';
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json')));
function save(name, value) { assert.match(name, /^[a-z0-9-]+$/); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }
async function capture(name, nodes = []) {
  const adb = path.join(root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
  const r = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 20e6 });
  assert.equal(r.stdout.readUInt32BE(0), 0x89504e47); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.png'), r.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), nodes, sha256: q.t.base.h.hash(path.join(out, name + '.png')) });
  console.log('CAPTURE_' + name);
}
async function section(name, target) {
  await q.nav.find('edit-profile-section-photos', 'up');
  let nodes = await q.h.ui();
  // Collapse only a section whose open controls were actually observed.
  for (const [sectionName, openId] of [['photos','edit-profile-pick-photo'],['about','edit-profile-bio'],['dating','edit-profile-height']]) {
    if (sectionName !== name && nodes.some(n => n.id === openId)) { await q.nav.tap('edit-profile-section-' + sectionName); nodes = await q.h.ui(); }
  }
  if (!nodes.some(n => n.id === target)) await q.nav.tap('edit-profile-section-' + name);
  return q.nav.find(target);
}
async function fill(id, value) {
  assert.match(value, /^[A-Za-z0-9 .]*$/);
  const { node } = await q.nav.find(id); await q.h.tapNode(node); await q.h.delay(900);
  await q.h.device('shell', 'input', 'keycombination', '113', '29');
  await q.h.device('shell', 'input', 'keyevent', '67'); await q.h.delay(300);
  if (value) await q.h.device('shell', 'input', 'text', value.replaceAll(' ', '%s'));
  await q.h.delay(600); let nodes = await q.h.ui(); assert.equal(nodes.find(n => n.id === id)?.text ?? '', value);
  await q.h.device('shell', 'input', 'keyevent', '4'); return q.h.ui();
}
async function begin() {
  const before = await prior.controls(); assert.equal(before.first.version, 144);
  assert.equal(before.profile.profiles[0].role, 'member'); assert(before.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  assert.equal(before.media.photos.filter(p => !p.deleted_at).length, 1);
  assert.equal(await q.h.device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal((await q.h.device('reverse', '--list')).trim(), '');
  save('before', { at: new Date().toISOString(), ...before, scope: 'One missing B01 boundary: native bio write commits before later location/culture/dating calls; suppress encrypted response, retain both neutral edits, explicit retry, reopen and exact restore. Existing ordinary A only; no app/backend code or permission changes.' });
  await capture('01-before'); console.log('BASELINE_READY');
}
async function draft(prefix = '') {
  await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
  await q.h.route('kurdlove://edit-profile'); await q.h.delay(18000);
  await section('about', 'edit-profile-bio'); await capture(prefix + '02-bio-draft', await fill('edit-profile-bio', bio));
  await section('dating', 'edit-profile-height'); await capture(prefix + '03-dating-draft', await fill('edit-profile-ideal-date', ideal));
  assert.deepEqual(await q.p.profileState(), read('before').profile);
  assert.deepEqual(await q.photo.mediaState(), read('before').media);
  const nodes = await q.h.ui(); assert.equal(nodes.find(n => n.id === 'edit-profile-save')?.enabled, 'true');
  save(prefix + 'draft-ready', { at: new Date().toISOString(), twoNeutralFields: true, backendUnchanged: true, bio, ideal });
}
async function interrupted() {
  const nodes = await q.p.waitFor(n => n.some(v => v.text === 'Could not save'));
  assert(nodes.some(n => n.text?.includes('Some changes may already have been saved')));
  await capture('04-partial-error', nodes);
  const state = await q.p.profileState(), before = read('before');
  assert.equal(state.profiles[0].bio, bio);
  for (const table of ['user_locations','kurdish_culture_info','dating_preferences','profile_photos']) assert.deepEqual(state[table], before.profile[table], table);
  assert.deepEqual(await q.photo.mediaState(), before.media);
  save('partial-readback', { at: new Date().toISOString(), passed: true, profile: state, differences: q.p.difference(before.profile,state), firstFieldCommitted: true, laterTablesUnchanged: true, noMediaChanges: true });
  const ok = nodes.find(n => n.id === 'android:id/button1'); assert(ok?.enabled === 'true'); await q.h.tapNode(ok);
  const dating = (await q.nav.find('edit-profile-ideal-date')).nodes; assert.equal(dating.find(n=>n.id==='edit-profile-ideal-date')?.text, ideal);
  await capture('05-dating-retained', dating); await section('about','edit-profile-bio');
  const about = await q.h.ui(); assert.equal(about.find(n=>n.id==='edit-profile-bio')?.text,bio); assert.equal(about.find(n=>n.id==='edit-profile-save')?.enabled,'true');
  await capture('06-bio-retained', about); save('draft-retained',{passed:true,bothFieldsRetained:true,explicitSaveAvailable:true});
}
async function retry() {
  assert(read('partial-readback').passed); assert(read('draft-retained').passed);
  assert.equal(await q.h.device('shell','settings','get','global','http_proxy'),'null'); assert.equal((await q.h.device('reverse','--list')).trim(),'');
  await q.h.delay(2000); assert.deepEqual(await q.p.profileState(),read('partial-readback').profile);
  await q.p.tap('edit-profile-save'); await q.h.delay(15000); await capture('07-explicit-retry');
  const state = await q.p.profileState(); assert.equal(state.profiles[0].bio,bio); assert.equal(state.dating_preferences[0].ideal_date,ideal);
  for(const table of Object.keys(state)) assert.equal(state[table].length,read('before').profile[table].length,table);
  assert.deepEqual(await q.photo.mediaState(),read('before').media);
  save('retry-readback',{at:new Date().toISOString(),passed:true,profile:state,differences:q.p.difference(read('before').profile,state),oneExplicitRetry:true,noNewRowsOrMedia:true});
  await q.h.route('kurdlove://edit-profile'); await q.h.delay(5000);
  await section('about','edit-profile-bio'); const a=await q.h.ui(); assert.equal(a.find(n=>n.id==='edit-profile-bio')?.text,bio); await capture('08-reopened-bio',a);
  await section('dating','edit-profile-height'); const d=(await q.nav.find('edit-profile-ideal-date')).nodes; assert.equal(d.find(n=>n.id==='edit-profile-ideal-date')?.text,ideal); await capture('09-reopened-dating',d);
  save('reopened',{passed:true,bothFieldsReadBackThroughNativeEditor:true});
}
async function restore() {
  const baseline=read('before'), current=await q.p.profileState();
  assert.equal(current.profiles[0].bio,bio); assert.equal(current.dating_preferences[0].ideal_date,ideal);
  await section('dating','edit-profile-height'); await fill('edit-profile-ideal-date',baseline.profile.dating_preferences[0].ideal_date??'');
  await section('about','edit-profile-bio'); await fill('edit-profile-bio',baseline.profile.profiles[0].bio);
  await q.p.tap('edit-profile-save'); await q.h.delay(12000); await capture('10-restored');
  const restored=await q.p.profileState(); assert.deepEqual(restored,baseline.profile); assert.deepEqual(await q.photo.mediaState(),baseline.media);
  save('restore-readback',{at:new Date().toISOString(),passed:true,originalProfileAndMediaRestored:true});
}
async function finish() {
  for(const name of ['partial-readback','draft-retained','retry-readback','reopened','restore-readback']) assert(read(name).passed,name);
  const before=read('before'),after=await prior.controls();
  for(const key of Object.keys(after)) assert.deepEqual(after[key],before[key],key);
  assert.equal(await q.h.device('shell','settings','get','global','http_proxy'),'null'); assert.equal((await q.h.device('reverse','--list')).trim(),'');
  const cut=read('ack-cut'),relay=read('relay-attempt2-final');assert(cut.withheldBytes>0);assert(relay.androidProxyRestored&&relay.temporaryReverseRemoved);
  save('postflight',{at:new Date().toISOString(),...after,allControlsRestored:true});
  save('completion',{at:new Date().toISOString(),taskId:'B01',package:1,status:'PASS_BOUNDED_NATIVE_MULTI_TABLE_PARTIAL_SAVE',accepted:true,androidBuild:144,closesOnly:'Native profile bio commits before later location/culture/dating calls; encrypted acknowledgement withheld, later tables unchanged, truthful partial-save error and both drafts retained, one explicit retry, native reopen, exact restoration.',evidence:['ack-cut.json','partial-readback.json','draft-retained.json','retry-readback.json','reopened.json','restore-readback.json','postflight.json'],limitations:['Only the first profile-write boundary, not every later table boundary.','No export, process death, account switching, iOS or physical device acceptance.'],boundaries:{appCodeChanged:false,backendCodeChanged:false,newBuild:false,productionChanged:false,emailSent:false,payment:false,published:false,fullPackage1Accepted:false}});
  console.log('PASS_BOUNDED_NATIVE_MULTI_TABLE_PARTIAL_SAVE');
}
module.exports={q,root,out,bio,ideal,save,read,capture,begin,draft,draftSecond:()=>draft('attempt2-'),interrupted,retry,restore,finish};
if(require.main===module){const fn=module.exports[process.argv[2]];assert.equal(typeof fn,'function');fn().catch(e=>{console.error(e.stack);process.exitCode=1;});}
