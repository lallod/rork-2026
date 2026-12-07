const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const parser = require('libpg-query');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = 'supabase/candidates/b01-incoming-likes/read.sql';
const OUTPUT = 'docs/verification/b01-discovery-completion-2026-10-20/staging-preflight-v2.json';
const FOLLOWUP_OUTPUT = 'docs/verification/b01-discovery-completion-2026-10-20/anonymous-access-followup.json';
const CULTURE_SOURCE = 'supabase/candidates/b01-incoming-likes/culture-dialects.sql';
const { definitionTree, expression } = require('./b01-culture-dialects-check.cjs');
const SIGNATURE = 'public.my_incoming_dating_likes(timestamp with time zone,uuid)';
const BINDINGS = new Map([['current_viewer', 'uuid'], ['before_created_at', 'timestamptz'], ['before_profile_id', 'uuid']]);
const RELATIONS = ['public.dating_actions', 'public.profiles', 'public.profile_hides'];
const CALLS = new Set(['pg_catalog.extract', 'age', 'public.can_view_public_profile']);
const HELPERS = [
  'public.is_public_dating_profile(uuid)', 'public.can_view_public_profile(uuid,uuid)',
  'public.is_real_active_profile(uuid)', 'public.has_block_between(uuid,uuid)',
  'public.has_current_legal_consents(uuid)', 'public.public_profile_culture(uuid[])',
  'public.public_profile_dating(uuid[])',
];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const names = items => items.map(item => item.String.sval).join('.');
function walk(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  for (const child of Object.values(value)) walk(child, visit);
}

function prepareProbe(query) {
  const tree = parser.parseSync(query);
  assert.equal(tree.stmts?.length, 1);
  assert.ok(tree.stmts[0].stmt.SelectStmt, 'Only SELECT is permitted');
  const tokens = parser.scanSync(query).tokens, bytes = Buffer.from(query), replacements = new Map();
  walk(tree, node => {
    assert.ok(!node.InsertStmt && !node.UpdateStmt && !node.DeleteStmt && !node.MergeStmt
      && !node.CallStmt && !node.CopyStmt, 'No writes are permitted');
    if (node.SelectStmt) assert.ok(!node.SelectStmt.intoClause && !node.SelectStmt.lockingClause, 'No INTO or row lock');
    if (node.RangeVar) assert.ok(RELATIONS.includes(`${node.RangeVar.schemaname}.${node.RangeVar.relname}`));
    if (node.FuncCall) assert.ok(CALLS.has(names(node.FuncCall.funcname)), 'Unexpected function call');
    const fields = node.ColumnRef?.fields;
    if (fields?.length === 1 && BINDINGS.has(fields[0].String?.sval)) {
      const token = tokens.find(item => item.start === node.ColumnRef.location);
      assert.equal(token?.tokenName, 'IDENT');
      replacements.set(token.start, { end: token.end, type: BINDINGS.get(fields[0].String.sval) });
    }
  });
  let text = '', cursor = 0, count = 0;
  for (const [start, replacement] of [...replacements].sort((a, b) => a[0] - b[0])) {
    text += bytes.subarray(cursor, start).toString() + `$${++count}::${replacement.type}`;
    cursor = replacement.end;
  }
  text += bytes.subarray(cursor).toString();
  return { text: `select * from (${text}) as b01_discovery_schema_probe limit 0`, values: Array(count).fill(null),
    querySha256: hash(query) };
}

