'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/b06-forge-canonical-20261017');
const evidence = path.join(root, 'docs/verification/b06-forge-canonical-2026-10-17');
const installed = path.join(root, 'rork-2026-main/expo/node_modules/node-forge');
const commit = '889cee0901659df2379f4153be322a45c6f202b5';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fileHash = file => hash(fs.readFileSync(file));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const protectedPaths = [
  'package.json', 'pnpm-lock.yaml', 'docs/plan-lock.json',
  'rork-2026-main/expo/package.json', 'rork-2026-main/expo/package-lock.json',
  'rork-2026-main/expo/.env', 'rork-2026-main/expo/eas.json',
  'patches/node-forge@1.4.0.patch',
  'rork-2026-main/expo/patches/node-forge+1.4.0.patch',
  'rork-2026-main/expo/build-support/verify-forge-patch.cjs',
  'tmp/b02-online-web-test-r2-20261017.zip',
];
const fingerprints = () => [...protectedPaths.map(p => path.join(root, p)),
  path.join(installed, 'lib/rsa.js')].map(file => ({ path: relative(file), sha256: fileHash(file) }));
function json(name, value) {
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
function tree(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    assert(!entry.isSymbolicLink());
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? tree(file) : [file];
  }).sort();
}
async function prepare() {
  assert(!fs.existsSync(work), 'Keep prior experiments intact');
  require('../rork-2026-main/expo/build-support/verify-forge-patch.cjs').verifyForgeRoot(installed);
  json('protected-before.json', fingerprints());
  for (const variant of ['baseline', 'candidate']) {
    fs.cpSync(installed, path.join(work, variant), { recursive: true, force: false, errorOnExist: true });
    fs.mkdirSync(path.join(work, variant, 'tests/unit'), { recursive: true });
  }
  const assets = [];
  for (const file of ['lib/rsa.js', 'tests/unit/rsa.js', 'tests/unit/asn1.js', 'tests/unit/x509.js', 'tests/unit/csr.js']) {
    const url = `https://raw.githubusercontent.com/digitalbazaar/forge/${commit}/${file}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    assert(response.ok, `${file}: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (file.startsWith('tests/')) {
      for (const variant of ['baseline', 'candidate']) {
        fs.writeFileSync(path.join(work, variant, file), bytes, { flag: 'wx' });
      }
    } else {
      fs.writeFileSync(path.join(work, 'upstream-rsa.js'), bytes, { flag: 'wx' });
      fs.copyFileSync(path.join(work, 'upstream-rsa.js'), path.join(work, 'candidate', file));
    }
    assets.push({ file, url, sha256: hash(bytes), size: bytes.length });
  }
  json('source.json', { task: 'B06', checkedAt: new Date().toISOString(), commit,
    pullRequest: 'https://github.com/digitalbazaar/forge/pull/1160', upstreamMerged: false,
    priorEvidence: 'docs/verification/b06-forge-candidate-2026-10-14/integration-completion.json',
    baseline: 'Already installed count-only local backport; not the original unpatched package.', assets });
  console.log('Prepared isolated baseline and pinned canonical candidate. No active package changed.');
}

