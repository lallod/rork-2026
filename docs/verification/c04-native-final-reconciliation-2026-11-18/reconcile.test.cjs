'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcile, inputs, read } = require('./reconcile.cjs');
let input, result;
test.before(async () => { input = await inputs(); result = reconcile(input.baseline, input.evidence, read); });
test('all 29 retained native names and 58 ABI entries have existing owners and notices', () => {
  assert.equal(result.nativeMappings.length, 29);
  assert.equal(result.nativeMappings.reduce((n, r) => n + r.packaged.length, 0), 58);
  for (const row of result.nativeMappings) {
    assert.ok(row.owners.length && row.evidence.length);
    for (const owner of row.owners) assert.ok(owner.noticeIds.length);
  }
});
test('five original attribution texts update only two existing owners', () => {
  assert.equal(result.payload.documents.length, 129); assert.equal(result.payload.components.length, 404);
  assert.equal(new Set(result.additions.map((a) => a.documentId)).size, 5);
  assert.equal(new Set(result.additions.map((a) => a.owner)).size, 2);
});
test('all earlier documents, versions and unrelated owners remain unchanged', () => {
  for (const d of input.baseline.documents) assert.deepEqual(result.payload.documents.find((x) => x.id === d.id), d);
  for (const c of input.baseline.components) {
    const now = result.payload.components.find((n) => n.ecosystem === c.ecosystem && n.name === c.name && n.version === c.version);
    assert.ok(now); assert.ok(c.notices.every((n) => now.notices.includes(n)));
  }
});
test('unknown or missing native library cannot be silently marked covered', () => {
  const bad = structuredClone(input.evidence);
  bad.inventory.archiveRead.signed.nativeLibraries[0].entry = 'lib/arm64-v8a/libunreviewed.so';
  assert.throws(() => reconcile(input.baseline, bad, read));
  const missing = structuredClone(input.evidence); missing.local.npm = missing.local.npm.slice(1);
  assert.throws(() => reconcile(input.baseline, missing, read), /All retained native library names/);
});
test('wrong local package version and corrupt pinned source are rejected', () => {
  const bad = structuredClone(input.evidence); bad.local.npm[0].version = '0.0.0';
  assert.throws(() => reconcile(input.baseline, bad, read));
  const row = input.evidence.collection.requests.find((r) => r.url.endsWith('/LICENSE'));
  assert.throws(() => reconcile(input.baseline, input.evidence, (f) => f === row.file ? Buffer.from('corrupt') : read(f)), /Evidence hash/);
});
test('copyright variants and the named GIF author are not replaced with generic license text', () => {
  const texts = result.additions.map((a) => result.payload.documents.find((d) => d.id === a.documentId).text);
  for (const expected of ['Copyright (C) 2006', 'Copyright 2022', 'Copyright 2013', 'Copyright (C) 2017', 'Copyright [2019] [Zhou Pengfei]']) assert.ok(texts.some((t) => t.includes(expected)));
});
test('C++ byte proof is reused and APK membership is not confused with a fresh build', () => {
  const row = result.nativeMappings.find((r) => r.library === 'libc++_shared.so');
  assert.equal(row.owners.length, 1); assert.equal(row.owners[0].ecosystem, 'asset');
  assert.equal(row.evidence[0].method, 'REUSED_EXISTING_TWO_ABI_BYTE_IDENTITY_PROOF');
  assert.ok(result.nativeMappings.some((r) => r.evidence.some((e) => e.method === 'RETAINED_AAR_MEMBER_AND_RELEASE_COORDINATE')));
});
test('final notice reconciliation is deterministic and idempotent', () => {
  assert.deepEqual(reconcile(input.baseline, input.evidence, read).output, result.output);
  assert.deepEqual(reconcile(result.payload, input.evidence, read).output, result.output);
});
