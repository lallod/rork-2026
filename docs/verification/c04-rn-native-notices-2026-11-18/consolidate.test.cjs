'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { consolidate, inputs, read } = require('./consolidate.cjs');
let fixture;
before(async () => { fixture = await inputs(); });
const run = (f = fixture, reader = read) => consolidate(f.baseline, f.collection, reader);
test('six pinned recipe groups add eight complete texts only to the native owner', () => {
  const r = run();
  assert.equal(r.mappings.length, 6);
  assert.equal(r.payload.documents.length, 100);
  assert.equal(r.payload.components.filter((c, i) => JSON.stringify(c) !== JSON.stringify(fixture.baseline.components[i])).length, 1);
});
test('all previous texts, declarations, components and other bindings are retained', () => {
  const r = run();
  for (const d of fixture.baseline.documents) assert.deepEqual(r.payload.documents.find((v) => v.id === d.id), d);
  assert.deepEqual(r.payload.components.map(({ notices, ...c }) => c), fixture.baseline.components.map(({ notices, ...c }) => c));
});
test('composite tails, optional exception and three alternatives are not stripped', () => {
  const r = run();
  const text = (key) => r.mappings.find((m) => m.dependency === key).documentIds.map((id) => r.payload.documents.find((d) => d.id === id).text).join('\n');
  assert.match(text('folly'), /Files in folly\/external\/farmhash/);
  assert.match(text('glog'), /Jouni Malinen/);
  assert.match(text('fmt'), /Optional exception to the license/);
  assert.equal(r.mappings.find((m) => m.dependency === 'fastFloat').documentIds.length, 3);
  const normalize = (s) => s.split('END OF TERMS AND CONDITIONS')[0].replace(/\s+/g, ' ').trim();
  const canonical = read('docs/verification/c04-native-fulltexts-2026-11-18/texts/cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30.txt').toString();
  for (const key of ['folly', 'fastFloat']) {
    const doc = r.mappings.find((m) => m.dependency === key).documentIds.map((id) => r.payload.documents.find((d) => d.id === id).text).find((s) => s.includes('END OF TERMS AND CONDITIONS'));
    assert.equal(normalize(doc), normalize(canonical));
  }
});
test('wrong version or unpinned commit cannot inherit these notices', () => {
  let f = structuredClone(fixture);
  f.collection.groups[0].version = '1_84_0';
  assert.throws(() => run(f), /Native dependency version/);
  f = structuredClone(fixture);
  f.collection.groups[0].binding.commit = '0'.repeat(40);
  assert.throws(() => run(f), /Version-pinned source commit/);
});
test('changed recipe or downloaded text is rejected by its content hash', () => {
  for (const file of [fixture.collection.reactNative.build.file, fixture.collection.groups[0].texts[0].file]) assert.throws(() => run(fixture, (p) => p === file ? Buffer.from('changed') : read(p)), /Source hash/);
});
test('missing alternative text is rejected', () => {
  const f = structuredClone(fixture);
  f.collection.groups.find((g) => g.key === 'fastFloat').texts.pop();
  assert.throws(() => run(f), /All collected license alternatives retained/);
});
test('data merge is deterministic and idempotent without leaking source-cache paths', () => {
  const r = run();
  assert.deepEqual(run({ ...fixture, baseline: r.payload }).output, r.output);
  assert.deepEqual(run().output, r.output);
  assert.ok(!r.output.includes(Buffer.from('docs/verification/')));
});