function check(variant, directory) {
  assert(['baseline', 'candidate', 'installed'].includes(variant));
  const dir = directory ? path.resolve(directory) : path.join(work, variant);
  const forge = require(dir);
  const results = [];
  const test = (name, run) => {
    try { run(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  };
  const a = forge.asn1;
  const node = (type, value, constructed = false) => a.create(a.Class.UNIVERSAL, type, constructed, value);
  const message = 'B06 canonical DigestInfo regression; synthetic only';
  const digest = (algorithm = 'sha256', text = message) => forge.md[algorithm].create().update(text);
  function info(bytes, { parameters = '', omit = false, extras = [], outer = [], algorithm = 'sha256' } = {}) {
    const children = [node(a.Type.OID, a.oidToDer(forge.oids[algorithm]).getBytes())];
    if (!omit) children.push(node(a.Type.NULL, parameters));
    children.push(...extras);
    return a.toDer(node(a.Type.SEQUENCE,
      [node(a.Type.SEQUENCE, children, true), node(a.Type.OCTETSTRING, bytes), ...outer], true)).getBytes();
  }
  const accepted = (key, bytes, signature, options) => {
    try { return key.verify(bytes, signature, undefined, options); } catch { return false; }
  };
  for (const e of [3, 65537]) {
    const pair = forge.pki.rsa.generateKeyPair({ bits: 2048, e });
    const bytes = digest().digest().getBytes();
    const normal = info(bytes);
    const malformed = [
      ['nonempty NULL', info(bytes, { parameters: 'x'.repeat(100) })],
      ['long-form outer length', normal[0] + '\x81' + normal.slice(1)],
      ['long-form inner length', normal[0] + String.fromCharCode(normal.charCodeAt(1) + 1) + normal[2] + '\x81' + normal.slice(3)],
    ];
    for (const [name, encoded] of malformed) {
      test(`e=${e} ${name}: ${variant === 'baseline' ? 'reproduced acceptance' : 'rejected'}`, () => {
        assert.equal(accepted(pair.publicKey, bytes, pair.privateKey.sign(encoded, null)), variant === 'baseline');
      });
    }
    for (const [name, encoded] of [
      ['extra inner element', info(bytes, { extras: [node(a.Type.OCTETSTRING, 'test')] })],
      ['non-NULL parameter', info(bytes, { omit: true, extras: [node(a.Type.OCTETSTRING, 'test')] })],
      ['extra outer element', info(bytes, { outer: [node(a.Type.NULL, '')] })],
      ['trailing data', normal + '\x05\x00'],
    ]) {
      test(`e=${e} ${name} remains rejected`, () => {
        assert(!accepted(pair.publicKey, bytes, pair.privateKey.sign(encoded, null)));
      });
    }
    test(`e=${e} optional empty NULL and absent parameter remain valid`, () => {
      for (const omit of [false, true]) assert(accepted(pair.publicKey, bytes, pair.privateKey.sign(info(bytes, { omit }), null)));
    });
    test(`e=${e} wrong digest remains rejected`, () => {
      assert(!accepted(pair.publicKey, digest('sha256', 'different').digest().getBytes(), pair.privateKey.sign(digest())));
    });
    for (const algorithm of ['sha1', 'sha256', 'sha384', 'sha512', 'md5']) {
      test(`e=${e} ${algorithm} Forge and Node/OpenSSL interoperability`, () => {
        const input = Buffer.from(message);
        const privatePem = forge.pki.privateKeyToPem(pair.privateKey);
        const publicPem = forge.pki.publicKeyToPem(pair.publicKey);
        const signature = crypto.sign(algorithm, input, privatePem);
        assert(pair.publicKey.verify(digest(algorithm).digest().getBytes(), signature.toString('binary')));
        const forgeSignature = pair.privateKey.sign(digest(algorithm));
        assert(crypto.verify(algorithm, input, publicPem, Buffer.from(forgeSignature, 'binary')));
      });
    }
    test(`e=${e} MD5 missing required NULL remains rejected`, () => {
      const md5 = digest('md5').digest().getBytes();
      assert(!accepted(pair.publicKey, md5, pair.privateKey.sign(info(md5, { algorithm: 'md5', omit: true }), null)));
    });
    test(`e=${e} PSS and OAEP round trips`, () => {
      const pss = () => forge.pss.create({ md: forge.md.sha256.create(), mgf: forge.mgf.mgf1.create(forge.md.sha256.create()), saltLength: 32 });
      assert(pair.publicKey.verify(bytes, pair.privateKey.sign(digest(), pss()), pss()));
      assert.equal(pair.privateKey.decrypt(pair.publicKey.encrypt(message, 'RSA-OAEP'), 'RSA-OAEP'), message);
    });
    // Redirect only Forge in the existing Expo signing consumer, without installing the candidate.
    const consumerFile = path.join(root, 'rork-2026-main/expo/node_modules/@expo/code-signing-certificates/build/main.js');
    const consumerModule = { exports: {} };
    const consumerRequire = createRequire(consumerFile);
    vm.runInThisContext(`(function(require,module,exports){${fs.readFileSync(consumerFile, 'utf8')}\n})`, { filename: consumerFile })
      (name => name === 'node-forge' ? forge : consumerRequire(name), consumerModule, consumerModule.exports);
    const expo = consumerModule.exports;
    const certificate = expo.generateSelfSignedCodeSigningCertificate({ keyPair: pair,
      validityNotBefore: new Date(Date.now() - 60000), validityNotAfter: new Date(Date.now() + 3600000),
      commonName: 'B06 canonical synthetic certificate' });
    test(`e=${e} Expo certificate, manifest, PEM and CSR`, () => {
      expo.validateSelfSignedCertificate(certificate, pair);
      const pemRoundTrip = expo.convertCertificatePEMToCertificate(expo.convertCertificateToCertificatePEM(certificate));
      expo.validateSelfSignedCertificate(pemRoundTrip, pair);
      const signed = expo.signBufferRSASHA256AndVerify(pair.privateKey, certificate, Buffer.from(message));
      assert(crypto.verify('sha256', Buffer.from(message), forge.pki.publicKeyToPem(pair.publicKey), Buffer.from(signed, 'base64')));
      const csr = expo.generateCSR(pair, 'B06 canonical synthetic CSR');
      assert(expo.convertCSRPEMToCSR(expo.convertCSRToCSRPEM(csr)).verify());
    });
    test(`e=${e} Expo nonempty NULL certificate: ${variant === 'baseline' ? 'reproduced acceptance' : 'rejected'}`, () => {
      const copy = expo.convertCertificatePEMToCertificate(expo.convertCertificateToCertificatePEM(certificate));
      copy.signature = pair.privateKey.sign(info(copy.md.digest().getBytes(), { parameters: 'x'.repeat(100) }), null);
      let valid = true;
      try { expo.validateSelfSignedCertificate(copy, pair); } catch { valid = false; }
      assert.equal(valid, variant === 'baseline');
    });
  }
  const result = { task: 'B06', variant, checkedAt: new Date().toISOString(), commit,
    directory: relative(dir), rsaSha256: fileHash(path.join(dir, 'lib/rsa.js')),
    tests: results, passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).length,
    boundary: 'Synthetic generated keys and signed malformed encodings only, not a real-world signature-forgery demonstration. Baseline acceptance is a defect, not a security pass. No account, live certificate or network mutation.' };
  const suffix = variant === 'installed' ? '-' + hash(relative(dir)).slice(0, 8) : '';
  json(`${variant}${suffix}.json`, result);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.failed ? 1 : 0;
}

function upstreamCheck(variant) {
  assert(['baseline', 'candidate'].includes(variant));
  const runner = path.join(root, 'tmp/b06-forge-candidate-20261014/runner/node_modules/mocha/bin/mocha.js');
  const args = [runner, '--reporter', 'json', '--timeout', '30000', '--no-config', '--no-package',
    ...['rsa', 'asn1', 'x509', 'csr'].map(name => path.join(work, variant, `tests/unit/${name}.js`))];
  const run = spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8', timeout: 180000,
    maxBuffer: 16 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'test' } });
  if (run.error) {
    json(`upstream-${variant}-tool-error-${Date.now()}.json`, { task: 'B06', at: new Date().toISOString(),
      error: run.error.message, code: run.error.code, status: 'RUNNER_NOT_STARTED' });
    throw run.error;
  }
  fs.writeFileSync(path.join(evidence, `upstream-${variant}-completed.log`), run.stdout + '\n' + run.stderr, { flag: 'wx' });
  const report = JSON.parse(run.stdout);
  const result = { task: 'B06', checkedAt: new Date().toISOString(), variant, commit, exitCode: run.status,
    runnerSha256: fileHash(runner), stats: report.stats, pending: report.pending.map(t => t.fullTitle),
    failures: report.failures.map(t => ({ name: t.fullTitle, message: t.err.message })),
    passed: report.passes.map(t => t.fullTitle) };
  json(`upstream-${variant}.json`, result);
  console.log(JSON.stringify({ variant, exitCode: run.status, stats: report.stats, failures: result.failures }));
  if (variant === 'candidate') assert.equal(run.status, 0);
}

