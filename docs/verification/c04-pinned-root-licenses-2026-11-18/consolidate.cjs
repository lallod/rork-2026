'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const prior = require('../c04-notice-consolidation-2026-11-18/consolidate.cjs');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-pinned-root-licenses-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const priorHash = 'bc96114cdab3ed3f94b36c7b7c45f9dfcab7b15150e2ff1131d84eceed5c352b';
const apache = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';
const { read, hash } = prior;
const json = (file) => JSON.parse(read(file));
const serialize = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
// Each entry is a reviewed repository/version binding, not a generic license substitution.
const reviewed = {
  infer: ['meta/infer', '0.18.0', '92e60ed4d9e2d5d091194db287ad8f854aae9bf0', 1, /^com\.facebook\.infer\.annotation:infer-annotation:/],
  fresco: ['facebook/fresco', '3.6.0', 'ba4654541385c844f95ec6471efbc0b241213de0', 24, /^com\.facebook\.fresco:/],
  glide: ['bumptech/glide', '5.0.5', 'ebbf7e2680e0a5812bdb428034aa38fb9260dba7', 6, /^com\.github\.bumptech\.glide:/],
  yoga: ['facebook/yoga', '1.19.0', '8a65d8b6dc65fbe71d3fdfc0d4274fc3d7b0452d', 1, /^com\.facebook\.yoga:proguard-annotations:/],
  'sentry-java': ['getsentry/sentry-java', '8.31.0', '96c10a11aa3d061da25cec2b0fef95fc36cea798', 5, /^io\.sentry:(sentry|sentry-android(?:-core|-ndk|-replay)?):/],
  'sentry-native': ['getsentry/sentry-native', '0.12.3', '4579100e18f9118f766440adf5f2f6c5ddd03efb', 1, /^io\.sentry:sentry-native-ndk:/],
  pika: ['lukmccall/pika', '0.3.2', '198378fdc1e52c5611cc70a78250dc485ee2cb00', 1, /^io\.github\.lukmccall\.pika:pika-api:/],
  'purchases-hybrid': ['RevenueCat/purchases-hybrid-common', '18.26.0', 'd6c6fb2a1d65b5b4a4d222531e1634c13d4467ba', 1, /^com\.revenuecat\.purchases:purchases-hybrid-common:/],
  'purchases-android': ['RevenueCat/purchases-android', '10.15.1', '6b6dca10bd41f4238d37f94c1d232eed5ffc7d02', 2, /^com\.revenuecat\.purchases:purchases(?:-store-amazon)?:/],
  protobuf: ['protocolbuffers/protobuf', '3.25.8', 'a4cbdd3ed0042e8f9b9c30e8b0634096d9532809', 1, /^com\.google\.protobuf:protobuf-javalite:/],
  bolts: ['BoltsFramework/Bolts-Android', '1.4.0', '3def0de57eb06ea09056251be93e397ea28e34c1', 1, /^com\.parse\.bolts:bolts-tasks:/],
  avif: ['AOMediaCodec/libavif', '1.1.1.14d8e3c4', '14d8e3c4b8d74158ec96b4684e663fcea9cf5fb6', 1, /^org\.aomedia\.avif\.android:avif:/],
};

