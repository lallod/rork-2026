'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: relative(path.resolve(root, file)), sha256: hash(read(file))});
const reportFile = path.join(__dirname, 'fulltext-reconciliation.json');
const report = json(reportFile);
const payload = json('rork-2026-main/expo/assets/legal/third_party_notices.json');
const bindingFile = 'docs/verification/c04-notices147-2026-11-18/source-candidate.json';
const binding = json(bindingFile);
const inventory = json('docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json');
const output = path.join(__dirname, 'completion.json');
assert(!fs.existsSync(output), 'Preserve completed evidence');

for (const item of report.references) assert.equal(hash(read(item.file)), item.sha256, item.file);
const docs = new Map(payload.documents.map(item => [item.id, item.text]));
const components = new Map(payload.components.filter(item => item.ecosystem === 'maven').map(item => [item.name + ':' + item.version, item]));
const native = new Map(inventory.libraries.filter(item => item.coordinate).map(item => [item.coordinate, item]));
assert.equal(new Set(report.resolutions.map(row => row.coordinate)).size, 276);
assert.deepEqual([...components.keys()].sort(), report.resolutions.map(row => row.coordinate).sort());
for (const row of report.resolutions) {
  const component = components.get(row.coordinate);
  assert.deepEqual(row.declared, component.declarations);
  assert.deepEqual(row.previousNoticeIds, component.notices);
  assert.equal(row.legalAcceptance, false);
  for (const text of row.licenseTexts) {
    const bytes = text.file ? read(text.file) : Buffer.from(docs.get(text.existingPayloadDocumentId));
    assert.equal(hash(bytes), text.sha256);
  }
  if (row.status === 'CANONICAL_TEXT_BOUND_TO_DECLARED_LICENSE') {
    assert(row.declared.length && row.declared.every(item => /apache/i.test(item.name)));
    assert.equal(row.licenseTexts.length, 1);
    assert.equal(row.licenseTexts[0].license, 'Apache-2.0');
  } else if (row.status === 'EXACT_NPM_OWNER_LICENSE_REUSED') {
    const pkg = native.get(row.coordinate).package;
    assert(pkg.metadataMatchesLock);
    assert.deepEqual(row.owner, {name: pkg.name, version: pkg.version});
    assert.equal(pkg.version, component.version);
    const owner = payload.components.find(item => item.ecosystem === 'npm' && item.name === pkg.name && item.version === pkg.version);
    const ownedIds = new Set([...(pkg.licenseFiles || []).map(item => item.sha256), ...(owner?.notices || [])]);
    for (const text of row.licenseTexts) assert(ownedIds.has(text.sha256));
  } else if (row.status === 'SAME_VERSION_REACT_NATIVE_ROOT_LICENSE_REUSED') {
    assert.equal(component.name, 'com.facebook.react:react-android');
    const owner = payload.components.find(item => item.ecosystem === 'npm' && item.name === 'react-native' && item.version === component.version);
    for (const text of row.licenseTexts) assert(owner.notices.includes(text.sha256));
  } else if (row.status === 'PREVIOUS_ARTIFACT_LICENSE_TEXT_REUSED') {
    for (const text of row.licenseTexts) assert(component.notices.includes(text.sha256));
  } else {
    assert(['UNRESOLVED', 'NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION'].includes(row.status));
    assert.equal(row.licenseTexts.length, 0);
  }
}
for (const source of report.sources) {
  const text = read(source.file).toString('utf8');
  assert.equal(hash(Buffer.from(text)), source.sha256);
  const normalized = value => value.replace(/\r\n/g, '\n').trim();
  for (const id of source.existingPayloadDocumentIds) assert.equal(normalized(docs.get(id)), normalized(text));
}
const grouped = [...new Set(report.resolutions.filter(row => row.group).map(row => row.group))];
assert.equal(grouped.length, 13);
const githubRequests = report.requests.filter(item => new URL(item.url).hostname === 'api.github.com');
assert.equal(report.requests.length, 3);
assert.equal(githubRequests.length, 2);
assert(githubRequests.every(item => item.result === 'REQUEST_FAILED' && item.errorType === 'TypeError' && item.url.includes('/facebook/fresco/')));
// The collector's refsTried includes planned candidates, not necessarily actual requests.
const groupDispositions = grouped.map(group => ({group,
  components: report.resolutions.filter(row => row.group === group).length,
  attemptedRequests: group === 'fresco' ? 2 : 0,
  result: group === 'fresco' ? 'TWO_REQUEST_FAILURES_NO_HTTP_RESPONSE' : 'NOT_ATTEMPTED_AFTER_HOST_STOP',
  licenseOrVersionAbsenceProven: false}));