function seal() {
  assert.deepEqual(fingerprints(), JSON.parse(fs.readFileSync(path.join(evidence, 'protected-before.json'))));
  const baseline = path.join(work, 'baseline');
  const candidate = path.join(work, 'candidate');
  const changed = tree(baseline).filter(file => fileHash(file) !== fileHash(path.join(candidate, path.relative(baseline, file))))
    .map(file => path.relative(baseline, file).replaceAll('\\', '/'));
  assert.deepEqual(changed, ['lib/rsa.js']);
  const read = name => JSON.parse(fs.readFileSync(path.join(evidence, name)));
  const checks = ['baseline.json', 'candidate.json'].map(read);
  for (const result of checks) assert.equal(result.failed, 0);
  const upstream = read('upstream-candidate.json');
  assert.equal(upstream.stats.failures, 0);
  json('isolated-completion.json', { task: 'B06', at: new Date().toISOString(), commit,
    status: 'ISOLATED_CANONICAL_CANDIDATE_VERIFIED_NOT_INSTALLED', changed,
    baselineChecks: checks[0].passed, candidateChecks: checks[1].passed,
    upstreamBaseline: read('upstream-baseline.json').stats, upstreamCandidate: upstream.stats,
    protectedFilesUnchanged: true, harnessSha256: fileHash(__filename),
    boundary: 'Only the count-only Forge evidence is superseded by reproduced encoding gaps. Braces/cache, app UI, Android 34, published beta, accounts and backend are untouched. No official release or complete crypto certification claimed.' });
  console.log('Isolated canonical candidate sealed. Active package has not changed.');
}
const [mode, variant, directory] = process.argv.slice(2);
Promise.resolve(mode === 'prepare' ? prepare() : mode === 'check' ? check(variant, directory) : mode === 'upstream' ? upstreamCheck(variant) : mode === 'seal' ? seal() : Promise.reject(new Error('Use prepare, check, upstream or seal')))
  .catch(error => { console.error(error.stack); process.exitCode = 1; });
