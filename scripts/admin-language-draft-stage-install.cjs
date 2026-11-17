const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildBundle } = require('./admin-language-draft-stage-bundle.cjs');
const { validateBundle } = require('./admin-language-draft-stage-runtime-check.cjs');
const { outputPath, prepare } = require('./admin-language-draft-package.cjs');
const { validateBaseline, DATA_TABLES } = require('./admin-language-draft-stage-rehearsal.cjs');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions, readMigrations } = require('./supabase-stage-chat-package.cjs');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const ROOT = path.resolve(__dirname, '..');
const VERSION = '202610050001', NAME = 'c02_language_drafts_disabled';
const MIGRATION = `supabase/migrations/${VERSION}_${NAME}.sql`;
const EXISTING_SCHEMA = 'scripts/sql/c02-language-install-existing-schema.sql';
const WHOLE_SCHEMA = 'scripts/sql/c02-language-draft-schema-fingerprint.sql';
const BASELINE = 'docs/verification/c02-language-draft-package-2026-10-05/staging/';
const TABLES = ['catalog_versions', 'create_intents', 'drafts', 'receipts', 'registry', 'revisions'];
const TOOL_FILES = ['scripts/admin-language-draft-stage-install.cjs', EXISTING_SCHEMA, WHOLE_SCHEMA,
  'scripts/admin-language-draft-stage-bundle.cjs', 'scripts/admin-language-draft-stage-runtime-check.cjs',
  'scripts/admin-language-draft-package.cjs', 'scripts/admin-language-draft-stage-rehearsal.cjs',
  'scripts/supabase-stage-chat-package.cjs', 'scripts/profile-access-read-audit.cjs'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const toolIdentity = () => hash(JSON.stringify(TOOL_FILES.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) }))));

function installationIdentity(bundle = buildBundle()) {
  const sql = bundle.files.get('database/install-disabled.body.sql').toString('utf8');
  return { sql, identity: { projectRef: STAGING_REF, host: STAGING_HOST, version: VERSION, name: NAME,
    artifactsSha256: bundle.manifest.artifactsSha256, installSqlSha256: hash(sql), executorSha256: toolIdentity() } };
}
function validateApproval(approval, identity, before, now = Date.now()) {
  assert.deepEqual(Object.keys(approval).sort(), ['approved', 'approvedAt', 'baselineSha256', 'format', 'identity', 'mode', 'ownerConfirmation'].sort());
  assert.equal(approval.format, 'kurdlove.c02-disabled-install-approval.v1');
  assert.equal(approval.mode, 'install-disabled-only'); assert.equal(approval.approved, true);
  assert.deepEqual(approval.identity, identity);
  assert.equal(approval.baselineSha256, hash(JSON.stringify(before)), 'Approved database snapshot changed');
  assert.equal(typeof approval.ownerConfirmation, 'string');
  assert.ok(approval.ownerConfirmation.trim().length >= 10 && approval.ownerConfirmation.length <= 1000, 'Separate owner confirmation required');
  const approvedAt = Date.parse(approval.approvedAt);
  assert.ok(Number.isFinite(approvedAt) && approvedAt <= now && now - approvedAt <= 24 * 60 * 60 * 1000, 'Approval must be dated within the last 24 hours');
}
function validateRegisteredMigrations(migrations, required, sql) {
  const candidate = migrations.filter(row => row.version === VERSION);
  assert.ok(candidate.length <= 1, 'Duplicate candidate migration version');
  if (required) assert.equal(candidate.length, 1, 'Promote the exact approved SQL source to the migration ledger path before applying');
  if (candidate.length) {
    assert.equal(candidate[0].file, path.basename(MIGRATION));
    assert.equal(hash(candidate[0].sql), hash(sql), 'Registered migration source differs from the approved package');
  }
  return migrations.filter(row => row.version !== VERSION);
}
function registeredMigrations(required, sql) {
  return validateRegisteredMigrations(readMigrations(path.join(ROOT, 'supabase/migrations')), required, sql);
}
function parseRun(argv, env) {
  const apply = argv[0] === '--apply-approved-package';
  assert.ok(apply || argv[0] === '--prepare');
  assert.equal(argv.length, apply ? 7 : 5);
  assert.equal(argv[1], '--bundle'); assert.equal(argv[3], '--out');
  if (apply) assert.equal(argv[5], '--approval');
  const out = outputPath(argv.slice(3, 5));
  const bundle = validateBundle(argv[2]);
  const options = packageConnectionOptions(env);
  if (apply) assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF, 'Explicit staging write confirmation required');
  let approval;
  if (apply) {
    const file = path.resolve(ROOT, argv[6]);
    assert.ok(file.startsWith(ROOT + path.sep)); assert.equal(fs.realpathSync(file), file);
    assert.ok(fs.statSync(file).isFile() && fs.statSync(file).size <= 16384);
    approval = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  return { apply, out, bundle, options, approval };
}

