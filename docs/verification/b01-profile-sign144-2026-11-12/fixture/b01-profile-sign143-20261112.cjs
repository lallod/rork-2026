const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const cache = require('./b01-profile-cache143-20261112.cjs');
const { q } = cache;
const out = path.join(q.root, 'docs/verification/b01-profile-sign143-2026-11-12');
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json')));
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
async function capture(name) {
  const adb = path.join(q.root, 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe');
  const image = await exec(adb, ['-s', 'emulator-5570', 'exec-out', 'screencap', '-p'], { windowsHide: true, encoding: 'buffer', timeout: 30000, maxBuffer: 16e6 });
  assert.equal(image.stdout.readUInt32BE(0), 0x89504e47);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.png'), image.stdout, { flag: 'wx' });
  save(name, { at: new Date().toISOString(), sha256: q.t.base.h.hash(path.join(out, name + '.png')), nativeScreenshot: true, uiTreeNotClaimed: true });
}
async function controls() {
  return { ...await q.nav.controls(), profile: await q.p.profileState(), media: await q.photo.mediaState(),
    sources: require('./b01-earlyphotos143-native-20261111.cjs').sources(), scopeLock: q.t.base.h.hash(path.join(q.root, 'docs/plan-lock.json')) };
}
async function probe() {
  assert(!fs.existsSync(path.join(out, 'before.json')));
  assert(cache.read('completion').accepted);
  const before = await controls();
  assert.equal(before.first.version, 143);
  assert.equal(before.profile.profiles[0].role, 'member');
  assert(before.profile.profiles[0].bio.startsWith('STAGING TEST A.'));
  const photos = before.media.photos.filter(v => !v.deleted_at);
  assert.equal(photos.length, 1);
  const photo = photos[0];
  const asset = before.media.assets.find(v => v.id === photo.media_asset_id);
  assert(asset && !asset.deleted_at);
  assert(!before.media.variants.some(v => v.media_asset_id === asset.id && !v.deleted_at));
  const missing = `${q.x.stage.member}/b01-signing-missing-20261112.jpg`;
  const original = await q.x.database(async db => {
    const p = (await db.query('select to_jsonb(t) row from public.profile_photos t where id=$1 and user_id=$2', [photo.id, q.x.stage.member])).rows;
    const a = (await db.query('select to_jsonb(t) row from public.media_assets t where id=$1 and owner_id=$2', [asset.id, q.x.stage.member])).rows;
    assert.equal(p.length, 1); assert.equal(a.length, 1);
    assert.equal(a[0].row.bucket, 'profile-photos');
    assert(!a[0].row.external_url && !p[0].row.external_url);
    assert.equal((await db.query('select count(*)::int n from storage.objects where bucket_id=$1 and name=$2', ['profile-photos', missing])).rows[0].n, 0);
    return { photo: p[0].row, asset: a[0].row };
  });
  save('before', { at: new Date().toISOString(), ...before, original, missing,
    scope: 'One neutral existing test-member photo/asset reference temporarily points to a known absent object. Original object, row IDs, account, permissions, feature flags and schema unchanged. Native profile load only; automatic exact-reference restoration in finally.' });
  let applied = false;
  try {
    await q.x.database(async db => {
      const p = await db.query('update public.profile_photos set storage_path=$1 where id=$2 and user_id=$3 and storage_path=$4', [missing, photo.id, q.x.stage.member, original.photo.storage_path]);
      const a = await db.query('update public.media_assets set storage_path=$1 where id=$2 and owner_id=$3 and storage_path=$4', [missing, asset.id, q.x.stage.member, original.asset.storage_path]);
      assert.equal(p.rowCount, 1); assert.equal(a.rowCount, 1);
    }, true);
    applied = true;
    save('fixture-applied', { at: new Date().toISOString(), photoId: photo.id, assetId: asset.id, referenceFieldsChanged: 2, storageObjectsChanged: 0, securityChanged: false });
    await q.h.device('shell', 'am', 'force-stop', 'com.kurdlove.app');
    await q.h.route('kurdlove://edit-profile');
    await q.h.delay(35000);
    await capture('01-missing-object-load');
    const state = await q.x.database(async db => ({
      photo: (await db.query('select to_jsonb(t) row from public.profile_photos t where id=$1', [photo.id])).rows[0].row,
      asset: (await db.query('select to_jsonb(t) row from public.media_assets t where id=$1', [asset.id])).rows[0].row,
      absentObject: (await db.query('select count(*)::int n from storage.objects where bucket_id=$1 and name=$2', ['profile-photos', missing])).rows[0].n === 0,
    }));
    assert.deepEqual(state.photo, { ...original.photo, storage_path: missing });
    assert.deepEqual(state.asset, { ...original.asset, storage_path: missing });
    assert(state.absentObject);
    save('failure-fixture-readback', { at: new Date().toISOString(), ...state, onlyReferenceFieldsChanged: true, nativeVisualReviewRequired: true });
  } finally {
    if (applied) {
      await q.x.database(async db => {
        const p = await db.query('update public.profile_photos set storage_path=$1 where id=$2 and user_id=$3 and storage_path=$4', [original.photo.storage_path, photo.id, q.x.stage.member, missing]);
        const a = await db.query('update public.media_assets set storage_path=$1 where id=$2 and owner_id=$3 and storage_path=$4', [original.asset.storage_path, asset.id, q.x.stage.member, missing]);
        assert.equal(p.rowCount, 1); assert.equal(a.rowCount, 1);
      }, true);
      assert.deepEqual(await q.p.profileState(), before.profile);
      assert.deepEqual(await q.photo.mediaState(), before.media);
      save('fixture-restored', { at: new Date().toISOString(), passed: true, profileAndMediaExactlyRestored: true, originalStorageObjectUntouched: true });
      console.log('TWO_NEUTRAL_REFERENCE_FIELDS_EXACTLY_RESTORED');
    }
  }
}
async function closeOriginalFailure() {
  const before = read('before');
  assert(read('fixture-restored').passed);
  const after = await q.nav.controls();
  for (const key of ['first', 'second', 'settings', 'sessions', 'database']) assert.deepEqual(after[key], before[key], key);
  for (const key of ['airplane', 'wifi', 'mobileData']) assert.equal(after.network[key], before.network[key], key);
  assert.deepEqual(await q.p.profileState(), before.profile);
  assert.deepEqual(await q.photo.mediaState(), before.media);
  const changed = Object.keys(before.sources).filter(file => q.t.base.h.hash(path.join(q.root, 'rork-2026-main/expo', file)) !== before.sources[file]);
  assert.deepEqual(changed, ['app/edit-profile.tsx']);
  assert.equal(q.t.base.h.hash(path.join(q.root, 'docs/plan-lock.json')), before.scopeLock);
  assert.equal(read('regression-before').failed, 1);
  assert.equal(read('regression-after').failed, 0);
  save('original-build-postflight', { at: new Date().toISOString(), ...after, neutralReferencesExactlyRestored: true,
    profileMediaUnchanged: true, sourceChange: changed, sourceCount: 517, scopeLockUnchanged: true });
  save('original-build-finding', { at: new Date().toISOString(), taskId: 'B01', package: 1,
    status: 'REPRODUCED_EDITOR_LOAD_ERROR_HIDDEN_BY_ACCOUNT_GATE', accepted: false, androidBuild: 143,
    evidence: ['01-missing-object-load.png', '02-after-first-restore.png', 'failure-fixture-readback.json', 'fixture-restored.json', 'regression-before.json', 'regression-after.json', 'original-build-postflight.json'],
    impact: 'A failed private-photo/profile load leaves the editor showing only Loading your profile, without its existing Retry control. The outer account gate returns before the inner error UI.',
    boundedFix: 'Pass current-user error state through the existing account gate only while authenticated; never render a mismatched member form.',
    nativeRetestRequired: true, newTaskIdCreated: false, planScopeChanged: false,
    notClaimed: ['Exact HTTP response status', 'All signer failure types', 'Loss of the member session', 'Photo deletion', 'Package 1 completion'] });
  console.log('ORIGINAL_NEUTRAL_FIXTURE_RESTORED_FINDING_BOUND_TO_B01');
}
async function preflight() {
  await q.x.database(async db => {
    const functions = (await db.query(`select p.proname, pg_get_functiondef(p.oid) as definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='resolve_profile_photo_media'`)).rows;
    const triggers = (await db.query(`select c.relname, t.tgname, pg_get_triggerdef(t.oid) as definition
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('profile_photos','media_assets') and not t.tgisinternal`)).rows;
    const triggerFunctions = (await db.query(`select distinct p.proname, pg_get_functiondef(p.oid) as definition
      from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('profile_photos','media_assets') and not t.tgisinternal`)).rows;
    save('schema-readback', { at: new Date().toISOString(), functions, triggers, triggerFunctions, readOnly: true });
    console.log(JSON.stringify({ functions, triggers, triggerFunctions }, null, 2));
  });
}
module.exports = { q, out, read, save, preflight, probe, capture, controls };
if (require.main === module) {
  const actions = { preflight, probe, closeOriginalFailure, capture: () => capture(process.argv[3]) };
  assert(actions[process.argv[2]]);
  actions[process.argv[2]]().catch(e => { console.error(e.message); process.exitCode = 1; });
}
