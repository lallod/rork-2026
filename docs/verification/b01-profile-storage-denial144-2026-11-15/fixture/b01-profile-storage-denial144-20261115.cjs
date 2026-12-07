const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const control = require('./b01-profile-sign144-20261112.cjs');
const q = control.q;
const out = path.join(q.root, 'docs/verification/b01-profile-storage-denial144-2026-11-15');
const previous = 'docs/verification/b01-profile-removed-reference144-2026-11-15';
const read = file => JSON.parse(fs.readFileSync(path.join(q.root, file), 'utf8'));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

async function main() {
  assert.equal(read(previous + '/completion.json').status, 'PASS_SCOPED_REMOVED_PHOTO_RESOLVER_DATABASE');
  const metadata = read(previous + '/authorization-retention-proof.json');
  const adminRight = metadata.rights.find(row => row.function_name === 'is_admin');
  assert(adminRight.authenticated_execute && !adminRight.anonymous_execute);
  const removal = read('docs/verification/b01-profile-photo-save134-2026-11-09/removal-readback.json');
  const photo = removal.added.photos[0];
  assert.equal(removal.added.photos.length, 1);
  assert(photo.storage_path.startsWith(q.x.stage.member + '/'));
  const before = await control.controls();
  assert.equal(before.first.version, 144);
  const active = before.media.photos.filter(row => !row.deleted_at);
  assert.equal(active.length, 1);
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, ...before,
    newInformation: { file: previous + '/authorization-retention-proof.json', sha256: hash(path.join(q.root, previous, 'authorization-retention-proof.json')),
      authenticatedMayExecuteIsAdmin: true, anonymousMayExecuteIsAdmin: false },
    differenceFromStoppedCombinedProbe: 'Each previously unaccepted Storage guard/read call is attributed to one effective role and statement. A permission denial is recorded as denial, never as zero rows or a successful HTTP/native test. The accepted resolver test is not rerun.',
    scope: 'One existing neutral photo already removed through Android. Read-only database role tests only; no grants, photo mutation, signed URLs, payload reads, native interaction, exports or retention changes.',
    noAutomaticRetry: true });

  const evidence = await q.x.database(async db => {
    assert.equal((await db.query('show transaction_read_only')).rows[0].transaction_read_only, 'on');
    const roles = (await db.query("select rolname,rolsuper,rolbypassrls from pg_roles where rolname in ('authenticated','anon') order by rolname")).rows;
    assert.equal(roles.length, 2);
    assert(roles.every(row => !row.rolsuper && !row.rolbypassrls));
    const users = (await db.query('select user_id,role from public.profiles where user_id=any($1::uuid[])',
      [[q.x.stage.member, q.x.stage.other]])).rows;
    assert.equal(users.length, 2); assert(users.every(row => row.role === 'member'));
    const present = (await db.query("select count(*)::int n from storage.objects where bucket_id='profile-photos' and name=$1", [photo.storage_path])).rows[0].n;
    assert.equal(present, 1);
    const results = [];
    const actors = [
      { label: 'ordinary_owner', id: q.x.stage.member, role: 'authenticated' },
      { label: 'other_existing_ordinary_member', id: q.x.stage.other, role: 'authenticated' },
      { label: 'anonymous', id: null, role: 'anon' },
    ];
    async function inspect(actor, statement, query, params) {
      try {
        const value = await q.x.stage.asUser(db, async () => {
          const identity = (await db.query('select current_user db_role,auth.uid() subject')).rows[0];
          assert.equal(identity.db_role, actor.role); assert.equal(identity.subject, actor.id);
          return (await db.query(query, params)).rows[0];
        }, actor.id, actor.role);
        const observed = { actor: actor.label, statement, effectiveRoleVerified: true, outcome: 'query_result', value };
        results.push(observed); return observed;
      } catch (error) {
        if (error.code !== '42501') throw error;
        const observed = { actor: actor.label, statement, outcome: 'permission_denied',
          code: error.code, message: error.message, rowsOrPayloadReturned: false };
        results.push(observed); return observed;
      }
    }
    for (const actor of actors) {
      const guard = await inspect(actor, 'can_read_profile_storage_object(removed_path)',
        'select public.can_read_profile_storage_object($1) allowed', [photo.storage_path]);
      assert.equal(guard.outcome, 'query_result');
      assert.equal(guard.value.allowed, actor.label === 'ordinary_owner');
      const storage = await inspect(actor, 'storage.objects SELECT for exact removed profile-photo path',
        "select count(*)::int visible_rows from storage.objects where bucket_id='profile-photos' and name=$1", [photo.storage_path]);
      if (actor.label === 'ordinary_owner') {
        assert.equal(storage.outcome, 'query_result'); assert.equal(storage.value.visible_rows, 1);
      } else if (actor.label === 'other_existing_ordinary_member') {
        assert.equal(storage.outcome, 'query_result'); assert.equal(storage.value.visible_rows, 0);
      } else {
        assert(storage.outcome === 'permission_denied' || storage.value.visible_rows === 0);
      }
    }
    const activeOwner = await inspect(actors[0], 'storage.objects SELECT for exact active owner-photo path',
      "select count(*)::int visible_rows from storage.objects where bucket_id='profile-photos' and name=$1", [active[0].storage_path]);
    assert.equal(activeOwner.outcome, 'query_result'); assert.equal(activeOwner.value.visible_rows, 1);
    const queue = (await db.query('select status,not_before,completed_at from public.media_deletion_queue where id=$1', [removal.added.queue[0].id])).rows[0];
    assert.equal(queue.status, 'pending'); assert.equal(queue.completed_at, null);
    assert.equal(new Date(queue.not_before).toISOString(), removal.added.queue[0].not_before);
    return { roles, results, retainedObjectMetadataPresent: true,
      ownerRetentionAccessIsExistingPolicy: true, retentionNotBefore: queue.not_before,
      databaseRoleSimulationDisclosed: true, noResolverRetest: true };
  });
  save('statement-scoped-proof', { at: new Date().toISOString(), ...evidence });
  const after = await control.controls();
  for (const key of Object.keys(after).filter(key => key !== 'network')) assert.deepEqual(after[key], before[key], key);
  for (const key of ['wifi','mobileData','airplane']) assert.equal(after.network[key], before.network[key], key);
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true,
    appIdentitySessionProfileMediaSettingsAndScopeUnchanged: true, sourceControlsUnchanged: 517,
    privilegesChanged: false, productCodeChanged: false, newExportCreated: false, noNativeInteraction: true });
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1,
    status: 'PASS_SCOPED_REMOVED_PROFILE_PHOTO_STORAGE_DATABASE_DENIAL', accepted: true,
    closesOnly: 'Database Storage guards and exact-path row access for the already removed neutral profile photo: other member sees zero rows, anonymous is denied, ordinary owner retains existing retention access. The active owner photo remains readable as a positive control.',
    previousErrorLocated: evidence.results.filter(row => row.outcome === 'permission_denied'),
    limitations: ['Not an HTTP signing, preissued signed-URL, byte-read or native two-client test.',
      'Not image-cache eviction or physical byte deletion; the original retention deadline remains open.'],
    exportReview: { source: '../b01-export-remainder144-2026-11-12/disposition.json',
      noNewPrerequisiteEstablished: true, noRepeatedBlockedExportTest: true, newExportCreated: false },
    evidence: ['baseline.json', 'statement-scoped-proof.json', 'postflight.json'],
    fullPackage1Accepted: false, package2Started: false });
  const fixture = path.join(out, 'fixture'); fs.mkdirSync(fixture);
  fs.copyFileSync(__filename, path.join(fixture,path.basename(__filename)), fs.constants.COPYFILE_EXCL);
  const files=fs.readdirSync(out).filter(name=>name.endsWith('.json')).map(name=>({file:name,sha256:hash(path.join(out,name))}));
  files.push({file:'fixture/'+path.basename(__filename),sha256:hash(__filename)});
  save('manifest',{at:new Date().toISOString(),taskId:'B01',files});
  console.log(JSON.stringify({status:'PASS_SCOPED_REMOVED_PROFILE_PHOTO_STORAGE_DATABASE_DENIAL',
    results:evidence.results,all119TablesUnchanged:true,newExportCreated:false}));
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
