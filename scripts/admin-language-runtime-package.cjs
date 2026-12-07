const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const { ROOT, hash, sourceClosure } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const ENTRY = 'supabase/candidates/c02-language-release/runtimeEntry.ts';

function compileRuntime() {
  const result = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [ENTRY], bundle: true, write: false,
    platform: 'node', target: 'node22', format: 'cjs', external: ['pg-native'], metafile: true, logLevel: 'silent' });
  const sources = Object.keys(result.metafile.inputs).sort().map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) }));
  const code = result.outputFiles[0].contents;
  return { code, sources, sha256: hash(code), sourceSha256: hash(JSON.stringify(sources)) };
}

function prepareRuntime(argv) {
  const out = outputPath(argv);
  if (!out.startsWith(path.join(ROOT, 'tmp/c02-language-runtime') + path.sep)) throw new Error('Dedicated inactive runtime directory required');
  if (fs.existsSync(out)) throw new Error('Runtime output already exists');
  const compiled = compileRuntime();
  const files = new Map([
    ['language-runtime.cjs', compiled.code],
    ['connections-disabled.sql', fs.readFileSync(path.join(ROOT, 'supabase/candidates/c02-language-release/connections-disabled.sql'))],
  ]);
  const manifest = { format: 'kurdlove.language-runtime-package.v1', task: 'C02', node: '>=22',
    environment: 'staging only, loopback HTTP behind separately configured HTTPS proxy',
    sourceSha256: compiled.sourceSha256, sources: compiled.sources,
    artifacts: [...files].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: hash(bytes) })),
    activation: false, installation: false, credentialProvisioning: false,
    connectionRoles: 'Separate candidate SQL creates two NOLOGIN/no-password roles only; never run automatically.',
    configuration: 'Explicit --config JSON is required. No configuration, credentials, environment file, domain or TLS proxy is fabricated.',
    entry: 'node language-runtime.cjs --config <reviewed-runtime-config.json>',
    health: '/healthz confirms listener liveness and enabled/disabled mode only, not hosted acceptance or database content readiness.',
    secrets: ['C02_RELEASE_DB_PASSWORD', 'C02_DELIVERY_DB_PASSWORD', 'C02_DB_CA_FILE (optional pinned CA)'],
    boundaries: ['Node bundle includes pg from the lockfile; optional pg-native is not required or shipped.',
      'Starting a disabled configuration does not read secrets, verify sessions, or connect to a database.',
      'Enabled startup validates dedicated TLS database principals before listening; no owner/service fallback.',
      'HTTPS proxy must preserve the configured Host, stream uploads, disable retries/caching and pass Authorization/Origin.',
      'Public hosting, signed source approval, database installation/LOGIN/password provisioning and browser acceptance are separate.'],
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of files) fs.writeFileSync(path.join(out, file), bytes, { flag: 'wx' });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  for (const row of manifest.artifacts) if (hash(fs.readFileSync(path.join(out, row.file))) !== row.sha256) throw new Error('Runtime artifact mismatch');
  return { out, sourceSha256: manifest.sourceSha256, sha256: compiled.sha256, files: files.size, activation: false };
}
module.exports = { compileRuntime, prepareRuntime };
if (require.main === module) {
  try { console.log(JSON.stringify(prepareRuntime(process.argv.slice(2)))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
