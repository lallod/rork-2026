const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const control = require('./b01-profile-sign144-20261112.cjs');
const q = control.q;
const root = q.root;
const folder = 'docs/verification/b01-profile-removed-reference144-2026-11-15';
const out = path.join(root, folder);
const priorFolder = 'docs/verification/b01-profile-photo-save134-2026-11-09';
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const json = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

async function run() {
  const delivered = json(priorFolder + '/completion.json');
  const removal = json(priorFolder + '/removal-readback.json');
  assert.equal(delivered.status, 'PASS_BOUNDED_PHOTO_SAVE_REMOVE');
  assert(removal.passed && removal.neutralPhotoSoftDeleted && removal.originalProfileRestored);
  const photo = removal.added.photos[0];
  const pending = removal.added.queue[0];
  assert.equal(photo.media_asset_id, pending.media_asset_id);
  assert(photo.storage_path.startsWith(q.x.stage.member + '/'));
  assert.equal(removal.added.photos.length, 1);
  const before = await control.controls();
  assert.equal(before.first.version, 144);
  assert.equal(before.profile.profiles[0].role, 'member');
  const active = before.media.photos.filter(row => !row.deleted_at);
  assert.equal(active.length, 1);
  assert.notEqual(active[0].id, photo.id);
  const baselineFile = path.join(out, 'baseline.json');
  if (fs.existsSync(baselineFile)) {
    const original = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
    for (const key of Object.keys(before).filter(key => key !== 'network')) assert.deepEqual(before[key], original[key], key);
    for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(before.network[key], original.network[key], key);
    if (!fs.existsSync(path.join(out, 'setup-correction.json'))) save('setup-correction', { at: new Date().toISOString(), firstAttempt: 'Read-only query used id instead of profiles.user_id and stopped before authorization checks.',
      correction: 'Use the existing profiles.user_id column; preserve and revalidate the original baseline.',
      dataChanged: false, originalBaselinePreserved: true });
    else if (!fs.existsSync(path.join(out, 'setup-correction-signature.json'))) save('setup-correction-signature', { at: new Date().toISOString(), secondAttempt: 'Read-only function fingerprint lookup used text instead of the existing media_variant_kind enum and stopped before authorization checks.',
      correction: 'Use the exact signature from 202608190003_secure_profile_photo_resolution.sql.',
      dataChanged: false, originalBaselinePreserved: true });
    else save('setup-correction-role-check', { at: new Date().toISOString(), thirdAttempt: 'A redundant direct is_admin() assertion was denied to the authenticated role before image-access checks.',
      correction: 'Keep the separately verified ordinary profiles.role values and the effective authenticated role/subject; do not call or grant an admin helper.',
      dataChanged: false, originalBaselinePreserved: true });
  } else save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, ...before,
    scope: 'Read-only live authorization and retention observation for the one neutral photo already removed in native Android on November 9. No repeated native removal, new fixture, signed URL, payload access, account login, role/security change, queue mutation or worker execution.',
    acceptanceBoundary: 'Database role-scoped evidence only. Not native two-client acceptance, HTTP signed-URL rejection, byte deletion, private-cache eviction or exact deletion timing.',
    originalNativeEvidence: [priorFolder + '/completion.json', priorFolder + '/removal-readback.json'],
    originalEvidenceHashes: { completion: hash(path.join(root, priorFolder, 'completion.json')),
      removal: hash(path.join(root, priorFolder, 'removal-readback.json')) } });

  const proof = await q.x.database(async db => {
    const users = (await db.query('select user_id,role from public.profiles where user_id=any($1::uuid[]) order by user_id', [
      [q.x.stage.member, q.x.stage.other],
    ])).rows;
    assert.equal(users.length, 2);
    assert(users.every(row => row.role === 'member'));
    const livePhoto = (await db.query('select id,user_id,media_asset_id,storage_path,deleted_at from public.profile_photos where id=$1', [photo.id])).rows[0];
    assert(livePhoto);
    assert.equal(livePhoto.user_id, q.x.stage.member);
    assert.equal(livePhoto.media_asset_id, photo.media_asset_id);
    assert.equal(livePhoto.storage_path, photo.storage_path);
    assert.equal(new Date(livePhoto.deleted_at).toISOString(), photo.deleted_at);
    const queue = (await db.query('select id,media_asset_id,reason,status,not_before,completed_at from public.media_deletion_queue where id=$1', [pending.id])).rows[0];
    assert(queue);
    assert.equal(queue.media_asset_id, photo.media_asset_id);
    assert.equal(queue.status, 'pending');
    assert.equal(new Date(queue.not_before).toISOString(), pending.not_before);
    assert.equal(queue.completed_at, null);
    const serverClock = (await db.query('select clock_timestamp() now')).rows[0].now;
    assert(new Date(queue.not_before).getTime() > new Date(serverClock).getTime());
    const physicalReference = (await db.query("select count(*)::int count from storage.objects where bucket_id='profile-photos' and name=$1", [photo.storage_path])).rows[0].count;
    assert.equal(physicalReference, 1);
    const policy = (await db.query("select policyname,permissive,roles,cmd,qual from pg_policies where schemaname='storage' and tablename='objects' and policyname='storage_profile_photo_privacy_guard'")).rows[0];
    assert(policy && policy.permissive === 'RESTRICTIVE' && policy.cmd === 'SELECT');
    const resolver = (await db.query("select pg_get_functiondef('public.resolve_profile_photo_media(uuid[],public.media_variant_kind)'::regprocedure) definition")).rows[0].definition;
    const guard = (await db.query("select pg_get_functiondef('public.can_read_profile_storage_object(text)'::regprocedure) definition")).rows[0].definition;
    const sourceHash = value => crypto.createHash('sha256').update(value).digest('hex');
    const actors = [];
    for (const actor of [
      { label: 'ordinary_owner', id: q.x.stage.member },
      { label: 'other_existing_ordinary_member', id: q.x.stage.other },
    ]) {
      const observed = await q.x.stage.asUser(db, async () => {
        const identity = (await db.query('select current_user db_role, auth.uid() user_id')).rows[0];
        assert.equal(identity.db_role, 'authenticated');
        assert.equal(identity.user_id, actor.id);
        const removedGuard = (await db.query('select public.can_read_profile_storage_object($1) allowed', [photo.storage_path])).rows[0].allowed;
        const removedCount = (await db.query("select count(*)::int count from storage.objects where bucket_id='profile-photos' and name=$1", [photo.storage_path])).rows[0].count;
        const rows = (await db.query('select profile_photo_id,access_level,bucket,storage_path from public.resolve_profile_photo_media($1::uuid[],$2::public.media_variant_kind)', [[photo.id, active[0].id], 'card'])).rows;
        assert(!rows.some(row => row.profile_photo_id === photo.id));
        if (actor.id === q.x.stage.member) {
          assert(rows.some(row => row.profile_photo_id === active[0].id));
          assert.equal(removedGuard, true);
          assert.equal(removedCount, 1);
        } else {
          assert.equal(removedGuard, false);
          assert.equal(removedCount, 0);
        }
        return { actor: actor.label, ordinaryRoleVerified: true,
          removedPhotoReturnedByResolver: false,
          activePhotoReturnedByResolver: rows.some(row => row.profile_photo_id === active[0].id),
          removedObjectGuardAllowed: removedGuard, removedObjectRowsVisible: removedCount,
          ownerRetentionExceptionExpected: actor.id === q.x.stage.member };
      }, actor.id);
      actors.push(observed);
    }
    const anonymous = await q.x.stage.asUser(db, async () => {
      const row = (await db.query('select current_user db_role, auth.uid() user_id, public.can_read_profile_storage_object($1) allowed', [photo.storage_path])).rows[0];
      assert.equal(row.db_role, 'anon'); assert.equal(row.user_id, null); assert.equal(row.allowed, false);
      const count = (await db.query("select count(*)::int count from storage.objects where bucket_id='profile-photos' and name=$1", [photo.storage_path])).rows[0].count;
      assert.equal(count, 0);
      return { anonymousRoleVerified: true, guardAllowed: false, removedObjectRowsVisible: count };
    }, null, 'anon');
    return { actors, anonymous, restrictivePolicy: policy,
      functionHashes: { resolver: sourceHash(resolver), storageGuard: sourceHash(guard) },
      retention: { serverObservedAt: serverClock, originalDeletedAt: livePhoto.deleted_at,
        notBefore: queue.not_before, status: queue.status, completedAt: queue.completed_at,
        deadlineUnchanged: true, storageMetadataStillPresent: true, bytesFetched: false,
        physicalDeletionAccepted: false, noAccelerationOrWorkerExecution: true } };
  });
  save('authorization-retention-proof', { at: new Date().toISOString(), ...proof,
    databaseRoleSimulationDisclosed: true, nativeLoginOrHttpSigningClaimed: false,
    signedUrlsOrTokensCreatedOrRecorded: false, dataWrites: false });
  const after = await control.controls();
  for (const key of Object.keys(after).filter(key => key !== 'network')) assert.deepEqual(after[key], before[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], before.network[key], key);
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true,
    appSessionProfileMediaSettingsUnchanged: true, sourcesUnchanged: 517, scopeLockUnchanged: true,
    newExportCreated: false, appCodeChanged: false, backendChanged: false, noNativeInteraction: true });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1,
    status: 'PASS_SCOPED_REMOVED_PROFILE_REFERENCE_DATABASE_AUTHORIZATION', accepted: true,
    closesOnly: 'Live role-scoped resolver exclusion and nonowner/anonymous storage authorization for the existing native-removed neutral profile photo. Owner retention access remains explicitly allowed by the existing policy.',
    physicalDeletion: { accepted: false, classification: 'C: natural retention deadline is not yet due',
      notBefore: pending.not_before, nextCheck: 'Observe this existing queue entry and object after its natural deadline; do not recreate or remove the fixture, accelerate the queue or run an unscoped cleanup worker.' },
    limitations: ['Not an HTTP signing or previously issued URL revocation test.',
      'Not a new native two-client, cache-eviction, exact deletion-time or byte-deletion acceptance.'],
    evidence: ['baseline.json', 'authorization-retention-proof.json', 'postflight.json'],
    previousNativeTestReusedNotRepeated: true, fullPackage1Accepted: false, package2Started: false });
  const fixture = path.join(out, 'fixture'); fs.mkdirSync(fixture);
  fs.copyFileSync(__filename, path.join(fixture, path.basename(__filename)), fs.constants.COPYFILE_EXCL);
  const files = fs.readdirSync(out).filter(name => name.endsWith('.json')).map(name => ({ file: name, sha256: hash(path.join(out, name)) }));
  files.push({ file: 'fixture/' + path.basename(__filename), sha256: hash(__filename) });
  save('manifest', { at: new Date().toISOString(), taskId: 'B01', files });
  console.log(JSON.stringify({ status: 'PASS_SCOPED_REMOVED_PROFILE_REFERENCE_DATABASE_AUTHORIZATION',
    ownActivePhotoPositiveControl: true, otherMemberDenied: true, anonymousDenied: true,
    removedPhotoAbsentFromResolvers: true, deletionNotBefore: pending.not_before,
    nativeAcceptanceExpanded: false, all119TablesUnchanged: true }));
}

if (require.main === module) run().catch(error => { console.error(error.message); process.exitCode = 1; });
