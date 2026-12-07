'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../../..');
const candidate = path.join(root, 'tmp/c04-reviewed-candidate-20261117/source');
const appPrefix = 'rork-2026-main/expo/';
const work = path.join(root, 'tmp/c04-forge143-review-20261117');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileHash = file => hash(read(file));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const save = (name, value) => fs.writeFileSync(path.join(__dirname, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const git = (...args) => execFileSync('git', ['-C', candidate, ...args], { encoding: 'utf8', windowsHide: true }).trim();
const protectedFiles = ['package.json', 'pnpm-lock.yaml', appPrefix + 'package.json', appPrefix + 'package-lock.json', 'docs/plan-lock.json'];
const before = protectedFiles.map(file => ({ file, sha256: fileHash(file) }));
const commit = '26ae97ca3f47752759bc33b620943f3f5f607575';
assert.equal(git('rev-parse', 'HEAD'), commit);
assert.equal(git('status', '--porcelain'), '');
const resume = process.argv.includes('--resume-downloaded-release');
assert(resume || !fs.existsSync(work), 'Keep previous experiments intact');
const manifest = json('tmp/c04-reviewed-candidate-20261117/manifest.json');
const recorded = new Map(manifest.files.map(item => [item.file, item.sha256]));
const prior = json('docs/verification/b06-android36-disposition-2026-10-24/completion.json');
const source146 = json('docs/verification/b01-feed-startup146-build-2026-11-17/source-lock.json');
const lock = JSON.parse(fs.readFileSync(path.join(candidate, appPrefix, 'package-lock.json')));
const pnpm = require(path.join(root, appPrefix, 'node_modules/yaml')).parse(fs.readFileSync(path.join(candidate, 'pnpm-lock.yaml'), 'utf8'));
const candidateFiles = [];
function bound(file) {
  const digest = fileHash(path.join(candidate, file));
  assert.equal(digest, recorded.get(file), 'Frozen candidate drift: ' + file);
  candidateFiles.push({ file, sha256: digest });
  return digest;
}
for (const file of protectedFiles) bound(file);
const app = JSON.parse(fs.readFileSync(path.join(candidate, appPrefix, 'package.json')));
assert(app.scripts.postinstall.includes('patch-package --error-on-fail'));
assert(app.scripts.postinstall.includes('npm run security:patch-check'));
const packages = prior.packages.map(item => {
  const controls = item.sourceControls.map(control => {
    assert.equal(bound(control.file), control.sha256, control.file);
    assert.equal(source146.sourceControls[control.file.slice(appPrefix.length)], control.sha256);
    return control;
  });
  assert(app.scripts['security:patch-check'].includes('verify-' + item.guard + '-patch.cjs'));
  const locations = Object.entries(lock.packages).filter(([name]) => name.endsWith('node_modules/' + item.name));
  assert(locations.length > 0);
  for (const [, value] of locations) assert.equal(value.version, item.version);
  const consumers = Object.entries(lock.packages).filter(([, value]) => ['dependencies', 'devDependencies', 'optionalDependencies'].some(field => Object.hasOwn(value[field] || {}, item.name)))
    .map(([location, value]) => ({ package: location, version: value.version }));
  assert.deepEqual(consumers, item.consumers.map(value => ({ package: value.package, version: value.version })));
  const registration = pnpm.patchedDependencies?.[item.name + '@' + item.version];
  if (registration) {
    bound(registration.path);
    const rootPatch = read(path.join(candidate, registration.path)).toString();
    const npmPatch = read(path.join(candidate, controls[1].file)).toString();
    assert.equal(npmPatch.replaceAll('node_modules/' + item.name + '/', ''), rootPatch);
  }
  return { name: item.name, version: item.version, advisory: item.advisory,
    preservedControls: controls, directConsumers: consumers, priorFunctionalEvidence: item.evidence,
    oldFunctionalTestsRepeated: false, residual: item.residual };
});

async function get(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'KurdLove-scoped-C04-review' }, signal: AbortSignal.timeout(20000) });
  assert(response.ok, url + ': ' + response.status);
  return response;
}
async function main() {
  const savedInputs = resume ? json(path.join(__dirname, 'known-dependencies-inputs.json')) : null;
  if (savedInputs) assert.equal(savedInputs.commit, commit);
  for (const item of packages) {
    if (savedInputs) {
      const saved = savedInputs.packages.find(value => value.name === item.name);
      assert.equal(saved.version, item.version);
      item.registry = saved.registry;
      item.advisoryState = saved.advisoryState;
      continue;
    }
    const registry = await (await get('https://registry.npmjs.org/' + item.name + '/latest')).json();
    item.registry = { url: 'https://registry.npmjs.org/' + item.name + '/latest', version: registry.version, gitHead: registry.gitHead, license: registry.license, integrity: registry.dist.integrity };
    const advisory = await (await get('https://api.github.com/advisories/' + item.advisory)).json();
    item.advisoryState = { url: advisory.html_url, id: advisory.ghsa_id, summary: advisory.summary,
      updatedAt: advisory.updated_at, withdrawnAt: advisory.withdrawn_at,
      affected: advisory.vulnerabilities.map(v => ({ package: v.package.name, range: v.vulnerable_version_range, firstPatched: v.first_patched_version })) };
  }
  if (!resume) save('known-dependencies-inputs.json', { checkedAt: new Date().toISOString(), commit, packages, candidateFiles });

  // Download only the pinned official release; never run install scripts or change a package tree.
  const savedForge = savedInputs?.packages.find(item => item.name === 'node-forge').registry;
  const metadata = savedForge ? { name: 'node-forge', version: savedForge.version, gitHead: savedForge.gitHead,
    dist: { tarball: 'https://registry.npmjs.org/node-forge/-/node-forge-1.4.3.tgz', integrity: savedForge.integrity } }
    : await (await get('https://registry.npmjs.org/node-forge/1.4.3')).json();
  assert.equal(metadata.version, '1.4.3');
  assert.equal(metadata.gitHead, '936b24d939dc7261ee37982576f9cf2b410084ee');
  const url = new URL(metadata.dist.tarball);
  assert.equal(url.origin, 'https://registry.npmjs.org');
  assert.equal(url.pathname, '/node-forge/-/node-forge-1.4.3.tgz');
  const archivePath = path.join(work, 'node-forge-1.4.3.tgz');
  const archive = resume ? read(archivePath) : Buffer.from(await (await get(url.href)).arrayBuffer());
  assert.equal('sha512-' + crypto.createHash('sha512').update(archive).digest('base64'), metadata.dist.integrity);
  if (!resume) {
    fs.mkdirSync(work);
    fs.writeFileSync(archivePath, archive, { flag: 'wx' });
  }
  const tar = path.join(process.env.SystemRoot, 'System32/tar.exe');
  const tarOptions = { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 };
  const names = execFileSync(tar, ['-tzf', archivePath], tarOptions).trim().split(/\r?\n/);
  for (const name of names) assert(/^package\/[a-zA-Z0-9_./-]+$/.test(name) && !name.split('/').includes('..'), name);
  const listing = execFileSync(tar, ['-tvzf', archivePath], tarOptions).trim().split(/\r?\n/);
  for (const entry of listing) assert(entry.startsWith('-') || entry.startsWith('d'), 'No symlinks or special entries');
  execFileSync(tar, ['-xzf', archivePath, '-C', work], tarOptions);
  const forgeDir = path.join(work, 'package');
  assert.equal(json(path.join(forgeDir, 'package.json')).version, '1.4.3');
  const officialAdvisories = ['GHSA-2g46-22mc-6gwp', 'GHSA-6qrw-m8cv-hcxf'].map(id => ({
    id, url: 'https://github.com/digitalbazaar/forge/security/advisories/' + id,
    observedVia: 'Primary publisher page read with web tool on 2026-11-17',
    affected: '<= 1.4.0', firstPatched: '1.4.1', publishedOn: '2026-10-27'
  }));

  // Reuse the existing test function byte-for-byte; only its output sink and tested package differ.
  const harnessFile = 'scripts/b06-forge-canonical-check.cjs';
  const harness = read(harnessFile).toString();
  const ts = require(path.join(root, 'node_modules/typescript'));
  const parsed = ts.createSourceFile(harnessFile, harness, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const functions = parsed.statements.filter(s => ts.isFunctionDeclaration(s) && s.name?.text === 'check');
  assert.equal(functions.length, 1);
  const checkSource = functions[0].getText(parsed);
  let result;
  const check = vm.runInThisContext('(function(assert,crypto,fs,path,vm,createRequire,require,root,work,commit,hash,fileHash,relative,json,console,process){' + checkSource + ';return check;})', { filename: harnessFile })
    (assert, crypto, fs, path, vm, createRequire, require, root, work, metadata.gitHead, hash, fileHash, relative,
      (_name, value) => { assert(!result); result = value; }, { log() {} }, { exitCode: 0 });
  check('installed', forgeDir);
  assert(result);
  result.variant = 'isolated-official-1.4.3';
  result.originalHarnessMode = 'installed (rejection criteria), without package installation';
  result.harness = { file: harnessFile, sha256: hash(harness), functionSha256: hash(checkSource), assertionsChanged: false };
  save('forge143-isolated-check.json', result);

  for (const entry of before) assert.equal(fileHash(entry.file), entry.sha256, entry.file);
  assert.equal(git('rev-parse', 'HEAD'), commit);
  assert.equal(git('status', '--porcelain'), '');
  const consumer = appPrefix + 'node_modules/@expo/code-signing-certificates/build/main.js';
  const review = {
    format: 'kurdlove.c04-known-dependency-review.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: result.failed ? 'NEW_RELEASE_TEST_FAILED_CANDIDATE_UNCHANGED' : 'KNOWN_CONTROLS_REUSED_NEW_OFFICIAL_FORGE_PASSES_SCOPED_TESTS',
    candidate: { commit, treeUnchanged: true, controlledFiles: candidateFiles.length, packageVersionsUnchanged: true },
    packages, officialAdvisories,
    isolatedRelease: { name: metadata.name, version: metadata.version, gitHead: metadata.gitHead,
      tarball: url.href, integrity: metadata.dist.integrity, sha256: hash(archive), archiveEntries: names.length,
      noInstallScripts: true, passed: result.passed, failed: result.failed,
      testedConsumer: { file: consumer, sha256: fileHash(consumer) }, evidence: 'forge143-isolated-check.json' },
    decisions: [
      'Do not count withdrawn braces/cache advisory records as active findings; retain local guards and historical technical evidence.',
      'The publisher identifies the previously mitigated Forge issues as fixed from 1.4.1; the older aggregate advisory still says no patched version. Record both, prefer publisher-specific patch evidence.',
      'This isolated test is not adoption: current application locks, postinstall guards and candidate 26ae97c remain unchanged. No fresh-install, all-consumer, CI or final-artifact acceptance of 1.4.3 is claimed.',
      'Existing 1.4.0 canonical mitigation remains verified by unchanged source controls. New release notes are not proof of an exploitable KurdLove defect or a reason to restart all mobile tests.'
    ],
    remaining: ['C04 exact candidate CI within verified no-cost allowance', 'B06/C04 final candidate-wide license/security/artifact and residual-risk decision; any Forge adoption needs scoped lock/guard and installation-consumer acceptance', 'Existing iOS and physical acceptance gates'],
    boundaries: { oldTestsRepeated: 0, newAppJourneysAccepted: [], appCodeChanged: false, activeDependenciesChanged: false,
      candidateRepacked: false, credentialsRead: false, billingAttempts: 0, pushOrCi: false, publication: false, email: false, purchase: false },
    toolCorrection: 'First attempt stopped before tests: global advisory API returned 404 for a publisher-specific advisory. Existing primary-page observations were used; downloaded archive and metadata reused after integrity verification. No historical result overwritten.',
    procedure: { file: relative(__filename), sha256: fileHash(__filename) }
  };
  save('known-dependencies-review.json', review);
  console.log(JSON.stringify({ result: review.result, packages: packages.map(p => ({ name: p.name, version: p.version, latest: p.registry.version, withdrawn: p.advisoryState.withdrawnAt })), isolated: { passed: result.passed, failed: result.failed }, candidateUnchanged: true }));
  if (result.failed) process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
