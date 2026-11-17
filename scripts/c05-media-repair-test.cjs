const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { validateAfter, validateFunctions, changeRows } = require('./c05-media-repair-stage.cjs');
const OUT = 'docs/verification/c05-hosted-job-2026-10-20';
const ready = JSON.parse(fs.readFileSync(`${OUT}/repair-readiness.json`, 'utf8'));
const results = [];
const record = async (name, fn) => { await fn(); results.push({ name, status: 'PASS' }); };
const clone = value => structuredClone(value);

async function main() {
  const before = ready.state;
  const after = clone(before);
  for (const name of ['media_assets', 'profile_photos', 'media_deletion_queue']) {
    after.tables[`public.${name}`] = ready.reconstruction.find(row => row.table === name).expected;
  }
  after.schema = { digest: 'separately-checked-function-change' };
  await record('Only the three approved table fingerprints may change', () => validateAfter(before, after, ready));
  for (const table of ['auth.users', 'public.profiles', 'public.post_media', 'storage.objects', 'public.feature_flags']) {
    await record(`Unexpected ${table} change is rejected`, () => {
      const bad = clone(after); bad.tables[table].sha256 = 'unexpected';
      assert.throws(() => validateAfter(before, bad, ready), /UNEXPECTED_DATA_OR_ACCESS_CHANGE/);
    });
  }
  await record('An incorrect repaired fingerprint is rejected', () => {
    const bad = clone(after); bad.tables['public.media_assets'].sha256 = 'not-original';
    assert.throws(() => validateAfter(before, bad, ready));
  });
  await record('An admin-session change is rejected', () => {
    const bad = clone(after); bad.sessions++;
    assert.throws(() => validateAfter(before, bad, ready));
  });
  const oldFunctions = ready.functions.map(fn => ({
    schema_name: 'public', name: fn.name,
    fields: { prosrc: fn.body, proacl: fn.acl, proconfig: fn.config, prosecdef: fn.security_definer },
  }));
  const newFunctions = clone(oldFunctions);
  for (const fn of newFunctions) {
    if (fn.name.startsWith('cleanup_profile_')) {
      fn.fields.prosrc = fn.fields.prosrc.replace('  perform public.cleanup_orphan_media_visibility_dependents();\n', '');
    }
  }
  await record('Exactly the two approved function edits pass', () => validateFunctions(oldFunctions, newFunctions));
  for (const key of ['proacl', 'proconfig', 'prosecdef']) {
    await record(`Function ${key} changes are rejected`, () => {
      const bad = clone(newFunctions); bad[0].fields[key] = 'unexpected';
      assert.throws(() => validateFunctions(oldFunctions, bad), /UNEXPECTED_FUNCTION_CHANGE/);
    });
  }
  await record('A changed guard function is rejected', () => {
    const bad = clone(newFunctions); bad.find(fn => fn.name.startsWith('guard_')).fields.prosrc = 'return new;';
    assert.throws(() => validateFunctions(oldFunctions, bad));
  });
  await record('Missing or extra functions are rejected', () => {
    assert.throws(() => validateFunctions(oldFunctions, newFunctions.slice(1)));
    assert.throws(() => validateFunctions(oldFunctions, [...newFunctions, newFunctions[0]]));
  });

  const db = new PGlite();
  const mediaIds = ready.reconstruction.find(row => row.table === 'media_assets').ids;
  const photoId = ready.reconstruction.find(row => row.table === 'profile_photos').ids[0];
  const owner = ready.owners[0].user_id;
  const queue = ready.queue[0];
  const unrelated = '00000000-0000-4000-8000-000000000999';
  const state = async () => {
    const result = {};
    for (const table of ['profiles', 'media_assets', 'profile_photos', 'media_deletion_queue', 'post_media']) {
      result[table] = (await db.query(`select * from ${table} order by 1`)).rows;
    }
    return result;
  };
  async function seed() {
    await db.exec('truncate profiles,media_assets,profile_photos,media_deletion_queue,post_media');
    await db.query('insert into profiles values ($1,true)', [owner]);
    for (const id of [...mediaIds, unrelated]) {
      await db.query("insert into media_assets values ($1,$2,'hidden','2026-10-20T08:14:08.273Z')", [id, owner]);
    }
    await db.query("insert into profile_photos values ($1,$2,$3,'hidden',false,'2026-10-20T08:14:08.273Z')",
      [photoId, owner, queue.media_asset_id]);
    for (const id of [queue.id, unrelated]) {
      await db.query("insert into media_deletion_queue values ($1,$2,'pending',0,null,null,'profile_photo_replaced')",
        [id, queue.media_asset_id]);
    }
    for (const id of ready.reconstruction.find(row => row.table === 'post_media').ids) {
      await db.query("insert into post_media values ($1,'2026-10-20T08:14:08.273Z')", [id]);
    }
  }
  async function rollbackFailure(setup) {
    await seed();
    await setup();
    const initial = await state();
    await db.exec('begin');
    await assert.rejects(changeRows(db, ready));
    await db.exec('rollback');
    assert.deepEqual(await state(), initial);
  }
  try {
    await db.exec(`create table profiles(user_id uuid primary key,available boolean);
      create function is_real_available_profile(uuid) returns boolean language sql as
        $$ select coalesce((select available from profiles where user_id=$1),false) $$;
      create table media_assets(id uuid primary key,owner_id uuid,status text,deleted_at timestamptz);
      create table profile_photos(id uuid primary key,user_id uuid,media_asset_id uuid,status text,is_primary boolean,deleted_at timestamptz);
      create table media_deletion_queue(id uuid primary key,media_asset_id uuid,status text,attempt_count integer,
        locked_at timestamptz,completed_at timestamptz,reason text);
      create table post_media(id uuid primary key,deleted_at timestamptz);`);
    for (const name of ['guard_media_asset_visible_owner', 'guard_profile_photo_visible_owner']) {
      await db.exec(ready.functions.find(fn => fn.name === name).definition);
    }
    await db.exec(`create trigger media_owner before update on media_assets for each row execute function guard_media_asset_visible_owner();
      create trigger photo_owner before update on profile_photos for each row execute function guard_profile_photo_visible_owner();`);
    await seed();
    const initial = await state();
    await db.exec('begin');
    const changed = await changeRows(db, ready);
    const changedState = await state();
    await record('Exact 10 assets, one photo and one queue row are changed', () => {
      assert.deepEqual(changed, { mediaRows: 10, profilePhotos: 1, extraQueueRowsRemoved: 1 });
      assert.equal(changedState.media_assets.filter(row => row.status === 'approved' && !row.deleted_at).length, 10);
      assert.equal(changedState.profile_photos[0].status, 'approved');
      assert.equal(changedState.profile_photos[0].is_primary, true);
      assert.equal(changedState.profile_photos[0].deleted_at, null);
    });
    await record('Unrelated media, old queue row and hidden post links stay untouched', () => {
      assert.deepEqual(changedState.media_assets.find(row => row.id === unrelated), initial.media_assets.find(row => row.id === unrelated));
      assert.deepEqual(changedState.media_deletion_queue, initial.media_deletion_queue.filter(row => row.id === unrelated));
      assert.deepEqual(changedState.post_media, initial.post_media);
      assert.deepEqual(changedState.profiles, initial.profiles);
    });
    await db.exec('rollback');
    await record('Transaction rollback restores every fixture row', async () => assert.deepEqual(await state(), initial));
    await record('Missing approved asset aborts and rolls back earlier updates', () =>
      rollbackFailure(() => db.query('delete from media_assets where id=$1', [mediaIds[0]])));
    await record('An unavailable owner is rejected by the unchanged live guard', () =>
      rollbackFailure(() => db.query('update profiles set available=false')));
    await record('A different photo asset aborts without broadening the target', () =>
      rollbackFailure(() => db.query('update profile_photos set media_asset_id=$1', [unrelated])));
    await record('Processing queue row is never deleted and all updates roll back', () =>
      rollbackFailure(() => db.query("update media_deletion_queue set status='processing' where id=$1", [queue.id])));
    await seed();
    await db.exec('begin');
    await changeRows(db, ready);
    await db.exec('commit');
    const committed = await state();
    await record('A repeated repair cannot silently run again', async () => {
      await db.exec('begin');
      await assert.rejects(changeRows(db, ready), /ASSET_RESTORE_COUNT/);
      await db.exec('rollback');
      assert.deepEqual(await state(), committed);
    });
  } finally { await db.close(); }
  fs.writeFileSync(`${OUT}/repair-local-checks.json`, JSON.stringify({
    taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_REPAIR_CHECKS',
    scriptSha256: crypto.createHash('sha256').update(fs.readFileSync('scripts/c05-media-repair-stage.cjs')).digest('hex'),
    checks: results, scope: 'Pure state/function validators and isolated PGlite mutation tests with two actual visible-owner guard definitions.',
    limits: ['No live mutation in these tests.', 'The approved live transactional rehearsal separately checks all actual triggers and complete fingerprints.'],
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_REPAIR_CHECKS', checks: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
