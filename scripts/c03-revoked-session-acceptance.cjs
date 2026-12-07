const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot, compare, read } = require('./c03-session-conflict-acceptance.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/c03-revoked-session-2026-10-20');
const ADMIN = '2d0d51ec-3171-48d3-8369-300a721a48bc';
const OWNER = '2d3bf16310afdeb7b07bd83a39ba10c3123be62ec6293d521216727e1355246c';
const TEST = 'c5874bb70d3235b87a435d8bc351f32cd25e3d3011fae4f3680822af4e376b89';
const TABLES = [['auth.sessions', 'id'], ['auth.refresh_tokens', 'session_id'], ['auth.mfa_amr_claims', 'session_id']];
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};

function validate(state) {
  assert.deepEqual(state.target, [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
  assert.deepEqual(state.admins, [{ user_id: ADMIN, role: 'super_admin', status: 'active', deleted_at: null, is_synthetic_user: false }]);
  assert.deepEqual(state.sessions.map(row => row.hash), [OWNER, TEST]);
  assert.ok(state.sessions.every(row => row.aal === 'aal1' && row.not_after === null));
  assert.equal(state.sessions[1].createdAt, '2026-10-20T01:44:44.158Z');
  assert.deepEqual(state.constraints, [
    { table_name: 'auth.mfa_amr_claims', definition: 'FOREIGN KEY (session_id) REFERENCES auth.sessions(id) ON DELETE CASCADE' },
    { table_name: 'auth.refresh_tokens', definition: 'FOREIGN KEY (session_id) REFERENCES auth.sessions(id) ON DELETE CASCADE' },
  ]);
  assert.deepEqual(state.triggers, []);
  assert.equal(state.tables['auth.sessions'].selected, 1);
}

async function authSnapshot(db) {
  const target = (await db.query('select project_ref,environment from c01_integration_assurance.target')).rows;
  const admins = (await db.query(`select user_id,role,status,deleted_at,is_synthetic_user from public.profiles
    where role in ('admin','super_admin') order by user_id`)).rows;
  const sessions = (await db.query(`select encode(sha256(convert_to(id::text,'UTF8')),'hex') hash,
    created_at,aal,not_after from auth.sessions where user_id=$1 order by created_at`, [ADMIN])).rows
    .map(({ created_at, ...row }) => ({ ...row, createdAt: created_at.toISOString() }));
  const constraints = (await db.query(`select conrelid::regclass::text table_name,pg_get_constraintdef(oid) definition
    from pg_constraint where contype='f' and confrelid='auth.sessions'::regclass order by 1,2`)).rows;
  const triggers = (await db.query(`select tgrelid::regclass::text table_name,tgname,pg_get_triggerdef(oid) definition
    from pg_trigger where tgrelid in ('auth.sessions'::regclass,'auth.refresh_tokens'::regclass,'auth.mfa_amr_claims'::regclass)
    and not tgisinternal order by 1,2`)).rows;
  const tables = {};
  for (const [table, column] of TABLES) {
    // Only hashes and counts leave PostgreSQL, never refresh tokens or session IDs.
    tables[table] = (await db.query(`select count(*)::int count,
      count(*) filter(where encode(sha256(convert_to(${column}::text,'UTF8')),'hex')=$1)::int selected,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C")
        filter(where encode(sha256(convert_to(${column}::text,'UTF8')),'hex') is distinct from $1),''),'UTF8')),'hex') otherSha256
      from ${table} t`, [TEST])).rows[0];
  }
  return { target, admins, sessions, constraints, triggers, tables };
}

function verifyRevocation(before, after) {
  for (const key of ['target', 'admins', 'constraints', 'triggers']) assert.deepEqual(after[key], before[key], key);
  assert.deepEqual(after.sessions, before.sessions.filter(row => row.hash !== TEST));
  assert.equal(after.sessions[0].hash, OWNER);
  for (const [table] of TABLES) {
    assert.equal(after.tables[table].count, before.tables[table].count - before.tables[table].selected, table);
    assert.equal(after.tables[table].selected, 0, table);
    assert.equal(after.tables[table].otherSha256, before.tables[table].otherSha256, table);
  }
}

async function capture() {
  const db = connection(); await db.connect();
  try { await db.query('begin isolation level repeatable read read only'); return await authSnapshot(db); }
  finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

function verifyProductPreserved(before, after) {
  assert.deepEqual(before.sessions.map(row => row.idSha256), [OWNER, TEST]);
  const retained = before.sessions.filter(row => row.idSha256 === OWNER);
  assert.deepEqual(after.sessions, retained, 'Only the approved test session may disappear');
  compare({ ...before, sessions: retained }, after, 0, 'rejected');
}

async function main() {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3);
  if (mode === 'self-test') {
    const before = JSON.parse(fs.readFileSync(path.join(OUT, 'preflight.json'), 'utf8')).auth;
    validate(before);
    const mutations = [
      s => { s.target[0].environment = 'production'; },
      s => { s.target[0].project_ref = 'wrong'; },
      s => { s.admins[0].role = 'member'; },
      s => { s.admins[0].user_id = 'other'; },
      s => { s.admins.push({ ...s.admins[0] }); },
      s => { s.sessions.reverse(); },
      s => { s.sessions.pop(); },
      s => { s.sessions[1].hash = OWNER; },
      s => { s.sessions[1].createdAt = 'changed'; },
      s => { s.sessions[1].not_after = 'expired'; },
      s => { s.constraints.pop(); },
      s => { s.triggers.push({ tgname: 'unexpected' }); },
      s => { s.tables['auth.sessions'].selected = 2; },
    ];
    for (const mutate of mutations) { const copy = structuredClone(before); mutate(copy); assert.throws(() => validate(copy)); }
    const after = structuredClone(before); after.sessions = after.sessions.filter(row => row.hash !== TEST);
    for (const [table] of TABLES) { after.tables[table].count -= after.tables[table].selected; after.tables[table].selected = 0; }
    verifyRevocation(before, after);
    for (const [table] of TABLES) {
      const wrong = structuredClone(after); wrong.tables[table].otherSha256 = 'changed';
      assert.throws(() => verifyRevocation(before, wrong));
    }
    const productBefore = JSON.parse(fs.readFileSync(path.join(OUT, 'preflight.json'), 'utf8')).product;
    const productAfter = structuredClone(productBefore);
    productAfter.sessions = productAfter.sessions.filter(row => row.idSha256 === OWNER);
    verifyProductPreserved(productBefore, productAfter);
    const productMutations = [
      s => { s.sessions = []; },
      s => { s.sessions = structuredClone(productBefore.sessions); },
      s => { s.sessions[0].idSha256 = TEST; },
      s => { s.allAudit.pop(); },
      s => { s.receipts.pop(); },
      s => { s.post.status = 'approved'; },
      s => { s.stableAuth.sha256 = 'changed'; },
      s => { s.tables['public.profiles'].sha256 = 'changed'; },
    ];
    for (const mutate of productMutations) {
      const copy = structuredClone(productAfter); mutate(copy);
      assert.throws(() => verifyProductPreserved(productBefore, copy));
    }
    console.log(JSON.stringify({ status: 'PASS', checks: mutations.length + TABLES.length + productMutations.length + 3, network: false }));
    return;
  }
  if (mode === 'after-hosted') {
    assert.equal(fs.existsSync(path.join(OUT, 'hosted-acceptance.json')), false, 'Reconcile existing evidence before retry');
    const revocation = JSON.parse(fs.readFileSync(path.join(OUT, 'revocation.json'), 'utf8'));
    const before = JSON.parse(fs.readFileSync(path.join(OUT, 'revocation-start.json'), 'utf8')).product;
    const observed = JSON.parse(fs.readFileSync(path.join(OUT, 'hosted-observation.json'), 'utf8'));
    assert.equal(revocation.status, 'SCOPED_TEST_SESSION_REVOKED');
    assert.equal(observed.testSession.confirmationOpened, false);
    assert.equal(observed.testSession.executeSubmitted, false);
    assert.equal(observed.ownerSession.confirmationOpened, true);
    assert.equal(observed.ownerSession.cancelClicked, true);
    assert.equal(observed.ownerSession.executeSubmitted, false);
    for (const image of observed.screenshots) assert.ok(fs.statSync(path.join(OUT, image)).size > 0);
    const product = await snapshot();
    verifyProductPreserved(before, product);
    const auth = await capture();
    verifyRevocation(revocation.before, auth);
    save('hosted-acceptance', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_SCOPED_REVOKED_SESSION_PREPARE',
      observation: observed, product, auth, preservedProductTables: Object.keys(product.tables).length,
      ownerSessionPreserved: true, noModerationWrites: true, audit: product.allAudit.length, receipts: product.receipts.length,
      limits: ['Revoked-session prepare denial only; no confirmed moderation execution was attempted.',
        'No role change, natural JWT expiry, committed lost-response retry or production acceptance is claimed.'] });
    console.log(JSON.stringify({ status: 'PASS_SCOPED_REVOKED_SESSION_PREPARE', sessions: auth.sessions.length,
      audit: product.allAudit.length, receipts: product.receipts.length, productTables: Object.keys(product.tables).length }));
    return;
  }
  assert.ok(['preflight', '--approved-revoke-test-session'].includes(mode));
  const evidenceName = mode === 'preflight' ? 'preflight' : 'revocation-start';
  assert.equal(fs.existsSync(path.join(OUT, `${evidenceName}.json`)), false, 'Reconcile existing evidence before retry');
  const product = await snapshot();
  compare(read('after-restored'), product, 0, 'rejected');
  const auth = await capture(); validate(auth);
  if (mode === 'preflight') {
    save('preflight', { taskId: 'C03', at: new Date().toISOString(), readOnly: true, product, auth,
      limits: ['No session revoked, role changed, token read or browser storage copied.', 'Separate scoped approval is required before the revoke mode.'] });
    console.log(JSON.stringify({ status: 'PASS_READ_ONLY_PREFLIGHT', adminAccounts: auth.admins.length, sessions: auth.sessions.length,
      selectedSessionRows: auth.tables['auth.sessions'].selected, selectedRefreshRows: auth.tables['auth.refresh_tokens'].selected }));
    return;
  }
  const db = connection(); await db.connect(); let committed = false;
  try {
    await db.query('begin isolation level repeatable read');
    await db.query("set local lock_timeout='2s'");
    await db.query("set local statement_timeout='5s'");
    const before = await authSnapshot(db); validate(before);
    save('revocation-start', { taskId: 'C03', at: new Date().toISOString(), before, product,
      approval: 'Requires the owner reply to the specific separate admin test session revocation question.' });
    const deleted = (await db.query(`delete from auth.sessions where user_id=$1
      and encode(sha256(convert_to(id::text,'UTF8')),'hex')=$2
      returning encode(sha256(convert_to(id::text,'UTF8')),'hex') hash`, [ADMIN, TEST])).rows;
    assert.deepEqual(deleted, [{ hash: TEST }]);
    const after = await authSnapshot(db); verifyRevocation(before, after);
    await db.query('commit'); committed = true;
    save('revocation', { taskId: 'C03', at: new Date().toISOString(), status: 'SCOPED_TEST_SESSION_REVOKED', before, after,
      ownerSessionPreserved: true, rolePasswordMfaUnchanged: true, hostedAcceptance: 'Not yet tested; no success inferred from SQL revocation.' });
    console.log(JSON.stringify({ status: 'SCOPED_TEST_SESSION_REVOKED', ownerSessionPreserved: true, adminAccounts: after.admins.length }));
  } finally { if (!committed) await db.query('rollback').catch(() => {}); await db.end(); }
}

if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_SESSION_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
module.exports = { validate, verifyRevocation, verifyProductPreserved, authSnapshot };
