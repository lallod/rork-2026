const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, BASELINE, INSTALLED_GUARD, INSTALLED_GUARD_VERSION, TARGET, buildBundle, verifyFiles,
  isolatedDatabase, footprint, hash } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { writeEvidence, classifyObservation } = require('./admin-language-draft-stage-install.cjs');
const { DATA_TABLES } = require('./admin-language-draft-stage-rehearsal.cjs');
const { STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const VERSION = '202610070001', NAME = 'c02_language_review_release_disabled';
const MIGRATION = `supabase/migrations/${VERSION}_${NAME}.sql`;
const RELEASE_STATE = 'scripts/sql/c02-language-upgrade-release-state.sql';
const EXISTING_STATE = 'scripts/sql/c02-language-upgrade-existing-state.sql';
const TOOLS = ['scripts/admin-language-upgrade-stage.cjs', RELEASE_STATE, EXISTING_STATE,
  'scripts/admin-language-draft-stage-install.cjs', 'scripts/admin-language-draft-stage-rehearsal.cjs',
  'scripts/admin-language-draft-package.cjs', 'scripts/supabase-stage-chat-package.cjs',
  'scripts/profile-access-read-audit.cjs', 'scripts/lib/load-local-target-context.cjs'];
const PRIVATE_TABLES = ['catalog_versions','create_intents','drafts','receipts','registry','revisions'];
const PROTECTED_TABLES = [...DATA_TABLES, 'public.profile_option_groups','public.profile_options','public.app_content_blocks'];
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const canonical = value => JSON.stringify(value, function (key, item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b, 'en'))) : item;
});
const same = (a, b) => assert.equal(canonical(a), canonical(b));
const identityHash = () => hash(canonical(TOOLS.map(file => ({ file, sha256: hash(read(file)) }))));

