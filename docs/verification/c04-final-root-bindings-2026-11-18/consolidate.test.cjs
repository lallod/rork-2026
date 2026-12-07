'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { consolidate, inputs, read } = require('./consolidate.cjs');
const fixture = inputs();
const run = (f = fixture, reader = read) => consolidate(f.baseline, f.evidence, reader);
test('three exact remaining mappings add one text and touch only three components', async () => {
  const r = await run();
  assert.equal(r.mappings.length, 3);
  assert.equal(r.payload.documents.length, 92);
  assert.equal(r.payload.components.filter((c, i) => JSON.stringify(c) !== JSON.stringify(fixture.baseline.components[i])).length, 3);
});
test('all 91 previous texts, original metadata and bindings are preserved', async () => {
  const r = await run();
  for (const d of fixture.baseline.documents) assert.deepEqual(r.payload.documents.find((x) => x.id === d.id), d);
  assert.deepEqual(r.payload.components.map(({ notices, ...c }) => c), fixture.baseline.components.map(({ notices, ...c }) => c));
});
test('the 20 contract dispositions stay unchanged', async () => {
  const r = await run();
  const rows = JSON.parse(read('docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json')).resolutions.filter((x) => x.status.startsWith('NON_OSS'));
  assert.equal(rows.length, 20);
  for (const row of rows) {
    const get = (p) => p.components.find((c) => `${c.name}:${c.version}` === row.coordinate);
    assert.deepEqual(get(r.payload), get(fixture.baseline));
  }
});
test('missing or mismatching Brotli file does not pass as a full source match', async () => {
  let f = structuredClone(fixture);
  f.evidence.brotli.sourceFiles.pop();
  await assert.rejects(run(f), /All published Java sources/);
  f = structuredClone(fixture);
  f.evidence.brotli.sourceFiles[0].gitBlobSha1 = '0'.repeat(40);
  await assert.rejects(run(f), /Published source matches commit/);
});
test('wrong protobuf version is rejected even though a license body is present', async () => {
  const f = structuredClone(fixture);
  f.evidence.catalog.version = '3.25.8';
  await assert.rejects(run(f), /Relocated protobuf version/);
});
test('unrelated Hermes metadata cannot authorize this component version', async () => {
  await assert.rejects(run(fixture, (file) => file === fixture.evidence.hermesVersionFile ? Buffer.from('hermes-v250829098.0.18') : read(file)), /250829098/);
});
test('tampered cached public source is rejected', async () => {
  const file = fixture.evidence.requests.requests[0].file;
  await assert.rejects(run(fixture, (p) => p === file ? Buffer.from('{}') : read(p)), /Source response hash/);
});
test('output is deterministic, idempotent and contains no private evidence paths', async () => {
  const r = await run();
  assert.deepEqual((await run({ ...fixture, baseline: r.payload })).output, r.output);
  assert.deepEqual((await run()).output, r.output);
  assert.ok(!r.output.includes(Buffer.from('docs/verification/')));
  assert.ok(!r.output.includes(Buffer.from('C:\\Users\\')));
});
