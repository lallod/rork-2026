'use strict';

// Read-only binding check for the already built C04 candidate. This never deploys
// or executes the application. No URL means no network requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

const root = path.resolve(__dirname, '../../..');
const candidate = '8072c9e2bebadc14652feae7eac475df9fbb8830';
const manifestFile = 'docs/verification/c04-final-entrances-2026-11-19/web/artifact-manifest.json';
const manifestSha256 = '311920943bee7d48a3e406e267233aaafd657fa8adbb0945db79f4af9fd3c916';
const controlFiles = new Set(['_headers', '_redirects']);
const entryPaths = ['/', '/welcome', '/auth?mode=login', '/profile'];
const mimeTypes = {
  '.html': ['text/html'],
  '.js': ['text/javascript', 'application/javascript', 'application/x-javascript'],
  '.css': ['text/css'],
  '.json': ['application/json'],
  '.webmanifest': ['application/manifest+json', 'application/json'],
  '.png': ['image/png'],
  '.ico': ['image/x-icon', 'image/vnd.microsoft.icon'],
  '.ttf': ['font/ttf', 'application/x-font-ttf', 'application/x-font-truetype', 'application/octet-stream'],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function listFiles(directory, prefix = '') {
  const files = [];
  for (const item of fs.readdirSync(directory, {withFileTypes: true})) {
    assert(!item.isSymbolicLink(), 'Unexpected link in frozen package');
    const name = prefix + item.name;
    if (item.isDirectory()) files.push(...listFiles(path.join(directory, item.name), name + '/'));
    else { assert(item.isFile(), 'Unexpected package entry'); files.push(name); }
  }
  return files.sort();
}

function loadArtifact() {
  const raw = fs.readFileSync(path.join(root, manifestFile));
  assert.equal(hash(raw), manifestSha256, 'Original package manifest changed');
  const manifest = JSON.parse(raw);
  assert.equal(manifest.candidate, candidate);
  const directory = path.resolve(root, manifest.packaged);
  assert(directory.startsWith(root + path.sep), 'Package outside workspace');
  assert(!fs.lstatSync(directory).isSymbolicLink(), 'Package root is a link');
  assert.equal(manifest.packagedFiles.length, 51);
  assert.deepEqual(listFiles(directory), manifest.packagedFiles.map(f => f.file).sort(), 'Package file set changed');
  const buffers = new Map();
  for (const file of manifest.packagedFiles) {
    assert(file.file && !file.file.includes('\\') && !file.file.split('/').some(p => p === '..' || p === '.' || !p));
    assert(!file.file.endsWith('.map'), 'Unexpected source map');
    const fullPath = path.resolve(directory, file.file);
    assert(fullPath.startsWith(directory + path.sep));
    const bytes = fs.readFileSync(fullPath);
    assert.equal(bytes.length, file.bytes, 'Local size mismatch: ' + file.file);
    assert.equal(hash(bytes), file.sha256, 'Local hash mismatch: ' + file.file);
    buffers.set(file.file, bytes);
  }
  const headers = {};
  const headerLines = buffers.get('_headers').toString('utf8').trim().split(/\r?\n/);
  assert.equal(headerLines.shift(), '/*', 'Review changed header scope');
  for (const line of headerLines) {
    const match = /^\s+([^:]+):\s*(.+)$/.exec(line);
    assert(match, 'Review changed header syntax');
    headers[match[1].toLowerCase()] = match[2];
  }
  assert.equal(buffers.get('_redirects').toString('utf8').trim(), '/* /index.html 200');
  const index = manifest.packagedFiles.find(f => f.file === 'index.html');
  const requests = entryPaths.map(requestPath => ({...index, requestPath, kind: 'entry-shell'}));
  for (const file of manifest.packagedFiles) {
    if (!controlFiles.has(file.file) && file.file !== 'index.html') {
      requests.push({...file, requestPath: '/' + file.file.split('/').map(encodeURIComponent).join('/'), kind: 'asset'});
    }
  }
  for (const request of requests) {
    request.mimeTypes = mimeTypes[path.extname(request.file)];
    assert(request.mimeTypes?.length, 'Review unknown MIME type: ' + request.file);
  }
  const contentSetSha256 = hash(Buffer.from(manifest.packagedFiles.map(f => `${f.file}\t${f.bytes}\t${f.sha256}`).sort().join('\n') + '\n'));
  return {directory, manifest, buffers, headers, requests, contentSetSha256};
}

function validateBaseUrl(value) {
  const url = new URL(value);
  assert(!url.username && !url.password && !url.search && !url.hash && url.pathname === '/', 'Use an origin URL without credentials, path or query');
  const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  const preview = url.protocol === 'https:' && !url.port && /^[a-z0-9-]+\.kurdlove-beta\.pages\.dev$/.test(url.hostname);
  assert(loopback || preview, 'Only a loopback test or a separately approved kurdlove-beta preview origin is allowed');
  return {url, environment: loopback ? 'loopback-test' : 'hosted-preview'};
}

async function checkResponse(artifact, base, request, timeoutMs) {
  const result = {path: request.requestPath, file: request.file, kind: request.kind, expectedSha256: request.sha256};
  let response;
  try {
    response = await fetch(new URL(request.requestPath, base.url), {
      method: 'GET', redirect: 'manual', credentials: 'omit',
      headers: {'Cache-Control': 'no-cache', Accept: request.mimeTypes.join(', ')},
      signal: AbortSignal.timeout(timeoutMs),
    });
    result.httpStatus = response.status;
    result.contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (response.status !== 200) result.error = 'HTTP_STATUS_' + response.status;
    else if (!request.mimeTypes.includes(result.contentType)) result.error = 'CONTENT_TYPE_MISMATCH';
    else {
      const missingHeaders = Object.entries(artifact.headers).filter(([name, value]) => response.headers.get(name) !== value).map(([name]) => name);
      if (missingHeaders.length) { result.error = 'DEPLOYMENT_HEADERS_MISMATCH'; result.headerNames = missingHeaders; }
    }
    if (result.error) {
      await response.body?.cancel();
      return {...result, passed: false};
    }
    const digest = createHash('sha256');
    let bytes = 0;
    // Fetch yields decoded bytes, so compressed transfer sizes are not compared
    // with the original file's length. Stop oversized/fallback responses early.
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > request.bytes) { result.error = 'BODY_SIZE_MISMATCH'; break; }
      digest.update(chunk);
    }
    result.bytes = bytes;
    if (!result.error && bytes !== request.bytes) result.error = 'BODY_SIZE_MISMATCH';
    if (!result.error) {
      result.sha256 = digest.digest('hex');
      if (result.sha256 !== request.sha256) result.error = 'BODY_HASH_MISMATCH';
    }
  } catch (error) {
    result.error = 'REQUEST_FAILED';
    result.errorType = error.name;
  }
  return {...result, passed: !result.error};
}

