'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const previous = require('../c04-rn-native-notices-2026-11-18/consolidate.cjs');
const { read } = previous;
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-codec-notices-2026-11-18';
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const baselineHash = '5d9b97d0310e63a2442373b1afe072ce56de5afb97420544e4ae579bd67310ae';
const frescoCommit = 'ba4654541385c844f95ec6471efbc0b241213de0';
const raw = (repo, commit, file) => `https://raw.githubusercontent.com/${repo}/${commit}/${file}`;
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const serialize = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const rules = [
  { key: 'jpeg', versionKey: 'LIBJPEG_TURBO_VERSION', version: '2.1.5.1', repo: 'libjpeg-turbo/libjpeg-turbo', tag: '2.1.5.1', commit: '8ecba3647edb6dd940463fedf38ca33a8e2a73d1', files: ['LICENSE.md', 'README.ijg'], module: 'native-imagetranscoder', artifact: 'nativeimagetranscoder', library: 'libnative-imagetranscoder.so' },
  { key: 'webp', versionKey: 'LIBWEBP_VERSION', version: '1.3.2', repo: 'webmproject/libwebp', tag: 'v1.3.2', commit: 'ca332209cb5567c9b249c86788cb2dbf8847e760', files: ['COPYING', 'PATENTS', 'AUTHORS'], module: 'static-webp', artifact: 'webpsupport', library: 'libstatic-webp.so' },
  { key: 'gif', versionKey: 'GIFLIB_VERSION', version: '5.2.1', module: 'animated-gif', artifact: 'animated-gif', library: 'libgifimage.so' },
];
function consolidate(baseline, evidence, readFile) {
  const payload = structuredClone(baseline);
  assert.equal(payload.format, 'kurdlove.third-party-notices.v1');
  assert.equal(payload.components.length, 403);
  assert.equal(evidence.fresco.commit, frescoCommit);
  assert.equal(evidence.fresco.observedRef, 'v3.6.0');
  const verifiedRead = (record) => {
    assert.ok(record?.file, 'Required source present');
    const bytes = readFile(record.file);
    assert.equal(hash(bytes), record.sha256, 'Source hash');
    if (record.bytes != null) assert.equal(bytes.length, record.bytes);
    return bytes;
  };
  const request = (url) => {
    const row = evidence.collection.requests.find((r) => r.url === url);
    assert.equal(row?.status, 200, 'Successful exact source required');
    return { row, bytes: verifiedRead(row) };
  };
  const frescoSource = (file) => request(raw('facebook/fresco', frescoCommit, file)).bytes.toString('utf8');
  const props = Object.fromEntries(frescoSource('gradle.properties').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  assert.equal(props.VERSION_NAME, '3.6.0');
  const build = frescoSource('build.gradle');
  assert.match(build, /createNativeLibrariesTasks/);
  const docs = new Map(payload.documents.map((d) => [d.id, d]));
  assert.equal(docs.size, payload.documents.length);
  for (const d of docs.values()) assert.equal(hash(Buffer.from(d.text)), d.id);
  const mappings = [], allowedOwners = new Set();
  for (const rule of rules) {
    assert.equal(props[rule.versionKey], rule.version, 'Exact codec version');
    assert.ok(build.includes(rule.versionKey));
    const ownerName = `com.facebook.fresco:${rule.artifact}`;
    assert.ok(evidence.fresco.components.includes(`${ownerName}:3.6.0`));
    const owner = payload.components.find((c) => c.ecosystem === 'maven' && c.name === ownerName && c.version === '3.6.0');
    assert.ok(owner, 'Existing shipped owner');
    allowedOwners.add(ownerName);
    assert.ok(evidence.nativeLibraries.some((n) => n.entry === `lib/arm64-v8a/${rule.library}`));
    assert.ok(evidence.nativeLibraries.some((n) => n.entry === `lib/x86_64/${rule.library}`));
    const moduleProps = frescoSource(`${rule.module}/gradle.properties`);
    assert.ok(moduleProps.split(/\r?\n/).includes(`POM_ARTIFACT_ID=${rule.artifact}`));
    const moduleBuild = frescoSource(`${rule.module}/build.gradle`);
    const texts = [], sources = [];
    const append = (bytes, source, kind = 'ORIGINAL_FULL_TEXT') => {
      const text = bytes.toString('utf8');
      assert.deepEqual(Buffer.from(text), bytes, 'Original UTF-8 bytes retained');
      const id = hash(bytes);
      if (!docs.has(id)) docs.set(id, { id, text });
      if (!owner.notices.includes(id)) owner.notices.push(id);
      texts.push(id); sources.push({ ...source, documentId: id, kind });
    };
    if (rule.repo) {
      const pin = evidence.collection.pins.find((p) => p.repository === rule.repo && p.tag === rule.tag);
      assert.equal(pin?.commit, rule.commit, 'Pinned codec commit');
      const ref = pin.refs.find((r) => r.ref === `refs/tags/${rule.tag}^{}`) || pin.refs.find((r) => r.ref === `refs/tags/${rule.tag}`);
      assert.equal(ref?.commit, rule.commit);
      for (const file of rule.files) {
        const source = request(raw(rule.repo, rule.commit, file));
        append(source.bytes, { url: source.row.url, file: source.row.file });
      }
    }
    if (rule.key === 'jpeg') {
      assert.match(moduleBuild, /copyLibjpeg/);
      const mk = frescoSource('native-imagetranscoder/src/main/jni/native-imagetranscoder/Android.mk');
      assert.match(mk, /LOCAL_STATIC_LIBRARIES \+= fb_jpegturbo/);
      assert.match(mk, /import-module,libjpeg-turbo-2\.1\.5\.1/);
      const source = request(raw(rule.repo, rule.commit, 'simd/nasm/jsimdext.inc'));
      const end = source.bytes.indexOf(Buffer.from('; =========================================================================='));
      assert.ok(end > 0 && end < 2500);
      const header = source.bytes.subarray(0, end);
      assert.match(header.toString(), /This notice may not be removed or altered/);
      append(header, { url: source.row.url, file: source.row.file, byteStart: 0, byteEnd: end }, 'ORIGINAL_COMPLETE_LICENSE_HEADER');
      append(Buffer.from('This software is based in part on the work of the Independent JPEG Group.\n'), { url: raw(rule.repo, rule.commit, 'LICENSE.md'), reason: 'Explicit binary-distribution acknowledgement stated in the collected license.' }, 'REQUIRED_ACKNOWLEDGEMENT');
    }
    if (rule.key === 'webp') {
      assert.match(moduleBuild, /copyLibwebp/);
      const mk = frescoSource('static-webp/src/main/jni/static-webp/Android.mk');
      assert.match(mk, /LOCAL_SHARED_LIBRARIES \+= webp/);
      assert.match(mk, /import-module,libwebp-1\.3\.2/);
    }
    if (rule.key === 'gif') {
      assert.match(moduleBuild, /copyGiflib/);
      const mk = frescoSource('animated-gif/src/main/jni/third-party/giflib/Android.mk');
      for (const name of ['dgif_lib.c', 'gifalloc.c', 'openbsd-reallocarray.c']) assert.ok(mk.includes(name));
      const archive = request('https://downloads.sourceforge.net/project/giflib/giflib-5.x/giflib-5.2.1.tar.gz');
      assert.equal(archive.row.sha256, '31da5562f44c5f15d63340a09a4fd62b48c45620cd302f77a6d9acf0077879bd');
      assert.equal(evidence.extraction.sources.length, 4);
      for (const row of evidence.extraction.sources) {
        assert.equal(row.archiveSha256, archive.row.sha256);
        const bytes = verifiedRead(row);
        if (row.member === 'giflib-5.2.1/COPYING') append(bytes, { file: row.file, archive: row.archive, member: row.member });
        else {
          const end = bytes.indexOf(Buffer.from('*/')) + 2;
          assert.ok(end > 2 && end < 1500);
          assert.match(bytes.subarray(0, end).toString(), /SPDX-License-Identifier: MIT/);
          if (row.member === 'giflib-5.2.1/openbsd-reallocarray.c') append(bytes.subarray(0, end), { file: row.file, archive: row.archive, member: row.member, byteStart: 0, byteEnd: end }, 'ORIGINAL_COPYRIGHT_AND_LICENSE_REFERENCE');
        }
      }
      assert.equal(texts.length, 2, 'GIF root and separately named contributor retained');
    }
    mappings.push({ dependency: rule.key, version: rule.version, owner: `${ownerName}:3.6.0`, documents: texts, sources, scope: 'VERSIONED_SOURCE_RECIPE_AND_EXISTING_APK_INVENTORY_NOT_BINARY_REPRODUCTION' });
  }
  payload.documents = [...docs.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(payload.documents.length, 109);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < payload.components.length; i++) {
    const c = payload.components[i], old = baseline.components[i];
    assert.ok(old.notices.every((id) => c.notices.includes(id)));
    if (!allowedOwners.has(c.name)) assert.deepEqual(c, old, 'Unrelated component unchanged');
    assert.equal(new Set(c.notices).size, c.notices.length);
    for (const id of c.notices) assert.ok(docs.has(id));
  }
  return { payload, output: serialize(payload), mappings };
}
async function inputs() {
  const input = await previous.inputs();
  const baseline = previous.consolidate(input.baseline, input.collection, read);
  assert.equal(hash(baseline.output), baselineHash);
  const roots = JSON.parse(read('docs/verification/c04-pinned-root-licenses-2026-11-18/collection.json'));
  const inventory = JSON.parse(read('docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json'));
  return { baseline: baseline.payload, evidence: {
    collection: JSON.parse(read(`${folder}/collection.json`)), extraction: JSON.parse(read(`${folder}/extraction.json`)),
    fresco: roots.groups.find((g) => g.key === 'fresco'), nativeLibraries: inventory.archiveRead.signed.nativeLibraries,
  } };
}
async function main() {
  const input = await inputs();
  const result = consolidate(input.baseline, input.evidence, read);
  const tap = read(`${folder}/tests.tap`).toString();
  for (const re of [/^# tests 8\r?$/m, /^# pass 8\r?$/m, /^# fail 0\r?$/m]) assert.match(tap, re);
  const digest = hash(result.output);
  assert.ok([baselineHash, digest].includes(hash(read(target))), 'Preserve unrelated work');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  assert.equal(hash(read(target)), digest);
  const receipt = {
    format: 'kurdlove-fresco-codec-notice-binding-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'THREE_FRESCO_CODEC_NOTICE_GROUPS_ADDED_LOCALLY',
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    prior: { receipt: 'docs/verification/c04-rn-native-notices-2026-11-18/completion.json', sha256: baselineHash, preserved: true },
    summary: { components: 403, documents: 109, newDocuments: 9, codecGroups: 3, changedComponents: 3, deltaTestsPassed: 8 },
    mappings: result.mappings,
    review: { jpegIjgAndBsdAndSimdTermsPreserved: true, explicitIjgAcknowledgementIncluded: true, webpPatentsAndAuthorsPreserved: true, gifOpenBsdContributorPreserved: true, gifArchiveMatchesPublishedSha256: true },
    unboundSources: [{ dependency: 'libpng', version: '1.6.37', commit: 'a40189cf881e9f0db80511c382292a5604c3c3d1', licenseSha256: 'bf5e22b9dce8464064ae17a48ea1133c3369ac9e1d80ef9e320e5219aa14ea9b', reason: 'Collected root text; copyLibpng occurs in the module build, but inspected static-webp Android.mk does not link PNG. No PNG inclusion or exclusion in the prebuilt binary is claimed; not added to the app notice bindings.' }],
    transport: { unavailableApiNotRetried: true, libavifGuessedPath404NotRetried: true, gifLegacyPath404: true, gifCurrentOfficial5xPathSucceeded: true, tarReadNeededApprovedHelperProcess: true },
    boundaries: { runtimeCodeChanged: false, appBuilt: false, frozenCandidateChanged: false, android147Changed: false, published: false, legalAcceptance: false, nativeBinaryReproduced: false, fullNativeInventoryCleared: false, newMobileAcceptance: false },
    remaining: 'Other retained native owners and nested notices (including Hermes, AVIF codecs, Sentry native, zstd and C++ runtime), the PNG linkage boundary, standard-navigation, provider/font/other-platform rights, competent final disposition and final shared source/artifact binding. No per-notice app rebuild or repeated delivered mobile tests.',
    evidence: ['collect.cjs', 'collection.json', 'prepare.cjs', 'extraction.json', 'consolidate.cjs', 'consolidate.test.cjs', 'tests.tap'].map((name) => ({ file: `${folder}/${name}`, sha256: hash(read(`${folder}/${name}`)) })),
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ ...receipt.summary, sha256: digest }));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { consolidate, inputs, read, rules };
