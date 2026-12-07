const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const { ROOT, hash } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const dir = 'supabase/candidates/c02-language-release/';

function compileApiRuntime() {
  const result = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [dir + 'apiRuntimeEntry.ts'], bundle: true,
    write: false, platform: 'node', target: 'node22', format: 'cjs', metafile: true, logLevel: 'silent' });
  const inputs = Object.keys(result.metafile.inputs).sort();
  if (inputs.some(file => file.includes('node_modules/') || /\/(pool|server|runtimeEntry|apiKeyMaintenance)\.ts$/.test(file))) {
    throw new Error('Unexpected API runtime dependency');
  }
  const sources = inputs.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) }));
  const code = result.outputFiles[0].contents;
  return { code, sources, sha256: hash(code), sourceSha256: hash(JSON.stringify(sources)) };
}

function prepareApiRuntime(argv) {
  const out = outputPath(argv), base = path.resolve(ROOT, 'tmp/c02-language-api-runtime') + path.sep;
  if (!out.startsWith(base) || fs.existsSync(out)) throw new Error('New dedicated inactive API runtime directory required');
  const compiled = compileApiRuntime(), instructions = fs.readFileSync(path.join(ROOT, dir, 'API_RUNTIME_OPERATIONS.md'));
  const files = new Map([['language-api-runtime.cjs', compiled.code], ['API_RUNTIME_OPERATIONS.md', instructions]]);
  const manifest = { format: 'kurdlove.language-api-runtime-package.v1', task: 'C02',
    entry: 'language-api-runtime.cjs', sourceSha256: compiled.sourceSha256, sources: compiled.sources,
    artifacts: [...files].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: hash(bytes) })),
    activation: false, installation: false, credentials: false, configIncluded: false, appDelivery: false,
    environment: 'Staging-only loopback candidate. Separate reviewed HTTPS proxy and private supervisor required.',
    entryArguments: ['--config', '<separately-reviewed-json>'],
    enabledLinuxFlags: ['--max-old-space-size=512', '--disable-sigusr1'],
    keyInput: 'Exactly 32 binary stdin pipe bytes followed by EOF, only when enabled; never an environment variable or command argument.',
    dependencies: 'Node built-ins only. No pg, database login, owner key, key-maintenance code or automatic installation.',
    boundaries: ['The package is not a complete reversible staging installation.',
      'Host memory, secret storage/transport, TLS proxy and provider logging are not accepted by local checks.',
      'Old immutable runtime artifacts and prior acceptance remain preserved.'],
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of files) fs.writeFileSync(path.join(out, file), bytes, { flag: 'wx' });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2)+'\n', { flag: 'wx' });
  for (const artifact of manifest.artifacts) {
    if (hash(fs.readFileSync(path.join(out, artifact.file))) !== artifact.sha256) throw new Error('API runtime artifact mismatch');
  }
  return { out, sha256: compiled.sha256, sourceSha256: compiled.sourceSha256, artifacts: manifest.artifacts, activation: false };
}
module.exports = { compileApiRuntime, prepareApiRuntime };
if (require.main === module) {
  try { console.log(JSON.stringify(prepareApiRuntime(process.argv.slice(2)))); }
  catch { console.error('API runtime package not created.'); process.exitCode = 1; }
}
