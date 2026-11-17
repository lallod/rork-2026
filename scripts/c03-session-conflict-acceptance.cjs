const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot: baseSnapshot } = require('./c03-safety-hosted-acceptance.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-session-conflict-2026-10-20');
const ADMIN = '2d0d51ec-3171-48d3-8369-300a721a48bc';
const REPORT = '882ca52b-be6b-4324-9b24-1cfbadcf77b9';
const POST = '815340ca-f545-4a1f-b833-75899f99767f';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, `${name}.json`), 'utf8'));
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};

async function snapshot() {
  const state = await baseSnapshot();
  const db = connection();
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const sessions = (await db.query('select id::text,created_at,aal from auth.sessions where user_id=$1 order by created_at', [ADMIN])).rows
      .map(row => ({ idSha256: hash(row.id), createdAt: row.created_at, assurance: row.aal }));
    const report = (await db.query('select * from public.reports where id=$1', [REPORT])).rows[0];
    const post = (await db.query('select id,author_id,body,status,visibility,deleted_at from public.posts where id=$1', [POST])).rows[0];
    const allAudit = (await db.query('select * from public.admin_actions order by created_at,id')).rows;
    const allEvents = (await db.query('select * from public.moderation_status_events order by created_at,id')).rows;
    const otherReports = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(r)::text,E'\n'
      order by to_jsonb(r)::text collate "C"),''),'UTF8')),'hex') sha256 from public.reports r where id<>$1`, [REPORT])).rows[0];
    const stableAuth = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n'
      order by value::text collate "C"),''),'UTF8')),'hex') sha256 from (select case when id=$1 then
      to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value from auth.users u) x`, [ADMIN])).rows[0];
    assert.equal(report.reason, 'C03 private QA 2026-10-20 - post target test');
    assert.equal(report.target_id, POST);
    assert.equal(report.reporter_id, '14b63a4f-099e-43c8-b29f-3dc3929f11f0');
    assert.equal(post.visibility, 'private');
    assert.equal(post.status, 'hidden');
    assert.ok(post.deleted_at);
    assert.equal(state.admins.length, 1);
    return JSON.parse(JSON.stringify({ ...state, sessions, report, post, allAudit, allEvents, otherReports, stableAuth }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

function compare(before, after, writes, status) {
  const allowed = writes ? ['public.reports', 'public.admin_actions', 'public.moderation_status_events', 'c03_moderation.receipts'] : [];
  // Normal browser refresh may update admin Auth timestamps, never other Auth fields.
  assert.deepEqual(after.stableAuth, before.stableAuth);
  assert.deepEqual(Object.keys(after.tables), Object.keys(before.tables));
  for (const [table, value] of Object.entries(before.tables)) {
    if (!allowed.includes(table) && table !== 'auth.users') assert.deepEqual(after.tables[table], value, table);
  }
  for (const key of ['admins', 'post', 'otherReports', 'stableAuth', 'block', 'members', 'triggers', 'sessions'])
    assert.deepEqual(after[key], before[key], key);
  for (const [key, id] of [['allAudit', 'id'], ['allEvents', 'id'], ['receipts', 'request_id']]) {
    assert.equal(after[key].length, before[key].length + writes, key);
    for (const row of before[key]) assert.deepEqual(after[key].find(value => value[id] === row[id]), row, key);
  }
  assert.equal(after.report.status, status);
  if (!writes) assert.deepEqual(after.report, before.report);
  else {
    const audit = after.allAudit.filter(row => !before.allAudit.some(old => old.id === row.id));
    const events = after.allEvents.filter(row => !before.allEvents.some(old => old.id === row.id));
    assert.ok(audit.every(row => row.admin_id === ADMIN && row.target_id === REPORT));
    assert.ok(events.every(row => row.target_id === REPORT));
  }
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'self-test') {
    const before = read('before'), first = read('after-first'), conflict = read('after-conflict');
    compare(before, first, 1, 'approved');
    compare(first, conflict, 0, 'approved');
    const mutations = [
      value => { value.stableAuth.sha256 = 'changed'; },
      value => { value.sessions.pop(); },
      value => { value.admins.push({ user_id: 'unexpected' }); },
      value => { value.post.status = 'approved'; },
      value => { value.otherReports.sha256 = 'changed'; },
      value => { value.allAudit.pop(); },
      value => { value.allEvents.pop(); },
      value => { value.receipts.pop(); },
      value => { value.report.status = 'rejected'; },
      value => { value.tables['public.profiles'].sha256 = 'changed'; },
    ];
    for (const change of mutations) {
      const value = structuredClone(conflict); change(value);
      assert.throws(() => compare(first, value, 0, 'approved'));
    }
    console.log(JSON.stringify({ status: 'PASS', checks: mutations.length + 2, network: false }));
    return;
  }
  const transitions = {
    'after-first': ['before', 1, 'approved'],
    'after-conflict': ['after-first', 0, 'approved'],
    'after-restored': ['after-conflict', 1, 'rejected'],
  };
  assert.ok(mode === 'before' || Object.hasOwn(transitions, mode));
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Reconcile saved evidence before retry');
  const current = await snapshot();
  if (mode === 'before') {
    assert.equal(current.report.status, 'rejected');
    assert.equal(current.sessions.length, 2);
    assert.equal(new Set(current.sessions.map(row => row.idSha256)).size, 2);
    assert.equal(current.allAudit.length, 29);
    assert.equal(current.receipts.length, 12);
  } else {
    const [previous, writes, status] = transitions[mode];
    compare(read(previous), current, writes, status);
  }
  save(mode, current);
  console.log(JSON.stringify({ mode, status: 'PASS', sessions: current.sessions.length,
    reportStatus: current.report.status, audit: current.allAudit.length, receipts: current.receipts.length }));
}

if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_SESSION_CHECK_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
module.exports = { snapshot, compare, save, read, OUT };
