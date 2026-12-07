'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const project = 'jajzwkfwuoxkvisvznet';
const endpoint = `https://${project}.supabase.co/rest/v1/`;
const candidate = '66a8fe67e5dec480d6da10bdccef09c9888d6e6f';
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = file => ({file: path.relative(root, path.resolve(root, file)).replaceAll('\\', '/'), sha256: sha(read(file))});

function decodePublicKey(token, expectedHash, nowSeconds = Date.now() / 1000) {
  assert.equal(typeof token, 'string');
  // Never include key bytes in assertion output.
  assert(sha(token) === expectedHash, 'Public key differs from candidate evidence');
  const parts = token.split('.');
  assert(parts.length === 3 && parts.every(part => /^[A-Za-z0-9_-]+$/.test(part)), 'JWT format required');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
  assert(header.alg === 'HS256', 'Expected the existing HS256 public key, not a signing-key migration');
  assert(claims.ref === project && claims.role === 'anon' && !claims.sub, 'Only the exact staging public-anon key is allowed');
  assert(Number.isFinite(claims.exp) && claims.exp > nowSeconds, 'Public key must not be expired');
  assert(!claims.nbf || claims.nbf <= nowSeconds, 'Public key not yet valid');
  const signature = Buffer.from(parts[2], 'base64url');
  assert(signature.length === 32, 'Expected an HS256 signature');
  return {parts, header, claims};
}

function tamperSignature(token) {
  const parts = token.split('.');
  assert(parts.length === 3);
  const signature = Buffer.from(parts[2], 'base64url');
  assert(signature.length === 32);
  signature[0] ^= 1;
  const modified = [...parts.slice(0, 2), signature.toString('base64url')].join('.');
  assert(modified !== token && modified.split('.').slice(0, 2).join('.') === parts.slice(0, 2).join('.'));
  return modified;
}

function requestOptions(apiKey, bearer) {
  return {method: 'HEAD', redirect: 'error', headers: {apikey: apiKey, Authorization: `Bearer ${bearer}`,
    Accept: 'application/openapi+json', 'Cache-Control': 'no-cache'}};
}

function acceptedPair(original, tampered) {
  return original.status === 200 && tampered.status === 401 && !original.redirected && !tampered.redirected
    && original.responseBodyRead === false && tampered.responseBodyRead === false;
}

