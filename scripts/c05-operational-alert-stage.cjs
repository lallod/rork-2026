const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');

const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const SQL = 'supabase/candidates/c05-operational-alert/delivery.sql';
const HASH = '9915006f9ac218b21740a6a88e97c0fa4e0cf4f64bc0a563063140306c7426c9';
const TARGET = 'jajzwkfwuoxkvisvznet';
const ADMIN = '2d0d51ec-3171-48d3-8369-300a721a48bc';
const TABLE = 'operation_alert_deliveries';
const FUNCTIONS = ['c05_assert_alert_candidate_target', 'service_reserve_operation_alert', 'service_resolve_operation_alert'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(fs.readFileSync(`${OUT}/${name}`, 'utf8'));
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

// Exclude only the additive candidate and its own indexes/row types from preservation hashes.
const CATALOG_SQL = `
with excluded_table as (
  select oid,reltype from pg_class where relnamespace='public'::regnamespace and relname=$1
), excluded_relations as (
  select oid from excluded_table union select indexrelid from pg_index where indrelid in (select oid from excluded_table)
), excluded_types as (
  select reltype oid from excluded_table union select typarray from pg_type where oid in (select reltype from excluded_table)
), namespaces as (
  select oid from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema'
), relations as (
  select oid from pg_class where relnamespace in (select oid from namespaces) and oid not in (select oid from excluded_relations)
), objects as (
  select 'namespace' kind,to_jsonb(n)::text value from pg_namespace n where oid in (select oid from namespaces)
  union all select 'relation',jsonb_build_object('oid',oid,'name',relname,'namespace',relnamespace,
    'owner',relowner,'kind',relkind,'persistence',relpersistence,'acl',relacl,'rls',relrowsecurity,
    'forceRls',relforcerowsecurity,'options',reloptions,'partition',relpartbound)::text
    from pg_class where oid in (select oid from relations)
  union all select 'attribute',to_jsonb(a)::text from pg_attribute a where attrelid in (select oid from relations) and attnum>0
  union all select 'default',to_jsonb(d)::text from pg_attrdef d where adrelid in (select oid from relations)
  union all select 'constraint',to_jsonb(c)::text from pg_constraint c where connamespace in (select oid from namespaces)
    and conrelid not in (select oid from excluded_table)
  union all select 'index',to_jsonb(i)::text from pg_index i where indrelid in (select oid from relations)
  union all select 'trigger',to_jsonb(t)::text from pg_trigger t where tgrelid in (select oid from relations)
  union all select 'policy',to_jsonb(p)::text from pg_policy p where polrelid in (select oid from relations)
  union all select 'rewrite',to_jsonb(r)::text from pg_rewrite r where ev_class in (select oid from relations)
  union all select 'function',to_jsonb(p)::text from pg_proc p where pronamespace in (select oid from namespaces)
    and not (pronamespace='public'::regnamespace and proname=any($2::text[]))
  union all select 'type',to_jsonb(t)::text from pg_type t where typnamespace in (select oid from namespaces)
    and oid not in (select oid from excluded_types)
  union all select 'enum',to_jsonb(e)::text from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typnamespace in (select oid from namespaces)
  union all select 'default_acl',to_jsonb(a)::text from pg_default_acl a
  union all select 'event_trigger',to_jsonb(e)::text from pg_event_trigger e
  union all select 'extension',to_jsonb(e)::text from pg_extension e
  union all select 'role',to_jsonb(r)::text from pg_roles r
  union all select 'role_membership',to_jsonb(m)::text from pg_auth_members m
)
select kind,count(*)::int count,encode(sha256(convert_to(string_agg(value,E'\\n' order by value collate "C"),'UTF8')),'hex') sha256
from objects group by kind order by kind`;

function candidate() {
  const sql = fs.readFileSync(SQL, 'utf8');
  assert.equal(hash(sql), HASH, 'CANDIDATE_CHANGED');
  const previous = read('transport-postgres-checks-v2.json');
  assert.equal(previous.status, 'PASS_INDEPENDENT_LOCAL_POSTGRES');
  assert.equal(previous.sourceHashesAfter[SQL], HASH);
  assert.equal(read('transport-postgres-checks-v2.json.cleanup.json').removed, true);
  return sql;
}

async function state(db) {
  assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
    [{ project_ref: TARGET, environment: 'staging' }], 'WRONG_TARGET');
  const tables = {};
  const names = (await db.query(`select format('%I.%I',n.nspname,c.relname) name from pg_class c
    join pg_namespace n on n.oid=c.relnamespace where n.nspname in
    ('public','c01_integration_assurance','c03_moderation') and c.relkind='r'
    and not (n.nspname='public' and c.relname=$1) order by 1`, [TABLE])).rows.map(row => row.name);
  names.push('auth.users', 'auth.mfa_factors', 'storage.objects', 'storage.buckets');
  for (const name of names) {
    assert.match(name, /^[a-z0-9_]+\.[a-z0-9_]+$/);
    tables[name] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(
      string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${name} t`)).rows[0];
  }
  const admins = (await db.query("select user_id,role,status from public.profiles where role in ('admin','super_admin') order by user_id")).rows;
  assert.deepEqual(admins, [{ user_id: ADMIN, role: 'super_admin', status: 'active' }]);
  const sessions = (await db.query('select count(*)::int count from auth.sessions where user_id=$1', [ADMIN])).rows[0].count;
  const hasCron = (await db.query("select to_regclass('cron.job') is not null present")).rows[0].present;
  const schedules = hasCron ? (await db.query(`select count(*)::int count,md5(coalesce(
    string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from cron.job t`)).rows[0] : null;
  const existingCatalog = (await db.query(CATALOG_SQL, [TABLE, FUNCTIONS])).rows;
  return { tables, admins, sessions, schedules, existingCatalog };
}

async function objects(db) {
  const relation = (await db.query(`select c.relname name,pg_get_userbyid(c.relowner) owner,c.relrowsecurity rls,
    c.relforcerowsecurity force_rls,(select count(*)::int from pg_policy where polrelid=c.oid) policies,
    (select count(*)::int from pg_trigger where tgrelid=c.oid and not tgisinternal) triggers,
    (select count(*)::int from pg_index where indrelid=c.oid) indexes,
    (select count(*)::int from pg_constraint where conrelid=c.oid and contype<>'n') constraints
    from pg_class c where c.relnamespace='public'::regnamespace and c.relname=$1`, [TABLE])).rows;
  const functions = (await db.query(`select proname name,pg_get_userbyid(proowner) owner,prosrc body,
    prosecdef definer,proconfig config,prorettype::regtype::text returns,
    pg_get_function_identity_arguments(oid) arguments from pg_proc where pronamespace='public'::regnamespace
    and proname=any($1::text[]) order by proname`, [FUNCTIONS])).rows;
  const columns = relation.length ? (await db.query(`select attname name,format_type(atttypid,atttypmod) type,
    attnotnull required,atthasdef has_default from pg_attribute
    where attrelid='public.operation_alert_deliveries'::regclass and attnum>0 and not attisdropped order by attnum`)).rows : [];
  const grants = relation.length ? (await db.query(`select 'table' kind,
    case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end role,a.privilege_type privilege
    from pg_class c,lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    where c.oid='public.operation_alert_deliveries'::regclass and a.grantee<>c.relowner
    union all select 'column:'||c.attname,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type
    from pg_attribute c,lateral aclexplode(c.attacl) a
    where c.attrelid='public.operation_alert_deliveries'::regclass and c.attnum>0
    union all select p.proname,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type
    from pg_proc p,lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.pronamespace='public'::regnamespace and p.proname=any($1::text[]) and a.grantee<>p.proowner
    order by 1,2,3`, [FUNCTIONS])).rows : [];
  const ledger = relation.length ? (await db.query('select * from public.operation_alert_deliveries order by environment,alert_code')).rows : [];
  return { relation, functions, columns, grants, ledger };
}

function validateObjects(actual, sql, empty = true) {
  assert.deepEqual(actual.relation, [{ name: TABLE, owner: 'postgres', rls: true,
    force_rls: false, policies: 0, triggers: 0, indexes: 2, constraints: 8 }]);
  assert.deepEqual(actual.columns, [
    ['environment', 'text', true], ['operation_key', 'text', true], ['alert_code', 'text', true],
    ['event_id', 'uuid', true], ['delivery_status', 'text', true], ['reserved_at', 'timestamp with time zone', true],
    ['resolved_at', 'timestamp with time zone', false], ['due_count', 'integer', false],
    ['failed_count', 'integer', false], ['stalled_count', 'integer', false],
  ].map(([name, type, required]) => ({ name, type, required, has_default: false })));
  const bodies = new Map([...sql.matchAll(/create function public\.([a-z0-9_]+)\([\s\S]*?as \$\$([\s\S]*?)\$\$;/g)]
    .map(match => [match[1], match[2]]));
  assert.equal(bodies.size, 3); assert.equal(actual.functions.length, 3);
  for (const fn of actual.functions) {
    assert.equal(fn.body, bodies.get(fn.name)); assert.equal(fn.owner, 'postgres'); assert.equal(fn.definer, true);
    assert.deepEqual(fn.config, ['search_path=pg_catalog, public, pg_temp']);
    assert.equal(fn.returns, fn.name === FUNCTIONS[0] ? 'void' : 'jsonb');
    assert.equal(fn.arguments, {
      c05_assert_alert_candidate_target: '',
      service_reserve_operation_alert: 'target_environment text, target_alert_code text, due_count integer, failed_count integer, stalled_count integer',
      service_resolve_operation_alert: 'target_environment text, target_alert_code text, target_event_id uuid, outcome text',
    }[fn.name]);
  }
  assert.deepEqual(actual.grants, FUNCTIONS.slice(1).sort().map(kind => ({ kind, role: 'service_role', privilege: 'EXECUTE' })));
  if (empty) assert.deepEqual(actual.ledger, []);
}

async function connectedRead() {
  const db = connection();
  try {
    await db.connect(); await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    return { state: await state(db), objects: await objects(db) };
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

async function roleChecks(db) {
  const checks = [];
  for (const role of ['anon', 'authenticated']) {
    await db.query('savepoint c05_role_test');
    try {
      await db.query(`set local role ${role}`);
      await db.query("select set_config('request.jwt.claim.role','service_role',true)");
      await assert.rejects(() => db.query("select public.service_reserve_operation_alert('test','observation_invalid',null,null,null)"), { code: '42501' });
      checks.push({ role, permissionDenied: true });
    } finally { await db.query('rollback to savepoint c05_role_test'); }
  }
  await db.query('savepoint c05_service_test');
  try {
    await db.query("set local role service_role; select set_config('request.jwt.claim.role','service_role',true)");
    await assert.rejects(() => db.query("select public.service_reserve_operation_alert('production','observation_invalid',null,null,null)"), /Invalid alert category or environment/);
    checks.push({ environment: 'production', rejected: true });
  } finally { await db.query('rollback to savepoint c05_service_test'); }
  return checks;
}

async function install(mode) {
  const sql = candidate(), scriptSha256 = hash(fs.readFileSync(__filename));
  const apply = mode === '--apply-approved-staging';
  const label = apply ? 'ledger-install' : 'ledger-rehearsal';
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET);
  assert.equal(process.env.C05_LEDGER_INSTALL_APPROVED, HASH);
  assert.equal(read('ledger-installer-local-checks.json').scriptSha256, scriptSha256, 'INSTALLER_CHANGED_SINCE_LOCAL_CHECKS');
  assert.equal(read('ledger-installer-local-checks.json').status, 'PASS_LOCAL_INSTALLER');
  assert.ok(!fs.existsSync(`${OUT}/${label}-started.json`), 'NO_AUTOMATIC_REPEAT');
  const ready = read('ledger-preflight.json');
  assert.equal(ready.status, 'READY_READ_ONLY'); assert.equal(ready.candidateSha256, HASH);
  if (apply) {
    const rehearsal = read('ledger-rehearsal.json');
    assert.equal(rehearsal.status, 'PASS_ROLLED_BACK_STAGING_REHEARSAL');
    assert.equal(rehearsal.scriptSha256, scriptSha256);
  }
  const observed = await connectedRead();
  assert.deepEqual(observed, ready.before, 'STATE_CHANGED_SINCE_PREFLIGHT');
  assert.deepEqual(observed.objects, { relation: [], functions: [], columns: [], grants: [], ledger: [] });
  const db = connection(); let commitRequested = false, committed = false, details;
  try {
    await db.connect(); await db.query('begin isolation level serializable');
    await db.query("set local statement_timeout='8s';set local lock_timeout='3s';set local idle_in_transaction_session_timeout='60s'");
    assert.equal((await db.query('select pg_try_advisory_xact_lock(20261020,506) locked')).rows[0].locked, true);
    assert.deepEqual(await state(db), ready.before.state);
    save(`${label}-started.json`, { taskId: 'C05', at: new Date().toISOString(), target: TARGET, candidateSha256: HASH,
      scriptSha256, mode, authorization: 'Owner continued after the stated bounded C05 staging installation and verification step. No provider send or schedule.',
      uncertaintyRule: 'A started installation is never automatically repeated; reconcile live state if interrupted.' });
    await db.query(sql);
    const afterObjects = await objects(db); validateObjects(afterObjects, sql);
    const accessChecks = await roleChecks(db);
    assert.deepEqual(await objects(db), afterObjects);
    const afterState = await state(db);
    assert.deepEqual(afterState, ready.before.state, 'EXISTING_DATA_OR_CATALOG_CHANGED');
    details = { afterObjects, accessChecks, preservedState: afterState };
    if (apply) {
      save('ledger-install-commit-intent.json', { taskId: 'C05', at: new Date().toISOString(),
        candidateSha256: HASH, scriptSha256, verifiedInsideTransaction: true });
      await db.query("notify pgrst, 'reload schema'");
      commitRequested = true; await db.query('commit'); committed = true;
    } else await db.query('rollback');
  } catch (error) {
    if (!commitRequested) await db.query('rollback').catch(() => {});
    save(`${label}-stopped.json`, { taskId: 'C05', at: new Date().toISOString(),
      status: commitRequested ? 'COMMIT_REQUIRES_READ_ONLY_RECONCILIATION' : 'NO_COMMIT_REQUESTED',
      code: error.code || error.name, reason: error instanceof assert.AssertionError
        ? error.message.split('\n')[0].slice(0, 150) : 'Bounded staging operation stopped.' });
    throw error;
  } finally { await db.end(); }
  const verified = await connectedRead();
  assert.deepEqual(verified.state, ready.before.state, 'INDEPENDENT_PRESERVATION_FAILED');
  assert.deepEqual(verified.objects, apply ? details.afterObjects : ready.before.objects, 'INDEPENDENT_OBJECT_CHECK_FAILED');
  save(`${label}.json`, { taskId: 'C05', at: new Date().toISOString(), candidateSha256: HASH, scriptSha256,
    status: apply ? 'PASS_SCOPED_STAGING_LEDGER_INSTALL' : 'PASS_ROLLED_BACK_STAGING_REHEARSAL',
    committed, independentReadback: true, details, providerCalls: 0, scheduleChanged: false,
    limits: ['Empty delivery log and service-only RPCs; no installed observation/transport worker.',
      'Role tests use SQL SET ROLE and synthetic claims, not real client JWT authentication.',
      'No member, Auth, Storage, existing admin, operational job or production changes.'] });
  console.log(JSON.stringify({ status: apply ? 'PASS_SCOPED_STAGING_LEDGER_INSTALL' : 'PASS_ROLLED_BACK_STAGING_REHEARSAL',
    preservedTables: Object.keys(verified.state.tables).length, committed, newRows: 0, providerCalls: 0 }));
}

async function acceptance() {
  candidate(); assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET);
  assert.equal(process.env.C05_LEDGER_INSTALL_APPROVED, HASH);
  const installation = read('ledger-install.json');
  assert.equal(installation.status, 'PASS_SCOPED_STAGING_LEDGER_INSTALL');
  assert.equal(installation.scriptSha256, hash(fs.readFileSync(__filename)), 'INSTALLER_CHANGED');
  assert.ok(!fs.existsSync(`${OUT}/ledger-acceptance-started.json`), 'NO_AUTOMATIC_REPEAT');
  const before = await connectedRead(); validateObjects(before.objects, candidate());
  assert.deepEqual(before.state, installation.details.preservedState);
  const a = connection(), b = connection(), observer = connection();
  let pending, first, wait, second, finished = false;
  try {
    await a.connect(); await b.connect(); await observer.connect();
    for (const db of [a, b]) {
      await db.query("begin;set local statement_timeout='12s';set local idle_in_transaction_session_timeout='30s'");
      await db.query("set local role service_role;select set_config('request.jwt.claim.role','service_role',true)");
    }
    const pids = await Promise.all([a, b].map(async db => (await db.query('select pg_backend_pid() pid')).rows[0].pid));
    assert.notEqual(pids[0], pids[1]);
    save('ledger-acceptance-started.json', { taskId: 'C05', at: new Date().toISOString(), target: TARGET,
      candidateSha256: HASH, environment: 'test', code: 'observation_invalid', counts: null,
      expectedWrites: 'One test-only reservation, then uncertain outcome; retained as QA evidence.',
      externalProviderCalls: 0, independentBackendPids: pids });
    first = (await a.query("select public.service_reserve_operation_alert('test','observation_invalid',null,null,null) value")).rows[0].value;
    assert.equal(first.send, true);
    let settled = false;
    pending = b.query("select public.service_reserve_operation_alert('test','observation_invalid',null,null,null) value")
      .then(value => { settled = true; return { value }; }, error => { settled = true; return { error }; });
    for (let index = 0; index < 30; index++) {
      const blockers = (await observer.query('select pg_blocking_pids($1) pids', [pids[1]])).rows[0].pids;
      if (blockers.includes(pids[0])) { wait = { holder: pids[0], waiter: pids[1], blockers }; break; }
      if (settled) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(wait, 'REAL_STAGING_LOCK_NOT_OBSERVED'); assert.equal(settled, false);
    assert.equal((await observer.query('select count(*)::int n from public.operation_alert_deliveries')).rows[0].n, 0);
    await a.query('commit');
    const reply = await pending; pending = null; assert.ifError(reply.error);
    second = reply.value.rows[0].value;
    assert.deepEqual(second, { send: false, reason: 'delivery_unconfirmed' });
    await b.query('commit');
    await a.query("begin;set local role service_role;select set_config('request.jwt.claim.role','service_role',true)");
    const outcome = (await a.query("select public.service_resolve_operation_alert('test','observation_invalid',$1,'uncertain') value",
      [first.eventId])).rows[0].value;
    assert.deepEqual(outcome, { recorded: true, reason: 'recorded' }); await a.query('commit');
    finished = true;
  } finally {
    await a.query('rollback').catch(() => {});
    if (pending) await pending;
    await b.query('rollback').catch(() => {});
    await Promise.allSettled([a.end(), b.end(), observer.end()]);
  }
  const after = await connectedRead(); validateObjects(after.objects, candidate(), false);
  assert.deepEqual(after.state, before.state, 'PRESERVATION_FAILED');
  const ledger = after.objects.ledger; assert.equal(ledger.length, 1);
  assert.equal(ledger[0].environment, 'test'); assert.equal(ledger[0].alert_code, 'observation_invalid');
  assert.equal(ledger[0].event_id.replaceAll('-', ''), first.eventId); assert.equal(ledger[0].delivery_status, 'uncertain');
  assert.equal(ledger[0].due_count, null); assert.equal(ledger[0].failed_count, null); assert.equal(ledger[0].stalled_count, null);
  const reconnect = connection();
  try {
    await reconnect.connect();
    await reconnect.query("begin;set local role service_role;select set_config('request.jwt.claim.role','service_role',true)");
    assert.deepEqual((await reconnect.query("select public.service_reserve_operation_alert('test','observation_invalid',null,null,null) value")).rows[0].value,
      { send: false, reason: 'delivery_unconfirmed' });
    await reconnect.query('rollback');
  } finally { await reconnect.end(); }
  save('ledger-acceptance.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS_STAGING_DURABLE_LEDGER',
    finished, independentLock: wait, firstReservation: first, blockedDuplicate: second, retainedQaRows: ledger,
    freshConnectionBlocksResend: true, preservedTables: Object.keys(after.state.tables).length,
    preservedCatalog: after.state.existingCatalog, providerCalls: 0, emailReceiptConfirmed: false,
    limits: ['Exactly one retained test/observation_invalid QA row; uncertain never means sent or received.',
      'SQL role/claim tests are not real JWT acceptance.',
      'No schedule, worker transport, new Sentry event, production or mobile change.'] });
  console.log(JSON.stringify({ status: 'PASS_STAGING_DURABLE_LEDGER', retainedQaRows: 1,
    independentLockWaits: 1, providerCalls: 0, preservedTables: Object.keys(after.state.tables).length }));
}

async function main() {
  assert.equal(process.argv.length, 3);
  const mode = process.argv[2]; candidate();
  if (mode === '--preflight') {
    assert.ok(!fs.existsSync(`${OUT}/ledger-preflight.json`), 'PRESERVE_PREFLIGHT');
    const before = await connectedRead();
    assert.deepEqual(before.objects, { relation: [], functions: [], columns: [], grants: [], ledger: [] });
    save('ledger-preflight.json', { taskId: 'C05', at: new Date().toISOString(), target: TARGET,
      candidateSha256: HASH, status: 'READY_READ_ONLY', before, providerCalls: 0, databaseWrites: 0 });
    console.log(JSON.stringify({ status: 'READY_READ_ONLY', candidateInstalled: false,
      tables: Object.keys(before.state.tables).length })); return;
  }
  if (mode === '--accept-approved-staging') return acceptance();
  assert.ok(['--rehearse-approved-staging', '--apply-approved-staging'].includes(mode));
  return install(mode);
}

module.exports = { validateObjects, candidate, objects, state, roleChecks };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
