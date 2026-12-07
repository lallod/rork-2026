'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const previous = require('../c04-final-root-bindings-2026-11-18/consolidate.cjs');
const { read } = previous;
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-rn-native-notices-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const baselineHash = '07f9c44d0de7841841e9989a110b9fa0d62e674e856b4d59084ad46b7f041a49';
const rules = {
  boost: ['1_83_0', 'boostorg/boost', 'boost-1.83.0', '564e2ac16907019696cdaba8a93e3588ec596062', ['LICENSE_1_0.txt']],
  doubleconversion: ['1.1.6', 'google/double-conversion', 'v1.1.6', '361924fb61c043627d4179e941a102d543f6efa0', ['LICENSE']],
  fastFloat: ['8.0.0', 'fastfloat/fast_float', 'v8.0.0', '77cc847c842c49e7e3477c1e95da2b6540166d66', ['LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-BOOST']],
  fmt: ['12.1.0', 'fmtlib/fmt', '12.1.0', '407c905e45ad75fc29bf0f9bb7c5c2fd3475976f', ['LICENSE']],
  folly: ['2024.11.18.00', 'facebook/folly', 'v2024.11.18.00', '0660ead5b610047a279cc291129e98e3f2a1fc37', ['LICENSE']],
  glog: ['0.3.5', 'google/glog', 'v0.3.5', 'a6a166db069520dbbd653c97c2e5b12e08a8bb26', ['COPYING']],
};

function consolidate(baseline, collection, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.equal(payload.components.length, 403);
  const docs = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(docs.size, payload.documents.length);
  for (const d of docs.values()) assert.equal(hash(Buffer.from(d.text)), d.id);
  const owner = payload.components.find((c) => c.ecosystem === 'maven' && c.name === 'com.facebook.react:react-android' && c.version === '0.86.3');
  assert.ok(owner, 'Exact shipped Maven owner');
  const rn = collection.reactNative;
  assert.equal(rn.repository, 'facebook/react-native');
  assert.equal(rn.tag, 'v0.86.3');
  assert.equal(rn.commit, '95cffbff2e071e278987c7d7cd51fbc970dd5622');
  assert.ok(rn.refs.some((r) => r.ref === 'refs/tags/v0.86.3^{}' && r.commit === rn.commit));
  const verifiedRead = (record) => {
    const bytes = readFile(record.file);
    assert.equal(hash(bytes), record.sha256, 'Source hash');
    if (record.bytes != null) assert.equal(bytes.length, record.bytes);
    return bytes;
  };
  for (const record of collection.sources) verifiedRead(record);
  for (const [record, localSuffix] of [[rn.catalog, '/gradle/libs.versions.toml'], [rn.build, '/ReactAndroid/build.gradle.kts']]) {
    assert.equal(record.status, 200);
    assert.equal(record.url, `https://raw.githubusercontent.com/${rn.repository}/${rn.commit}/packages/react-native${localSuffix}`);
    const local = collection.sources.find((s) => s.file.endsWith(localSuffix));
    assert.ok(local, 'Installed recipe evidence');
    assert.deepEqual(verifiedRead(record), verifiedRead(local), 'Pinned recipe byte identity');
  }
  assert.equal(collection.groups.length, 6);
  assert.equal(new Set(collection.groups.map((g) => g.key)).size, 6);
  const mappings = [];
  for (const g of collection.groups) {
    assert.ok(rules[g.key], 'Reviewed dependency only');
    const [version, repo, tag, commit, files] = rules[g.key];
    assert.equal(g.version, version, 'Native dependency version');
    assert.equal(collection.versions[g.key], version);
    assert.equal(g.binding.repository, repo);
    assert.equal(g.binding.tag, tag);
    assert.equal(g.binding.commit, commit, 'Version-pinned source commit');
    const resolvedRef = g.binding.refs.find((r) => r.ref === `refs/tags/${tag}^{}`) || g.binding.refs.find((r) => r.ref === `refs/tags/${tag}`);
    assert.equal(resolvedRef?.commit, commit);
    assert.equal(g.result, 'PINNED_DECLARED_NATIVE_DEPENDENCY_ROOT_TEXT_COLLECTED');
    assert.deepEqual(g.texts.map((t) => t.repositoryPath), files, 'All collected license alternatives retained');
    const ids = [];
    for (const text of g.texts) {
      assert.equal(text.status, 200);
      assert.equal(text.url, `https://raw.githubusercontent.com/${repo}/${commit}/${text.repositoryPath}`);
      const bytes = verifiedRead(text);
      const string = bytes.toString('utf8');
      assert.deepEqual(Buffer.from(string), bytes, 'Original UTF-8 bytes');
      if (!docs.has(text.sha256)) docs.set(text.sha256, { id: text.sha256, text: string });
      if (!owner.notices.includes(text.sha256)) owner.notices.push(text.sha256);
      ids.push(text.sha256);
    }
    mappings.push({ dependency: g.key, version, repository: repo, tag, commit, documentIds: ids, owner: 'com.facebook.react:react-android:0.86.3', scope: 'DECLARED_ANDROID_NATIVE_RECIPE_ROOT_NOTICE_NOT_REPRODUCIBLE_BINARY_LINK_PROOF' });
  }
  payload.documents = [...docs.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.documents.length, 100);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const c = payload.components[i], old = baseline.components[i];
    assert.ok(old.notices.every((id) => c.notices.includes(id)));
    if (c !== owner) assert.deepEqual(c, old, 'Unrelated component unchanged');
    assert.equal(new Set(c.notices).size, c.notices.length);
    for (const id of c.notices) assert.ok(docs.has(id));
  }
  return { payload, output: serialize(payload), mappings };
}

