const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { state, objects, validateObjects, candidate } = require('./c05-operational-alert-stage.cjs');
const { assessRemote, readCli, credentialVerifier } = require('./member-translation-source-stage-prepare.cjs');
const { OUT: PACKAGE, REF, SLUG, hash } = require('./c05-operational-alert-host-build.cjs');
const { observation } = require('../supabase/candidates/c05-operational-alert/host.cjs');
const { evaluate } = require('../supabase/candidates/c05-operational-alert/evaluate.cjs');
const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const SQL = 'supabase/candidates/c05-operational-alert/observe.sql';
const FN = 'service_observe_account_deletion';
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase-go.exe';
const save = (name, value) => fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const read = name => JSON.parse(fs.readFileSync(`${OUT}/${name}`, 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));

function checkedPackage(checksFile = 'host-local-checks.json') {
  assert.ok(['host-local-checks.json', 'host-v2-local-checks.json'].includes(checksFile));
  const checks = read(checksFile);
  assert.equal(checks.status, 'PASS_LOCAL_HOST');
  for (const [file, digest] of Object.entries(checks.sourceHashes)) assert.equal(hash(fs.readFileSync(file)), digest, 'SOURCE_CHANGED');
  const manifest = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest, checks.package); assert.equal(hash(JSON.stringify(manifest.artifacts)), manifest.artifactsSha256);
  assert.equal(manifest.dispatchEnabled, false); assert.equal(manifest.verifyJwt, true);
  const actual = [];
  const walk = dir => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      assert.ok(!item.isSymbolicLink(), 'NO_PACKAGE_SYMLINKS');
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else actual.push(path.relative(PACKAGE, full).replaceAll('\\', '/'));
    }
  };
  walk(path.join(PACKAGE, 'supabase'));
  assert.deepEqual(actual.sort(), manifest.artifacts.map(x => x.file).sort());
  for (const file of manifest.artifacts) {
    const bytes = fs.readFileSync(path.join(PACKAGE, file.file));
    assert.equal(hash(bytes), file.sha256); assert.equal(bytes.length, file.bytes);
  }
  assert.match(fs.readFileSync(path.join(PACKAGE, `supabase/functions/${SLUG}/index.ts`), 'utf8'), /dispatchEnabled: false/);
  return manifest;
}

