const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const parser = require('libpg-query');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = 'docs/verification/b01-discovery-completion-2026-10-20/staging-install';
const PREVIOUS = 'docs/verification/b01-discovery-completion-2026-10-20';
const TARGET = 'jajzwkfwuoxkvisvznet';
const CULTURE = 'public_profile_culture';
const INCOMING = 'my_incoming_dating_likes';
const SOURCES = ['supabase/candidates/b01-incoming-likes/read.sql', 'supabase/candidates/b01-incoming-likes/culture-dialects.sql'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = file => JSON.parse(read(file));
const save = (name, value) => fs.writeFileSync(path.join(ROOT, OUT, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const names = values => values.map(value => value.String.sval).join('.');

function sourceBodies(sources) {
  return sources.map((source, index) => {
    const tree = parser.parseSync(source);
    assert.deepEqual(tree.stmts.map(item => Object.keys(item.stmt)),
      index === 0 ? [['CreateFunctionStmt'], ['GrantStmt'], ['GrantStmt']] : [['CreateFunctionStmt']]);
    const definition = tree.stmts[0].stmt.CreateFunctionStmt;
    assert.equal(names(definition.funcname), `public.${index === 0 ? INCOMING : CULTURE}`);
    return definition.options.map(item => item.DefElem).find(option => option.defname === 'as').arg.List.items[0].String.sval;
  });
}

async function functions(db) {
  return (await db.query(`select n.nspname schema_name,p.proname name,p.oid::regprocedure::text signature,
    to_jsonb(p) fields,pg_get_functiondef(p.oid) definition from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','c01_integration_assurance','c03_moderation','auth','storage')
      and p.prokind in ('f','p') order by p.oid`)).rows;
}

function validateFunctions(before, after, bodies) {
  const added = after.filter(row => row.schema_name === 'public' && row.name === INCOMING);
  assert.equal(before.filter(row => row.schema_name === 'public' && row.name === INCOMING).length, 0);
  assert.equal(added.length, 1);
  assert.equal(added[0].fields.prosrc, bodies[0]);
  assert.equal(added[0].fields.prosecdef, true);
  assert.equal(added[0].fields.provolatile, 's');
  assert.deepEqual(added[0].fields.proconfig, ['search_path=public, pg_temp']);
  const remaining = after.filter(row => row !== added[0]);
  const expected = structuredClone(before);
  let count = 0;
  for (const row of expected) {
    if (row.schema_name !== 'public' || row.name !== CULTURE) continue;
    const changed = remaining.find(item => item.fields.oid === row.fields.oid);
    assert.ok(changed);
    row.fields.prosrc = bodies[1];
    row.definition = changed.definition;
    count++;
  }
  assert.equal(count, 1);
  assert.deepEqual(remaining, expected, 'Only the existing culture body may change; preserve owner, ACL and all other functions');
}

async function catalog(db) {
  const rows = (await db.query(`select kind,identity,value from (
    select 'relation' kind,c.oid::text identity,jsonb_build_object('namespace',n.nspname,'name',c.relname,
      'kind',c.relkind,'owner',c.relowner,'acl',c.relacl,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity) value
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','c01_integration_assurance','c03_moderation','auth','storage')
    union all select 'policy',p.oid::text,to_jsonb(p) from pg_policy p
      join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','c01_integration_assurance','c03_moderation','auth','storage')
    union all select 'trigger',t.oid::text,to_jsonb(t) from pg_trigger t
      join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','c01_integration_assurance','c03_moderation','auth','storage')
    union all select 'default_acl',oid::text,to_jsonb(d) from pg_default_acl d
    ) q order by kind,identity`)).rows;
  return { count: rows.length, sha256: sha(JSON.stringify(rows)) };
}

async function negativeChecks(db) {
  const permissions = (await db.query(`select p.oid::regprocedure::text signature,
    has_function_privilege('anon',p.oid,'execute') anon_execute,
    has_function_privilege('authenticated',p.oid,'execute') member_execute,
    exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0) public_grant
    from pg_proc p where p.oid=any($1::regprocedure[]) order by 1`,
  [['public.my_incoming_dating_likes(timestamptz,uuid)', 'public.public_profile_culture(uuid[])']])).rows;
  assert.equal(permissions.length, 2);
  for (const row of permissions) {
    assert.equal(row.anon_execute, false); assert.equal(row.member_execute, true); assert.equal(row.public_grant, false);
  }
  const acl = (await db.query(`select coalesce(r.rolname,'PUBLIC') role,a.privilege_type privilege,a.is_grantable
    from pg_proc p cross join lateral aclexplode(p.proacl) a left join pg_roles r on r.oid=a.grantee
    where p.oid='public.my_incoming_dating_likes(timestamptz,uuid)'::regprocedure order by 1,2`)).rows;
  assert.ok(acl.every(row => ['postgres', 'authenticated', 'service_role'].includes(row.role)));
  assert.equal((await db.query('select auth.uid() is null no_subject')).rows[0].no_subject, true);
  const rejected = [];
  for (const role of ['anon', 'authenticated']) {
    await db.query('savepoint negative_read');
    try {
      await db.query(`set local role ${role}`);
      await db.query('select * from public.my_incoming_dating_likes()');
      assert.fail('Unauthenticated caller must not receive incoming likes');
    } catch (error) {
      assert.equal(error.code, '42501');
      rejected.push({ role, code: error.code, subject: null });
    } finally {
      await db.query('rollback to savepoint negative_read');
      await db.query('release savepoint negative_read');
    }
  }
  return { permissions, acl, rejected, memberRowsReturned: 0, simulatedMemberClaims: false };
}

async function inspectInstalled() {
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET, environment: 'staging' }]);
    const result = { functions: await functions(db), catalog: await catalog(db), checks: await negativeChecks(db) };
    await db.query('rollback');
    return result;
  } finally { await db.end(); }
}

