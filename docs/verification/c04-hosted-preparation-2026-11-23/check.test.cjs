'use strict';

// Exercises the new verifier against real HTTP responses on loopback. Application
// JavaScript is served as bytes only; no browser, backend or external host is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const {candidate, loadArtifact, validateBaseUrl, checkRemote, hash} = require('./check.cjs');

async function main() {
  const artifact = loadArtifact();
  const requests = new Map(artifact.requests.map(r => [r.requestPath, r]));
  const js = artifact.requests.find(r => r.file.includes('/entry-'));
  const notices = artifact.requests.find(r => r.file === 'legal/third-party-notices.json');
  const asset = artifact.requests.find(r => r.file.endsWith('.ttf'));
  let mode = 'normal';
  let requestCount = 0;
  let redirectedRequests = 0;
  const server = http.createServer((req, res) => {
    requestCount++;
    if (req.url === '/redirect-target') { redirectedRequests++; res.writeHead(200); res.end('not followed'); return; }
    const expected = requests.get(req.url);
    if (!expected) {res.writeHead(404); res.end(); return;}
    let bytes = artifact.buffers.get(expected.file);
    let contentType = expected.mimeTypes[0];
    const headers = {...artifact.headers};
    if (mode === 'html-instead-of-js' && req.url === js.requestPath) { bytes = artifact.buffers.get('index.html'); contentType = 'text/html'; }
    if (mode === 'html-instead-of-notices' && req.url === notices.requestPath) { bytes = artifact.buffers.get('index.html'); contentType = 'text/html'; }
    if (mode === 'stale-root' && req.url === '/') {bytes = Buffer.from(bytes); bytes[bytes.length - 1] ^= 1;}
    if (mode === 'corrupt-js' && req.url === js.requestPath) {bytes = Buffer.from(bytes); bytes[bytes.length - 1] ^= 1;}
    if (mode === 'missing-asset' && req.url === asset.requestPath) {res.writeHead(404); res.end(); return;}
    if (mode === 'missing-header' && req.url === '/') delete headers['x-content-type-options'];
    if (mode === 'redirect' && req.url === '/') {res.writeHead(302, {Location: '/redirect-target'}); res.end(); return;}
    if (mode === 'stale-deep-link' && req.url === '/profile') {bytes = Buffer.from(bytes); bytes[0] ^= 1;}
    if (mode === 'gzip') { bytes = zlib.gzipSync(bytes); headers['Content-Encoding'] = 'gzip'; }
    res.writeHead(200, {...headers, 'Content-Type': contentType, 'Content-Length': bytes.length});
    res.end(bytes);
  });
  await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
  const origin = 'http://127.0.0.1:' + server.address().port;
  const cases = [];
  try {
    for (const [scenario, error, failedPath] of [
      ['normal', null, null],
      ['gzip', null, null],
      ['html-instead-of-js', 'CONTENT_TYPE_MISMATCH', js.requestPath],
      ['html-instead-of-notices', 'CONTENT_TYPE_MISMATCH', notices.requestPath],
      ['stale-root', 'BODY_HASH_MISMATCH', '/'],
      ['corrupt-js', 'BODY_HASH_MISMATCH', js.requestPath],
      ['missing-asset', 'HTTP_STATUS_404', asset.requestPath],
      ['missing-header', 'DEPLOYMENT_HEADERS_MISMATCH', '/'],
      ['redirect', 'HTTP_STATUS_302', '/'],
      ['stale-deep-link', 'BODY_HASH_MISMATCH', '/profile'],
    ]) {
      mode = scenario;
      const before = requestCount;
      const result = await checkRemote(artifact, origin);
      assert.equal(result.passed, error === null, scenario);
      assert.equal(result.environment, 'loopback-test');
      if (error) {
        assert.equal(result.checks.at(-1).error, error, scenario);
        assert.equal(result.checks.at(-1).path, failedPath, scenario);
        assert.equal(result.checks.filter(c => !c.passed).length, 1);
      } else {
        assert.equal(result.completedRequests, 52);
        assert.equal(result.checks.filter(c => c.kind === 'entry-shell').length, 4);
        assert.equal(result.checks.filter(c => c.kind === 'asset').length, 48);
      }
      assert.equal(requestCount - before, result.completedRequests, 'No hidden retry');
      assert.equal(redirectedRequests, 0, 'Redirect must not be followed');
      cases.push({scenario, result: 'PASS', requests: result.completedRequests, expectedFailure: error, rejectedPath: failedPath});
    }
    for (const url of ['https://kurdlove-beta.pages.dev', 'https://example.com', 'https://preview.kurdlove-beta.pages.dev/path', 'https://preview.kurdlove-beta.pages.dev?token=example', 'https://user:example@preview.kurdlove-beta.pages.dev']) {
      assert.throws(() => validateBaseUrl(url));
    }
    assert.equal(validateBaseUrl('https://c04-8072c9e.kurdlove-beta.pages.dev').environment, 'hosted-preview');
    cases.push({scenario:'preview-origin-boundary', result:'PASS', rejectedOrigins:5, networkRequests:0});
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  const receipt = {
    format:'kurdlove.c04-hosted-checker-verification.v1',taskIds:['C04'],at:new Date().toISOString(),candidate,
    result:'PASS_NEW_VERIFIER_LOOPBACK_CASES',cases,caseCount:cases.length,
    localPackageFiles:artifact.manifest.packagedFiles.length,contentSetSha256:artifact.contentSetSha256,
    httpRequests:requestCount,externalNetworkRequests:0,redirectedRequests,serverStopped:!server.listening,
    source:{checkerSha256:hash(fs.readFileSync(path.join(__dirname,'check.cjs'))),testSha256:hash(fs.readFileSync(__filename))},
    applicationJavaScriptExecuted:false,appUserJourneysRepeated:0,newUserJourneysApproved:[],
    limit:'Tests the new static verifier and deliberate simulated faults, not the hosted service or app acceptance.',
  };
  const output=process.argv[2];
  if(output) fs.writeFileSync(path.resolve(output),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(receipt,null,2));
}

main().catch(error=>{console.error(error);process.exitCode=1;});
