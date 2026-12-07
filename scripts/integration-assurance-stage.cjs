const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const { DATA_TABLES } = require('./admin-language-draft-stage-rehearsal.cjs');
const { writeEvidence } = require('./admin-language-draft-stage-install.cjs');

const ROOT = path.resolve(__dirname, '..');
const CANDIDATE = 'supabase/candidates/c01-integration-assurance/storage.sql';
const CANDIDATE_HASH = '5e45a74448b45705f63974a1d2d9ae98395706893cf7137c922ba6d2af9c2825';
const OUT = path.join(ROOT, 'docs/verification/c01-integration-stage-2026-10-09');
const RPCS = ['admin_read_integration_assurance', 'admin_record_integration_assurance'];
const IDS = ['apple', 'builds', 'email', 'google', 'hosting', 'monitoring', 'payments', 'push', 'supabase'];
const TARGET = { projectRef: STAGING_REF, environment: 'staging' };
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

function candidateBody(bytes = fs.readFileSync(path.join(ROOT, CANDIDATE))) {
  assert.equal(hash(bytes), CANDIDATE_HASH, 'C01_CANDIDATE_CHANGED');
  const match = bytes.toString('utf8').replace(/\r\n/g, '\n').match(/^--[^\n]*\nbegin;\n([\s\S]*)\ncommit;\s*$/);
  assert.ok(match, 'C01_TRANSACTION_WRAPPER');
  return match[1];
}

function existingSchemaSql() {
  const source = read('scripts/sql/c02-language-draft-schema-fingerprint.sql');
  const namespace = "nspname <> 'information_schema'";
  const functions = "from pg_proc p where pronamespace in (select oid from namespaces)";
  assert.equal(source.split(namespace).length, 2);
  assert.equal(source.split(functions).length, 2);
  // Reuse the existing full-schema fingerprint, excluding only this additive package.
  return source.replace(namespace, namespace + " and nspname <> 'c01_integration_assurance'")
    .replace(functions, functions + " and not (pronamespace='public'::regnamespace and proname in ('admin_read_integration_assurance','admin_record_integration_assurance'))");
}

