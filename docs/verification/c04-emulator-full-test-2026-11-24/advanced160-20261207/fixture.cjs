const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connection } = require('../scripts/integration-assurance-stage.cjs');
const { snapshot } = require('../scripts/c05-worker-rejection-acceptance.cjs');
const OUT = path.resolve(__dirname, '../docs/verification/c04-emulator-full-test-2026-11-24/advanced160-20261207');
const A = 'c2741ba3-9008-4a59-8e74-8c493faf8521';
const B = '40684b8a-e94a-4bfc-94c1-9501d48b98c3';
const FIELDS = {
  profiles: { id: B, keys: ['education'] },
  kurdish_culture_info: { id: B, keys: ['dialect', 'dialects', 'other_languages'] },
  user_settings: { id: A, keys: ['age_min', 'age_max', 'distance_km', 'gender_preference', 'relationship_intent', 'region_preference', 'verified_only', 'online_only', 'with_photos_only', 'privacy_preferences'] },
  dating_preferences: { id: A, keys: ['min_age', 'max_age', 'max_distance_km', 'gender_preferences', 'region_preferences', 'relationship_intent'] },
};
const save = (name, data) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
};
const load = name => JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));
const withoutTime = row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'updated_at'));

async function read(db) {
  const rows = {}, unaffected = {};
  for (const [table, { id }] of Object.entries(FIELDS)) {
    const result = await db.query(`select to_jsonb(t) row from public.${table} t where user_id=$1`, [id]);
    assert.equal(result.rowCount, 1, table);
    rows[table] = result.rows[0].row;
    unaffected[table] = (await db.query(`select count(*)::int count, md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by user_id),'')) digest from public.${table} t where user_id<>$1`, [id])).rows[0];
  }
  const actions = (await db.query('select to_jsonb(t) row from public.dating_actions t where actor_id=any($1::uuid[]) and target_id=any($1::uuid[]) order by id', [[A, B]])).rows.map(r => r.row);
  const matches = (await db.query('select to_jsonb(t) row from public.matches t where user_a_id=any($1::uuid[]) and user_b_id=any($1::uuid[]) order by id', [[A, B]])).rows.map(r => r.row);
  return { rows, unaffected, actions, matches };
}