function consolidate(baseline, bindings, collection, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.equal(payload.components.length, 403);
  const documents = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(documents.size, payload.documents.length);
  for (const d of documents.values()) assert.equal(hash(Buffer.from(d.text)), d.id, 'Existing text hash');
  const components = new Map(payload.components.filter((c) => c.ecosystem === 'maven').map((c) => [`${c.name}:${c.version}`, c]));
  const unresolved = new Map(bindings.resolutions.filter((r) => r.status === 'UNRESOLVED').map((r) => [r.coordinate, r]));
  assert.equal(unresolved.size, 48);
  const responses = new Map();
  for (const req of collection.requests.filter((r) => r.file)) {
    const bytes = readFile(req.file);
    assert.equal(hash(bytes), req.sha256, 'API metadata hash');
    assert.equal(bytes.length, req.bytes);
    assert.equal(req.httpStatus, 200);
    responses.set(req.url, JSON.parse(bytes));
  }
  const get = (url) => {
    assert.ok(responses.has(url), `Missing metadata: ${url}`);
    return responses.get(url);
  };
  const mapped = [];
  const excluded = [];
  const seen = new Set();
  assert.equal(collection.groups.length, 13);
  assert.equal(new Set(collection.groups.map((g) => g.key)).size, 13);
  for (const group of collection.groups) {
    if (group.key === 'brotli') {
      assert.equal(group.result, 'NO_VERSION_BOUND_COMMIT');
      assert.equal(group.texts.length, 0);
      assert.deepEqual(group.attemptedTags.map((x) => x.result), ['HTTP_404', 'HTTP_404']);
      continue;
    }
    const rule = reviewed[group.key];
    assert.ok(rule, 'Unreviewed repository');
    const [repo, version, commit, count, name] = rule;
    assert.equal(group.repo, repo, 'Repository binding');
    assert.equal(group.commit, commit, 'Reviewed commit binding');
    assert.equal(group.components.length, count);
    assert.equal(group.result, 'PINNED_ROOT_TEXT_COLLECTED_REQUIRES_REVIEW');
    const api = `https://api.github.com/repos/${repo}`;
    if (group.key === 'avif') {
      assert.equal(group.observedRef, '14d8e3c4');
      assert.equal(get(`${api}/commits/14d8e3c4`).sha, commit, 'Commit-prefix resolution');
    } else {
      const expectedRef = group.key === 'infer' ? `infer-annotation-${version}` : group.observedRef;
      assert.ok(expectedRef === version || expectedRef === `v${version}` || group.key === 'infer', 'Version tag');
      let ref;
      if (group.key === 'infer') {
        const seed = collection.newAccessBasis.subsequentPublicApiObservation;
        assert.equal(seed.httpStatus, 200);
        ref = seed;
      } else ref = get(`${api}/git/ref/tags/${expectedRef}`);
      assert.equal(ref.ref, `refs/tags/${expectedRef}`);
      let object = ref.object;
      for (let depth = 0; object.type === 'tag' && depth < 2; depth++) {
        const tag = get(object.url);
        assert.equal(tag.sha, object.sha);
        assert.equal(tag.tag, expectedRef);
        object = tag.object;
      }
      assert.equal(object.type, 'commit');
      assert.equal(object.sha, commit, 'Tag-to-commit chain');
    }
    const tree = get(`${api}/git/trees/${commit}`);
    assert.equal(tree.truncated, false);
    const wanted = group.key === 'yoga' ? ['LICENSE', 'LICENSE-examples'] : group.key === 'bolts' ? ['LICENSE', 'PATENTS'] : [group.key === 'pika' ? 'LICENSE.txt' : 'LICENSE'];
    assert.deepEqual(group.texts.map((t) => t.path).sort(), wanted.sort(), 'Required root files');
    const ids = [];
    for (const record of group.texts) {
      const bytes = readFile(record.file);
      assert.equal(hash(bytes), record.sha256, 'Root text hash');
      assert.equal(bytes.length, record.bytes);
      const blob = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
      assert.equal(blob, record.gitBlobSha1, 'Git blob hash');
      const entry = tree.tree.find((e) => e.path === record.path);
      assert.ok(entry && entry.type === 'blob' && entry.sha === blob && entry.size === bytes.length, 'Root tree membership');
      assert.equal(record.url, `https://raw.githubusercontent.com/${repo}/${commit}/${record.path}`, 'Pinned text URL');
      assert.ok(collection.requests.some((r) => r.url === record.url && r.httpStatus === 200 && r.sha256 === record.sha256));
      const text = bytes.toString('utf8');
      assert.deepEqual(Buffer.from(text), bytes);
      if (group.key === 'yoga' && record.path === 'LICENSE-examples') {
        excluded.push({ group: group.key, ...record, reason: 'Explicitly scoped to examples, not the proguard-annotations library. Preserved as source evidence; not represented as a library grant.' });
        continue;
      }
      if (!documents.has(record.sha256)) documents.set(record.sha256, { id: record.sha256, text });
      ids.push(record.sha256);
    }
    if (group.key === 'glide') {
      assert.ok(documents.has(apache), 'Glide requires the complete Apache body in addition to its mixed root notice');
      ids.push(apache);
    }
    for (const coordinate of group.components) {
      assert.match(coordinate, name, 'Component repository ownership');
      assert.equal(coordinate.split(':').at(-1), version, 'Component version');
      assert.ok(unresolved.has(coordinate) && !seen.has(coordinate), 'Only previously unresolved components once');
      seen.add(coordinate);
      const component = components.get(coordinate);
      assert.deepEqual(component.declarations, unresolved.get(coordinate).declared.map(({ name, url }) => ({ name, url })));
      for (const id of ids) if (!component.notices.includes(id)) component.notices.push(id);
      mapped.push({ coordinate, repository: repo, ref: group.observedRef, commit, documentIds: ids, status: 'VERSION_PINNED_ROOT_TEXT_BOUND_NOT_LEGAL_ACCEPTANCE' });
    }
  }
  assert.equal(mapped.length, 45);
  const remaining = [...unresolved.keys()].filter((c) => !seen.has(c)).sort();
  assert.deepEqual(remaining, ['androidx.datastore:datastore-preferences-external-protobuf:1.1.7', 'com.facebook.hermes:hermes-android:250829098.0.17', 'org.brotli:dec:0.1.2']);
  payload.documents = [...documents.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const current = payload.components[i];
    assert.ok(baseline.components[i].notices.every((id) => current.notices.includes(id)), 'Preserve previous bindings');
    assert.equal(new Set(current.notices).size, current.notices.length);
    for (const id of current.notices) assert.ok(documents.has(id));
  }
  return { payload, output: serialize(payload), mapped, remaining, excluded };
}

