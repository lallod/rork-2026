'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const previous = require('../c04-codec-notices-2026-11-18/consolidate.cjs');
const { read } = previous;
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-runtime-notices-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const baselineHash = 'b508e9f66de17b8ffa2c5c238ceca8ecbc606b9d2483a2216e63ec9e299a7c0d';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const json = (file) => JSON.parse(read(file).toString('utf8').replace(/^\uFEFF/, ''));
const repos = {
  hermes: ['facebook/hermes', '3477757eb2475555cf8d8df24bfb1deb0613880d', '6fdf2874c8a2d1c814fb59a88e00c87251bb970cd9d140f470ec7eac7d0e9a75'],
  sentry: ['getsentry/sentry-native', '4579100e18f9118f766440adf5f2f6c5ddd03efb', '20349a84a640f42d481a720b3d3c34acf55a16c6246846e8facd19bf9bb09dd4'],
  zstd: ['square/zstd-kmp', '4fbdf35df030888d2a0cce4a84329d107438134f', 'a6634bab3eb4a006dd89c7b1994617ff0bfd8fc291d4c69d270fccfbbb5843e4'],
  unwind: ['getsentry/libunwindstack-ndk', '284202fb1e42dbeba6598e26ced2e1ec404eecd1', '0a27d91ac452e4cfab6967cc923a53d53bd49ad017b616a096d91a2382bcbace'],
};
const owners = {
  hermes: ['com.facebook.hermes:hermes-android', '250829098.0.17', 'libhermesvm.so'],
  sentry: ['io.sentry:sentry-native-ndk', '0.12.3', 'libsentry.so'],
  zstd: ['com.squareup.zstd:zstd-kmp-android', '0.4.0', 'libzstd-kmp.so'],
};
const cppName = 'Android NDK libc++ shared runtime';
const cppNoticeHash = 'f96f763beb66a7ba7a667647fc64c0226ace875e590c831fdd9579ec1c1d91e1';
function consolidate(baseline, evidence, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.ok([403, 404].includes(payload.components.length));
  const docs = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(docs.size, payload.documents.length);
  for (const d of docs.values()) assert.equal(hash(Buffer.from(d.text)), d.id);
  const verified = (row) => {
    assert.ok(row?.file, 'Required evidence file');
    const bytes = readFile(row.file); assert.equal(hash(bytes), row.sha256, 'Evidence bytes');
    if (row.bytes != null) assert.equal(bytes.length, row.bytes);
    return bytes;
  };
  const archives = {};
  for (const [key, [repo, commit, digest]] of Object.entries(repos)) {
    const row = evidence.collection.requests.find((r) => r.url === `https://codeload.github.com/${repo}/tar.gz/${commit}`);
    assert.equal(row?.status, 200); assert.equal(row.sha256, digest); verified(row); archives[key] = row;
  }
  const source = (key, file) => {
    const [repo, commit, digest] = repos[key];
    const row = evidence.extraction.entries.find((r) => r.repository === repo && r.path === file);
    assert.equal(row?.commit, commit, 'Pinned extraction revision');
    assert.equal(row.archiveSha256, digest);
    assert.equal(row.archive, archives[key].file);
    assert.equal(row.member, `${repo.split('/')[1]}-${commit}/${file}`);
    return { row, bytes: verified(row) };
  };
  const text = (key, file) => source(key, file).bytes.toString();
  const gitlink = (key, member, commit) => {
    const [repo, parent] = repos[key];
    const record = evidence.gitlinks.repositories.find((r) => r.repository === repo);
    assert.equal(record?.commit, parent, 'Pinned parent Git tree');
    assert.equal(record.links.find((r) => r.path === member)?.commit, commit, 'Exact submodule Git link');
  };
  assert.equal(evidence.hermesRoot.commit, repos.hermes[1]);
  assert.equal(evidence.sentryRoot.commit, repos.sentry[1]);
  const zstdPin = evidence.collection.pins.find((p) => p.repository === 'square/zstd-kmp');
  assert.equal(zstdPin?.refs.find((r) => r.ref === 'refs/tags/parent-0.4.0^{}')?.commit, repos.zstd[1]);
  const maps = [];
  const bind = (owner, bytes, origin, kind = 'ORIGINAL_FULL_TEXT') => {
    const string = bytes.toString('utf8'); assert.deepEqual(Buffer.from(string), bytes);
    const id = hash(bytes);
    if (!docs.has(id)) docs.set(id, { id, text: string });
    if (!owner.notices.includes(id)) owner.notices.push(id);
    return { documentId: id, kind, ...origin };
  };
  const block = (bytes, marker) => {
    const at = bytes.indexOf(Buffer.from(marker)); assert.ok(at >= 0, 'Required complete license marker');
    const start = bytes.lastIndexOf(Buffer.from('/*'), at), end = bytes.indexOf(Buffer.from('*/'), at) + 2;
    assert.ok(start >= 0 && end > at && end - start < 10000, 'Bounded original C comment');
    return { bytes: bytes.subarray(start, end), start, end };
  };
  for (const [key, [name, version, library]] of Object.entries(owners)) {
    const owner = payload.components.find((c) => c.ecosystem === 'maven' && c.name === name && c.version === version);
    assert.ok(owner, 'Existing native owner');
    for (const abi of ['arm64-v8a', 'x86_64']) assert.ok(evidence.nativeLibraries.some((n) => n.entry === `lib/${abi}/${library}`));
    const notices = [];
    const whole = (repoKey, file) => {
      const s = source(repoKey, file); notices.push(bind(owner, s.bytes, { repository: s.row.repository, commit: s.row.commit, path: file, file: s.row.file }));
    };
    const comment = (repoKey, file, marker) => {
      const s = source(repoKey, file), b = block(s.bytes, marker);
      notices.push(bind(owner, b.bytes, { repository: s.row.repository, commit: s.row.commit, path: file, file: s.row.file, byteStart: b.start, byteEnd: b.end }, 'ORIGINAL_COMPLETE_LICENSE_COMMENT'));
    };
    if (key === 'hermes') {
      const cmake = text('hermes', 'CMakeLists.txt'), external = text('hermes', 'external/CMakeLists.txt');
      assert.match(cmake, /add_subdirectory\(external\/llvh\)/);
      for (const dep of ['dtoa', 'zip']) assert.ok(external.includes(`add_subdirectory(${dep})`));
      assert.match(text('hermes', 'external/dtoa/CMakeLists.txt'), /dtoa\.c/);
      assert.match(text('hermes', 'external/dtoa/CMakeLists.txt'), /g_fmt\.c/);
      assert.match(text('hermes', 'external/zip/CMakeLists.txt'), /src\/zip\.c/);
      assert.match(text('hermes', 'external/zip/src/zip.c'), /miniz\.h/);
      assert.match(text('hermes', 'lib/Regex/CMakeLists.txt'), /hermesRegex/);
      for (const file of ['external/llvh/LICENSE.txt', 'external/llvh/include/llvh/Support/LICENSE.TXT', 'include/hermes/Regex/LICENSE.TXT', 'external/zip/UNLICENSE']) whole('hermes', file);
      comment('hermes', 'external/dtoa/dtoa.c', 'Copyright (c) 1991, 2000, 2001');
      comment('hermes', 'external/dtoa/g_fmt.c', 'Copyright (c) 1991, 1996');
      comment('hermes', 'external/zip/src/miniz.h', 'This is free and unencumbered software released into the public domain.');
    }
    if (key === 'sentry') {
      gitlink('sentry', 'external/libunwindstack-ndk', repos.unwind[1]);
      assert.match(text('sentry', '.gitmodules'), /url = https:\/\/github.com\/getsentry\/libunwindstack-ndk/);
      const cmake = text('sentry', 'CMakeLists.txt');
      assert.match(cmake, /if\(ANDROID\)\s+set\(SENTRY_WITH_LIBUNWINDSTACK TRUE\)/);
      assert.match(cmake, /target_link_libraries\(sentry PRIVATE unwindstack\)/);
      assert.match(text('unwind', 'cmake/CMakeLists.txt'), /add_library\(unwindstack STATIC/);
      whole('unwind', 'LICENSE');
    }
    if (key === 'zstd') {
      const commit = '1dbc2e09084e843f6c0dcc2d0791610015c50979';
      gitlink('zstd', 'zstd', commit);
      assert.match(text('zstd', 'gradle.properties'), /^VERSION_NAME=0\.4\.0$/m);
      assert.match(text('zstd', '.gitmodules'), /url = https:\/\/github.com\/facebook\/zstd.git/);
      assert.match(text('zstd', 'zstd-kmp/src/androidMain/CMakeLists.txt'), /target_link_libraries\(zstd-kmp libzstd_static\)/);
      for (const file of ['LICENSE', 'COPYING', 'lib/common/xxhash.h']) {
        const url = `https://raw.githubusercontent.com/facebook/zstd/${commit}/${file}`;
        const row = evidence.collection.requests.find((r) => r.url === url); assert.equal(row?.status, 200);
        const bytes = verified(row);
        if (file.endsWith('.h')) {
          const b = block(bytes, 'Copyright (c) Yann Collet');
          assert.match(b.bytes.toString(), /You may select, at your option/);
          notices.push(bind(owner, b.bytes, { url, file: row.file, byteStart: b.start, byteEnd: b.end }, 'ORIGINAL_COMPLETE_LICENSE_COMMENT'));
        } else notices.push(bind(owner, bytes, { url, file: row.file }));
      }
    }
    maps.push({ owner: `${name}:${version}`, notices, scope: 'VERSIONED_SOURCE_AND_EXISTING_NATIVE_INVENTORY_NOT_FULL_BINARY_REPRODUCTION' });
  }
  const cpp = evidence.cpp;
  assert.equal(cpp.ndk, '27.1.12297006'); assert.equal(cpp.allMatched, true); assert.equal(cpp.rows.length, 2);
  assert.deepEqual(cpp.rows.map((r) => r.abi).sort(), ['arm64-v8a', 'x86_64']);
  for (const r of cpp.rows) {
    assert.equal(r.match, true);
    assert.equal(hash(readFile(r.source)), r.sourceSha256);
    assert.equal(hash(readFile(r.stripped)), r.strippedSha256);
    const packaged = evidence.nativeLibraries.find((n) => n.entry === `lib/${r.abi}/libc++_shared.so`);
    assert.equal(r.strippedSha256, packaged.sha256, 'Byte-identical stripped runtime');
    assert.equal(r.strippedBytes, packaged.bytes);
  }
  assert.equal(cpp.noticeSha256, cppNoticeHash);
  const archivedNotice = `${folder}/sources/${cppNoticeHash}.txt`;
  const ndkBytes = readFile(archivedNotice);
  assert.equal(hash(ndkBytes), cppNoticeHash);
  for (const needle of ['LLVM Exceptions', 'The libc++ library is dual licensed', 'The libc++abi library is dual licensed']) assert.ok(ndkBytes.toString().includes(needle));
  let cppOwner = payload.components.find((c) => c.ecosystem === 'asset' && c.name === cppName);
  if (!cppOwner) { cppOwner = { ecosystem: 'asset', name: cppName, version: cpp.ndk, platforms: ['android-native'], notices: [] }; payload.components.push(cppOwner); }
  assert.equal(cppOwner.version, cpp.ndk);
  maps.push({ owner: `asset:${cppName}:${cpp.ndk}`, notices: [bind(cppOwner, ndkBytes, { file: archivedNotice, source: cpp.notice })], scope: 'EXACT_STRIPPED_NDK_RUNTIME_BYTES_MATCH_BOTH_EXISTING_APK_ABIS' });
  payload.documents = [...docs.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.components.length, 404); assert.equal(payload.documents.length, 121);
  const changedNames = new Set([...Object.values(owners).map((r) => r[0]), cppName]);
  for (let i = 0; i < baseline.components.length; i++) {
    const old = baseline.components[i], now = payload.components[i];
    const { notices: oldNotices, ...oldMeta } = old, { notices: nowNotices, ...nowMeta } = now;
    assert.deepEqual(nowMeta, oldMeta, 'Original component metadata preserved');
    assert.ok(oldNotices.every((id) => nowNotices.includes(id)));
    if (!changedNames.has(now.name)) assert.deepEqual(now, old);
  }
  for (const c of payload.components) {
    assert.equal(new Set(c.notices).size, c.notices.length);
    for (const id of c.notices) assert.ok(docs.has(id));
  }
  return { payload, output: serialize(payload), mappings: maps };
}
async function inputs() {
  const input = await previous.inputs();
  const baseline = previous.consolidate(input.baseline, input.evidence, read);
  assert.equal(hash(baseline.output), baselineHash);
  const roots = json('docs/verification/c04-pinned-root-licenses-2026-11-18/collection.json');
  return { baseline: baseline.payload, evidence: {
    collection: json(`${folder}/collection.json`), extraction: json(`${folder}/extraction.json`), gitlinks: json(`${folder}/gitlinks.json`), cpp: json(`${folder}/cpp-runtime-probe.json`),
    hermesRoot: json('docs/verification/c04-final-root-bindings-2026-11-18/completion.json').mappings.find((r) => r.coordinate.startsWith('com.facebook.hermes:')),
    sentryRoot: roots.groups.find((r) => r.key === 'sentry-native'),
    nativeLibraries: json('docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json').archiveRead.signed.nativeLibraries,
  } };
}
async function main() {
  const input = await inputs(), result = consolidate(input.baseline, input.evidence, read);
  const tap = read(`${folder}/tests.tap`).toString();
  for (const re of [/^# tests 9\r?$/m, /^# pass 9\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([baselineHash, digest].includes(hash(read(target))), 'Preserve unrelated work');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const receipt = {
    format: 'kurdlove-native-runtime-notice-binding-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'FOUR_RUNTIME_NOTICE_GROUPS_ADDED_LOCALLY', artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { receipt: 'docs/verification/c04-codec-notices-2026-11-18/completion.json', sha256: baselineHash, preserved: true },
    summary: { components: 404, documents: 121, newDocuments: 12, existingOwnersUpdated: 3, alreadyShippedRuntimeNewlyCatalogued: 1, groups: 4, deltaTestsPassed: 9 }, mappings: result.mappings,
    review: { llvmExceptionAndLegacyNcsaTextPreserved: true, unicodeTermsPreserved: true, lucentCopyrightVariantsPreserved: true, minizAndZipDedicationsPreserved: true, zstdDualLicenseAlternativesNotCombinedOrSelected: true, cppRuntimeMatchedBothAbisAfterIsolatedSymbolStrip: true, toolchainNoticeRetainedVerbatimIncludingOtherToolchainAttributions: true },
    exclusions: [
      { source: 'Hermes ICU/Windows declarations, benchmark/test licenses, AsmJit and Boost conditional sources', result: 'Archived relevant source evidence, not claimed as Android linked code. Root recipe explicitly skips ICU on Android; JIT/Boost are conditional. No new rights acceptance for other platforms or custom compile flags.' },
      { source: 'zstd-kmp/native/include/LICENSE', result: 'GPL/ClassPath JNI-header text belongs to the Zig desktop/JVM include recipe; Android recipe uses the NDK and zstd submodule. Not mislabeled as the zstd Android library license.' },
      { source: 'Sentry breakpad/crashpad/benchmark', result: 'Git links preserved; this delivery binds the explicit Android libunwindstack branch only. Does not claim full custom backend build provenance.' },
    ],
    boundaries: { appCodeChanged: false, dependencyChanged: false, appBuilt: false, frozenCandidateChanged: false, android147Changed: false, published: false, legalAcceptance: false, allNativeRightsCleared: false, newMobileAcceptance: false },
    remaining: 'AVIF codec chain and previously documented PNG linkage boundary; remaining required source-level attributions/build-condition provenance under the same native inventory, standard-navigation, provider/font/other-platform rights and competent disposition. Final source/artifact binding is deferred until the single notice delta is complete. CI/iOS blockers unchanged; no repeat of delivered root, codec, runtime binding or mobile tests.',
    evidence: ['collect.cjs','collection.json','extract.cjs','extraction.json','gitlinks.cjs','gitlinks.json','cpp-runtime-probe.ps1','cpp-runtime-probe.json','consolidate.cjs','consolidate.test.cjs','tests.tap'].map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { consolidate, inputs, read, cppNoticeHash };
