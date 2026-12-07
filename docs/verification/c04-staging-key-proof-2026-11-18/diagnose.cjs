'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {decodePublicKey} = require('./check.cjs');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const resultFile = path.join(__dirname, 'root-diagnostic.json');
assert(!fs.existsSync(resultFile), 'One bounded diagnostic; no automatic repeat');
const initial = JSON.parse(read(path.join(__dirname, 'attempt-01.json')));
assert.equal(initial.requests.length, 1); assert.equal(initial.requests[0].status, 401);
const binding = JSON.parse(read('docs/verification/c04-consolidated-package-2026-11-18/web/preflight.json'));
const project = 'jajzwkfwuoxkvisvznet';
const {Entry} = require('@napi-rs/keyring');
const key = new Entry('kurdlove-supabase-anon', project).getPassword();
decodePublicKey(key, binding.stagingPublicKey.sha256);

async function main() {
  const response = await fetch(initial.requests[0].endpoint, {method: 'GET', redirect: 'error',
    headers: {apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/openapi+json'}, signal: AbortSignal.timeout(20000)});
  let errorCode = null, knownReason = null, errorBodyBytes = 0, bodyHash = null;
  if (response.status >= 400 && response.headers.get('content-type')?.includes('application/json')) {
    const reader = response.body.getReader(), chunks = [];
    try {
      for (;;) {
        const item = await reader.read(); if (item.done) break;
        errorBodyBytes += item.value.byteLength;
        assert(errorBodyBytes <= 8192, 'Diagnostic body exceeds the fixed error-only limit');
        chunks.push(Buffer.from(item.value));
      }
    } finally {await reader.cancel();}
    const body = Buffer.concat(chunks); bodyHash = sha(body);
    const data = JSON.parse(body);
    if (typeof data.code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(data.code)) errorCode = data.code;
    const message = typeof data.message === 'string' ? data.message : '';
    if (/^invalid api key\.?$/i.test(message)) knownReason = 'invalid-api-key';
    else if (/permission denied for schema/i.test(message)) knownReason = 'schema-permission-denied';
    else if (/permission denied for (?:table|function)/i.test(message)) knownReason = 'database-permission-denied';
    else if (/JWT|signature|token/i.test(message)) knownReason = 'jwt-or-token-error';
    else knownReason = 'unclassified-error-raw-text-withheld';
  } else if (response.body) await response.body.cancel();
  const result = {format: 'kurdlove.c04-public-key-root-diagnostic.v1', taskIds: ['C04'], at: new Date().toISOString(),
    candidate: binding.candidate, endpoint: initial.requests[0].endpoint, method: 'GET', status: response.status,
    publicKeySha256: binding.stagingPublicKey.sha256, requestId: response.headers.get('sb-request-id'),
    errorCode, knownReason, errorBodyBytes, errorBodySha256: bodyHash, rawErrorBodyRetained: false,
    successfulSchemaBodyRead: false, memberDataRead: false, requests: 1, automaticRetries: 0,
    noSettingsOrDataChanges: true, result: 'DIAGNOSTIC_ONLY_NOT_ACCEPTANCE'};
  fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result));
}
main().catch(error => {console.error(JSON.stringify({result: 'DIAGNOSTIC_STOPPED', errorType: error.name, code: error.code || error.cause?.code || null})); process.exitCode = 1;});
