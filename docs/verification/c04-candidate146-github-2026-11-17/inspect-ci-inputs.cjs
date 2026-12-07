const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const expo = path.join(root, 'rork-2026-main/expo');
const yaml = require(require.resolve('yaml', { paths: [expo] }));
const shell = require(require.resolve('shell-quote', { paths: [expo] }));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const relative = absolute => path.relative(root, absolute).replaceAll('\\', '/');
const directory = file => path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
function resolved(base, file) {
  const absolute = path.resolve(root, base, file);
  assert.ok(absolute.startsWith(root + path.sep), 'Input must remain in the workspace');
  return relative(absolute);
}
function read(file) {
  assert.ok(file === '.env.example' || !/(^|\/)(?:\.env(?:\.|$)|node_modules\/|\.git\/|tmp\/|\.next[^/]*\/|\.wrangler\/)/.test(file), 'Private/generated input excluded');
  const absolute = path.resolve(root, file);
  const real = fs.realpathSync(absolute);
  assert.ok(real.startsWith(root + path.sep));
  assert.ok(fs.statSync(real).isFile());
  return fs.readFileSync(real);
}
function metadata(file) { const data = read(file); return { file, bytes: data.length, sha256: sha(data) }; }
const json = file => JSON.parse(read(file));
const manifestFiles = ['package.json', 'apps/mobile/package.json', 'apps/api/package.json',
  'apps/web/package.json', 'sites/synthetic-photo-pool-host/package.json',
  'packages/shared/package.json', 'rork-2026-main/expo/package.json'];
const packages = manifestFiles.map(file => ({ file, cwd: directory(file), ...json(file) }));
const byName = new Map(packages.map(item => [item.name, item]));
const byDirectory = new Map(packages.map(item => [item.cwd, item]));
const commands = new Map();
const direct = new Map();
const unknownCommands = [];
const toolCommands = [];
const missing = [];
function addDirect(file, reason, execute) {
  const row = direct.get(file) || { file, reasons: [], executesInCi: false };
  row.executesInCi ||= execute;
  if (!row.reasons.includes(reason)) row.reasons.push(reason);
  direct.set(file, row);
}
function segments(command) {
  const groups = [[]];
  for (const token of shell.parse(command, key => '${' + key + '}')) {
    if (typeof token === 'object' && ['&&', '||', ';'].includes(token.op)) groups.push([]);
    else groups.at(-1).push(token);
  }
  return groups.filter(group => group.length);
}
function visitScript(pkg, name, reason) {
  assert.ok(pkg && typeof pkg.scripts?.[name] === 'string', 'Unknown package command: ' + name);
  const id = pkg.file + ':' + name;
  if (commands.has(id)) return;
  commands.set(id, { id, packageFile: pkg.file, name, command: pkg.scripts[name], reason });
  for (const hook of ['pre' + name, name, 'post' + name]) {
    if (!pkg.scripts[hook]) continue;
    if (hook !== name) visitScript(pkg, hook, id);
    else inspectCommand(pkg.scripts[hook], pkg.cwd, id, true);
  }
}
function inspectCommand(command, cwd, reason, execute) {
  for (let tokens of segments(command)) {
    if (tokens.some(token => typeof token !== 'string')) {
      if (execute) unknownCommands.push({ reason, command, issue: 'Unsupported shell operator' });
      continue;
    }
    while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0] || '')) tokens = tokens.slice(1);
    const [bin, ...args] = tokens;
    if (bin === 'cd') { cwd = resolved(cwd, args[0]); continue; }
    if (bin === 'node') {
      const file = args.find(arg => !arg.startsWith('-'));
      if (file && /\.(?:cjs|mjs|js)$/.test(file)) addDirect(resolved(cwd, file), reason, execute);
      else if (execute) unknownCommands.push({ reason, command, issue: 'Unresolved node entry point' });
      continue;
    }
    if (execute && (bin === 'pnpm' || bin === 'npm')) {
      let pkg = byDirectory.get(cwd);
      let rest = args;
      if (rest[0] === '--filter') { pkg = byName.get(rest[1]); rest = rest.slice(2); }
      const name = rest[0] === 'run' ? rest[1] : rest[0];
      if (pkg?.scripts?.[name]) { visitScript(pkg, name, reason); continue; }
      if (['ci', 'install'].includes(name)) {
        const installPackages = bin === 'pnpm' ? packages.filter(item => item.cwd !== 'rork-2026-main/expo') : [pkg];
        for (const item of installPackages) for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
          if (item?.scripts?.[hook]) visitScript(item, hook, reason);
        }
      }
    }
    const psFile = args.findIndex(arg => arg.toLowerCase() === '-file');
    if (psFile >= 0 && args[psFile + 1]) addDirect(resolved(cwd, args[psFile + 1]), reason, execute);
    if (execute) toolCommands.push({ reason, cwd, tokens });
  }
}