async function readState(db) {
  const existingSchema = (await db.query(existingSchemaSql())).rows;
  const protectedData = {};
  for (const table of DATA_TABLES) {
    protectedData[table] = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${table} t`)).rows[0];
  }
  const namespace = (await db.query(`select pg_get_userbyid(nspowner) owner,
    exists(select 1 from aclexplode(coalesce(nspacl,acldefault('n',nspowner))) a where a.grantee<>nspowner) foreign_grants
    from pg_namespace where nspname='c01_integration_assurance'`)).rows;
  const functions = (await db.query(`select n.nspname||'.'||p.proname name,p.prosrc body,p.prosecdef definer,p.proconfig config,
    pg_get_userbyid(p.proowner) owner,pg_get_function_identity_arguments(p.oid) arguments,
    (select coalesce(jsonb_agg(jsonb_build_object('role',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'privilege',a.privilege_type,'grantable',a.is_grantable) order by a.grantee,a.privilege_type),'[]'::jsonb)
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee<>p.proowner) grants
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='c01_integration_assurance'
    or (n.nspname='public' and p.proname=any($1::text[])) order by 1`, [RPCS])).rows;
  const tables = (await db.query(`select c.relname name,c.relrowsecurity rls,pg_get_userbyid(c.relowner) owner,
    exists(select 1 from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where a.grantee<>c.relowner) foreign_grants,
    exists(select 1 from pg_attribute a,lateral aclexplode(a.attacl) g where a.attrelid=c.oid and g.grantee<>c.relowner) column_grants
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='c01_integration_assurance' and c.relkind='r' order by c.relname`)).rows;
  const policies = (await db.query("select count(*)::int n from pg_policies where schemaname='c01_integration_assurance'")).rows[0].n;
  const activeAdmins = (await db.query(`select count(*)::int n from public.profiles where role in ('admin','super_admin')
    and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)`)).rows[0].n;
  const guards = (await db.query(`select proname name,prosrc body,prosecdef definer,proconfig config from pg_proc
    where pronamespace='public'::regnamespace and proname=any($1::text[]) order by proname`,
  [['current_user_role', 'guard_admin_action_active_admin', 'is_active_admin_profile', 'is_admin']])).rows;
  const target = namespace.length ? (await db.query('select project_ref,environment from c01_integration_assurance.target')).rows : [];
  const integrations = namespace.length ? (await db.query('select * from c01_integration_assurance.integrations order by integration_id')).rows : [];
  const events = namespace.length ? (await db.query('select count(*)::int n from c01_integration_assurance.events')).rows[0].n : 0;
  return { existingSchema, protectedData, namespace, functions, tables, policies, activeAdmins, guards, target, integrations, events };
}

function validateBefore(state) {
  assert.deepEqual(state.namespace, [], 'C01_ALREADY_EXISTS');
  assert.deepEqual(state.functions, []); assert.deepEqual(state.tables, []);
  assert.equal(state.activeAdmins, 1, 'C01_EXPECTS_ONE_EXISTING_ADMIN');
  const sources = ['supabase/migrations/202607100034_active_real_admin_gate.sql',
    'supabase/migrations/202607100017_admin_audit_and_review_guards.sql'].map(read).join('\n').replace(/\r\n/g, '\n');
  assert.equal(state.guards.length, 4);
  for (const guard of state.guards) {
    assert.ok(sources.includes(guard.body), 'C01_UNREVIEWED_EXISTING_GUARD_' + guard.name);
    assert.equal(guard.definer, true); assert.deepEqual(guard.config, ['search_path=public']);
  }
}

function validateAfter(before, after, body) {
  validateBefore(before);
  assert.deepEqual(after.existingSchema, before.existingSchema, 'C01_EXISTING_SCHEMA_CHANGED');
  assert.deepEqual(after.protectedData, before.protectedData, 'C01_PROTECTED_DATA_CHANGED');
  assert.deepEqual(after.guards, before.guards); assert.equal(after.activeAdmins, 1);
  assert.deepEqual(after.namespace, [{ owner: 'postgres', foreign_grants: false }]);
  assert.equal(after.policies, 0);
  assert.deepEqual(after.tables.map(t => t.name), ['events', 'integrations', 'target']);
  for (const table of after.tables) assert.deepEqual(table, { name: table.name, rls: true, owner: 'postgres', foreign_grants: false, column_grants: false });
  const bodies = new Map([...body.matchAll(/create function ([a-z0-9_.]+)\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g)].map(m => [m[1], m[2]]));
  assert.equal(bodies.size, 4); assert.equal(after.functions.length, 4);
  for (const fn of after.functions) {
    assert.equal(fn.body, bodies.get(fn.name)); assert.equal(fn.owner, 'postgres');
    assert.equal(fn.definer, fn.name.startsWith('public.')); assert.deepEqual(fn.config, ['search_path=""']);
    assert.deepEqual(fn.grants, fn.definer ? [{ role: 'authenticated', privilege: 'EXECUTE', grantable: false }] : []);
  }
  assert.deepEqual(after.target, [{ project_ref: STAGING_REF, environment: 'staging' }]);
  assert.deepEqual(after.integrations.map(r => r.integration_id), IDS);
  for (const row of after.integrations) {
    assert.equal(row.revision, 0); assert.equal(row.updated_at, null);
    assert.deepEqual(row.details, { ownerName: null, expiryState: 'unknown', expiresOn: null });
  }
  assert.equal(after.events, 0);
}

async function readOnly(db) {
  await db.query('begin isolation level repeatable read read only');
  try { return await readState(db); } finally { await db.query('rollback'); }
}

function connection() {
  const options = packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST,
    SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') });
  const { Entry } = require('@napi-rs/keyring'), { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const db = new Client({ ...options, password, application_name: 'kurdlove-c01-scoped-install', query_timeout: 45000 });
  db.on('error', () => {}); return db;
}

async function main() {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3); assert.ok(['--preflight', '--rehearse', '--apply-approved-staging'].includes(mode));
  const body = candidateBody();
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === '--apply-approved-staging') {
    assert.equal(process.env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
    assert.equal(process.env.C01_INSTALL_APPROVED, CANDIDATE_HASH);
    assert.equal(fs.existsSync(path.join(OUT, 'before-install.json')), false, 'C01_RECONCILE_BEFORE_RETRY');
  }
  const db = connection(); let before, after, commitAttempted = false, commitAcknowledged = false, failure;
  try {
    await db.connect(); before = await readOnly(db); validateBefore(before);
    if (mode === '--preflight') {
      writeEvidence(OUT, 'preflight.json', { task: 'C01', observedAt: new Date().toISOString(), target: TARGET,
        candidateSha256: CANDIDATE_HASH, readOnly: true, state: before });
      console.log(JSON.stringify({ ok: true, target: TARGET, candidateInstalled: false, activeAdmins: before.activeAdmins })); return;
    }
    if (mode === '--apply-approved-staging') writeEvidence(OUT, 'before-install.json', { task: 'C01', observedAt: new Date().toISOString(), target: TARGET,
      candidateSha256: CANDIDATE_HASH, state: before, authorization: 'Owner continued with Neste after the bounded C01 staging installation/binding and existing-admin test request.' });
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s';set local statement_timeout='30s';set local idle_in_transaction_session_timeout='90s'");
    await db.query('select pg_advisory_xact_lock(261009,1)');
    await db.query(`lock table ${DATA_TABLES.join(',')} in share row exclusive mode`);
    assert.deepEqual(await readState(db), before, 'C01_BASELINE_CHANGED');
    await db.query(body);
    await db.query('insert into c01_integration_assurance.target(project_ref,environment) values($1,$2)', [STAGING_REF, 'staging']);
    after = await readState(db); validateAfter(before, after, body);
    if (mode === '--rehearse') {
      assert.equal((await db.query('rollback')).command, 'ROLLBACK');
      assert.deepEqual(await readOnly(db), before, 'C01_REHEARSAL_NOT_RESTORED');
      writeEvidence(OUT, 'rehearsal.json', { task: 'C01', observedAt: new Date().toISOString(), target: TARGET,
        candidateSha256: CANDIDATE_HASH, candidateChecksPassed: true, protectedStateUnchanged: true,
        transactionRolledBack: true, candidateInstalled: false, afterFingerprint: hash(JSON.stringify(after)) });
      console.log(JSON.stringify({ ok: true, rehearsal: true, candidateChecksPassed: true, transactionRolledBack: true })); return;
    }
    writeEvidence(OUT, 'precommit.json', { task: 'C01', status: 'VALIDATED_NOT_YET_COMMITTED', after });
    await db.query("notify pgrst, 'reload schema'");
    commitAttempted = true;
    assert.equal((await db.query('commit')).command, 'COMMIT'); commitAcknowledged = true;
  } catch (error) {
    failure = { code: error.code || 'C01_CHECK_FAILED', message: error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'Scoped operation failed',
      check: error instanceof assert.AssertionError ? error.stack.split('\n').find(line => line.includes('at validate'))?.trim() : undefined };
    await db.query('rollback').catch(() => {});
  } finally { await db.end().catch(() => {}); }
  if (mode !== '--apply-approved-staging') { console.log(JSON.stringify({ ok: false, failure })); process.exitCode = 1; return; }
  const observer = connection(); let installed = false, unchanged = false;
  try {
    await observer.connect(); const observed = await readOnly(observer);
    unchanged = JSON.stringify(observed) === JSON.stringify(before);
    if (after && JSON.stringify(observed) === JSON.stringify(after)) { validateAfter(before, observed, body); installed = true; }
    writeEvidence(OUT, 'after-install.json', { observedAt: new Date().toISOString(), observed });
  } catch { failure = { code: 'C01_READBACK_FAILED' }; }
  finally { await observer.end().catch(() => {}); }
  const receipt = { task: 'C01', target: TARGET, candidateSha256: CANDIDATE_HASH, commitAttempted, commitAcknowledged,
    installed, status: installed ? 'INSTALLED_BOUND_VERIFIED' : unchanged ? 'NOT_INSTALLED_VERIFIED' : 'RECONCILIATION_REQUIRED',
    failure, existingSchemaAndProtectedDataUnchanged: installed, realAdminAcceptance: false, productionChanged: false,
    providerActivation: false, frontendDeployed: false, automaticRetry: false };
  writeEvidence(OUT, 'receipt.json', receipt); console.log(JSON.stringify(receipt)); if (!installed) process.exitCode = 1;
}

module.exports = { candidateBody, existingSchemaSql, validateBefore, validateAfter, readState, readOnly, connection, OUT, TARGET, CANDIDATE_HASH };
if (require.main === module) main().catch(error => { console.error(error.code || 'C01_INSTALL_REFUSED'); process.exitCode = 1; });
