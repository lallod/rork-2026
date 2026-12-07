const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const parser = require('libpg-query');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIRECTORY = 'supabase/candidates/b01-member-translation';
const FILES = ['memberCommentSource.sql', 'memberReviewSource.sql', 'questionSources.sql', 'sharedPostPreview.sql'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const bindings = new Map(Object.entries({ viewer: 'uuid', comment_id_value: 'uuid', review_id_value: 'uuid',
  question_id_value: 'uuid', answer_id_value: 'uuid', entity_id: 'uuid', share_owner_id: 'uuid', kind: 'text' }));
const functions = new Set(['char_length', 'btrim', 'left', 'public.is_real_active_profile',
  'public.can_view_public_profile', 'public.has_block_between', 'public.is_visible_beta_synthetic_activity',
  'public.is_visible_beta_synthetic_profile', 'public.is_public_service_provider']);

function walk(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  for (const child of Object.values(value)) walk(child, visit);
}

function prepareProbe(query) {
  const tree = parser.parseSync(query);
  assert.equal(tree.stmts?.length, 1, 'Only one SELECT is permitted');
  assert.ok(tree.stmts[0].stmt.SelectStmt, 'Only SELECT is permitted');
  const bytes = Buffer.from(query), tokens = parser.scanSync(query).tokens;
  const replacements = new Map(), relations = new Set(), calls = new Set();
  walk(tree, node => {
    assert.ok(!node.InsertStmt && !node.UpdateStmt && !node.DeleteStmt && !node.MergeStmt
      && !node.CallStmt && !node.CopyStmt, 'No data-changing statement is permitted');
    if (node.SelectStmt) {
      assert.ok(!node.SelectStmt.intoClause && !node.SelectStmt.lockingClause, 'No SELECT INTO or row locks');
    }
    if (node.RangeVar) {
      assert.equal(node.RangeVar.schemaname, 'public', 'Only existing public relations are inspected');
      relations.add(`public.${node.RangeVar.relname}`);
    }
    if (node.FuncCall) {
      const name = node.FuncCall.funcname.map(item => item.String.sval).join('.');
      assert.ok(functions.has(name), `Unapproved function in schema probe: ${name}`);
      calls.add(name);
    }
    const ref = node.ColumnRef;
    if (ref?.fields?.length === 1 && bindings.has(ref.fields[0].String?.sval)) {
      const token = tokens.find(item => item.start === ref.location);
      assert.equal(token?.tokenName, 'IDENT', 'Parameter must be a parsed identifier');
      replacements.set(token.start, { end: token.end, type: bindings.get(ref.fields[0].String.sval) });
    }
  });
  let text = '', cursor = 0, count = 0;
  for (const [start, replacement] of [...replacements].sort((a, b) => a[0] - b[0])) {
    text += bytes.subarray(cursor, start).toString('utf8') + `$${++count}::${replacement.type}`;
    cursor = replacement.end;
  }
  text += bytes.subarray(cursor).toString('utf8');
  // LIMIT 0 resolves the actual schema and result types without returning member rows.
  return { text: `select * from (${text}) as b01_schema_probe limit 0`, values: Array(count).fill(null),
    relations: [...relations].sort(), calls: [...calls].sort(), querySha256: hash(query) };
}

function sourceProbes(name, source) {
  const tree = parser.parseSync(source), probes = [];
  for (const statement of tree.stmts || []) {
    const definition = statement.stmt.CreateFunctionStmt;
    if (!definition) continue;
    const functionName = definition.funcname.map(item => item.String.sval).join('.');
    const bytes = Buffer.from(source);
    const start = statement.stmt_location || 0;
    const end = statement.stmt_len ? start + statement.stmt_len : bytes.length;
    const functionSql = bytes.subarray(start, end).toString('utf8');
    const parsed = parser.parsePlPgSQLSync(functionSql).plpgsql_funcs;
    assert.equal(parsed?.length, 1);
    const output = (definition.parameters || []).map(item => item.FunctionParameter)
      .filter(item => item.mode === 'FUNC_PARAM_TABLE')
      .map(item => ({ name: item.name, type: item.argType.names.map(part => part.String.sval).join('.') }));
    for (const item of output) assert.ok(['uuid', 'text', 'bool', 'pg_catalog.bool', 'timestamptz'].includes(item.type));
    walk(parsed[0].PLpgSQL_function.action, node => {
      assert.ok(!node.PLpgSQL_stmt_dynexecute, 'Dynamic SQL is not accepted for this preflight');
      const returned = node.PLpgSQL_stmt_return_query?.query?.PLpgSQL_expr?.query;
      const selected = name === 'sharedPostPreview.sql' && node.PLpgSQL_stmt_execsql?.sqlstmt?.PLpgSQL_expr?.query;
      if (!returned && !selected) return;
      probes.push({ source: `${DIRECTORY}/${name}`, functionName, kind: returned ? 'return-query' : 'share-selector',
        expected: returned ? output : null, ...prepareProbe(returned || selected) });
    });
  }
  assert.ok(probes.length > 0, 'Each candidate must contribute a schema probe');
  return probes;
}

async function selfTest() {
  await parser.loadModule();
  for (const query of ['delete from public.profiles', 'select 1; select 2',
    'with removed as (delete from public.profiles returning *) select * from removed',
    'select pg_sleep(1)', 'select * into another from public.profiles',
    'select * from public.profiles for update', 'select * from auth.users']) {
    assert.throws(() => prepareProbe(query));
  }
  const bound = prepareProbe("select p.user_id, 'viewer' as label from public.profiles p where p.user_id = viewer");
  assert.ok(bound.text.includes("'viewer' as label"));
  assert.ok(bound.text.includes('p.user_id = $1::uuid'));
  assert.deepEqual(bound.values, [null]);
  assert.deepEqual(bound.relations, ['public.profiles']);
  const probes = FILES.flatMap(name => sourceProbes(name, fs.readFileSync(path.join(ROOT, DIRECTORY, name), 'utf8')));
  assert.equal(probes.filter(probe => probe.kind === 'return-query').length, 5);
  assert.ok(probes.filter(probe => probe.kind === 'share-selector').length >= 8);
  return probes;
}

async function main(args) {
  const knownNames = args[0] === '--known-names';
  if (knownNames) args = args.slice(1);
  let probes;
  if (knownNames) {
    await parser.loadModule();
    probes = [
      ['posts', ['id', 'body', 'status', 'deleted_at', 'author_id']],
      ['post_comments', ['id', 'body', 'status', 'deleted_at', 'author_id']],
      ['messages', ['id', 'body', 'deleted_at', 'sender_id']],
      ['profiles', ['user_id', 'display_name', 'bio', 'about', 'status', 'deleted_at']],
      ['events', ['id', 'title', 'description', 'status', 'deleted_at', 'organizer_id']],
      ['service_providers', ['id', 'owner_id', 'bio', 'status', 'deleted_at', 'display_name', 'business_name']],
    ].map(([table, columns]) => ({ source: `${DIRECTORY}/contentFields.ts`,
      functionName: `public.${table}`, kind: 'name-context-projection', columns, expected: null,
      ...prepareProbe(`select ${columns.join(',')} from public.${table}`) }));
  } else probes = await selfTest();
  if (args.length === 1 && args[0] === '--self-test') {
    console.log(JSON.stringify({ ok: true, rejectedUnsafeQueries: 7, parsedProbes: probes.length }));
    return;
  }
  assert.deepEqual(args.slice(0, 3), ['--staging-read-only', STAGING_REF, '--output']);
  assert.equal(args.length, 4, 'Explicit staging target and new evidence file are required');
  const output = path.resolve(ROOT, args[3]);
  const evidenceRoot = path.resolve(ROOT, 'docs/verification/b01-cloudflare-pilot-2026-10-16');
  assert.equal(path.dirname(output), evidenceRoot);
  assert.ok(!fs.existsSync(output), 'Preserve previous evidence');
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  assert.ok(password, 'Existing protected staging credential is required');
  const options = packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST,
    SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') });
  const client = new Client({ ...options, password, application_name: 'kurdlove-b01-schema-read-only',
    options: '-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000 -c idle_in_transaction_session_timeout=30000' });
  client.on('error', () => {});
  const sourceNames = knownNames ? ['contentFields.ts', 'supabaseAccess.ts'] : [...FILES, 'persistence.sql'];
  const evidence = { taskId: 'B01', at: new Date().toISOString(),
    mode: knownNames ? 'staging-read-only-name-context-preflight' : 'staging-read-only-schema-preflight',
    projectRef: STAGING_REF, sources: [__filename, ...sourceNames.map(name => path.join(ROOT, DIRECTORY, name))].map(file => ({
      file: path.relative(ROOT, file).replaceAll('\\', '/'), sha256: hash(fs.readFileSync(file)) })),
    results: [], rowCount: 0, schemaInstalled: false, memberContentRead: false, providerCalls: 0,
    limitations: ['No candidate installation or RLS/runtime authorization acceptance',
      'No real Auth, session revocation, consent, concurrent hosted budgets or provider inference',
      knownNames ? 'Only fixed context projections and authenticated column grants are checked; no member rows or RPC execution'
        : 'Return queries and share SELECTs are resolved; other PL/pgSQL branches are not executed'] };
  const query = (text, values = []) => client.query({ text, values, queryMode: 'extended' });
  const record = (name, ok, details = {}) => evidence.results.push({ name, status: ok ? 'PASS' : 'FAIL', ...details });
  try {
    await client.connect();
    await query('begin isolation level repeatable read read only');
    const target = (await query('select project_ref,environment from c01_integration_assurance.target')).rows;
    assert.deepEqual(target, [{ project_ref: STAGING_REF, environment: 'staging' }]);
    const identity = (await query(`select current_setting('transaction_read_only') as read_only,
      current_setting('server_version') as version, to_regnamespace('translation_private') is null as candidate_absent,
      not exists(select 1 from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls)) as roles_restricted`)).rows[0];
    assert.equal(identity.read_only, 'on');
    assert.equal(identity.candidate_absent, true);
    evidence.identity = identity;
    record('Verified staging, read-only transaction and candidate absent', true);
    record('Client roles cannot bypass RLS', identity.roles_restricted);
    const relations = [...new Set([...probes.flatMap(probe => probe.relations), 'public.profiles'])].sort();
    const tables = (await query(`select n.nspname||'.'||c.relname as name,c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname||'.'||c.relname=any($1::text[]) order by 1`, [relations])).rows;
    record('All referenced relations exist and have RLS', tables.length === relations.length && tables.every(table => table.rls), { tables });
    const dependencies = (await query(`select name,to_regprocedure(name) is not null as available
      from unnest($1::text[]) as name`, [['public.has_current_legal_consents(uuid)', 'auth.uid()', 'auth.jwt()']])).rows;
    record('Eligibility and identity dependencies exist', dependencies.every(item => item.available), { dependencies });
    const types = (await query(`select name,name::regtype::oid as oid from unnest($1::text[]) as name`,
      [['uuid', 'text', 'bool', 'pg_catalog.bool', 'timestamptz']])).rows;
    const oid = new Map(types.map(item => [item.name, item.oid]));
    const eligibility = await query(`select user_id,status,birthday,deleted_at,suspended_at,is_synthetic_user
      from public.profiles limit 0`);
    assert.equal(eligibility.rows.length, 0);
    record('Eligibility profile columns resolve without reading profiles', true,
      { fields: eligibility.fields.map(item => ({ name: item.name, oid: item.dataTypeID })) });
    for (const [index, probe] of probes.entries()) {
      await query('savepoint schema_probe');
      try {
        const result = await query(probe.text, probe.values);
        assert.equal(result.rows.length, 0);
        evidence.rowCount += result.rows.length;
        const fields = result.fields.map(item => ({ name: item.name, oid: item.dataTypeID }));
        const expectedTypes = probe.expected?.map(item => oid.get(item.type));
        const actualTypes = fields.map(item => item.oid);
        record(`${index + 1}: ${probe.functionName} ${probe.kind}`,
          !expectedTypes || JSON.stringify(actualTypes) === JSON.stringify(expectedTypes),
          { source: probe.source, querySha256: probe.querySha256, fields, expectedTypes: expectedTypes || null });
        if (knownNames) {
          const grants = (await query(`select name,has_column_privilege('authenticated',$1,name,'SELECT') as readable
            from unnest($2::text[]) as name`, [probe.functionName, probe.columns])).rows;
          record(`${probe.functionName}: authenticated column grants`,
            grants.length === probe.columns.length && grants.every(item => item.readable), { grants });
        }
      } catch (error) {
        record(`${index + 1}: ${probe.functionName} ${probe.kind}`, false,
          { source: probe.source, querySha256: probe.querySha256, errorCode: error.code || 'CHECK_FAILED' });
      } finally {
        await query('rollback to savepoint schema_probe');
        await query('release savepoint schema_probe');
      }
    }
    const final = (await query("select current_setting('transaction_read_only') as read_only, to_regnamespace('translation_private') is null as candidate_absent")).rows[0];
    record('Read-only boundary and absent candidate preserved', final.read_only === 'on' && final.candidate_absent);
  } finally {
    await client.query('rollback').then(() => { evidence.transactionRolledBack = true; }).catch(() => {});
    await client.end();
    evidence.connectionClosed = true;
  }
  evidence.ok = evidence.results.every(item => item.status === 'PASS') && evidence.transactionRolledBack;
  fs.writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ ok: evidence.ok, checks: evidence.results.length, probes: probes.length,
    failed: evidence.results.filter(item => item.status !== 'PASS'), evidence: path.relative(ROOT, output) }));
  if (!evidence.ok) process.exitCode = 1;
}

module.exports = { prepareProbe, sourceProbes, selfTest };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({ ok: false, code: error.code || 'PREFLIGHT_UNAVAILABLE' }));
  process.exitCode = 1;
});