async function main() {
  const attempt = process.argv[2];
  assert(/^[0-9]{2}$/.test(attempt || ''), 'Explicit attempt number required');
  const resultFile = path.join(__dirname, `attempt-${attempt}.json`);
  assert(!fs.existsSync(resultFile), 'No automatic repeat or replacement of an earlier attempt');
  const startedAt = new Date().toISOString();
  const requests = [];
  let stage = 'artifact-binding';
  const references = [];
  const packageDir = 'docs/verification/c04-consolidated-package-2026-11-18/';
  try {
    const completion = json(packageDir + 'completion.json');
    assert.equal(completion.result, 'LOCAL_ANDROID_AND_WEB_CONSOLIDATED_NOTICE_PACKAGE_PASS');
    assert.equal(completion.candidate, candidate);
    for (const item of completion.references) {
      assert.equal(sha(read(item.file)), item.sha256, 'Prior package evidence changed: ' + item.file);
    }
    const android = json(packageDir + 'android/artifact-check.json');
    const signing = json(packageDir + 'android/signing.json');
    const webManifest = json(packageDir + 'web/artifact-manifest.json');
    const preflight = json(packageDir + 'web/preflight.json');
    const expo = json('docs/verification/c04-candidate146-github-2026-11-17/environment-expo-identity.json');
    assert.equal(sha(read(signing.apk)), signing.sha256);
    assert.equal(webManifest.candidate, candidate);
    assert.equal(preflight.candidate, candidate);
    assert.equal(preflight.previewEnvironment.EXPO_PUBLIC_SUPABASE_URL, `https://${project}.supabase.co`);
    assert.equal(preflight.stagingPublicKey.sha256, expo.environments.preview.publicKey.sha256);
    const expectedHash = preflight.stagingPublicKey.sha256;
    stage = 'named-public-key-read';
    const {Entry} = require('@napi-rs/keyring');
    const key = new Entry('kurdlove-supabase-anon', project).getPassword();
    const decoded = decodePublicKey(key, expectedHash);
    const changed = tamperSignature(key);
    stage = 'embedded-key-binding';
    const bundleFile = 'tmp/c04-notices148/android/app/build/generated/assets/react/release/index.android.bundle';
    const bundle = read(bundleFile);
    const bundleEntry = android.archiveEntries.find(item => item.entry === 'assets/index.android.bundle');
    assert.equal(sha(bundle), bundleEntry.sha256);
    assert(bundle.includes(Buffer.from(key)), 'Actual APK-bound bundle must contain the same public key');
    const webKeyFiles = [];
    for (const item of webManifest.packagedFiles.filter(item => item.file.endsWith('.js'))) {
      const file = path.join(webManifest.packaged, item.file), bytes = read(file);
      assert.equal(sha(bytes), item.sha256, item.file);
      if (bytes.includes(Buffer.from(key))) webKeyFiles.push(evidence(file));
    }
    assert(webKeyFiles.length > 0, 'Actual web package must contain the same public key');
    for (const file of [packageDir + 'completion.json', packageDir + 'android/artifact-check.json', packageDir + 'android/signing.json',
      packageDir + 'web/preflight.json', packageDir + 'web/artifact-manifest.json',
      'docs/verification/c04-candidate146-github-2026-11-17/environment-expo-identity.json', __filename]) references.push(evidence(file));
    stage = 'two-fixed-head-requests';
    async function head(label, bearer) {
      assert(requests.length < 2, 'At most two requests; no retry');
      const began = new Date().toISOString();
      const response = await fetch(endpoint, {...requestOptions(key, bearer), signal: AbortSignal.timeout(20000)});
      const challenge = response.headers.get('www-authenticate') || '';
      const record = {label, startedAt: began, finishedAt: new Date().toISOString(), method: 'HEAD', endpoint,
        status: response.status, redirected: response.redirected, contentType: response.headers.get('content-type'),
        bearerChallengePresent: /^Bearer\b/i.test(challenge), invalidTokenChallenge: /error="?invalid_token\b/i.test(challenge),
        requestId: response.headers.get('sb-request-id'), responseBodyRead: false};
      if (response.body) await response.body.cancel();
      requests.push(record);
      return record;
    }
    const original = await head('candidate-public-key', key);
    assert(original.status === 200, 'Original key was not accepted; stop before the negative control');
    const tampered = await head('one-signature-bit-changed', changed);
    assert(acceptedPair(original, tampered), 'Expected original 200 and tampered bearer 401');
    const result = {format: 'kurdlove.c04-staging-public-key-boundary.v1', taskIds: ['C04'], startedAt,
      finishedAt: new Date().toISOString(), result: 'PASS_CANDIDATE_PUBLIC_KEY_SERVER_ACCEPTANCE_AND_SIGNATURE_DELTA_REJECTION',
      candidate, project, publicKey: {sha256: expectedHash, algorithm: decoded.header.alg, role: decoded.claims.role,
        matchesRecordedExpoPreviewKey: true, storedOrPrinted: false, privateSigningSecretRead: false},
      artifactBinding: {androidVersion: signing.versionCode, apk: evidence(signing.apk), apkBundle: evidence(bundleFile),
        keyPresentInApkBoundBundle: true, webKeyFiles, keyPresentInActualWebPackage: true},
      test: {apiKeyHeaderIdentical: true, jwtHeaderAndClaimsIdentical: true, changedSignatureBits: 1,
        requests, memberDataRead: false, schemaBodyRead: false, serviceRoleUsed: false, automaticRetries: 0},
      interpretation: 'The same public-anon key embedded in both local artifacts is accepted by the exact staging Data API, while a bearer differing only by one signature bit is rejected. Server-side behavioral evidence, not independent offline HMAC verification.',
      limits: ['Does not test member sessions, RLS table policies, OAuth providers, production, all Supabase services or hosted browser/native journeys.',
        'Does not establish future key lifetime, least-privileged operator access, independent cryptographic verification or full C04/M1 acceptance.'],
      boundaries: {appCodeChanged: false, build: false, mobileInstall: false, accountLogin: false, memberDataMutation: false,
        providerSettingsChanged: false, keyRotation: false, privateAuthKeysRead: false, email: false, purchase: false, publication: false, newUserJourneysApproved: []},
      documentation: ['https://supabase.com/docs/guides/getting-started/api-keys', 'https://supabase.com/docs/guides/auth/signing-keys',
        'https://docs.postgrest.org/en/stable/references/auth.html#jwt-signature-verification', 'https://docs.postgrest.org/en/stable/references/api/openapi.html'],
      references};
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
    console.log(JSON.stringify({result: result.result, candidate, androidVersion: signing.versionCode, statuses: requests.map(item => item.status), requests: requests.length, memberDataRead: false}));
  } catch (error) {
    fs.writeFileSync(resultFile, JSON.stringify({format: 'kurdlove.c04-staging-public-key-boundary.v1', taskIds: ['C04'], startedAt,
      finishedAt: new Date().toISOString(), result: 'NOT_ACCEPTED', candidate, stage, requests, references,
      error: {name: error.name, code: error.code || error.cause?.code || null}, rawErrorWithheld: true, automaticRetry: false,
      next: 'Inspect this bounded failure; never widen access, repeat without new information or mark the control passed.'}, null, 2) + '\n', {flag: 'wx'});
    console.error(JSON.stringify({result: 'NOT_ACCEPTED', stage, errorType: error.name, code: error.code || error.cause?.code || null, requestsCompleted: requests.length}));
    process.exitCode = 1;
  }
}

module.exports = {decodePublicKey, tamperSignature, requestOptions, acceptedPair};
if (require.main === module) main();
