'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = file => crypto.createHash('sha256').update(read(file)).digest('hex');
const prior = json('docs/verification/b01-feed-startup146-2026-11-17/completion.json');
const review = json(path.join(__dirname, 'known-dependencies-review.json'));
assert.equal(prior.candidate.versionCode, 146);
assert.equal(hash(prior.candidate.apk), prior.candidate.sha256);
const base = 'tmp/b01-location-alerts122-20261106/android/app/build/';
const paths = {
  final: base + 'generated/sourcemaps/react/release/index.android.bundle.map',
  packager: base + 'intermediates/sourcemaps/react/release/index.android.bundle.packager.map',
  compiler: base + 'intermediates/sourcemaps/react/release/index.android.bundle.compiler.map',
  bundle: base + 'generated/assets/react/release/index.android.bundle'
};
const maps = Object.fromEntries(['final', 'packager', 'compiler'].map(name => [name, json(paths[name])]));
const resolver = createRequire(path.join(root, 'rork-2026-main/expo/node_modules/react-native/scripts/compose-source-maps.js'));
assert.deepEqual(resolver('metro-source-map').composeSourceMaps([maps.packager, maps.compiler]), maps.final);
assert(maps.final.sources.length > 1000);
assert.equal(maps.final.sources.length, maps.final.sourcesContent.length);
const packages = review.packages.map(item => {
  const matches = sources => sources.filter(source => source.replaceAll('\\', '/').split('/').includes(item.name));
  const result = { name: item.name, finalMapMatches: matches(maps.final.sources), packagerMapMatches: matches(maps.packager.sources) };
  assert.equal(result.finalMapMatches.length, 0);
  assert.equal(result.packagerMapMatches.length, 0);
  return result;
});
const apk = path.resolve(root, prior.candidate.apk).replaceAll("'", "''");
const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [IO.Compression.ZipFile]::OpenRead('${apk}')
try {
  $entries = @($z.Entries | Where-Object FullName -eq 'assets/index.android.bundle')
  if ($entries.Count -ne 1) { throw 'Unexpected bundle count' }
  $stream = $entries[0].Open()
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $sha.Dispose() }
  [pscustomobject]@{ bundleSha256=$hash; bundleBytes=$entries[0].Length; sourceMaps=@($z.Entries | Where-Object { $_.FullName -match '\\.map$' } | ForEach-Object FullName) } | ConvertTo-Json -Compress
} finally { $z.Dispose() }`;
const archive = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30000 }));
assert.equal(archive.bundleSha256, hash(paths.bundle));
assert.equal(archive.bundleBytes, read(paths.bundle).length);
assert.equal(archive.sourceMaps.length, 0);
const result = {
  format: 'kurdlove.c04-known-dependency-artifact.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
  result: 'THREE_NAMED_PACKAGES_ABSENT_FROM_PRESERVED_ANDROID146_JAVASCRIPT',
  candidateCommit: review.candidate.commit,
  android: { versionCode: 146, apk: prior.candidate.apk, sha256: prior.candidate.sha256,
    bundleSha256: archive.bundleSha256, bundleBytes: archive.bundleBytes, sources: maps.final.sources.length,
    sourceMapCompositionMatches: true, sourceMapsPackaged: archive.sourceMaps },
  packages,
  inputs: Object.values(paths).map(file => ({ file, sha256: hash(file) })),
  evidenceReused: 'docs/verification/b01-feed-startup146-2026-11-17/completion.json',
  limits: [
    'Absence applies only to these three package paths in the preserved Android JavaScript bundle, not every vulnerability, native library or other platform.',
    'Build-tool exposure and current version-bound protections remain. No blanket security certification or waiver.',
    'The new official Forge release was tested only in isolation; it is not contained in this APK or the frozen candidate.',
    'Build provenance is reused; this is not an independent reproducible build or the final normal cloud artifact.'
  ],
  boundaries: { appLaunch: false, rebuild: false, installation: false, newUserJourneyAccepted: false,
    sourceOrDependencyChange: false, originalEvidenceChanged: false, pushOrCi: false, publication: false },
  procedure: { file: path.relative(root, __filename).replaceAll('\\', '/'), sha256: hash(__filename) }
};
fs.writeFileSync(path.join(__dirname, 'known-dependencies-artifact.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ result: result.result, sourceCount: maps.final.sources.length, packageMatches: 0, sourceMapsPackaged: archive.sourceMaps.length }));