function inputs() {
  const old = prior.inputs();
  const base = prior.consolidate(old.baseline, old.bindings, old.supplement, read);
  assert.equal(hash(base.output), priorHash, 'Reconstruct preserved prior consolidation');
  return { baseline: base.payload, bindings: old.bindings, collection: json(`${folder}/collection.json`) };
}

function main() {
  const input = inputs();
  const result = consolidate(input.baseline, input.bindings, input.collection, read);
  const report = `${folder}/tests.tap`;
  const tap = read(report).toString('utf8');
  for (const pattern of [/^# tests 10\r?$/m, /^# pass 10\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, pattern);
  const digest = hash(result.output);
  assert.ok([priorHash, digest].includes(hash(read(target))), 'Do not overwrite unrelated local changes');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  else assert.deepEqual(read(target), result.output);
  const receipt = {
    format: 'kurdlove-pinned-root-license-consolidation-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: '45_VERSION_PINNED_ROOT_BINDINGS_ADDED_TO_LOCAL_NOTICE_DATA',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { file: 'docs/verification/c04-notice-consolidation-2026-11-18/completion.json', artifactSha256: priorHash, preservedEvidence: true },
    summary: { components: result.payload.components.length, documents: result.payload.documents.length, newRootBindings: 45, previousFullTextBindings: 208, totalTechnicalFullTextBindings: 253, remainingRootBindings: 3, providerContractReferences: 20, priorSupplementalOccurrencesPreserved: 8 },
    mappings: result.mapped, remainingRootBindings: result.remaining, excludedFromProduct: result.excluded,
    retainedSpecialTexts: ['Complete Glide composite notice plus full Apache-2.0 body', 'Complete Bolts PATENTS, not relabelled as BSD-only', 'Complete libavif composite license', 'Earlier Sentry replay consent/debug-use clauses'],
    evidence: { collection: { file: `${folder}/collection.json`, sha256: hash(read(`${folder}/collection.json`)) }, tests: { file: report, sha256: hash(read(report)), passed: 10, failed: 0 } },
    boundaries: { agreementsAccepted: false, legalClearance: false, reproducibleNativeBuildProven: false, allVendoredCodeCleared: false, runtimeCodeChanged: false, oldEvidenceReopened: false, frozen8cf7e6eChanged: false, android147Changed: false, appRebuilt: false, published: false, newUserFlowAcceptance: false },
    remaining: 'Three exact root bindings, standard-navigation, remaining vendored/platform/font rights and competent final disposition remain under existing B06/C04. Provider contracts remain unresolved. This one-file local data delta is not yet in frozen 8cf7e6e, Android 147 or the prior web package. Do not rebuild per notice increment. Private CI cost/access blocker is unchanged. Brotli hit two actual missing-tag responses; require a different concrete source binding before retry.',
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest, bytes: result.output.length }));
}

if (require.main === module) main();
module.exports = { consolidate, inputs, read, hash };