function safeFile(file, base, limit) {
  const resolved = path.resolve(base, file);
  assert.ok(resolved.startsWith(base + path.sep), 'File must stay in the bounded directory');
  assert.equal(fs.realpathSync(resolved), resolved, 'Linked inputs are not allowed');
  const stat = fs.statSync(resolved); assert.ok(stat.isFile() && stat.size <= limit);
  return resolved;
}
async function loadCandidate(directory) {
  const base = path.resolve(ROOT, directory), parent = path.join(ROOT, 'tmp/c02-language-delivery');
  assert.ok(base.startsWith(parent + path.sep)); assert.equal(fs.realpathSync(base), base);
  const manifest = JSON.parse(fs.readFileSync(safeFile('manifest.json', base, 2_000_000), 'utf8'));
  assert.ok(Array.isArray(manifest.artifacts) && manifest.artifacts.length <= 256);
  const files = new Map(manifest.artifacts.map(row => [row.file, fs.readFileSync(safeFile(row.file, base, 25_000_000))]));
  verifyFiles(files, manifest);
  const current = await buildBundle(); same(manifest, current.manifest);
  for (const [file, bytes] of current.files) assert.ok(bytes.equals(files.get(file)), 'Package differs from current source');
  return candidateFromBundle(current);
}
async function candidateFromBundle(bundle) {
  verifyFiles(bundle.files, bundle.manifest);
  const sql = bundle.files.get('database/upgrade-disabled.body.sql').toString('utf8');
  const identity = { projectRef: TARGET, host: STAGING_HOST, version: VERSION, name: NAME,
    sourceSha256: bundle.manifest.sourceSha256, manifestSha256: hash(JSON.stringify(bundle.manifest, null, 2) + '\n'),
    sqlSha256: hash(sql), executorSha256: identityHash() };
  const db = await isolatedDatabase(true, true);
  try {
    await db.exec('begin'); await db.exec(sql);
    const expected = { language: await footprint(db), release: (await db.query(read(RELEASE_STATE))).rows[0].value };
    await db.exec('rollback');
    return { identity, sql, expected, baseline: JSON.parse(bundle.files.get('database/baseline-footprint.json')) };
  } finally { await db.close(); }
}
function validateApproval(approval, candidate, before, now = Date.now()) {
  assert.ok(approval && typeof approval === 'object');
  same(Object.keys(approval).sort(), ['format','mode','approved','approvedAt','ownerConfirmation','identity','baselineSha256','dependencyReview'].sort());
  assert.equal(approval.format, 'kurdlove.c02-upgrade-approval.v1');
  assert.equal(approval.mode, 'upgrade-disabled-only'); assert.equal(approval.approved, true);
  assert.equal(approval.dependencyReview, true, 'Captured event triggers, defaults and dependencies require review');
  same(approval.identity, candidate.identity); assert.equal(approval.baselineSha256, hash(canonical(before)));
  assert.equal(typeof approval.ownerConfirmation, 'string');
  assert.ok(approval.ownerConfirmation.trim().length >= 10 && approval.ownerConfirmation.length <= 1000);
  assert.equal(typeof approval.approvedAt, 'string');
  const date = Date.parse(approval.approvedAt);
  assert.ok(Number.isFinite(date) && date <= now && now - date <= 86400000, 'Fresh separate approval required');
}
function approvalTemplate(candidate, before) {
  return { format: 'kurdlove.c02-upgrade-approval.v1', mode: 'upgrade-disabled-only', approved: false,
    approvedAt: null, ownerConfirmation: null, dependencyReview: false, identity: candidate.identity,
    baselineSha256: hash(canonical(before)) };
}
async function readState(db) {
  const executor = (await db.query(`select r.rolname as actor,r.rolsuper as superuser,r.rolcreaterole as "createRole",
    b.rolname as "bootstrapRole",b.rolsuper as "bootstrapSuperuser",current_setting('server_version_num')::int as version
    from pg_roles r cross join pg_roles b where r.rolname=current_user and b.oid=10`)).rows[0];
  const data = {};
  for (const table of [...PROTECTED_TABLES, ...PRIVATE_TABLES.map(name => 'language_private.' + name)]) {
    const value = table === 'language_private.revisions' ? "to_jsonb(t)-'review_evidence'" : 'to_jsonb(t)';
    const ledger = table === 'supabase_migrations.schema_migrations';
    data[table] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
      string_agg((${value})::text,E'\n' order by (${value})::text collate "C"),''),'UTF8')),'hex') sha256
      from ${table} t ${ledger ? 'where version<>$1' : ''}`, ledger ? [VERSION] : undefined)).rows[0];
  }
  const release = (await db.query(read(RELEASE_STATE))).rows[0].value;
  const releaseRows = {};
  for (const relation of release.relations || []) if (relation.kind === 'r') {
    assert.match(relation.name, /^language_release_private\.[a-z_]+$/);
    releaseRows[relation.name] = (await db.query(`select count(*)::int n from ${relation.name}`)).rows[0].n;
  }
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows;
  const origins = (await db.query('select version,statements from supabase_migrations.schema_migrations where version=any($1::text[]) order by version',
    [['202610050001', INSTALLED_GUARD_VERSION]])).rows;
  const reviewEvidenceRows = (await db.query("select count(*)::int n from language_private.revisions t where to_jsonb(t)->'review_evidence' is not null and to_jsonb(t)->'review_evidence'<>'null'::jsonb")).rows[0].n;
  const closed = (await db.query(`select not exists(select 1 from language_private.registry where draft_enabled) registries,
    not exists(select 1 from language_private.revisions where state='approved') no_legacy_approval,
    not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')
      and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
       or has_function_privilege('service_role',p.oid,'execute'))) rpcs`)).rows[0];
  const dependencies = (await db.query(`select pg_describe_object(classid,objid,objsubid) object,
    pg_describe_object(refclassid,refobjid,refobjsubid) dependency,deptype from pg_depend
    where refclassid='pg_proc'::regclass and refobjid in ('language_private.parameters(text)'::regprocedure,
      'public.admin_language_draft_command(jsonb)'::regprocedure,'public.admin_language_draft_read(jsonb)'::regprocedure)
    order by object,dependency,deptype`)).rows;
  return { executor, language: await footprint(db), release, releaseRows, data, ledger, origins, closed, dependencies, reviewEvidenceRows,
    existingSchema: (await db.query(read(EXISTING_STATE))).rows };
}
async function readOnlyState(db) {
  await db.query('begin isolation level repeatable read read only');
  try { await db.query('set local search_path=pg_catalog,public'); return await readState(db); }
  finally { await db.query('rollback'); }
}
function validateBefore(state, candidate) {
  assert.equal(state.executor.actor, 'postgres'); assert.equal(typeof state.executor.superuser, 'boolean');
  assert.equal(state.executor.createRole, true); assert.equal(state.executor.bootstrapSuperuser, true);
  assert.ok(typeof state.executor.bootstrapRole === 'string' && state.executor.bootstrapRole.length > 0);
  assert.ok(Number.isInteger(state.executor.version) && state.executor.version >= 160000);
  same(state.language, candidate.baseline);
  same(state.release, { schemas: null, roles: null, memberships: [], functions: null, relations: null });
  same(state.releaseRows, {}); same(state.ledger, []);
  assert.equal(state.reviewEvidenceRows, 0);
  same(state.origins, [{ version: '202610050001', statements: [read(BASELINE)] },
    { version: INSTALLED_GUARD_VERSION, statements: [read(INSTALLED_GUARD)] }]);
  assert.ok(Object.values(state.closed).every(value => value === true));
  same(state.dependencies, []);
}
// Keep migration source byte-identical; package/executor identity is retained in the fsynced precommit receipt.
const ledgerStatements = candidate => [candidate.sql];
function registeredMigration(candidate, required) {
  const files = fs.readdirSync(path.join(ROOT,'supabase/migrations')).filter(file => file.startsWith(VERSION+'_'));
  assert.ok(files.length <= 1, 'Duplicate upgrade migration version');
  if (required) assert.equal(files.length, 1, 'Promote exact approved SQL before applying');
  if (files.length) {
    assert.equal(files[0], path.basename(MIGRATION));
    assert.equal(read(MIGRATION), candidate.sql, 'Registered upgrade SQL differs from the package');
  }
}
function validateAfter(before, after, candidate) {
  validateBefore(before, candidate);
  // PG16+ grants its non-superuser creator ADMIN only, from bootstrap OID 10.
  // Validate both mandatory rows exactly; no client, INHERIT or SET grant is accepted.
  const memberships = before.executor.superuser ? [] : ['language_delivery_reader','language_release_executor'].map(role => ({
    role, member: 'postgres', grantor: before.executor.bootstrapRole, grantorOid: 10, grantorSuperuser: true,
    admin: true, inherit: false, set: false,
  }));
  same(after.executor, before.executor);
  same(after.language, candidate.expected.language); same(after.release, { ...candidate.expected.release, memberships });
  same(after.existingSchema, before.existingSchema); same(after.data, before.data);
  same(after.origins, before.origins); same(after.closed, before.closed); same(after.dependencies, before.dependencies);
  assert.equal(after.reviewEvidenceRows, 0);
  assert.ok(Object.values(after.releaseRows).every(count => count === 0));
  same(after.ledger, [{ version: VERSION, name: NAME, statements: ledgerStatements(candidate) }]);
  return { oldDataAndHistoryPreserved: true, exactDefinitionsAndPrivileges: true, exactLedger: true,
    releaseTablesEmpty: true, clientAccessClosed: true, unrelatedSchemaPreserved: true };
}
async function applyAtomic(db, { candidate, before, approval, persist, now = Date.now() }) {
  const current = await candidateFromBundle(await buildBundle()); same(candidate, current);
  validateBefore(before, candidate); validateApproval(approval, candidate, before, now);
  assert.equal(typeof persist, 'function');
  let commitAttempted = false, after, checks;
  await db.query('begin read write');
  try {
    await db.query("set local search_path=pg_catalog,public;set local lock_timeout='3s';set local statement_timeout='30s';set local idle_in_transaction_session_timeout='60s'");
    const identity = (await db.query("select current_database() database,current_user actor,current_setting('transaction_read_only') read_only")).rows[0];
    same(identity, { database: 'postgres', actor: 'postgres', read_only: 'off' });
    await db.query('select pg_advisory_xact_lock(261007,2)');
    await db.query(`lock table ${[...PROTECTED_TABLES, ...PRIVATE_TABLES.map(name => 'language_private.' + name)].sort().join(',')} in share row exclusive mode`);
    same(await readState(db), before);
    await db.query("select set_config('kurdlove.c02.target_ref',$1,true)", [TARGET]);
    await db.query(candidate.sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3::text[])', [VERSION, NAME, ledgerStatements(candidate)]);
    after = await readState(db); checks = validateAfter(before, after, candidate);
    await persist({ status: 'VALIDATED_NOT_YET_COMMITTED', before, after, checks, identity: candidate.identity });
    commitAttempted = true;
    assert.equal((await db.query('commit')).command, 'COMMIT');
    return { after, checks, commitAcknowledged: true };
  } catch (cause) {
    let rollbackAcknowledged = false;
    try { rollbackAcknowledged = (await db.query('rollback')).command === 'ROLLBACK'; } catch {}
    const code = commitAttempted ? 'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN' : rollbackAcknowledged ? 'UPGRADE_ROLLED_BACK' : 'TRANSACTION_OUTCOME_UNCERTAIN';
    const error = new Error(code, { cause });
    Object.assign(error, { code, expectedAfter: after, commitAttempted, rollbackAcknowledged }); throw error;
  }
}
function classify(before, expected, observed) {
  // Canonical object ordering is irrelevant; exact values and all array entries are required.
  return classifyObservation(JSON.parse(canonical(before)), expected && JSON.parse(canonical(expected)), JSON.parse(canonical(observed)));
}
async function reconcile(db, candidate, evidence) {
  assert.equal(evidence.status, 'VALIDATED_NOT_YET_COMMITTED'); same(evidence.identity, candidate.identity);
  validateAfter(evidence.before, evidence.after, candidate);
  const observed = await readOnlyState(db), status = classify(evidence.before, evidence.after, observed);
  if (status === 'INSTALLED_DISABLED_VERIFIED') validateAfter(evidence.before, observed, candidate);
  return { status, observed, identity: candidate.identity, readOnly: true, automaticRetry: false, activation: false };
}
async function main() {
  const args = process.argv.slice(2), apply = args[0] === '--apply-approved', observe = args[0] === '--reconcile';
  assert.ok(apply || observe || args[0] === '--prepare'); assert.equal(args.length, apply || observe ? 7 : 5);
  assert.equal(args[1], '--bundle'); assert.equal(args[3], '--out');
  if (apply) assert.equal(args[5], '--approval');
  if (observe) assert.equal(args[5], '--evidence');
  const out = outputPath(args.slice(3,5)), candidate = await loadCandidate(args[2]);
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF','SUPABASE_TARGET_DB_HOST','SUPABASE_TARGET_DB_CA_FILE'] });
  const options = packageConnectionOptions({ ...process.env,
    SUPABASE_TARGET_DB_CA_FILE: process.env.SUPABASE_TARGET_DB_CA_FILE || path.join(ROOT,'tmp/certificates/supabase-prod-ca-2021.crt') });
  let approval, evidence;
  if (apply) {
    assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET);
    approval = JSON.parse(fs.readFileSync(safeFile(args[6], ROOT, 16384),'utf8'));
    assert.equal(approval.approved, true); same(approval.identity, candidate.identity);
  }
  if (observe) {
    evidence = JSON.parse(fs.readFileSync(safeFile(args[6],ROOT,8_000_000),'utf8'));
    assert.equal(evidence.status,'VALIDATED_NOT_YET_COMMITTED'); same(evidence.identity,candidate.identity);
    validateAfter(evidence.before,evidence.after,candidate);
  } else registeredMigration(candidate,apply);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', TARGET).getPassword(); assert.ok(password);
  const connect = async () => {
    const db = new Client({ ...options, password, application_name: 'kurdlove-c02-disabled-upgrade', query_timeout: 35000 });
    db.on('error', () => {}); try { await db.connect(); return db; } catch (error) { await db.end().catch(() => {}); throw error; }
  };
  const db = await connect(); let before, expected, result, failure;
  try {
    if (observe) {
      const observed = await reconcile(db,candidate,evidence);
      outputPath(['--out',out]); fs.mkdirSync(out,{recursive:true}); writeEvidence(out,'reconciliation.json',observed);
      console.log(JSON.stringify({ status: observed.status, readOnly: true, automaticRetry: false }));
      if (observed.status === 'RECONCILIATION_REQUIRED') process.exitCode=1;
      return;
    }
    before = await readOnlyState(db); validateBefore(before, candidate);
    if (apply) validateApproval(approval, candidate, before);
    outputPath(['--out', out]); fs.mkdirSync(out, { recursive: true });
    writeEvidence(out, 'before.json', { state: before, identity: candidate.identity, baselineSha256: hash(canonical(before)) });
    if (!apply) {
      writeEvidence(out, 'approval-template.json', approvalTemplate(candidate, before));
      console.log(JSON.stringify({ ok: true, mode: 'read-only preparation', installation: false, activation: false, out })); return;
    }
    writeEvidence(out, 'owner-approval.json', approval);
    try { result = await applyAtomic(db, { candidate, before, approval, persist: record => writeEvidence(out, 'precommit.json', record) }); expected = result.after; }
    catch (error) { failure = error; expected = error.expectedAfter; }
  } finally { await db.end().catch(() => {}); }
  let observer, status = 'RECONCILIATION_REQUIRED';
  try {
    observer = await connect(); const observed = await readOnlyState(observer);
    status = classify(before, expected, observed);
    if (status === 'INSTALLED_DISABLED_VERIFIED') validateAfter(before, observed, candidate);
    writeEvidence(out, 'after.json', { status, observed });
  } catch { status = 'RECONCILIATION_REQUIRED'; }
  finally { await observer?.end().catch(() => {}); }
  writeEvidence(out, 'receipt.json', { task: 'C02', status, identity: candidate.identity,
    commitAcknowledged: result?.commitAcknowledged === true, transactionError: failure?.code || null,
    installationVerified: status === 'INSTALLED_DISABLED_VERIFIED', activation: false, noAutomaticRetry: true });
  console.log(JSON.stringify({ status, activation: false, noAutomaticRetry: true }));
  if (status !== 'INSTALLED_DISABLED_VERIFIED') process.exitCode = 1;
}
module.exports = { VERSION, NAME, MIGRATION, TOOLS, PRIVATE_TABLES, PROTECTED_TABLES, canonical, same, identityHash,
  safeFile, loadCandidate, candidateFromBundle, validateApproval, approvalTemplate, readState, readOnlyState,
  validateBefore, validateAfter, ledgerStatements, registeredMigration, applyAtomic, classify, reconcile };
if (require.main === module) main().catch(() => { console.error('C02_UPGRADE_REFUSED_OR_RECONCILIATION_REQUIRED'); process.exitCode = 2; });
