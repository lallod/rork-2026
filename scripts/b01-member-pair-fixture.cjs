const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20/member-pair-ui');
const IDS = ['c2741ba3-9008-4a59-8e74-8c493faf8521', '40684b8a-e94a-4bfc-94c1-9501d48b98c3'];
const TABLES = {
  dating_actions: ['actor_id', 'target_id'],
  blocks: ['blocker_id', 'blocked_id'],
  profile_hides: ['viewer_id', 'hidden_user_id'],
};
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const load = name => JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));

async function guard(db) {
  assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
    [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
  const members = (await db.query(`select user_id,role,bio from public.profiles
    where user_id=any($1::uuid[]) order by array_position($1::uuid[],user_id)`, [IDS])).rows;
  assert.equal(members.length, 2);
  members.forEach((member, i) => {
    assert.equal(member.role, 'member');
    assert.equal(member.bio, `STAGING TEST ${i ? 'B' : 'A'}. Fictional adult profile for app testing only.`);
  });
}

async function pair(db) {
  const result = {};
  for (const [table, [owner, target]] of Object.entries(TABLES)) {
    result[table] = (await db.query(`select to_jsonb(t) row from public.${table} t
      where ${owner}=any($1::uuid[]) and ${target}=any($1::uuid[]) order by ${owner},${target}`, [IDS])).rows.map(r => r.row);
  }
  result.matches = (await db.query(`select to_jsonb(t) row from public.matches t
    where user_a_id=any($1::uuid[]) and user_b_id=any($1::uuid[]) order by id`, [IDS])).rows.map(r => r.row);
  result.events = (await db.query(`select to_jsonb(t) row from public.dating_action_events t
    where actor_id=any($1::uuid[]) and target_id=any($1::uuid[]) order by id`, [IDS])).rows.map(r => r.row);
  result.otherEvents = (await db.query(`select count(*)::int count, encode(sha256(convert_to(coalesce(
    string_agg(to_jsonb(t)::text,E'\\n' order by id),''),'UTF8')),'hex') sha256
    from public.dating_action_events t where not(actor_id=any($1::uuid[]) and target_id=any($1::uuid[]))`, [IDS])).rows[0];
  result.sessions = (await db.query(`select user_id,count(*)::int count from auth.sessions
    where user_id=any($1::uuid[]) group by user_id order by user_id`, [IDS])).rows;
  return result;
}

async function main() {
  const mode = process.argv[2];
  assert(['--prepare', '--read', '--restore'].includes(mode), 'Explicit fixture mode required');
  assert.equal(process.argv.length, mode === '--read' ? 4 : 3);
  const label = process.argv[3];
  if (mode === '--read') assert(/^[a-z0-9-]{1,64}$/.test(label));
  if (mode === '--prepare') assert(!fs.existsSync(path.join(OUT, 'baseline.json')), 'Existing fixture must be reconciled, not repeated');
  if (mode === '--restore') assert(!fs.existsSync(path.join(OUT, 'restored.json')), 'Fixture already restored');
  const protectedBefore = mode === '--prepare' ? await snapshot() : null;
  const db = connection();
  let transaction = false;
  try {
    await db.connect();
    await db.query(mode === '--read' ? 'begin read only' : 'begin isolation level serializable');
    transaction = true;
    await db.query("set local statement_timeout='10s'; set local lock_timeout='2s'");
    await guard(db);
    if (mode !== '--read') {
      await db.query('select pg_advisory_xact_lock(261020,101)');
      for (const [table, [owner, target]] of Object.entries(TABLES)) {
        await db.query(`select 1 from public.${table}
          where ${owner}=any($1::uuid[]) and ${target}=any($1::uuid[]) for update`, [IDS]);
      }
    }
    const current = await pair(db);
    if (mode === '--read') {
      save(label, { taskId: 'B01', at: new Date().toISOString(), mode: 'read-only', pair: current });
      await db.query('rollback');
      transaction = false;
      console.log(JSON.stringify({ status: 'READ_ONLY', label, actions: current.dating_actions.map(r => ({
        actor: r.actor_id === IDS[0] ? 'A' : 'B', action: r.action,
      })), sessions: current.sessions.map(r => ({ member: r.user_id === IDS[0] ? 'A' : 'B', count: r.count })) }));
      return;
    }
    if (mode === '--prepare') {
      assert.equal(current.sessions.length, 2, 'Both real member sessions required');
      assert(current.sessions.every(r => r.count >= 1));
      assert.equal(current.dating_actions.length, 2);
      assert.deepEqual(current.dating_actions.map(r => r.id).sort(),
        ['acd4735b-fc53-4ba7-8e4f-213c146a3088', '4116a274-1d8f-4463-8927-937adcc4dce3'].sort());
      assert(current.dating_actions.every(r => r.action === 'like'));
      assert(current.blocks.every(r => r.deleted_at));
      assert.equal(current.profile_hides.length, 0);
      assert.equal(current.matches.length, 1);
      assert(current.matches.every(r => r.unmatched_at), 'Do not alter an active match');
      const triggers = (await db.query(`select pg_get_functiondef(p.oid) body from pg_trigger t
        join pg_proc p on p.oid=t.tgfoid join pg_class c on c.oid=t.tgrelid
        where not t.tgisinternal and c.relnamespace='public'::regnamespace
        and c.relname=any($1::text[])`, [Object.keys(TABLES)])).rows;
      assert(triggers.every(r => !/\b(http|net|dblink|pg_notify|cron)\b/i.test(r.body)), 'External trigger requires review');
      save('baseline', { taskId: 'B01', at: new Date().toISOString(), environment: 'staging',
        ids: IDS, pair: current, protected: protectedBefore, pairSha256: hash(current),
        scope: 'Only the two existing fictional staging member profiles. Preserve original rows and history.',
        purpose: 'Remove the two handled test likes temporarily so actual app UI writes can be observed.',
        cleanup: 'Restore exact original pair action/block/hide rows; retain test audit events; never rewrite matches or messages.' });
      const removed = await db.query('delete from public.dating_actions where id=any($1::uuid[]) returning id',
        [current.dating_actions.map(r => r.id)]);
      assert.equal(removed.rowCount, 2);
      const prepared = await pair(db);
      assert.deepEqual(prepared.matches, current.matches);
      assert.deepEqual(prepared.events, current.events);
      assert.deepEqual(prepared.blocks, current.blocks);
      assert.deepEqual(prepared.profile_hides, current.profile_hides);
      assert.equal(prepared.dating_actions.length, 0);
      await db.query('commit');
      transaction = false;
      save('prepared', { taskId: 'B01', at: new Date().toISOString(), removedTestActions: 2,
        actualAuthSessions: true, productWritesVerified: false, matchHistoryPreserved: true });
      console.log('PREPARED_TWO_MEMBER_FIXTURE');
      return;
    }
    const baseline = load('baseline');
    assert.deepEqual(baseline.ids, IDS);
    assert.equal(hash(baseline.pair), baseline.pairSha256);
    assert.deepEqual(current.matches, baseline.pair.matches, 'Unexpected match change: reconcile without rewriting history');
    assert.deepEqual(current.otherEvents, baseline.pair.otherEvents);
    assert.deepEqual(current.events.filter(row => baseline.pair.events.some(old => old.id === row.id)), baseline.pair.events);
    save('before-restore', { taskId: 'B01', at: new Date().toISOString(), pair: current });
    for (const [table, [owner, target]] of Object.entries(TABLES)) {
      await db.query(`delete from public.${table} where ${owner}=any($1::uuid[]) and ${target}=any($1::uuid[])`, [IDS]);
      if (baseline.pair[table].length) {
        await db.query(`insert into public.${table}
          select * from jsonb_populate_recordset(null::public.${table},$1::jsonb)`,
        [JSON.stringify(baseline.pair[table])]);
      }
    }
    const restored = await pair(db);
    for (const table of [...Object.keys(TABLES), 'matches', 'otherEvents']) assert.deepEqual(restored[table], baseline.pair[table], table);
    assert.deepEqual(restored.events, current.events, 'Keep actual app audit events');
    await db.query('commit');
    transaction = false;
    const after = await snapshot();
    const changedTables = Object.keys(after.tables).filter(table => JSON.stringify(after.tables[table]) !== JSON.stringify(baseline.protected.tables[table]));
    assert(changedTables.every(table => table === 'public.dating_action_events'), 'Unexpected protected table change: ' + changedTables.join(', '));
    for (const field of ['admins', 'schedules', 'sessions', 'schema']) assert.deepEqual(after[field], baseline.protected[field], field);
    save('restored', { taskId: 'B01', at: new Date().toISOString(), status: 'ORIGINAL_PAIR_RESTORED',
      originalRowsAndMatchHistoryEqual: true, actualTestEventsRetained: restored.events.length - baseline.pair.events.length,
      protectedTablesCompared: Object.keys(after.tables).length, changedTables,
      protectedAfter: after, adminAndMfaPreserved: true, noProductionOrPublication: true });
    console.log(JSON.stringify({ status: 'ORIGINAL_PAIR_RESTORED', changedTables,
      actualTestEventsRetained: restored.events.length - baseline.pair.events.length }));
  } finally {
    if (transaction) await db.query('rollback');
    await db.end();
  }
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
