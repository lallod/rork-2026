const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const candidate = path.join(root, 'supabase/candidates/b01-member-translation');
const dependency = path.join(candidate, 'node_modules/@echogarden/fasttext-wasm');
const pinned = Object.freeze({
  'lid.176.ftz': '8f3472cfe8738a7b6099e8e999c3cbfae0dcd15696aac7d7738a8039db603e83',
  'fasttext_wasm.wasm': 'b670788a65dd0f7d1ecbec5107269b1013d0a879d39f1d0269148436656863ab',
  'fasttext_wasm.cjs': 'a0310236cd188918389f948bcf880eb8b4af909fe1aad298e7d9b396e208fbdd',
  LICENSE: '968dbd948039139832db2f163941e15b9ec97ec24178af8ed4883870188b04f2',
});
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function buildSourcePackage(outDir, dependencyDir = dependency) {
  const destination = path.resolve(outDir), temporary = path.join(root, 'tmp') + path.sep;
  if (!destination.startsWith(temporary) || fs.existsSync(destination)) throw new Error('NEW_LOCAL_OUTPUT_DIRECTORY_REQUIRED');
  const pkg = JSON.parse(fs.readFileSync(path.join(dependencyDir, 'package.json'), 'utf8'));
  if (pkg.name !== '@echogarden/fasttext-wasm' || pkg.version !== '0.1.0') throw new Error('PINNED_SOURCE_PACKAGE_REQUIRED');
  const resources = Object.entries(pinned).map(([name, expected]) => {
    const bytes = fs.readFileSync(path.join(dependencyDir, name));
    if (sha256(bytes) !== expected) throw new Error('PINNED_SOURCE_RESOURCE_REQUIRED');
    return { name, sha256: expected, bytes: bytes.length };
  });
  const result = await esbuild.build({
    entryPoints: [path.join(candidate, 'packagedSource.ts')], absWorkingDir: root,
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022',
    minify: true, metafile: true, legalComments: 'none',
    loader: { '.wasm': 'binary', '.ftz': 'binary' },
    // Deno 1.x exposes window without a DOM. This package deliberately uses Emscripten's shell path.
    define: { process: 'undefined', window: 'undefined', document: 'undefined', importScripts: 'undefined',
      __dirname: '"."', __filename: '"source-host.mjs"' },
    banner: { js: '// Private B01 candidate. Retain NOTICE.txt and both accompanying MIT licenses. No HTTP endpoint.' },
    plugins: [{ name: 'pinned-local-source', setup(build) {
      build.onResolve({ filter: /^@echogarden\/fasttext-wasm\// }, args => {
        const name = args.path.slice('@echogarden/fasttext-wasm/'.length);
        if (!Object.hasOwn(pinned, name)) throw new Error('UNEXPECTED_SOURCE_IMPORT');
        return { path: path.join(dependencyDir, name) };
      });
      build.onResolve({ filter: /^(fs|path|crypto)$/ }, args => ({ path: args.path, namespace: 'no-node-io' }));
      build.onLoad({ filter: /.*/, namespace: 'no-node-io' }, () => ({
        contents: 'throw new Error("SOURCE_NODE_IO_UNAVAILABLE");', loader: 'js',
      }));
    } }],
  });
  const bytes = result.outputFiles[0].contents;
  if (bytes.byteLength > 4 * 1024 * 1024 || Object.values(result.metafile.outputs).some(output => output.imports.length))
    throw new Error('SELF_CONTAINED_SOURCE_PACKAGE_REQUIRED');
  const files = [
    ['source-host.mjs', bytes],
    ['NOTICE.txt', fs.readFileSync(path.join(candidate, 'NOTICE.txt'))],
    ['LICENSE.fasttext.txt', fs.readFileSync(path.join(candidate, 'LICENSE.fasttext.txt'))],
    ['LICENSE.wasm-package.txt', fs.readFileSync(path.join(dependencyDir, 'LICENSE'))],
  ];
  const manifest = {
    version: 'b01-source-host-package-v1', activation: false, deployment: false,
    entry: 'source-host.mjs', esbuildVersion: esbuild.version,
    dependency: { name: pkg.name, version: pkg.version, resources },
    files: files.map(([name, contents]) => ({ name, bytes: contents.length, sha256: sha256(contents) })),
    inputs: Object.keys(result.metafile.inputs).filter(name => !name.startsWith('no-node-io:')).sort()
      .map(name => ({ path: name.replaceAll('\\', '/'), sha256: sha256(fs.readFileSync(path.resolve(root, name))) })),
    limits: ['Private offline artifact only; no runtime secrets, HTTP handler or live endpoint.',
      '64 MiB applies to WASM linear memory, not all JavaScript/runtime memory.',
      'Clock budgets reject late results; only the hosting runtime can preempt synchronous CPU work.',
      'Local Deno compatibility is not hosted Supabase acceptance or a deployment approval.'],
  };
  fs.mkdirSync(destination, { recursive: true });
  for (const [name, contents] of files) fs.writeFileSync(path.join(destination, name), contents, { flag: 'wx' });
  fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return { destination, manifest };
}

module.exports = { buildSourcePackage, pinned };
if (require.main === module) buildSourcePackage(process.argv[2] || path.join(root, 'tmp/b01-source-package-' + Date.now()))
  .then(({ destination, manifest }) => console.log(JSON.stringify({ destination, files: manifest.files })))
  .catch(error => { console.error(error.message); process.exitCode = 1; });
