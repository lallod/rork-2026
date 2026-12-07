const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const { ROOT, hash } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const DIR = 'supabase/candidates/c02-language-release/';

function compileEdge() {
  const sources = new Map(), files = new Map();
  for (const [file, entry, platform] of [['edge.js', 'edge.ts', 'node'], ['public-proxy.js', 'publicProxy.ts', 'browser']]) {
    const compiled = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [DIR + entry], bundle: true, write: false,
      platform, target: 'es2022', format: 'esm', external: ['pg'], metafile: true, logLevel: 'silent' });
    files.set(file, compiled.outputFiles[0].contents);
    Object.keys(compiled.metafile.inputs).forEach(file => sources.set(file, { file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) }));
  }
  for (const file of [DIR + 'deno.lock', 'scripts/admin-language-edge-package.cjs']) {
    sources.set(file, { file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) });
  }
  const rows = [...sources.values()].sort((a, b) => a.file.localeCompare(b.file));
  return { files, sources: rows, sourceSha256: hash(JSON.stringify(rows)) };
}

function prepareEdge(argv) {
  const out = outputPath(argv);
  if (!out.startsWith(path.join(ROOT, 'tmp/c02-language-edge-runtime') + path.sep)) throw new Error('Dedicated inactive edge output required');
  if (fs.existsSync(out)) throw new Error('Edge output already exists');
  const compiled = compileEdge(), files = compiled.files;
  files.set('deno.lock', fs.readFileSync(path.join(ROOT, DIR, 'deno.lock')));
  files.set('configuration.js', Buffer.from('// No reviewed public origin/build or activation has been supplied.\nexport const configuration = null;\n'));
  files.set('deno.json', Buffer.from(JSON.stringify({ imports: { pg: 'npm:pg@8.16.3' }, nodeModulesDir: 'none',
    lock: { path: './deno.lock', frozen: true } }, null, 2) + '\n'));
  for (const purpose of ['release', 'delivery']) files.set(`${purpose}-index.js`, Buffer.from(
    `import { createLanguageEdgeEndpoint } from './edge.js';\nimport { configuration } from './configuration.js';\n` +
    `const endpoint = createLanguageEdgeEndpoint('${purpose}', configuration, key => Deno.env.get(key));\nDeno.serve(endpoint.handle);\n`));
  files.set('worker.js', Buffer.from(`import { createLanguagePublicProxy } from './public-proxy.js';\n` +
    `export default { fetch: createLanguagePublicProxy(null) };\n`));
  const manifest = { format: 'kurdlove.language-edge-package.v1', task: 'C02', sourceSha256: compiled.sourceSha256,
    sources: compiled.sources, artifacts: [...files].map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: hash(bytes) })),
    activation: false, installation: false, deployment: false, configuration: null,
    boundaries: ['Local transport candidate only; not hosted acceptance.',
      'Public origin/build must be reviewed and bound before configuration; no URL or source list is fabricated.',
      'Pinned pg dependency lock matches existing Node dependency versions; frozen lock is required.',
      'Supabase release and delivery functions have separate secrets and role-checked TLS pools.',
      'Release gateway retains verified Auth and admin checks; public delivery has no private actions.',
      'Cloudflare Worker has a fixed public-only staging upstream, no credentials, no redirects or retries.',
      'Provider ingress, 10 MiB upload, CPU/memory, TLS/principals and browser acceptance remain hosted checks.'] };
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of files) fs.writeFileSync(path.join(out, file), bytes, { flag: 'wx' });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  for (const row of manifest.artifacts) if (hash(fs.readFileSync(path.join(out, row.file))) !== row.sha256) throw new Error('Edge artifact mismatch');
  return { out, sourceSha256: compiled.sourceSha256, files: files.size, activation: false };
}
module.exports = { compileEdge, prepareEdge };
if (require.main === module) {
  try { console.log(JSON.stringify(prepareEdge(process.argv.slice(2)))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
