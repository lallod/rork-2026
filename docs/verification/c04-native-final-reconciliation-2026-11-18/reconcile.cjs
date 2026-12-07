'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const previous = require('../c04-avif-notices-2026-11-18/consolidate.cjs');
const { read, apacheLicense } = previous;
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-native-final-reconciliation-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const baselineHash = 'daed8cba5cfccd287a77322383c9f33d63309e3bbb348484433ebaaaeabc901b';
const graphicsCommit = '8a05a22af450d589ef911d772a001a49dcb05b71';
const gifCommit = '59935452492ed02b828873d792da12d43d8a7421';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const gitBlob = (b) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest('hex');
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const json = (file) => JSON.parse(read(file).toString('utf8').replace(/^\uFEFF/, ''));
function reconcile(baseline, evidence, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.components.length, 404);
  const docs = new Map(payload.documents.map((d) => [d.id, d]));
  for (const d of docs.values()) assert.equal(hash(Buffer.from(d.text)), d.id);
  const component = (name, ecosystem = 'maven') => {
    const c = payload.components.filter((c) => c.name === name && c.ecosystem === ecosystem);
    assert.equal(c.length, 1, `Unique existing owner: ${name}`); return c[0];
  };
  const verified = (row) => {
    assert.ok(row?.file, 'Evidence file required');
    const bytes = readFile(row.file); assert.equal(hash(bytes), row.sha256, 'Evidence hash');
    if (row.bytes != null) assert.equal(bytes.length, row.bytes);
    return bytes;
  };
  const request = (url) => {
    const row = evidence.collection.requests.find((r) => r.url === url);
    assert.equal(row?.status, 200, 'Successful exact source');
    let bytes = verified(row);
    if (url.endsWith('format=TEXT')) {
      const base64 = bytes.toString().trim(); bytes = Buffer.from(base64, 'base64');
      assert.equal(bytes.toString('base64'), base64);
    }
    return { row, bytes };
  };
  const sourceJson = (url) => {
    const s = request(url).bytes.toString();
    return JSON.parse(s.startsWith(")]}'\n") ? s.slice(s.indexOf('\n') + 1) : s);
  };
  const graphicsBase = `https://android.googlesource.com/platform/frameworks/support/+/${graphicsCommit}/graphics/graphics-path/src/main/cpp/`;
  const release = request('https://developer.android.com/jetpack/androidx/releases/graphics').bytes.toString();
  const section = release.slice(release.indexOf('androidx.graphics:graphics-path:1.0.1'));
  assert.ok(section.slice(0, 1600).includes(graphicsCommit), 'Official release links this exact source revision');
  const tree = sourceJson(graphicsBase + '?format=JSON');
  const math = sourceJson(graphicsBase + 'math/?format=JSON');
  const headers = tree.entries.filter((e) => /\.(cpp|h)$/.test(e.name)).map((e) => ({ ...e, path: e.name }));
  headers.push(...math.entries.map((e) => ({ ...e, path: `math/${e.name}` })));
  assert.equal(headers.length, 10);
  const graphics = component('androidx.graphics:graphics-path'); assert.equal(graphics.version, '1.0.1');
  assert.ok(graphics.notices.includes(apacheLicense));
  const cmake = request(graphicsBase + 'CMakeLists.txt?format=TEXT');
  assert.equal(gitBlob(cmake.bytes), tree.entries.find((e) => e.name === 'CMakeLists.txt').id);
  assert.match(cmake.bytes.toString(), /androidx\.graphics\.path\s+SHARED\s+Conic.cpp\s+PathIterator.cpp\s+pathway.cpp/);
  const additions = [];
  const bind = (owner, bytes, origin) => {
    const text = bytes.toString('utf8'); assert.deepEqual(Buffer.from(text), bytes);
    const id = hash(bytes);
    if (!docs.has(id)) docs.set(id, { id, text });
    if (!owner.notices.includes(id)) owner.notices.push(id);
    additions.push({ owner: `${owner.name}:${owner.version}`, documentId: id, ...origin });
  };
  for (const entry of headers) {
    const s = request(graphicsBase + entry.path + '?format=TEXT');
    assert.equal(gitBlob(s.bytes), entry.id, 'Original Git tree member');
    assert.ok(s.bytes.toString().startsWith('/*\n'));
    const end = s.bytes.indexOf(Buffer.from('*/')) + 2; assert.ok(end > 0 && end < 2000);
    const comment = s.bytes.subarray(0, end);
    assert.match(comment.toString(), /Licensed under the Apache License, Version 2.0/);
    bind(graphics, comment, { source: s.row.url, sourceFile: s.row.file, byteStart: 0, byteEnd: end, kind: 'ORIGINAL_COMPLETE_COPYRIGHT_AND_LICENSE_COMMENT' });
  }
  const tags = sourceJson('https://api.github.com/repos/penfeizhou/APNG4Android/tags?per_page=100');
  assert.equal(tags.find((t) => t.name === 'v3.0.5')?.commit.sha, gifCommit);
  const gifTree = sourceJson(`https://api.github.com/repos/penfeizhou/APNG4Android/git/trees/${gifCommit}?recursive=1`);
  assert.equal(gifTree.truncated, false); assert.equal(gifTree.sha, gifCommit);
  const gifSource = (file) => {
    const s = request(`https://raw.githubusercontent.com/penfeizhou/APNG4Android/${gifCommit}/${file}`);
    assert.equal(gitBlob(s.bytes), gifTree.tree.find((r) => r.path === file)?.sha);
    return s;
  };
  const gifFiles = gifTree.tree.filter((r) => r.path.startsWith('gif/src/main/cpp/') && r.type === 'blob');
  assert.equal(gifFiles.length, 5);
  for (const r of gifFiles) gifSource(r.path);
  const gifCmake = gifSource('gif/src/main/cpp/CMakeLists.txt').bytes.toString();
  assert.match(gifCmake, /file\(GLOB native_srcs "\*\.cpp"\)/);
  assert.match(gifCmake, /animation-decoder-gif\s+SHARED/);
  const gif = component('com.github.penfeizhou.android.animation:gif'); assert.equal(gif.version, '3.0.5');
  const gifLicense = gifSource('LICENSE');
  assert.match(gifLicense.bytes.toString(), /Copyright \[2019\] \[Zhou Pengfei\]/);
  bind(gif, gifLicense.bytes, { source: gifLicense.row.url, sourceFile: gifLicense.row.file, kind: 'ORIGINAL_COMPLETE_ROOT_LICENSE_WITH_NAMED_COPYRIGHT' });
  payload.documents = [...docs.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.documents.length, 129);

  const inv = evidence.inventory;
  assert.equal(hash(readFile(evidence.archives.inventory)), evidence.archives.inventorySha256);
  const expected = [...new Set(inv.archiveRead.signed.nativeLibraries.map((r) => r.entry.split('/').pop()))].sort();
  assert.equal(expected.length, 29); assert.equal(inv.archiveRead.signed.nativeLibraries.length, 58);
  const mappings = new Map();
  const add = (library, owner, source, method) => {
    assert.ok(expected.includes(library), `No unlisted native library: ${library}`);
    const row = mappings.get(library) || { library, owners: [], evidence: [] };
    if (!row.owners.some((o) => o.ecosystem === owner.ecosystem && o.name === owner.name)) row.owners.push({ ecosystem: owner.ecosystem, name: owner.name, version: owner.version, noticeIds: owner.notices });
    row.evidence.push({ source, method }); mappings.set(library, row);
  };
  for (const row of evidence.archives.rows) {
    assert.ok(inv.libraries.some((l) => l.coordinate === row.coordinate && l.cachedArtifacts.includes(row.archive)));
    const at = row.coordinate.lastIndexOf(':'), c = component(row.coordinate.slice(0, at));
    assert.equal(c.version, row.coordinate.slice(at + 1));
    for (const lib of new Set(row.entries.map((r) => r.entry.split('/').pop()))) {
      for (const abi of ['arm64-v8a', 'x86_64']) assert.ok(row.entries.some((e) => e.entry === `jni/${abi}/${lib}`));
      // The separately evidenced C++ runtime is not relabelled as each AAR that bundles it.
      if (lib !== 'libc++_shared.so') add(lib, c, row.archive, 'RETAINED_AAR_MEMBER_AND_RELEASE_COORDINATE');
    }
  }
  const lock = JSON.parse(readFile(inv.candidateLock.file));
  assert.equal(hash(readFile(inv.candidateLock.file)), inv.candidateLock.sha256);
  for (const n of evidence.local.npm) {
    const c = component(n.name, 'npm'); assert.equal(c.version, n.version);
    assert.equal(JSON.parse(verified(n.package)).version, c.version);
    assert.equal(lock.packages[`node_modules/${n.name}`].version, c.version);
    const cm = verified(n.cmake).toString(); assert.ok(cm.includes(n.target) && cm.includes('add_library('));
    add(n.library, c, n.cmake.file, 'LOCKED_NPM_VERSION_AND_LOCAL_NATIVE_TARGET_RECIPE');
  }
  for (const t of evidence.local.transformed) {
    const at = t.coordinate.lastIndexOf(':'), c = component(t.coordinate.slice(0, at));
    assert.equal(c.version, t.coordinate.slice(at + 1));
    assert.deepEqual(t.files.map((f) => f.abi).sort(), ['arm64-v8a', 'x86_64']);
    add(t.library, c, t.files.map((f) => f.original), 'RETAINED_TRANSFORMED_AAR_AND_RELEASE_GRAPH');
  }
  for (const s of evidence.local.app) verified(s);
  const appCmake = evidence.local.app.find((r) => r.original.endsWith('default-app-setup/CMakeLists.txt'));
  assert.match(verified(appCmake).toString(), /project\(appmodules\)/);
  for (const abi of ['arm64-v8a', 'x86_64']) {
    const cache = evidence.local.app.find((r) => r.original.endsWith(`${abi}/CMakeCache.txt`));
    assert.match(verified(cache).toString(), /CMAKE_PROJECT_NAME:STATIC=appmodules/);
  }
  add('libappmodules.so', component('react-native', 'npm'), appCmake.file, 'FIRST_PARTY_APP_GLUE_WITH_EXISTING_REACT_NATIVE_TEMPLATE_NOTICE');
  const cpp = component('Android NDK libc++ shared runtime', 'asset');
  assert.equal(evidence.runtime.summary.documents, 121);
  assert.equal(evidence.runtime.review.cppRuntimeMatchedBothAbisAfterIsolatedSymbolStrip, true);
  add('libc++_shared.so', cpp, 'docs/verification/c04-runtime-notices-2026-11-18/completion.json', 'REUSED_EXISTING_TWO_ABI_BYTE_IDENTITY_PROOF');
  assert.deepEqual([...mappings.keys()].sort(), expected, 'All retained native library names accounted for');
  for (const row of mappings.values()) {
    row.packaged = inv.archiveRead.signed.nativeLibraries.filter((r) => r.entry.endsWith('/' + row.library)).map(({ entry, sha256, bytes }) => ({ entry, sha256, bytes }));
    for (const o of row.owners) for (const id of o.noticeIds) assert.ok(docs.has(id));
  }
  const changed = new Set([graphics.name, gif.name]);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const c = payload.components[i], old = baseline.components[i];
    assert.ok(old.notices.every((id) => c.notices.includes(id)));
    assert.equal(c.notices.length, new Set(c.notices).size);
    if (!changed.has(c.name)) assert.deepEqual(c, old);
  }
  return { payload, output: serialize(payload), additions, nativeMappings: [...mappings.values()].sort((a, b) => a.library.localeCompare(b.library)) };
}
async function inputs() {
  const input = await previous.inputs();
  const baseline = previous.consolidate(input.baseline, input.evidence, read);
  assert.equal(hash(baseline.output), baselineHash);
  return { baseline: baseline.payload, evidence: {
    collection: json(`${folder}/collection.json`), archives: json(`${folder}/archive-owners.json`), local: json(`${folder}/local-sources.json`),
    inventory: json('docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json'), runtime: json('docs/verification/c04-runtime-notices-2026-11-18/completion.json'),
  } };
}
async function main() {
  const input = await inputs(), result = reconcile(input.baseline, input.evidence, read);
  const tap = read(`${folder}/tests.tap`).toString();
  for (const re of [/^# tests 8\r?$/m, /^# pass 8\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([baselineHash, digest].includes(hash(read(target))), 'Do not overwrite unrelated work');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const receipt = {
    format: 'kurdlove-final-native-notice-reconciliation-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'BOUNDED_ANDROID_NATIVE_NOTICE_SOURCE_RECONCILIATION_COMPLETE_LOCAL_ONLY',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { receipt: 'docs/verification/c04-avif-notices-2026-11-18/completion.json', sha256: baselineHash, preserved: true },
    summary: { components: 404, documents: 129, newDocuments: 5, updatedOwners: 2, nativeLibraries: 29, packagedAbiEntries: 58, unmappedNativeLibraries: 0, deltaTestsPassed: 8 },
    sourcePins: { graphicsPath101: graphicsCommit, animationGif305: gifCommit },
    additions: result.additions, nativeMappings: result.nativeMappings,
    conditionalDisposition: [
      { topic: 'Hermes JIT/ICU and test dependencies', evidence: 'docs/verification/c04-runtime-notices-2026-11-18/completion.json', result: 'Retained source defaults have HERMESVM_ALLOW_JIT=0 and Android does not link external ICU. Do not include other-platform/test branches as shipped Android libraries; custom prebuilt flags are not independently reproduced here.' },
      { topic: 'Sentry backends and unwind libraries', evidence: 'docs/verification/c04-runtime-notices-2026-11-18/completion.json', result: 'The Android source path explicitly selects libunwindstack; desktop crashpad/breakpad and desktop libunwind/libbacktrace are not inferred as Android content. Non-default binary provenance remains part of final candidate/build acceptance, not a new open-ended notice scan.' },
      { topic: 'AVIF and Fresco PNG/CPU branches', evidence: 'docs/verification/c04-avif-notices-2026-11-18/completion.json', result: 'Reuse explicit DAV1D/LibYuv/CPU-features bindings. PNG copy-only question is closed for this recipe; WebP armeabi-v7a branch does not apply to the retained two-ABI inventory.' },
      { topic: 'Graphics path and animation GIF', result: 'Exact declared graphics C++ sources have Apache headers, including the vendored math headers. The separate animation GIF target compiles its two local C++ files; no external GIFLIB link occurs in that recipe. Four unique original graphics headers and the named GIF root copyright are retained.' },
    ],
    technicalClosure: 'All 29 named native libraries in the retained Android inventory have an owner and notice references. The bounded source-attribution pass is complete; no claim is made about byte-for-byte reproduction of every prebuilt library, other platforms, or legal clearance.',
    next: 'Prepare one combined notice source delta and final candidate/artifact binding. Reuse completed mobile tests and earlier build evidence for unchanged content. No per-library rebuild.',
    remaining: ['Existing standard-navigation license uncertainty', 'Provider agreement/distribution-right and font/other-platform/competent-rights acceptance', 'Final candidate identity, allowed submission SHA and actual free CI basis', 'Required hosted/native/iOS acceptance already listed in PLAN.md'],
    boundaries: { appRuntimeCodeChanged: false, dependencyVersionsChanged: false, appBuilt: false, frozenCandidateChanged: false, published: false, newMobileAcceptance: false, legalClearance: false, independentFullBinaryReproduction: false, m1Complete: false },
    evidence: ['collect.cjs','collection.json','archive-owners.ps1','archive-owners.json','local-sources.cjs','local-sources.json','reconcile.cjs','reconcile.test.cjs','tests.tap'].map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { reconcile, inputs, read };
