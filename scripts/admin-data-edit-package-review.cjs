const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');
const esbuild = require('esbuild');
const p = require('./admin-data-edit-package.cjs');
const stage = require('./admin-data-edit-stage.cjs');
const { ROOT, OUT, PACKAGE, REF, SLUGS, COPY, BASE, PRIOR, bytes, hash, read, put, save, check, inventory, config, cleanSource } = p;

async function recovery() {
  const source = read(`${OUT}/source.json`), prior = read(`${OUT}/edge-rollback.json`);
  assert.ok(!fs.existsSync(path.join(ROOT, OUT, 'recovery-hold.json')), 'PRESERVE_VERIFIED_HOLD');
  assert.equal(prior.passwordOnly.existingPasswordOnlyMode, true);
  const packages = [], checks = [];
  const holdFile = (file, data) => {
    if (fs.existsSync(path.join(ROOT, file))) assert.equal(hash(bytes(file)), hash(data), 'CHANGED_PARTIAL_HOLD');
    else put(file, data);
  };
  for (const edge of source.edges) {
    check(edge.directory, edge.files);
    const directory = `${PACKAGE}/hold/${edge.slug}`;
    for (const file of ['supabase/functions/_shared/supabase.ts', 'supabase/functions/_shared/cors.ts']) holdFile(`${directory}/${file}`, bytes(`${edge.directory}/${file}`));
    const entry = `supabase/functions/${edge.slug}/index.ts`;
    holdFile(`${directory}/${entry}`, [
      'import { requireActiveAdmin } from "../_shared/supabase.ts";',
      'import { jsonResponse, optionsResponse } from "../_shared/cors.ts";',
      '',
      '// Recovery hold: authenticate normally, but do not execute or resolve any write.',
      'Deno.serve(async (request: Request) => {',
      '  if (request.method === "OPTIONS") return optionsResponse();',
      '  if (request.method !== "POST") return jsonResponse({ code: "C03_EDIT_INVALID", message: "C03_EDIT_INVALID" }, { status: 405 });',
      '  const auth = await requireActiveAdmin(request);',
      '  if (auth.error) return jsonResponse({ code: "C03_EDIT_DENIED", message: "C03_EDIT_DENIED" }, { status: auth.error.status });',
      '  return jsonResponse({ code: "C03_EDIT_UNCONFIRMED", message: "C03_EDIT_UNCONFIRMED" }, { status: 503 });',
      '});', '',
    ].join('\n'));
    holdFile(`${directory}/supabase/config.toml`, config(edge.slug));
    const selected = p.closure(directory, entry);
    assert.deepEqual(inventory(directory).map(file => file.file).sort(), [...selected.files.map(file => file.file), 'supabase/config.toml'].sort());
    const compiled = esbuild.buildSync({ entryPoints: [path.resolve(ROOT, directory, entry)], bundle: true, write: false, platform: 'neutral', format: 'esm', target: 'es2022', external: selected.externalImports, logLevel: 'silent' });
    cleanSource('hold.js', compiled.outputFiles[0].contents);
    assert.ok(!compiled.outputFiles[0].text.includes('admin_execute_data_edit'));
    const test = await esbuild.build({ entryPoints: [path.resolve(ROOT, directory, entry)], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'es2022', logLevel: 'silent',
      plugins: [{ name: 'isolated-auth-outcome', setup(build) {
        build.onLoad({ filter: /[/\\]_shared[/\\]supabase\.ts$/ }, () => ({ contents: 'export async function requireActiveAdmin() { globalThis.authCalls++; return globalThis.authOutcome; }', loader: 'js' }));
      } }] });
    let handle;
    const context = vm.createContext({ Response, Request, Headers, authCalls: 0, authOutcome: null, Deno: { serve: fn => { handle = fn; } } });
    vm.runInContext(test.outputFiles[0].text, context, { timeout: 5000 });
    for (const [name, method, outcome, expected, expectedCalls, body] of [
      ['preflight', 'OPTIONS', null, 200, 0, null],
      ['method', 'GET', null, 405, 0, null],
      ['unauthenticated', 'POST', { error: { status: 401 } }, 401, 1, '{}'],
      ['member', 'POST', { error: { status: 403 } }, 403, 1, '{}'],
      ['admin-execute-hold', 'POST', { error: null }, 503, 1, '{"phase":"execute"}'],
      ['admin-receipt-hold', 'POST', { error: null }, 503, 1, '{"phase":"receipt"}'],
    ]) {
      context.authOutcome = outcome; context.authCalls = 0;
      const response = await handle(new Request('https://fixture.invalid/' + edge.slug, { method, ...(body ? { body } : {}) }));
      assert.equal(response.status, expected, `${edge.slug}:${name}:HTTP_STATUS`); assert.equal(context.authCalls, expectedCalls, `${edge.slug}:${name}:AUTH_CALLS`);
      if (expected === 503) assert.equal((await response.json()).code, 'C03_EDIT_UNCONFIRMED');
      checks.push({ slug: edge.slug, name, passed: true, status: expected });
    }
    packages.push({ slug: edge.slug, directory, files: inventory(directory), compiledSha256: hash(compiled.outputFiles[0].contents), verifyJwt: true });
  }
  save('recovery-hold', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_LOCAL_FAIL_CLOSED_RECOVERY_PACKAGE', projectRef: REF,
    packages, checks, deployment: false, checkerCorrection: 'Initial preflight assertion expected 204; the unchanged existing optionsResponse helper intentionally returns 200. The check now preserves that existing contract; no product code change.',
    authTestBoundary: 'Local transport check injects only the authentication result. Real Auth is not simulated as hosted acceptance; the unchanged previously tested active-admin helper is included in each actual hold package.',
    procedure: [
      'Do not activate with an unavailable existing-admin acceptance session or incomplete matched artifacts.',
      'Activation order is additive SQL, all three reviewed Edge endpoints, then the matched frontend. Maintain a no-edit window until bounded hosted acceptance finishes.',
      'A partial failure must not expose the old unlogged write path. Publish these authenticated fail-closed holds only to the three affected staging endpoints and verify exact source readback and JWT settings.',
      'Keep the current frontend and its unresolved-operation journal while held. Do not mark an unresolved operation failed or retry it with a new identifier.',
      'Retain the SQL namespace, audit records and actor-bound receipts. Do not drop them, reset accounts or weaken security to undo an application deployment.',
      'Recover forward with the matched handlers, then resolve each pending receipt. The earlier admin zip is retained but is not a substitute for receipt reconciliation.',
      'Downloaded previous Edge sources are evidence only because they contain the known audit defect; never restore them automatically as a writable fallback.',
    ], noAccountMfaProductionOrPaymentChange: true });
  console.log('18/18 local recovery checks passed; all three standby endpoints fail closed and retain existing authentication. Nothing activated.');
}

