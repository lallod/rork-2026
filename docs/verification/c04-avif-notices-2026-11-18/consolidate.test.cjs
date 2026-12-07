'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { consolidate, inputs, read, pins, rootLicense, apacheLicense } = require('./consolidate.cjs');
let input, result;
test.before(async () => { input = await inputs(); result = consolidate(input.baseline, input.evidence, read); });
const owner = (p) => p.components.find((c) => c.name === 'org.aomedia.avif.android:avif');
test('AVIF has complete pinned codec notices without changing dependency metadata', () => {
  assert.equal(result.payload.components.length, 404);
  assert.equal(result.payload.documents.length, 124);
  assert.deepEqual(result.payload.components.map(({ notices, ...c }) => c), input.baseline.components.map(({ notices, ...c }) => c));
  assert.equal(owner(result.payload).notices.length, 5);
  assert.equal(result.mappings.length, 6);
  assert.equal(pins.libyuv.slice(0, 8), '464c51a0');
});
test('all previous documents and unrelated owners remain unchanged', () => {
  for (const doc of input.baseline.documents) assert.deepEqual(result.payload.documents.find((d) => d.id === doc.id), doc);
  for (const c of input.baseline.components.filter((c) => c.name !== owner(input.baseline).name)) assert.deepEqual(result.payload.components.find((n) => n.name === c.name && n.ecosystem === c.ecosystem && n.version === c.version), c);
});
test('complete dav1d and libyuv root texts reuse the already shipped composite', () => {
  const contained = result.mappings.filter((r) => r.kind === 'EXISTING_FULL_TEXT_CONTAINS_COMPLETE_DEPENDENCY_LICENSE');
  assert.equal(contained.length, 2);
  for (const row of contained) {
    assert.equal(row.documentId, rootLicense);
    assert.ok(!result.payload.documents.some((d) => d.id === row.originalTextSha256));
  }
});
test('patent terms, authors, CPU copyright and full Apache license stay together', () => {
  const ids = owner(result.payload).notices;
  assert.ok(ids.includes(apacheLicense));
  const texts = ids.map((id) => result.payload.documents.find((d) => d.id === id).text);
  for (const text of ['Additional IP Rights Grant (Patents)', 'Ivan Pavlotskiy', 'Copyright (C) 2016 The Android Open Source Project']) assert.ok(texts.some((s) => s.includes(text)));
  const bad = structuredClone(input.baseline); bad.documents = bad.documents.filter((d) => d.id !== apacheLicense);
  assert.throws(() => consolidate(bad, input.evidence, read), /Full Apache text required/);
});
test('wrong AVIF revision or missing packaged ABI cannot be approved', () => {
  const badPin = structuredClone(input.evidence); badPin.avifRoot.commit = '0'.repeat(40);
  assert.throws(() => consolidate(input.baseline, badPin, read));
  const badAbi = structuredClone(input.evidence); badAbi.nativeLibraries = badAbi.nativeLibraries.filter((n) => n.entry !== 'lib/x86_64/libavif_android.so');
  assert.throws(() => consolidate(input.baseline, badAbi, read));
});
test('corrupt bytes and changed upstream tag targets are rejected', () => {
  const row = input.evidence.collection.requests.find((r) => r.url.includes('/PATENTS?'));
  assert.throws(() => consolidate(input.baseline, input.evidence, (f) => f === row.file ? Buffer.from('changed') : read(f)), /Evidence hash/);
  const bad = structuredClone(input.evidence);
  const tag = bad.collection.requests.find((r) => r.url.includes('/repository/tags/'));
  const obj = JSON.parse(read(tag.file)); obj.commit.id = '1'.repeat(40);
  const bytes = Buffer.from(JSON.stringify(obj)); tag.bytes = bytes.length; tag.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.throws(() => consolidate(input.baseline, bad, (f) => f === tag.file ? bytes : read(f)));
});
test('PNG copy task does not create a speculative linked library or legal clearance', () => {
  assert.equal(result.png.result, 'COPY_TASK_NOT_A_LINKED_PNG_DEPENDENCY_IN_INSPECTED_FRESCO_ANDROID_RECIPE');
  assert.equal(result.png.sources.length, 3);
  assert.match(result.png.scope, /not proof of absence/);
  assert.match(result.png.webpCpuFeatures, /armeabi-v7a/);
  const existing = new Set(input.baseline.documents.map((d) => d.id));
  assert.equal(result.payload.documents.filter((d) => !existing.has(d.id)).length, 3);
  assert.ok(!result.payload.documents.some((d) => d.id === 'bf5e22b9dce8464064ae17a48ea1133c3369ac9e1d80ef9e320e5219aa14ea9b'));
});
test('notice consolidation is deterministic and idempotent', () => {
  assert.deepEqual(consolidate(input.baseline, input.evidence, read).output, result.output);
  assert.deepEqual(consolidate(result.payload, input.evidence, read).output, result.output);
});
