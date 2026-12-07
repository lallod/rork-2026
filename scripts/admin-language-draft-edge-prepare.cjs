const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { buildBundle } = require('./admin-language-draft-stage-bundle.cjs');
const { validateBundle } = require('./admin-language-draft-stage-runtime-check.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const SLUGS = Object.freeze(['c02-language-draft-command', 'c02-language-draft-read']);
const GATE = 'C02_LANGUAGE_DRAFT_STAGING_ENABLED';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function assessRemote(functions, secrets) {
  assert.ok(Array.isArray(functions) && functions.length > 0, 'A complete function inventory is required');
  const seen = new Set();
  const inventory = functions.map(row => {
    assert.ok(row && typeof row.slug === 'string' && typeof row.id === 'string');
    assert.ok(typeof row.name === 'string' && typeof row.status === 'string');
    assert.ok(Number.isInteger(row.version) && row.version > 0);
    assert.equal(typeof row.verify_jwt, 'boolean');
    assert.match(row.ezbr_sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isFinite(row.updated_at));
    assert.ok(!seen.has(row.slug), 'Duplicate function metadata');
    seen.add(row.slug);
    assert.ok(!SLUGS.includes(row.slug) && !SLUGS.includes(row.name), 'Candidate already exists; refuse replacement');
    return { slug: row.slug, id: row.id, name: row.name, status: row.status, version: row.version,
      verify_jwt: row.verify_jwt, ezbr_sha256: row.ezbr_sha256, updated_at: row.updated_at };
  }).sort((a, b) => a.slug.localeCompare(b.slug));
  assert.ok(Array.isArray(secrets) && secrets.length > 0, 'A complete secret-name inventory is required');
  const names = new Set();
  for (const row of secrets) {
    assert.ok(row && typeof row.name === 'string' && row.name.length > 0);
    assert.ok(!names.has(row.name), 'Duplicate secret metadata');
    names.add(row.name);
  }
  assert.ok(!names.has(GATE), 'Candidate gate exists; do not deploy or modify its value');
  // Never persist secret values or individual digests, even when a CLI calls them "value".
  return { functions: inventory, functionsSha256: hash(JSON.stringify(inventory)),
    secretNamesSha256: hash(JSON.stringify([...names].sort())), secretCount: names.size, candidateGatePresent: false };
}

function buildEdgePackage() {
  const original = buildBundle();
  const files = new Map([...original.files].filter(([file]) => !file.endsWith('.sql') && file !== 'supabase/config.toml'));
  let config = `project_id = "${STAGING_REF}"\n`;
  for (const slug of SLUGS) {
    config += `\n[functions.${slug}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${slug}/index.ts"\nstatic_files = ["./functions/${slug}/deno.lock"]\n`;
  }
  files.set('supabase/config.toml', Buffer.from(config));
  const artifacts = [...files].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: hash(bytes) }));
  return { files, manifest: {
    format: 'kurdlove.c02-language-edge-preparation.v1', task: 'C02', projectRef: STAGING_REF,
    baseArtifactsSha256: original.manifest.artifactsSha256, artifacts, artifactsSha256: hash(JSON.stringify(artifacts)),
    deploymentApproved: false, deploymentPerformed: false, deployedEdgeAcceptance: false, realAuthMfaHttpAcceptance: false,
    selectionEnabled: true, runtimeGateEnabled: false, verifyJwt: true,
    difference: 'Only CLI selection config changes; SQL is omitted. All application sources and dependency files remain byte-identical. The runtime gate must stay absent.',
    lockCaveat: 'Explicit static_files ensure lock files are uploaded. Hosted lock-v5 parsing and frozen-lock enforcement still require separate server verification; file presence alone does not prove either.',
    requiredBeforeDeployment: ['Explicit approval for only these two new staging functions.',
      'Fresh function inventory: both candidate names absent, retained functions unchanged.',
      'Fresh secret-name inventory: candidate gate absent.', 'Revalidate exact package bytes and existing disabled SQL receipt.'],
    requiredAfterDeployment: ['Independently list both candidate functions and verify JWT metadata.',
      'Compare all retained function metadata and secret names.',
      'Unauthenticated requests rejected; valid staging-key requests return the default-off 503 without invoking the handler.',
      'Independently recheck closed RPC permissions and unchanged protected database state.',
      'Do not retry an uncertain upload until remote state is reconciled; do not delete or overwrite other functions.'],
  } };
}

function deploymentCommands(workdir) {
  return SLUGS.map(slug => ['functions', 'deploy', slug, '--project-ref', STAGING_REF, '--use-api', '--workdir', workdir]);
}

function prepareOutput(argv) {
  const out = outputPath(argv);
  assert.ok(out.startsWith(path.join(ROOT, 'tmp/c02-language-edge-package') + path.sep), 'Use a new isolated Edge preparation directory');
  return out;
}

function readCli(binary, args) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const key of Object.keys(env)) if (/^(?:SUPABASE_|C02_LANGUAGE_)|^ADMIN_REQUIRE_MFA$/.test(key)) delete env[key];
  const result = spawnSync(binary, args, { cwd: ROOT, env, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  assert.ok(result.status === 0 && !result.error, 'Read-only Supabase CLI request failed; no deployment attempted');
  return result.stdout.trim();
}

function parseInventory(text) {
  try { return JSON.parse(text); }
  catch { throw new Error('Supabase metadata was not valid JSON; no deployment attempted'); }
}

function writePrepared(out, bundle, remote, version) {
  prepareOutput(['--out', out]);
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of bundle.files) {
    const target = path.join(out, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
  }
  const manifest = { ...bundle.manifest, commandsRequiringApproval: deploymentCommands(out) };
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  const report = { ok: true, checkedAt: new Date().toISOString(), projectRef: STAGING_REF, cliVersion: version,
    scope: 'Read-only hosted metadata and isolated local preparation. No deployed runtime proof.',
    ...remote, artifactsSha256: manifest.artifactsSha256, baseArtifactsSha256: manifest.baseArtifactsSha256,
    deploymentPerformed: false, deployedEdgeAcceptance: false, realAuthMfaHttpAcceptance: false };
  fs.writeFileSync(path.join(out, 'preflight.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  return report;
}

function main(argv) {
  assert.equal(argv.length, 6, 'Use --cli <installed binary> --bundle <unchanged inactive package> --out <new isolated directory>');
  assert.equal(argv[0], '--cli'); assert.equal(argv[2], '--bundle'); assert.equal(argv[4], '--out');
  const out = prepareOutput(argv.slice(4)), base = validateBundle(argv[3]);
  const binary = path.resolve(argv[1]); assert.ok(fs.statSync(binary).isFile());
  const version = readCli(binary, ['--version']); assert.equal(version, '2.108.0');
  const functions = parseInventory(readCli(binary, ['functions', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
  const secrets = parseInventory(readCli(binary, ['secrets', 'list', '--project-ref', STAGING_REF, '--output', 'json']));
  const remote = assessRemote(functions, secrets), bundle = buildEdgePackage();
  assert.equal(bundle.manifest.baseArtifactsSha256, base.manifest.artifactsSha256);
  validateBundle(argv[3]);
  const report = writePrepared(out, bundle, remote, version);
  console.log(JSON.stringify({ ok: report.ok, existingFunctions: remote.functions.length, candidateGatePresent: false,
    files: bundle.files.size, deploymentPerformed: false, out: path.relative(ROOT, out) }));
}
module.exports = { assessRemote, buildEdgePackage, deploymentCommands, prepareOutput, parseInventory, SLUGS, GATE };
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
