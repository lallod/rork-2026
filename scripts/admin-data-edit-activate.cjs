const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const pkg = require('./admin-data-edit-package.cjs');
const stage = require('./admin-data-edit-stage.cjs');
const { verifyPackage, sequenceState } = require('./admin-data-edit-stage-rehearsal.cjs');
const { connection } = require('./integration-assurance-stage.cjs');

const OUT = 'docs/verification/c03-data-edit-activation-2026-10-22';
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase-go.exe';
const at = () => new Date().toISOString();
const read = pkg.read;
function save(name, value) {
  fs.mkdirSync(path.join(pkg.ROOT, OUT), { recursive: true });
  fs.writeFileSync(path.join(pkg.ROOT, OUT, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
function absent(name) {
  assert.equal(fs.existsSync(path.join(pkg.ROOT, OUT, name + '.json')), false, 'RECONCILE_PREVIOUS_ATTEMPT');
}
function cli(args) {
  const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
  const result = spawnSync(CLI, args, { cwd: pkg.ROOT, env, windowsHide: true, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(result.error?.code || null, null, 'CLI_PROCESS_FAILURE');
  assert.equal(result.status, 0, 'CLI_COMMAND_FAILED');
  return result.stdout;
}
function remote() {
  return JSON.parse(cli(['functions', 'list', '--project-ref', pkg.REF, '--output', 'json']))
    .map(({ slug, id, version, status, verify_jwt, ezbr_sha256, updated_at }) => ({ slug, id, version, status, verify_jwt, ezbr_sha256, updated_at }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}
function passwordOnly() {
  const rows = JSON.parse(cli(['secrets', 'list', '--project-ref', pkg.REF, '--output', 'json']));
  const flag = rows.find(row => row.name === 'ADMIN_REQUIRE_MFA');
  assert.ok(!flag || flag.value === pkg.hash('false'), 'PASSWORD_ONLY_PREREQUISITE_CHANGED');
  return { names: rows.map(row => row.name).sort(), flagPresent: !!flag, settingChanged: false };
}
function exactPackage() {
  const completion = read(pkg.OUT + '/completion.json');
  assert.equal(completion.status, 'MATCHED_C03_PACKAGE_AND_FAIL_CLOSED_RECOVERY_VERIFIED_NOT_ACTIVATED');
  for (const item of completion.evidence) assert.equal(pkg.hash(pkg.bytes(item.file)), item.sha256, 'PACKAGE_EVIDENCE_CHANGED');
  const source = read(pkg.OUT + '/source.json');
  pkg.check(pkg.COPY, source.web.files);
  pkg.check(pkg.PACKAGE + '/sql', source.sql);
  for (const edge of source.edges) pkg.check(edge.directory, edge.files);
  const build = read(pkg.OUT + '/admin-build.json');
  pkg.check(build.directory, build.files);
  const recovery = read(pkg.OUT + '/recovery-hold.json');
  assert.equal(recovery.projectRef, pkg.REF);
  assert.deepEqual(recovery.packages.map(item => item.slug).sort(), [...pkg.SLUGS].sort());
  for (const hold of recovery.packages) {
    pkg.check(hold.directory, hold.files);
    assert.equal(hold.verifyJwt, true);
  }
  assert.equal(pkg.hash(pkg.bytes(completion.candidate.adminArchive.file)), completion.candidate.adminArchive.sha256);
  stage.sources();
  return { source, build, completion };
}
function unchangedData(before, after) {
  for (const [table, value] of Object.entries(before.data)) assert.deepEqual(after.data[table], value, 'EXISTING_DATA_CHANGED:' + table);
  assert.deepEqual(after.admins, before.admins, 'ADMIN_CHANGED');
}
async function preflight() {
  absent('preflight');
  const { source, completion } = exactPackage();
  const functions = remote(), secrets = passwordOnly();
  assert.deepEqual(functions, read(pkg.OUT + '/edge-rollback.json').functions, 'REMOTE_EDGE_DRIFT');
  for (const prior of completion.unchanged.observedAdminResources) {
    const response = await fetch(pkg.ORIGIN + prior.route, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    assert.equal(pkg.hash(Buffer.from(await response.arrayBuffer())), prior.sha256, 'PRIOR_FRONTEND_DRIFT');
  }
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await stage.identify(db);
    const actual = await stage.schema(db);
    assert.equal(actual.candidate.namespace, null);
    assert.equal(actual.candidate.rpc, null);
    const sanitized = { ...actual, triggers: actual.triggers.map(({ body, function_definition, ...row }) => ({ ...row, bodySha256: pkg.hash(body), definitionSha256: pkg.hash(function_definition) })) };
    assert.deepEqual(sanitized, read(stage.base + '/preflight-verified.json').actual, 'REVIEWED_SCHEMA_DRIFT');
    const before = await stage.fingerprint(db);
    assert.equal(before.admins.count, 1);
    const session = (await db.query(`select count(*)::int sessions, max(s.created_at) newest_session
      from auth.sessions s join auth.users u on u.id=s.user_id join public.profiles p on p.user_id=u.id
      where lower(u.email)='kurdish.designer@gmail.com' and p.role='super_admin' and p.status='active'
      and p.deleted_at is null and (s.not_after is null or s.not_after>now())`)).rows[0];
    assert.ok(session.sessions > 0 && Date.now() - new Date(session.newest_session).getTime() < 30 * 60000, 'RECENT_EXISTING_ADMIN_SESSION_REQUIRED');
    save('preflight', { taskId: 'C03', at: at(), status: 'PASS', projectRef: pkg.REF, origin: pkg.ORIGIN,
      adminUiObservation: 'Existing KurdLove Admin / Super Admin dashboard reached through the ordinary Sign In button using browser autofill. No password read, copied, changed or saved by the agent.',
      cloudflareUiObservation: 'Existing kurdlove-admin-staging project and Create deployment control available on the approved hosting account.',
      session, sourceEvidence: pkg.OUT + '/completion.json', sql: source.sql, functions, secrets, before,
      newAccount: false, productionChanged: false, previousAcceptanceRerun: false });
    console.log('C03 activation preflight passed; existing admin session and exact frozen package confirmed.');
  } finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
}
async function install() {
  const retry = fs.existsSync(path.join(pkg.ROOT, OUT, 'database-attempt.json'));
  const attemptName = retry ? 'database-reviewed-retry' : 'database-attempt';
  absent(attemptName);
  if (retry) {
    const reconciliation = read(OUT + '/database-rollback-reconciled.json');
    assert.equal(reconciliation.status, 'PASS');
    assert.ok(Date.now() - Date.parse(reconciliation.at) < 10 * 60000);
  }
  const { source } = exactPackage(), pre = read(OUT + '/preflight.json');
  assert.equal(pre.status, 'PASS');
  assert.ok(Date.now() - Date.parse(pre.at) < 30 * 60000, 'PREFLIGHT_EXPIRED');
  assert.deepEqual(remote(), pre.functions);
  assert.deepEqual(passwordOnly(), pre.secrets);
  const db = connection(); let attemptedCommit = false, before, sequences, verification;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read write');
    await db.query("set local lock_timeout='3s';set local statement_timeout='30s';set local idle_in_transaction_session_timeout='60s'");
    await stage.identify(db);
    await db.query("select pg_advisory_xact_lock(hashtextextended('c03-staging-data-edit-activation',0))");
    assert.equal((await stage.schema(db)).candidate.namespace, null, 'CANDIDATE_ALREADY_PRESENT');
    before = await stage.fingerprint(db); sequences = await sequenceState(db);
    assert.deepEqual(before.schema, pre.before.schema, 'SCHEMA_CHANGED_BEFORE_INSTALL');
    assert.equal(before.admins.count, 1);
    const order = ['storage.sql', 'catalog.sql', 'operations.sql'];
    assert.deepEqual(source.sql.map(file => file.file).sort(), [...order].sort());
    save(attemptName, { taskId: 'C03', at: at(), status: 'STARTED', before, sequences, sql: source.sql, order, projectRef: pkg.REF });
    for (const file of order) await db.query(pkg.bytes(pkg.PACKAGE + '/sql/' + file).toString());
    verification = await verifyPackage(db);
    assert.deepEqual(verification.existingSchema, before.schema, 'EXISTING_SCHEMA_CHANGED');
    unchangedData(before, await stage.fingerprint(db));
    assert.equal((await db.query('select count(*)::int n from c03_data_edits.receipts')).rows[0].n, 0);
    assert.deepEqual(await sequenceState(db), sequences);
    await db.query("notify pgrst, 'reload schema'");
    attemptedCommit = true; await db.query('commit');
  } catch (error) {
    await db.query('rollback').catch(() => {});
    save(retry ? 'database-retry-failure' : 'database-failure', { taskId: 'C03', at: at(), status: 'REVIEW_REQUIRED', attemptedCommit,
      code: error.code || 'ASSERTION_OR_CONNECTION_FAILED', doNotRetryAutomatically: true });
    throw error;
  } finally { await db.end().catch(() => {}); }
  const independent = connection();
  try {
    await independent.connect(); await independent.query('begin isolation level repeatable read read only');
    await stage.identify(independent);
    const checked = await verifyPackage(independent);
    assert.deepEqual(checked, verification);
    unchangedData(before, await stage.fingerprint(independent));
    assert.deepEqual(await sequenceState(independent), sequences);
    save('database-installed', { taskId: 'C03', at: at(), status: 'PASS', projectRef: pkg.REF, sql: source.sql,
      functions: checked.functions, permissions: checked.permissions, existingSchemaPreserved: true,
      protectedTablesPreserved: Object.keys(before.data).length, sequencesPreserved: true, soleAdminPreserved: true,
      independentConnectionVerified: true, receipts: 0, productionChanged: false });
    console.log('C03 SQL installed atomically and independently verified; existing schema/data preserved.');
  } finally { await independent.query('rollback').catch(() => {}); await independent.end().catch(() => {}); }
}
async function reconcileRollback() {
  absent('database-rollback-reconciled'); exactPackage();
  const failure = read(OUT + '/database-failure.json');
  const attempt = read(OUT + '/database-attempt.json');
  assert.equal(failure.attemptedCommit, false);
  assert.equal(failure.code, '3F000');
  assert.deepEqual(remote(), read(OUT + '/preflight.json').functions);
  const db = connection();
  try {
    await db.connect(); await db.query('begin isolation level repeatable read read only');
    await stage.identify(db);
    const actual = await stage.schema(db);
    assert.equal(actual.candidate.namespace, null); assert.equal(actual.candidate.rpc, null);
    assert.deepEqual(await stage.fingerprint(db), attempt.before);
    assert.deepEqual(await sequenceState(db), attempt.sequences);
    save('database-rollback-reconciled', { taskId: 'C03', at: at(), status: 'PASS',
      cause: 'Runner consumed alphabetical manifest order instead of storage, catalog, operations. First catalog statement addressed the not-yet-created namespace.',
      correction: 'Explicit dependency order in activation runner only; frozen SQL and product sources unchanged.',
      candidateAbsent: true, fullFingerprintUnchanged: true, sequencesUnchanged: true, edgeUnchanged: true });
    console.log('Failed attempt independently reconciled: no candidate or data/schema/sequence/Edge changes.');
  } finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
}
function deploy(slug, directory) {
  assert.ok(pkg.SLUGS.includes(slug));
  assert.equal(pkg.bytes(directory + '/supabase/config.toml').toString(), pkg.config(slug));
  cli(['functions', 'deploy', slug, '--project-ref', pkg.REF, '--use-api', '--workdir', path.join(pkg.ROOT, directory)]);
}
function unaffected(before, after) {
  assert.deepEqual(after.filter(row => !pkg.SLUGS.includes(row.slug)), before.filter(row => !pkg.SLUGS.includes(row.slug)), 'OTHER_EDGE_CHANGED');
  assert.equal(after.length, before.length);
}
async function edges() {
  absent('edge-attempt');
  const { source } = exactPackage(), pre = read(OUT + '/preflight.json');
  assert.equal(read(OUT + '/database-installed.json').status, 'PASS');
  assert.deepEqual(remote(), pre.functions);
  save('edge-attempt', { taskId: 'C03', at: at(), status: 'STARTED', projectRef: pkg.REF, slugs: pkg.SLUGS });
  const completed = [];
  try {
    for (const edge of source.edges) {
      deploy(edge.slug, edge.directory); completed.push(edge.slug);
      console.log('Deployed staging handler: ' + edge.slug);
    }
    const deployed = remote(); unaffected(pre.functions, deployed);
    const downloaded = [];
    for (const edge of source.edges) {
      const previous = pre.functions.find(row => row.slug === edge.slug), current = deployed.find(row => row.slug === edge.slug);
      assert.equal(current.id, previous.id); assert.equal(current.status, 'ACTIVE'); assert.equal(current.verify_jwt, true);
      assert.ok(current.version > previous.version);
      const directory = pkg.PACKAGE + '/activated-readback/' + edge.slug;
      assert.equal(fs.existsSync(path.join(pkg.ROOT, directory)), false);
      fs.mkdirSync(path.join(pkg.ROOT, directory), { recursive: true });
      cli(['functions', 'download', edge.slug, '--project-ref', pkg.REF, '--use-api', '--workdir', path.join(pkg.ROOT, directory)]);
      const actual = pkg.closure(directory, 'supabase/functions/' + edge.slug + '/index.ts');
      assert.deepEqual(actual.files, edge.files.filter(row => row.file.startsWith('supabase/functions/')));
      assert.deepEqual(actual.externalImports, edge.externalImports);
      downloaded.push({ slug: edge.slug, directory, files: actual.files, identity: current });
    }
    assert.deepEqual(remote(), deployed); assert.deepEqual(passwordOnly(), pre.secrets);
    save('edge-installed', { taskId: 'C03', at: at(), status: 'PASS', projectRef: pkg.REF,
      functions: deployed, downloaded, unaffectedFunctions: deployed.length - pkg.SLUGS.length,
      existingJwtGatesPreserved: true, secretNamesUnchanged: true, productionChanged: false });
    console.log('All three staging Edge sources downloaded and matched; other functions and JWT gates preserved.');
  } catch (error) {
    const holds = [];
    for (const slug of pkg.SLUGS) {
      try { deploy(slug, pkg.PACKAGE + '/hold/' + slug); holds.push({ slug, installed: true }); }
      catch { holds.push({ slug, installed: false }); }
    }
    save('edge-failure', { taskId: 'C03', at: at(), status: 'HOLD_RECONCILIATION_REQUIRED', completed, holds,
      code: error.code || 'DEPLOY_OR_READBACK_FAILURE', sqlAndReceiptsRetained: true, noWritableLegacyRestore: true,
      doNotRetryAutomatically: true });
    throw error;
  }
}
async function delivery() {
  absent('frontend-delivery');
  const { build } = exactPackage();
  assert.equal(read(OUT + '/edge-installed.json').status, 'PASS');
  const files = build.files.filter(row => row.file === 'admin/index.html' || row.file.startsWith('_next/static/'));
  const observed = [];
  for (const file of files) {
    const route = file.file === 'admin/index.html' ? '/admin/' : '/' + file.file;
    const response = await fetch(pkg.ORIGIN + route, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, 'DELIVERY_HTTP:' + route);
    assert.equal(pkg.hash(Buffer.from(await response.arrayBuffer())), file.sha256, 'DELIVERY_BYTES:' + route);
    if (route === '/admin/') {
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.match(response.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    }
    observed.push({ route, sha256: file.sha256 });
  }
  save('frontend-delivery', { taskId: 'C03', at: at(), status: 'PASS', origin: pkg.ORIGIN,
    observed, matchedFiles: observed.length, authenticatedUiAcceptance: false, productionChanged: false });
  console.log('Hosted admin HTML and ' + (observed.length - 1) + ' static files match the frozen candidate.');
}
async function complete() {
  absent('completion'); const frozen = exactPackage();
  const sql = read(OUT + '/database-installed.json'), edge = read(OUT + '/edge-installed.json');
  const web = read(OUT + '/frontend-delivery.json'), ui = read(OUT + '/ui-verified.json');
  const cleanup = read(OUT + '/ui-cleanup-verified.json'), browser = read(OUT + '/browser-observations.json');
  for (const report of [sql,edge,web,ui,cleanup]) assert.equal(report.status,'PASS');
  assert.equal(ui.cases.length,3); assert.equal(cleanup.retainedReceipts,3);
  assert.equal(fs.existsSync(path.join(pkg.ROOT,pkg.PACKAGE,'ui-fixture-local.json')),false);
  const evidence = pkg.inventory(OUT).filter(row=>row.file.endsWith('.json'))
    .map(row=>({...row,file:OUT+'/'+row.file}));
  save('completion',{taskId:'C03',at:at(),status:'MATCHED_STAGING_ACTIVATION_AND_THREE_HOSTED_UI_EDITS_VERIFIED',
    projectRef:pkg.REF,origin:pkg.ORIGIN,hosting:browser.hosting,
    candidate:{package:pkg.OUT+'/completion.json',adminArchive:frozen.completion.candidate.adminArchive,
      sql:sql.sql,functions:edge.functions.filter(row=>pkg.SLUGS.includes(row.slug))},
    results:{atomicSqlAndIndependentReadback:true,existingTablesPreservedAtInstall:sql.protectedTablesPreserved,
      edgeSourceReadbacks:edge.downloaded.length,otherEdgeFunctionsUnchanged:edge.unaffectedFunctions,
      hostedAdminFilesMatched:web.matchedFiles,ordinaryAuthenticatedUiEdits:ui.cases,
      allOriginalMemberDataRestored:true,fixturesRemoved:true,retainedAuditRows:3,retainedReceipts:3,
      soleAdminAndProviderMfaPreserved:true},
    runnerCorrection:{firstAttempt:'database-failure.json',rollbackProof:'database-rollback-reconciled.json',
      cause:'Alphabetical manifest used instead of dependency order; fixed only in activation runner.',
      firstAttemptCommitted:false,productFilesChanged:false},
    evidence,
    limits:['Three representative hosted UI paths, not every field in all 28 configurations.',
      'Previously delivered 298 isolated, nine browser and 45 rolled-back staging checks retained, not rerun.',
      'Actual transition from previously authorized Auth role to denied role remains a separate C03 remainder requiring a suitable isolated Auth surface or a precise owner decision; the sole administrator was not altered.',
      'No native/physical, network interruption or image-cache acceptance is inferred.',
      'Frozen generated language/plan snapshots in the deployed package retain their prior identity; PLAN.md is the current authoritative status.'],
    productionChanged:false,mobileAppPublished:false,credentialsChanged:false,newAdministrator:false,
    committedOrPushed:false,milestoneAchieved:false});
  console.log('C03 activation and hosted UI acceptance evidence completed; separate role transition and M1 remain open.');
}
async function main() {
  assert.equal(process.argv.length, 3);
  const modes = { preflight, install, edges, delivery, complete, 'reconcile-rollback': reconcileRollback };
  assert.ok(Object.hasOwn(modes, process.argv[2]));
  await modes[process.argv[2]]();
}
module.exports = { OUT, exactPackage, save, read, remote, passwordOnly, unchangedData };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_ACTIVATION_' + (error.code || 'FAILED'));
  process.exitCode = 1;
});
