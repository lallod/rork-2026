const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, readState, TARGET } = require('./integration-assurance-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'tmp/c03-moderation-schema-20261009');
const EVIDENCE = path.join(ROOT, 'docs/verification/c03-moderation-schema-2026-10-09');
const TABLES = ['profiles', 'profile_verifications', 'service_providers', 'services', 'service_offerings',
  'service_listings', 'service_reviews', 'profile_photos', 'events', 'posts', 'post_comments', 'stories',
  'questions', 'answers', 'conversations', 'messages', 'reports', 'blocks', 'profile_hides', 'post_hides',
  'admin_actions', 'moderation_status_events', 'content_moderation_queue', 'profile_photo_reviews'];
const sha = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const ident = value => '"' + value.replace(/"/g, '""') + '"';
const fingerprintSql = fs.readFileSync(path.join(ROOT, 'scripts/sql/c02-language-draft-schema-fingerprint.sql'), 'utf8');

async function capture(db) {
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  assert.equal((await rows("select current_setting('transaction_read_only') value"))[0].value, 'on');
  const state = await readState(db);
  assert.deepEqual(state.target, [{ project_ref: TARGET.projectRef, environment: TARGET.environment }]);
  assert.equal(state.activeAdmins, 1);
  assert.equal((await rows("select to_regnamespace('c03_moderation')::text value"))[0].value, null, 'Candidate is not expected to be installed');
  const schema = await rows(fingerprintSql);
  const identity = (await rows('select version() version,current_database() database,current_user db_role'))[0];
  const tables = await rows(`select c.oid::int oid,c.relname name,c.relrowsecurity rls,c.relforcerowsecurity force_rls,
    c.relacl::text acl,pg_get_userbyid(c.relowner) owner
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') order by c.relname`);
  const oids = tables.map(row => row.oid);
  const columns = await rows(`select a.attrelid::int table_oid,a.attname name,a.attnum position,
    format_type(a.atttypid,a.atttypmod) type,a.attnotnull not_null,a.attidentity identity,a.attgenerated generated,
    pg_get_expr(d.adbin,d.adrelid) default_expression
    from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
    where a.attrelid=any($1::oid[]) and a.attnum>0 and not a.attisdropped order by a.attrelid,a.attnum`, [oids]);
  const constraints = await rows(`select conrelid::int table_oid,conname name,contype kind,
    confrelid::regclass::text referenced_table,pg_get_constraintdef(oid,true) definition
    from pg_constraint where conrelid=any($1::oid[]) order by conrelid,conname`, [oids]);
  const indexes = await rows(`select i.indrelid::int table_oid,c.relname name,pg_get_indexdef(i.indexrelid) definition
    from pg_index i join pg_class c on c.oid=i.indexrelid where i.indrelid=any($1::oid[]) order by i.indrelid,c.relname`, [oids]);
  const triggers = await rows(`select t.tgrelid::int table_oid,t.tgname name,t.tgenabled enabled,
    t.tgfoid::int function_oid,t.tgfoid::regprocedure::text function,pg_get_triggerdef(t.oid,true) definition
    from pg_trigger t where t.tgrelid=any($1::oid[]) and not t.tgisinternal order by t.tgrelid,t.tgname`, [oids]);
  const functions = await rows(`select p.oid::int oid,n.nspname schema,p.proname name,p.oid::regprocedure::text signature,
    pg_get_functiondef(p.oid) definition,p.prosrc source,p.proacl::text acl,p.prosecdef security_definer,
    p.proconfig config,pg_get_userbyid(p.proowner) owner
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','auth') and p.prokind='f' and not exists
      (select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
    order by n.nspname,p.proname,p.oid::regprocedure::text`);
  const enums = await rows(`select t.typname name,array_agg(e.enumlabel order by e.enumsortorder) labels
    from pg_type t join pg_namespace n on n.oid=t.typnamespace join pg_enum e on e.enumtypid=t.oid
    where n.nspname='public' group by t.typname order by t.typname`);
  const policies = await rows(`select polrelid::int table_oid,polname name,polcmd command,polpermissive permissive,
    array(select rolname from pg_roles where oid=any(polroles)) roles,pg_get_expr(polqual,polrelid) using_expression,
    pg_get_expr(polwithcheck,polrelid) check_expression from pg_policy
    where polrelid=any($1::oid[]) order by polrelid,polname`, [oids]);
  const extensions = await rows('select extname name,extversion version from pg_extension order by extname');
  const data = {};
  for (const table of tables) {
    data[table.name] = (await rows(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),''),'UTF8')),'hex') sha256
      from public.${ident(table.name)} t`))[0];
  }
  return { target: TARGET, identity, tables, columns, constraints, indexes, triggers, functions, enums, policies, extensions,
    invariants: { schema, data, protectedData: state.protectedData, activeAdmins: state.activeAdmins } };
}

async function read() {
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='30s'");
    return await capture(db);
  } finally {
    try { await db.query('rollback'); } finally { await db.end(); }
  }
}

async function main() {
  assert.ok(['--capture','--verify'].includes(process.argv[2]), 'Use --capture or --verify');
  const baselinePath = path.join(DIR, 'schema.json');
  if (process.argv[2] === '--capture') assert.ok(!fs.existsSync(baselinePath), 'Preserve previous capture');
  const result = await read();
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(EVIDENCE, { recursive: true });
  if (process.argv[2] === '--verify') {
    const before = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    assert.deepEqual(result.invariants, before.invariants, 'Staging changed during the read-only review');
    const output = { task: 'C03', target: TARGET, readOnly: true, capturedAt: new Date().toISOString(),
      unchanged: true, activeAdmins: result.invariants.activeAdmins, schemaSha256: sha(result.invariants.schema),
      publicTableDataSha256: sha(result.invariants.data), protectedDataSha256: sha(result.invariants.protectedData) };
    fs.writeFileSync(path.join(EVIDENCE, 'unchanged.json'), JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(output));
    return;
  }
  fs.writeFileSync(baselinePath, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  const scoped = result.tables.filter(table => TABLES.includes(table.name));
  assert.equal(scoped.length, TABLES.length);
  const ids = scoped.map(table => table.oid);
  const output = { task: 'C03', target: TARGET, readOnly: true, capturedAt: new Date().toISOString(),
    scope: 'Schema definitions only; no user rows exported. All public table data and protected account data are represented only by counts/hashes. Not a live write test.',
    version: result.identity.version, sourceSha256: sha(fs.readFileSync(baselinePath, 'utf8')),
    schemaSha256: sha(result.invariants.schema), publicTableDataSha256: sha(result.invariants.data),
    protectedDataSha256: sha(result.invariants.protectedData), activeAdmins: result.invariants.activeAdmins,
    publicTables: result.tables.length, functions: result.functions.length,
    affectedTables: scoped.map(table => ({ name: table.name, rls: table.rls,
      columns: result.columns.filter(c => c.table_oid === table.oid).length,
      triggers: result.triggers.filter(t => t.table_oid === table.oid).map(t => ({ name: t.name, enabled: t.enabled, function: t.function })) })),
    affectedTriggers: result.triggers.filter(t => ids.includes(t.table_oid)).length,
    functionsManifest: result.functions.map(f => ({ signature: f.signature, sha256: sha(f.definition) })) };
  fs.writeFileSync(path.join(EVIDENCE, 'capture.json'), JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ readOnly: true, publicTables: result.tables.length, functions: result.functions.length,
    affectedTables: scoped.length, affectedTriggers: output.affectedTriggers, activeAdmins: output.activeAdmins }));
}

module.exports = { TABLES, DIR, EVIDENCE, sha, ident };
if (require.main === module) main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
