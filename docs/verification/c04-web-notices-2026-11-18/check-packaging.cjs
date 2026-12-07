'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const mode = process.argv[2];
assert(['baseline', 'verify'].includes(mode));
const read = file => fs.readFileSync(path.resolve(root, file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rel = file => path.relative(root, file).replaceAll('\\', '/');
const builderFile = 'scripts/build-kurdlove-beta-pages.cjs';
const payloadFile = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const builder = read(builderFile), payload = read(payloadFile);
const bindingFile = 'docs/verification/c04-notices147-2026-11-18/source-candidate.json';
const binding = JSON.parse(read(bindingFile));
assert.equal(hash(payload), binding.candidate.changes.find(item => item.file === payloadFile).sha256);
const base = path.resolve(root, 'tmp/c04-web-notices-20261118', mode);
assert(!fs.existsSync(base), 'Preserve completed test output');
const results = [];
const write = (file, bytes) => {fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, bytes);};
function fixture(name, options = {}) {
  const dir = path.join(base, name), expo = path.join(dir, 'rork-2026-main/expo');
  write(path.join(dir, builderFile), builder);
  if (!options.missing) write(path.join(dir, payloadFile), options.invalid ? '{not-json' : payload);
  if (options.actual) fs.cpSync(path.resolve(root, 'rork-2026-main/expo/dist'), path.join(expo, 'dist'), {recursive: true});
  else {
    write(path.join(expo, 'dist/index.html'), '<!doctype html><script src="/app.js"></script>');
    write(path.join(expo, 'dist/app.js'), 'const font="/assets/node_modules/icons/FontAwesome.abc123.ttf";');
    write(path.join(expo, 'dist/assets/node_modules/icons/FontAwesome.abc123.ttf'), 'fixture-font');
    write(path.join(expo, 'dist/_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
    write(path.join(expo, 'dist/_redirects'), '/* /index.html 200\n');
  }
  if (options.exported) write(path.join(expo, 'dist/legal/third-party-notices.json'), options.stale ? '{}' : payload);
  const out = path.join(dir, '.tmp/kurdlove-beta-pages');
  // The packager removes only its fixed output directory within this new fixture.
  assert(out.startsWith(base + path.sep));
  write(path.join(out, 'preserve-on-invalid-input.txt'), 'unchanged');
  const run = spawnSync(process.execPath, [path.join(dir, builderFile)], {cwd: dir, encoding: 'utf8', timeout: 120000});
  assert(!run.error, run.error?.message);
  return {dir, out, expo, run};
}
function files(dir, prefix = '') {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const name = prefix + entry.name, full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full, name + '/') : [{file: name, bytes: fs.statSync(full).size, sha256: hash(fs.readFileSync(full))}];
  }).sort((a, b) => a.file.localeCompare(b.file));
}
async function main() {
  if (mode === 'baseline') {
    const before = fixture('missing-notice');
    assert.equal(before.run.status, 0, before.run.stderr);
    assert(!fs.existsSync(path.join(before.out, 'legal/third-party-notices.json')));
    results.push({name: 'Existing successful Pages packaging omits Android notice payload', result: 'REPRODUCED', buildExit: 0});
  } else {
    for (const [name, options] of [['plain-export', {}], ['already-exported', {exported: true}]]) {
      const tested = fixture(name, options);
      assert.equal(tested.run.status, 0, tested.run.stderr);
      assert.deepEqual(fs.readFileSync(path.join(tested.out, 'legal/third-party-notices.json')), payload);
      assert(fs.readFileSync(path.join(tested.out, 'app.js'), 'utf8').includes('/vendor_modules/'));
      results.push({name, result: 'PASS', noticeBytes: payload.length, noticeSha256: hash(payload)});
    }
    for (const [name, options] of [['missing-payload', {missing: true}], ['invalid-payload', {invalid: true}], ['stale-exported-payload', {exported: true, stale: true}]]) {
      const tested = fixture(name, options);
      assert.notEqual(tested.run.status, 0);
      assert.equal(fs.readFileSync(path.join(tested.out, 'preserve-on-invalid-input.txt'), 'utf8'), 'unchanged');
      results.push({name, result: 'PASS', invalidInputRejectedBeforeOutputReplacement: true});
    }
    const sourceDir = path.resolve(root, 'rork-2026-main/expo/dist');
    const sourceBefore = files(sourceDir);
    const actual = fixture('existing-export', {actual: true});
    assert.equal(actual.run.status, 0, actual.run.stderr);
    assert.deepEqual(files(sourceDir), sourceBefore);
    const packaged = path.join(actual.out, 'legal/third-party-notices.json');
    assert.deepEqual(fs.readFileSync(packaged), payload);
    const server = http.createServer((req, res) => {
      if (req.url !== '/legal/third-party-notices.json') {res.writeHead(404); res.end(); return;}
      res.writeHead(200, {'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff'});
      res.end(fs.readFileSync(packaged));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/legal/third-party-notices.json`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/json');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload);
    } finally {await new Promise(resolve => server.close(resolve));}
    const manifest = path.join(__dirname, 'existing-export-manifest.json');
    fs.writeFileSync(manifest, JSON.stringify({source: rel(sourceDir), files: sourceBefore, packaged: rel(actual.out), packagedFiles: files(actual.out)}, null, 2) + '\n', {flag: 'wx'});
    results.push({name: 'Actual existing export packaged with byte-identical notice and local HTTP retrieval', result: 'PASS',
      sourceFiles: sourceBefore.length, manifest: rel(manifest), manifestSha256: hash(fs.readFileSync(manifest)),
      currentCandidateWebBuildAcceptance: false, note: 'Existing web export reused as packaging input, not rebuilt or asserted to be the current source candidate. Local HTTP proves file bytes, not hosted Cloudflare routing.'});
  }
  assert.equal(hash(read(payloadFile)), hash(payload));
  for (const change of binding.candidate.changes) assert.equal(hash(read(path.join(binding.candidate.directory, change.file))), change.sha256);
  assert.equal(hash(read(binding.android.apk.file)), binding.android.apk.sha256);
  const record = {format: 'kurdlove.c04-web-notice-packaging.v1', taskIds: ['B06', 'C04'], at: new Date().toISOString(), mode,
    result: mode === 'baseline' ? 'MISSING_WEB_NOTICE_REPRODUCED' : 'TARGETED_WEB_PACKAGING_CHECKS_PASS', results,
    inputs: [{file: builderFile, sha256: hash(builder)}, {file: payloadFile, sha256: hash(payload)}, {file: bindingFile, sha256: hash(read(bindingFile))}],
    retainedCandidate: binding.candidate.commit, androidCandidateUnchanged: true,
    limits: ['No current-candidate web build or hosted deployment acceptance.', 'No IPA or physical iOS acceptance.',
      'Existing notice payload is not full license clearance; unresolved license/terms and platform-specific contents remain open.'],
    boundaries: {production: false, upload: false, purchase: false, email: false, providerAccess: false, appUserJourneysRepeated: 0, newUserJourneysApproved: []}};
  fs.writeFileSync(path.join(__dirname, mode + '.json'), JSON.stringify(record, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify({mode, result: record.result, checks: results.length}));
}
main().catch(error => {console.error(error.stack); process.exitCode = 1;});
