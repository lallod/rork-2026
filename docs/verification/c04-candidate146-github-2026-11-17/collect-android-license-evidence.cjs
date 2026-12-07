'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const candidate = path.join(root, 'tmp/c04-reviewed-candidate-20261117/source');
const hashBytes = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => fs.readFileSync(path.resolve(root, file));
const hash = file => hashBytes(read(file));
const json = file => JSON.parse(read(file));
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const output = name => path.join(__dirname, name);
const save = (name, value) => fs.writeFileSync(output(name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const receiptPath = output('known-dependencies-artifact.json');
const artifact = json(receiptPath);
const manifest = json('tmp/c04-reviewed-candidate-20261117/manifest.json');
const manifestFiles = new Map(manifest.files.map(file => [file.file, file.sha256]));
const lockFile = 'rork-2026-main/expo/package-lock.json';
assert.equal(hash(path.join(candidate, lockFile)), manifestFiles.get(lockFile));
const lock = json(path.join(candidate, lockFile));
const mapRecord = artifact.inputs.find(item => item.file.includes('generated/sourcemaps/'));
assert(mapRecord);
assert.equal(hash(mapRecord.file), mapRecord.sha256);
const map = json(mapRecord.file);
assert.equal(map.sources.length, artifact.android.sources);
assert.equal(map.sourcesContent.length, map.sources.length);

function sourceOwner(source) {
  const match = source.replaceAll('\\', '/').match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)(?:\/|$)/);
  if (!match) return null;
  const prefix = '/rork-2026-main/expo/';
  if (match[1].startsWith(prefix)) return { packagePath: match[1].slice(prefix.length), filePath: source.slice(prefix.length), alias: false };
  // Metro's internal async-require shim is separately named but belongs to the same Expo package.
  if (source === '/node_modules/expo/internal/async-require-module.js') return { packagePath: 'node_modules/expo', filePath: source.slice(1), alias: true };
  return { unresolved: source };
}
assert.equal(sourceOwner('/rork-2026-main/expo/node_modules/@scope/pkg/lib/a.js').packagePath, 'node_modules/@scope/pkg');
assert.equal(sourceOwner('/rork-2026-main/expo/node_modules/a/node_modules/b/index.js').packagePath, 'node_modules/a/node_modules/b');
assert.equal(sourceOwner('/app/auth.tsx'), null);
assert(sourceOwner('/other/node_modules/x/a.js').unresolved);
const packageInputs = new Map();
const unresolvedSources = [];
let firstPartyOrVirtual = 0;
for (let i = 0; i < map.sources.length; i++) {
  const owner = sourceOwner(map.sources[i]);
  if (!owner) { firstPartyOrVirtual++; continue; }
  if (owner.unresolved) { unresolvedSources.push(owner.unresolved); continue; }
  assert(!owner.filePath.split('/').includes('..'));
  const entries = packageInputs.get(owner.packagePath) || [];
  entries.push({ source: map.sources[i], content: map.sourcesContent[i], ...owner });
  packageInputs.set(owner.packagePath, entries);
}
const notices = ['KurdLove Android 146: collected third-party license evidence',
  'Candidate ' + artifact.candidateCommit,
  'This is a technical evidence collection, not a distribution-compliance approval.',
  'It is not added to the APK. Native dependencies, vendored subcomponents and separately licensed assets need their existing final acceptance.', ''];
