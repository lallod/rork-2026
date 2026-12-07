const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');
const { catalog } = require('./admin-data-edit-catalog.cjs');

const root = path.resolve(__dirname, '..');
const base = 'docs/verification/c03-data-edit-stage-2026-10-22';
const output = path.join(root, base);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const q = value => '"' + value.replaceAll('"', '""') + '"';
const entries = Object.entries(catalog()).flatMap(([operation, values]) =>
  Object.entries(values).map(([key, config]) => ({ operation, key, config })));
const tables = [...new Set([...entries.map(row => row.config.table), 'admin_actions'])].sort();
const packageFiles = ['storage.sql', 'catalog.sql', 'operations.sql'].map(name => 'supabase/candidates/c03-data-edit-transactions/' + name);
const sourceEvidence = JSON.parse(read('docs/verification/rea-admin-edit-2026-10-22/completion.json'));

function sources() {
  for (const row of sourceEvidence.finalSources) assert.equal(sha(fs.readFileSync(path.join(root, row.file))), row.sha256, 'Tested source changed: ' + row.file);
  return packageFiles.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(root, file))) }));
}

function save(name, value) {
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

async function identify(db) {
  assert.deepEqual(TARGET, { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' });
  assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
    [{ project_ref: TARGET.projectRef, environment: TARGET.environment }]);
  assert.equal((await db.query('select current_user')).rows[0].current_user, 'postgres');
}

async function schema(db) {
  const relations = (await db.query(`select c.relname name,c.relkind kind,c.relrowsecurity rls,
    c.relforcerowsecurity force_rls,pg_get_userbyid(c.relowner) owner
    from pg_class c where c.relnamespace='public'::regnamespace and c.relname=any($1::text[]) order by 1`, [tables])).rows;
  const columns = (await db.query(`select c.relname table_name,a.attname name,format_type(a.atttypid,a.atttypmod) type,
    t.typname type_name,t.typtype type_kind,element.typname array_element_type,element.typtype array_element_kind,
    a.attnotnull not_null,a.attidentity identity,a.attgenerated generated,
    pg_get_expr(d.adbin,d.adrelid) default_expression,
    coalesce((select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid=t.oid),'[]'::jsonb) enum_values,
    coalesce((select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid=element.oid),'[]'::jsonb) array_enum_values
    from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_type t on t.oid=a.atttypid
    left join pg_type element on element.oid=t.typelem
    left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    where c.relnamespace='public'::regnamespace and c.relname=any($1::text[]) and a.attnum>0 and not a.attisdropped
    order by c.relname,a.attnum`, [tables])).rows;
  const constraints = (await db.query(`select c.relname table_name,k.conname name,k.contype kind,
    pg_get_constraintdef(k.oid,true) definition,k.condeferrable deferrable,k.convalidated validated
    from pg_constraint k join pg_class c on c.oid=k.conrelid where c.relnamespace='public'::regnamespace
    and c.relname=any($1::text[]) order by c.relname,k.conname`, [tables])).rows;
  const triggers = (await db.query(`select c.relname table_name,t.tgname name,t.tgenabled enabled,
    pg_get_triggerdef(t.oid,true) definition,n.nspname function_schema,p.proname function_name,
    pg_get_function_identity_arguments(p.oid) arguments,p.prosecdef definer,p.proconfig config,
    p.prosrc body,pg_get_functiondef(p.oid) function_definition
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
    join pg_namespace n on n.oid=p.pronamespace where c.relnamespace='public'::regnamespace
    and c.relname=any($1::text[]) and not t.tgisinternal order by c.relname,t.tgname`, [tables])).rows;
  const policies = (await db.query(`select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
    from pg_policies where schemaname='public' and tablename=any($1::text[]) order by tablename,policyname`, [tables])).rows;
  const grants = (await db.query(`select c.relname table_name,r.role,
    has_table_privilege(r.role,c.oid,'SELECT') can_select,has_table_privilege(r.role,c.oid,'INSERT') can_insert,
    has_table_privilege(r.role,c.oid,'UPDATE') can_update,has_table_privilege(r.role,c.oid,'DELETE') can_delete
    from pg_class c cross join (values('anon'),('authenticated'),('service_role')) r(role)
    where c.relnamespace='public'::regnamespace and c.relname=any($1::text[]) order by 1,2`, [tables])).rows;
  const candidate = (await db.query(`select to_regnamespace('c03_data_edits')::text namespace,
    to_regprocedure('public.admin_execute_data_edit(uuid,text,uuid,jsonb)')::text rpc,
    to_regprocedure('public.is_visible_moderation_target(text,uuid)')::text visibility_guard`)).rows[0];
  return { relations, columns, constraints, triggers, policies, grants, candidate };
}

async function fingerprint(db) {
  const schema = (await db.query(read('scripts/sql/c02-language-draft-schema-fingerprint.sql'))).rows;
  const tableNames = (await db.query(`select schemaname,tablename from pg_tables
    where schemaname='public' or schemaname ~ '^c0[123]_' or
    (schemaname='auth' and tablename in ('users','sessions','identities','refresh_tokens','mfa_factors','mfa_challenges','mfa_amr_claims')) or
    (schemaname='storage' and tablename in ('objects','buckets')) or
    (schemaname='supabase_migrations' and tablename='schema_migrations') order by 1,2`)).rows;
  const data = {};
  for (const row of tableNames) {
    data[row.schemaname + '.' + row.tablename] = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${q(row.schemaname)}.${q(row.tablename)} t`)).rows[0];
  }
  const admins = (await db.query(`select count(*)::int count,
    encode(sha256(convert_to(coalesce(string_agg(to_jsonb(p)::text,E'\n' order by user_id),''),'UTF8')),'hex') sha256
    from public.profiles p where role::text in ('admin','super_admin')`)).rows[0];
  return { schema, data, admins };
}

async function preflight(db, packageSources, reportName) {
  await db.query('begin isolation level repeatable read read only');
  await db.query("set local statement_timeout='15s'");
  await identify(db);
  assert.equal((await db.query('show transaction_read_only')).rows[0].transaction_read_only, 'on');
  const actual = await schema(db);
  const before = await fingerprint(db);
  assert.equal(before.admins.count, 1, 'The single existing administrator must be preserved');
  assert.equal(actual.candidate.namespace, null, 'Candidate already present: reconcile before retry');
  assert.equal(actual.candidate.rpc, null, 'RPC already present: reconcile before retry');
  assert.ok(actual.candidate.visibility_guard);
  const issues = [];
  const columnChecks = entries.flatMap(({ operation, key, config }) => {
    const idColumn = operation === 'profile' ? 'user_id' : 'id';
    return Object.entries({ [idColumn]: 'uuid', ...config.fields }).map(([name, expected]) => {
      const found = actual.columns.find(row => row.table_name === config.table && row.name === name);
      const types = { uuid: ['uuid'], text: ['text','varchar','bpchar'], integer: ['int2','int4','int8'],
        float: ['float4','float8','numeric'], boolean: ['bool'], text_array: ['_text','_varchar'],
        json: ['json','jsonb'], date: ['date'], date_time: ['timestamp','timestamptz'] };
      const compatible = !!found && (types[expected]?.includes(found.type_name) || expected === 'text' && found.type_kind === 'e'
        || expected === 'text_array' && found.array_element_kind === 'e');
      const result = { operation, key, table: config.table, field: name, expected, actual: found?.type ?? null, compatible };
      if (!compatible) issues.push(result);
      return result;
    });
  });
  // EXPLAIN without ANALYZE validates real table/type/upsert targets without executing a write or trigger.
  const explainChecks = [];
  for (const { operation, key, config } of entries) {
    const fields = Object.keys(config.fields), idColumn = operation === 'profile' ? 'user_id' : 'id';
    const assignments = fields.map(f => `${q(f)}=v.${q(f)}`).join(',');
    const statements = [{ kind: 'update', sql: `update public.${q(config.table)} r set ${assignments}
      from jsonb_populate_record(null::public.${q(config.table)},$1::jsonb) v where r.${q(idColumn)}=$2::uuid returning r.${q(idColumn)}`,
      parameters: ['{}', '00000000-0000-4000-8000-000000000000'] }];
    if (operation === 'master') statements.push({ kind: 'create', sql: `insert into public.${q(config.table)} (${fields.map(q)})
      select ${fields.map(f => 'v.' + q(f))} from jsonb_populate_record(null::public.${q(config.table)},$1::jsonb) v returning ${q(idColumn)}`, parameters: ['{}'] });
    if (operation === 'profile' && config.mode === 'upsert') statements.push({ kind: 'upsert', sql: `insert into public.${q(config.table)} (${q(idColumn)},${fields.map(q)})
      select $2::uuid,${fields.map(f => 'v.' + q(f))} from jsonb_populate_record(null::public.${q(config.table)},$1::jsonb) v
      on conflict (${q(idColumn)}) do update set ${fields.map(f => `${q(f)}=excluded.${q(f)}`)} returning ${q(idColumn)}`, parameters: ['{}', '00000000-0000-4000-8000-000000000000'] });
    for (const statement of statements) {
      await db.query('savepoint shape_check');
      try {
        await db.query('explain (format json) ' + statement.sql, statement.parameters);
        explainChecks.push({ operation, key, kind: statement.kind, passed: true });
      } catch (error) {
        explainChecks.push({ operation, key, kind: statement.kind, passed: false, code: error.code, message: error.message });
      } finally { await db.query('rollback to savepoint shape_check'); await db.query('release savepoint shape_check'); }
    }
  }
  const after = await fingerprint(db);
  assert.deepEqual(after, before, 'Read-only inspection changed state');
  await db.query('rollback');
  const result = { taskId: 'C03', observedAt: new Date().toISOString(), target: TARGET,
    status: issues.length || explainChecks.some(check => !check.passed) ? 'SCHEMA_REVIEW_REQUIRED' : 'READ_ONLY_SCHEMA_PREFLIGHT_PASS',
    readOnly: true, packageSources, configurations: entries.length, tableCount: tables.length,
    actual: { ...actual, triggers: actual.triggers.map(({ body, function_definition, ...row }) => ({ ...row,
      bodySha256: sha(body), definitionSha256: sha(function_definition) })) },
    columnChecks, issues, explainChecks, before, protectedStatePreserved: true,
    limits: ['Catalog and EXPLAIN checks do not execute edits or triggers and are not hosted Edge/browser acceptance.',
      'Only metadata, counts and server-computed hashes are saved. No member values, credentials or Auth tokens are returned.',
      'No candidate installation, account/role/session/MFA change, frontend publication or production operation.'] };
  if (reportName === 'preflight-verified') result.previousObservation = {
    file: base + '/preflight.json',
    explanation: 'The first checker classified text arrays but omitted enum arrays. PostgreSQL jsonb_populate_record supports both; the product candidate is unchanged. Enum values are now explicitly read from the actual element type.',
  };
  save(reportName, result);
  console.log(JSON.stringify({ status: result.status, configurations: entries.length, tableCount: tables.length,
    columnChecks: columnChecks.length, issues, explained: explainChecks.length, explainFailures: explainChecks.filter(row => !row.passed),
    protectedTables: Object.keys(before.data).length, adminAccounts: before.admins.count }));
}

async function main() {
  assert.equal(process.argv.length, 3);
  assert.ok(['--preflight','--preflight-verified'].includes(process.argv[2]));
  const reportName = process.argv[2].slice(2);
  assert.equal(fs.existsSync(path.join(output, reportName + '.json')), false, 'Preserve previous observation');
  const packageSources = sources(), db = connection();
  try { await db.connect(); await preflight(db, packageSources, reportName); }
  finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
}

module.exports = { entries, tables, packageFiles, sourceEvidence, sources, identify, schema, fingerprint, save, q, base };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_STAGE_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
