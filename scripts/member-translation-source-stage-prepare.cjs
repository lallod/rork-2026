const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { buildSourcePackage } = require('./member-translation-source-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const STAGING_REF = 'jajzwkfwuoxkvisvznet';
const SLUG = 'b01-source-host-probe';
const SOURCE_EVIDENCE = 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-known-names-2026-10-18.json';
const FIXTURE = 'scripts/fixtures/member-translation-stage-source-probe.mjs';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function assessRemote(functions, secrets) {
  assert.ok(Array.isArray(functions) && functions.length > 0, 'Complete function inventory required');
  const seen = new Set();
  const inventory = functions.map(row => {
    assert.ok(row && typeof row.slug === 'string' && typeof row.id === 'string');
    assert.ok(typeof row.name === 'string' && typeof row.status === 'string');
    assert.ok(Number.isInteger(row.version) && row.version > 0);
    assert.equal(typeof row.verify_jwt, 'boolean');
    assert.match(row.ezbr_sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isFinite(row.updated_at));
    assert.ok(!seen.has(row.slug), 'Duplicate function metadata');
    assert.ok(row.slug !== SLUG && row.name !== SLUG, 'Refuse replacement of an existing probe');
    seen.add(row.slug);
    return { slug: row.slug, id: row.id, name: row.name, status: row.status, version: row.version,
      verify_jwt: row.verify_jwt, ezbr_sha256: row.ezbr_sha256, updated_at: row.updated_at };
  }).sort((a, b) => a.slug.localeCompare(b.slug));
  assert.ok(Array.isArray(secrets) && secrets.length > 0, 'Secret-name inventory required');
  const names = secrets.map(row => {
    assert.ok(row && typeof row.name === 'string' && row.name.length > 0);
    return row.name;
  }).sort();
  assert.equal(new Set(names).size, names.length, 'Duplicate secret names');
  assert.ok(names.includes('SUPABASE_URL') && names.includes('SUPABASE_SERVICE_ROLE_KEY'));
  return { functions: inventory, functionsSha256: hash(JSON.stringify(inventory)),
    secretNames: names, secretNamesSha256: hash(JSON.stringify(names)), secretCount: names.length };
}

function validateOutput(output) {
  const destination = path.resolve(output);
  assert.ok(destination.startsWith(path.join(ROOT, 'tmp/b01-source-stage-')),
    'Use a new isolated staging-preparation directory');
  assert.equal(path.dirname(destination), path.join(ROOT, 'tmp'));
  assert.ok(!fs.existsSync(destination), 'Preserve existing artifacts');
  return destination;
}

function credentialVerifier(key, role = 'service_role') {
  assert.ok(typeof key === 'string' && key.length > 80 && key.length <= 4096, 'Existing staging key unavailable');
  const parts = key.split('.');
  assert.ok(parts.length === 3 && parts.every(part => /^[A-Za-z0-9_-]+$/.test(part)), 'A legacy JWT key is required');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.ok(claims.ref === STAGING_REF && claims.role === role, 'Existing key project or role mismatch');
  assert.ok(Number.isFinite(claims.exp) && claims.exp * 1000 > Date.now() + 300000, 'Existing key expiry invalid');
  return hash(key);
}

async function buildStagePackage({ output, projectRef, notBefore, expiresAt, serviceKeySha256 }) {
  assert.equal(projectRef, STAGING_REF, 'Only the existing staging project is permitted');
  assert.match(serviceKeySha256 || '', /^[a-f0-9]{64}$/, 'An existing-key verifier is required, never a raw key');
  const begin = Date.parse(notBefore), end = Date.parse(expiresAt);
  assert.ok(Number.isFinite(begin) && Number.isFinite(end) && end > begin && end - begin <= 86400000,
    'An explicit window of at most 24 hours is required');
  const destination = validateOutput(output);
  const old = JSON.parse(fs.readFileSync(path.join(ROOT, SOURCE_EVIDENCE), 'utf8'));
  const samples = old.regressions.find(item => item.name === 'local-source').output.samples;
  const cases = Object.fromEntries(samples.map(({ language, text }) => [language, text]));
  assert.deepEqual(Object.keys(cases), ['en', 'nb', 'ckb']);
  const packaged = await buildSourcePackage(path.join(destination, 'source-package'));
  const sourceSha256 = packaged.manifest.files.find(file => file.name === 'source-host.mjs').sha256;
  assert.equal(sourceSha256, old.artifact.manifest.files[0].sha256, 'Already-tested source bytes must be unchanged');
  const config = { projectRef, slug: SLUG, notBefore, expiresAt, sourceSha256, serviceKeySha256, cases };
  const folder = `supabase/functions/${SLUG}`;
  const files = new Map();
  for (const file of packaged.manifest.files) files.set(`${folder}/${file.name}`,
    fs.readFileSync(path.join(packaged.destination, file.name)));
  files.set(`${folder}/probe.mjs`, fs.readFileSync(path.join(ROOT, FIXTURE)));
  files.set(`${folder}/index.ts`, Buffer.from([
    "import { createSourceProbe } from './probe.mjs';",
    `const config = ${JSON.stringify(config)};`,
    'Deno.serve(createSourceProbe({ config, env: name => Deno.env.get(name),',
    "  loadSource: async () => (await import('./source-host.mjs')).getPackagedTranslationSource(),",
    '  runtime: () => Deno.version, memoryUsage: () => Deno.memoryUsage(),',
    '}));', '',
  ].join('\n')));
  files.set('supabase/config.toml', Buffer.from(`project_id = "${STAGING_REF}"\n\n`
    + `[functions.${SLUG}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${SLUG}/index.ts"\n`
    + `static_files = ["./functions/${SLUG}/NOTICE.txt", "./functions/${SLUG}/LICENSE.fasttext.txt", "./functions/${SLUG}/LICENSE.wasm-package.txt"]\n`));
  const artifacts = [...files].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: hash(bytes) }));
  assert.ok(artifacts.reduce((sum, file) => sum + file.bytes, 0) < 4 * 1024 * 1024);
  const manifest = { taskId: 'B01', format: 'b01-source-staging-probe-v2', projectRef,
    slug: SLUG, notBefore, expiresAt, sourceSha256, artifacts, artifactsSha256: hash(JSON.stringify(artifacts)),
    sourceEvidence: SOURCE_EVIDENCE, fixtureSha256: hash(fs.readFileSync(path.join(ROOT, FIXTURE))),
    deploymentApproved: false, deploymentPerformed: false, hostedAcceptance: false, verifyJwt: true,
    newSecrets: [], sqlIncluded: false, providerCalls: 0, acceptsMemberInput: false,
    auth: 'Existing staging service-role key only, pinned SHA-256 verifier with constant-work comparison; platform JWT check stays enabled.',
    credentialVerifierIncluded: true, credentialIncluded: false,
    limits: ['Only three fixed synthetic EN/NB/CKB texts; no request text, database or external network calls.',
      'Two successful attempts at most per isolate; this is not a durable global quota.',
      'Absolute expiry is checked before and after work; the endpoint still must be removed after the test.',
      'The elapsed-time guard does not preempt synchronous CPU; hosted supervisor policy remains unverified.',
      'Memory samples are observations, not proof of a hosted allocation ceiling or peak usage.'],
    requiredBeforeDeployment: ['Owner approval for this exact new staging function and finite test/cleanup scope.',
      'Fresh metadata must match the retained-function and secret-name baseline; probe slug must still be absent.',
      'Exact package hashes, nonexpired time window, existing staging key bindings, and JWT=true verified.'],
    requiredAfterDeployment: ['Record platform deployment hash/version; all retained functions and secret names unchanged.',
      'At most six sequential HTTP requests: unauthenticated, anon-key, and invalid-input rejection plus two fixed source runs.',
      'No automatic retries, load test, model change, app activation, SQL or production changes.',
      'Delete only the newly created probe after reconciling its exact deployment identity; recheck absence and baseline.'],
  };
  for (const [file, bytes] of files) {
    const target = path.join(destination, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
  }
  fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return { destination, manifest };
}

