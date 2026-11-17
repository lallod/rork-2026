'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/b06-cache-candidate-20261015');
const evidence = path.join(root, 'docs/verification/b06-cache-candidate-2026-10-15');
const app = path.join(root, 'rork-2026-main/expo');
const commit = '497f230aaefc2013daa1d9785a6c6c34d08f6c75';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fingerprint = file => hash(fs.readFileSync(file));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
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
  assert(resume || !fs.existsSync(work), 'Never overwrite candidate evidence');
  fs.mkdirSync(work, { recursive: true });
  const protectedFiles = ['package.json', 'pnpm-lock.yaml', 'rork-2026-main/expo/package.json',
    'rork-2026-main/expo/package-lock.json', 'rork-2026-main/expo/.env', 'rork-2026-main/expo/eas.json',
    'rork-2026-main/expo/.easignore', 'docs/plan-lock.json', 'tmp/b01-auth-app-20261014.apk',
    'tmp/b01-auth-web-test-20261014.zip', 'patches/braces@3.0.3.patch', 'patches/node-forge@1.4.0.patch',
    'rork-2026-main/expo/patches/braces+3.0.3.patch', 'rork-2026-main/expo/patches/node-forge+1.4.0.patch',
    'rork-2026-main/expo/build-support/verify-braces-patch.cjs', 'rork-2026-main/expo/build-support/verify-forge-patch.cjs'];
  if (!resume) json('protected-before.json', protectedFiles.map(file => ({ path: file, sha256: fingerprint(path.join(root, file)) })));
  else for (const item of read(path.join(evidence, 'protected-before.json'))) assert.equal(fingerprint(path.join(root, item.path)), item.sha256);
  for (const file of resume ? [] : protectedFiles.slice(0, 4)) {
    const target = path.join(work, 'before', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target, fs.constants.COPYFILE_EXCL);
  }
  const metadata = JSON.parse((await get('https://registry.npmjs.org/http-cache-semantics/4.2.0')).toString());
  // npm's gitHead is no longer reachable; this advisory source matches installed 4.2.0 exactly.
  const baselineCommit = 'f01112e954b83cfa8765b633ba880e5e980aa54c';
  assert.match(baselineCommit, /^[a-f0-9]{40}$/);
  const raw = 'https://raw.githubusercontent.com/kornelski/http-cache-semantics/';
  const assets = [];
  const diff = require('../tmp/b06-forge-candidate-20261014/runner/node_modules/diff');
  const compare = JSON.parse((await get(`https://api.github.com/repos/kornelski/http-cache-semantics/compare/b1d4bd682fbab0252985de45219f4e7497c0067c...${commit}`)).toString());
  for (const variant of ['baseline', 'candidate']) {
    const ref = baselineCommit;
    const target = path.join(work, variant);
    if (!(resume && variant === 'baseline')) fs.cpSync(path.join(app, 'node_modules/http-cache-semantics'), target, { recursive: true, errorOnExist: true, force: false });
    const code = await get(`${raw}${ref}/index.js`);
    assert.equal(code.toString().replaceAll('\r\n', '\n'), fs.readFileSync(path.join(target, 'index.js'), 'utf8').replaceAll('\r\n', '\n'));
    assets.push({ path: `${variant}/index.js`, url: `${raw}${ref}/index.js`, sha256: hash(code) });
    const tree = JSON.parse((await get(`https://api.github.com/repos/kornelski/http-cache-semantics/git/trees/${ref}?recursive=1`)).toString());
    assert.equal(tree.truncated, false);
    for (const item of tree.tree.filter(item => item.type === 'blob' && item.path.startsWith('test/'))) {
      const bytes = await get(`${raw}${ref}/${item.path}`);
      const file = path.join(target, item.path);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { flag: 'wx' });
      assets.push({ path: `${variant}/${item.path}`, url: `${raw}${ref}/${item.path}`, sha256: hash(bytes) });
    }
    if (variant === 'candidate') for (const change of compare.files.filter(item => item.filename === 'index.js' || item.filename.startsWith('test/'))) {
      const file = path.join(target, change.filename);
      const original = change.status === 'added' ? '' : fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
      assert(change.patch, change.filename);
      const patched = diff.applyPatch(original, `--- a/${change.filename}\n+++ b/${change.filename}\n${change.patch}\n`);
      assert.notEqual(patched, false, `Exact PR delta must apply: ${change.filename}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, patched);
      assets.push({ path: `candidate/${change.filename}`, source: `PR63 delta at ${commit}`, sha256: hash(patched) });
    }
  }
  const old = fs.readFileSync(path.join(work, 'baseline/index.js'), 'utf8').replaceAll('\r\n', '\n');
  const candidate = fs.readFileSync(path.join(work, 'candidate/index.js'), 'utf8').replaceAll('\r\n', '\n');
  const patch = 'diff --git a/node_modules/http-cache-semantics/index.js b/node_modules/http-cache-semantics/index.js\n' +
    diff.createTwoFilesPatch('a/node_modules/http-cache-semantics/index.js', 'b/node_modules/http-cache-semantics/index.js', old, candidate).replace(/^=+\n/, '');
  fs.writeFileSync(path.join(work, 'candidate.patch'), patch, { flag: 'wx' });
  json('source.json', { task: 'B06', at: new Date().toISOString(), baselineCommit, commit,
    upstreamMerged: false, pullRequest: 'https://github.com/kornelski/http-cache-semantics/pull/63',
    advisory: 'https://github.com/advisories/GHSA-ch52-4w7c-c8xp',
    version: metadata.version, registryIntegrity: metadata.dist.integrity, registryGitHead: metadata.gitHead,
    preparationCorrection: 'npm gitHead returned 404; current PR base includes unrelated changes and was rejected. Advisory commit matches installed 4.2.0 exactly; only pinned PR63 runtime/test deltas applied, not newer master changes.',
    assets, patchSha256: hash(patch),
    status: 'ISOLATED_CANDIDATE_NOT_INSTALLED' });
  console.log(JSON.stringify({ baselineCommit, commit, files: assets.length, candidateSha256: hash(candidate) }));
}
function run(name, cwd, command, args) {
  assert.match(name, /^[a-z0-9-]+$/);
  assert(!fs.existsSync(path.join(evidence, `${name}.json`)), 'Choose a unique result name');
  const started = Date.now();
  const result = spawnSync(command, args, { cwd: path.resolve(root, cwd), encoding: 'utf8', windowsHide: true,
    timeout: 300000, maxBuffer: 16 * 1024 * 1024, shell: false,
    env: { ...process.env, NODE_PATH: path.join(root, 'tmp/b06-braces-candidate-20261014/runner/node_modules') } });
  fs.writeFileSync(path.join(evidence, `${name}.log`), (result.stdout || '') + '\n' + (result.stderr || ''), { flag: 'wx' });
  json(`${name}.json`, { at: new Date().toISOString(), name, cwd, command, args, exitCode: result.status,
    error: result.error?.message || null, elapsedMs: Date.now() - started });
  console.log(JSON.stringify({ name, exitCode: result.status, error: result.error?.message || null }));
  console.log((result.stdout || '').slice(-4500));
  console.log((result.stderr || '').slice(-1000));
  process.exitCode = result.status === 0 && !result.error ? 0 : 1;
}
function prepareClean() {
  const target = path.join(work, 'clean-npm');
  assert(!fs.existsSync(target));
  fs.mkdirSync(path.join(target, 'patches'), { recursive: true });
  fs.mkdirSync(path.join(target, 'build-support'));
  for (const file of ['node-forge+1.4.0.patch', 'braces+3.0.3.patch', 'http-cache-semantics+4.2.0.patch']) {
    fs.copyFileSync(path.join(app, 'patches', file), path.join(target, 'patches', file));
  }
  for (const name of ['forge', 'braces', 'cache']) fs.copyFileSync(path.join(app, `build-support/verify-${name}-patch.cjs`), path.join(target, `build-support/verify-${name}-patch.cjs`));
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name: 'kurdlove-cache-clean-fixture', version: '1.0.0', private: true,
    dependencies: { 'cacheable-request': '6.1.0', 'http-cache-semantics': '4.2.0', 'node-forge': '1.4.0', braces: '3.0.3' },
    devDependencies: { 'patch-package': '8.0.1' }, scripts: { postinstall: 'patch-package --error-on-fail && node -e "require(\'./build-support/verify-forge-patch.cjs\').verifyForgeRoot(require(\'node:path\').resolve(\'node_modules/node-forge\'))" && node build-support/verify-braces-patch.cjs && node build-support/verify-cache-patch.cjs' }
  }, null, 2) + '\n', { flag: 'wx' });
  console.log('Clean npm fixture prepared with all three patches.');
}
function seal() {
  const protectedFiles = read(path.join(evidence, 'protected-before.json'));
  const changedManifests = ['package.json', 'rork-2026-main/expo/package.json'];
  const preserved = protectedFiles.filter(item => !changedManifests.includes(item.path));
  for (const item of preserved) assert.equal(fingerprint(path.join(root, item.path)), item.sha256, item.path);
  const beforeRoot = read(path.join(work, 'before/package.json'));
  const afterRoot = read(path.join(root, 'package.json'));
  assert.equal(afterRoot.scripts['dependencies:cache-check'], 'node scripts/cache-security-patch-check.cjs --installed');
  assert.equal(afterRoot.scripts['rork:check'], beforeRoot.scripts['rork:check'].replace(' && cd ', ' && pnpm dependencies:cache-check && cd '));
  delete afterRoot.scripts['dependencies:cache-check'];
  afterRoot.scripts['rork:check'] = beforeRoot.scripts['rork:check'];
  assert.deepEqual(afterRoot, beforeRoot, 'Only bounded root check scripts changed');
  const beforeApp = read(path.join(work, 'before/rork-2026-main/expo/package.json'));
  const afterApp = read(path.join(app, 'package.json'));
  assert.equal(afterApp.scripts['security:patch-check'], beforeApp.scripts['security:patch-check'] + ' && node build-support/verify-cache-patch.cjs');
  afterApp.scripts['security:patch-check'] = beforeApp.scripts['security:patch-check'];
  assert.deepEqual(afterApp, beforeApp, 'Only the cache install guard changed');
  const prior = read(path.join(root, 'docs/verification/b01-auth-app-2026-10-14/candidate.json')).sourceControls;
  const changedPriorSources = Object.entries(prior).filter(([file, sha256]) => fingerprint(path.join(app, file)) !== sha256).map(([file]) => file).sort();
  assert.deepEqual(changedPriorSources, ['package-lock.json', 'package.json']);
  const { createRequire } = require('node:module');
  const { verifyCacheRoot, verifyProject, SHA256 } = require('../rork-2026-main/expo/build-support/verify-cache-patch.cjs');
  const locations = [path.join(app, 'node_modules/http-cache-semantics'), path.join(work, 'clean-npm/node_modules/http-cache-semantics')];
  verifyProject(app);
  const originalFiles = fs.readdirSync(path.join(work, 'baseline'), { withFileTypes: true }).filter(item => item.isFile()).map(item => item.name);
  for (const directory of locations) {
    verifyCacheRoot(directory);
    const consumerRequire = createRequire(path.join(path.dirname(directory), 'cacheable-request/package.json'));
    assert.equal(fs.realpathSync(consumerRequire.resolve('http-cache-semantics/package.json')), fs.realpathSync(path.join(directory, 'package.json')));
    for (const file of originalFiles) {
      if (file === 'index.js') assert.equal(hash(fs.readFileSync(path.join(directory, file), 'utf8').replaceAll('\r\n', '\n')), SHA256);
      else assert.equal(fingerprint(path.join(directory, file)), fingerprint(path.join(work, 'baseline', file)), file);
    }
  }
  require('../rork-2026-main/expo/build-support/verify-forge-patch.cjs').verifyForgeRoot(path.join(work, 'clean-npm/node_modules/node-forge'));
  require('../rork-2026-main/expo/build-support/verify-braces-patch.cjs').verifyBracesRoot(path.join(work, 'clean-npm/node_modules/braces'));
  const patch = path.join(app, 'patches/http-cache-semantics+4.2.0.patch');
  assert.equal(fingerprint(patch), read(path.join(evidence, 'source.json')).patchSha256);
  assert.deepEqual(fs.readFileSync(patch, 'utf8').split('\n').filter(line => line.startsWith('diff --git ')),
    ['diff --git a/node_modules/http-cache-semantics/index.js b/node_modules/http-cache-semantics/index.js']);
  const ignore = require('../rork-2026-main/expo/node_modules/ignore')();
  ignore.add(fs.readFileSync(path.join(app, '.easignore'), 'utf8'));
  for (const file of ['patches/http-cache-semantics+4.2.0.patch', 'build-support/verify-cache-patch.cjs']) assert(!ignore.ignores(file), file);
  const successful = ['upstream-baseline-clock', 'upstream-candidate', 'baseline-probe-final', 'candidate-probe-final',
    'ordinary-comparison-02', 'npm-postinstall', 'installed-check', 'clean-npm-lock', 'clean-npm-ci-02', 'clean-cache-check', 'rork-check', 'scripts-check'];
  for (const name of successful) {
    const result = read(path.join(evidence, `${name}.json`));
    assert.equal(result.exitCode, 0, name);
    assert.equal(result.error, null, name);
  }
  const baseline = read(path.join(evidence, 'baseline-probe-final.log'));
  const candidate = read(path.join(evidence, 'candidate-probe-final.log'));
  const comparison = read(path.join(evidence, 'ordinary-comparison-02.log'));
  assert.equal(baseline.checks, 57);
  assert.equal(baseline.failures.length, 37);
  assert.equal(candidate.checks, 57);
  assert.equal(candidate.failures.length, 0);
  assert.equal(comparison.ordinaryComparisons, 564);
  assert.equal(comparison.expectedExactBoundaryChanges, 12);
  const upstreamBaseline = read(path.join(evidence, 'upstream-baseline-clock.log')).stats;
  const upstreamCandidate = read(path.join(evidence, 'upstream-candidate.log')).stats;
  assert.equal(upstreamBaseline.passes, 125);
  assert.equal(upstreamCandidate.passes, 196);
  assert.equal(upstreamBaseline.failures + upstreamCandidate.failures + upstreamBaseline.pending + upstreamCandidate.pending, 0);
  const installedLog = fs.readFileSync(path.join(evidence, 'installed-check.log'), 'utf8');
  assert(installedLog.includes('"integrityChecks":5,"pass":true'));
  assert(installedLog.includes('"consumerChecks":8'));
  const audit = read(path.join(evidence, 'npm-audit.log'));
  const advisories = [...new Map(Object.values(audit.vulnerabilities).flatMap(item => item.via)
    .filter(item => typeof item === 'object').map(item => [item.url, item])).values()];
  assert.deepEqual(advisories.map(item => item.dependency).sort(), ['braces', 'http-cache-semantics', 'node-forge']);
  assert.equal(audit.metadata.vulnerabilities.critical, 0);
  assert.equal(read(path.join(evidence, 'npm-audit.json')).exitCode, 1, 'Registry advisories remain visible');
  const changedFiles = [...changedManifests, 'scripts/b06-cache-candidate-check.cjs', 'scripts/cache-security-patch-check.cjs',
    'rork-2026-main/expo/patches/http-cache-semantics+4.2.0.patch', 'rork-2026-main/expo/build-support/verify-cache-patch.cjs'];
  const result = { task: 'B06', at: new Date().toISOString(), status: 'LOCAL_CACHE_REUSE_MITIGATION_INSTALLED_AND_BOUNDED_TESTED',
    commit, upstreamMerged: false, officialFixedReleaseClaimed: false, version: '4.2.0',
    baselineMatrix: { checks: baseline.checks, passes: baseline.passes, differences: baseline.failures.length },
    candidateChecks: candidate.checks, installedChecks: 70, policyChecks: 57, integrityChecks: 5, consumerChecks: 8,
    ordinaryComparisons: comparison.ordinaryComparisons, expectedExactBoundaryChanges: comparison.expectedExactBoundaryChanges,
    upstreamBaseline, upstreamCandidate, cleanInstall: 'All three patches applied in a 72-package npm fixture; cache consumer binding and 57 policy groups passed. Not a complete fresh Expo build.',
    unchangedNpmPackageEntries: Object.keys(read(path.join(app, 'package-lock.json')).packages).filter(Boolean).length,
    npmLockByteUnchanged: true, pnpmLockByteUnchanged: true, sourceFilesUnchanged: Object.keys(prior).length - changedPriorSources.length,
    preserved, changedFiles: changedFiles.map(file => ({ path: file, sha256: fingerprint(path.join(root, file)) })),
    originalPackageFilesPerLocation: originalFiles.length, verifiedLocations: locations.map(relative),
    easIncludesPatchAndGuard: true, successful,
    testFixture: ['tmp/b06-cache-candidate-20261015/fixed-clock.cjs', 'tmp/b06-cache-candidate-20261015/clean-npm/package.json',
      'tmp/b06-cache-candidate-20261015/clean-npm/package-lock.json'].map(file => ({ path: file, sha256: fingerprint(path.join(root, file)) })),
    rawAudit: { exitCode: 1, metadata: audit.metadata.vulnerabilities, advisories },
    retainedCorrections: [
      'npm gitHead returned 404 and newer PR base has unrelated changes; advisory source exactly matches installed 4.2.0. Only pinned PR63 runtime/test delta was backported.',
      'Unmodified upstream baseline initially had two one-millisecond TTL assertion failures (123/125). The same 125 original tests passed with a fixed clock; original log is retained.',
      'Initial ordinary comparison rejected the intended inclusive max-stale exact boundary. Twelve explicit boundary expectations now verify that change and all other state stays equal; 564 other comparisons are identical.',
      'First clean npm fixture applied all patches but called the Expo-only Forge CLI guard without Expo installed. Fixture now calls its existing exported package guard directly; clean npm ci and all guards passed. No Expo product change.'
    ],
    compatibilityChanges: ['Fresh must-revalidate/proxy-revalidate responses remain reusable until stale; shared s-maxage follows its freshness window.',
      'Numeric max-stale and stale-if-error exact endpoints are inclusive; directive names are case-insensitive.',
      'Stale error reuse requires a positive directive, permitted reuse and matching request; HEAD fallback is only for stored GET.'],
    limitations: 'Pinned unmerged PR, not an official fixed release. Advisory generality is disputed by the maintainer; no user-account exploit in KurdLove was demonstrated. Explicit public/immutable cookie opt-ins and properly varied authenticated responses can still be reused. Callers must partition private caches and supply correct origin directives/Vary. Actual ngrok default cache is disabled; loopback test made two network calls. Root pnpm has no http-cache-semantics dependency. Package versions and all three registry advisories remain visible. No UI/backend/account change, new mobile build, deployment, purchase, commit or push. B01, final-candidate controls and all other locked remainders stay open.' };
  json('completion.json', result);
  console.log(JSON.stringify({ status: result.status, installedChecks: result.installedChecks,
    unchangedNpmPackageEntries: result.unchangedNpmPackageEntries, sourceFilesUnchanged: result.sourceFilesUnchanged, verifiedLocations: locations.length }));
}
const [mode, ...args] = process.argv.slice(2);
if (mode === 'prepare' || mode === 'prepare-resume') prepare(mode === 'prepare-resume').catch(error => { console.error(error); process.exitCode = 1; });
else if (mode === 'run') run(args[0], args[1], args[2], args.slice(3));
else if (mode === 'write-patch') {
  const patch = fs.readFileSync(path.join(work, 'candidate.patch'));
  assert.equal(hash(patch), read(path.join(evidence, 'source.json')).patchSha256);
  fs.writeFileSync(path.join(app, 'patches/http-cache-semantics+4.2.0.patch'), patch, { flag: 'wx' });
  console.log('Pinned single-runtime-file patch exported; version unchanged.');
} else if (mode === 'prepare-clean') prepareClean();
else if (mode === 'seal') seal();
else throw Error('Choose prepare, run, write-patch, prepare-clean or seal');