async function archiveCheck(archive, files) {
  const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
  const zip = await JSZip.loadAsync(bytes(archive));
  const names = Object.values(zip.files).filter(row => !row.dir).map(row => row.name).sort();
  assert.deepEqual(names, files.map(row => row.file).sort());
  for (const file of files) {
    assert.ok(!file.file.startsWith('/') && !file.file.split('/').includes('..'));
    const data = await zip.file(file.file).async('nodebuffer'); assert.equal(data.length, file.bytes); assert.equal(hash(data), file.sha256);
  }
  return files.length;
}
async function complete() {
  p.inputs();
  const source = read(`${OUT}/source.json`), build = read(`${OUT}/admin-build.json`);
  const prior = read(`${OUT}/edge-rollback.json`), hold = read(`${OUT}/recovery-hold.json`);
  const old = read(`${PRIOR}/package-candidate.json`);
  assert.equal(build.status, 'PASS_ISOLATED_ADMIN_BUILD_NOT_DEPLOYED'); assert.equal(hold.checks.length, 18);
  assert.ok(hold.checks.every(row => row.passed));
  check(COPY, source.web.files); check(PACKAGE, source.rootFiles); check(`${PACKAGE}/sql`, source.sql); check(build.directory, build.files);
  for (const record of [...source.edges, ...prior.backups, ...hold.packages]) check(record.directory, record.files);
  assert.deepEqual(source.edges.map(row => row.slug), SLUGS);
  assert.deepEqual(prior.backups.map(row => row.identity.slug), SLUGS);
  assert.deepEqual(hold.packages.map(row => row.slug), SLUGS);
  for (const row of stage.sources()) assert.equal(source.sql.find(file => file.file === path.basename(row.file)).sha256, row.sha256);
  assert.equal(hash(bytes(build.archive.file)), build.archive.sha256);
  assert.equal(hash(bytes(`${PACKAGE}/rollback/admin-previous.zip`)), old.archive.sha256);
  const candidateFiles = await archiveCheck(build.archive.file, build.files);
  const previousFiles = await archiveCheck(`${PACKAGE}/rollback/admin-previous.zip`, old.files);
  const observed = [];
  for (const before of source.baseline.observed) {
    const response = await fetch(p.ORIGIN + before.route, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200); assert.equal(hash(Buffer.from(await response.arrayBuffer())), before.sha256);
    observed.push(before);
  }
  const files = ['source.json', 'admin-build.json', 'edge-rollback.json', 'recovery-hold.json'].map(name => ({ file: `${OUT}/${name}`, sha256: hash(bytes(`${OUT}/${name}`)) }));
  save('completion', { schemaVersion: 1, taskId: 'C03', at: new Date().toISOString(), status: 'MATCHED_C03_PACKAGE_AND_FAIL_CLOSED_RECOVERY_VERIFIED_NOT_ACTIVATED',
    projectRef: REF, origin: p.ORIGIN, package: PACKAGE, evidence: files,
    candidate: { sqlFiles: 3, acceptedProductSourcesUnchanged: true, edgeHandlers: 3, adminChangedSources: p.UI, unchangedPriorWebSources: 103,
      adminArchive: build.archive, archiveFilesReadBack: candidateFiles, inheritedGeneratedSnapshots: true,
      priorAdminArchiveReadBack: previousFiles, priorEdgeVersions: prior.backups.map(row => ({ slug: row.identity.slug, version: row.identity.version, sha256: row.identity.ezbr_sha256 })),
      fixedSnapshotBoundary: 'Frozen generated language/plan snapshots and metadata are deliberately retained from the previous admin delivery. This preparation does not refresh their content; PLAN.md holds the current task status.',
      authBoundary: 'All three deployed JWT gates remain enabled. The source-only helper difference removes the already-inactive optional MFA branch under the existing approved password-only policy. Runtime flag absence was checked, no setting was changed.',
      monitoringAndSecurityRulesPreserved: true, sourceMaps: false, secretScan: 'PASS: candidate source and all exported text files; known secret-token patterns and wrong project JWTs rejected.',
      compileBoundary: 'All local Edge imports compile. The existing external supabase-js@2 URL is retained, not executed or certified as a hosted Deno build in this step.' },
    recovery: { localChecks: 18, failed: 0, noWritableLegacyFallback: true, sqlAndReceiptsRetained: true, providerOrAccountMfaChange: false },
    unchanged: { observedAdminResources: observed, edgeFunctionIdentities: prior.functions.length, production: true, memberApp: true, lockfile: true, soleAdmin: true },
    previousEvidenceReused: ['docs/verification/rea-admin-edit-2026-10-22/completion.json', 'docs/verification/c03-data-edit-stage-2026-10-22/completion.json'],
    priorAcceptanceNotRerun: ['298 isolated database/client checks', '9 browser checks', '45 actual staging rollback checks', '52 moderation and 10 operator regressions'],
    remainingWithinC03: ['Matched staged activation and downloaded source identity confirmation, then bounded authenticated admin edit/audit/receipt acceptance. No partial rollout.',
      'Valid existing-admin session remains unavailable. Do not repeat the rejected password attempt, create another admin or relax access.',
      'Separate real Auth role-transition acceptance still needs the previously recorded isolated surface or owner decision.'],
    deploymentPerformed: false, databaseChanged: false, adminLoginRetried: false, newAccount: false, payment: false, commitOrPush: false, milestoneM1Achieved: false,
    toolBoundary: 'Initial restricted-process EPERM was resolved through the execution permission boundary, not by changing application security. An initial CLI metadata-path check was corrected; its unverified download is not used as an artifact.',
    authority: 'Verification evidence and bounded recovery procedure only. PLAN.md remains the sole task queue.' });
  console.log(`Matched C03 package verified: ${candidateFiles} new and ${previousFiles} previous archive files, three Edge backups, 18 recovery checks. Not activated.`);
}