function readCli(binary, args) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const name of Object.keys(env)) if (name.startsWith('SUPABASE_')) delete env[name];
  const result = spawnSync(binary, args, { cwd: ROOT, env, encoding: 'utf8', windowsHide: true,
    timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  assert.ok(result.status === 0 && !result.error, 'Read-only CLI request failed; no deployment attempted');
  return result.stdout.trim();
}

async function main(args) {
  assert.equal(args.length, 10);
  assert.deepEqual(args.filter((_, index) => index % 2 === 0),
    ['--staging-read-only', '--cli', '--not-before', '--expires', '--out']);
  assert.equal(args[1], STAGING_REF);
  assert.ok(Date.parse(args[5]) <= Date.now() && Date.parse(args[7]) > Date.now());
  validateOutput(args[9]);
  const binary = path.resolve(args[3]);
  assert.ok(fs.statSync(binary).isFile());
  const cliVersion = readCli(binary, ['--version']);
  const functions = JSON.parse(readCli(binary, ['functions', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
  const secrets = JSON.parse(readCli(binary, ['secrets', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
  const baseline = assessRemote(functions, secrets);
  const { Entry } = require('@napi-rs/keyring');
  const existingKey = new Entry('kurdlove-supabase-service-role', STAGING_REF).getPassword();
  const serviceKeySha256 = credentialVerifier(existingKey);
  const apiKeys = JSON.parse(readCli(binary, ['projects', 'api-keys', '--project-ref', STAGING_REF, '--output', 'json']));
  assert.ok(Array.isArray(apiKeys) && apiKeys.some(row => row.name === 'service_role' && row.api_key === existingKey),
    'Protected local key does not match the current staging API catalog; no package prepared');
  const credentialBinding = { existingProtectedKeyMatchesApiCatalog: true, projectAndRoleValidated: true,
    runtimeServiceMetadataDigestMatchesKey: secrets.find(row => row.name === 'SUPABASE_SERVICE_ROLE_KEY')?.value === serviceKeySha256,
    runtimeUrlMetadataDigestMatchesExactStagingUrl: secrets.find(row => row.name === 'SUPABASE_URL')?.value === hash(`https://${STAGING_REF}.supabase.co`),
    rawKeysRecorded: false, individualSecretMetadataDigestsRecorded: false, newKeysCreated: false };
  const prepared = await buildStagePackage({ output: args[9], projectRef: args[1], notBefore: args[5], expiresAt: args[7], serviceKeySha256 });
  const preflight = { at: new Date().toISOString(), taskId: 'B01', mode: 'read-only-staging-metadata',
    projectRef: STAGING_REF, cliVersion, ...baseline, credentialBinding, probeAlreadyPresent: false,
    deploymentPerformed: false, secretValuesRecorded: false };
  fs.writeFileSync(path.join(prepared.destination, 'preflight.json'), JSON.stringify(preflight, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: true, destination: path.relative(ROOT, prepared.destination),
    retainedFunctions: baseline.functions.length, artifactsSha256: prepared.manifest.artifactsSha256,
    expiresAt: prepared.manifest.expiresAt, deploymentPerformed: false }));
}

module.exports = { buildStagePackage, assessRemote, validateOutput, credentialVerifier, readCli, STAGING_REF, SLUG, FIXTURE };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
