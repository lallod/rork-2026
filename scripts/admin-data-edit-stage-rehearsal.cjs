const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');
const stage = require('./admin-data-edit-stage.cjs');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const uuid = () => crypto.randomUUID();
const rpc = 'public.admin_execute_data_edit(uuid,text,uuid,jsonb)';
const preflight = JSON.parse(read(stage.base + '/preflight-verified.json'));
const writeTables = ['admin_actions', 'event_categories', 'posts', 'user_locations'];
const reviewedPredicates = {
  'public.require_real_active_profile(uuid,text)': '4a7560b4e072a4c4ccd714ac7619be95505272e9d4d464ab49e6bf1c73fba3c4',
  'public.is_real_active_profile(uuid)': '1c40bdec882519cb4aa86e11de2b135f26926b6042c3c5c50aa2f44583ab7187',
  'public.is_real_available_profile(uuid)': '75fc3996cf42a0c7d55d1c5a77168aa8af25268807569ea3b0d147b1a017c21e',
  'public.is_active_admin_profile(uuid)': '7c7008789ba55237679a79600a5c656b1e15a21f84df2a5347f7da465e7c6dbf',
};
const reviewedEvents = {
  issue_graphql_placeholder: 'b0cadab880dc68f569b3e01057dc6f5acee9d05e122de6f4256130ae330bbcec',
  issue_pg_cron_access: 'eb3fa2e82a0135bc04a6236f93331911861c91b45d72cba5d9c03c1be2c34b4c',
  issue_pg_graphql_access: '9ec845adab4ba00bbf7740458b6c4461094697023f0f7adc693b373e2ea54f68',
  issue_pg_net_access: 'e38c4060751c9695123350596f1cb0d0c943015f3267a2a455d8efe02c711184',
  pgrst_ddl_watch: '2b4b5d702ddf70fbd1a05c9825f9f9016d5c0ef97dd3df5f5b012ea23d9b94b1',
  pgrst_drop_watch: '3a2696133853e17a0456cbfbb233a03815f50895492143e84df983b558d76593',
};

