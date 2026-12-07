const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const control = require('./b01-profile-sign144-20261112.cjs');
const q = control.q;
const folder = 'docs/verification/b01-profile-removed-reference144-2026-11-15';
const out = path.join(q.root, folder);
const read = name => JSON.parse(fs.readFileSync(path.join(out, name + '.json'), 'utf8'));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

async function main() {
  const before = read('baseline');
  const removal = JSON.parse(fs.readFileSync(path.join(q.root,
    'docs/verification/b01-profile-photo-save134-2026-11-09/removal-readback.json'), 'utf8'));
  const deleted = removal.added.photos[0];
  const active = before.media.photos.filter(row => !row.deleted_at);
  assert.equal(active.length, 1);
  const evidence = await q.x.database(async db => {
    const rights = (await db.query(`select p.proname function_name,
      pg_get_function_identity_arguments(p.oid) arguments,
      r.rolname owner_role, p.prosecdef security_definer,
      has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute,
      has_function_privilege('anon',p.oid,'EXECUTE') anonymous_execute,
      has_function_privilege(r.oid,'public.is_admin()'::regprocedure,'EXECUTE') owner_can_execute_is_admin
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      join pg_roles r on r.oid=p.proowner
      where n.nspname='public' and p.proname=any($1::text[]) order by p.proname`,
      [['is_admin', 'can_read_profile_storage_object', 'resolve_profile_photo_media', 'profile_photo_access_level']])).rows;
    const policies = (await db.query(`select policyname,permissive,roles,cmd,qual
      from pg_policies where schemaname='storage' and tablename='objects'
      and cmd in ('SELECT','ALL') order by policyname`)).rows;
    const users = (await db.query('select user_id,role from public.profiles where user_id=any($1::uuid[])',
      [[q.x.stage.member, q.x.stage.other]])).rows;
    assert.equal(users.length, 2); assert(users.every(row => row.role === 'member'));
    const resolverChecks = [];
    for (const actor of [
      { label: 'ordinary_owner', id: q.x.stage.member },
      { label: 'other_existing_ordinary_member', id: q.x.stage.other },
    ]) {
      try {
        const result = await q.x.stage.asUser(db, async () => {
          const identity = (await db.query('select current_user db_role,auth.uid() user_id')).rows[0];
          assert.equal(identity.db_role, 'authenticated'); assert.equal(identity.user_id, actor.id);
          const rows = (await db.query(`select profile_photo_id,access_level
            from public.resolve_profile_photo_media($1::uuid[],$2::public.media_variant_kind)`,
            [[deleted.id, active[0].id], 'card'])).rows;
          return { actor: actor.label, ordinaryRoleVerified: true,
            removedReturned: rows.some(row => row.profile_photo_id === deleted.id),
            activeReturned: rows.some(row => row.profile_photo_id === active[0].id),
            querySucceeded: true };
        }, actor.id);
        resolverChecks.push(result);
      } catch (error) {
        resolverChecks.push({ actor: actor.label, querySucceeded: false,
          error: { code: error.code || null, message: error.message }, noRetry: true });
      }
    }
    const queue = (await db.query(`select id,media_asset_id,status,not_before,completed_at,clock_timestamp() observed_at
      from public.media_deletion_queue where id=$1`, [removal.added.queue[0].id])).rows[0];
    assert(queue && queue.status === 'pending' && queue.completed_at === null);
    assert.equal(new Date(queue.not_before).toISOString(), removal.added.queue[0].not_before);
    assert(new Date(queue.not_before) > new Date(queue.observed_at));
    const photo = (await db.query('select id,deleted_at from public.profile_photos where id=$1', [deleted.id])).rows[0];
    assert(photo && new Date(photo.deleted_at).toISOString() === deleted.deleted_at);
    const objects = (await db.query("select count(*)::int n from storage.objects where bucket_id='profile-photos' and name=$1", [deleted.storage_path])).rows[0].n;
    assert.equal(objects, 1);
    return { rights, policies, resolverChecks, retention: { notBefore: queue.not_before,
      observedAt: queue.observed_at, status: queue.status, completedAt: queue.completed_at,
      originalDeadlinePreserved: true, storageMetadataPresent: true, bytesDownloaded: false } };
  });
  save('authorization-retention-proof', { at: new Date().toISOString(), ...evidence,
    databaseRoleSimulationDisclosed: true, nativeLoginOrHttpSigningClaimed: false,
    signedUrlsOrTokensCreatedOrRecorded: false, dataWrites: false,
    stoppedStorageChecks: { attemptsWithSamePermissionError: 2, error: 'permission denied for function is_admin',
      repeatedAfterThisRecord: false, authorizationChangeMade: false,
      limitation: 'The original driver did not retain the exact failing SQL statement. The second failure occurred after the redundant direct is_admin() assertion had been removed; it is not accepted as a successful denial or a confirmed native app defect.' } });
  const after = await control.controls();
  for (const key of Object.keys(after).filter(key => key !== 'network')) assert.deepEqual(after[key], before[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], before.network[key], key);
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true,
    appSessionProfileMediaSettingsUnchanged: true, sourcesUnchanged: 517, scopeLockUnchanged: true,
    newExportCreated: false, appCodeChanged: false, backendChanged: false, noNativeInteraction: true });
  const checks = evidence.resolverChecks;
  const passed = checks.every(row => row.querySucceeded && !row.removedReturned)
    && checks.find(row => row.actor === 'ordinary_owner').activeReturned;
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1,
    status: passed ? 'PASS_SCOPED_REMOVED_PHOTO_RESOLVER_DATABASE' : 'NOT_ACCEPTED_REMOVED_PHOTO_RESOLVER_DATABASE',
    accepted: passed,
    closesOnly: passed ? 'The already removed neutral photo is excluded by the live resolver for the ordinary owner and other existing ordinary test member; the owner active-photo positive control succeeds. Database-role evidence only.' : null,
    storageAccess: { accepted: false, classification: 'C: deployed helper execution/Storage policy contract needs reconciliation before further storage access probing',
      exactObservedError: 'permission denied for function is_admin', noPermissionChanges: true, noIdenticalRetry: true },
    physicalDeletion: { accepted: false, classification: 'C: natural retention deadline is not yet due',
      notBefore: removal.added.queue[0].not_before,
      nextCheck: 'Observe this existing queue and object after the natural deadline, without accelerating or recreating the fixture.' },
    limitations: ['No HTTP signing, preissued-URL revocation, native two-client or cache-eviction acceptance.',
      'No exact deletion-time or physical byte-deletion acceptance. Existing native removal evidence is reused, not rerun.'],
    evidence: ['baseline.json', 'authorization-retention-proof.json', 'postflight.json'],
    newExportCreated: false, fullPackage1Accepted: false, package2Started: false });
  const fixture = path.join(out, 'fixture'); fs.mkdirSync(fixture);
  for (const source of [__filename, path.join(q.root, 'tmp/b01-profile-removed-reference144-20261115.cjs')]) {
    fs.copyFileSync(source, path.join(fixture, path.basename(source)), fs.constants.COPYFILE_EXCL);
  }
  const files = fs.readdirSync(out).filter(name => name.endsWith('.json')).map(name => ({ file: name, sha256: sha(path.join(out, name)) }));
  for (const name of fs.readdirSync(fixture)) files.push({ file: 'fixture/' + name, sha256: sha(path.join(fixture, name)) });
  save('manifest', { at: new Date().toISOString(), taskId: 'B01', files });
  console.log(JSON.stringify({ resolverSubsetAccepted: passed, checks, rights: evidence.rights,
    deletionNotBefore: removal.added.queue[0].not_before, all119TablesUnchanged: true }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
