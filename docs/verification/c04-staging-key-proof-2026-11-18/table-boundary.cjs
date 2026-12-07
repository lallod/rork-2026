'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {decodePublicKey, tamperSignature, acceptedPair} = require('./check.cjs');
const root = path.resolve(__dirname, '../../..');
const project = 'jajzwkfwuoxkvisvznet';
const candidate = '66a8fe67e5dec480d6da10bdccef09c9888d6e6f';
const endpoint = `https://${project}.supabase.co/rest/v1/app_content_blocks?select=id&limit=0`;
const publicKeyHash = '722640fb5c164322369f7a88d11113fe96d22f2e6fa9616069310d5546cd7e28';
const output = path.join(__dirname, 'table-boundary.json');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = value => createHash('sha256').update(value).digest('hex');

function requestOptions(apiKey, bearer) {
  return {method: 'HEAD', redirect: 'error', headers: {
    apikey: apiKey, Authorization: `Bearer ${bearer}`, Accept: 'application/json', 'Cache-Control': 'no-cache',
  }};
}

async function runPair(key, fetcher) {
  const requests = [];
  for (const [label, bearer] of [['candidate-public-key', key], ['one-signature-bit-changed', tamperSignature(key)]]) {
    const response = await fetcher(endpoint, {...requestOptions(key, bearer), signal: AbortSignal.timeout(20000)});
    if (response.body) await response.body.cancel();
    requests.push({label, method: 'HEAD', endpoint, at: new Date().toISOString(), status: response.status,
      redirected: response.redirected, requestId: response.headers.get('sb-request-id'), responseBodyRead: false});
    if (label === 'candidate-public-key' && (response.status !== 200 || response.redirected)) break;
  }
  return {requests, passed: requests.length === 2 && acceptedPair(...requests)};
}

async function main() {
  assert(!fs.existsSync(output), 'One corrected test; preserve earlier receipts and do not repeat automatically');
  const logProof = json(path.join(__dirname, 'filtered-log-result.json'));
  assert(logProof.filterVerifiedBeforeRun && logProof.rowsReturned === 3);
  assert(logProof.rows.every(row => row.error === 'UNAUTHORIZED_INVALID_API_KEY_TYPE'));
  const prior = json(path.join(__dirname, 'attempt-01.json'));
  assert(prior.candidate === candidate && prior.stage === 'two-fixed-head-requests');
  // Reuse the already completed artifact binding; only its evidence hashes are checked.
  for (const ref of prior.references) assert(sha(read(ref.file)) === ref.sha256, 'Prior binding receipt changed');
  const result = {format: 'kurdlove.c04-corrected-public-key-boundary.v1', taskIds: ['C04'],
    startedAt: new Date().toISOString(), candidate, project, publicKeySha256: publicKeyHash,
    endpoint, requests: [], result: 'NOT_ACCEPTED', automaticRetries: 0,
    replacesInvalidProbe: '/rest/v1/ OpenAPI root requires an elevated key and is not a public-key acceptance endpoint.',
    requestDesign: {method: 'HEAD', limit: 0, countRequested: false, apiKeyHeaderIdentical: true,
      jwtHeaderAndClaimsIdentical: true, changedSignatureBits: 1, memberDataRead: false, responseBodyRead: false},
    boundaries: {appCodeChanged: false, build: false, install: false, providerSettingsChanged: false,
      keyRotation: false, serviceRoleUsed: false, email: false, purchase: false, push: false, publication: false,
      newUserJourneysApproved: []},
    limits: ['Proves only server acceptance of this public key and rejection of a one-bit-invalid bearer on the named Data API path.',
      'Does not approve member sessions, table RLS behavior, OAuth, hosted routes, Android user journeys, iOS, production or complete C04.'],
    references: []};
  try {
    const {Entry} = require('@napi-rs/keyring');
    const key = new Entry('kurdlove-supabase-anon', project).getPassword();
    decodePublicKey(key, publicKeyHash);
    const check = await runPair(key, fetch);
    result.requests = check.requests;
    result.result = check.passed ? 'PASS_PUBLIC_KEY_ACCEPTANCE_AND_INVALID_BEARER_REJECTION' : 'NOT_ACCEPTED';
    if (!check.passed) process.exitCode = 1;
  } catch (error) {
    result.error = {name: error.name, code: error.code || error.cause?.code || null};
    process.exitCode = 1;
  } finally {
    result.finishedAt = new Date().toISOString();
    for (const file of ['filtered-log-result.json', 'attempt-01.json', 'table-boundary.cjs', 'table-boundary.test.cjs']) {
      const full = path.join(__dirname, file);
      result.references.push({file: path.relative(root, full).replaceAll('\\', '/'), sha256: sha(read(full))});
    }
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
    console.log(JSON.stringify({result: result.result, statuses: result.requests.map(item => item.status),
      requests: result.requests.length, memberDataRead: false, appCodeChanged: false}));
  }
}

module.exports = {endpoint, requestOptions, runPair};
if (require.main === module) main();
