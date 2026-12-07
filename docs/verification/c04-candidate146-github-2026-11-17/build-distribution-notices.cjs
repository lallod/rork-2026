'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const evidence = file => ({ file: path.relative(root, file).replaceAll('\\', '/'), sha256: hash(read(file)) });
const input = name => json(path.join(__dirname, name));
const javascript = input('android-license-inventory.json');
const resolved = input('android-license-resolution.json');
const native = input('native-license-inventory.json');
const metadata = input('native-license-metadata.json');
const completed = input('native-license-completion.json');
const documents = new Map();
const components = new Map();
const proofSources = [];

function addDocument(bytes, expectedHash) {
  const digest = hash(bytes);
  if (expectedHash) assert.equal(digest, expectedHash, 'Original notice bytes must be preserved');
  const text = bytes.toString('utf8');
  assert.equal(Buffer.compare(Buffer.from(text), bytes), 0, 'Notice must be UTF-8');
  assert(bytes.length > 10 && bytes.length < 2 * 1024 * 1024);
  documents.set(digest, { id: digest, text });
  return digest;
}
function localDocument(record) {
  proofSources.push(record);
  return addDocument(read(record.file), record.sha256);
}
function addComponent(item) {
  const id = item.ecosystem + ':' + item.name + '@' + item.version;
  const previous = components.get(id);
  const merged = previous ? { ...previous,
    notices: [...new Set([...previous.notices, ...item.notices])],
    platforms: [...new Set([...previous.platforms, ...item.platforms])] } : item;
  components.set(id, merged);
}

const supplementBytes = read(resolved.notices.file);
assert.equal(hash(supplementBytes), resolved.notices.sha256);
function upstreamDocuments(record) {
  const found = resolved.resolutions.find(row => row.name === record.name && row.version === record.version);
  if (found?.status !== 'PINNED_UPSTREAM_LICENSE_TEXT_COLLECTED') return [];
  return found.licenses.map(license => {
    const marker = Buffer.from('Pinned upstream license: ' + license.url + '\nRegistry tarball integrity matches candidate lock.\n');
    const start = supplementBytes.indexOf(marker);
    assert(start >= 0, 'Recorded supplement must exist');
    const bytes = supplementBytes.subarray(start + marker.length, start + marker.length + license.bytes);
    proofSources.push({ upstreamUrl: license.url, sha256: license.sha256, reusedFrom: resolved.notices.file });
    return addDocument(bytes, license.sha256);
  });
}
for (const pkg of javascript.packages) {
  addComponent({ ecosystem: 'npm', name: pkg.name, version: pkg.version, platforms: ['android-javascript'],
    declaredLicense: pkg.declaredLicense || pkg.lockLicense || null,
    notices: pkg.licenseDocuments.length ? pkg.licenseDocuments.map(localDocument) : upstreamDocuments(pkg) });
}
const alias = completed.gradleNpmAlias;
const nativePackages = native.libraries.filter(item => item.package).map(item => item.package);
nativePackages.push({ name: alias.name, version: alias.version, license: alias.declaredLicense, licenseFiles: alias.licenseFiles });
for (const pkg of nativePackages) {
  addComponent({ ecosystem: 'npm', name: pkg.name, version: pkg.version, platforms: ['android-native'], declaredLicense: pkg.license,
    notices: pkg.licenseFiles.length ? pkg.licenseFiles.map(localDocument) : upstreamDocuments(pkg) });
}

const archiveOwners = new Map();
for (const library of native.libraries.filter(item => item.kind === 'MAVEN_LIBRARY')) {
  for (const file of [...library.cachedArtifacts, ...library.transformedJars]) {
    const owners = archiveOwners.get(file) || [];
    owners.push(library.coordinate);
    archiveOwners.set(file, owners);
  }
}
const nativeNotices = new Map();
for (const archive of native.archiveRead.archives) {
  for (const notice of archive.notices) {
    const id = addDocument(Buffer.from(notice.text));
    for (const owner of archiveOwners.get(archive.file) || []) {
      const ids = nativeNotices.get(owner) || new Set();
      ids.add(id);
      nativeNotices.set(owner, ids);
    }
  }
}
for (const library of metadata.libraries) {
  const replacement = completed.followups.find(item => item.coordinate === library.coordinate);
  const declarations = replacement?.licenses || library.declaredLicenses;
  assert(declarations?.length, 'Versioned Maven declarations must be present');
  const [group, name, version] = library.coordinate.split(':');
  addComponent({ ecosystem: 'maven', name: group + ':' + name, version, platforms: ['android-native'],
    declarations: declarations.map(item => ({ name: item.name, url: item.url })),
    notices: [...(nativeNotices.get(library.coordinate) || [])] });
}
const assets = javascript.assets.filter(item => !item.file.endsWith('/README.md'));
const assetNames = ['Noto Sans Arabic Bold', 'KurdLove icon notices', 'FormatJS date-time locale data', 'FormatJS number locale data'];
assert.equal(assets.length, assetNames.length);
for (let index = 0; index < assets.length; index++) {
  addComponent({ ecosystem: 'asset', name: assetNames[index], version: 'bundled', platforms: ['shared'], notices: [localDocument(assets[index])] });
}
const payload = {
  format: 'kurdlove.third-party-notices.v1',
  title: 'KurdLove third-party notices',
  components: [...components.values()].sort((a, b) => (a.ecosystem + a.name + a.version).localeCompare(b.ecosystem + b.name + b.version)),
  documents: [...documents.values()].sort((a, b) => a.id.localeCompare(b.id))
};
const bytes = Buffer.from(JSON.stringify(payload, null, 2) + '\n');
assert(!bytes.includes(Buffer.from('C:\\Users\\')) && !bytes.includes(Buffer.from('docs/verification/')) && !bytes.includes(Buffer.from('Package path:')),
  'No private evidence paths in distributable notices');
const destination = path.join(app, 'assets/legal/third_party_notices.json');
if (process.argv.includes('--check')) assert.deepEqual(fs.readFileSync(destination), bytes, 'Generated notices must be current');
else {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes, { flag: 'wx' });
  const receipt = {
    format: 'kurdlove.c04-distribution-notice-payload.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    sourceCandidate: javascript.candidateCommit, artifact: evidence(destination),
    summary: { components: payload.components.length, documents: payload.documents.length,
      npmComponents: payload.components.filter(c => c.ecosystem === 'npm').length,
      mavenComponents: payload.components.filter(c => c.ecosystem === 'maven').length, assetEntries: assets.length },
    reusedSources: proofSources,
    npmWithoutText: payload.components.filter(c => c.ecosystem === 'npm' && !c.notices.length).map(c => ({ name: c.name, version: c.version })),
    limits: ['Metadata declarations do not replace missing full texts, vendored notices or rights.',
      'Rudaw rights remain unverified; no permission is fabricated or added here.',
      'The Maven inventory describes Android, not the entire iOS dependency graph.',
      'No new signed APK/IPA or shipped candidate is accepted by generation.'],
    procedure: evidence(__filename)
  };
  fs.writeFileSync(path.join(__dirname, 'distribution-notice-payload.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify({ components: payload.components.length, documents: payload.documents.length, bytes: bytes.length, mode: process.argv.includes('--check') ? 'CHECK' : 'WRITE' }));
