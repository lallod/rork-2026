'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/b06-forge-candidate-20261014');
const evidence = path.join(root, 'docs/verification/b06-forge-candidate-2026-10-14');
const installed = path.join(root, 'rork-2026-main/expo/node_modules/node-forge');
const legacy = path.join(root, 'node_modules/.pnpm/node-forge@1.4.0/node_modules/node-forge');
const commit = 'ceba34402e329f0365134f23fe19898756527d65';
const upstream = `https://raw.githubusercontent.com/digitalbazaar/forge/${commit}/`;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const fileHash = file => hash(fs.readFileSync(file));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const protectedPaths = [
  'package.json', 'pnpm-lock.yaml', 'rork-2026-main/expo/package.json',
  'rork-2026-main/expo/package-lock.json', 'docs/plan-lock.json',
  'rork-2026-main/expo/.env', 'rork-2026-main/expo/eas.json',
  'tmp/b01-auth-app-20261014.apk', 'tmp/b01-auth-web-test-20261014.zip',
];
const fingerprints = () => [...protectedPaths.map(p => path.join(root, p)),
  path.join(installed, 'lib/rsa.js'), path.join(legacy, 'lib/rsa.js')]
  .map(file => ({ path: relative(file), sha256: fileHash(file) }));
function json(name, value) {
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
function tree(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    assert(!entry.isSymbolicLink(), 'No links in isolated package');
    if (entry.isDirectory()) result.push(...tree(file));
    else result.push(file);
  }
  return result.sort();
}
async function prepare() {
  assert(!fs.existsSync(work), 'Do not overwrite the isolated experiment');
  fs.mkdirSync(work, { recursive: true });
  json('protected-before.json', fingerprints());
  for (const variant of ['baseline', 'candidate']) {
    const target = path.join(work, variant);
    fs.cpSync(installed, target, { recursive: true, errorOnExist: true, force: false });
    fs.mkdirSync(path.join(target, 'tests/unit'), { recursive: true });
  }
  assert.equal(fileHash(path.join(installed, 'lib/rsa.js')), fileHash(path.join(legacy, 'lib/rsa.js')));
  const assets = [];
  for (const file of ['lib/rsa.js', 'tests/unit/rsa.js', 'tests/unit/asn1.js',
    'tests/unit/x509.js', 'tests/unit/csr.js']) {
    const response = await fetch(upstream + file, { signal: AbortSignal.timeout(30000) });
    assert(response.ok, `Upstream ${file}: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const destination = file.startsWith('lib/') ? path.join(work, 'upstream-rsa.js') : path.join(work, 'baseline', file);
    fs.writeFileSync(destination, bytes, { flag: 'wx' });
    if (file.startsWith('tests/')) fs.writeFileSync(path.join(work, 'candidate', file), bytes, { flag: 'wx' });
    assets.push({ path: file, url: upstream + file, sha256: hash(bytes), bytes: bytes.length,
      requires: [...bytes.toString().matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m => m[1]) });
  }
  json('source.json', { task: 'B06', createdAt: new Date().toISOString(), commit,
    pullRequest: 'https://github.com/digitalbazaar/forge/pull/1152',
    status: 'UNMERGED_CANDIDATE_NOT_INSTALLED', assets,
    installedVersion: require(path.join(installed, 'package.json')).version,
    legacyMatchesActive: true,
    baselineFiles: tree(path.join(work, 'baseline')).map(file => ({ path: path.relative(path.join(work, 'baseline'), file).replaceAll('\\', '/'), sha256: fileHash(file) })) });
  console.log(JSON.stringify({ prepared: true, work: relative(work), assets }));
}

function check(variant) {
  assert(['baseline', 'candidate'].includes(variant));
  const dir = path.join(work, variant);
  const forge = require(dir);
  const results = [];
  const expectVulnerable = variant === 'baseline';
  const test = (name, callback) => {
    try { callback(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  };
  const digest = (algorithm, text) => forge.md[algorithm].create().update(text);
  const message = 'B06 synthetic signing test; no user data';
  const pair = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 65537 });
  const a = forge.asn1;
  const node = (type, value, constructed = false) => a.create(a.Class.UNIVERSAL, type, constructed, value);
  function info(bytes, { algorithm = 'sha256', parameters = true, extras = [], outer = [] } = {}) {
    const children = [node(a.Type.OID, a.oidToDer(forge.oids[algorithm]).getBytes())];
    if (parameters) children.push(node(a.Type.NULL, ''));
    children.push(...extras);
    return a.toDer(node(a.Type.SEQUENCE, [node(a.Type.SEQUENCE, children, true), node(a.Type.OCTETSTRING, bytes), ...outer], true)).getBytes();
  }
  const accepted = (key, bytes, signature) => {
    try { return key.verify(bytes, signature); } catch { return false; }
  };
  const sha256 = digest('sha256', message).digest().getBytes();
  for (const algorithm of ['sha1', 'sha256', 'sha384', 'sha512', 'md5']) {
    test(`valid ${algorithm} round trip`, () => {
      const signature = pair.privateKey.sign(digest(algorithm, message));
      assert(pair.publicKey.verify(digest(algorithm, message).digest().getBytes(), signature));
      assert(!accepted(pair.publicKey, digest(algorithm, 'different').digest().getBytes(), signature));
    });
  }
  for (const parameters of [true, false]) {
    test(`valid SHA-256 optional NULL ${parameters}`, () => {
      assert(accepted(pair.publicKey, sha256, pair.privateKey.sign(info(sha256, { parameters }), null)));
    });
  }
  const malformed = [
    ['extra NULL', { extras: [node(a.Type.NULL, '')] }],
    ['extra octets', { extras: [node(a.Type.OCTETSTRING, 'synthetic-padding')] }],
    ['extra nested sequence', { extras: [node(a.Type.SEQUENCE, [node(a.Type.NULL, '')], true)] }],
    ['non-NULL optional child', { parameters: false, extras: [node(a.Type.OCTETSTRING, 'synthetic-padding')] }],
  ];
  for (const [name, options] of malformed) {
    test(`nested algorithm ${name}: ${expectVulnerable ? 'baseline reproduces' : 'candidate rejects'}`, () => {
      const signature = pair.privateKey.sign(info(sha256, options), null);
      assert.equal(accepted(pair.publicKey, sha256, signature), expectVulnerable);
    });
  }
  test('outer extra element remains rejected', () => {
    assert(!accepted(pair.publicKey, sha256, pair.privateKey.sign(info(sha256, { outer: [node(a.Type.NULL, '')] }), null)));
  });
  test('trailing DER data remains rejected', () => {
    assert(!accepted(pair.publicKey, sha256, pair.privateKey.sign(info(sha256) + '\x05\x00', null)));
  });
  test('MD5 without required NULL remains rejected', () => {
    const bytes = digest('md5', message).digest().getBytes();
    assert(!accepted(pair.publicKey, bytes, pair.privateKey.sign(info(bytes, { algorithm: 'md5', parameters: false }), null)));
  });
  test('RSA PSS round trip', () => {
    const pss = () => forge.pss.create({ md: forge.md.sha256.create(), mgf: forge.mgf.mgf1.create(forge.md.sha256.create()), saltLength: 32 });
    const signature = pair.privateKey.sign(digest('sha256', message), pss());
    assert(pair.publicKey.verify(sha256, signature, pss()));
  });
  test('RSA OAEP round trip', () => {
    const ciphertext = pair.publicKey.encrypt(message, 'RSA-OAEP');
    assert.equal(pair.privateKey.decrypt(ciphertext, 'RSA-OAEP'), message);
  });

  // Load the real Expo consumer with only its Forge import redirected to the isolated copy.
  const consumerFile = path.join(root, 'rork-2026-main/expo/node_modules/@expo/code-signing-certificates/build/main.js');
  const consumerModule = { exports: {} };
  const consumerRequire = createRequire(consumerFile);
  vm.runInThisContext(`(function(require,module,exports){${fs.readFileSync(consumerFile, 'utf8')}\n})`, { filename: consumerFile })
    (name => name === 'node-forge' ? forge : consumerRequire(name), consumerModule, consumerModule.exports);
  const expo = consumerModule.exports;
  const certificate = expo.generateSelfSignedCodeSigningCertificate({ keyPair: pair,
    validityNotBefore: new Date(Date.now() - 60000), validityNotAfter: new Date(Date.now() + 3600000),
    commonName: 'B06 synthetic isolated certificate' });
  test('Expo valid self-signed certificate', () => expo.validateSelfSignedCertificate(certificate, pair));
  test('Expo signs and verifies a synthetic bundle', () => {
    const signature = expo.signBufferRSASHA256AndVerify(pair.privateKey, certificate, Buffer.from(message));
    assert(pair.publicKey.verify(sha256, forge.util.decode64(signature)));
  });
  test('Expo CSR round trip', () => {
    const csr = expo.generateCSR(pair, 'B06 synthetic CSR');
    assert(expo.convertCSRPEMToCSR(expo.convertCSRToCSRPEM(csr)).verify());
  });
  test(`Expo malformed certificate: ${expectVulnerable ? 'baseline reproduces' : 'candidate rejects'}`, () => {
    const malformedCertificate = expo.convertCertificatePEMToCertificate(expo.convertCertificateToCertificatePEM(certificate));
    const bytes = malformedCertificate.md.digest().getBytes();
    malformedCertificate.signature = pair.privateKey.sign(info(bytes, { extras: [node(a.Type.OCTETSTRING, 'synthetic-padding')] }), null);
    let valid = true;
    try { expo.validateSelfSignedCertificate(malformedCertificate, pair); } catch { valid = false; }
    assert.equal(valid, expectVulnerable);
  });
  const result = { task: 'B06', variant, checkedAt: new Date().toISOString(),
    rsaSha256: fileHash(path.join(dir, 'lib/rsa.js')), consumerSha256: fileHash(consumerFile),
    tests: results, passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).length,
    boundary: 'Ephemeral generated test keys only. Baseline acceptance is a reproduced defect, not a security PASS. No real certificate, account, remote request, active package or app mutation.' };
  json(`${variant}.json`, result);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.failed ? 1 : 0;
}

function upstreamCheck(variant) {
  assert(['baseline', 'candidate'].includes(variant));
  const runner = path.join(work, 'runner/node_modules/mocha/bin/mocha.js');
  const args = [runner, '--reporter', 'json', '--timeout', '30000', '--no-config', '--no-package'];
  if (variant === 'baseline') args.push('--grep', 'nested DigestAlgorithm element count');
  args.push(...(variant === 'baseline' ? ['rsa'] : ['rsa', 'asn1', 'x509', 'csr'])
    .map(name => path.join(work, variant, `tests/unit/${name}.js`)));
  const run = spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8',
    timeout: 180000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'test' } });
  fs.writeFileSync(path.join(evidence, `upstream-${variant}.log`), run.stdout + '\n' + run.stderr, { flag: 'wx' });
  assert(!run.error, run.error?.message);
  const result = JSON.parse(run.stdout);
  json(`upstream-${variant}.json`, { task: 'B06', checkedAt: new Date().toISOString(), variant,
    commit, mocha: require(path.join(work, 'runner/node_modules/mocha/package.json')).version,
    mochaLockSha256: fileHash(path.join(work, 'runner/package-lock.json')),
    exitCode: run.status, stats: result.stats,
    pending: result.pending.map(test => test.fullTitle),
    failures: result.failures.map(test => ({ title: test.fullTitle, message: test.err.message })),
    passTitles: result.passes.map(test => test.fullTitle),
    boundary: 'Pinned upstream tests; synthetic fixtures. Baseline must expose the known defect. No active dependency change.' });
  if (variant === 'baseline') {
    assert.equal(run.status, 1); assert.equal(result.stats.failures, 1);
    assert.match(result.failures[0].fullTitle, /nested DigestAlgorithm element count/);
  } else { assert.equal(run.status, 0); assert.equal(result.stats.failures, 0); }
  console.log(JSON.stringify({ variant, exitCode: run.status, stats: result.stats, pending: result.pending.map(test => test.fullTitle) }));
}

function seal() {
  const before = JSON.parse(fs.readFileSync(path.join(evidence, 'protected-before.json')));
  assert.deepEqual(fingerprints(), before, 'Protected active files changed');
  const baseline = path.join(work, 'baseline');
  const candidate = path.join(work, 'candidate');
  const changed = tree(baseline).filter(file => fileHash(file) !== fileHash(path.join(candidate, path.relative(baseline, file))))
    .map(file => path.relative(baseline, file).replaceAll('\\', '/'));
  assert.deepEqual(changed, ['lib/rsa.js']);
  assert.equal(fs.readFileSync(path.join(candidate, 'lib/rsa.js'), 'utf8').replaceAll('\r\n', '\n'),
    fs.readFileSync(path.join(work, 'upstream-rsa.js'), 'utf8').replaceAll('\r\n', '\n'));
  const baselineCheck = JSON.parse(fs.readFileSync(path.join(evidence, 'baseline.json')));
  const candidateCheck = JSON.parse(fs.readFileSync(path.join(evidence, 'candidate.json')));
  const upstreamBaseline = JSON.parse(fs.readFileSync(path.join(evidence, 'upstream-baseline.json')));
  const upstreamCandidate = JSON.parse(fs.readFileSync(path.join(evidence, 'upstream-candidate.json')));
  assert.equal(baselineCheck.failed, 0); assert.equal(candidateCheck.failed, 0);
  assert.equal(upstreamBaseline.stats.failures, 1); assert.equal(upstreamCandidate.stats.failures, 0);
  json('completion.json', { task: 'B06', checkedAt: new Date().toISOString(), commit, changed,
    harness: { path: relative(__filename), sha256: fileHash(__filename) },
    baselineChecks: baselineCheck.passed, candidateChecks: candidateCheck.passed,
    upstreamBaselineFailures: upstreamBaseline.failures, upstreamCandidateStats: upstreamCandidate.stats,
    matchesPinnedUpstreamCandidate: true, protectedFiles: before,
    status: 'ISOLATED_CANDIDATE_ONLY_NOT_INSTALLED',
    boundary: 'Unmerged upstream candidate; reproducible package-manager integration and all actual consumers still require acceptance. No advisory suppression, production/risk approval, build, publish, account or backend change.' });
  console.log('Candidate matches pinned upstream code; protected files unchanged. Not installed.');
}

const [mode, variant] = process.argv.slice(2);
Promise.resolve(mode === 'prepare' ? prepare() : mode === 'check' ? check(variant) : mode === 'upstream' ? upstreamCheck(variant) : mode === 'seal' ? seal() : Promise.reject(new Error('Use prepare, check/upstream baseline|candidate, or seal')))
  .catch(error => { console.error(error.message); process.exitCode = 1; });
