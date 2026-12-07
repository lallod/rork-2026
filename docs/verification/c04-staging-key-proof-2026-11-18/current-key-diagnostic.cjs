'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {decodePublicKey} = require('./check.cjs');
const sha = value => createHash('sha256').update(value).digest('hex');
const project = 'jajzwkfwuoxkvisvznet';
const endpoint = `https://${project}.supabase.co/rest/v1/`;
const legacyHash = '722640fb5c164322369f7a88d11113fe96d22f2e6fa9616069310d5546cd7e28';
const publicHash = '385cc08d78166d82c5791bd2f89aa0abc512ada7bb65174e9080d18972e1cbe6';
const output = path.join(__dirname, 'current-key-diagnostic.json');
assert(!fs.existsSync(output), 'One diagnostic; no automatic repeats');
const publicKey = process.env.C04_PUBLIC_KEY;
assert(typeof publicKey === 'string' && publicKey.startsWith('sb_publishable_') && sha(publicKey) === publicHash,
  'Only the public key observed in the staging dashboard is allowed');
const {Entry} = require('@napi-rs/keyring');
const legacyKey = new Entry('kurdlove-supabase-anon', project).getPassword();
decodePublicKey(legacyKey, legacyHash);
const result = {format: 'kurdlove.c04-current-public-key-diagnostic.v1', taskIds: ['C04'],
  startedAt: new Date().toISOString(), project, endpoint, requests: [],
  dashboardObservation: {legacyKeySha256: legacyHash, legacyMatchesBothLocalPackages: true,
    disableLegacyKeysButtonVisible: true, currentPublicKeySha256: publicHash,
    publicKeyAlreadyExisted: true, secretKeyRevealed: false, settingsChanged: false},
  memberDataRead: false, successfulSchemaBodyRead: false, rawErrorBodyRetained: false,
  automaticRetries: 0, appCodeChanged: false, providerSettingsChanged: false};

async function request(label, bearer) {
  assert(result.requests.length < 2);
  const headers = {apikey: publicKey, Accept: 'application/openapi+json', 'Cache-Control': 'no-cache'};
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  const response = await fetch(endpoint, {method: 'GET', redirect: 'error', headers, signal: AbortSignal.timeout(20000)});
  const record = {label, method: 'GET', status: response.status, redirected: response.redirected,
    requestId: response.headers.get('sb-request-id'), at: new Date().toISOString(), errorCode: null,
    knownReason: null, errorBodyBytes: 0, errorBodySha256: null};
  // Read bounded error diagnostics only; a successful schema is deliberately not consumed.
  if (response.status >= 400 && response.headers.get('content-type')?.includes('application/json')) {
    const reader = response.body.getReader(), chunks = [];
    try {
      for (;;) {
        const item = await reader.read(); if (item.done) break;
        record.errorBodyBytes += item.value.byteLength;
        assert(record.errorBodyBytes <= 8192, 'Error-only diagnostic limit exceeded');
        chunks.push(Buffer.from(item.value));
      }
    } finally {await reader.cancel();}
    const bytes = Buffer.concat(chunks), data = JSON.parse(bytes);
    record.errorBodySha256 = sha(bytes);
    if (typeof data.code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(data.code)) record.errorCode = data.code;
    const message = typeof data.message === 'string' ? data.message : '';
    record.knownReason = /^invalid api key\.?$/i.test(message) ? 'invalid-api-key'
      : /JWT|signature|token/i.test(message) ? 'jwt-or-token-error' : 'unclassified-error-raw-text-withheld';
  } else if (response.body) await response.body.cancel();
  result.requests.push(record);
  return record;
}

async function main() {
  try {
    const publicOnly = await request('current-publishable-key-without-bearer', null);
    if (publicOnly.status === 200) await request('current-publishable-key-with-candidate-legacy-bearer', legacyKey);
    result.result = 'DIAGNOSTIC_ONLY_NOT_ACCEPTANCE';
  } catch (error) {
    result.result = 'DIAGNOSTIC_STOPPED';
    result.error = {name: error.name, code: error.code || error.cause?.code || null};
    process.exitCode = 1;
  } finally {
    result.finishedAt = new Date().toISOString();
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
    console.log(JSON.stringify(result));
  }
}
main();
