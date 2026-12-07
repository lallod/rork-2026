const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');
const esbuild = require('esbuild');
const { scanArtifact } = require('./lib/artifact-secret-policy.cjs');
const { verifyExport } = require('./admin-pages-export.cjs');
const { writeHeaders } = require('./lib/admin-pages-headers.cjs');
const stage = require('./admin-data-edit-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const REF = 'jajzwkfwuoxkvisvznet';
const ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
const OUT = 'docs/verification/c03-data-edit-package-2026-10-22';
const PACKAGE = 'tmp/c03-data-edit-delivery-20261022';
const BASE = 'tmp/c01-operator-profile-20261021';
const PRIOR = 'docs/verification/c01-operator-profile-2026-10-21';
const COPY = `${PACKAGE}/apps/web`;
const CLI = 'C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase-go.exe';
const SLUGS = ['admin-upsert-master-data', 'admin-update-profile-data', 'admin-update-content-data'];
const UI = ['app/admin/page.tsx', 'app/admin/dataEditClient.ts', 'app/admin/useDataEdits.tsx'];
const CONFIGS = ['package.json', 'next-env.d.ts', 'tsconfig.json', 'instrumentation-client.ts', 'instrumentation.ts', 'sentry.server.config.ts', 'sentry.edge.config.ts'];
const ROOT_INPUTS = ['tsconfig.base.json', 'packages/shared/src', 'rork-2026-main/expo/app.json', 'docs/store-submission/store-metadata.json', 'supabase/candidates/c02-language-release'];
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = file => fs.readFileSync(path.join(ROOT, file));
const now = () => new Date().toISOString();
function put(file, data) {
  const full = path.resolve(ROOT, file);
  assert.ok(full.startsWith(path.join(ROOT, 'tmp') + path.sep) || full.startsWith(path.resolve(ROOT, OUT) + path.sep));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, data, { flag: 'wx' });
}
const save = (name, data) => put(`${OUT}/${name}.json`, JSON.stringify(data, null, 2) + '\n');
function inventory(directory) {
  const full = path.resolve(ROOT, directory);
  return fs.readdirSync(full, { recursive: true, withFileTypes: true }).filter(entry => {
    assert.ok(!entry.isSymbolicLink(), 'NO_SOURCE_LINKS'); return entry.isFile();
  }).map(entry => {
    const file = path.join(entry.parentPath || entry.path, entry.name), data = fs.readFileSync(file);
    return { file: path.relative(full, file).split(path.sep).join('/'), bytes: data.length, sha256: hash(data) };
  }).sort((a, b) => a.file.localeCompare(b.file));
}
function check(directory, files) {
  for (const file of files) {
    const data = bytes(`${directory}/${file.file}`);
    assert.equal(data.length, file.bytes, `SIZE_CHANGED:${file.file}`);
    assert.equal(hash(data), file.sha256, `SOURCE_CHANGED:${file.file}`);
  }
}
function cleanSource(file, data) {
  assert.ok(!/(^|\/)\.env(?:\.|$)|\.map$|\.pem$|\.key$/i.test(file), 'PRIVATE_FILE_IN_PACKAGE');
  if (/\.(?:ts|tsx|js|mjs|cjs|json|sql|toml|html|css|txt)$/.test(file)) {
    assert.deepEqual(scanArtifact(Buffer.from(data).toString('utf8'), path.extname(file), { projectRef: REF }).findings, [], `ARTIFACT_SECRET:${file}`);
  }
}
function inputs() {
  stage.sources();
  const verified = read('docs/verification/c03-data-edit-stage-2026-10-22/completion.json');
  assert.equal(verified.status, 'ACTUAL_STAGING_SCHEMA_AND_ROLLBACK_REHEARSAL_DELIVERED_NOT_ACTIVATED');
  const source = read(`${PRIOR}/package-source.json`), prior = read(`${PRIOR}/package-candidate.json`);
  assert.equal(read(`${PRIOR}/staging-delivery.json`).status, 'PASS');
  check(`${BASE}/apps/web`, source.files);
  check(`${BASE}/apps/web/.next-admin-pages`, prior.files);
  assert.equal(hash(bytes(prior.archive.file)), prior.archive.sha256);
  assert.equal(hash(bytes('apps/web/next.config.mjs')), source.rootConfigSha256);
  return { source, prior };
}
function closure(root, entry) {
  const seen = new Map(), external = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    assert.ok(file.startsWith('supabase/functions/') && !file.split('/').includes('..'));
    const data = bytes(`${root ? root + '/' : ''}${file}`);
    cleanSource(file, data); seen.set(file, { file, bytes: data.length, sha256: hash(data) });
    const parsed = ts.preProcessFile(data.toString('utf8'), true, true);
    for (const dependency of parsed.importedFiles) {
      if (dependency.fileName.startsWith('.')) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), dependency.fileName));
        assert.ok(/\.(?:ts|js|mjs)$/.test(resolved)); visit(resolved);
      } else external.add(dependency.fileName);
    }
  }
  visit(entry);
  assert.deepEqual([...external], ['https://esm.sh/@supabase/supabase-js@2']);
  return { files: [...seen.values()].sort((a, b) => a.file.localeCompare(b.file)), externalImports: [...external] };
}
function config(slug) {
  assert.ok(SLUGS.includes(slug));
  return `project_id = "${REF}"\n\n[functions.${slug}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${slug}/index.ts"\n`;
}
function frozenConfig() {
  const source = ts.createSourceFile('next.config.mjs', bytes('apps/web/next.config.mjs').toString(), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  let removed = 0;
  const transformed = ts.transform(source, [context => {
    const visit = node => {
      if (ts.isIfStatement(node) && node.getText(source).includes('adminPlanSnapshot.syncSnapshot()')) {
        assert.equal(node.parent.name?.text, undefined);
        for (const marker of ['adminLanguageSnapshot.syncSnapshot()', 'adminLanguageExport.syncExportSnapshot()', 'adminLanguageSource.syncSourceSnapshot()']) assert.ok(node.getText(source).includes(marker));
        removed++; return undefined;
      }
      return ts.visitEachChild(node, visit, context);
    };
    return tree => ts.visitNode(tree, visit);
  }]);
  assert.equal(removed, 1);
  const output = ts.createPrinter().printFile(transformed.transformed[0]); transformed.dispose();
  assert.ok(!output.includes('scripts/admin-')); return output;
}
async function prepare() {
  const { source, prior } = inputs();
  assert.ok(!fs.existsSync(path.join(ROOT, OUT, 'source.json')), 'PRESERVE_CERTIFIED_PACKAGE');
  const planned = new Map();
  const stageFile = (file, data) => planned.set(file, Buffer.from(data));
  const observed = [];
  for (const file of prior.files.filter(f => f.file === 'admin/index.html' || /^_next\/static\/chunks\/app\/admin\/page-.*\.js$/.test(f.file))) {
    const route = file.file === 'admin/index.html' ? '/admin/' : '/' + file.file;
    const response = await fetch(ORIGIN + route, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, 'PRIOR_ADMIN_HTTP');
    const digest = hash(Buffer.from(await response.arrayBuffer())); assert.equal(digest, file.sha256, 'PRIOR_ADMIN_CHANGED');
    observed.push({ route, sha256: digest });
  }
  assert.equal(observed.length, 2);
  for (const file of source.files) stageFile(`${COPY}/${file.file}`, bytes(`${BASE}/apps/web/${file.file}`));
  for (const file of CONFIGS) stageFile(`${COPY}/${file}`, bytes(`${BASE}/apps/web/${file}`));
  for (const file of ROOT_INPUTS) {
    const full = path.join(ROOT, BASE, file);
    if (fs.statSync(full).isDirectory()) for (const row of inventory(`${BASE}/${file}`)) stageFile(`${PACKAGE}/${file}/${row.file}`, bytes(`${BASE}/${file}/${row.file}`));
    else stageFile(`${PACKAGE}/${file}`, bytes(`${BASE}/${file}`));
  }
  // Apply only the already-accepted C03 sources, leaving the other frozen modules intact.
  for (const file of UI) stageFile(`${COPY}/${file}`, bytes(`apps/web/${file}`));
  stageFile(`${COPY}/next.config.mjs`, frozenConfig());
  stageFile(`${PACKAGE}/rollback/admin-previous.zip`, bytes(prior.archive.file));
  const edges = [];
  for (const slug of SLUGS) {
    const selected = closure('', `supabase/functions/${slug}/index.ts`), directory = `${PACKAGE}/edge/${slug}`;
    for (const file of selected.files) stageFile(`${directory}/${file.file}`, bytes(file.file));
    stageFile(`${directory}/supabase/config.toml`, config(slug));
    edges.push({ slug, directory, externalImports: selected.externalImports, verifyJwt: true });
  }
  for (const file of stage.packageFiles) stageFile(`${PACKAGE}/sql/${path.basename(file)}`, bytes(file));
  if (fs.existsSync(path.join(ROOT, PACKAGE))) for (const file of inventory(PACKAGE)) {
    assert.ok(planned.has(`${PACKAGE}/${file.file}`), 'UNKNOWN_PARTIAL_PACKAGE_FILE');
    assert.equal(file.sha256, hash(planned.get(`${PACKAGE}/${file.file}`)), 'CHANGED_PARTIAL_PACKAGE_FILE');
  }
  for (const [file, data] of planned) if (!fs.existsSync(path.join(ROOT, file))) put(file, data);
  const webFiles = inventory(COPY);
  const delta = webFiles.filter(file => source.files.some(old => old.file === file.file && old.sha256 !== file.sha256) || UI.includes(file.file) && !source.files.some(old => old.file === file.file)).map(file => file.file);
  assert.deepEqual(delta.sort(), [...UI].sort());
  for (const file of webFiles) cleanSource(file.file, bytes(`${COPY}/${file.file}`));
  for (const edge of edges) {
    const compiled = esbuild.buildSync({ entryPoints: [path.resolve(ROOT, edge.directory, `supabase/functions/${edge.slug}/index.ts`)], bundle: true, write: false, platform: 'neutral', format: 'esm', target: 'es2022', external: edge.externalImports, logLevel: 'silent' });
    cleanSource('compiled.js', compiled.outputFiles[0].contents);
    assert.ok(compiled.outputFiles[0].text.includes('admin_execute_data_edit'));
    assert.ok(!compiled.outputFiles[0].text.includes('.from("admin_audit_logs")'));
    Object.assign(edge, { files: inventory(edge.directory), compiledSha256: hash(compiled.outputFiles[0].contents), localImportClosureCompiled: true });
  }
  const rootFiles = inventory(PACKAGE).filter(file => !file.file.startsWith('apps/web/') && !file.file.startsWith('rollback/') && !file.file.startsWith('edge/') && !file.file.startsWith('sql/'));
  save('source', { taskId: 'C03', at: now(), status: 'MATCHED_SOURCE_PACKAGE_PREPARED_NOT_BUILT', projectRef: REF,
    package: PACKAGE, baseline: { source: `${PRIOR}/package-source.json`, deployment: `${PRIOR}/staging-delivery.json`, observed,
      previousArchiveSha256: prior.archive.sha256, unchangedWebSources: source.files.length - 1 },
    web: { directory: COPY, files: webFiles, changes: UI, snapshots: 'All four generated admin snapshots and store metadata preserved from the verified previous deployment; current PLAN remains authoritative.',
      configDerivation: 'Same verified Next/Sentry configuration with only the four root-worktree snapshot refresh calls removed as one AST block. No runtime configuration change.', rootConfigSha256: source.rootConfigSha256 },
    rootFiles, edges, sql: inventory(`${PACKAGE}/sql`),
    tooling: { node: process.version, next: require('../apps/web/node_modules/next/package.json').version, lockSha256: hash(bytes('pnpm-lock.yaml')) },
    boundaries: { deployment: false, databaseWrite: false, externalRuntimeDependency: 'Existing supabase-js@2 import preserved; local import compilation is not a Deno/platform deployment test.', unrelatedWorktreeChangesExcluded: true } });
  console.log('C03 source package prepared: three UI files, three Edge closures, three exact SQL files; previous admin archive retained.');
}
function remote() {
  const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
  for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
  const result = spawnSync(CLI, ['functions', 'list', '--project-ref', REF, '--output', 'json'], { env, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(result.error?.code || null, null, 'CLI_INVENTORY_PROCESS'); assert.equal(result.status, 0, 'CLI_INVENTORY_FAILED');
  return JSON.parse(result.stdout).map(({ slug, id, version, status, verify_jwt, ezbr_sha256, updated_at }) => ({ slug, id, version, status, verify_jwt, ezbr_sha256, updated_at })).sort((a, b) => a.slug.localeCompare(b.slug));
}
function existingPasswordOnly() {
  const { readCli } = require('./member-translation-source-stage-prepare.cjs');
  const rows = JSON.parse(readCli(CLI, ['secrets', 'list', '--project-ref', REF, '--output', 'json']));
  const flag = rows.find(row => row.name === 'ADMIN_REQUIRE_MFA');
  assert.ok(!flag || flag.value === hash('false'), 'EXISTING_PASSWORD_ONLY_GATE_NOT_CONFIRMED');
  return { flagPresent: !!flag, existingPasswordOnlyMode: true, settingChanged: false, privateValuesRecorded: false };
}
function authDelta(previous) {
  const current = bytes('supabase/functions/_shared/supabase.ts').toString();
  if (hash(previous) === hash(current)) return { byteIdentical: true };
  const tree = ts.createSourceFile('supabase.ts', previous.toString(), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const counts = { helper: 0, flag: 0, gate: 0 };
  const result = ts.transform(tree, [context => {
    const visit = node => {
      if (ts.isFunctionDeclaration(node) && node.name?.text === 'getJwtAssuranceLevel') { counts.helper++; return undefined; }
      if (ts.isVariableStatement(node) && node.declarationList.declarations.length === 1 && node.declarationList.declarations[0].name.getText(tree) === 'requireMfa') {
        assert.equal(node.declarationList.declarations[0].initializer.getText(tree), 'Deno.env.get("ADMIN_REQUIRE_MFA") === "true"'); counts.flag++; return undefined;
      }
      if (ts.isIfStatement(node) && node.expression.getText(tree) === 'isActiveRealAdmin && requireMfa && getJwtAssuranceLevel(request) !== "aal2"') { counts.gate++; return undefined; }
      return ts.visitEachChild(node, visit, context);
    };
    return source => ts.visitNode(source, visit);
  }]);
  assert.deepEqual(counts, { helper: 1, flag: 1, gate: 1 });
  const printer = ts.createPrinter();
  assert.equal(printer.printFile(result.transformed[0]), printer.printFile(ts.createSourceFile('supabase.ts', current, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)), 'UNEXPECTED_AUTH_HELPER_CHANGE');
  result.dispose();
  return { byteIdentical: false, onlyDelta: 'Previously approved password-only admin helper omits an inactive optional ADMIN_REQUIRE_MFA branch. Token validation, real active admin roles and all other helper code are unchanged.', parsedDelta: counts };
}
function backupEdge() {
  const source = read(`${OUT}/source.json`); inputs(); check(COPY, source.web.files);
  const before = remote(); assert.equal(new Set(before.map(f => f.slug)).size, before.length);
  const passwordOnly = existingPasswordOnly(), backups = [];
  for (const slug of SLUGS) {
    const identity = before.find(f => f.slug === slug);
    assert.equal(identity.status, 'ACTIVE'); assert.equal(identity.verify_jwt, true); assert.equal(identity.version, 9);
    assert.match(identity.ezbr_sha256, /^[a-f0-9]{64}$/);
    const directory = `${PACKAGE}/rollback/edge-verified/${slug}`;
    assert.ok(!fs.existsSync(path.join(ROOT, directory)), 'PRESERVE_EDGE_BACKUP');
    fs.mkdirSync(path.join(ROOT, directory), { recursive: true });
    const env = { ...process.env, NO_COLOR: '1', CI: 'true' };
    for (const key of Object.keys(env)) if (key.startsWith('SUPABASE_')) delete env[key];
    const result = spawnSync(CLI, ['functions', 'download', slug, '--project-ref', REF, '--use-api', '--workdir', path.join(ROOT, directory)], { env, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    assert.equal(result.error?.code || null, null, 'CLI_DOWNLOAD_PROCESS'); assert.equal(result.status, 0, 'CLI_DOWNLOAD_FAILED');
    const downloaded = inventory(directory);
    for (const file of downloaded) {
      assert.ok(file.file.startsWith('supabase/functions/') || ['supabase/.temp/cli-latest', 'supabase/.temp/linked-project.json'].includes(file.file), 'UNEXPECTED_DOWNLOADED_FILE');
      cleanSource(file.file, bytes(`${directory}/${file.file}`));
    }
    assert.equal(read(`${directory}/supabase/.temp/linked-project.json`).ref, REF);
    const selected = closure(directory, `supabase/functions/${slug}/index.ts`);
    const authentication = authDelta(bytes(`${directory}/supabase/functions/_shared/supabase.ts`));
    assert.equal(hash(bytes(`${directory}/supabase/functions/_shared/cors.ts`)), hash(bytes('supabase/functions/_shared/cors.ts')), 'UNCHANGED_CORS_REQUIRED');
    put(`${directory}/supabase/config.toml`, config(slug));
    backups.push({ identity, directory, files: inventory(directory).filter(f => !f.file.startsWith('supabase/.temp/')), imports: selected.externalImports, authentication,
      use: 'Prior artifacts for evidence only. They contain the pre-fix audit defect and must not be automatically restored to writable service.' });
  }
  const after = remote(); assert.deepEqual(after, before, 'REMOTE_FUNCTIONS_CHANGED_DURING_DOWNLOAD');
  assert.deepEqual(existingPasswordOnly(), passwordOnly);
  save('edge-rollback', { taskId: 'C03', at: now(), status: 'PRIOR_STAGING_EDGE_SOURCE_ARCHIVED_READ_ONLY', projectRef: REF, functions: before, backups,
    passwordOnly, deployment: false, credentialsRecorded: false, remoteFunctionsUnchanged: true,
    priorAttempt: 'CLI version/project metadata triggered a stricter source-only path check on the first download. That unverified copy is preserved separately and is not a rollback artifact.' });
  console.log('All three existing staging Edge sources archived; all remote function identities unchanged.');
}
async function build(finishOnly = false) {
  const source = read(`${OUT}/source.json`); inputs(); check(COPY, source.web.files); check(PACKAGE, source.rootFiles);
  for (const edge of source.edges) check(edge.directory, edge.files);
  check(`${PACKAGE}/sql`, source.sql);
  assert.equal(hash(bytes('pnpm-lock.yaml')), source.tooling.lockSha256);
  const nodeModules = path.join(ROOT, COPY, 'node_modules');
  if (!finishOnly) { assert.ok(!fs.existsSync(nodeModules)); fs.symlinkSync(path.join(ROOT, 'apps/web/node_modules'), nodeModules, 'junction'); }
  else assert.equal(fs.realpathSync(nodeModules), fs.realpathSync(path.join(ROOT, 'apps/web/node_modules')));
  const values = parseEnv(bytes('apps/web/.env.local').toString());
  assert.equal(values.NEXT_PUBLIC_SUPABASE_URL, `https://${REF}.supabase.co`);
  const env = {};
  for (const [key, value] of Object.entries(process.env)) if (!/SENTRY|SUPABASE|NEXT_PUBLIC|EXPO_PUBLIC|ADMIN_|APP_ENV|APP_RELEASE/i.test(key)) env[key] = value;
  Object.assign(env, { NEXT_PUBLIC_SUPABASE_URL: values.NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: values.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production', ADMIN_STATIC_EXPORT: 'true', ADMIN_NEXT_DIST_DIR: '.next-admin-pages', SENTRY_RELEASE: '69f658380854e2dad909d1345e044c22c5ed9fb8' });
  if (!finishOnly) {
    const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next', { paths: [path.join(ROOT, 'apps/web')] }), 'build'], {
      cwd: path.join(ROOT, COPY), env, windowsHide: true, encoding: 'utf8', timeout: 900000, maxBuffer: 16 * 1024 * 1024 });
    put(`${PACKAGE}/build.log`, `${result.stdout || ''}\n${result.stderr || ''}`.split(values.NEXT_PUBLIC_SUPABASE_ANON_KEY).join('[redacted]'));
    assert.equal(result.error?.code || null, null, 'BUILD_PROCESS'); assert.equal(result.status, 0, 'BUILD_FAILED');
  } else {
    const log = bytes(`${PACKAGE}/build.log`).toString();
    assert.match(log, /Compiled successfully/); assert.match(log, /Generating static pages \(11\/11\)/); assert.match(log, /Exporting \(2\/2\)/);
    assert.ok(!fs.existsSync(path.join(ROOT, OUT, 'admin-build.json')), 'PRESERVE_VERIFIED_BUILD');
  }
  check(COPY, source.web.files); check(PACKAGE, source.rootFiles);
  const directory = finishOnly ? `${PACKAGE}/admin-export-verified` : `${COPY}/.next-admin-pages`;
  const compiledInputs = inventory(`${COPY}/.next-admin-pages`).filter(file => !file.file.startsWith('admin/c05-') && !['_headers', '_redirects'].includes(file.file));
  if (finishOnly) {
    assert.ok(!fs.existsSync(path.join(ROOT, directory)), 'PRESERVE_FINAL_EXPORT');
    for (const file of compiledInputs) put(`${directory}/${file.file}`, bytes(`${COPY}/.next-admin-pages/${file.file}`));
  }
  writeHeaders(path.join(ROOT, directory), env);
  const verification = verifyExport(path.join(ROOT, directory), env);
  // Preserve closed diagnostic resources and exact route/security rules from the previous delivery.
  const prior = read(`${PRIOR}/package-candidate.json`);
  for (const file of prior.files.filter(f => f.file.startsWith('admin/c05-') || f.file === '_redirects')) put(`${directory}/${file.file}`, bytes(`${BASE}/apps/web/.next-admin-pages/${file.file}`));
  const oldHeaders = bytes(`${BASE}/apps/web/.next-admin-pages/_headers`).toString();
  const suffix = oldHeaders.slice(oldHeaders.lastIndexOf('\n/admin/*\n'));
  assert.match(suffix, /c05-worker-rejection-20261020/); assert.match(suffix, /c05-single-job-20261020/);
  fs.appendFileSync(path.join(ROOT, directory, '_headers'), suffix);
  const headerPolicy = text => text.replace(/'sha256-[A-Za-z0-9+/]{43}='/g, "'<exact-build-inline-script>'");
  assert.equal(headerPolicy(bytes(`${directory}/_headers`).toString()), headerPolicy(oldHeaders), 'HEADER_POLICY_CHANGED');
  const files = inventory(directory);
  for (const file of files) { assert.ok(!file.file.endsWith('.map') && !file.file.includes('c05-monitoring-check')); cleanSource(file.file, bytes(`${directory}/${file.file}`)); }
  const js = files.filter(f => f.file.endsWith('.js')).map(f => bytes(`${directory}/${f.file}`).toString()).join('\n');
  for (const marker of ['Save operator details', 'admin_update_operator_profile', 'kurdlove.data-edit-receipt.v1', 'C03_EDIT_UNCONFIRMED', ...SLUGS]) assert.ok(js.includes(marker), `MISSING_BUNDLE_MARKER:${marker}`);
  const { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } = require(require.resolve('@zip.js/zip.js', { paths: [path.join(ROOT, 'apps/web')] }));
  const writer = new ZipWriter(new Uint8ArrayWriter());
  for (const file of files) await writer.add(file.file, new Uint8ArrayReader(bytes(`${directory}/${file.file}`)));
  const archive = await writer.close(); put(`${PACKAGE}/admin-data-edit.zip`, archive);
  save('admin-build', { taskId: 'C03', at: now(), status: 'PASS_ISOLATED_ADMIN_BUILD_NOT_DEPLOYED', projectRef: REF,
    directory, files, verification, archive: { file: `${PACKAGE}/admin-data-edit.zip`, bytes: archive.length, sha256: hash(archive) },
    preserved: { operatorEditor: true, moderationSources: true, generatedSnapshots: true, closedDiagnostics: true, headerPoliciesAndExactRedirects: true, monitoringConfiguration: true },
    inlineScriptSecurity: 'Only exact inline-script hashes differ from the prior CSP, as required by the new rendered build. Rules, directives, counts, allowed origins and diagnostic closures are identical; freshly generated hashes were verified against the actual HTML.',
    compiledInputs, buildLogSha256: hash(bytes(`${PACKAGE}/build.log`)),
    postprocessCorrection: finishOnly ? 'The initial post-build check incorrectly required byte-identical CSP hashes across different builds. Compilation/typecheck completed; retained compiled files were rechecked in a separate export without rebuilding or relaxing policy.' : null,
    sourceMaps: false, credentialsIncluded: false, publicStagingAnonKeyOnly: true, sourceChanges: UI, deployment: false, hostedAcceptance: false });
  console.log('Isolated admin build passed. Archive, preserved security policy and three C03 source changes verified. Nothing deployed.');
}

module.exports = { ROOT, REF, ORIGIN, OUT, PACKAGE, BASE, PRIOR, COPY, SLUGS, UI, hash, read, bytes, save, put, inventory, check, inputs, closure, cleanSource, config };
if (require.main === module) {
  const mode = process.argv[2];
  (mode === 'prepare' ? prepare() : mode === 'backup-edge' ? Promise.resolve().then(backupEdge) : mode === 'build' || mode === 'finish-build' ? build(mode === 'finish-build') : Promise.reject(new Error('Expected prepare, backup-edge, build or finish-build')))
    .catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.code || error.name); process.exitCode = 1; });
}