if (process.argv.includes('--self-test')) {
  assert.deepEqual(segments('node "scripts/space name.cjs" && node scripts/other.cjs'),
    [['node', 'scripts/space name.cjs'], ['node', 'scripts/other.cjs']]);
  assert.throws(() => resolved('', '../outside'), /workspace/);
  assert.throws(() => read('.env'), /excluded/);
  assert.throws(() => read('tmp/private.json'), /excluded/);
  inspectCommand('cd rork-2026-main/expo && node --test scripts/sample.cjs', '', 'fixture', false);
  assert.ok(direct.has('rork-2026-main/expo/scripts/sample.cjs'));
  assert.equal(direct.get('rork-2026-main/expo/scripts/sample.cjs').executesInCi, false);
  inspectCommand('CI=true node scripts/sample.cjs', '', 'fixture', true);
  assert.equal(direct.get('scripts/sample.cjs').executesInCi, true);
  assert.equal(commands.size, 0);
  console.log(JSON.stringify({ result: 'PASS_SELECTOR_ASSERTIONS', assertions: 8, projectCommandsExecuted: 0 }));
  process.exit(0);
}

const workflowFile = '.github/workflows/ci.yml';
const workflow = yaml.parse(read(workflowFile).toString('utf8'));
const job = workflow.jobs['active-release'];
assert.ok(job && Array.isArray(job.steps));
for (const step of job.steps) if (step.run) inspectCommand(step.run, step['working-directory'] || '', 'ci:' + step.name, true);
// The existing package integrity gate also requires nonexecuted script paths to exist.
for (const pkg of packages) for (const [name, command] of Object.entries(pkg.scripts || {})) {
  inspectCommand(command, pkg.cwd, pkg.file + ':' + name, false);
}

const dependencies = new Map();
const externalModules = new Set();
const dynamicImports = [];
const excludedReferences = [];
function visitFile(file, reason, execute) {
  if (/(^|\/)(?:\.env(?:\.|$)|node_modules\/|\.git\/|tmp\/|\.next[^/]*\/|\.wrangler\/)/.test(file)) {
    excludedReferences.push({ file, reason, contentRead: false,
      disposition: file.includes('/node_modules/') ? 'Installed dependency, supplied by lockfile install' : 'Private or generated input; not selected' });
    return;
  }
  const existing = dependencies.get(file);
  if (existing) {
    if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
    if (!execute || existing.parsedForLocalImports) return;
  }
  if (!fs.existsSync(path.join(root, file))) { missing.push({ file, reason }); return; }
  const row = existing || { ...metadata(file), reasons: [reason] };
  dependencies.set(file, row);
  if (!execute || !/\.[cm]?[jt]sx?$/.test(file)) return;
  row.parsedForLocalImports = true;
  const source = ts.createSourceFile(file, read(file).toString('utf8'), ts.ScriptTarget.Latest, true);
  function importLiteral(value) {
    if (!value.startsWith('.')) { externalModules.add(value); return; }
    const target = resolved(directory(file), value);
    if (target.includes('/node_modules/')) {
      excludedReferences.push({ file: target, reason: file, contentRead: false,
        disposition: 'Installed dependency resolved by Node package metadata after lockfile install; not a missing repository source' });
      return;
    }
    const found = [target, target + '.cjs', target + '.js', target + '.mjs', target + '.ts',
      target + '.tsx', target + '.json', target + '/index.js', target + '/index.ts']
      .find(name => fs.existsSync(path.join(root, name)) && fs.statSync(path.join(root, name)).isFile());
    if (found) visitFile(found, file, true);
    else missing.push({ file: target, reason: file });
  }
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      importLiteral(node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
         (ts.isIdentifier(node.expression) && node.expression.text === 'require') ||
         (ts.isPropertyAccessExpression(node.expression) && node.expression.getText(source) === 'require.resolve'))) {
      if (node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) importLiteral(node.arguments[0].text);
      else dynamicImports.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        expression: node.getText(source).slice(0, 240), disposition: 'Not executed or inferred by this static selector' });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
for (const row of direct.values()) visitFile(row.file, row.reasons.join('; '), row.executesInCi);
for (const file of manifestFiles.concat([workflowFile, 'pnpm-workspace.yaml', 'pnpm-lock.yaml'])) visitFile(file, 'declared-ci-configuration', false);
for (const file of Object.values(packages[0].pnpm?.patchedDependencies || {})) visitFile(file, 'declared-pnpm-install-patch', false);

// Three dynamic local imports were inspected at their named call sites; never execute them.
const fixedImports = new Map([
  ['scripts/onboarding-location-check.cjs', ['services/city-lookup/worker.mjs', "import(pathToFileURL(path.resolve('services/city-lookup/worker.mjs')))"]],
  ['scripts/google-native-plugin-check.cjs', ['rork-2026-main/expo/plugins/withGoogleNativeSignIn.cjs', "require(path.join(app, 'plugins/withGoogleNativeSignIn.cjs'))"]],
  ['scripts/admin-password-recovery-integrity-check.cjs', ['apps/web/lib/admin-password-recovery.mjs', 'import(pathToFileURL(modulePath).href)']],
]);
for (const entry of dynamicImports) {
  const fixed = fixedImports.get(entry.file);
  if (fixed && fixed[1] === entry.expression) {
    entry.disposition = 'Reviewed named local source import';
    entry.resolvedFile = fixed[0];
    visitFile(fixed[0], entry.file, true);
  } else if (entry.expression.startsWith('require(require.resolve(')) {
    entry.disposition = 'Installed external module; literal inner require.resolve is recorded in externalModules';
  } else if (['scripts/forge-security-patch-check.cjs', 'scripts/braces-security-patch-check.cjs',
    'scripts/cache-security-patch-check.cjs'].includes(entry.file)) {
    entry.disposition = /require\((original|candidate|path.resolve\((before|after)\))\)/.test(entry.expression)
      ? 'Manual comparison branch, not selected by the current CI --installed command'
      : 'Installed dependency consumer or its child process; supplied by the frozen npm/pnpm install and reviewed patch files';
  }
}