async function safetyReview(db) {
  const actual = await stage.schema(db);
  const sanitized = { ...actual, triggers: actual.triggers.map(({ body, function_definition, ...row }) => ({
    ...row, bodySha256: sha(body), definitionSha256: sha(function_definition),
  })) };
  assert.deepEqual(sanitized, preflight.actual, 'Actual editor schema drifted since preflight');
  assert.deepEqual((await db.query(`select rulename from pg_rules where schemaname='public'
    and tablename=any($1::text[])`, [writeTables])).rows, [], 'Unreviewed write rule');
  for (const column of actual.columns.filter(row => writeTables.includes(row.table_name))) {
    assert.equal(column.identity, '', 'Unreviewed identity allocation');
    assert.ok(!/nextval\s*\(/i.test(column.default_expression || ''), 'Sequence defaults do not roll back');
  }
  const predicates = [];
  for (const [signature, expected] of Object.entries(reviewedPredicates)) {
    const value = (await db.query('select pg_get_functiondef($1::regprocedure) definition', [signature])).rows[0];
    assert.equal(sha(value.definition), expected, 'Reviewed profile predicate drifted');
    predicates.push({ signature, sha256: expected });
  }
  const events = (await db.query(`select e.evtname name,e.evtenabled enabled,pg_get_functiondef(p.oid) definition
    from pg_event_trigger e join pg_proc p on p.oid=e.evtfoid order by e.evtname`)).rows;
  assert.deepEqual(events.map(row => row.name), Object.keys(reviewedEvents).sort());
  for (const event of events) {
    assert.equal(event.enabled, 'O');
    assert.equal(sha(event.definition), reviewedEvents[event.name], 'Reviewed DDL guard drifted');
  }
  return {
    writeTables, predicates, events: events.map(({ definition, ...row }) => ({ ...row, sha256: sha(definition) })),
    rationale: [
      'Category/profile/post/audit triggers and their reached predicates were read before this test and are hash-bound to the observation.',
      'Only private neutral post text, inactive category fixtures and one approved adult member location are used, entirely inside an uncommitted transaction.',
      'No profile, Auth, role, status, deleted_at or post author changes. Status/identity/notification cleanup triggers are not invoked by the selected post update.',
      'DDL guards either act only on extension install/drop (not performed here) or queue transactional NOTIFY, discarded by the outer rollback.',
      'No table rules or sequence/identity defaults on the selected write path. Existing safety triggers stay enabled.',
    ],
  };
}

async function sequenceState(db) {
  return (await db.query(`select schemaname,sequencename,start_value,min_value,max_value,increment_by,
    cycle,cache_size,last_value from pg_sequences where schemaname !~ '^pg_' order by 1,2`)).rows;
}

async function affectedState(db) {
  const result = {};
  for (const table of ['public.admin_actions', 'public.event_categories', 'public.posts', 'public.user_locations', 'c03_data_edits.receipts']) {
    const name = table.split('.').map(stage.q).join('.');
    result[table] = (await db.query(`select count(*)::int count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
      from ${name} t`)).rows[0];
  }
  return result;
}

async function withRole(db, role, run) {
  assert.ok(['anon', 'authenticated', 'service_role'].includes(role));
  await db.query('savepoint scoped_role');
  try {
    await db.query('set local role ' + stage.q(role));
    const result = await run();
    await db.query('reset role');
    await db.query('release savepoint scoped_role');
    return result;
  } catch (error) {
    await db.query('rollback to savepoint scoped_role');
    await db.query('release savepoint scoped_role');
    throw error;
  }
}

async function expectCode(db, run, code, exactMessage) {
  await db.query('savepoint expected_failure');
  let caught;
  try { await run(); } catch (error) { caught = error; }
  finally { await db.query('rollback to savepoint expected_failure'); await db.query('release savepoint expected_failure'); }
  assert.equal(caught?.code, code, 'Expected SQL rejection was not observed');
  if (exactMessage) assert.equal(caught.message, exactMessage);
}

async function invoke(db, actor, operation, requestId, command) {
  return (await db.query('select public.admin_execute_data_edit($1,$2,$3,$4::jsonb) receipt',
    [actor, operation, requestId, command === null ? null : JSON.stringify(command)])).rows[0].receipt;
}

async function verifyPackage(db) {
  const bodies = new Map();
  for (const file of stage.packageFiles) {
    for (const match of read(file).matchAll(/create(?: or replace)? function ([a-z0-9_.]+)\([\s\S]*?\bas (\$[a-z]*\$)([\s\S]*?)\2;/g)) bodies.set(match[1], match[3]);
  }
  assert.equal(bodies.size, 4);
  const functions = (await db.query(`select n.nspname||'.'||p.proname name,p.prosrc body,p.prosecdef definer,
    p.proconfig config,pg_get_userbyid(p.proowner) owner,
    (select coalesce(jsonb_agg(jsonb_build_object('role',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'privilege',a.privilege_type,'grantable',a.is_grantable) order by a.grantee,a.privilege_type),'[]'::jsonb)
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee<>p.proowner) grants
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='c03_data_edits' or p.oid=$1::regprocedure order by 1`, [rpc])).rows;
  assert.equal(functions.length, 4);
  for (const fn of functions) {
    assert.equal(fn.body, bodies.get(fn.name), 'Installed candidate body differs');
    assert.equal(fn.owner, 'postgres');
    assert.equal(fn.definer, fn.name.startsWith('public.'));
    assert.deepEqual(fn.config, [fn.name.endsWith('.config') ? 'search_path=pg_catalog' : 'search_path=pg_catalog, public']);
    assert.deepEqual(fn.grants, fn.definer ? [{ role: 'service_role', privilege: 'EXECUTE', grantable: false }] : []);
  }
  const permissions = (await db.query(`select r.role,has_schema_privilege(r.role,'c03_data_edits','USAGE') schema_usage,
    has_table_privilege(r.role,'c03_data_edits.receipts','SELECT,INSERT,UPDATE,DELETE') direct_table_access,
    has_function_privilege(r.role,$1,'EXECUTE') rpc_execute
    from (values('anon'),('authenticated'),('service_role')) r(role)`, [rpc])).rows;
  for (const row of permissions) {
    assert.equal(row.schema_usage, false);
    assert.equal(row.direct_table_access, false);
    assert.equal(row.rpc_execute, row.role === 'service_role');
  }
  assert.deepEqual((await db.query(`select relrowsecurity rls,pg_get_userbyid(relowner) owner
    from pg_class where oid='c03_data_edits.receipts'::regclass`)).rows, [{ rls: true, owner: 'postgres' }]);
  assert.equal((await db.query("select count(*)::int n from pg_policies where schemaname='c03_data_edits'")).rows[0].n, 0);
  let existingSql = read('scripts/sql/c02-language-draft-schema-fingerprint.sql');
  const namespace = "nspname <> 'information_schema'";
  const functionsClause = 'from pg_proc p where pronamespace in (select oid from namespaces)';
  assert.equal(existingSql.split(namespace).length, 2);
  assert.equal(existingSql.split(functionsClause).length, 2);
  existingSql = existingSql.replace(namespace, namespace + " and nspname <> 'c03_data_edits'")
    .replace(functionsClause, functionsClause + " and not (pronamespace='public'::regnamespace and proname='admin_execute_data_edit')");
  return { functions: functions.map(({ body, ...row }) => ({ ...row, bodySha256: sha(body) })), permissions,
    existingSchema: (await db.query(existingSql)).rows };
}

async function rehearse(db, report, check) {
  await db.query('begin isolation level repeatable read read write');
  await db.query("set local statement_timeout='15s'");
  await db.query("set local lock_timeout='2s'");
  await db.query("set local idle_in_transaction_session_timeout='20s'");
  await stage.identify(db);
  await db.query("select pg_advisory_xact_lock(hashtextextended('c03-staging-data-edit-rehearsal',0))");
  report.safetyReview = await safetyReview(db);
  report.before = await stage.fingerprint(db);
  report.sequencesBefore = await sequenceState(db);
  assert.equal(report.before.admins.count, 1);
  const admins = (await db.query(`select user_id from public.profiles where role in ('admin','super_admin')
    and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false) for share`)).rows;
  assert.equal(admins.length, 1);
  const actor = admins[0].user_id;
  const members = (await db.query(`select p.user_id from auth.users u join public.profiles p on p.user_id=u.id
    where lower(u.email)=$1 and p.role='member' and public.is_real_active_profile(p.user_id) for share of p`,
  ['lalo.peshawa@gmail.com'])).rows;
  assert.equal(members.length, 1, 'Approved ordinary test account is unavailable');
  const member = members[0].user_id;
  assert.notEqual(actor, member);
  for (const file of stage.packageFiles) await db.query(read(file));
  report.packageVerification = await verifyPackage(db);
  assert.deepEqual(report.packageVerification.existingSchema, report.before.schema, 'Existing definitions or grants changed');
  check('candidate_bodies_and_service_only_permissions', true);
  await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims',$1,true)",
    [JSON.stringify({ role: 'service_role' })]);
  const post = uuid();
  await db.query(`insert into public.posts(id,author_id,body,visibility) values($1,$2,$3,'private')`,
    [post, member, 'C03 rollback-only neutral post']);
  const operations = [
    { operation: 'master', key: 'event_categories', targetId: null,
      values: { slug: 'c03-rollback-' + uuid(), label: 'C03 rollback-only category', active: false },
      table: 'event_categories', field: 'label', targetType: 'event_category', action: 'admin_create_master_data' },
    { operation: 'profile', key: 'location', targetId: member,
      values: { city: 'C03 rollback-only location', country: 'NO', source: 'admin-test' },
      table: 'user_locations', field: 'city', targetType: 'user_location', action: 'admin_update_profile_data' },
    { operation: 'content', key: 'post', targetId: post,
      values: { body: 'C03 rollback-only edited text' },
      table: 'posts', field: 'body', targetType: 'post', action: 'admin_update_content_data' },
  ];
  const scenario = async (name, run) => {
    report.activeScenario = name;
    await db.query('savepoint scenario');
    try { await run(); }
    finally { await db.query('rollback to savepoint scenario'); await db.query('release savepoint scenario'); }
  };
  for (const op of operations) {
    const command = { key: op.key, targetId: op.targetId, values: op.values };
    await scenario(op.operation + '_successful_atomic_edit', async () => {
      const id = uuid();
      const result = await withRole(db, 'service_role', () => invoke(db, actor, op.operation, id, command));
      assert.equal(result.outcome, 'applied');
      assert.equal(result.requestId, id);
      const target = op.operation === 'master' ? result.result.id : op.targetId;
      const row = (await db.query(`select ${stage.q(op.field)} value from public.${stage.q(op.table)}
        where ${op.operation === 'profile' ? 'user_id' : 'id'}=$1`, [target])).rows;
      assert.deepEqual(row, [{ value: op.values[op.field] }]);
      check(op.operation + '_data_written', true);
      const audit = (await db.query(`select admin_id,action,target_type,target_id,metadata from public.admin_actions
        where metadata->>'requestId'=$1`, [id])).rows;
      assert.deepEqual(audit, [{ admin_id: actor, action: op.action, target_type: op.targetType, target_id: target,
        metadata: { table: op.table, fields: Object.keys(op.values).sort(), requestId: id,
          ...(op.operation === 'profile' ? { section: op.key } : {}) } }]);
      check(op.operation + '_actor_bound_audit_without_field_values', true);
      const receipt = (await db.query(`select actor_id,request_id,operation,octet_length(request_hash) hash_bytes,receipt
        from c03_data_edits.receipts where request_id=$1`, [id])).rows;
      assert.deepEqual(receipt, [{ actor_id: actor, request_id: id, operation: op.operation, hash_bytes: 32, receipt: result }]);
      check(op.operation + '_matching_receipt', true);
      const saved = await affectedState(db);
      assert.deepEqual(await withRole(db, 'service_role', () => invoke(db, actor, op.operation, id, command)), result);
      assert.deepEqual(await affectedState(db), saved);
      check(op.operation + '_same_request_no_duplicate', true);
      assert.deepEqual(await withRole(db, 'service_role', () => invoke(db, actor, op.operation, id, null)), result);
      assert.deepEqual(await affectedState(db), saved);
      check(op.operation + '_receipt_lookup_no_duplicate', true);
      await withRole(db, 'service_role', () => expectCode(db,
        () => invoke(db, actor, op.operation, id, { ...command, values: { ...op.values, [op.field]: 'Different neutral text' } }),
        'PT409', 'C03_EDIT_REPLAY_CONFLICT'));
      assert.deepEqual(await affectedState(db), saved);
      check(op.operation + '_changed_replay_rejected', true);
    });
    await scenario(op.operation + '_pending_fence', async () => {
      const id = uuid(), before = await affectedState(db);
      const result = await withRole(db, 'service_role', () => invoke(db, actor, op.operation, id, null));
      assert.equal(result.outcome, 'not_applied');
      assert.equal(result.result, null);
      assert.deepEqual(await withRole(db, 'service_role', () => invoke(db, actor, op.operation, id, command)), result);
      const after = await affectedState(db);
      for (const table of Object.keys(before).filter(name => !name.startsWith('c03_data_edits'))) assert.deepEqual(after[table], before[table]);
      assert.equal(after['c03_data_edits.receipts'].count, before['c03_data_edits.receipts'].count + 1);
      check(op.operation + '_receipt_fences_late_original', true);
    });
    for (const fault of ['audit', 'receipt']) await scenario(op.operation + '_' + fault + '_failure', async () => {
      const id = uuid();
      await db.query("select set_config('c03.rehearsal_fault',$1,true)", [id]);
      const table = fault === 'audit' ? 'public.admin_actions' : 'c03_data_edits.receipts';
      const expression = fault === 'audit' ? "new.metadata->>'requestId'" : 'new.request_id::text';
      await db.query(`create function c03_data_edits.test_fault() returns trigger language plpgsql set search_path=pg_catalog as $$
        begin if ${expression}=current_setting('c03.rehearsal_fault',true) then
          raise exception 'C03_REHEARSAL_${fault.toUpperCase()}' using errcode='P0001'; end if; return new; end; $$;
        create trigger c03_rollback_only_fault before insert on ${table} for each row execute function c03_data_edits.test_fault();`);
      const before = await affectedState(db);
      await withRole(db, 'service_role', () => expectCode(db, () => invoke(db, actor, op.operation, id, command),
        'P0001', 'C03_REHEARSAL_' + fault.toUpperCase()));
      assert.deepEqual(await affectedState(db), before);
      check(op.operation + '_' + fault + '_failure_rolls_back_all', true);
    });
    await scenario(op.operation + '_ordinary_actor_denied', async () => {
      const before = await affectedState(db);
      await withRole(db, 'service_role', () => expectCode(db, () => invoke(db, member, op.operation, uuid(), command),
        '42501', 'C03_EDIT_DENIED'));
      assert.deepEqual(await affectedState(db), before);
      check(op.operation + '_ordinary_actor_denied', true);
    });
    await scenario(op.operation + '_unlisted_field_denied', async () => {
      const before = await affectedState(db);
      await withRole(db, 'service_role', () => expectCode(db,
        () => invoke(db, actor, op.operation, uuid(), { ...command, values: { role: 'super_admin' } }), '22023', 'C03_EDIT_INVALID'));
      assert.deepEqual(await affectedState(db), before);
      check(op.operation + '_unlisted_field_denied', true);
    });
  }
  for (const role of ['anon', 'authenticated', 'service_role']) await scenario(role + '_direct_access_denied', async () => {
    await withRole(db, role, () => expectCode(db, () => db.query('select * from c03_data_edits.receipts limit 0'), '42501'));
    check(role + '_private_receipt_read_denied', true);
    if (role !== 'service_role') {
      await withRole(db, role, () => expectCode(db, () => invoke(db, actor, 'master', uuid(), null), '42501'));
      check(role + '_rpc_denied', true);
    }
  });
  await scenario('existing_category_guard', async () => {
    const before = await affectedState(db);
    await withRole(db, 'service_role', () => expectCode(db, () => invoke(db, actor, 'master', uuid(), {
      key: 'event_categories', targetId: null, values: { slug: 'c03-rollback-' + uuid(), label: '', active: false },
    }), 'P0001', 'Active master data rows require slug and label.'));
    assert.deepEqual(await affectedState(db), before);
    check('existing_category_guard_preserved', true);
  });
  await scenario('actual_enum_array_cast', async () => {
    const values = preflight.actual.columns.find(row => row.table_name === 'dating_preferences' && row.name === 'region_preferences').array_enum_values;
    assert.deepEqual((await db.query(`select to_jsonb(v.region_preferences) values from
      jsonb_populate_record(null::public.dating_preferences,$1::jsonb) v`, [JSON.stringify({ region_preferences: values })])).rows,
    [{ values }]);
    check('actual_enum_array_accepts_all_four_regions', true);
    await expectCode(db, () => db.query('select * from jsonb_populate_record(null::public.dating_preferences,$1::jsonb)',
      [JSON.stringify({ region_preferences: ['c03-invalid-region'] })]), '22P02');
    check('actual_enum_array_rejects_unknown_region', true);
  });
  delete report.activeScenario;
}

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--rehearse-rollback-only']);
  assert.equal(fs.existsSync(path.join(root, stage.base, 'rehearsal.json')), false, 'Preserve previous rehearsal');
  assert.equal(preflight.status, 'READ_ONLY_SCHEMA_PREFLIGHT_PASS');
  const packageSources = stage.sources();
  assert.deepEqual(packageSources, preflight.packageSources);
  const report = { taskId: 'C03', startedAt: new Date().toISOString(), target: TARGET, status: 'RUNNING',
    packageSources, checks: [], committed: false, realAuthTransitionTested: false, hostedEdgeOrBrowserTested: false,
    testSources: ['scripts/admin-data-edit-stage.cjs','scripts/admin-data-edit-stage-rehearsal.cjs'].map(file => ({ file,
      sha256: sha(fs.readFileSync(path.join(root, file))) })),
    preflightEvidence: { file: stage.base + '/preflight-verified.json', sha256: sha(read(stage.base + '/preflight-verified.json')) },
    limits: ['SQL roles/claims are scoped database test contexts, not real Auth login or role-transition acceptance.',
      'Three representative write paths execute against actual staging schema. Other editor configurations have schema/EXPLAIN coverage, not full staging UI coverage.',
      'All candidate DDL, neutral fixtures, test faults, edits, audit rows and receipts are inside one transaction that is always rolled back.',
      'No deployment, production operation, account creation, role/session/MFA change, frontend publication or purchase.'] };
  const check = name => report.checks.push({ name, passed: true });
  const db = connection();
  let failed = false;
  try {
    await db.connect();
    await rehearse(db, report, check);
  } catch (error) {
    failed = true;
    report.failure = { code: error instanceof assert.AssertionError ? 'ASSERTION_FAILED' : error.code || 'REHEARSAL_FAILED',
      scenario: report.activeScenario || 'preflight_or_package_check' };
  } finally {
    try { await db.query('rollback'); report.rollbackAcknowledged = true; }
    catch { failed = true; report.rollbackAcknowledged = false; }
    await db.end().catch(() => {});
  }
  if (report.before) {
    const afterDb = connection();
    try {
      await afterDb.connect();
      await afterDb.query('begin isolation level repeatable read read only');
      await stage.identify(afterDb);
      report.after = await stage.fingerprint(afterDb);
      report.sequencesAfter = await sequenceState(afterDb);
      const actual = await stage.schema(afterDb);
      assert.deepEqual(report.after, report.before);
      assert.deepEqual(report.sequencesAfter, report.sequencesBefore);
      assert.equal(actual.candidate.namespace, null);
      assert.equal(actual.candidate.rpc, null);
      check('independent_connection_full_schema_and_124_tables_unchanged');
      check('all_observed_sequences_unchanged');
      check('candidate_and_test_objects_absent_after_rollback');
      report.cleanupVerified = true;
    } catch (error) {
      failed = true; report.cleanupVerified = false;
      report.cleanupFailure = { code: error instanceof assert.AssertionError ? 'STATE_COMPARISON_FAILED' : error.code || 'CLEANUP_CHECK_FAILED' };
    } finally { await afterDb.query('rollback').catch(() => {}); await afterDb.end().catch(() => {}); }
  }
  report.status = failed ? 'REHEARSAL_REVIEW_REQUIRED' : 'STAGING_ROLLBACK_REHEARSAL_PASS';
  report.finishedAt = new Date().toISOString();
  stage.save('rehearsal', report);
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, failure: report.failure,
    rollbackAcknowledged: report.rollbackAcknowledged, cleanupVerified: report.cleanupVerified,
    protectedTables: report.before ? Object.keys(report.before.data).length : 0, committed: false }));
  if (failed) process.exitCode = 1;
}

module.exports = { verifyPackage, sequenceState };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_REHEARSAL_' + (error.code || 'FAILED'));
  process.exitCode = 1;
});