async function checkRemote(artifact, value, {timeoutMs = 15000} = {}) {
  const base = validateBaseUrl(value);
  const checks = [];
  for (const request of artifact.requests) {
    const check = await checkResponse(artifact, base, request, timeoutMs);
    checks.push(check);
    if (!check.passed) break;
  }
  const passed = checks.length === artifact.requests.length && checks.every(c => c.passed);
  return {
    format: 'kurdlove.c04-static-candidate-check.v1', taskIds: ['C04'], at: new Date().toISOString(),
    candidate, environment: base.environment, origin: base.url.origin,
    result: passed ? (base.environment === 'loopback-test' ? 'LOOPBACK_STATIC_BINDING_MATCH' : 'HOSTED_STATIC_BINDING_MATCH') : 'STATIC_BINDING_FAILED',
    passed, expectedRequests: artifact.requests.length, completedRequests: checks.length, checks,
    browserOrApplicationExecuted: false, newUserJourneysApproved: [],
    limit: 'Static bytes, content types, response headers and entry shells only; not routing inside the app, login, backend, native or full C04 acceptance.',
  };
}

function localReceipt(artifact) {
  return {
    format: 'kurdlove.c04-hosted-preparation.v1', taskIds: ['C04'], at: new Date().toISOString(),
    result: 'LOCAL_PACKAGE_READY_HOSTED_NOT_RUN', candidate,
    package: artifact.manifest.packaged, manifest: {file: manifestFile, sha256: manifestSha256},
    contentSetSha256: artifact.contentSetSha256,
    packagedFiles: artifact.manifest.packagedFiles.length,
    packagedBytes: artifact.manifest.packagedFiles.reduce((n, f) => n + f.bytes, 0),
    publiclyServedFiles: artifact.manifest.packagedFiles.length - controlFiles.size,
    deploymentControlFiles: [...controlFiles], entryShellPaths: entryPaths,
    plannedGetRequests: artifact.requests.length,
    deployment: {existingProject: 'kurdlove-beta',mode: 'preview',suggestedBranch: 'c04-8072c9e',approvedUrl: null,performed: false,requiresSeparateAuthorization: true},
    ordinaryDeployCommand: {script: 'beta:web:deploy',rebuildsWorkingTree: true,targetsBranch: 'main',used: false},
    requiredHeaders: artifact.headers,
    probe: {script: 'docs/verification/c04-hosted-preparation-2026-11-23/check.cjs',argumentsAfterAuthorizedDeployment: ['--url', '<approved preview origin>'],credentials: false,redirectsFollowed: false},
    boundaries: {networkRequests: 0,appCodeChanged: false,rebuilt: false,installed: false,published: false,providerChanges: false,appUserJourneysRepeated: 0,newUserJourneysApproved: []},
  };
}

async function main() {
  const args = process.argv.slice(2);
  const options = {};
  while (args.length) {
    const flag = args.shift();
    assert(['--url', '--output'].includes(flag) && args.length && !options[flag], 'Usage: node check.cjs [--url <approved preview origin>] [--output <new receipt path>]');
    options[flag] = args.shift();
  }
  const artifact = loadArtifact();
  const receipt = options['--url'] ? await checkRemote(artifact, options['--url']) : localReceipt(artifact);
  const text = JSON.stringify(receipt, null, 2) + '\n';
  if (options['--output']) fs.writeFileSync(path.resolve(options['--output']), text, {flag: 'wx'});
  console.log(text);
  if (receipt.passed === false) process.exitCode = 1;
}

module.exports = {candidate, loadArtifact, validateBaseUrl, checkRemote, localReceipt, hash};
if (require.main === module) main().catch(error => {console.error(error.message); process.exitCode = 1;});
