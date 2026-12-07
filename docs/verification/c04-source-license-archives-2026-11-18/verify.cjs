const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const collection = read('docs/verification/c04-source-license-archives-2026-11-18/collection.json');
const inspection = read('docs/verification/c04-source-license-archives-2026-11-18/inspection.json');
const prior = read('docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json');
const expected = prior.resolutions.filter((x) => x.status === 'UNRESOLVED').map((x) => x.coordinate).sort();
assert.equal(expected.length, 48);
assert.deepEqual(collection.archives.map((x) => x.coordinate).sort(), expected);
assert.deepEqual(inspection.archives.map((x) => x.coordinate).sort(), expected);
for (const row of collection.archives) {
  assert.equal(row.httpStatus, 200);
  assert.equal(hash(fs.readFileSync(path.join(root, row.file))), row.sha256);
  assert.equal(hash(fs.readFileSync(path.join(root, row.pom.cachedFile))), row.pomSha256);
  if (row.result !== 'DOWNLOADED_NOT_EXECUTED') {
    assert.equal(row.coordinate, 'io.sentry:sentry-android:8.31.0');
    assert.match(row.error.message, /^EEXIST:/);
    assert.equal(inspection.archives.find((x) => x.coordinate === row.coordinate).identicalCacheFileVerified, true);
  }
}
const candidates = inspection.archives.flatMap((x) => x.candidates.map((c) => ({ coordinate: x.coordinate, ...c })));
assert.equal(candidates.length, 8);
for (const row of candidates) {
  const bytes = fs.readFileSync(path.join(root, row.file));
  assert.equal(hash(bytes), row.textSha256);
  assert.equal(bytes.length, row.bytes);
  const text = bytes.toString('utf8');
  if (row.kind === 'LEADING_LICENSE_COMMENT_REQUIRES_REVIEW') {
    assert.match(text, /Permission is hereby granted/);
    assert.match(text, /copyright notice and this permission notice/);
    assert.match(text, /IN NO EVENT/);
    assert.match(text, /SOFTWARE/);
  } else {
    assert.equal(row.entry, 'io/sentry/vendor/gson/LICENSE');
    assert.equal(row.textSha256, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30');
  }
}
const payload = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const apk = 'tmp/c04-notices147-20261118.apk';
assert.equal(hash(fs.readFileSync(path.join(root, payload))), '001e1af08131ba760ccf75cf8593f24f3e7521a081c905963d0994f8119fe149');
assert.equal(hash(fs.readFileSync(path.join(root, apk))), '48312c790bf0e4e1f05ae7ee48bf1a93f274bdc05bff0c96d5b7ef314c06c80f');
const completion = {
  format: 'kurdlove-versioned-source-license-completion-v1',
  taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
  result: 'BOUNDED_ARCHIVE_EVIDENCE_COMPLETE_NOT_COMPONENT_LICENSE_ACCEPTANCE',
  summary: {
    previouslyUnresolvedComponents: 48, sourceResponsesHttp200: 48,
    distinctArchiveDigests: new Set(collection.archives.map((x) => x.sha256)).size,
    sourceArchivesInspected: 48, versionBoundEmbeddedNoticeOccurrences: 8,
    uniqueEmbeddedTexts: 7, componentsWithEmbeddedNotices: 3,
    rootLicenseBindingsClosed: 0, rootLicenseBindingsStillOpen: 48,
    previous208BindingsRetained: true, nonOssTermsStillOpen: 20,
  },
  collectionCorrection: {
    coordinate: 'io.sentry:sentry-android:8.31.0',
    originalReceiptPreserved: true,
    explanation: 'HTTP 200 returned the same 261-byte manifest-only archive as AndroidX. The exclusive cache write reported EEXIST, not a network failure. The existing file was hash-verified and inspected; no second download was performed.',
    collectorDeduplicationFixed: true,
  },
  findings: [
    'Version-bound source archives are available from Maven Central/Google Maven; unavailable GitHub API access did not prove missing versions or licensing.',
    'Most source files refer to a repository-root LICENSE not included in these source JARs. Those references alone do not supply the missing full text.',
    'Hermes release Java sources are exact-version-bound, but do not include the native engine root license; the original native binding gap remains.',
    'AndroidX shaded protobuf and Sentry Android umbrella artifacts contain only a manifest; the AVIF source archive contains only a 12-byte README.',
    'Seven MIT-based comment occurrences cover adapted files in Sentry core/replay and Android core; three replay occurrences also contain an additional consent/debug-use condition. The eighth notice is vendored Gson Apache 2.0. They are not licenses for all of Sentry.',
  ],
  additionalClause: {
    component: 'io.sentry:sentry-android-replay:8.31.0',
    entries: candidates.filter((x) => x.coordinate === 'io.sentry:sentry-android-replay:8.31.0').map((x) => ({ entry: x.entry, textSha256: x.textSha256 })),
    disposition: 'Retain the full original condition in existing B06/C04 rights review; do not label these excerpts as unmodified MIT or accept conditions automatically.',
    scopedAppCodeObservation: {
      file: 'rork-2026-main/expo/lib/monitoring/sentry.ts',
      sha256: hash(fs.readFileSync(path.join(root, 'rork-2026-main/expo/lib/monitoring/sentry.ts'))),
      observed: 'attachScreenshot and attachViewHierarchy are false. This initializer does not explicitly configure replay.',
      limitation: 'A code observation is not evidence of runtime consent, SDK defaults, absence of capture, or absence of transmission; no new user flow is approved.',
    },
  },
  reviewedAdditionalReferences: [
    { url: 'https://developers.google.com/open-source/licenses/bsd', source: 'protobuf-javalite 3.25.8 source header', observedCopyright: '2025 Google LLC', sourceHeaderCopyright: '2008 Google Inc.', disposition: 'Current referenced page examined, not silently substituted for a version-bound root notice' },
    { url: 'https://opensource.org/license/MIT', source: 'Brotli 0.1.2 source header links opensource.org/licenses/MIT', disposition: 'Generic MIT body examined; not treated as complete component copyright/notice inventory' },
  ],
  verified: [
    'All 48 unresolved coordinates covered exactly once; no resolved component rescanned',
    '48 archive bindings and versioned POM files match recorded SHA-256 values',
    '8 extracted notice occurrences match 7 preserved text hashes and byte counts',
    'Product notice payload and signed Android 147 hashes unchanged',
  ],
  nextWithinExistingTask: 'Keep these source bindings and embedded notices for the existing B06/C04 notice consolidation. Obtain the missing version-bound root LICENSE/NOTICE/PATENTS evidence only when a genuinely new source/access basis is available; do not repeat this archive collection.',
  boundaries: {
    appCodeChanged: false, productPayloadChanged: false, candidateChanged: false,
    acceptedAppTestsRepeated: false, downloadedCodeExecuted: false,
    githubRetried: false, secretsUsed: false, emailsSent: false,
    providerSettingsChanged: false, payment: false, published: false,
    legalAcceptance: false, appReadinessClaimed: false,
  },
  inspectionLimits: ['Notice-name files and leading comments in Java/Kotlin/C/C++ header/source files only', 'Files above 2 MiB are skipped; at most 128 MiB expanded text per archive', 'Not a complete source licensing audit or proof that no other notices exist'],
  references: ['collection.json', 'inspection.json', 'collect.cjs', 'inspect.ps1', 'verify.cjs'],
};
fs.writeFileSync(path.join(__dirname, 'completion.json'), JSON.stringify(completion, null, 2) + '\n');
console.log(JSON.stringify({ result: completion.result, ...completion.summary }));