const bound = report.resolutions.filter(row => row.licenseTexts.length).length;
const terms = report.resolutions.filter(row => row.status === 'NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION');
const unresolved = report.resolutions.filter(row => row.status === 'UNRESOLVED');
assert.deepEqual([bound, terms.length, unresolved.length], [208, 20, 48]);
assert.equal(bound + terms.length + unresolved.length, components.size);
assert.equal(groupDispositions.reduce((sum, row) => sum + row.components, 0), 46);
const sourceGaps = unresolved.filter(row => !row.group).map(({coordinate, reason}) => ({coordinate, reason}));
assert.equal(sourceGaps.length, 2);
for (const item of binding.candidate.changes) {
  assert.equal(hash(read(item.file)), item.sha256);
  assert.equal(hash(read(path.join(binding.candidate.directory, item.file))), item.sha256);
}
assert.equal(hash(read(binding.android.apk.file)), binding.android.apk.sha256);
assert.equal(hash(read(binding.candidate.manifest.file)), binding.candidate.manifest.sha256);
const result = {format: 'kurdlove.c04-native-fulltext-completion.v1', taskIds: ['B06', 'C04'],
  recordedAt: new Date().toISOString(), result: 'OFFLINE_RECONCILIATION_VERIFIED_NOT_LEGAL_OR_RELEASE_ACCEPTANCE',
  summary: report.summary,
  verification: {uniqueCoordinatesAndDeclarationsMatch: true, textHashesMatch: true, ownerAndVersionBindingsMatch: true,
    boundPlusTermsPlusUnresolvedEqualsInventory: true, canonicalApacheAlreadyPresentInThreePayloadDocuments: true,
    sourceCandidateAndApkUnchanged: true, appAcceptanceTestsRepeated: 0},
  sourceAccess: {groupDispositions, sourceBindingGaps: sourceGaps,
    actualRequests: githubRequests, exactFailureCause: 'Not recorded beyond fetch TypeError; no HTTP status observed. No inference of authentication, rate limit or missing license.',
    correction: 'For all 13 groups, the original generic failure label means no binding obtained. refsTried is a candidate list: only the two Fresco requests actually ran. This completion clarifies the original receipt without replacing it.',
    stop: 'Two consecutive public-host request failures. No further request, alternate credential or access-route retry in this pass.',
    distinctFromPrivateCiCostBlock: true},
  termsReferences: terms.map(({coordinate, declared}) => ({coordinate, declared})),
  retainedCandidate: {commit: binding.candidate.commit, android: binding.android.apk},
  limitations: ['208 component-to-license-body mappings are not 208 newly retrieved texts or full redistribution acceptance.',
    'The mappings are evidence only: Android147 still contains its previously verified payload unchanged.',
    'Vendored copyright, NOTICE, patent and additional license requirements remain subject to existing B06 criteria.',
    '48 unresolved Maven body bindings, 20 separate provider-terms dispositions, standard-navigation, H05 font rights and other-platform evidence remain open.',
    'No private CI approval/cost basis, iOS or web distribution acceptance, competent rights acceptance or M1 completion is claimed.'],
  boundaries: {networkDuringVerification: false, productChanges: false, candidateChanges: false, rebuild: false,
    mobileTest: false, privateAccountAccess: false, termsAccepted: false, email: false, purchase: false, upload: false, publication: false},
  references: [reportFile, bindingFile, __filename].map(evidence)};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, bound, providerTerms: terms.length, unresolved: unresolved.length,
  attemptedGroups: 1, stoppedGroups: 12, exactSourceBindingGaps: 2, output: relative(output)}));
