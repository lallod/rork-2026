'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const previous = require('../c04-runtime-notices-2026-11-18/consolidate.cjs');
const { read } = previous;
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-avif-notices-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const baselineHash = 'eb2a7040090b16e87dcdef5bf4c21118d3a058323384a33709ee9f8e7459d02c';
const pins = {
  avif: '14d8e3c4b8d74158ec96b4684e663fcea9cf5fb6',
  dav1d: 'e9986de7f4264940af6fa1df1498fd2754077de4',
  libyuv: '464c51a0353c71f08fe45f683d6a97a638d47833',
  ndk: 'e52b1c3b7b38a89aa1643631e8e4fb407f9d8757',
  fresco: 'ba4654541385c844f95ec6471efbc0b241213de0',
};
const rootLicense = '165abf92cc04b39e80d29cadea7a6a7e8fddf59407d4ad2616507a7ebe8216f9';
const apacheLicense = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';
const archiveHash = 'ab88706510f722bc0a8ec2f60ae324995e2e088b6dc9783ff40b8d793f7b1b9f';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const json = (f) => JSON.parse(read(f).toString('utf8').replace(/^\uFEFF/, ''));
function consolidate(baseline, evidence, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.equal(payload.components.length, 404);
  const docs = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(docs.size, payload.documents.length);
  for (const d of docs.values()) assert.equal(hash(Buffer.from(d.text)), d.id);
  const owner = payload.components.find((c) => c.ecosystem === 'maven' && c.name === 'org.aomedia.avif.android:avif');
  assert.equal(owner?.version, '1.1.1.14d8e3c4');
  assert.ok(owner.notices.includes(rootLicense));
  assert.equal(evidence.avifRoot.commit, pins.avif);
  assert.ok(evidence.avifRoot.components.includes(`${owner.name}:${owner.version}`));
  for (const abi of ['arm64-v8a', 'x86_64']) assert.ok(evidence.nativeLibraries.some((n) => n.entry === `lib/${abi}/libavif_android.so`));
  const verified = (row) => {
    assert.ok(row?.file, 'Required evidence');
    const bytes = readFile(row.file);
    assert.equal(hash(bytes), row.sha256, 'Evidence hash');
    assert.equal(bytes.length, row.bytes, 'Evidence length');
    return bytes;
  };
  const request = (url, collection = evidence.collection) => {
    const row = collection.requests.find((r) => r.url === url);
    assert.equal(row?.status, 200, 'Exact successful source');
    return { row, bytes: verified(row) };
  };
  const decode = (source) => {
    const encoded = source.bytes.toString().trim();
    const bytes = Buffer.from(encoded, 'base64');
    assert.equal(bytes.toString('base64'), encoded, 'Strict Gitiles base64');
    return { ...source, bytes };
  };
  const gitilesJson = (url) => {
    const text = request(url).bytes.toString();
    assert.ok(text.startsWith(")]}'\n"));
    return JSON.parse(text.slice(text.indexOf('\n') + 1));
  };
  assert.equal(gitilesJson('https://chromium.googlesource.com/libyuv/libyuv/+/464c51a0?format=JSON').commit, pins.libyuv);
  assert.equal(gitilesJson('https://android.googlesource.com/platform/ndk/+/refs/tags/ndk-r25c?format=JSON').commit, pins.ndk);
  const dav1dTag = JSON.parse(request('https://code.videolan.org/api/v4/projects/videolan%2Fdav1d/repository/tags/1.4.3').bytes);
  assert.equal(dav1dTag.name, '1.4.3'); assert.equal(dav1dTag.commit.id, pins.dav1d);
  const archive = request(`https://codeload.github.com/AOMediaCodec/libavif/tar.gz/${pins.avif}`);
  assert.equal(archive.row.sha256, archiveHash);
  const source = (file) => {
    const row = evidence.extraction.entries.find((r) => r.path === file);
    assert.equal(row?.repository, 'AOMediaCodec/libavif');
    assert.equal(row.commit, pins.avif); assert.equal(row.archiveSha256, archiveHash);
    assert.equal(row.archive, archive.row.file);
    assert.equal(row.member, `libavif-${pins.avif}/${file}`);
    return verified(row).toString();
  };
  const cmake = source('android_jni/avifandroidjni/src/main/jni/CMakeLists.txt');
  for (const name of ['DAV1D', 'LIBYUV']) assert.ok(cmake.includes(`set(AVIF_${name === 'DAV1D' ? 'CODEC_' : ''}${name} "LOCAL"`));
  assert.match(cmake, /set\(AVIF_CODEC_LIBGAV1 OFF/);
  assert.match(cmake, /android_ndk_import_module_cpufeatures\(\)/);
  assert.match(cmake, /target_link_libraries\(avif_android jnigraphics avif log cpufeatures\)/);
  assert.match(source('android_jni/avifandroidjni/build.gradle'), /ndkVersion "25\.2\.9519653"/);
  assert.match(source('ext/dav1d_android.sh'), /git clone -b 1\.4\.3 --depth 1 https:\/\/code.videolan.org\/videolan\/dav1d.git/);
  assert.match(source('ext/libyuv_android.sh'), /git checkout 464c51a0/);
  const mappings = [];
  const bind = (source, kind = 'ORIGINAL_FULL_TEXT') => {
    const text = source.bytes.toString('utf8'); assert.deepEqual(Buffer.from(text), source.bytes);
    const id = hash(source.bytes);
    if (!docs.has(id)) docs.set(id, { id, text });
    if (!owner.notices.includes(id)) owner.notices.push(id);
    mappings.push({ documentId: id, kind, source: source.row.url, evidenceFile: source.row.file, originalTextSha256: id });
  };
  const contained = (source) => {
    const text = source.bytes.toString('utf8');
    assert.ok(docs.get(rootLicense).text.includes(text), 'Entire dependency license already contained');
    mappings.push({ documentId: rootLicense, kind: 'EXISTING_FULL_TEXT_CONTAINS_COMPLETE_DEPENDENCY_LICENSE', source: source.row.url, evidenceFile: source.row.file, originalTextSha256: hash(source.bytes) });
  };
  const dav1d = request(`https://code.videolan.org/videolan/dav1d/-/raw/${pins.dav1d}/COPYING`);
  assert.deepEqual(dav1d.bytes, request('https://code.videolan.org/videolan/dav1d/-/raw/1.4.3/COPYING').bytes);
  contained(dav1d);
  const yuv = (name) => decode(request(`https://chromium.googlesource.com/libyuv/libyuv/+/${pins.libyuv}/${name}?format=TEXT`));
  contained(yuv('LICENSE'));
  bind(yuv('PATENTS')); bind(yuv('AUTHORS'));
  const cpu = decode(request(`https://android.googlesource.com/platform/ndk/+/${pins.ndk}/sources/android/cpufeatures/NOTICE?format=TEXT`));
  assert.deepEqual(cpu.bytes, decode(request('https://android.googlesource.com/platform/ndk/+/refs/tags/ndk-r25c/sources/android/cpufeatures/NOTICE?format=TEXT')).bytes);
  bind(cpu, 'ORIGINAL_COPYRIGHT_NOTICE_WITH_APACHE_REFERENCE');
  assert.ok(docs.has(apacheLicense), 'Full Apache text required with CPU notice');
  if (!owner.notices.includes(apacheLicense)) owner.notices.push(apacheLicense);
  mappings.push({ documentId: apacheLicense, kind: 'EXISTING_COMPLETE_APACHE_LICENSE_REUSED', reason: 'NDK cpufeatures NOTICE references Apache 2.0; retain both copyright notice and complete license.' });

  // A copy task is not a link edge. Inspect the exact Android library recipe,
  // not desktop tools or an upstream recipe replaced by Fresco during its build.
  const frescoUrl = (file) => `https://raw.githubusercontent.com/facebook/fresco/${pins.fresco}/${file}`;
  const build = request(frescoUrl('static-webp/build.gradle'), evidence.codecCollection);
  assert.match(build.bytes.toString(), /copyLibpng/);
  const mainMk = request(frescoUrl('static-webp/src/main/jni/static-webp/Android.mk'), evidence.codecCollection);
  const override = request(frescoUrl('static-webp/src/main/jni/third-party/libwebp-1.3.2/Android.mk'));
  assert.equal(override.row.sha256, '17e13288f96df53d8552d0b539a75c5426806ffa8c34ec4af0eb604edb55fb33');
  const mk = mainMk.bytes.toString(), webp = override.bytes.toString();
  assert.match(mk, /import-module,libwebp-1\.3\.2/);
  for (const name of ['webp', 'webpdemux', 'webpmux']) assert.ok(mk.includes(`LOCAL_SHARED_LIBRARIES += ${name}`));
  for (const name of ['webpdecoder_static', 'webp', 'webpdemux', 'webpmux']) assert.ok(webp.includes(`LOCAL_MODULE := ${name}\n`));
  assert.doesNotMatch(mk + webp, /\b(?:png|libpng|png_read|png_write)\b/i);
  assert.match(webp, /ifneq \(\$\(findstring armeabi-v7a, \$\(TARGET_ARCH_ABI\)\),\)[\s\S]*?USE_CPUFEATURES := yes/);
  const png = {
    result: 'COPY_TASK_NOT_A_LINKED_PNG_DEPENDENCY_IN_INSPECTED_FRESCO_ANDROID_RECIPE',
    sources: [build.row, mainMk.row, override.row].map(({ url, file, sha256 }) => ({ url, file, sha256 })),
    originalPngTextPreservedUnbound: true,
    scope: 'Exact Fresco 3.6.0 source recipe, not proof of absence from every prebuilt binary or platform.',
    webpCpuFeatures: 'Only the armeabi-v7a branch enables cpufeatures in this recipe. The retained APK inventory has arm64-v8a and x86_64; this delivery binds the explicit AVIF cpufeatures dependency, not that inactive WebP branch.',
  };
  payload.documents = [...docs.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.documents.length, 124);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const c = payload.components[i], old = baseline.components[i];
    assert.ok(old.notices.every((id) => c.notices.includes(id)));
    if (c.name !== owner.name) assert.deepEqual(c, old);
    assert.equal(new Set(c.notices).size, c.notices.length);
    for (const id of c.notices) assert.ok(docs.has(id));
  }
  return { payload, output: serialize(payload), mappings, png };
}
async function inputs() {
  const input = await previous.inputs();
  const baseline = previous.consolidate(input.baseline, input.evidence, read);
  assert.equal(hash(baseline.output), baselineHash);
  return { baseline: baseline.payload, evidence: {
    collection: json(`${folder}/collection.json`), extraction: json(`${folder}/extraction.json`),
    codecCollection: json('docs/verification/c04-codec-notices-2026-11-18/collection.json'),
    avifRoot: json('docs/verification/c04-pinned-root-licenses-2026-11-18/collection.json').groups.find((g) => g.key === 'avif'),
    nativeLibraries: json('docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json').archiveRead.signed.nativeLibraries,
  } };
}
async function main() {
  const input = await inputs(), result = consolidate(input.baseline, input.evidence, read);
  const tap = read(`${folder}/tests.tap`).toString();
  for (const re of [/^# tests 8\r?$/m, /^# pass 8\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([baselineHash, digest].includes(hash(read(target))), 'Preserve unrelated work');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const receipt = {
    format: 'kurdlove-avif-notice-binding-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'AVIF_CODEC_NOTICES_BOUND_AND_FRESCO_PNG_RECIPE_QUESTION_CLOSED_LOCALLY',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { receipt: 'docs/verification/c04-runtime-notices-2026-11-18/completion.json', sha256: baselineHash, preserved: true },
    summary: { components: 404, documents: 124, newDocuments: 3, existingOwnersUpdated: 1, deltaTestsPassed: 8 },
    owner: 'org.aomedia.avif.android:avif:1.1.1.14d8e3c4', pins, mappings: result.mappings, png: result.png,
    scope: 'Versioned upstream Android recipe and existing APK inventory, not a byte-for-byte rebuild of AVIF or complete legal clearance.',
    review: { dav1dAndLibyuvFullLicensesReusedWithoutDuplication: true, libyuvPatentsAndAuthorsPreserved: true, ndkCopyrightAndFullApacheLicenseBoundTogether: true, actualAvifCmakeOverridesOutdatedLibgav1Comment: true, originalAvif404PathSupersededByExactArchiveMember: true },
    boundaries: { appCodeChanged: false, dependenciesChanged: false, appBuilt: false, published: false, mobileTestsRepeated: false, frozenCandidateChanged: false, android147Changed: false, competentLegalAcceptance: false, allNativeRightsCleared: false },
    remaining: 'Only necessary final attribution/build-condition reconciliation against the retained native inventory, standard-navigation, provider/font/other-platform rights, competent disposition and final shared source/artifact binding. CI/iOS blockers unchanged; no new general scan or repeated mobile tests.',
    evidence: ['collect.cjs', 'collection.json', 'extract.cjs', 'extraction.json', 'consolidate.cjs', 'consolidate.test.cjs', 'tests.tap'].map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { consolidate, inputs, read, pins, rootLicense, apacheLicense };