async function guardUnchangedTables(db, baseline, allowed) {
  for (const [table, expected] of Object.entries(baseline.tables)) {
    if (allowed.includes(table)) continue;
    assert(/^[a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*$/.test(table), 'Unexpected snapshot table identifier');
    const actual = (await db.query(`select count(*)::int count, encode(sha256(convert_to(coalesce(
      string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${table} t`)).rows[0];
    assert.deepEqual(actual, expected, 'Unexpected side effect before commit: ' + table);
  }
}

async function main() {
  const mode = process.argv[2], label = process.argv[3];
  assert(['--prepare', '--read', '--restore'].includes(mode));
  assert.equal(process.argv.length, mode === '--read' ? 4 : 3);
  if (mode === '--read') assert(/^[a-z0-9-]{1,64}$/.test(label));
  if (mode === '--prepare') assert(!fs.existsSync(path.join(OUT, 'baseline.json')), 'Do not repeat prepared fixture');
  if (mode === '--restore') assert(!fs.existsSync(path.join(OUT, 'restored.json')), 'Already restored');
  const protectedBefore = mode === '--prepare' ? await snapshot() : null;
  const db = connection();
  let transaction = false;
  try {
    await db.connect();
    await db.query(mode === '--read' ? 'begin read only' : 'begin isolation level serializable');
    transaction = true;
    await db.query("set local statement_timeout='10s'; set local lock_timeout='2s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const members = (await db.query('select user_id,role,bio from public.profiles where user_id=any($1::uuid[]) order by array_position($1::uuid[],user_id)', [[A, B]])).rows;
    assert.equal(members.length, 2);
    members.forEach((r, i) => {
      assert.equal(r.role, 'member');
      assert.equal(r.bio, `STAGING TEST ${i ? 'B' : 'A'}. Fictional adult profile for app testing only.`);
    });
    if (mode !== '--read') await db.query('select pg_advisory_xact_lock(261020,102)');
    const state = await read(db);
    if (mode === '--read') {
      save(label, { taskId: 'B01', at: new Date().toISOString(), readOnly: true, state });
      await db.query('rollback'); transaction = false;
      console.log(JSON.stringify({ label, filters: state.rows.user_settings.privacy_preferences.discoveryFilters }));
      return;
    }
    if (mode === '--prepare') {
      assert.deepEqual(state.actions.map(r => r.id).sort(), ['acd4735b-fc53-4ba7-8e4f-213c146a3088', '4116a274-1d8f-4463-8927-937adcc4dce3'].sort());
      assert.equal(state.matches.length, 1);
      assert(state.matches.every(r => r.unmatched_at));
      save('baseline', { taskId: 'B01', at: new Date().toISOString(), state, protected: protectedBefore });
      await db.query('delete from public.dating_actions where id=any($1::uuid[])', [state.actions.map(r => r.id)]);
      await db.query('update public.profiles set education=$2 where user_id=$1', [B, "Bachelor's degree"]);
      await db.query('update public.kurdish_culture_info set dialect=$2,dialects=$3,other_languages=$4 where user_id=$1', [B, 'Sorani', ['Sorani', 'Kurmanji'], ['English']]);
      const prepared = await read(db);
      assert.deepEqual(prepared.matches, state.matches);
      assert.deepEqual(prepared.unaffected, state.unaffected);
      await guardUnchangedTables(db, protectedBefore, ['public.dating_actions', 'public.profiles', 'public.kurdish_culture_info']);
      await db.query('commit'); transaction = false;
      save('prepared', { taskId: 'B01', at: new Date().toISOString(), state: prepared });
      console.log('FILTER_FIXTURE_PREPARED');
      return;
    }
    const baseline = load('baseline');
    assert.equal(state.actions.length, 0, 'Do not overwrite unexpected product action');
    assert.deepEqual(state.matches, baseline.state.matches);
    assert.deepEqual(state.unaffected, baseline.state.unaffected);
    save('before-restore', { taskId: 'B01', at: new Date().toISOString(), state });
    for (const [table, { id, keys }] of Object.entries(FIELDS)) {
      // Restore only the documented fixture fields; keep trigger-maintained timestamps honest.
      await db.query(`update public.${table} t set ${keys.map(key => `${key}=saved.${key}`).join(',')} from jsonb_populate_record(null::public.${table},$2::jsonb) saved where t.user_id=$1`, [id, JSON.stringify(baseline.state.rows[table])]);
    }
    await db.query('insert into public.dating_actions select * from jsonb_populate_recordset(null::public.dating_actions,$1::jsonb)', [JSON.stringify(baseline.state.actions)]);
    const restored = await read(db);
    for (const table of Object.keys(FIELDS)) assert.deepEqual(withoutTime(restored.rows[table]), withoutTime(baseline.state.rows[table]), table);
    assert.deepEqual(restored.actions, baseline.state.actions);
    assert.deepEqual(restored.matches, baseline.state.matches);
    assert.deepEqual(restored.unaffected, baseline.state.unaffected);
    await guardUnchangedTables(db, baseline.protected, Object.keys(FIELDS).map(k => 'public.' + k));
    await db.query('commit'); transaction = false;
    const after = await snapshot();
    const changedTables = Object.keys(after.tables).filter(t => JSON.stringify(after.tables[t]) !== JSON.stringify(baseline.protected.tables[t]));
    assert(changedTables.every(t => Object.keys(FIELDS).map(k => 'public.' + k).includes(t)), 'Unexpected changed table: ' + changedTables.join(','));
    for (const f of ['admins', 'schedules', 'sessions', 'schema']) assert.deepEqual(after[f], baseline.protected[f], f);
    save('restored', { taskId: 'B01', at: new Date().toISOString(), status: 'FILTER_FIXTURE_RESTORED', state: restored,
      protectedAfter: after, protectedTablesCompared: Object.keys(after.tables).length, changedTables,
      allOriginalBusinessValuesRestored: true, onlyFixtureUpdatedAtMayDiffer: true, otherMembersAndHistoryPreserved: true });
    console.log(JSON.stringify({ status: 'FILTER_FIXTURE_RESTORED', changedTables, protectedTablesCompared: Object.keys(after.tables).length }));
  } finally {
    if (transaction) await db.query('rollback');
    await db.end();
  }
}
main().catch(e => { console.error(e.code === 'ERR_ASSERTION' ? e.message : (e.code || e.message)); process.exitCode = 1; });
