const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20/incoming-ui');
const A = 'c2741ba3-9008-4a59-8e74-8c493faf8521';
const IDS = Array.from({ length: 45 }, (_, i) => `b0100021-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
const MARK = 'B01 DISPOSABLE PAGINATION FIXTURE. Fictional adult, no login, staging only.';
const FIELDS = {
  'auth.users': 'id', 'public.profiles': 'user_id', 'public.user_locations': 'user_id',
  'public.profile_photos': 'user_id', 'public.user_legal_consents': 'user_id', 'public.dating_actions': 'actor_id',
};
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const save = (name, data) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
};
const load = name => JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));

async function compareExisting(db, baseline, excludeFixtures) {
  for (const [table, expected] of Object.entries(baseline.tables)) {
    assert(/^[a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*$/.test(table));
    const field = excludeFixtures && FIELDS[table];
    const actual = (await db.query(`select count(*)::int count, encode(sha256(convert_to(coalesce(
      string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${table} t ${field ? `where ${field} is null or not (${field}=any($1::uuid[]))` : ''}`, field ? [IDS] : [])).rows[0];
    assert.deepEqual(actual, expected, 'Existing rows changed: ' + table);
  }
}

async function review(db) {
  assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
    [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
  assert.deepEqual((await db.query('select role,bio from public.profiles where user_id=$1', [A])).rows,
    [{ role: 'member', bio: 'STAGING TEST A. Fictional adult profile for app testing only.' }]);
  const triggers = (await db.query(`select t.tgrelid::regclass::text relation,pg_get_triggerdef(t.oid) definition,
    pg_get_functiondef(p.oid) body from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where not t.tgisinternal and t.tgrelid=any($1::regclass[]) order by 1,2`, [Object.keys(FIELDS)])).rows;
  assert(triggers.every(t => !/\b(http|net|dblink|pg_notify|cron)\b/i.test(t.body)), 'External trigger needs review');
  assert(!triggers.some(t => /\bDELETE\b/.test(t.definition)), 'Delete trigger needs separate review');
  const functions = (await db.query(`select oid::regprocedure::text signature,prosrc,proacl,proconfig from pg_proc
    where oid=any($1::regprocedure[]) order by 1`, [['public.my_incoming_dating_likes(timestamptz,uuid)',
      'public.is_public_dating_profile(uuid)', 'public.create_profile_for_new_auth_user()']])).rows;
  return { triggersSha256: sha(JSON.stringify(triggers)), functionsSha256: sha(JSON.stringify(functions)) };
}

async function create(db) {
  assert.equal((await db.query('select count(*)::int n from auth.users where id=any($1::uuid[])', [IDS])).rows[0].n, 0);
  const interests = (await db.query(`select distinct o.label from public.profile_options o
    join public.profile_option_groups g on g.slug=o.group_slug where o.active and g.active
    and o.group_slug like 'interest_%' order by o.label limit 3`)).rows.map(r => r.label);
  assert.equal(interests.length, 3);
  await db.query(`insert into auth.users(id,email,raw_user_meta_data,banned_until)
    select value,'b01-ui-'||ordinality||'@example.invalid',jsonb_build_object('display_name',
    'B01 QA '||lpad(ordinality::text,2,'0'),'disposable_fixture',true),'2100-01-01'::timestamptz
    from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [IDS]);
  assert.equal((await db.query('delete from public.profiles where user_id=any($1::uuid[])', [IDS])).rowCount, 45);
  await db.query(`insert into public.profiles(user_id,display_name,gender,birthday,bio,about,interests,
    role,status,profile_completed_at,completion_score,profile_visibility)
    select value,'B01 QA '||lpad(ordinality::text,2,'0'),'man','1990-01-01',$3,$3,$2::text[],
      'member','active',now(),100,'everyone' from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [IDS, interests, MARK]);
  await db.query(`insert into public.user_locations(user_id,city,country,latitude,longitude)
    select value,'Berlin','Germany',52.52,13.405 from unnest($1::uuid[]) value`, [IDS]);
  await db.query(`insert into public.profile_photos(user_id,is_primary,status,external_url)
    select value,true,'approved','https://example.invalid/b01-disposable-fixture.png' from unnest($1::uuid[]) value`, [IDS]);
  await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,
    policy_version,policy_title,policy_checksum,source,evidence)
    select value,encode(sha256(convert_to(value::text,'UTF8')),'hex'),p.id,p.policy_type,p.version,p.title,
      p.checksum,'reconsent','{"fixture":"B01 disposable UI fixture; not actual legal acceptance"}'::jsonb
    from unnest($1::uuid[]) value cross join public.legal_policy_versions p
    where p.status='current' and p.required and p.locale='en'`, [IDS]);
  assert.equal((await db.query('select count(*)::int n from public.profiles where user_id=any($1::uuid[]) and public.is_public_dating_profile(user_id)', [IDS])).rows[0].n, 45);
  await db.query(`insert into public.dating_actions(actor_id,target_id,action,created_at)
    select value,$2::uuid,(case when ordinality%2=0 then 'like' else 'superlike' end)::public.dating_action_type,
      '2026-10-01T12:00:00Z'::timestamptz - (ordinality/8)*interval '1 second'
    from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [IDS, A]);
}

async function fixtureState(db) {
  const counts = {};
  for (const [table, field] of Object.entries(FIELDS)) {
    counts[table] = (await db.query(`select count(*)::int n from ${table} where ${field}=any($1::uuid[])`, [IDS])).rows[0].n;
  }
  const noLogin = (await db.query(`select count(*)::int n from auth.users where id=any($1::uuid[])
    and encrypted_password is null and email_confirmed_at is null and banned_until>'2099-01-01'`, [IDS])).rows[0].n;
  const sessions = (await db.query('select count(*)::int n from auth.sessions where user_id=any($1::uuid[])', [IDS])).rows[0].n;
  const identities = (await db.query('select count(*)::int n from auth.identities where user_id=any($1::uuid[])', [IDS])).rows[0].n;
  const expected = (await db.query(`select d.actor_id profile_id,p.display_name,d.action,d.created_at
    from public.dating_actions d join public.profiles p on p.user_id=d.actor_id
    where d.actor_id=any($1::uuid[]) and d.target_id=$2 order by d.created_at desc,d.actor_id desc`, [IDS, A])).rows;
  return { counts, noLogin, sessions, identities, expected };
}

async function remove(db) {
  const state = await fixtureState(db);
  assert.equal(state.noLogin, 45); assert.equal(state.sessions, 0); assert.equal(state.identities, 0);
  assert.equal((await db.query('select count(*)::int n from public.profiles where user_id=any($1::uuid[]) and role=$2 and bio=$3', [IDS, 'member', MARK])).rows[0].n, 45);
  assert.equal((await db.query('select count(*)::int n from public.dating_actions where actor_id=any($1::uuid[]) and target_id<>$2', [IDS, A])).rows[0].n, 0);
  for (const table of ['public.dating_actions','public.user_legal_consents','public.profile_photos','public.user_locations','public.profiles','auth.users']) {
    const result = await db.query(`delete from ${table} where ${FIELDS[table]}=any($1::uuid[])`, [IDS]);
    assert.equal(result.rowCount, state.counts[table]);
  }
}

async function main() {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3);
  assert(['--rehearse','--prepare','--restore'].includes(mode));
  const label = mode.slice(2);
  assert(!fs.existsSync(path.join(OUT, label + '.json')), 'Preserve completed attempt');
  if (mode === '--prepare') assert.equal(load('rehearse').scriptSha256, sha(fs.readFileSync(__filename)));
  const baseline = mode === '--restore' ? load('baseline').protected : await snapshot();
  const db = connection(); let begun = false;
  try {
    await db.connect(); await db.query('begin isolation level serializable'); begun = true;
    await db.query("set local statement_timeout='10s'; set local lock_timeout='2s'");
    await db.query('select pg_advisory_xact_lock(261020,103)');
    const reviewed = await review(db);
    if (mode === '--restore') {
      assert.deepEqual(reviewed, load('prepare').reviewed);
      await compareExisting(db, baseline, true);
      await remove(db);
      await compareExisting(db, baseline, false);
      await db.query('commit'); begun = false;
      const after = await snapshot();
      assert.deepEqual(after, baseline);
      save(label, { taskId:'B01', at:new Date().toISOString(), status:'RESTORED_EXACTLY', protected:after,
        protectedTablesCompared:Object.keys(after.tables).length, fixtureProfilesRemaining:0, originalRowsPreserved:true });
    } else {
      await compareExisting(db, baseline, false);
      await create(db);
      const state = await fixtureState(db);
      assert.equal(state.expected.length, 45); assert.equal(state.noLogin, 45);
      assert.equal(state.sessions, 0); assert.equal(state.identities, 0);
      await compareExisting(db, baseline, true);
      if (mode === '--rehearse') {
        await remove(db); await compareExisting(db, baseline, false);
        await db.query('rollback'); begun = false;
        assert.deepEqual(await snapshot(), baseline);
      } else {
        assert.deepEqual(reviewed, load('rehearse').reviewed);
        save('baseline', {taskId:'B01',at:new Date().toISOString(),protected:baseline});
        await db.query('commit'); begun = false;
      }
      save(label, { taskId:'B01', at:new Date().toISOString(), status:mode === '--rehearse' ? 'ROLLED_BACK_REHEARSAL_PASS' : 'DISPOSABLE_UI_FIXTURE_PREPARED',
        scriptSha256:sha(fs.readFileSync(__filename)), reviewed, state, committed:mode === '--prepare',
        targetId:A, ids:IDS, limits:['Only recipient A has a real existing Auth session.',
          'The 45 source rows are explicitly fictional test fixtures, not genuine incoming interest.',
          'No passwords, provider identities, notifications, purchases or admin changes.'] });
    }
    console.log(JSON.stringify({mode,status:'PASS',fixtureProfiles:45,protectedTables:Object.keys(baseline.tables).length}));
  } finally { if(begun) await db.query('rollback'); await db.end(); }
}
main().catch(e=>{console.error(e.code==='ERR_ASSERTION'?e.message:(e.code||e.message));process.exitCode=1;});
