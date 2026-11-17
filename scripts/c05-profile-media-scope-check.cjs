const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const OUT = 'docs/verification/c05-hosted-job-2026-10-20';
const CANDIDATE = 'supabase/candidates/c05-profile-media-scope/schema.sql';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(file, 'utf8');
const record = async (name, fn) => {
  await fn();
  results.push({ name, status: 'PASS' });
};

async function main() {
  const evidence = JSON.parse(read(`${OUT}/investigation.json`));
  const candidate = read(CANDIDATE);
  const db = new PGlite();
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const tableNames = ['media_assets', 'profile_photos', 'profile_verifications', 'post_media', 'service_gallery'];
  const mediaState = async () => {
    const value = {};
    for (const table of tableNames) value[table] = await query(`select * from ${table} order by id`);
    return value;
  };
  const definitions = async () => query(`select proname,prosrc,prosecdef,proconfig,proacl::text
    from pg_proc where pronamespace='public'::regnamespace order by proname`);
  const otherCalls = ['cleanup_account_state_for_unavailable_profile', 'cleanup_public_content_for_unavailable_profile',
    'cleanup_privacy_edges_for_unavailable_profile', 'cleanup_billing_membership_for_unavailable_profile',
    'cleanup_secondary_activity_dependents', 'cleanup_saved_items_and_moderation_targets',
    'cleanup_orphan_privacy_edges', 'cleanup_orphan_billing_membership_dependents'];
  async function seed() {
    await db.exec(`truncate profiles,media_assets,profile_photos,profile_verifications,post_media,
      posts,services,service_providers,service_gallery,fixture_calls;
      insert into profiles(user_id,status,profile_visibility,profile_completed_at,completion_score) values
        ('${id(1)}','active','everyone',now(),100),
        ('${id(2)}','active','none',null,40),
        ('${id(3)}','active','everyone',now(),100);
      insert into media_assets(id,owner_id,status) values
        ('${id(11)}','${id(1)}','approved'),('${id(12)}','${id(2)}','approved'),
        ('${id(13)}','${id(3)}','approved');
      insert into profile_photos(id,user_id,media_asset_id,status,is_primary) values
        ('${id(21)}','${id(1)}','${id(11)}','approved',true),
        ('${id(22)}','${id(2)}','${id(12)}','approved',true);
      insert into profile_verifications(id,user_id,selfie_media_asset_id,status) values
        ('${id(31)}','${id(1)}','${id(11)}','approved'),
        ('${id(32)}','${id(2)}','${id(12)}','approved');
      insert into posts(id,author_id,status,deleted_at) values
        ('${id(41)}','${id(1)}','approved',null),
        ('${id(42)}','${id(3)}','approved',now()-interval '1 day');
      insert into post_media(id,post_id,media_asset_id) values
        ('${id(51)}','${id(41)}','${id(11)}'),('${id(52)}','${id(42)}','${id(13)}');
      insert into service_providers values ('${id(61)}','${id(1)}'),('${id(62)}','${id(2)}');
      insert into services values ('${id(71)}','${id(61)}'),('${id(72)}','${id(62)}');
      insert into service_gallery values
        ('${id(81)}','${id(71)}','${id(11)}'),('${id(82)}','${id(72)}','${id(12)}');`);
  }
  const change = (status = 'deleted', synthetic = false) => query(`update profiles
    set status=$2,deleted_at=case when $2='deleted' then now() else null end,is_synthetic_user=$3
    where user_id=$1`, [id(1), status, synthetic]);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table profiles(user_id uuid primary key,status text,profile_visibility text,
        deleted_at timestamptz,profile_completed_at timestamptz,completion_score integer,
        is_synthetic_user boolean default false,is_internal_test_account boolean default false);
      create table media_assets(id uuid primary key,owner_id uuid,status text,deleted_at timestamptz);
      create table profile_photos(id uuid primary key,user_id uuid,media_asset_id uuid,status text,
        is_primary boolean,deleted_at timestamptz);
      create table profile_verifications(id uuid primary key,user_id uuid,selfie_media_asset_id uuid,status text,deleted_at timestamptz);
      create table posts(id uuid primary key,author_id uuid,status text,deleted_at timestamptz);
      create table post_media(id uuid primary key,post_id uuid,media_asset_id uuid,deleted_at timestamptz);
      create table service_providers(id uuid primary key,owner_id uuid);
      create table services(id uuid primary key,provider_id uuid);
      create table service_gallery(id uuid primary key,service_id uuid,media_asset_id uuid);
      create table fixture_calls(name text,owner_id uuid);
      create function is_visible_saved_item(text,uuid) returns boolean language sql as $$select false$$;`);
    for (const name of otherCalls) {
      const scoped = name.endsWith('_profile');
      await db.exec(`create function ${name}(${scoped ? 'owner uuid' : ''}) returns void language sql as
        $$insert into fixture_calls values ('${name}',${scoped ? 'owner' : 'null'})$$;`);
    }
    for (const name of ['is_real_active_profile', 'is_unavailable_public_profile',
      'cleanup_profile_media_dependents', 'cleanup_orphan_media_visibility_dependents',
      'cleanup_profile_media_dependents_trigger', 'cleanup_profile_secondary_dependents_trigger']) {
      await db.exec(evidence.functions.find(fn => fn.name === name).definition);
    }
    await db.exec(`create trigger fixture_media after update of status,deleted_at,is_synthetic_user
      on profiles for each row when(new.deleted_at is not null or new.status in('deleted','hidden','suspended')
      or new.is_synthetic_user) execute function cleanup_profile_media_dependents_trigger();
      create trigger fixture_secondary after update of status,deleted_at,is_synthetic_user
      on profiles for each row when(new.deleted_at is not null or new.status in('deleted','hidden','suspended')
      or new.is_synthetic_user) execute function cleanup_profile_secondary_dependents_trigger();`);
    await seed();
    await record('Installed source reproduces unrelated hidden-profile media changes', async () => {
      await change();
      assert.equal((await query('select status from media_assets where id=$1', [id(12)]))[0].status, 'hidden');
      assert.ok((await query('select deleted_at from post_media where id=$1', [id(52)]))[0].deleted_at);
    });
    await seed();
    const beforeSchema = await definitions();
    const beforeData = await mediaState();
    await record('Candidate installation is reversible without touching rows', async () => {
      await db.exec('begin');
      await db.exec(candidate);
      assert.deepEqual(await mediaState(), beforeData);
      await db.exec('rollback');
      assert.deepEqual(await definitions(), beforeSchema);
    });
    await db.exec(candidate);
    await record('Exactly two trigger bodies lose only the unscoped media call', async () => {
      const afterSchema = await definitions();
      assert.equal(afterSchema.length, beforeSchema.length);
      for (let index = 0; index < afterSchema.length; index++) {
        const before = beforeSchema[index], after = afterSchema[index];
        if (['cleanup_profile_media_dependents_trigger', 'cleanup_profile_secondary_dependents_trigger'].includes(before.proname)) {
          assert.deepEqual({ ...after, prosrc: before.prosrc }, before);
          assert.equal(after.prosrc, before.prosrc.replace('  perform public.cleanup_orphan_media_visibility_dependents();\n', ''));
        } else assert.deepEqual(after, before);
      }
    });
    await record('Candidate installation preserves all fixture media rows', async () =>
      assert.deepEqual(await mediaState(), beforeData));
    for (const [status, synthetic] of [['deleted', false], ['hidden', false], ['suspended', false], ['active', true]]) {
      await seed();
      const before = await mediaState();
      await change(status, synthetic);
      const after = await mediaState();
      await record(`${status}/${synthetic}: only target-owner media is hidden`, async () => {
        assert.equal(after.media_assets.find(row => row.id === id(11)).status, 'hidden');
        assert.equal(after.profile_photos.find(row => row.id === id(21)).is_primary, false);
        assert.ok(after.profile_verifications.find(row => row.id === id(31)).deleted_at);
        assert.ok(after.post_media.find(row => row.id === id(51)).deleted_at);
        assert.equal(after.service_gallery.some(row => row.id === id(81)), false);
      });
      await record(`${status}/${synthetic}: unrelated media, stale post links and gallery preserved`, async () => {
        const targets = new Set([id(11), id(21), id(31), id(51), id(81)]);
        for (const table of tableNames) assert.deepEqual(
          after[table].filter(row => !targets.has(row.id)),
          before[table].filter(row => !targets.has(row.id)), table);
      });
      await record(`${status}/${synthetic}: remaining cleanup dispatches preserved`, async () => {
        const calls = await query('select name,owner_id from fixture_calls order by name');
        assert.deepEqual(calls.map(row => row.name), [...otherCalls].sort());
        for (const call of calls) assert.equal(call.owner_id, call.name.endsWith('_profile') ? id(1) : null);
      });
      await record(`${status}/${synthetic}: repeated lifecycle event is idempotent for media`, async () => {
        await change(status, synthetic);
        assert.deepEqual(await mediaState(), after);
      });
    }
    await seed();
    await record('Explicit orphan maintenance is unchanged and still callable separately', async () => {
      await db.exec('select cleanup_orphan_media_visibility_dependents()');
      assert.equal((await query('select status from media_assets where id=$1', [id(12)]))[0].status, 'hidden');
    });
    fs.writeFileSync(`${OUT}/scope-candidate-checks.json`, JSON.stringify({
      taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_ONLY',
      candidate: CANDIDATE, candidateSha256: sha(candidate), checks: results,
      scope: 'Isolated PGlite using six actual read-only staging function definitions and synthetic rows. Non-media cleanup functions are dispatch-recording stubs.',
      limits: ['No live installation, data restoration or hosted retest.',
        'Other existing global cleanup behavior is preserved and is not certified by this focused test.',
        'No storage/Auth/RLS/concurrent-client or full lifecycle acceptance is claimed.'],
    }, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ status: 'PASS_LOCAL_ONLY', checks: results.length }));
  } finally { await db.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