async function candidateProbe() {
  await parser.loadModule();
  const source = fs.readFileSync(path.join(ROOT, SOURCE), 'utf8');
  const tree = parser.parseSync(source);
  assert.deepEqual(tree.stmts.map(item => Object.keys(item.stmt)), [['CreateFunctionStmt'], ['GrantStmt'], ['GrantStmt']]);
  const statement = tree.stmts[0], definition = statement.stmt.CreateFunctionStmt;
  assert.equal(names(definition.funcname), 'public.my_incoming_dating_likes');
  const options = definition.options.map(item => item.DefElem);
  assert.equal(options.find(item => item.defname === 'language')?.arg.String.sval, 'plpgsql');
  assert.equal(options.find(item => item.defname === 'volatility')?.arg.String.sval, 'stable');
  assert.equal(options.find(item => item.defname === 'security')?.arg.Boolean.boolval, true);
  const body = Buffer.from(source).subarray(statement.stmt_location || 0,
    (statement.stmt_location || 0) + statement.stmt_len).toString();
  const parsed = parser.parsePlPgSQLSync(body).plpgsql_funcs;
  assert.equal(parsed?.length, 1);
  const queries = [];
  walk(parsed[0].PLpgSQL_function.action, node => {
    assert.ok(!node.PLpgSQL_stmt_dynexecute && !node.PLpgSQL_stmt_execsql, 'No arbitrary SQL execution');
    const query = node.PLpgSQL_stmt_return_query?.query?.PLpgSQL_expr?.query;
    if (query) queries.push(query);
  });
  assert.equal(queries.length, 1);
  return { sourceSha256: hash(source), ...prepareProbe(queries[0]) };
}

async function selfTest() {
  const probe = await candidateProbe();
  for (const text of ['delete from public.profiles', 'select 1; select 2',
    'with changed as (delete from public.profiles returning *) select * from changed',
    'select pg_sleep(1)', 'select * into copied from public.profiles',
    'select * from public.profiles for update', 'select * from auth.users']) {
    assert.throws(() => prepareProbe(text));
  }
  const bound = prepareProbe("select p.user_id, 'current_viewer' as label from public.profiles p where p.user_id = current_viewer");
  assert.ok(bound.text.includes("'current_viewer' as label"));
  assert.ok(bound.text.includes('p.user_id = $1::uuid'));
  assert.deepEqual(bound.values, [null]);
  assert.ok(probe.text.endsWith('limit 0'));
  return probe;
}

async function anonymousAccessProbe(query, record) {
  const subject = (await query('select auth.uid() is null as no_subject')).rows[0];
  assert.equal(subject.no_subject, true, 'Anonymous probe must not inherit a member subject');
  await query('savepoint anonymous_access');
  try {
    await query('set local role anon');
    assert.equal((await query('select current_user as role')).rows[0].role, 'anon');
    for (const table of ['dating_actions', 'user_settings']) {
      await query('savepoint anonymous_table');
      try {
        const result = (await query(`select not exists(select 1 from public.${table}) as no_rows`)).rows[0];
        record(`Anonymous ${table} read exposes no rows`, result.no_rows, { result: result.no_rows ? 'RLS_EMPTY' : 'UNEXPECTED_VISIBILITY' });
      } catch (error) {
        // Permission denial is a successful negative access test, not a schema failure.
        record(`Anonymous ${table} read exposes no rows`, error.code === '42501',
          { result: error.code === '42501' ? 'PERMISSION_DENIED' : 'PROBE_FAILED', errorCode: error.code || 'UNKNOWN' });
      } finally {
        await query('rollback to savepoint anonymous_table');
        await query('release savepoint anonymous_table');
      }
    }
  } finally {
    await query('rollback to savepoint anonymous_access');
    await query('release savepoint anonymous_access');
  }
}

