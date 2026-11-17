const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const {
  STAGING_REF, FILES, packageConnectionOptions, readMigrations, buildPackage, historyComparison, hash,
} = require('./supabase-stage-chat-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const APPROVED_HASHES = [
  '6ff9c152f0930136e6adbe304d2db4a66edb8623cc412d04616fad0ff8d9a9b4',
  '55b1a95d4df3035feab96bb2ffe357b7d22c98675a20a80238df53f06ba4daec',
];
const TARGET_FUNCTIONS = ['send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page'];

function validateActivation(env, args, migrations, approved) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF, 'Explicit staging write confirmation required');
  assert.deepEqual(args, ['--apply-approved-package'], 'Only the named two-file activation is supported');
  assert.equal(approved.projectRef, STAGING_REF);
  assert.equal(approved.preflightPassed, true);
  assert.deepEqual(approved.candidates.map((entry) => entry.file), FILES);
  for (const [index, file] of FILES.entries()) {
    const candidate = migrations.find((entry) => entry.file === file);
    assert.ok(candidate, `Missing candidate ${file}`);
    assert.equal(hash(candidate.sql), APPROVED_HASHES[index], 'Candidate differs from owner-approved source');
    assert.equal(candidate.sha256, APPROVED_HASHES[index]);
    assert.equal(approved.candidates[index].sha256, APPROVED_HASHES[index]);
  }
}

function comparableState(state) {
  const copy = structuredClone(state);
  delete copy.identity.readOnly;
  return hash(JSON.stringify(copy));
}

function checkAfter(before, after, migrations) {
  const comparison = historyComparison(migrations, after.history);
  assert.deepEqual(comparison.pending, []);
  assert.deepEqual(comparison.remoteOnly, []);
  assert.deepEqual(comparison.differentRecordedSource, []);
  assert.equal(comparison.unavailableRecordedSource.length, 0);
  assert.equal(after.history.length, before.history.length + 2);
  for (const name of TARGET_FUNCTIONS) {
    const functions = after.functions.filter((entry) => entry.proname === name);
    assert.equal(functions.length, 1, `${name}: unique function required`);
    assert.ok(functions[0].security_definer && functions[0].authenticated_execute && !functions[0].anon_execute);
    assert.equal(functions[0].result_type, 'jsonb');
  }
  assert.ok(after.indexes.some((entry) => entry.name === 'beta_synthetic_profile_messages_history_idx'
    && entry.valid && entry.ready && JSON.stringify(entry.keys) === JSON.stringify(['sender_id', 'profile_id', 'created_at', 'id'])));
  assert.deepEqual(after.tables, before.tables, 'Table grants/RLS must be unchanged');
  assert.deepEqual(after.policies, before.policies, 'Policies must be unchanged');
  assert.deepEqual(after.triggers, before.triggers, 'Triggers must be unchanged');
  assert.equal(after.messageCounts.total, before.messageCounts.total, 'Messages must not be added/deleted by migration');
  assert.equal(after.messageCounts.notDeleted, before.messageCounts.notDeleted);
  assert.deepEqual(after.functions.filter((entry) => !TARGET_FUNCTIONS.includes(entry.proname)),
    before.functions.filter((entry) => !TARGET_FUNCTIONS.includes(entry.proname)), 'Dependencies must be unchanged');
  return { recordedMigrations: after.history.length, pending: 0, authenticatedContracts: 3,
    messageRowsUnchanged: true, grantsPoliciesTriggersUnchanged: true };
}

