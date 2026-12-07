'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const parse5 = require('parse5');
const previous = require('../c04-pinned-root-licenses-2026-11-18/consolidate.cjs');
const { read, hash } = previous;
const xml = require('node:module').createRequire(path.resolve('rork-2026-main/expo/package.json'))('xml2js');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-final-root-bindings-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const previousHash = '6fac44d582bd4d380ce741f4d8c0e7d92a58063a47a720440c92c4e5b10753de';
const hermesCommit = '3477757eb2475555cf8d8df24bfb1deb0613880d';
const androidxCommit = '420da5f291449f11801e378c6789a328a06ec6cb';
const protobufCommit = '9fff46d7327c699ef970769d5c9fd0e44df08fc7';
const brotliCommit = '4363f2d74b8af198f78b08e10cd0b3ead48af590';
const hermesText = 'da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93';
const protobufText = '6e5e117324afd944dcf67f36cf329843bc1a92229a8cd9bb573d7a83130fea7d';
const brotliText = '3d180008e36922a4e8daec11c34c7af264fed5962d07924aea928c38e8663c94';
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const gitBlob = (b) => crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex');
const walk = (n, predicate) => predicate(n) ? n : (n.childNodes || []).map((c) => walk(c, predicate)).find(Boolean);

async function consolidate(baseline, evidence, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.equal(payload.components.length, 403);
  const documents = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(documents.size, payload.documents.length);
  for (const d of documents.values()) assert.equal(hash(Buffer.from(d.text)), d.id, 'Existing document hash');
  const responses = new Map();
  for (const req of evidence.requests.requests) {
    assert.equal(req.status, 200, 'Successful public source required');
    assert.ok(!responses.has(req.url), 'Duplicate request');
    const bytes = readFile(req.file);
    assert.equal(hash(bytes), req.sha256, 'Source response hash');
    assert.equal(bytes.length, req.bytes);
    responses.set(req.url, bytes);
  }
  const get = (url) => { assert.ok(responses.has(url), `Missing source: ${url}`); return responses.get(url); };
  const json = (url) => JSON.parse(get(url).toString('utf8').replace(/^\)\]\}'\n/, ''));
  const api = (repo, suffix) => `https://api.github.com/repos/${repo}/${suffix}`;
  const raw = (repo, commit, file) => `https://raw.githubusercontent.com/${repo}/${commit}/${file}`;
  const gitiles = (file, format = 'JSON') => `https://android.googlesource.com/platform/frameworks/support/+/${androidxCommit}/${file}?format=${format}`;
  const verifyText = (tree, file, bytes, expected) => {
    assert.equal(tree.truncated, false);
    const entry = tree.tree.find((e) => e.path === file);
    assert.ok(entry && entry.type === 'blob', 'Root license entry');
    assert.equal(gitBlob(bytes), entry.sha, 'License Git blob');
    assert.equal(bytes.length, entry.size);
    assert.equal(hash(bytes), expected, 'Reviewed license text');
    const text = bytes.toString('utf8');
    assert.deepEqual(Buffer.from(text), bytes);
    if (!documents.has(expected)) documents.set(expected, { id: expected, text });
  };

  // Hermes's exact Maven version is also the explicit tag in React Native's SDK metadata.
  const hermesRef = json(api('facebook/hermes', 'git/ref/tags/hermes-v250829098.0.17'));
  assert.equal(hermesRef.ref, 'refs/tags/hermes-v250829098.0.17');
  assert.deepEqual({ type: hermesRef.object.type, sha: hermesRef.object.sha }, { type: 'commit', sha: hermesCommit });
  assert.equal(readFile(evidence.hermesVersionFile).toString('utf8').trim(), 'hermes-v250829098.0.17');
  assert.ok(documents.has(hermesText));
  verifyText(json(api('meta/hermes', `git/trees/${hermesCommit}`)), 'LICENSE', Buffer.from(documents.get(hermesText).text), hermesText);

  // Bind the release notes to the relocated dependency and its own Java release version.
  const release = parse5.parse(get('https://developer.android.com/jetpack/androidx/releases/datastore').toString('utf8'));
  const heading = walk(release, (n) => n.tagName === 'h3' && n.attrs?.some((a) => a.name === 'id' && a.value === '1.1.7'));
  assert.ok(heading, 'Exact DataStore release section');
  const siblings = heading.parentNode.childNodes;
  const section = siblings.slice(siblings.indexOf(heading) + 1);
  const end = section.findIndex((n) => /^h[1-3]$/.test(n.tagName || ''));
  const releaseLink = section.slice(0, end < 0 ? section.length : end).map((n) => walk(n, (x) => x.tagName === 'a' && x.attrs.some((a) => a.name === 'href' && a.value.endsWith(`..${androidxCommit}/datastore`)))).find(Boolean);
  assert.ok(releaseLink, 'Release-to-source commit');
  const sourceTree = json(gitiles('datastore/datastore-preferences-external-protobuf/'));
  const gradle = Buffer.from(get(gitiles('datastore/datastore-preferences-external-protobuf/build.gradle', 'TEXT')).toString(), 'base64');
  assert.equal(gitBlob(gradle), sourceTree.entries.find((e) => e.name === 'build.gradle').id);
  assert.match(gradle.toString(), /repackage\(libs\.protobufLite\)/);
  assert.match(gradle.toString(), /targetPackage\s*=\s*"androidx\.datastore\.preferences\.protobuf"/);
  const catalog = evidence.catalog;
  assert.equal(catalog.source.url, gitiles('gradle/libs.versions.toml', 'TEXT'));
  const catalogSource = get(catalog.source.url);
  assert.equal(hash(catalogSource), catalog.source.sha256);
  assert.equal(hash(Buffer.from(catalogSource.toString(), 'base64')), catalog.decodedSha256);
  assert.deepEqual(catalog.library, { module: 'com.google.protobuf:protobuf-javalite', version: { ref: 'protobuf' } });
  assert.equal(catalog.version, '4.28.2', 'Relocated protobuf version');
  const protobufRef = json(api('protocolbuffers/protobuf', 'git/ref/tags/v28.2'));
  const protobufTag = json(protobufRef.object.url);
  assert.equal(protobufRef.ref, 'refs/tags/v28.2');
  assert.equal(protobufRef.object.sha, protobufTag.sha);
  assert.equal(protobufTag.tag, 'v28.2');
  assert.equal(protobufTag.object.type, 'commit');
  assert.equal(protobufTag.object.sha, protobufCommit);
  const pom = await xml.parseStringPromise(get(raw('protocolbuffers/protobuf', protobufCommit, 'java/pom.xml')));
  assert.equal(pom.project.version[0], catalog.version);
  assert.equal(pom.project.artifactId[0], 'protobuf-parent');
  verifyText(json(api('protocolbuffers/protobuf', `git/trees/${protobufCommit}`)), 'LICENSE', get(raw('protocolbuffers/protobuf', protobufCommit, 'LICENSE')), protobufText);

  // Unlike a date-only guess, every Java file from the published sources JAR matches the Git tree.
  const brotli = evidence.brotli;
  assert.equal(brotli.coordinate, 'org.brotli:dec:0.1.2');
  assert.equal(brotli.commit, brotliCommit);
  assert.equal(hash(readFile(brotli.archive)), brotli.archiveSha256);
  assert.equal(brotli.archiveSha256, '064ac1e41f475c1fd0479b6505f44b6e3bb044b948bddc75d56a496ebb85fbc3');
  assert.equal(brotli.all15JavaSourcesByteIdentical, true);
  assert.equal(brotli.normalizationApplied, false);
  assert.equal(brotli.sourceFiles.length, 15, 'All published Java sources');
  assert.equal(new Set(brotli.sourceFiles.map((f) => f.archiveEntry)).size, 15);
  const brotliTree = json(api('google/brotli', `git/trees/${brotliCommit}?recursive=1`));
  assert.equal(brotliTree.truncated, false);
  for (const f of brotli.sourceFiles) {
    const entry = brotliTree.tree.find((e) => e.path === f.repositoryPath);
    assert.equal(f.repositoryPath, `java/${f.archiveEntry}`);
    assert.ok(entry && entry.sha === f.gitBlobSha1 && entry.size === f.bytes && f.byteIdentical, 'Published source matches commit');
  }
  verifyText(brotliTree, 'LICENSE', get(raw('google/brotli', brotliCommit, 'LICENSE')), brotliText);

  const mappings = [
    { coordinate: 'com.facebook.hermes:hermes-android:250829098.0.17', documentId: hermesText, commit: hermesCommit, basis: 'Exact version tag and matching root Git blob; existing identical notice reused' },
    { coordinate: 'androidx.datastore:datastore-preferences-external-protobuf:1.1.7', documentId: protobufText, commit: androidxCommit, upstreamCommit: protobufCommit, upstreamVersion: '4.28.2', basis: 'Official release section -> repackage build -> parsed version catalog -> protobuf Java POM and root license' },
    { coordinate: 'org.brotli:dec:0.1.2', documentId: brotliText, commit: brotliCommit, basis: 'All 15 published Java source files byte-identical to pinned Git tree; matching root license' },
  ];
  for (const mapping of mappings) {
    const component = payload.components.find((c) => c.ecosystem === 'maven' && `${c.name}:${c.version}` === mapping.coordinate);
    assert.ok(component, 'Exact shipped component');
    assert.ok(component.declarations.every((d) => /MIT|BSD/.test(d.name)), 'Preserve original declared license');
    if (!component.notices.includes(mapping.documentId)) component.notices.push(mapping.documentId);
  }
  payload.documents = [...documents.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.documents.length, 92);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const c = payload.components[i];
    const old = baseline.components[i];
    assert.ok(old.notices.every((id) => c.notices.includes(id)));
    assert.equal(new Set(c.notices).size, c.notices.length);
    if (!mappings.some((m) => m.coordinate === `${c.name}:${c.version}`)) assert.deepEqual(c, old, 'No unrelated component change');
    for (const id of c.notices) assert.ok(documents.has(id));
  }
  return { payload, output: serialize(payload), mappings };
}