async function snapshot(db) {
  const baseline = await state(db), ledger = await objects(db);
  validateObjects(ledger, candidate(), false);
  const catalog = baseline.existingCatalog.filter(row => row.kind !== 'function');
  catalog.push((await db.query(`select 'function' kind,count(*)::int count,encode(sha256(convert_to(
    string_agg(to_jsonb(p)::text,E'\\n' order by to_jsonb(p)::text collate "C"),'UTF8')),'hex') sha256
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname !~ '^pg_' and n.nspname<>'information_schema'
      and not (n.nspname='public' and p.proname=any($1::text[]))`,
  [['c05_assert_alert_candidate_target','service_reserve_operation_alert','service_resolve_operation_alert',FN]])).rows[0]);
  baseline.existingCatalog = catalog.sort((a, b) => a.kind.localeCompare(b.kind));
  return plain({ baseline, ledger });
}
async function readerObject(db) {
  return (await db.query(`select p.proname name,pg_get_userbyid(p.proowner) owner,p.prosrc body,
    p.prosecdef definer,p.provolatile volatility,p.proconfig config,p.prorettype::regtype::text returns,
    pg_get_function_identity_arguments(p.oid) arguments,
    (select jsonb_agg(jsonb_build_object('role',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'privilege',a.privilege_type) order by a.grantee,a.privilege_type)
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee<>p.proowner) grants
    from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=$1`, [FN])).rows;
}
function validateReader(actual) {
  const body = fs.readFileSync(SQL, 'utf8').match(/as \$\$([\s\S]*?)\$\$;/)[1];
  assert.deepEqual(actual, [{ name: FN, owner: 'postgres', body, definer: true, volatility: 's',
    config: ['search_path=pg_catalog, public, pg_temp'], returns: 'jsonb', arguments: '',
    grants: [{ role: 'service_role', privilege: 'EXECUTE' }] }]);
}
async function readDatabase() {
  const db = connection();
  try {
    await db.connect(); await db.query("begin isolation level repeatable read read only;set local statement_timeout='8s'");
    return { state: await snapshot(db), reader: await readerObject(db) };
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}
function remote() {
  const all = JSON.parse(readCli(CLI, ['functions','list','--project-ref',REF,'--output','json']));
  const secrets = JSON.parse(readCli(CLI, ['secrets','list','--project-ref',REF,'--output','json']));
  return { retained: assessRemote(all.filter(row => row.slug !== SLUG), secrets), host: all.find(row => row.slug === SLUG) ?? null };
}
function approval(manifest) {
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, REF);
  assert.equal(process.env.C05_HOST_INSTALL_APPROVED, manifest.artifactsSha256);
}
async function installSql(manifest) {
  approval(manifest);
  assert.ok(!fs.existsSync(`${OUT}/host-sql-attempt.json`), 'NO_AUTO_REPEAT_SQL');
  const preflight = read('host-preflight.json');
  assert.equal(preflight.packageSha256, manifest.artifactsSha256);
  assert.deepEqual(await readDatabase(), preflight.database);
  assert.deepEqual(preflight.database.reader, []);
  save('host-sql-attempt.json', { taskId: 'C05', at: new Date().toISOString(), target: REF,
    sqlSha256: hash(fs.readFileSync(SQL)), packageSha256: manifest.artifactsSha256,
    scope: 'One staging-only service aggregate reader. Rehearsal with rollback, then single commit and independent readback. No new ledger rows or provider calls.' });
  for (const apply of [false, true]) {
    const db = connection(); let commitRequested = false, result;
    try {
      await db.connect(); await db.query("begin isolation level serializable;set local statement_timeout='8s';set local lock_timeout='3s'");
      assert.equal((await db.query('select pg_try_advisory_xact_lock(20261020,507) ok')).rows[0].ok, true);
      assert.deepEqual(await snapshot(db), preflight.database.state); assert.deepEqual(await readerObject(db), []);
      await db.query(fs.readFileSync(SQL, 'utf8')); validateReader(await readerObject(db));
      for (const role of ['anon','authenticated']) {
        await db.query(`savepoint access_check;set local role ${role};select set_config('request.jwt.claim.role','service_role',true)`);
        await assert.rejects(() => db.query(`select public.${FN}()`), { code: '42501' });
        await db.query('rollback to savepoint access_check');
      }
      await db.query("savepoint service_check;set local role service_role;select set_config('request.jwt.claim.role','service_role',true)");
      result = observation((await db.query(`select public.${FN}() value`)).rows[0].value);
      assert.notEqual(evaluate(result, new Date().toISOString()).code, 'observation_invalid');
      await db.query('rollback to savepoint service_check');
      assert.deepEqual(await snapshot(db), preflight.database.state);
      if (apply) {
        save('host-sql-commit-intent.json', { taskId: 'C05', at: new Date().toISOString(), sqlSha256: hash(fs.readFileSync(SQL)) });
        await db.query("notify pgrst,'reload schema'"); commitRequested = true; await db.query('commit');
      } else await db.query('rollback');
    } catch (error) {
      if (!commitRequested) await db.query('rollback').catch(() => {});
      save(`host-sql-${apply ? 'apply' : 'rehearsal'}-stopped.json`, {
        taskId: 'C05', at: new Date().toISOString(), commitRequested,
        status: commitRequested ? 'RECONCILE_COMMIT_READ_ONLY' : 'NO_COMMIT_REQUESTED',
        code: error.code || error.name,
      }); throw error;
    } finally { await db.end(); }
    const after = await readDatabase(); assert.deepEqual(after.state, preflight.database.state);
    if (apply) validateReader(after.reader); else assert.deepEqual(after.reader, []);
    save(`host-sql-${apply ? 'install' : 'rehearsal'}.json`, { taskId: 'C05', at: new Date().toISOString(),
      status: apply ? 'PASS_AGGREGATE_READER_INSTALLED' : 'PASS_AGGREGATE_READER_ROLLED_BACK',
      sqlSha256: hash(fs.readFileSync(SQL)), reader: after.reader, observation: result,
      preservedTables: Object.keys(after.state.baseline.tables).length, preservedLedger: true,
      preservedCatalog: after.state.baseline.existingCatalog, providerCalls: 0 });
  }
  console.log(JSON.stringify({ status: 'PASS_AGGREGATE_READER_INSTALLED', preservedTables: 116, providerCalls: 0 }));
}
async function deploy(manifest) {
  approval(manifest);
  assert.equal(read('host-sql-install.json').status, 'PASS_AGGREGATE_READER_INSTALLED');
  assert.ok(!fs.existsSync(`${OUT}/host-deploy-attempt.json`), 'NO_AUTO_REPEAT_DEPLOY');
  const before = remote(), preflight = read('host-preflight.json');
  assert.equal(before.host, null); assert.deepEqual(before, preflight.remote);
  const dbBefore = await readDatabase(); assert.deepEqual(dbBefore.state, preflight.database.state); validateReader(dbBefore.reader);
  const service = new Entry('kurdlove-supabase-service-role', REF).getPassword();
  const anon = new Entry('kurdlove-supabase-anon', REF).getPassword();
  credentialVerifier(service); credentialVerifier(anon, 'anon');
  const catalog = JSON.parse(readCli(CLI, ['projects','api-keys','--project-ref',REF,'--output','json']));
  for (const [role, key] of [['service_role',service],['anon',anon]]) {
    assert.ok(catalog.some(row => row.name === role && row.api_key === key), 'EXISTING_KEY_BINDING_CHANGED');
  }
  save('host-deploy-attempt.json', { taskId: 'C05', at: new Date().toISOString(), packageSha256: manifest.artifactsSha256,
    target: REF, dispatchEnabled: false, verifyJwt: true, credentialBindingConfirmed: true, newSecrets: [] });
  const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
  const upload = spawnSync(CLI, ['functions','deploy',SLUG,'--project-ref',REF,'--use-api','--workdir',PACKAGE],
    { env, windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
  const after = remote();
  save('host-deploy-result.json', { taskId: 'C05', at: new Date().toISOString(), exitCode: upload.status,
    stdoutSha256: hash(upload.stdout || ''), stderrSha256: hash(upload.stderr || ''), errorCode: upload.error?.code || null,
    retained: after.retained, host: after.host, packageSha256: manifest.artifactsSha256 });
  assert.equal(upload.status, 0, 'DEPLOY_REQUIRES_RECONCILIATION'); assert.ok(!upload.error);
  assert.deepEqual(after.retained, before.retained); assert.ok(after.host);
  assert.equal(after.host.verify_jwt, true); assert.equal(after.host.status, 'ACTIVE'); assert.equal(after.host.version, 1);
  const requests = [];
  for (const step of [
    { name: 'no_auth', status: 401, body: { mode: 'observe' } },
    { name: 'anon_rejected', status: 401, key: anon, body: { mode: 'observe' }, code: 'UNAUTHORIZED' },
    { name: 'invalid_input_rejected', status: 400, key: service, body: { mode: 'observe', text: 'synthetic-extra' }, code: 'INVALID_REQUEST' },
    { name: 'dispatch_disabled', status: 409, key: service, body: { mode: 'dispatch' }, code: 'DISPATCH_DISABLED' },
    { name: 'read_only_observation', status: 200, key: service, body: { mode: 'observe' } },
  ]) {
    const row = { name: step.name, at: new Date().toISOString(), expectedStatus: step.status };
    save(`host-http-${step.name}-started.json`, row);
    const result = await fetch(`https://${REF}.supabase.co/functions/v1/${SLUG}`, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json',
        ...(step.key ? { authorization: `Bearer ${step.key}`, apikey: step.key } : {}) },
      body: JSON.stringify(step.body), signal: AbortSignal.timeout(20000),
    });
    const text = await result.text(); assert.ok(text.length < 8192, 'RESPONSE_TOO_LARGE');
    const body = JSON.parse(text);
    row.httpStatus = result.status; row.body = body;
    save(`host-http-${step.name}.json`, row);
    assert.equal(result.status, step.status, `UNEXPECTED_${step.name}`);
    if (step.code) assert.equal(body.code, step.code);
    if (step.name === 'read_only_observation') {
      assert.equal(body.mode, 'observe'); assert.equal(body.dispatchEnabled, false); assert.equal(body.providerAttempts, 0);
      assert.equal(body.scheduledByThisEndpoint, false);
      assert.deepEqual(evaluate(observation(body.observation), new Date().toISOString()), body.evaluation);
      assert.notEqual(body.evaluation.code, 'observation_invalid');
    }
    requests.push(row);
  }
  const finalDb = await readDatabase(); assert.deepEqual(finalDb, dbBefore);
  const finalRemote = remote(); assert.deepEqual(finalRemote, after);
  save('host-acceptance.json', { taskId: 'C05', at: new Date().toISOString(), status: 'PASS_HOSTED_OBSERVE_ONLY',
    packageSha256: manifest.artifactsSha256, deployment: after.host, requests,
    unchangedExistingFunctions: after.retained.functions.length, unchangedSecretNames: after.retained.secretCount,
    preservedTables: Object.keys(finalDb.state.baseline.tables).length, preservedLedger: true,
    providerCalls: 0, dispatchEnabled: false, scheduleChanged: false, emailReceiptConfirmed: false,
    limits: ['Transport is packaged but dispatch-disabled, not an accepted hosted external delivery.',
      'No worker deletion/heartbeat, new schedule, new key, member input, production or mobile changes.'] });
  console.log(JSON.stringify({ status: 'PASS_HOSTED_OBSERVE_ONLY', httpChecks: requests.length,
    preservedTables: 116, providerCalls: 0, dispatchEnabled: false }));
}
async function main() {
  const manifest = checkedPackage(); assert.equal(process.argv.length, 3);
  assert.equal(readCli(CLI, ['--version']), '2.108.0', 'UNREVIEWED_CLI_VERSION');
  if (process.argv[2] === '--preflight') {
    const database = await readDatabase(), metadata = remote();
    assert.deepEqual(database.reader, []); assert.equal(metadata.host, null);
    save('host-preflight.json', { taskId: 'C05', at: new Date().toISOString(), status: 'READY_OBSERVE_ONLY_HOST',
      packageSha256: manifest.artifactsSha256, sqlSha256: hash(fs.readFileSync(SQL)),
      database, remote: metadata, providerCalls: 0 });
    console.log(JSON.stringify({ status: 'READY_OBSERVE_ONLY_HOST', functions: metadata.retained.functions.length,
      secrets: metadata.retained.secretCount, tables: Object.keys(database.state.baseline.tables).length }));
  } else if (process.argv[2] === '--install-approved-reader') await installSql(manifest);
  else if (process.argv[2] === '--deploy-approved-observer') await deploy(manifest);
  else throw new Error('Unknown mode');
}
module.exports = { checkedPackage, snapshot, readerObject, validateReader, readDatabase, remote };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name);
  process.exitCode = 1;
});
