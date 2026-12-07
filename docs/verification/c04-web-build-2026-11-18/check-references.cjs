'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const ts = require('typescript');
const {parse} = require('parse5');
const root = path.resolve(__dirname, '../../..');
const manifestFile = path.join(__dirname, 'artifact-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile));
const output = path.resolve(root, manifest.packaged);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const present = new Set(manifest.packagedFiles.map(item => item.file));
const references = new Map();
function check(value, source) {
  const url = new URL(value, 'https://local-artifact.invalid/');
  if (url.origin !== 'https://local-artifact.invalid') return;
  const file = decodeURIComponent(url.pathname).replace(/^\//, '');
  assert(present.has(file), 'Missing local asset: ' + file);
  const sources = references.get(file) || new Set(); sources.add(source); references.set(file, sources);
}
for (const item of manifest.packagedFiles) {
  const bytes = fs.readFileSync(path.join(output, item.file));
  assert.equal(hash(bytes), item.sha256, item.file);
  if (item.file.endsWith('.html')) {
    const walk = node => {
      for (const attr of node.attrs || []) if (['src', 'href'].includes(attr.name)) check(attr.value, item.file);
      for (const child of node.childNodes || []) walk(child);
    };
    walk(parse(bytes.toString('utf8')));
  } else if (item.file.endsWith('.js')) {
    const ast = ts.createSourceFile(item.file, bytes.toString('utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    assert.equal(ast.parseDiagnostics.length, 0, 'Generated JavaScript parse errors');
    const walk = node => {
      if (ts.isStringLiteralLike(node) && /^(?:\.\/|\/)?(?:assets|_expo)\//.test(node.text) && /\.(?:png|jpe?g|webp|ttf|woff2?|css|js)(?:[?#].*)?$/.test(node.text)) check(node.text, item.file);
      ts.forEachChild(node, walk);
    };
    walk(ast);
  } else if (item.file.endsWith('.webmanifest')) {
    const webmanifest = JSON.parse(bytes);
    for (const icon of webmanifest.icons || []) check(icon.src, item.file);
  }
}
assert(references.size >= 10, 'Expected actual exported asset references');
const result = {format: 'kurdlove.c04-web-static-references.v1', taskIds: ['B06', 'C04'], at: new Date().toISOString(),
  result: 'PASS_CURRENT_ARTIFACT_STATIC_REFERENCES', candidate: manifest.candidate, packagedFilesVerified: present.size,
  uniqueLocalAssetsReferenced: references.size, references: [...references].map(([file, sources]) => ({file, sources: [...sources]})),
  limit: 'Structured HTML/JavaScript/manifest static file references only. Not browser rendering, runtime requests, live routes, auth or hosted Cloudflare acceptance.',
  productChanged: false, rebuild: false, network: false, appUserJourneysRepeated: 0,
  input: {file: path.relative(root, manifestFile).replaceAll('\\', '/'), sha256: hash(fs.readFileSync(manifestFile))}};
fs.writeFileSync(path.join(__dirname, 'references.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, candidate: result.candidate, packagedFilesVerified: present.size, references: references.size}));
