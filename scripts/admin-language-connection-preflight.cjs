const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, TARGET, hash } = require('./admin-language-delivery-bundle.cjs');
const stage = require('./admin-language-upgrade-stage.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { writeEvidence } = require('./admin-language-draft-stage-install.cjs');
const { packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const CONNECTION_SQL = 'supabase/candidates/c02-language-release/connections-disabled.sql';
const CONNECTIONS = ['language_delivery_connection', 'language_release_connection'];
const EXECUTORS = ['language_delivery_reader', 'language_release_executor'];
const READINESS_SQL = `select jsonb_build_object(
 'connections',(select coalesce(jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,
   'inherit',rolinherit,'super',rolsuper,'createRole',rolcreaterole,'createDb',rolcreatedb,
   'replication',rolreplication,'bypassRls',rolbypassrls,'limit',rolconnlimit,'config',rolconfig)
   order by rolname),'[]'::jsonb) from pg_roles where rolname=any($1::text[])),
 'database',(select jsonb_build_object('name',datname,'owner',pg_get_userbyid(datdba),'acl',datacl::text)
   from pg_database where datname=current_database()),
 'networkSchema',(select jsonb_build_object('name',nspname,'owner',pg_get_userbyid(nspowner),
   'acl',nspacl::text,'usageGrantableByExecutor',has_schema_privilege(current_user,oid,'USAGE WITH GRANT OPTION'))
   from pg_namespace where nspname='net'),
 'relations',(select coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'name',n.nspname||'.'||c.relname,
   'kind',c.relkind,'rls',c.relrowsecurity,'schemaUsage',has_schema_privilege(r.oid,n.oid,'USAGE'),
   'extension',(select e.extname from pg_depend d join pg_extension e on e.oid=d.refobjid
     where d.classid='pg_class'::regclass and d.objid=c.oid and d.refclassid='pg_extension'::regclass and d.deptype='e'),
   'privileges',coalesce(p.value,array[]::text[]),'columnPrivileges',coalesce(cp.value,array[]::text[]))
   order by r.rolname,n.nspname,c.relname),'[]'::jsonb)
   from pg_roles r cross join pg_class c join pg_namespace n on n.oid=c.relnamespace
   cross join lateral (select array_agg(v order by v) value from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) v
     where has_table_privilege(r.oid,c.oid,v)) p
   cross join lateral (select array_agg(v order by v) value from unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) v
     where has_any_column_privilege(r.oid,c.oid,v)) cp
   where r.rolname=any($2::text[]) and n.nspname !~ '^pg_' and n.nspname<>'information_schema'
     and c.relkind in ('r','p','v','m','f') and (p.value is not null or cp.value is not null)),
 'schemaCreation',(select coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'schema',n.nspname)
   order by r.rolname,n.nspname),'[]'::jsonb) from pg_roles r cross join pg_namespace n
   where r.rolname=any($2::text[]) and n.nspname !~ '^pg_' and has_schema_privilege(r.oid,n.oid,'CREATE')),
 'networkFunctions',(select coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'name',n.nspname||'.'||p.proname,
   'arguments',pg_get_function_identity_arguments(p.oid),'definer',p.prosecdef)
   order by r.rolname,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb)
   from pg_roles r cross join pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where r.rolname=any($2::text[]) and n.nspname in ('net','cron')
     and has_schema_privilege(r.oid,n.oid,'USAGE') and has_function_privilege(r.oid,p.oid,'EXECUTE')),
 'definers',(select coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'name',n.nspname||'.'||p.proname,
   'arguments',pg_get_function_identity_arguments(p.oid),'owner',pg_get_userbyid(p.proowner),
   'extension',(select e.extname from pg_depend d join pg_extension e on e.oid=d.refobjid
     where d.classid='pg_proc'::regclass and d.objid=p.oid and d.refclassid='pg_extension'::regclass and d.deptype='e'))
   order by r.rolname,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb)
   from pg_roles r cross join pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where r.rolname=any($2::text[]) and p.prosecdef and n.nspname !~ '^pg_'
     and has_schema_privilege(r.oid,n.oid,'USAGE') and has_function_privilege(r.oid,p.oid,'EXECUTE'))
) value`;

async function inspectReadiness(db) {
  return (await db.query(READINESS_SQL, [CONNECTIONS, EXECUTORS])).rows[0].value;
}

function assessReadiness(readiness) {
  const blockers = [];
  if (readiness.connections.length) blockers.push({ code: 'CONNECTION_ALREADY_EXISTS' });
  if (readiness.schemaCreation.length) blockers.push({ code: 'UNEXPECTED_SCHEMA_CREATION', objects: readiness.schemaCreation });
  const spatial = new Set(['public.geography_columns','public.geometry_columns','public.spatial_ref_sys']);
  const privateTables = new Set(['artifacts','audit','evidence','evidence_bindings','heads','receipts','scopes']
    .map(name => 'language_release_private.' + name));
  const expectedPrivate = row => {
    if (row.role !== 'language_release_executor' || !privateTables.has(row.name) || row.kind !== 'r' || row.rls !== true) return false;
    const name = row.name.split('.')[1], privileges = ['heads','scopes'].includes(name) ? ['SELECT'] : ['INSERT','SELECT'];
    const columns = name === 'heads' ? ['SELECT','UPDATE'] : privileges;
    return JSON.stringify(row.privileges) === JSON.stringify(privileges) && JSON.stringify(row.columnPrivileges) === JSON.stringify(columns);
  };
  const outside = readiness.relations.filter(row => row.schemaUsage &&
    !expectedPrivate(row) &&
    !(row.extension === 'postgis' && spatial.has(row.name) &&
      [...row.privileges, ...row.columnPrivileges].every(p => p === 'SELECT')));
  if (outside.length) blockers.push({ code: 'UNEXPECTED_RELATION_ACCESS', objects: outside });
  if (readiness.networkFunctions.length) blockers.push({ code: 'PUBLIC_NETWORK_ACCESS', objects: readiness.networkFunctions });
  const languageDefiners = [
    ['language_delivery_reader','language_delivery_private.read_artifact','target_scope text, target_hash text'],
    ['language_delivery_reader','language_delivery_private.read_release','target_scope text'],
    ['language_release_executor','language_private.require_admin',''],
    ['language_release_executor','language_release_private.lock_scope','target_scope text'],
    ['language_release_executor','language_release_private.lock_source','target_scope text, target_draft uuid, target_revision bigint'],
  ];
  const definers = readiness.definers.filter(row => !(
    row.owner === 'postgres' && languageDefiners.some(([role,name,args]) => row.role === role && row.name === name && row.arguments === args) ||
    row.extension === 'postgis' && row.name === 'public.st_estimatedextent' &&
      ['text, text','text, text, text','text, text, text, boolean'].includes(row.arguments)));
  if (definers.length) blockers.push({ code: 'UNREVIEWED_DEFINER_ACCESS', objects: definers });
  return { connectionReady: blockers.length === 0, blockers };
}

function requireConnectionReady(readiness) {
  assert.equal(assessReadiness(readiness).connectionReady, true, 'C02_CONNECTION_PRIVILEGES_NOT_READY');
}

async function preflight(db, candidate, installedEvidence) {
  assert.equal(installedEvidence.status, 'VALIDATED_NOT_YET_COMMITTED');
  stage.same(installedEvidence.identity, candidate.identity);
  stage.validateAfter(installedEvidence.before, installedEvidence.after, candidate);
  await db.query('begin isolation level repeatable read read only');
  try {
    await db.query('set local search_path=pg_catalog,public');
    const state = await stage.readState(db);
    stage.same(state, installedEvidence.after);
    const readiness = await inspectReadiness(db);
    assert.deepEqual(readiness.connections, [], 'Never overwrite an existing service connection');
    return { task: 'C02', readOnly: true, installation: false, activation: false,
      observedAt: new Date().toISOString(), identity: candidate.identity,
      installedStateSha256: hash(stage.canonical(state)),
      connectionSqlSha256: hash(fs.readFileSync(path.join(ROOT, CONNECTION_SQL))), readiness,
      ...assessReadiness(readiness) };
  } finally { await db.query('rollback'); }
}

async function main() {
  const args = process.argv.slice(2);
  assert.equal(args.length, 6); assert.equal(args[0], '--bundle');
  assert.equal(args[2], '--installed-evidence'); assert.equal(args[4], '--out');
  const out = outputPath(args.slice(4)), candidate = await stage.loadCandidate(args[1]);
  const evidence = JSON.parse(fs.readFileSync(stage.safeFile(args[3], ROOT, 8_000_000), 'utf8'));
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF','SUPABASE_TARGET_DB_HOST','SUPABASE_TARGET_DB_CA_FILE'] });
  const options = packageConnectionOptions(process.env);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', TARGET).getPassword(); assert.ok(password);
  const db = new Client({ ...options, password, application_name: 'kurdlove-c02-connection-preflight', query_timeout: 35000 });
  db.on('error', () => {});
  try {
    await db.connect(); const result = await preflight(db, candidate, evidence);
    fs.mkdirSync(out, { recursive: true }); writeEvidence(out, 'preflight.json', result);
    console.log(JSON.stringify({ ok: true, connectionReady: result.connectionReady,
      blockers: result.blockers.map(row => row.code), readOnly: true, connectionsCreated: 0,
      relations: result.readiness.relations.length, definers: result.readiness.definers.length,
      schemaCreation: result.readiness.schemaCreation.length }));
    if (!result.connectionReady) process.exitCode = 2;
  } finally { await db.end().catch(() => {}); }
}

module.exports = { CONNECTION_SQL, CONNECTIONS, EXECUTORS, READINESS_SQL, inspectReadiness,
  assessReadiness, requireConnectionReady, preflight };
if (require.main === module) main().catch(() => { console.error('C02_CONNECTION_PREFLIGHT_REFUSED'); process.exitCode = 1; });