function inputs() {
  const old = previous.inputs();
  const base = previous.consolidate(old.baseline, old.bindings, old.collection, read);
  assert.equal(hash(base.output), previousHash);
  return { baseline: base.payload, evidence: {
    requests: JSON.parse(read(`${folder}/requests.json`)), catalog: JSON.parse(read(`${folder}/androidx-catalog-binding.json`)),
    brotli: JSON.parse(read(`${folder}/brotli-source-binding.json`)), hermesVersionFile: 'rork-2026-main/expo/node_modules/react-native/sdks/.hermesv1version',
  } };
}

async function main() {
  const input = inputs();
  const result = await consolidate(input.baseline, input.evidence, read);
  const tests = `${folder}/tests.tap`;
  const tap = read(tests).toString('utf8');
  for (const re of [/^# tests 8\r?$/m, /^# pass 8\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([previousHash, digest].includes(hash(read(target))), 'Unrelated local changes');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const files = ['requests.json', 'androidx-catalog-binding.json', 'brotli-source-binding.json', 'consolidate.cjs', 'consolidate.test.cjs', 'tests.tap'];
  const receipt = {
    format: 'kurdlove-final-root-text-bindings-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'THREE_REMAINING_MAVEN_ROOT_TEXT_BINDINGS_DELIVERED_LOCALLY',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { artifactSha256: previousHash, receipt: 'docs/verification/c04-pinned-root-licenses-2026-11-18/completion.json', preserved: true },
    summary: { components: 403, documents: 92, newRootBindings: 3, newDocuments: 1, technicalFullTextBindings: 256, unresolvedMavenRootBindings: 0, unchangedProviderContractReferences: 20, passedDeltaTests: 8 },
    mappings: result.mappings,
    evidence: files.map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
    boundaries: { appRebuilt: false, frozen8cf7e6eChanged: false, android147Changed: false, providerContractsAccepted: false, legalClearance: false, allVendoredNoticesComplete: false, reproducibleNativeBuildProven: false, newUserFlowAcceptance: false, privateCiAccessChanged: false, published: false },
    remaining: 'This closes only the three exact Maven root-text gaps. standard-navigation, remaining vendored/platform/font obligations, 20 provider contract references in two sets, competent rights disposition and final shared source/artifact binding remain under B06/C04. This local one-file delta is not included in frozen 8cf7e6e, Android 147 or the previous web package. Private CI cost/access and iOS prerequisites are unchanged.',
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { consolidate, inputs, read };