const plan = read('PLAN.md').toString('utf8');
const planLinks = new Map();
for (const match of plan.matchAll(/!?\[[^\]\r\n]*\]\((<[^>]+>|[^)\r\n]+)\)/g)) {
  const value = match[1].replace(/^<|>$/g, '');
  if (/^(?:https?:|mailto:|data:|codex:|#)/i.test(value)) continue;
  const file = resolved('', value.split('#')[0]);
  if (!planLinks.has(file)) planLinks.set(file, { file, exists: fs.existsSync(path.join(root, file)),
    disposition: 'Local plan-evidence existence dependency only; content not selected for upload or read' });
}
const prior = json('docs/verification/c04-candidate146-github-2026-11-17/selected-build-inputs.json');
const alreadySelected = new Set(prior.files.map(row => row.file));
const files = [...dependencies.values()].sort((a, b) => a.file.localeCompare(b.file, 'en'));
const newInputs = files.filter(row => !alreadySelected.has(row.file));
const report = {
  format: 'kurdlove.c04-ci-input-graph.v1', recordedAt: new Date().toISOString(), taskIds: ['C04'],
  result: missing.length || unknownCommands.length ? 'STATIC_GRAPH_HAS_UNRESOLVED_INPUTS' : 'NAMED_CI_SCRIPT_GRAPH_RECONCILED_NOT_SUBMISSION_READY',
  workflow: metadata(workflowFile), packageManifests: manifestFiles.map(metadata),
  counts: { packageScripts: packages.reduce((n, pkg) => n + Object.keys(pkg.scripts || {}).length, 0),
    reachedPackageCommands: commands.size, directScriptFiles: direct.size,
    executedDirectScriptFiles: [...direct.values()].filter(row => row.executesInCi).length,
    namedScriptAndConfigurationFiles: files.length, additionalToPriorSelection: newInputs.length,
    planEvidenceExistenceDependencies: planLinks.size, missingFiles: missing.length,
    unresolvedShellCommands: unknownCommands.length, dynamicImports: dynamicImports.length,
    excludedReferences: excludedReferences.length,
    unclassifiedDynamicImports: dynamicImports.filter(row => row.disposition.startsWith('Not executed')).length },
  commands: [...commands.values()], directScriptFiles: [...direct.values()], files,
  additionalFileNames: newInputs.map(row => row.file), toolCommands,
  externalModules: [...externalModules].sort(), dynamicImports, excludedReferences, missing, unknownCommands,
  planEvidenceDependencies: [...planLinks.values()],
  environment: {
    job: 'active-release', backendUrl: job.env.EXPO_PUBLIC_SUPABASE_URL,
    adminBackendUrl: job.env.NEXT_PUBLIC_SUPABASE_URL,
    authRedirect: job.env.EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL,
    qaMode: job.env.EXPO_PUBLIC_LAUNCH_QA_MODE, payments: job.env.EXPO_PUBLIC_PAYMENTS_ENABLED,
    secretNames: [...new Set(Object.values(job.env).flatMap(value =>
      [...String(value).matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1])))],
    secretValuesRead: false, matchesAndroid146StagingEnvironment: false,
    meaning: 'Existing production-oriented CI configuration, not authorized to run against staging or production in this step.',
  },
  limits: [
    'Only literal package commands and local imports were traversed. No command, test, install hook or imported project code was executed.',
    'Filesystem-generated paths, child-process argument construction and dynamic imports are not a proven complete runtime input closure.',
    'Plan-linked evidence is required for the existing CI existence check, but private operational evidence must not be uploaded by treating this as a git-add list.',
    'The selected Android app is unchanged; no native or previously completed product test is repeated.',
  ],
  boundaries: { noNetwork: true, noGitWrites: true, noSecrets: true, noCiRun: true,
    noBuildOrInstall: true, noBackendWrites: true, noProductionOrPublication: true,
    finalCandidateApproved: false, completeCommitList: false },
};
report.supersedes = 'ci-inputs.json: preliminary path resolver treated installed package directories as missing repository files; no application defect was reproduced.';
const out = path.join(__dirname, 'ci-inputs-reviewed.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ result: report.result, counts: report.counts,
  missing, unknownCommands, dynamicImports, excludedReferences, environment: report.environment }, null, 2));