function reviewInventory(accept) {
  const acceptanceFile = path.join(ROOT, 'docs/i18n/current-inventory-acceptance.json');
  const previous = JSON.parse(fs.readFileSync(acceptanceFile, 'utf8'));
  const oldBase = stage.base + '/inventory', newBase = OUT + '/inventory';
  assert.equal(previous.evidence, stage.base + '/inventory-review.json');
  const inspection = read(newBase + '/inspection.json');
  const normalized = value => hash(value.replaceAll('\r\n', '\n'));
  const unzip = (base, name) => zlib.gunzipSync(bytes(base + '/' + name + '.gz')).toString('utf8');
  for (const old of previous.files) {
    const current = inspection.files.find(row => row.name === old.name);
    assert.equal(normalized(unzip(oldBase, old.name)), old.currentSha256);
    assert.equal(current.previousAcceptedSha256, old.currentSha256); assert.equal(current.historicalSha256, old.historicalSha256);
    assert.equal(normalized(unzip(newBase, old.name)), current.currentSha256);
    assert.equal(normalized(bytes('docs/i18n/' + old.name).toString()), old.historicalSha256);
  }
  const counts = base => {
    const map = new Map();
    for (const row of parse(unzip(base, 'translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })) {
      const key = JSON.stringify([row.file, row.source_text, row.kind, row.disposition, row.reason]); map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  };
  const before = counts(oldBase), after = counts(newBase);
  const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const delta = (after.get(key) || 0) - (before.get(key) || 0); if (!delta) return [];
    const [file, sourceText, kind, disposition, reason] = JSON.parse(key); return [{ file, sourceText, kind, disposition, reason, delta }];
  });
  assert.ok(changes.length > 0 && changes.every(row => row.file === 'apps/web/app/admin/launch-status.generated.json'));
  const app = inspection.files.find(row => row.name === 'translation-worklist-user-app.csv'); assert.equal(app.currentSha256, app.previousAcceptedSha256);
  if (!accept) save('inventory-review', { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02', 'C02', 'C03'], previousEvidence: previous.evidence,
    previousSnapshot: oldBase + '/', currentSnapshot: newBase + '/', changes, approved: false, historicalCsvsPreserved: true,
    purpose: 'Only the generated plan status changed in the worktree. No member UI/translation change or new language quality acceptance. The inactive frozen admin delivery keeps its previous generated snapshots.' });
  else {
    const report = read(OUT + '/inventory-review.json'); assert.equal(report.approved, true); assert.deepEqual(report.changes, changes);
    const next = { ...previous, date: '2026-10-22', evidence: OUT + '/inventory-review.json', files: inspection.files.map(({ name, historicalSha256, currentSha256 }) => ({ name, historicalSha256, currentSha256 })) };
    const temporary = acceptanceFile + '.c03-package.tmp';
    try { fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' }); fs.renameSync(temporary, acceptanceFile); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, differenceRows: changes.length, changedFile: 'apps/web/app/admin/launch-status.generated.json' }));
}
const action = process.argv[2];
(action === 'recovery' ? recovery() : action === 'complete' ? complete() : action === 'inventory' || action === 'accept-inventory'
  ? Promise.resolve().then(() => reviewInventory(action === 'accept-inventory')) : Promise.reject(new Error('Unknown review action')))
  .catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name); process.exitCode = 1; });