async function applyAtomic(client, { migrations, before, readSnapshot, validateAfter, beforeCommit }) {
  let commitAttempted = false;
  await client.query('begin read write');
  try {
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local statement_timeout = '60s'");
    await client.query("select pg_advisory_xact_lock(260928, 6)");
    await client.query('lock table supabase_migrations.schema_migrations, public.beta_synthetic_profile_messages in share row exclusive mode');
    const locked = await readSnapshot();
    const oldState = buildPackage(before, migrations).priorState;
    const lockedState = buildPackage(locked, migrations).priorState;
    assert.equal(comparableState(lockedState), comparableState(oldState), 'Staging changed after preflight; aborting');
    for (const file of FILES) {
      const migration = migrations.find((entry) => entry.file === file);
      await client.query(migration.sql);
      await client.query('insert into supabase_migrations.schema_migrations(version,statements,name) values ($1,$2::text[],$3)',
        [migration.version, [migration.sql], file.slice(file.indexOf('_') + 1, -4)]);
    }
    const after = await readSnapshot();
    const checks = validateAfter(before, after, migrations);
    await beforeCommit(after, checks);
    await client.query("notify pgrst, 'reload schema'");
    commitAttempted = true;
    await client.query('commit');
    return { after, checks };
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    if (commitAttempted) throw new Error('Commit acknowledgement uncertain: inspect staging read-only before any retry', { cause: error });
    throw error;
  }
}

async function main() {
  const migrations = readMigrations(path.join(ROOT, 'supabase/migrations'));
  const approved = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/a06-staging-preflight-2026-09-28/chat-package.json'), 'utf8'));
  validateActivation(process.env, process.argv.slice(2), migrations, approved);
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  assert.ok(password, 'Missing staging database credential');
  const options = { ...packageConnectionOptions(process.env), password };
  const client = new Client(options);
  const sql = fs.readFileSync(path.join(__dirname, 'sql/a06-chat-package-preflight.sql'), 'utf8');
  const readSnapshot = async (db = client) => (await db.query({ text: sql, queryMode: 'extended' })).rows[0].snapshot;
  const runId = crypto.randomUUID();
  const directory = path.join(ROOT, 'tmp/a06-chat-activation', runId);
  const write = (name, data) => fs.writeFileSync(path.join(directory, name),
    typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await client.connect();
  try {
    await client.query('begin isolation level repeatable read read only');
    const before = await readSnapshot();
    const prepared = buildPackage(before, migrations);
    assert.ok(prepared.manifest.preflightPassed, 'Fresh preflight failed');
    assert.equal(prepared.manifest.priorStateSha256, approved.priorStateSha256, 'Approved baseline changed; do not silently broaden the package');
    await client.query('rollback');
    fs.mkdirSync(directory, { recursive: true });
    write('before.json', prepared.priorState);
    write('rollback-reference.sql', prepared.rollback);
    write('approved-package.json', { ...approved, acceptedBy: 'Owner continuation: Neste after the exact two-file staging approval request', runId });
    const applied = await applyAtomic(client, { migrations, before, readSnapshot, validateAfter: checkAfter,
      beforeCommit: async (after, checks) => write('precommit.json', { checks, state: buildPackage(after, migrations).priorState }),
    });
    // A separate connection proves committed catalog state, not just this transaction's view.
    const observer = new Client(options);
    let verified;
    try {
      await observer.connect();
      await observer.query('begin isolation level repeatable read read only');
      const after = await readSnapshot(observer);
      verified = checkAfter(before, after, migrations);
      write('after.json', buildPackage(after, migrations).priorState);
      await observer.query('rollback');
    } finally { await observer.end(); }
    const receipt = { task: 'A06', runId, projectRef: STAGING_REF, status: 'APPLIED_AND_READ_BACK',
      completedAt: new Date().toISOString(), files: approved.candidates, checks: verified,
      atomic: true, separateConnectionReadback: true, productionChanged: false,
      beforeStateSha256: prepared.manifest.priorStateSha256,
      appliedStateSha256: hash(JSON.stringify(buildPackage(applied.after, migrations).priorState)),
    };
    write('receipt.json', receipt);
    console.log(JSON.stringify({ ...receipt, evidence: path.relative(ROOT, directory) }, null, 2));
  } finally {
    await client.query('rollback').catch(() => undefined);
    await client.end();
  }
}

module.exports = { validateActivation, comparableState, applyAtomic, checkAfter };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
