'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/b06-braces-candidate-20261014');
const evidence = path.join(root, 'docs/verification/b06-braces-candidate-2026-10-14');
const commit = 'd44b9b1ee12e7804d4232d5a47a4a0c61d2fbefe';
const base = 'e53730e6f935498326c72d768889ac194eedc0e0';
const sourceFiles = ['lib/compile.js', 'lib/constants.js', 'lib/expand.js', 'lib/parse.js', 'lib/stringify.js'];
const installed = path.join(root, 'rork-2026-main/expo/node_modules/braces');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fingerprint = file => hash(fs.readFileSync(file));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
function json(name, data) {
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'KurdLove-dependency-review' } });
  assert(response.ok, `${response.status}: ${url}`);
  return Buffer.from(await response.arrayBuffer());
}
async function prepare(resume = false) {
  assert(resume || !fs.existsSync(work), 'Do not overwrite candidate evidence');
  fs.mkdirSync(work, { recursive: true });
  const protectedPaths = ['package.json', 'pnpm-lock.yaml', 'rork-2026-main/expo/package.json',
    'rork-2026-main/expo/package-lock.json', 'docs/plan-lock.json', 'rork-2026-main/expo/.env',
    'rork-2026-main/expo/eas.json', 'tmp/b01-auth-app-20261014.apk', 'tmp/b01-auth-web-test-20261014.zip',
    'patches/node-forge@1.4.0.patch', 'rork-2026-main/expo/patches/node-forge+1.4.0.patch',
    'rork-2026-main/expo/build-support/verify-forge-patch.cjs'];
  if (!resume) json('protected-before.json', protectedPaths.map(file => ({ path: file, sha256: fingerprint(path.join(root, file)) })));
  if (resume) for (const item of JSON.parse(fs.readFileSync(path.join(evidence, 'protected-before.json')))) {
    assert.equal(fingerprint(path.join(root, item.path)), item.sha256, item.path);
  }
  for (const file of resume ? [] : protectedPaths.slice(0, 4)) {
    const target = path.join(work, 'before', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target, fs.constants.COPYFILE_EXCL);
  }
  for (const variant of resume ? [] : ['baseline', 'candidate']) fs.cpSync(installed, path.join(work, variant), { recursive: true, force: false, errorOnExist: true });
  const assets = [];
  const raw = 'https://raw.githubusercontent.com/micromatch/braces/';
  // Only the pinned security delta is applied, never unrelated master changes.
  const changed = JSON.parse((await get(`https://api.github.com/repos/micromatch/braces/commits/${commit}`)).toString());
  const diff = require('../tmp/b06-forge-candidate-20261014/runner/node_modules/diff');
  let patch = '';
  for (const file of sourceFiles) {
    const old = await get(`${raw}${base}/${file}`);
    const bytes = await get(`${raw}${commit}/${file}`);
    const change = changed.files.find(item => item.filename === file);
    assert(change?.patch && change.status === 'modified', file);
    const delta = `--- a/${file}\n+++ b/${file}\n${change.patch}\n`;
    assert.equal(diff.applyPatch(old.toString(), delta), bytes.toString(), `Pinned delta: ${file}`);
    const original = fs.readFileSync(path.join(work, 'baseline', file), 'utf8').replaceAll('\r\n', '\n');
    const patched = diff.applyPatch(original, delta);
    assert.notEqual(patched, false, `Security hunks must apply exactly: ${file}`);
    patch += `diff --git a/${file} b/${file}\n` + diff.createTwoFilesPatch(`a/${file}`, `b/${file}`, original, patched).replace(/^=+\n/, '');
    fs.writeFileSync(path.join(work, 'candidate', file), patched);
    assets.push({ path: file, url: `${raw}${commit}/${file}`, upstreamSha256: hash(bytes), baseSha256: hash(old),
      originalSha256: hash(original), patchedSha256: hash(patched), unrelatedMasterChangesExcluded: original !== old.toString() });
  }
  fs.writeFileSync(path.join(work, 'upstream.patch'), patch, { flag: 'wx' });
  const tree = JSON.parse((await get('https://api.github.com/repos/micromatch/braces/git/trees/3.0.3?recursive=1')).toString());
  assert.equal(tree.truncated, false);
  const tests = tree.tree.filter(item => item.type === 'blob' && (item.path.startsWith('test/') || item.path === '.mocharc.yml' || item.path === '.mocharc.yaml' || item.path === '.mocharc.js'));
  for (const item of tests) {
    const bytes = await get(`${raw}3.0.3/${item.path}`);
    for (const variant of ['baseline', 'candidate']) {
      const target = path.join(work, variant, item.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes, { flag: 'wx' });
    }
    assets.push({ path: item.path, url: `${raw}3.0.3/${item.path}`, sha256: hash(bytes), bytes: bytes.length,
      requires: [...bytes.toString().matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(match => match[1]) });
  }
  json('source.json', { task: 'B06', at: new Date().toISOString(), commit, base,
    pullRequest: 'https://github.com/micromatch/braces/pull/87', upstreamMerged: false,
    status: 'ISOLATED_CANDIDATE_NOT_INSTALLED', assets, patchSha256: hash(patch) });
  console.log(JSON.stringify({ work: relative(work), sources: sourceFiles, testFiles: tests.length, assets }, null, 2));
}
function run(name, cwd, command, args) {
  assert.match(name, /^[a-z0-9-]+$/);
  assert(!fs.existsSync(path.join(evidence, `${name}.json`)), 'Use a unique evidence name');
  const started = Date.now();
  const result = spawnSync(command, args, { cwd: path.resolve(root, cwd), encoding: 'utf8', timeout: 300000,
    maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: false,
    env: { ...process.env, NODE_PATH: [path.join(work, 'runner/node_modules'), path.join(root, 'rork-2026-main/expo/node_modules'),
      path.join(root, 'tmp/b06-forge-candidate-20261014/runner/node_modules')].join(path.delimiter) } });
  fs.writeFileSync(path.join(evidence, `${name}.log`), (result.stdout || '') + '\n' + (result.stderr || ''), { flag: 'wx' });
  json(`${name}.json`, { name, at: new Date().toISOString(), cwd, command, args, exitCode: result.status,
    elapsedMs: Date.now() - started, error: result.error?.message || null, log: `${name}.log` });
  console.log(JSON.stringify({ name, exitCode: result.status, error: result.error?.message || null }));
  console.log((result.stdout || '').slice(-4000));
  console.log((result.stderr || '').slice(-1000));
  process.exitCode = result.status === 0 && !result.error ? 0 : 1;
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'prepare' || mode === 'prepare-resume') prepare(mode === 'prepare-resume').catch(error => { console.error(error); process.exitCode = 1; });
else if (mode === 'run') run(args[0], args[1], args[2], args.slice(3));
else if (mode === 'write-patches') {
  const patch = fs.readFileSync(path.join(work, 'upstream.patch'), 'utf8');
  const provenance = JSON.parse(fs.readFileSync(path.join(evidence, 'source.json')));
  assert.equal(hash(patch), provenance.patchSha256);
  fs.writeFileSync(path.join(root, 'patches/braces@3.0.3.patch'), patch, { flag: 'wx' });
  fs.writeFileSync(path.join(root, 'rork-2026-main/expo/patches/braces+3.0.3.patch'),
    patch.replaceAll('a/lib/', 'a/node_modules/braces/lib/').replaceAll('b/lib/', 'b/node_modules/braces/lib/'), { flag: 'wx' });
  console.log('Pinned five-file security delta exported in npm and pnpm patch formats.');
}
else if (mode === 'prepare-clean') {
  for (const manager of ['npm', 'pnpm']) {
    const target = path.join(work, `clean-${manager}`);
    assert(!fs.existsSync(target));
    fs.mkdirSync(path.join(target, 'patches'), { recursive: true });
    fs.mkdirSync(path.join(target, 'build-support'));
    for (const dependency of ['braces', 'forge']) fs.copyFileSync(path.join(root,
      `rork-2026-main/expo/build-support/verify-${dependency}-patch.cjs`), path.join(target, `build-support/verify-${dependency}-patch.cjs`));
    const verify = 'node -e "const p=require(\'node:path\');require(\'./build-support/verify-braces-patch.cjs\').verifyBracesRoot(p.resolve(\'node_modules/braces\'));require(\'./build-support/verify-forge-patch.cjs\').verifyForgeRoot(p.resolve(\'node_modules/node-forge\'))"';
    const manifest = { name: `kurdlove-braces-clean-${manager}`, version: '1.0.0', private: true,
      dependencies: { braces: '3.0.3', 'node-forge': '1.4.0' }, scripts: { check: verify } };
    if (manager === 'npm') {
      manifest.devDependencies = { 'patch-package': '8.0.1' };
      manifest.scripts.postinstall = `patch-package --error-on-fail && ${verify}`;
      for (const file of ['braces+3.0.3.patch', 'node-forge+1.4.0.patch']) fs.copyFileSync(path.join(root, 'rork-2026-main/expo/patches', file), path.join(target, 'patches', file));
    } else {
      manifest.packageManager = 'pnpm@9.12.0';
      manifest.pnpm = { patchedDependencies: { 'braces@3.0.3': 'patches/braces@3.0.3.patch', 'node-forge@1.4.0': 'patches/node-forge@1.4.0.patch' } };
      for (const file of ['braces@3.0.3.patch', 'node-forge@1.4.0.patch']) fs.copyFileSync(path.join(root, 'patches', file), path.join(target, 'patches', file));
      fs.writeFileSync(path.join(target, 'pnpm-workspace.yaml'), 'packages: []\n', { flag: 'wx' });
    }
    fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  }
  console.log('Two clean fixtures prepared with both patches, without app data or credentials.');
}
else if (mode === 'prepare-transitive') {
  const target = path.join(work, 'clean-pnpm-transitive');
  fs.mkdirSync(target);
  for (const file of ['package.json', 'pnpm-workspace.yaml', 'patches', 'build-support']) {
    fs.cpSync(path.join(work, 'clean-pnpm', file), path.join(target, file), { recursive: true, errorOnExist: true, force: false });
  }
  const file = path.join(target, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(file));
  delete manifest.dependencies.braces;
  manifest.dependencies.micromatch = '4.0.8';
  manifest.scripts.check = manifest.scripts.check.replace("p.resolve('node_modules/braces')",
    "p.dirname(require('node:module').createRequire(require.resolve('micromatch/package.json')).resolve('braces/package.json'))");
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  console.log('Clean transitive consumer fixture prepared.');
}
else if (mode === 'seal') {
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const yaml = require('../rork-2026-main/expo/node_modules/yaml');
  const beforeNpm = read(path.join(work, 'before/rork-2026-main/expo/package-lock.json'));
  assert.deepEqual(read(path.join(root, 'rork-2026-main/expo/package-lock.json')), beforeNpm);
  const beforePnpm = yaml.parse(fs.readFileSync(path.join(work, 'before/pnpm-lock.yaml'), 'utf8'));
  const afterPnpm = yaml.parse(fs.readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  const patchHash = afterPnpm.patchedDependencies['braces@3.0.3'].hash;
  delete afterPnpm.patchedDependencies['braces@3.0.3'];
  afterPnpm.snapshots['braces@3.0.3'] = afterPnpm.snapshots[`braces@3.0.3(patch_hash=${patchHash})`];
  delete afterPnpm.snapshots[`braces@3.0.3(patch_hash=${patchHash})`];
  assert.equal(afterPnpm.snapshots['micromatch@4.0.8'].dependencies.braces, `3.0.3(patch_hash=${patchHash})`);
  afterPnpm.snapshots['micromatch@4.0.8'].dependencies.braces = '3.0.3';
  assert.deepEqual(afterPnpm, beforePnpm, 'No unrelated pnpm lock changes');
  const preserved = read(path.join(evidence, 'protected-before.json')).filter(item => !['package.json', 'pnpm-lock.yaml', 'rork-2026-main/expo/package.json'].includes(item.path));
  for (const item of preserved) assert.equal(fingerprint(path.join(root, item.path)), item.sha256, item.path);
  const prior = read(path.join(root, 'docs/verification/b01-auth-app-2026-10-14/candidate.json')).sourceControls;
  const changedPriorSources = Object.entries(prior).filter(([file, sha256]) => fingerprint(path.join(root, 'rork-2026-main/expo', file)) !== sha256).map(([file]) => file);
  assert.deepEqual(changedPriorSources.sort(), ['package-lock.json', 'package.json']);
  const { verifyBracesRoot, verifyProject, HASHES } = require('../rork-2026-main/expo/build-support/verify-braces-patch.cjs');
  const { createRequire } = require('node:module');
  const resolvePnpm = directory => path.dirname(createRequire(fs.realpathSync(path.join(directory, 'node_modules/micromatch/package.json'))).resolve('braces/package.json'));
  const locations = [...verifyProject(path.join(root, 'rork-2026-main/expo')),
    resolvePnpm(path.join(root, 'node_modules/.pnpm/micromatch@4.0.8')),
    path.join(work, 'clean-npm/node_modules/braces'), path.join(work, 'clean-pnpm/node_modules/braces'),
    path.join(work, 'clean-pnpm-default/node_modules/braces'), resolvePnpm(path.join(work, 'clean-pnpm-transitive'))];
  const originalFiles = [...fs.readdirSync(path.join(work, 'baseline'), { withFileTypes: true }).filter(item => item.isFile()).map(item => item.name),
    ...fs.readdirSync(path.join(work, 'baseline/lib')).map(file => `lib/${file}`)];
  for (const directory of locations) {
    verifyBracesRoot(directory);
    for (const file of originalFiles) {
      const patched = Object.hasOwn(HASHES, file);
      const contentHash = target => patched ? hash(fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n')) : fingerprint(target);
      assert.equal(contentHash(path.join(directory, file)), contentHash(path.join(work, patched ? 'candidate' : 'baseline', file)), `${directory}: ${file}`);
    }
  }
  const ignore = require('../rork-2026-main/expo/node_modules/ignore')();
  ignore.add(fs.readFileSync(path.join(root, 'rork-2026-main/expo/.easignore'), 'utf8'));
  for (const file of ['patches/braces+3.0.3.patch', 'build-support/verify-braces-patch.cjs']) assert(!ignore.ignores(file), file);
  const successful = ['baseline-observed', 'candidate-guards', 'ordinary-comparison', 'upstream-baseline',
    'upstream-candidate', 'npm-postinstall', 'npm-lock-retry', 'clean-npm-ci', 'clean-pnpm-check',
    'clean-pnpm-default-check', 'clean-pnpm-transitive-check', 'pnpm-package-patch-check',
    'pnpm-package-patch', 'installed-final', 'rork-check', 'scripts-check'];
  for (const name of successful) assert.equal(read(path.join(evidence, `${name}.json`)).exitCode, 0, name);
  const audit = read(path.join(evidence, 'npm-audit.log'));
  const advisories = [...new Map(Object.values(audit.vulnerabilities).flatMap(item => item.via)
    .filter(item => typeof item === 'object').map(item => [item.url, item])).values()];
  assert.deepEqual(advisories.map(item => item.dependency).sort(), ['braces', 'http-cache-semantics', 'node-forge']);
  const installedResult = read(path.join(evidence, 'installed-final.log'));
  const changedFiles = ['package.json', 'pnpm-lock.yaml', 'rork-2026-main/expo/package.json',
    'patches/braces@3.0.3.patch', 'rork-2026-main/expo/patches/braces+3.0.3.patch',
    'rork-2026-main/expo/build-support/verify-braces-patch.cjs', 'scripts/braces-security-patch-check.cjs',
    'scripts/b06-braces-candidate-check.cjs'];
  const result = { task: 'B06', at: new Date().toISOString(), status: 'LOCAL_DEPTH_MITIGATION_INSTALLED_AND_BOUNDED_TESTED',
    commit, upstreamMerged: false, officialFixedReleaseClaimed: false, version: '3.0.3',
    candidateChecks: 48, installedGuardChecks: installedResult.guardChecks, consumerChecks: installedResult.consumerChecks,
    integrityChecks: installedResult.integrityChecks, ordinaryComparisons: 9600,
    upstreamBaseline: read(path.join(evidence, 'upstream-baseline.log')).stats,
    upstreamCandidate: read(path.join(evidence, 'upstream-candidate.log')).stats,
    unchangedNpmPackageEntries: Object.keys(beforeNpm.packages).filter(Boolean).length,
    npmLockByteUnchanged: true, pnpmOnlyBracesPatchRegistrationAndReferenceChanged: true,
    changedFiles: changedFiles.map(file => ({ path: file, sha256: fingerprint(path.join(root, file)) })),
    preserved, sourceFilesUnchanged: Object.keys(prior).length - changedPriorSources.length,
    originalPackageFilesPerLocation: originalFiles.length, verifiedLocations: locations.map(relative),
    easIncludesPatchAndGuard: true, successful,
    rawAudit: { exitCode: read(path.join(evidence, 'npm-audit.json')).exitCode, metadata: audit.metadata.vulnerabilities, advisories },
    retainedCorrections: [
      'Preparation initially stopped on unrelated master parse.js differences. Only pinned commit security hunks were then applied to the installed 3.0.3 baseline; no master behavior changes.',
      'First baseline harness expected every 4000-level walker to overflow at 984KB. Node 22 expands/stringifies those cases successfully; raw baseline.log retained, observed matrix records 18 stack overflows and 12 successful parses/walks.',
      'First npm lock-only attempt had Windows UNKNOWN/-4094; lock stayed unchanged and retry passed.',
      'Root incremental pnpm install and targeted reimport left the patched-hash location unpatched. Guard rejected it. Exact registered patch was applied with git apply after --check. Fresh direct/default-cache/transitive pnpm fixtures pass; no package-manager bugfix is claimed.',
      'pnpm rebuild option was unsupported; no rebuild occurred. First transitive fixture command had PowerShell quoting failure; its install returned ENOENT. Prepared by the harness, the second isolated install/check passed.',
      'First seal resolved braces relative to the symlink path of the clean micromatch fixture. Corrected to the real module path, matching normal Node require resolution; no product change.',
      'Second seal found Windows CRLF conversion in the five git-applied source files. Their LF-normalized hashes match the candidate, as checked by the install guard; unchanged package files retain byte comparisons.'
    ],
    limitations: 'Bounded rejection, not arbitrary-input safety: callers must handle SyntaxError/RangeError. Cartesian expansion, generated regex runtime, hostile getters/proxies and arbitrary array-valued AST text are not qualified. Package metadata and all three registry advisories stay visible. http-cache-semantics remains unpatched. No backend/account/UI change, new mobile build, deployment, purchase, commit or push. B01 and other locked remainders remain open.' };
  json('completion.json', result);
  console.log(JSON.stringify({ status: result.status, unchangedNpmPackageEntries: result.unchangedNpmPackageEntries,
    sourceFilesUnchanged: result.sourceFilesUnchanged, installedGuardChecks: result.installedGuardChecks,
    consumerChecks: result.consumerChecks, integrityChecks: result.integrityChecks, verifiedLocations: locations.length }));
}
else throw new Error('Use prepare or run <name> <cwd> <executable> [...args]');