async function main(args) {
  const probe = await selfTest();
  if (args.length === 1 && args[0] === '--self-test') {
    console.log(JSON.stringify({ ok: true, rejectedUnsafeQueries: 7, parsedReturnQueries: 1, sourceSha256: probe.sourceSha256 }));
    return;
  }
  const followup = args[0] === '--anonymous-follow-up';
  assert.deepEqual(args, [followup ? '--anonymous-follow-up' : '--staging-read-only', STAGING_REF]);
  const outputFile = followup ? FOLLOWUP_OUTPUT : OUTPUT;
  const output = path.join(ROOT, outputFile);
  assert.ok(!fs.existsSync(output), 'Preserve existing evidence; do not repeat unchanged preflight');
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  assert.ok(password, 'Existing protected staging credential is required');
  const client = new Client({
    ...packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST,
      SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') }),
    password, application_name: 'kurdlove-b01-discovery-schema-read-only',
    options: '-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000 -c idle_in_transaction_session_timeout=30000',
  });
  client.on('error', () => {});
  const evidence = { schemaVersion: 1, taskIds: ['A01', 'B01'], at: new Date().toISOString(),
    mode: 'staging-read-only-schema-preflight', projectRef: STAGING_REF,
    sources: [SOURCE, CULTURE_SOURCE, 'scripts/b01-discovery-staging-preflight.cjs'].map(file => ({
      file, sha256: hash(fs.readFileSync(path.join(ROOT, file))),
    })), results: [], memberRowsReturned: 0, candidateInstalled: false,
    supersedes: { file: 'docs/verification/b01-discovery-completion-2026-10-20/staging-preflight.json',
      reason: 'Raw anon table grants do not establish effective access with RLS; culture RPC exposes the dialect text field, not a dialects array.' },
    limitations: ['No installation, member rows, Auth sessions, simulated member claims or provider calls.',
      'LIMIT 0 and catalog inspection establish schema compatibility, not hosted member authorization or full function execution.',
      'Database policies and helpers are recorded for review; existence alone does not prove their semantics.',
      'Actual two-member, filter persistence, integrated native and physical acceptance remain open.'] };
  const query = (text, values = []) => client.query({ text, values, queryMode: 'extended' });
  const record = (name, ok, details = {}) => evidence.results.push({ name, status: ok ? 'PASS' : 'FAIL', ...details });
  try {
    await client.connect();
    await query('begin isolation level repeatable read read only');
    const target = (await query('select project_ref,environment from c01_integration_assurance.target')).rows;
    assert.deepEqual(target, [{ project_ref: STAGING_REF, environment: 'staging' }]);
    const identity = (await query(`select current_setting('transaction_read_only') as read_only,
      current_setting('server_version') as version, to_regprocedure($1) is null as candidate_absent,
      not exists(select 1 from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls)) as roles_restricted`,
    [SIGNATURE])).rows[0];
    assert.equal(identity.read_only, 'on');
    assert.equal(identity.candidate_absent, true);
    evidence.identity = identity;
    record('Verified staging and read-only boundary; candidate absent', true);
    record('Member and anonymous roles cannot bypass RLS', identity.roles_restricted);

    if (followup) {
      evidence.supersedes = { file: OUTPUT,
        reason: 'The combined negative probe returned permission denied. Test each table separately without coupling the result to auth.uid() execution rights.' };
      await anonymousAccessProbe(query, record);
    } else {
    const tables = [...RELATIONS, 'public.blocks', 'public.user_settings', 'public.kurdish_culture_info', 'public.dating_preferences'];
    evidence.tables = (await query(`select c.oid::regclass::text as name,c.relrowsecurity as rls,
      has_table_privilege('anon',c.oid,'SELECT') as anon_select,
      has_table_privilege('authenticated',c.oid,'SELECT') as member_select
      from pg_class c where c.oid=any($1::regclass[]) order by 1`, [tables])).rows;
    record('All seven referenced tables exist with RLS enabled',
      evidence.tables.length === tables.length && evidence.tables.every(row => row.rls));
    evidence.policies = (await query(`select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
      from pg_policies where schemaname='public' and tablename=any($1::text[]) order by tablename,policyname`,
    [tables.map(name => name.slice(7))])).rows;
    evidence.indexes = (await query(`select c.relname as table_name,i.indisunique,i.indisvalid,i.indisready,
      pg_get_indexdef(i.indexrelid) as definition from pg_index i join pg_class c on c.oid=i.indrelid
      where i.indrelid=any($1::regclass[]) order by c.relname,i.indexrelid::regclass::text`,
    [['public.dating_actions', 'public.profile_hides', 'public.user_settings']])).rows;
    evidence.helpers = (await query(`select p.oid::regprocedure::text as signature,p.prosecdef as security_definer,
      p.provolatile as volatility,p.proconfig as settings,pg_get_functiondef(p.oid) as definition,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as member_execute
      from pg_proc p where p.oid=any($1::regprocedure[]) order by 1`, [HELPERS])).rows;
    record('Existing profile, block, consent and public filter helpers resolve', evidence.helpers.length === HELPERS.length);
    const originalCulture = JSON.parse(fs.readFileSync(path.join(ROOT, evidence.supersedes.file), 'utf8'))
      .helpers.find(item => item.signature === 'public_profile_culture(uuid[])');
    const culture = evidence.helpers.find(item => item.signature === 'public_profile_culture(uuid[])');
    assert.equal(culture.definition, originalCulture.definition, 'Do not replace a changed staging function');
    const baseline = culture.definition.replace('region kurdish_region,', 'region public.kurdish_region,');
    assert.deepEqual(definitionTree(fs.readFileSync(path.join(ROOT, CULTURE_SOURCE), 'utf8')),
      definitionTree(baseline.replace('culture.dialect,', expression + ',')));
    record('Dialect candidate preserves the current staging function except the projected dialect expression', true);
    evidence.cultureProjection = { installed: false, currentMultipleDialectSupport: false,
      candidate: CULTURE_SOURCE, functionSha256: hash(culture.definition) };

    await anonymousAccessProbe(query, record);

    await query('savepoint candidate_projection');
    try {
      const result = await query(probe.text, probe.values);
      assert.equal(result.rows.length, 0);
      const types = (await query(`select name,name::regtype::oid as oid from unnest($1::text[]) as name`,
        [['uuid', 'text', 'integer', 'boolean', 'timestamptz']])).rows;
      const oid = new Map(types.map(row => [row.name, row.oid]));
      const expected = ['uuid', 'uuid', 'text', 'integer', 'boolean', 'text', 'timestamptz'].map(type => oid.get(type));
      record('Candidate return query resolves with all seven expected types and zero rows',
        JSON.stringify(result.fields.map(field => field.dataTypeID)) === JSON.stringify(expected),
        { querySha256: probe.querySha256, fields: result.fields.map(field => ({ name: field.name, oid: field.dataTypeID })) });
    } catch (error) {
      record('Candidate return query resolves with all seven expected types and zero rows', false, { errorCode: error.code || 'PROJECTION_FAILED' });
    } finally {
      await query('rollback to savepoint candidate_projection');
      await query('release savepoint candidate_projection');
    }
    const projections = [
      ['Profile education', 'select user_id,education from public.profiles limit 0'],
      ['Filter preference JSON', 'select user_id,privacy_preferences from public.user_settings limit 0'],
      ['Public culture projection', 'select user_id,dialect,other_languages from public.public_profile_culture(array[]::uuid[]) limit 0'],
      ['Stored multi-dialect candidate expression', `select user_id,${expression},other_languages from public.kurdish_culture_info culture limit 0`],
      ['Public smoking projection', 'select user_id,smoking from public.public_profile_dating(array[]::uuid[]) limit 0'],
    ];
    for (const [name, text] of projections) {
      await query('savepoint filter_projection');
      try {
        const result = await query(text);
        assert.equal(result.rows.length, 0);
        record(`${name} resolves without returning members`, true, { fields: result.fields.map(field => ({ name: field.name, oid: field.dataTypeID })) });
      } catch (error) {
        record(`${name} resolves without returning members`, false, { errorCode: error.code || 'PROJECTION_FAILED' });
      } finally {
        await query('rollback to savepoint filter_projection');
        await query('release savepoint filter_projection');
      }
    }
    }
    const final = (await query(`select current_setting('transaction_read_only') as read_only,
      to_regprocedure($1) is null as candidate_absent`, [SIGNATURE])).rows[0];
    record('Read-only boundary and absent candidate preserved', final.read_only === 'on' && final.candidate_absent);
  } finally {
    await client.query('rollback').then(() => { evidence.transactionRolledBack = true; }).catch(() => {});
    await client.end();
    evidence.connectionClosed = true;
  }
  evidence.ok = evidence.results.every(item => item.status === 'PASS') && evidence.transactionRolledBack;
  fs.writeFileSync(output, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: evidence.ok, checks: evidence.results.length,
    failed: evidence.results.filter(item => item.status !== 'PASS'), evidence: outputFile }));
  if (!evidence.ok) process.exitCode = 1;
}

module.exports = { prepareProbe, candidateProbe, selfTest };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({ ok: false, code: error.code || 'PREFLIGHT_UNAVAILABLE' }));
  process.exitCode = 1;
});