async function readState(db) {
  const wholeSchema = (await db.query(read(WHOLE_SCHEMA))).rows;
  const existingSchema = (await db.query(read(EXISTING_SCHEMA))).rows;
  const protectedData = {};
  for (const table of DATA_TABLES) {
    const ledger = table === 'supabase_migrations.schema_migrations';
    protectedData[table] = (await db.query(`select count(*)::int as count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') as sha256
      from ${table} t ${ledger ? 'where version<>$1' : ''}`, ledger ? [VERSION] : undefined)).rows[0];
  }
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1 order by version', [VERSION])).rows;
  const namespace = (await db.query("select oid,pg_get_userbyid(nspowner) owner,nspacl::text acl from pg_namespace where nspname='language_private'")).rows;
  const functions = (await db.query(`select n.nspname||'.'||p.proname name,p.prosrc body,p.prosecdef definer,p.proconfig config,
    pg_get_userbyid(p.proowner) owner,pg_get_function_identity_arguments(p.oid) arguments,
    exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee<>p.proowner) as foreign_grants
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='language_private'
    or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')) order by 1,arguments`)).rows;
  const tables = (await db.query(`select c.oid,c.relname name,c.relrowsecurity rls,pg_get_userbyid(c.relowner) owner,
    exists(select 1 from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where a.grantee<>c.relowner) as foreign_grants
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='language_private' and c.relkind='r' order by c.relname`)).rows;
  for (const table of tables) {
    assert.ok(TABLES.includes(table.name), 'Unexpected private table');
    table.rows = (await db.query(`select count(*)::int n from language_private.${table.name}`)).rows[0].n;
  }
  const privateAccess = namespace.length ? (await db.query(`select
    exists(select 1 from pg_namespace n, lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      where n.nspname='language_private' and a.grantee<>n.nspowner) as schema_grants,
    exists(select 1 from pg_policies where schemaname='language_private') as policies,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where (n.nspname='language_private' or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')))
      and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) as callable
    `)).rows[0] : null;
  return { wholeSchema, existingSchema, protectedData, ledger, namespace, functions, tables, privateAccess };
}
function validateBefore(state) {
  assert.equal(state.existingSchema.length, state.wholeSchema.length);
  assert.deepEqual(state.wholeSchema, state.existingSchema);
  assert.deepEqual(state.ledger, []); assert.deepEqual(state.namespace, []);
  assert.deepEqual(state.functions, []); assert.deepEqual(state.tables, []);
  assert.deepEqual(Object.keys(state.protectedData), DATA_TABLES);
}
function validateAfter(before, after, sql) {
  validateBefore(before);
  assert.deepEqual(after.existingSchema, before.existingSchema, 'An existing schema object changed');
  assert.deepEqual(after.protectedData, before.protectedData, 'Existing data, accounts, MFA, flags or migration history changed');
  assert.deepEqual(after.ledger, [{ version: VERSION, name: NAME, statements: [sql] }]);
  assert.equal(after.namespace.length, 1); assert.equal(after.namespace[0].owner, 'postgres');
  assert.deepEqual(after.privateAccess, { schema_grants: false, policies: false, callable: false });
  assert.deepEqual(after.tables.map(row => row.name), TABLES);
  for (const row of after.tables) {
    assert.equal(row.owner, 'postgres'); assert.equal(row.rls, true); assert.equal(row.foreign_grants, false); assert.equal(row.rows, 0);
  }
  // These bodies come only from the frozen, previously rehearsed SQL, not arbitrary input.
  const bodies = new Map([...sql.matchAll(/create function ([a-z_.]+)\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g)].map(match => [match[1], match[2]]));
  assert.equal(bodies.size, 11); assert.equal(after.functions.length, 11);
  for (const row of after.functions) {
    assert.equal(row.body, bodies.get(row.name)); assert.equal(row.owner, 'postgres'); assert.equal(row.foreign_grants, false);
    assert.equal(row.definer, row.name === 'language_private.require_admin' || row.name.startsWith('public.'));
    assert.deepEqual(row.config, row.name.startsWith('public.') ? ['search_path=pg_catalog', 'statement_timeout=10s', 'lock_timeout=3s'] : ['search_path=pg_catalog']);
    if (row.name.startsWith('public.')) assert.equal(row.arguments, 'payload jsonb');
  }
  return { closedRpcs: 2, emptyPrivateTables: 6, checkedFunctions: 11, priorSchemaAndDataUnchanged: true, exactLedgerEntry: true };
}
async function readOnlyState(db) {
  await db.query('begin isolation level repeatable read read only');
  try { return await readState(db); } finally { await db.query('rollback'); }
}
async function applyAtomic(db, { before, sql, identity, approval, persist, now = Date.now() }) {
  const current = installationIdentity();
  assert.deepEqual(identity, current.identity); assert.equal(sql, current.sql);
  validateBefore(before); validateApproval(approval, identity, before, now);
  assert.equal(typeof persist, 'function');
  let commitAttempted = false, after, checks;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='3s';set local statement_timeout='30s';set local idle_in_transaction_session_timeout='60s'");
    const tx = (await db.query("select current_database() as database,current_user as role,current_setting('transaction_read_only') as read_only")).rows[0];
    assert.deepEqual(tx, { database: 'postgres', role: 'postgres', read_only: 'off' });
    await db.query('select pg_advisory_xact_lock(261005,2)');
    await db.query(`lock table ${DATA_TABLES.join(',')} in share row exclusive mode`);
    assert.deepEqual(await readState(db), before, 'Staging changed after the approved snapshot');
    await db.query("select set_config('kurdlove.c02.target_ref',$1,true)", [STAGING_REF]);
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)', [VERSION, [sql], NAME]);
    after = await readState(db); checks = validateAfter(before, after, sql);
    await persist({ before, after, checks, identity, status: 'VALIDATED_NOT_YET_COMMITTED' });
    commitAttempted = true;
    const committed = await db.query('commit');
    assert.equal(committed.command, 'COMMIT', 'Commit did not return COMMIT acknowledgement');
    return { after, checks, commitAcknowledged: true };
  } catch (cause) {
    let rollbackAcknowledged = false;
    try { rollbackAcknowledged = (await db.query('rollback')).command === 'ROLLBACK'; } catch { /* Independent observation is required below. */ }
    const error = new Error(commitAttempted ? 'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN' : rollbackAcknowledged ? 'INSTALLATION_ROLLED_BACK' : 'TRANSACTION_OUTCOME_UNCERTAIN', { cause });
    error.code = error.message; error.expectedAfter = after; error.commitAttempted = commitAttempted; error.rollbackAcknowledged = rollbackAcknowledged;
    throw error;
  }
}
function classifyObservation(before, expectedAfter, observed) {
  if (expectedAfter && JSON.stringify(observed) === JSON.stringify(expectedAfter)) return 'INSTALLED_DISABLED_VERIFIED';
  if (JSON.stringify(observed) === JSON.stringify(before)) return 'NOT_INSTALLED_VERIFIED';
  return 'RECONCILIATION_REQUIRED';
}
function writeEvidence(directory, name, value) {
  assert.equal(fs.realpathSync(directory), directory);
  const target = path.join(directory, name);
  assert.equal(path.dirname(target), directory);
  const fd = fs.openSync(target, 'wx', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
async function main() {
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'] });
  const env = { ...process.env, SUPABASE_TARGET_DB_CA_FILE: process.env.SUPABASE_TARGET_DB_CA_FILE || path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') };
  const opt = parseRun(process.argv.slice(2), env), install = installationIdentity();
  assert.equal(install.identity.artifactsSha256, opt.bundle.manifest.artifactsSha256);
  const migrations = registeredMigrations(opt.apply, install.sql);
  // No owner approval is created by this tool, including in prepare mode.
  if (opt.apply) {
    assert.equal(opt.approval.approved, true); assert.deepEqual(opt.approval.identity, install.identity);
    assert.equal(opt.approval.mode, 'install-disabled-only');
  }
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const options = { ...opt.options, password, application_name: 'kurdlove-c02-disabled-install' };
  const db = new Client(options); db.on('error', () => {});
  let before, expectedAfter, applied, failure;
  try {
    await db.connect();
    const preflight = await prepare(db, migrations);
    validateBaseline(preflight, JSON.parse(read(BASELINE + 'metadata.json')), JSON.parse(read(BASELINE + 'manifest.json')));
    before = await readOnlyState(db); validateBefore(before);
    if (opt.apply) validateApproval(opt.approval, install.identity, before);
    outputPath(['--out', opt.out]); fs.mkdirSync(opt.out, { recursive: true });
    writeEvidence(opt.out, 'before.json', { state: before, identity: install.identity, baselineSha256: hash(JSON.stringify(before)), preflight: preflight.manifest });
    if (!opt.apply) {
      writeEvidence(opt.out, 'approval-template.json', { format: 'kurdlove.c02-disabled-install-approval.v1', mode: 'install-disabled-only', approved: false,
        approvedAt: null, ownerConfirmation: null, identity: install.identity, baselineSha256: hash(JSON.stringify(before)) });
      console.log(JSON.stringify({ ok: true, mode: 'read-only preparation', installationPerformed: false, out: opt.out })); return;
    }
    writeEvidence(opt.out, 'owner-approval.json', opt.approval);
    try {
      applied = await applyAtomic(db, { before, ...install, approval: opt.approval, persist: record => writeEvidence(opt.out, 'precommit.json', record) });
      expectedAfter = applied.after;
    } catch (error) { failure = error; expectedAfter = error.expectedAfter; }
  } finally { await db.end().catch(() => {}); }
  const observer = new Client(options); observer.on('error', () => {});
  let status = 'RECONCILIATION_REQUIRED';
  try {
    await observer.connect(); const observed = await readOnlyState(observer);
    status = classifyObservation(before, expectedAfter, observed);
    if (status === 'INSTALLED_DISABLED_VERIFIED') validateAfter(before, observed, install.sql);
    writeEvidence(opt.out, 'after.json', { observed, status });
  } catch (error) { status = 'RECONCILIATION_REQUIRED'; writeEvidence(opt.out, 'observer-error.json', { code: error.code || 'VERIFICATION_FAILED' }); }
  finally { await observer.end().catch(() => {}); }
  const receipt = { task: 'C02', projectRef: STAGING_REF, status, identity: install.identity,
    commitAcknowledged: applied?.commitAcknowledged === true, transactionError: failure?.code || null,
    installationVerified: status === 'INSTALLED_DISABLED_VERIFIED', featureActivated: false, realAuthMfaHttpAcceptance: false,
    noAutomaticRetry: true, productionChanged: false };
  writeEvidence(opt.out, 'receipt.json', receipt); console.log(JSON.stringify(receipt));
  if (!receipt.installationVerified) process.exitCode = 1;
}
module.exports = { VERSION, NAME, MIGRATION, TABLES, TOOL_FILES, installationIdentity, validateApproval, registeredMigrations, validateRegisteredMigrations,
  parseRun, readState, readOnlyState, validateBefore, validateAfter, applyAtomic, classifyObservation, writeEvidence };
if (require.main === module) main().catch(error => { console.error(error.code || 'C02_INSTALLATION_REFUSED'); process.exitCode = 2; });
