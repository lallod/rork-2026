const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { SOURCE_SHA, validateCandidate } = require('./ai-blocked-contact-candidate.cjs');
const { FILE, snapshot } = require('./a06-ai-blocked-contact-check.cjs');
const { schemaOnly: parentSchemaOnly, TABLES: previousTables } = require('./a06-activate-stage-ai-safety-restoration.cjs');
const TABLES = [...new Set([...previousTables, 'public.beta_synthetic_service_contacts', 'public.beta_synthetic_profile_messages'])];
const VERSION = '202609300001', NAME = 'ai_blocked_contact_guards';
const EVIDENCE = 'docs/verification/a06-ai-blocked-contact-2026-09-30';
const BASELINE = '15c8c2f27d0fde904ffc909ffaa50f381cdf5fa19fe9aba1a87269273330770e';
const CANDIDATE = 'c887e3d8c6f12236b80360fe93f7a13a0634a806cc7593c013f589ecd0031ce7';


const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

function validateActivation(env, args, sql, manifest) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--apply-approved-package']); assert.equal(hash(sql), SOURCE_SHA);
  assert.equal(manifest.projectRef, STAGING_REF); assert.equal(manifest.status, 'PREPARED_NOT_ACTIVATED');
  assert.equal(manifest.baselineFingerprint, BASELINE); assert.equal(manifest.candidateFingerprint, CANDIDATE);
  assert.deepEqual(manifest.files, [{ file: FILE, version: VERSION, sha256: SOURCE_SHA }]);
}
async function readState(db) {
  return { core: await snapshot(db), ledger: (await db.query(
    'select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows };
}
function schemaOnly(core) {
  const copy = structuredClone(core);
  copy.core.core = parentSchemaOnly(copy.core.core);
  delete copy.data;
  return copy;
}
function removeVersion(core) {
  let found = 0;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'versions') {
        assert.equal(value.length, 190); assert.deepEqual(value.pop(), { version: VERSION }); found++;
      } else if (value && typeof value === 'object') walk(value);
    }
  };
  walk(core); assert.equal(found, 1);
  return core;
}
function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.core)), BASELINE, 'Approved baseline changed'); assert.deepEqual(before.ledger, []);
}
function validateApplied(state, sql) {
  assert.equal(hash(sql), SOURCE_SHA);
  assert.deepEqual(state.ledger, [{ version: VERSION, name: NAME, statements: [sql] }]);
  const expected = readJson(path.join(EVIDENCE, 'candidate/candidate.json'));
  assert.equal(hash(JSON.stringify(expected)), CANDIDATE);
  const actual = removeVersion(structuredClone(state.core));
  assert.deepEqual(schemaOnly(actual), schemaOnly(expected), 'Activated schema must match exact tested candidate');
}
function checkAfter(before, after, sql) {
  validateApplied(after, sql);
  validateCandidate(before.core, removeVersion(structuredClone(after.core)), sql);
  return { migrations: 190, updatedContactFunctions: 2, existingDataUnchanged: true, exactTestedCandidate: true };
}
async function applyAtomic(db, { before, sql, read, validate = checkAfter, persist }) {
  let commitAttempted = false;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='5s'"); await db.query("set local statement_timeout='60s'");
    await db.query("set local idle_in_transaction_session_timeout='60s'");
    await db.query("select pg_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe'))");
    await db.query(`lock table supabase_migrations.schema_migrations,public.feature_flags,storage.buckets,${TABLES.join(',')} in share row exclusive mode`);
    assert.deepEqual(await read(), before, 'Staging changed since preflight');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)', [VERSION, [sql], NAME]);
    const after = await read(), checks = validate(before, after, sql); await persist(after, checks);
    commitAttempted = true; await db.query('commit'); return { after, checks };
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    if (commitAttempted) throw new Error('Commit acknowledgement uncertain: inspect read-only before any retry', { cause: error });
    throw error;
  }
}
async function main() {
  const sql = fs.readFileSync(FILE, 'utf8'), manifest = readJson(path.join(EVIDENCE, 'candidate-package.json'));
  validateActivation(process.env, process.argv.slice(2), sql, manifest);
  const rollback = fs.readFileSync(path.join(EVIDENCE, 'rollback-reference.sql'), 'utf8');
  assert.equal(hash(rollback), manifest.rollbackReferenceSha256);
  for (const source of readJson(path.join(EVIDENCE, 'source-manifest.json')).files) {
    assert.equal(hash(fs.readFileSync(source.file)), source.sha256, source.file + ' changed');
  }
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  assert.ok(options.password);
  const db = new Client(options), observer = new Client(options), runId = crypto.randomUUID();
  const directory = path.join('tmp/a06-ai-blocked-contact-activation', runId);
  const write = (name, data) => fs.writeFileSync(path.join(directory, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only'); const before = await readState(db);
    validateBefore(before); await db.query('rollback');
    fs.mkdirSync(directory, { recursive: true }); write('before.json', before);
    write('approved-package.json', { ...manifest, acceptedBy: 'Owner: Neste, directly following the exact single-file staging approval question', runId });
    write('rollback-reference.sql', rollback);
    await applyAtomic(db, { before, sql, read: () => readState(db), persist: async (after, checks) => write('precommit.json', { after, checks }) });
    await observer.connect(); await observer.query('begin isolation level repeatable read read only');
    const after = await readState(observer), checks = checkAfter(before, after, sql);
    write('after.json', after); await observer.query('rollback');
    const receipt = { task: 'A06/H03', runId, projectRef: STAGING_REF, status: 'APPLIED_AND_READ_BACK', completedAt: new Date().toISOString(),
      files: manifest.files, checks, atomic: true, separateConnectionReadback: true, beforeFingerprint: BASELINE,
      afterFingerprint: hash(JSON.stringify(after.core)), sourceSha256: hash(fs.readFileSync(__filename)), productionChanged: false };
    write('receipt.json', receipt); console.log(JSON.stringify({ ...receipt, evidence: directory }, null, 2));
  } finally { await db.query('rollback').catch(() => undefined); await db.end(); await observer.end(); }
}
module.exports = { FILE, SOURCE_SHA, VERSION, NAME, BASELINE, CANDIDATE, EVIDENCE, TABLES, readState, schemaOnly, removeVersion,
  validateActivation, validateBefore, validateApplied, checkAfter, applyAtomic };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