async function main(mode) {
  assert.ok(['--self-test', '--rehearse', '--apply-approved-staging'].includes(mode));
  assert.equal(process.argv.length, 3);
  await parser.loadModule();
  if (mode === '--self-test') {
    const bodies = sourceBodies(SOURCES.map(read));
    const before = [
      { schema_name: 'public', name: CULTURE, definition: 'old', fields: { oid: 1, prosrc: 'old', proacl: ['member'], proowner: 10 } },
      { schema_name: 'public', name: 'unchanged', definition: 'other', fields: { oid: 2, prosrc: 'other' } },
    ];
    const after = structuredClone(before);
    after[0].fields.prosrc = bodies[1]; after[0].definition = 'new';
    after.push({ schema_name: 'public', name: INCOMING, definition: 'incoming', fields: {
      oid: 3, prosrc: bodies[0], prosecdef: true, provolatile: 's', proconfig: ['search_path=public, pg_temp'],
    } });
    validateFunctions(before, after, bodies);
    const mutations = [
      rows => { rows[0].fields.proacl = ['PUBLIC']; },
      rows => { rows[0].fields.proowner = 99; },
      rows => { rows[0].fields.prosrc += 'changed'; },
      rows => { rows[1].fields.prosrc = 'changed'; },
      rows => { rows[2].fields.prosrc = 'changed'; },
      rows => { rows[2].fields.prosecdef = false; },
      rows => { rows[2].fields.provolatile = 'v'; },
      rows => { rows[2].fields.proconfig = ['search_path=public']; },
      rows => rows.push(structuredClone(rows[2])),
      rows => rows.pop(),
    ];
    for (const mutate of mutations) {
      const changed = structuredClone(after); mutate(changed);
      assert.throws(() => validateFunctions(before, changed, bodies));
    }
    console.log(JSON.stringify({ status: 'PASS_LOCAL_INSTALL_GUARDS', checks: mutations.length + 1, network: false }));
    return;
  }
  fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
  const apply = mode === '--apply-approved-staging', name = apply ? 'apply' : 'rehearsal';
  assert.ok(!fs.existsSync(path.join(ROOT, OUT, `${name}-started.json`)), 'Do not repeat an attempted installation');
  const prior = json(`${PREVIOUS}/anonymous-access-followup.json`);
  const local = json(`${PREVIOUS}/culture-dialects-check-v2.json`);
  assert.equal(prior.ok, true); assert.equal(local.ok, true);
  const sources = SOURCES.map(file => ({ file, text: read(file), sha256: sha(read(file)) }));
  for (const source of sources) assert.equal(source.sha256, prior.sources.find(item => item.file === source.file).sha256);
  const bodies = sourceBodies(sources.map(source => source.text));
  const scriptSha256 = sha(fs.readFileSync(__filename));
  const rehearsal = apply ? json(`${OUT}/rehearsal.json`) : null;
  if (apply) {
    assert.equal(rehearsal.status, 'PASS_REHEARSED_AND_ROLLED_BACK');
    assert.equal(rehearsal.scriptSha256, scriptSha256);
  }
  const beforeData = await snapshot();
  const db = connection();
  let committed = false, commitRequested = false, beforeFunctions, afterFunctions, beforeCatalog, checks;
  try {
    await db.connect();
    await db.query('begin isolation level serializable');
    await db.query("set local statement_timeout='15s'; set local lock_timeout='3s'; set local idle_in_transaction_session_timeout='60s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET, environment: 'staging' }]);
    assert.equal((await db.query('select pg_try_advisory_xact_lock(20261020,101) locked')).rows[0].locked, true);
    beforeFunctions = await functions(db);
    beforeCatalog = await catalog(db);
    assert.equal(beforeFunctions.some(row => row.schema_name === 'public' && row.name === INCOMING), false);
    const culture = beforeFunctions.find(row => row.schema_name === 'public' && row.name === CULTURE);
    const observed = json(`${PREVIOUS}/staging-preflight-v2.json`).helpers.find(row => row.signature === 'public_profile_culture(uuid[])');
    assert.equal(culture.definition, observed.definition, 'Staging baseline changed');
    if (apply) {
      assert.equal(sha(JSON.stringify(beforeFunctions)), rehearsal.beforeFunctionsSha256);
      assert.deepEqual(beforeCatalog, rehearsal.catalog);
      assert.deepEqual(beforeData, rehearsal.beforeData);
    } else {
      fs.writeFileSync(path.join(ROOT, OUT, 'rollback.sql'),
        `-- Generated from the observed pre-install staging definition. Do not run after unrelated changes.\nbegin;\n`
        + culture.definition + ';\ndrop function public.my_incoming_dating_likes(timestamptz,uuid);\ncommit;\n',
        { flag: 'wx' });
    }
    save(`${name}-started.json`, { at: new Date().toISOString(), taskIds: ['A01', 'B01'], projectRef: TARGET,
      mode, scriptSha256, sources: sources.map(({ file, sha256 }) => ({ file, sha256 })),
      beforeData, beforeFunctionsSha256: sha(JSON.stringify(beforeFunctions)), catalog: beforeCatalog,
      approval: 'Owner continuation after explicit next-step description: staging-only incoming likes and dialect projection, then ordinary-member acceptance.',
      rollbackSha256: sha(read(`${OUT}/rollback.sql`)), uncertainty: 'Never automatically repeat after commit intent; inspect first.' });
    for (const source of sources) await db.query(source.text);
    afterFunctions = await functions(db);
    validateFunctions(beforeFunctions, afterFunctions, bodies);
    assert.deepEqual(await catalog(db), beforeCatalog);
    checks = await negativeChecks(db);
    if (apply) {
      save('commit-intent.json', { at: new Date().toISOString(), scriptSha256,
        expectedFunctionsSha256: sha(JSON.stringify(afterFunctions)), catalog: beforeCatalog, checks });
      await db.query("notify pgrst, 'reload schema'");
      commitRequested = true;
      await db.query('commit');
      committed = true;
    } else await db.query('rollback');
  } catch (error) {
    if (!commitRequested) await db.query('rollback').catch(() => {});
    save(`${name}-stopped.json`, { at: new Date().toISOString(), committed, commitRequested,
      status: commitRequested ? 'READ_ONLY_RECONCILIATION_REQUIRED' : 'ROLLED_BACK_NO_COMMIT',
      code: error.code || error.name, message: error.message.split('\n')[0].slice(0, 220) });
    throw error;
  } finally { await db.end(); }
  const afterData = await snapshot();
  const expectedData = structuredClone(beforeData);
  if (apply) expectedData.schema = afterData.schema;
  assert.deepEqual(afterData, expectedData, 'Unexpected table, admin, MFA, storage or schedule change');
  let installed;
  if (apply) {
    installed = await inspectInstalled();
    assert.deepEqual(installed.functions, afterFunctions);
    assert.deepEqual(installed.catalog, beforeCatalog);
  } else {
    const check = connection();
    try {
      await check.connect();
      await check.query('begin read only');
      assert.deepEqual(await functions(check), beforeFunctions);
      assert.deepEqual(await catalog(check), beforeCatalog);
      await check.query('rollback');
    } finally { await check.end(); }
  }
  save(`${name}.json`, { at: new Date().toISOString(), taskIds: ['A01', 'B01'], projectRef: TARGET,
    status: apply ? 'PASS_SCOPED_STAGING_INSTALLATION' : 'PASS_REHEARSED_AND_ROLLED_BACK',
    committed, scriptSha256, beforeData, afterData, catalog: beforeCatalog,
    beforeFunctionsSha256: sha(JSON.stringify(beforeFunctions)), afterFunctionsSha256: sha(JSON.stringify(afterFunctions)),
    sources: sources.map(({ file, sha256 }) => ({ file, sha256 })), checks,
    installedDefinitions: apply ? afterFunctions.filter(row => row.schema_name === 'public' && [CULTURE, INCOMING].includes(row.name)) : [],
    independentVerification: true, tablesPreserved: Object.keys(beforeData.tables).length,
    limits: ['No member rows were changed or returned; no member identity or Auth session was injected.',
      'Existing administrator, MFA, table privileges, RLS, triggers, schedules and other functions are unchanged.',
      'Real two-member flows, preference persistence, integrated mobile and physical acceptance remain open.',
      'No web/native/production deployment, purchase or translation-provider activation.'] });
  console.log(JSON.stringify({ status: apply ? 'PASS_SCOPED_STAGING_INSTALLATION' : 'PASS_REHEARSED_AND_ROLLED_BACK',
    committed, tablesPreserved: Object.keys(beforeData.tables).length, negativeChecks: checks.rejected.length }));
}

module.exports = { sourceBodies, validateFunctions };
if (require.main === module) main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