async function inputs() {
  const source = previous.inputs();
  const baseline = await previous.consolidate(source.baseline, source.evidence, read);
  assert.equal(hash(baseline.output), baselineHash, 'Preserved prior data');
  return { baseline: baseline.payload, collection: JSON.parse(read(`${folder}/collection.json`)) };
}

async function main() {
  const input = await inputs();
  const result = consolidate(input.baseline, input.collection, read);
  const tests = `${folder}/tests.tap`;
  const tap = read(tests).toString('utf8');
  for (const re of [/^# tests 7\r?$/m, /^# pass 7\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([baselineHash, digest].includes(hash(read(target))), 'Do not replace unrelated work');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const files = ['collection.json', 'consolidate.cjs', 'consolidate.test.cjs', 'tests.tap'];
  const receipt = {
    format: 'kurdlove-react-native-vendored-notice-binding-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'SIX_DECLARED_REACT_NATIVE_CPP_ROOT_NOTICE_GROUPS_ADDED_LOCALLY',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { artifactSha256: baselineHash, receipt: 'docs/verification/c04-final-root-bindings-2026-11-18/completion.json', preserved: true },
    summary: { components: 403, documents: 100, newDocuments: 8, nativeRecipeGroups: 6, changedComponents: 1, unchangedMavenFullTextBindings: 256, unchangedProviderContractReferences: 20, passedDeltaTests: 7 },
    mappings: result.mappings,
    review: { follyFarmhashTailPreserved: true, glogAdditionalGettimeofdayNoticePreserved: true, fmtObjectCodeExceptionPreserved: true, fastFloatLicenseAlternativesPreservedWithoutSelectingOne: true, fastFloatLicenseChoiceSource: 'https://raw.githubusercontent.com/fastfloat/fast_float/77cc847c842c49e7e3477c1e95da2b6540166d66/README.md#license', apacheBodies: 'Sections 1-9 match the previously retained Apache text after whitespace normalization; original copyright/attribution tails remain unmodified.' },
    evidence: files.map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
    transport: { initialSandboxGitAttempt: 'Public fmt ls-remote failed connecting through the sandbox proxy; no reference was returned.', subsequentApprovedPublicRead: 'Same read succeeded with execution approval; six remaining repository references and ten source files then collected without credentials.', privateCiAccessChanged: false },
    boundaries: { runtimeCodeChanged: false, appRebuilt: false, frozenCandidateChanged: false, android147Changed: false, published: false, legalClearance: false, allVendoredComponentsCleared: false, nativeBinaryReproduced: false, newUserFlowAcceptance: false },
    remaining: 'This is only the six version-declared React Native native recipe groups. Other already-in-scope native owners and their nested notices remain to be bound where required (Hermes, Fresco/image codecs, libavif codecs, Sentry native, zstd and the C++ runtime); do not reopen completed root licenses. standard-navigation, provider agreements, font/other-platform rights and competent final disposition remain separate. The one-file local notice delta still needs eventual shared source/artifact binding; do not rebuild per increment.',
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { consolidate, inputs, read };