const packages = [];
for (const [packagePath, sources] of [...packageInputs].sort(([a], [b]) => a.localeCompare(b))) {
  const directory = path.resolve(app, packagePath);
  assert(directory.startsWith(app + path.sep));
  const manifestPath = path.join(directory, 'package.json');
  const actual = fs.existsSync(manifestPath) ? json(manifestPath) : null;
  const pinned = lock.packages[packagePath];
  const metadataMatchesLock = Boolean(actual && pinned && actual.version === pinned.version);
  const licensePaths = fs.existsSync(directory) ? fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(?:licen[sc]e|copying|notice|copyright)(?:[._-].*)?$/i.test(entry.name))
    .map(entry => entry.name) : [];
  if (actual && typeof actual.license === 'string') {
    const linked = actual.license.match(/^SEE LICENSE IN (.+)$/i);
    if (linked) {
      const resolved = path.resolve(directory, linked[1]);
      if (resolved.startsWith(directory + path.sep) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) licensePaths.push(linked[1]);
    }
  }
  const sourceChecks = sources.map(item => {
    const location = path.resolve(app, item.filePath);
    assert(location.startsWith(app + path.sep));
    const sourceHash = typeof item.content === 'string' ? hashBytes(item.content) : null;
    if (!fs.existsSync(location) || !fs.statSync(location).isFile()) return { source: item.source, state: 'NO_LOCAL_FILE', sourceHash, alias: item.alias };
    const bytes = read(location);
    const exact = sourceHash !== null && hashBytes(bytes) === sourceHash;
    const newlineOnly = !exact && typeof item.content === 'string' && bytes.toString('utf8').replaceAll('\r\n', '\n') === item.content.replaceAll('\r\n', '\n');
    return { source: item.source, state: exact ? 'EXACT' : newlineOnly ? 'NEWLINE_ONLY' : 'DIFFERENT', sourceHash,
      localSha256: hashBytes(bytes), alias: item.alias };
  });
  const documents = [...new Set(licensePaths)].sort().map(name => {
    const file = path.join(directory, name);
    const bytes = read(file);
    assert(bytes.length < 1024 * 1024, 'Unexpected license size');
    return { name, file: relative(file), sha256: hashBytes(bytes), bytes: bytes.length, text: bytes.toString('utf8') };
  });
  const item = { packagePath, name: actual?.name || packagePath, version: actual?.version || null,
    lockedVersion: pinned?.version || null, lockIntegrity: pinned?.integrity || null,
    lockLicense: pinned?.license || null, declaredLicense: actual?.license || actual?.licenses || null,
    packageManifestSha256: actual ? hash(manifestPath) : null, metadataMatchesLock,
    sourceCount: sources.length, exactSources: sourceChecks.filter(x => x.state === 'EXACT').length,
    newlineOnlySources: sourceChecks.filter(x => x.state === 'NEWLINE_ONLY').length,
    sourceExceptions: sourceChecks.filter(x => !['EXACT', 'NEWLINE_ONLY'].includes(x.state)),
    mappedAliases: sourceChecks.filter(x => x.alias).map(x => ({ source: x.source, state: x.state })),
    licenseDocuments: documents.map(({ text, ...info }) => info),
    attributionState: !metadataMatchesLock ? 'METADATA_NOT_BOUND' : !documents.length ? 'NO_TOP_LEVEL_LICENSE_FILE' : 'LOCAL_LICENSE_TEXT_COLLECTED' };
  packages.push(item);
  notices.push('='.repeat(72), item.name + ' ' + item.version, 'Package path: ' + packagePath,
    'Declared license: ' + JSON.stringify(item.declaredLicense),
    'Source binding: ' + item.exactSources + ' exact; ' + item.newlineOnlySources + ' newline-only; ' + item.sourceExceptions.length + ' exceptions', '');
  for (const document of documents) notices.push('--- ' + document.name + ' (SHA-256 ' + document.sha256 + ') ---', document.text, '');
  if (!documents.length) notices.push('No top-level license document located. A manifest license label alone is not collected license text.', '');
}
const assets = ['assets/fonts/README.md', 'assets/fonts/NotoSansArabic-OFL.txt', 'assets/images/ICON-LICENSE.txt',
  'lib/i18n/format-data/intl-datetimeformat-LICENSE.txt', 'lib/i18n/format-data/intl-numberformat-LICENSE.txt'].map(file => {
  const p = 'rork-2026-main/expo/' + file;
  const digest = hash(path.join(candidate, p));
  assert.equal(digest, manifestFiles.get(p));
  notices.push('='.repeat(72), p, read(path.join(candidate, p)).toString('utf8'), '');
  return { file: p, sha256: digest, candidateBound: true };
});
const noticeText = notices.join('\n');
fs.writeFileSync(output('third-party-notices.android146.txt'), noticeText, { flag: 'wx' });
const summary = {
  sourceMapEntries: map.sources.length, firstPartyOrVirtualEntries: firstPartyOrVirtual,
  thirdPartyEntries: packages.reduce((n, item) => n + item.sourceCount, 0), packages: packages.length,
  lockedPackageMatches: packages.filter(item => item.metadataMatchesLock).length,
  packagesWithLicenseText: packages.filter(item => item.licenseDocuments.length > 0).length,
  licenseDocuments: packages.reduce((n, item) => n + item.licenseDocuments.length, 0),
  exactSourceMatches: packages.reduce((n, item) => n + item.exactSources, 0),
  newlineOnlySourceMatches: packages.reduce((n, item) => n + item.newlineOnlySources, 0),
  sourceExceptions: packages.reduce((n, item) => n + item.sourceExceptions.length, 0),
  unknownSourceOwners: unresolvedSources.length
};
assert.equal(summary.thirdPartyEntries + firstPartyOrVirtual + unresolvedSources.length, map.sources.length);
save('android-license-inventory.json', {
  format: 'kurdlove.c04-android-license-evidence.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
  result: 'TECHNICAL_LICENSE_COLLECTION_NOT_DISTRIBUTION_ACCEPTANCE', candidateCommit: artifact.candidateCommit,
  android: artifact.android, summary, packages, unresolvedSources, assets,
  inputs: [{ file: relative(receiptPath), sha256: hash(receiptPath) }, mapRecord,
    { file: relative(path.join(candidate, lockFile)), sha256: hash(path.join(candidate, lockFile)) }],
  notices: { file: relative(output('third-party-notices.android146.txt')), sha256: hashBytes(noticeText), bytes: Buffer.byteLength(noticeText), packagedInApk: false },
  retainedGate: 'H05: Rudaw redistribution permission remains unverified. This inventory does not replace rights-holder evidence or competent legal review.',
  limitations: ['Package license metadata and local text are recorded, not interpreted as legal approval.',
    'Top-level license files do not establish exhaustive vendored-component attribution.',
    'Native/Maven dependencies, non-JavaScript assets, iOS and admin artifacts are not covered by this JavaScript map.',
    'Missing or differing local source files are explicit exceptions, not matches or acceptance.'],
  boundaries: { packageInstallOrUpgrade: false, appOrCandidateChanged: false, appTestsRepeated: 0, newUserJourneyAccepted: false,
    networkRequests: 0, billingAttempts: 0, pushOrCi: false, publication: false, email: false, purchase: false },
  procedure: { file: relative(__filename), sha256: hash(__filename), pathParserAssertions: 4 }
});
console.log(JSON.stringify({ summary, missingText: packages.filter(x => !x.licenseDocuments.length).map(x => x.packagePath),
  sourceExceptionPackages: packages.filter(x => x.sourceExceptions.length).map(x => ({ path: x.packagePath, exceptions: x.sourceExceptions.length })), metadataMismatches: packages.filter(x => !x.metadataMatchesLock).map(x => x.packagePath) }));
