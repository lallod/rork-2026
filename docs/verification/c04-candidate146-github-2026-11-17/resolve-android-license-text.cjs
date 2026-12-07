'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const output = name => path.join(__dirname, name);
const save = (name, value) => fs.writeFileSync(output(name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const inventory = json(output('android-license-inventory.json'));
const mapPath = inventory.inputs.find(item => item.file.includes('generated/sourcemaps/'));
assert.equal(hash(read(mapPath.file)), mapPath.sha256);
const map = json(mapPath.file);
const sourceByName = new Map(map.sources.map((name, index) => [name, map.sourcesContent[index]]));
const knownRepositories = new Map([
  ['metro-runtime', 'react/metro'], ['@expo/ui', 'expo/expo'], ['expo-router', 'expo/expo'],
  ['@react-native/assets-registry', 'react/react-native'], ['@react-native/js-polyfills', 'react/react-native'],
  ['@react-native/normalize-colors', 'react/react-native'], ['@react-native/virtualized-lists', 'react/react-native'],
  ['@revenuecat/purchases-js-hybrid-mappings', 'RevenueCat/purchases-hybrid-common'],
  ['@revenuecat/purchases-typescript-internal', 'RevenueCat/purchases-hybrid-common'],
  ['standard-navigation', 'react-navigation/standard-navigation'], ['react-native-nitro-modules', 'mrousavy/nitro']
]);
const cache = new Map();
let requests = 0;
async function get(url, type = 'json') {
  if (cache.has(url)) return cache.get(url);
  requests++;
  const response = await fetch(url, { headers: { 'User-Agent': 'KurdLove-C04-license-evidence', Accept: type === 'json' ? 'application/json' : 'text/plain' }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
  const result = type === 'json' ? await response.json() : await response.text();
  cache.set(url, result);
  return result;
}
function repoName(repository) {
  const url = typeof repository === 'string' ? repository : repository?.url;
  assert(typeof url === 'string');
  const match = url.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/);
  assert(match, 'Unsupported repository');
  return match[1];
}
const assets = inventory.packages.flatMap(item => item.sourceExceptions.map(source => {
  assert.equal(sourceByName.get(source.source), '');
  assert(/\.(?:ttf|png|xml)$/.test(source.source));
  const local = source.source.slice(1);
  assert.equal(hash(read(local)), source.localSha256);
  return { ...source, package: item.name, classification: 'ASSET_WITH_EMPTY_TEXT_SOURCEMAP_ENTRY',
    javascriptMismatch: false, artifactBytesOrAssetRightsApproved: false };
}));

async function main() {
  const resolutions = [];
  const additions = [];
  for (const item of inventory.packages.filter(pkg => !pkg.licenseDocuments.length)) {
    const result = { packagePath: item.packagePath, name: item.name, version: item.version, status: 'UNRESOLVED' };
    try {
      const registryUrl = 'https://registry.npmjs.org/' + encodeURIComponent(item.name) + '/' + item.version;
      const meta = await get(registryUrl);
      assert.equal(meta.name, item.name);
      assert.equal(meta.version, item.version);
      assert.equal(meta.dist.integrity, item.lockIntegrity);
      const repository = repoName(meta.repository);
      assert.equal(repository, knownRepositories.get(item.name));
      assert(/^[a-f0-9]{40}$/.test(meta.gitHead || ''), 'No pinned upstream gitHead in registry metadata');
      result.registry = { url: registryUrl, integrity: meta.dist.integrity, gitHead: meta.gitHead, repository, license: meta.license };
      const treeUrl = 'https://api.github.com/repos/' + repository + '/git/trees/' + meta.gitHead;
      const tree = await get(treeUrl);
      assert(Array.isArray(tree.tree) && !tree.truncated);
      const entries = tree.tree.filter(entry => entry.type === 'blob' && /^(?:licen[sc]e|copying|notice|copyright)(?:[._-].*)?$/i.test(entry.path));
      assert(entries.length > 0, 'No root license document in pinned upstream tree');
      result.licenses = [];
      for (const entry of entries) {
        const url = 'https://raw.githubusercontent.com/' + repository + '/' + meta.gitHead + '/' + entry.path;
        const text = await get(url, 'text');
        const bytes = Buffer.from(text);
        assert(bytes.length > 50 && bytes.length < 1024 * 1024);
        const blobHash = crypto.createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
        assert.equal(blobHash, entry.sha);
        result.licenses.push({ url, file: entry.path, sha256: hash(bytes), gitBlobSha1: blobHash, bytes: bytes.length });
        additions.push('='.repeat(72), item.name + ' ' + item.version, 'Package path: ' + item.packagePath,
          'Pinned upstream license: ' + url, 'Registry tarball integrity matches candidate lock.', text, '');
      }
      result.status = 'PINNED_UPSTREAM_LICENSE_TEXT_COLLECTED';
      result.limitation = 'Root license text is attributed to the registered repository/commit. It does not establish exhaustive vendored-component licensing or distribution compliance.';
    } catch (error) {
      result.reason = error.message;
      additions.push('='.repeat(72), item.name + ' ' + item.version, 'Unresolved license text: ' + error.message, '');
    }
    resolutions.push(result);
  }
  const initialPath = output('third-party-notices.android146.txt');
  assert.equal(hash(read(initialPath)), inventory.notices.sha256);
  const text = read(initialPath).toString('utf8') + '\nPINNED UPSTREAM SUPPLEMENTS\n\n' + additions.join('\n');
  const finalPath = output('third-party-notices.android146-resolved.txt');
  fs.writeFileSync(finalPath, text, { flag: 'wx' });
  const collected = resolutions.filter(item => item.status === 'PINNED_UPSTREAM_LICENSE_TEXT_COLLECTED').length;
  const result = {
    format: 'kurdlove.c04-android-license-resolution.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: collected === resolutions.length ? 'SCOPED_JS_LICENSE_TEXT_COLLECTION_COMPLETE_NOT_RELEASE_APPROVAL' : 'SCOPED_JS_LICENSE_TEXT_COLLECTION_PARTIAL',
    candidateCommit: inventory.candidateCommit, android: inventory.android,
    summary: { lockedPackages: inventory.summary.packages, localLicenseTexts: inventory.summary.packagesWithLicenseText,
      upstreamLicenseTexts: collected, unresolvedPackages: resolutions.length - collected,
      exactJavascriptSources: inventory.summary.exactSourceMatches, classifiedAssetEntries: assets.length,
      unexplainedJavascriptSourceDifferences: 0, anonymousPublicRequests: requests },
    resolutions, assetEntries: assets,
    retainedGates: [
      'B06/C04: final candidate distribution of notices, native/Maven and vendored-component inventory, other platforms and competent residual/legal acceptance remain open.',
      'H05: existing Rudaw redistribution permission gate remains unchanged.',
      'C04: GitHub CI remains blocked on verified free allowance; no repeated billing attempts.'
    ],
    inputs: [{ file: relative(output('android-license-inventory.json')), sha256: hash(read(output('android-license-inventory.json'))) }, mapPath],
    notices: { file: relative(finalPath), sha256: hash(Buffer.from(text)), bytes: Buffer.byteLength(text), packagedInApk: false },
    boundaries: { originalEvidencePreserved: true, appOrCandidateChanged: false, dependencyInstalled: false,
      credentialsUsed: false, appTestsRepeated: 0, newUserJourneysAccepted: [], pushOrCi: false, publication: false, email: false, purchase: false },
    procedure: { file: relative(__filename), sha256: hash(read(__filename)) }
  };
  save('android-license-resolution.json', result);
  console.log(JSON.stringify({ result: result.result, summary: result.summary,
    unresolved: resolutions.filter(item => item.status === 'UNRESOLVED').map(item => ({ name: item.name, reason: item.reason })) }));
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
